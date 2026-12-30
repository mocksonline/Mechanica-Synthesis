import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {assembly,ensure} from './assembly.mjs'
import {compileAssembly} from './assembly-cli.mjs'
import {assetsFor,initCad,placeAssets,release,stepFile,inspectSolids} from './cad-assets.mjs'
import {motionMatrix} from './cad-motion.mjs'
const label={pass:'通过',fail:'失败',unresolved:'未决',none:'未指定路径'}
const combine=states=>states.includes('fail')?'fail':states.includes('unresolved')?'unresolved':'pass'
const limit=40
function schedule(plan){
  const path=plan.motion?.path??[],samples=[],seen=new Set()
  function push(q,source){
    const key=JSON.stringify(q)
    if(!seen.has(key)){seen.add(key);samples.push({q,source})}
  }
  function at(i,t){
    return Object.fromEntries(Object.keys(path[i]).map(k=>[k,(1-t)*path[i][k]+t*path[i+1][k]]))
  }
  push(plan.nominal.q,'名义姿态')
  for(const hit of plan.motion?.hits??[])push(hit.q,'盒体干涉')
  for(const c of plan.motion?.sampledConstraintFailures??[])push(c.q,'功能约束失败')
  path.forEach((q,i)=>push(q,'路点 '+(i+1)))
  for(const u of plan.motion?.unresolved??[])push(at(u.segment,(u.interval[0]+u.interval[1])/2),'未决区间中点')
  for(const n of [2,4,8])for(let i=0;i<path.length-1;i++)for(let j=1;j<n;j+=2)push(at(i,j/n),'区段 '+(i+1)+' · '+j+'/'+n)
  return {samples:samples.slice(0,limit),omitted:Math.max(0,samples.length-limit)}
}
export async function buildCad(doc){
  const model=assembly(doc)
  ensure(model.parts.size<=32,'CAD_PART_LIMIT')
  const plan=compileAssembly(doc)
  await initCad()
  const assets=assetsFor(model,plan.nominal)
  try{
    const {samples,omitted}=schedule(plan)
    let step
    for(const [i,s] of samples.entries()){
      const pose=model.solve(s.q)
      for(const p of assets){
        const expected=pose.placement.find(item=>item.id===p.id).matrix
        ensure(motionMatrix(p,s.q).elements.every((x,k)=>Math.abs(x-expected[k])<1e-6),'MOTION_DIVERGENCE',{id:p.id,q:s.q})
      }
      const placed=placeAssets(assets,pose)
      try{
        s.brep=inspectSolids(placed)
        s.checks=pose.checks.filter(c=>c.status!=='pass')
        s.status=combine([s.brep.status,pose.status])
        if(!i)step=await stepFile(placed)
      }finally{release(placed)}
    }
    const parts=assets.map(({shape,...item})=>item)
    const scene={schema:'mechanica.cad-scene/0.4',units:'mm',title:doc.title??'通用装配',drivers:plan.drivers,parts}
    const brep=combine(samples.map(s=>s.brep.status))
    const envelope=plan.motion?(plan.motion.hits.length?'fail':plan.motion.unresolved.length?'unresolved':'pass'):'none'
    const status=combine([plan.status,...samples.map(s=>s.status),omitted?'unresolved':'pass'])
    const report={schema:'mechanica.cad-report/0.4',status,summary:label[status],nominal:plan.nominal.interference,
      nominalChecks:plan.nominal.checkStatus, envelope,brep,manufacturing:plan.manufacturing.status,total_cost:plan.manufacturing.selected?.total_cost,
      currency:plan.manufacturing.currency,samples,omitted,limit,motion:plan.motion,
      messages:['运动范围仅限声明的分段线性路径。包络分离可排除该区间相交，包络相交本身不确认实体穿透。',
        '实体检查只覆盖列出的姿态。距离不超过 0.00001 mm 且交叠体积不超过 0.000001 mm³ 时按接触或近接未决处理。',
        '名义 STEP 供工程复核。未验证承载、加工误差、真实供应商尺寸或生产安全。']}
    return {scene,report,step,plan}
  }finally{release(assets)}
}
export function summaryText(scene,r){
  const lines=[scene.title+' · 工程验收 · '+r.summary,'名义装配共 '+scene.parts.length+' 个实体，单位 mm。',
    '名义包络 '+label[r.nominal.status]+'，路径包络 '+label[r.envelope]+'，实体离散抽检 '+label[r.brep]+'，制造路线 '+label[r.manufacturing]+'。',
    '实际抽检 '+r.samples.length+' 个姿态，因预算省略 '+r.omitted+' 个候选姿态。']
  for(const s of r.samples){
    lines.push(s.source+'  '+JSON.stringify(s.q)+'  '+label[s.status])
    for(const h of s.brep.hits)lines.push('  实体交叠 '+h.a+' × '+h.b+'，体积 '+h.volume_mm3.toFixed(7)+' mm³')
    for(const h of s.brep.unknown)lines.push('  '+(h.reason==='KERNEL_ERROR'?'实体计算异常':'接触或近接')+' '+h.a+' × '+h.b)
    for(const c of s.checks)lines.push('  约束超限 '+c.id)
  }
  for(const h of r.nominal.unresolved)lines.push('名义包络未决 '+h.a+' × '+h.b)
  for(const u of r.motion?.unresolved??[])lines.push('未决 '+u.a+' × '+u.b+'，第 '+(u.segment+1)+' 段，t ∈ '+JSON.stringify(u.interval))
  return [...lines,'',...r.messages].join('\n')+'\n'
}
export async function compileCad(input,out){
  const doc=JSON.parse(readFileSync(input,'utf8'))
  const {scene,report,step,plan}=await buildCad(doc)
  const viewer=name=>fileURLToPath(new URL('../viewer/'+name,import.meta.url))
  const bundle=await build({entryPoints:[viewer('cad-viewer.js')],bundle:true,minify:true,write:false,legalComments:'inline'})
  mkdirSync(out)
  for(const [key,value] of Object.entries({scene,report,plan}))writeFileSync(join(out,key+'.json'),JSON.stringify(value)+'\n')
  writeFileSync(join(out,'assembly.step'),step)
  writeFileSync(join(out,'review.txt'),summaryText(scene,report))
  writeFileSync(join(out,'viewer.js'),bundle.outputFiles[0].contents)
  copyFileSync(viewer('cad.html'),join(out,'index.html'))
  return {status:report.status,parts:scene.parts.length,brep:report.brep,envelope:report.envelope,samples:report.samples.length}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    ensure(process.argv.length===4,'Usage: node src/cad-cli.mjs input.json NEW_OUTPUT')
    const result=await compileCad(process.argv[2],process.argv[3])
    console.log(JSON.stringify(result))
    if(result.status!=='pass')process.exitCode=4
  }catch(e){console.error(JSON.stringify({code:e.code??'CAD_ERROR',message:String(e.message??e),detail:e.detail}));process.exitCode=2}
}
