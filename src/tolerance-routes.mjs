import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {verifyTolerance} from './planar-tolerance.mjs'

const groups={machining:['AB','BC','CD','holeDiameter','thickness'],pins:['pinDiameter'],installation:['AD','mountDeg','zeroDeg','axisOffset','centerZ']}
const faces=['+X','-X','+Y','-Y','+Z','-Z']
const basis='示例价格及工艺误差，未经供应商确认。仅验算理想闭环、局部孔销和板件层间隙，不作生产放行。'
const requireValue=(ok,msg)=>{if(!ok)throw Error(msg)}
function fields(o,keys){
  requireValue(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),'字段缺失或含未许可字段，应为 '+keys.join('、'))
}
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]+$/.test(s)
const cents=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e10
export function optimizeTolerance(d){
  fields(d,['schema','linkage','requirements','policy','options'])
  requireValue(d.schema==='mechanica.tolerance-routes/0.9','输入版本不支持')
  fields(d.requirements,['requiredRadial','requiredGap'])
  fields(d.options,Object.keys(groups))
  const p=d.policy
  fields(p,['budgetFen','allow','allowedFaces','maxFaces'])
  requireValue(cents(p.budgetFen)&&Array.isArray(p.allow)&&p.allow.every(id)&&Array.isArray(p.allowedFaces)&&p.allowedFaces.every(f=>faces.includes(f))&&Number.isInteger(p.maxFaces)&&p.maxFaces>=0&&p.maxFaces<=6,'预算、工艺或加工面许可无效')
  let count=1
  for(const [group,keys] of Object.entries(groups)){
    const list=d.options[group]
    requireValue(Array.isArray(list)&&list.length&&(count*=list.length)<=256,'组合必须为 1 至 256 个')
    const seen=new Set()
    for(const o of list){
      fields(o,['id','process','priceFen','faces','errors'])
      requireValue(id(o.id)&&!seen.has(o.id)&&id(o.process)&&cents(o.priceFen),'选项编号重复、标识或价格无效')
      seen.add(o.id);fields(o.errors,keys)
      requireValue(Array.isArray(o.faces)&&o.faces.every(f=>faces.includes(f))&&new Set(o.faces).size===o.faces.length&&(group==='machining'?o.faces.length>0:o.faces.length===0),'加工选项必须声明不重复的有向加工面，销和安装组不设加工面')
    }
  }
  const candidates=[]
  for(const m of d.options.machining)for(const pin of d.options.pins)for(const mount of d.options.installation){
    const choices=[m,pin,mount],key=choices.map(o=>o.id).join('|'),priceFen=choices.reduce((s,o)=>s+o.priceFen,0)
    const reasons=[]
    const reject=(code,message)=>reasons.push({code,message})
    for(const o of choices)if(!p.allow.includes(o.process))reject('PROCESS','未许可工艺 '+o.process)
    for(const f of m.faces)if(!p.allowedFaces.includes(f))reject('FACE','未许可加工面 '+f)
    if(m.faces.length>p.maxFaces)reject('FACE_LIMIT','加工面数量超限')
    if(priceFen>p.budgetFen)reject('BUDGET','超出预算 '+(priceFen-p.budgetFen)+' 分')
    const {AB,BC,CD,holeDiameter,thickness}=m.errors
    const {AD,mountDeg,zeroDeg,axisOffset,centerZ}=mount.errors
    const proof=verifyTolerance({schema:'mechanica.planar-tolerance/0.8',linkage:d.linkage,errors:{AB,BC,CD,AD,mountDeg,zeroDeg},
      fit:{holeDiameter,pinDiameter:pin.errors.pinDiameter,axisOffset,requiredRadial:d.requirements.requiredRadial},
      layers:{centerZ,thickness,requiredGap:d.requirements.requiredGap}})
    for(const [k,name] of [['closure','闭环'],['fits','孔销'],['plates','板层']]){
      if(proof[k].status!=='proved')reject(k.toUpperCase()+'_'+(proof[k].status==='counterexample'?'FAIL':'UNKNOWN'),name+(proof[k].status==='counterexample'?'存在反例':'未获证明'))
    }
    if(proof.status!=='proved'&&!reasons.length)reject('UNPROVED','综合验算未获证明')
    candidates.push({id:key,priceFen,eligible:proof.status==='proved'&&!reasons.length,reasons,proof:proof.status,nominal:proof.nominalStatus,
      marginsMM:{...proof.closure.margins,radial:proof.fits.margin,layer:proof.plates.margin},
      evidence:{closure:proof.closure,fit:proof.fits,plates:proof.plates}})
  }
  candidates.sort((a,b)=>a.priceFen-b.priceFen||(a.id<b.id?-1:1))
  const selected=candidates.find(c=>c.eligible)??null
  for(const c of candidates){
    c.deltaVsSelectedFen=selected?c.priceFen-selected.priceFen:null
    c.deltaVsCheapestFen=c.priceFen-candidates[0].priceFen
  }
  return {schema:'mechanica.route-report/0.9',status:selected?'selected':'infeasible',basis,input:d,
    selected:selected?{id:selected.id,priceFen:selected.priceFen,premiumFen:selected.deltaVsCheapestFen,marginsMM:selected.marginsMM}:null,candidates}
}
export function routeText(r){
  const money=n=>(n/100).toFixed(2)+' 元'
  const lines=[r.input.linkage.title,r.selected?'最省合规路线 '+r.selected.id+'，'+money(r.selected.priceFen)+'，比最低报价多 '+money(r.selected.premiumFen):'无解，不交付制造包。',r.basis,
    '组合顺序为加工、销、安装。裕量下界依次为闭环内侧、外侧、孔销、板层，单位 mm。']
  for(const c of r.candidates)lines.push(c.id+' · '+money(c.priceFen)+' · '+(c.eligible?'合规':c.reasons.map(e=>e.message).join('、'))+' · 裕量 '+Object.values(c.marginsMM).join(' / '))
  return lines.join('\n')+'\n'
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    requireValue(process.argv.length===4,'用法：node src/tolerance-routes.mjs INPUT.json NEW_OUTPUT')
    const out=process.argv[3],r=optimizeTolerance(JSON.parse(readFileSync(process.argv[2],'utf8')))
    mkdirSync(out)
    writeFileSync(join(out,'routes.json'),JSON.stringify(r,null,2)+'\n')
    writeFileSync(join(out,'review.txt'),routeText(r))
    console.log(JSON.stringify({status:r.status,selected:r.selected,count:r.candidates.length}))
    if(!r.selected)process.exitCode=4
  }catch(e){console.error(e.message);process.exitCode=2}
}
