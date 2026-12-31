import {planarModel,requirePlanar as check} from './planar.mjs'
import {units,boundClosure,U} from './planar-bounds.mjs'
const num=x=>Number(x)/1e6
const abs=x=>x<0n?-x:x
function fields(o,keys,where){
  check(o&&typeof o==='object'&&!Array.isArray(o),'OBJECT','需要完整的误差声明',{where})
  for(const k of Object.keys(o))check(keys.includes(k),'UNKNOWN_FIELD','未知误差项',{where,k})
  for(const k of keys)check(Object.hasOwn(o,k),'MISSING_FIELD','缺少必要误差项',{where,k})
}
function tolerances(o,keys,where){
  fields(o,keys,where)
  return Object.fromEntries(keys.map(k=>{
    const v=units(o[k],where+'.'+k)
    check(v>=0n,'NEGATIVE_ERROR','误差幅值不能为负',{where,k})
    return [k,v]
  }))
}
const result=(margin,witness)=>({status:margin>0n?'proved':'counterexample',margin:num(margin),witness:margin>0n?null:witness})
const assumptions=[
 '所有 ± 误差独立且有界。AD 是安装后两固定铰中心距，安装角与驱动零偏分别作用于基准和输入。每个实例的误差在运动中固定。',
 '闭环采用理想同心铰、刚性平面杆和实际孔中心距。销孔偏心只用于局部配合包络，不反推运动副游隙、弹性或装配偏心导致的实际输出轨迹。',
 '孔轴直径和板层来自 v0.7 示意模型。销轴平行，板无倾斜。仅证明板与板轴向分离及每个销与所属孔的局部配合，不覆盖销与非配合杆、紧固件、承载或生产安全。']
export function verifyTolerance(doc){
  fields(doc,['schema','linkage','errors','fit','layers'],'input')
  check(doc.schema==='mechanica.planar-tolerance/0.8','SCHEMA','需要 v0.8 四杆公差声明')
  const d=doc.linkage
  let nominalStatus='pass'
  try{planarModel(d)}catch(e){
    if(!['SINGULAR','UNREACHABLE'].includes(e.code))throw e
    nominalStatus=e.code
  }
  const [A,D]=['A','D'].map(k=>d.joints.find(j=>j.id===k).fixed.map(v=>units(v,k)))
  const dx=D[0]-A[0],dy=D[1]-A[1]
  check(dx===0n||dy===0n,'DATUM_AXIS','本版支持轴对齐名义地架，安装角偏差可单独指定')
  const phi=(dx>0n?0n:dx<0n?180n:dy>0n?90n:-90n)*U
  const n=Object.fromEntries(d.lengths.map(l=>[[...l.between].sort().join(''),units(l.mm,l.between)]))
  n.AD=abs(dx)+abs(dy)
  const errors=tolerances(doc.errors,['AB','BC','CD','AD','mountDeg','zeroDeg'],'errors')
  for(const k of ['AB','BC','CD','AD'])check(n[k]-errors[k]>=14n*U,'LENGTH_RANGE','最小孔距必须满足示例几何下限 14 mm',{k})
  check(errors.mountDeg<=180n*U&&errors.zeroDeg<=180n*U,'ANGLE_RANGE','角偏幅值不能超过 180°')
  const [start,end]=d.drivers[0].rangeDeg.map(v=>units(v,'rangeDeg'))
  const closure=boundClosure({nominal:n,errors,start,end,phi})
  const fit=tolerances(doc.fit,['holeDiameter','pinDiameter','axisOffset','requiredRadial'],'fit')
  check(fit.holeDiameter<6n*U&&fit.pinDiameter<5n*U,'DIAMETER','最小直径须为正')
  const hole=6n*U-fit.holeDiameter,pin=5n*U+fit.pinDiameter
  const remaining=hole-pin-2n*fit.axisOffset
  const budget=remaining-2n*fit.requiredRadial
  const fits={status:budget>0n?'proved':'counterexample',minHole:num(hole),maxPin:num(pin),
    radialClearance:num(remaining)/2,margin:num(budget)/2,
    witness:budget>0n?null:{joint:'A',hole:num(hole),pin:num(pin),axisOffset:num(fit.axisOffset),requiredRadial:num(fit.requiredRadial),
      reason:remaining<0n?'interference':remaining===0n?'contact':'reserve_not_exceeded'}}
  const layer=tolerances(doc.layers,['centerZ','thickness','requiredGap'],'layers')
  check(layer.thickness<4n*U&&layer.centerZ<3n*U,'LAYER_RANGE','板厚或中心高度误差超出层模型')
  // Adjacent plates share a pivot and have identical 14 mm wide end pads.
  // Hence their planar footprints overlap outside the bore, even at worst size.
  const gap=2n*U-2n*layer.centerZ-layer.thickness
  const plates={...result(gap-layer.requiredGap,{links:['AD','AB'],centers:[num(layer.centerZ),num(6n*U-layer.centerZ)],
    thickness:num(4n*U+layer.thickness),gap:num(gap),reason:gap<0n?'interference':gap===0n?'contact':'reserve_not_exceeded'}),
    minGap:num(gap),pairCount:6}
  const states=[closure.status,fits.status,plates.status]
  return {schema:'mechanica.planar-tolerance-report/0.8',title:d.title,units:{length:'mm',angle:'deg'},
    status:states.includes('counterexample')?'counterexample':states.includes('unresolved')?'unresolved':'proved',
    nominalStatus,branch:d.branch,closure,fits,plates,assumptions,input:doc}
}
