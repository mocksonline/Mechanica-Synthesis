import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {assembly} from './assembly.mjs'
import {initCad,assetsFor,placeAssets,inspectSolids,stepFile,release} from './cad-assets.mjs'
import {planarModel,solvePlanar,requirePlanar} from './planar.mjs'
import {poseMatrix} from './planar-motion.mjs'
const local=relative=>fileURLToPath(new URL(relative,import.meta.url))
const labels={pass:'通过',fail:'失败',unresolved:'未决'}
function geometry(m){
  const parts=[],locations=new Map()
  for(const [id,name,length,z,color] of [['AD','地架',m.ground,0,'#617887'],['AB','主动曲柄',m.ab,6,'#ce6944'],['BC','连杆',m.bc,12,'#168f86'],['DC','从动杆',m.cd,18,'#d7a045']]){
    requirePlanar(length>=14,'CAD_SIZE','示例板件孔距不得小于 14 mm',{id,length})
    const holes=[-1,1].map(s=>({u:s*length/2,v:0,diameter:6}))
    parts.push({id,name,ground:{},size:[length+14,14,4],geometry:'envelope',asset:{kind:'plate',holes},color})
    locations.set(id,{start:id[0],end:id[1],z})
  }
  for(const [start,lo,hi] of [['A',0,6],['B',6,12],['C',12,18],['D',0,18]]){
    const id='pin'+start
    parts.push({id,name:'铰轴 '+start,ground:{},size:[5,5,hi-lo+6],geometry:'envelope',asset:{kind:'cylinder'},color:'#344b62'})
    locations.set(id,{start,z:(lo+hi)/2})
  }
  // The 0.3 adapter only supplies local asset descriptors. Every world pose
  // including the STEP pose comes from the independently closed linkage.
  const model=assembly({schema:'mechanica.assembly/0.3',parts,joints:[]})
  const base=model.solve()
  const at=pose=>({placement:base.placement.map(p=>({...p,matrix:poseMatrix(locations.get(p.id),pose).toArray()}))})
  return {model,locations,at}
}
async function bundle(){
  const result=await build({entryPoints:[local('../viewer/cad-viewer.js')],bundle:true,write:false,minify:true,legalComments:'inline',
    plugins:[{name:'planar',setup(b){
      b.onResolve({filter:/cad-motion\.mjs$/},()=>({path:local('./planar-motion.mjs')}))
      b.onLoad({filter:/cad-viewer\.js$/},({path})=>{
        let contents=readFileSync(path,'utf8')
        requirePlanar(contents.includes("none:'无路径'")&&contents.includes('r.nominalChecks'),'VIEWER_VERSION','查看器接口不兼容')
        contents=contents.replace("none:'无路径'","none:'未检验'").replace('名义功能约束','全行程闭环').replace('路径包络','连续干涉')
        return {contents,loader:'js'}
      })
    }}]})
  return result.outputFiles[0].contents
}
const scope=['闭环全行程判定依据两圆中心距解析极值和严格非相切条件。被动角沿选定分支连续计算。',
  '通过只覆盖闭环可达性和列出姿态的实体检查。未证明连续无干涉。驱动角按世界 +X 逆时针计。',
  '固定 A、D；AB 主动，BC、DC 被动。示例杆厚 4 mm，层距 6 mm，孔径 6 mm，轴径 5 mm。未验证承载、锁止、磨损或加工公差。']
export async function buildPlanar(doc){
  const m=planarModel(doc),{model,locations,at}=geometry(m)
  const angles=Array.from({length:m.samples},(_,i)=>i===0?m.lo:i===m.samples-1?m.hi:m.lo+(m.hi-m.lo)*i/(m.samples-1))
  const poses=[...new Set([m.nominal,...angles])].map(a=>solvePlanar(m,a))
  await initCad()
  const assets=assetsFor(model,at(poses[0]))
  try{
    const samples=[]
    let step
    for(const [i,pose] of poses.entries()){
      const placed=placeAssets(assets,at(pose))
      try{
        const brep=inspectSolids(placed)
        samples.push({source:i?'驱动抽检':'名义姿态',q:{theta:pose.theta},status:brep.status,brep,checks:[],pose})
        if(!i&&brep.status==='pass')step=await stepFile(placed)
      }finally{release(placed)}
    }
    const status=samples.some(s=>s.status==='fail')?'fail':samples.some(s=>s.status!=='pass')?'unresolved':'pass'
    const branch=m.sign===1?'正':'负'
    const messages=['装配分支为'+branch+'。机构有一个自由度，给定主动角后剩余零个。',...scope]
    const report={schema:'mechanica.planar-report/0.7',status,summary:labels[status],branch:doc.branch,mobility:m.mobility,
      reach:m.evidence,nominal:{status:'none',unresolved:[]},nominalChecks:'pass',envelope:'none',brep:status,manufacturing:'none',messages,
      samples,omitted:0,maxResidual:Math.max(...poses.map(p=>p.residual))}
    const scene={schema:'mechanica.planar-scene/0.7',title:doc.title,units:'mm',drivers:[{id:'theta',label:'主动角 AB',range:[m.lo,m.hi],unit:'deg',value:m.nominal}],
      parts:assets.map(({shape,...p})=>({...p,loop:m,location:locations.get(p.id),chain:['AD','pinA','pinD'].includes(p.id)?[]:[{driver:'theta'}]}))}
    return {scene,report,step:status==='pass'?step:null}
  }finally{release(assets)}
}
function describe(doc,r){
  const text=[doc.title+' · '+r.summary,...r.messages,'闭环裕量（mm） '+JSON.stringify(r.reach.margins),
    '实体抽检 '+r.samples.length+' 个姿态。最大闭合残差 '+r.maxResidual+' mm。']
  for(const {status,pose,brep} of r.samples){
    text.push('AB '+pose.theta+'°　BC '+pose.angles.BC.toFixed(5)+'°　DC '+pose.angles.DC.toFixed(5)+'°　'+labels[status])
    for(const h of [...brep.hits,...brep.unknown])text.push(h.a+' × '+h.b+' · '+(h.reason??h.volume_mm3+' mm³'))
  }
  return text.join('\n')+'\n'
}
export async function compilePlanar(input,out){
  mkdirSync(out)
  const save=(file,data)=>writeFileSync(join(out,file),JSON.stringify(data,null,2)+'\n')
  try{
    const doc=JSON.parse(readFileSync(input,'utf8'))
    const {report,scene,step}=await buildPlanar(doc)
    save('report.json',report);writeFileSync(join(out,'review.txt'),describe(doc,report))
    if(step){
      const js=await bundle()
      save('scene.json',scene);save('linkage.json',doc)
      writeFileSync(join(out,'viewer.js'),js)
      copyFileSync(local('../viewer/cad.html'),join(out,'index.html'))
      writeFileSync(join(out,'assembly.step'),step)
    }
    return {status:report.status,branch:report.branch,samples:report.samples.length,maxResidual:report.maxResidual}
  }catch(e){
    const error={status:'rejected',code:e.code??'INVALID_INPUT',message:e instanceof SyntaxError?'JSON 语法错误':e.message,detail:e.detail}
    save('report.json',error);writeFileSync(join(out,'review.txt'),error.code+' · '+error.message+'\n'+JSON.stringify(error.detail??{})+'\n')
    return error
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    requirePlanar(process.argv.length===4,'USAGE','用法：node src/planar-cli.mjs INPUT.json NEW_OUTPUT')
    const result=await compilePlanar(process.argv[2],process.argv[3])
    console.log(JSON.stringify(result))
    if(result.status!=='pass')process.exitCode=4
  }catch(e){console.error(e.message);process.exitCode=2}
}
