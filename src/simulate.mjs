// node src/simulate.mjs OUT [config.json] — OUT is an existing compiled assembly.
import {writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {normalize,loadJSON} from './planner.mjs'
import {init,createParts,verify,disposeParts} from './geometry.mjs'
import {localizeReport} from './localize.mjs'

const modes=['trim','backing','press'], axes=['gap','travel','feed']
export const MAX_SAMPLES=32
function requireValue(test,msg){ if(!test) throw new Error(msg) }
function keys(obj,names,label){
  requireValue(obj && typeof obj==='object' && !Array.isArray(obj),label+' must be an object')
  for(const k of Object.keys(obj)) requireValue(names.includes(k),'Unknown '+label+' field: '+k)
}
const round=x=>Number(x.toFixed(9))
// Diameters and support offsets follow geometry.mjs, not a thread or vendor fit specification.
const dimensions={clamp:[12,13.2], guide:[8,8.5], screw:[7,7.6]}
const assumptions={shaftPlus:0.02,holeMinus:0.05,axisOffset:0.04,holePosition:0.03,minClearance:0.02}
export function tolerances(plan,config={}){
  keys(config,[...Object.keys(dimensions),'rail','draws','seed'],'tolerances')
  const rail={fixedHeightError:0.02,movingHeightError:0.02,datumMismatch:0.01,maxStep:0.1}
  function merge(defaults,input,label){
    if(input===undefined)return defaults
    keys(input,Object.keys(defaults),label)
    for(const n of Object.values(input)) requireValue(Number.isFinite(n)&&n>=0&&n<=1000,'Invalid mm budget: '+label)
    return {...defaults,...input}
  }
  const r=merge(rail,config.rail,'rail')
  const step=r.fixedHeightError+r.movingHeightError+r.datumMismatch
  const support=plan.architecture==='side_drilled'?['jaw.fixed','jaw.moving']:
    ['fixed','moving'].flatMap(end=>['left','right'].map(side=>'ear.'+end+'.'+side))
  const shoes=['plough.shoe.fixed','plough.shoe.moving','plough.carriage']
  const parts={clamp:['rod.left','rod.right',...support],guide:['plough.guide.-1','plough.guide.1',...shoes],screw:['plough.screw',...shoes]}
  const fits=Object.entries(dimensions).map(([id,[shaft,hole]])=>{
    const input=merge(assumptions,config[id],id)
    requireValue(input.holeMinus<hole,'Non-positive minimum hole: '+id)
    const clearance=(hole-input.holeMinus-shaft-input.shaftPlus)/2
    const offset=input.axisOffset+2*input.holePosition+(id==='clamp'?0:step)
    const residual=round(clearance-offset)
    return {id,parts:parts[id],shaft,hole,input,radialClearance:round(clearance),offset:round(offset),
      residual,margin:round(residual-input.minClearance),status:residual>0&&residual>=input.minClearance?'pass':'fail'}
  })
  const plane={parts:['rail.0','rail.1'],input:r,nominalHeight:plan.H+5,worstStep:round(step),
    margin:round(r.maxStep-step),status:round(step)<=r.maxStep?'pass':'fail'}
  const result={schema:'mechanica.tolerances/0.2',candidate:plan.id,units:'mm',
    status:plane.status==='pass'&&fits.every(f=>f.status==='pass')?'pass':'fail',fits,plane,
    basis:'Illustrative worst-case bounds. Shaft/hole errors are diametral. Radial loss = axis offset + two hole position errors + rail step (guide and screw only). Rail step = datum mismatch + both height errors.',
    exclusions:['No tolerance-modified B-rep, angular errors, runout, thread/nut fits, thermal or elastic deformation, preload, load capacity or process certification.','Nominal 12/13.2 clamp, 8/8.5 guide and 7/7.6 feed diameters are simplified geometry. Error budgets are assumptions, not measurements.']}
  const draws=config.draws===undefined?0:config.draws,seed=config.seed===undefined?42:config.seed
  requireValue(Number.isInteger(draws)&&draws>=0&&draws<=100000&&Number.isInteger(seed)&&seed>=0&&seed<=4294967295,'Invalid draws or seed')
  if(draws){
    let state=seed,failures=0
    const unit=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
    const signed=n=>n*(2*unit()-1)
    for(let i=0;i<draws;i++){
      const dz=Math.abs(signed(r.fixedHeightError)-signed(r.movingHeightError)+signed(r.datumMismatch))
      let failed=dz>r.maxStep
      for(const {input:b,id,hole,shaft} of fits){
        const radial=(hole-unit()*b.holeMinus-shaft-unit()*b.shaftPlus)/2
        const loss=Math.abs(signed(b.axisOffset)+signed(b.holePosition)-signed(b.holePosition))+(id==='clamp'?0:dz)
        if(radial-loss<=0||radial-loss<b.minClearance)failed=true
      }
      if(failed) failures++
    }
    result.monteCarlo={draws,seed,failures,model:'Independent uniform one-sided diameter losses and signed scalar errors, common rail mismatch per draw. Illustrative only, never overrides worst case.'}
  }
  return result
}
function schedule(scenes,extra){
  requireValue(Array.isArray(extra)&&extra.length<=MAX_SAMPLES,'Invalid extra poses')
  const samples=[]
  function append(mode,pose){
    requireValue(modes.includes(mode),'Unknown mode')
    const scene=scenes[mode]
    const point={}
    for(const k of axes){
      const n=pose[k], [lo,hi]=scene.ranges[k]
      requireValue(Number.isFinite(n)&&(lo===hi?n===scene.pose[k]:n>=lo&&n<=hi),'Outside '+mode+' '+k+' range')
      point[k]=n
    }
    if(!samples.some(s=>s.mode===mode&&axes.every(k=>s.pose[k]===point[k])))samples.push({mode,pose:point})
    requireValue(samples.length<=MAX_SAMPLES,'Maximum '+MAX_SAMPLES+' distinct poses')
  }
  for(const mode of modes){
    const {pose,ranges}=scenes[mode]
    append(mode,pose)
    for(const key of axes)if(ranges[key][0]!==ranges[key][1])
      for(const n of ranges[key])append(mode,{...pose,[key]:n})
    if(mode==='trim')for(let i=0;i<2;i++)append(mode,{gap:ranges.gap[1],travel:ranges.travel[i],feed:ranges.feed[i]})
  }
  for(const item of extra){
    keys(item,['mode','pose'],'sample')
    keys(item.pose,axes,'pose')
    append(item.mode,item.pose)
  }
  return samples
}
export async function simulate(plan,intent,scenes,extra=[]){
  normalize(intent)
  const samples=schedule(scenes,extra)
  await init()
  for(const sample of samples){
    const parts=createParts(plan,intent,{mode:sample.mode,...sample.pose})
    try{
      const {status,count,hits,invalid}=verify(parts)
      Object.assign(sample,{status,count,hits:hits.filter(h=>h.volume_mm3>0),errors:hits.filter(h=>h.error!==undefined),invalid,
        excluded:parts.filter(p=>p.visualOnly).map(p=>p.id)})
    }finally{disposeParts(parts)}
  }
  return {schema:'mechanica.simulation/0.2',candidate:plan.id,units:'mm',status:samples.every(s=>s.status==='pass')?'pass':'fail',
    conditions:{method:'Replicad/OpenCascade nominal B-rep via geometry.verify',axes,limit:MAX_SAMPLES,
      domains:Object.fromEntries(modes.map(m=>[m,{pose:scenes[m].pose,ranges:scenes[m].ranges}])),
      aabbCandidateDepth_mm:0.0002,booleanOverlapAbove_mm3:0.002,invalidBelow_mm3:1e-6,
      scope:'Discrete poses only. AABB filters pairs; only measured intersection volume confirms overlap. Boolean errors fail separately. Excludes visual references, tolerances, load and continuous motion.'},samples}
}
export async function runSimulation(dir,config={}){
  keys(config,['extra','tolerances'],'config')
  const read=file=>loadJSON(join(dir,file+'.json'))
  const plan=read('report').selected,intent=read('intent')
  requireValue(plan?.id&&Number.isFinite(plan.H),'Expected a compiled book press')
  const scenes={trim:read('scene'),backing:read('backing/scene'),press:read('press/scene')}
  const toleranceReport=tolerances(plan,config.tolerances)
  const simulation=await simulate(plan,intent,scenes,config.extra)
  for(const [name,data] of Object.entries({simulation,tolerances:toleranceReport}))
    writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n')
  localizeReport(dir)
  return {candidate:plan.id,samples:simulation.samples.length,simulation:simulation.status,tolerances:toleranceReport.status}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    requireValue(process.argv[2]&&process.argv.length<=4,'Usage: node src/simulate.mjs OUT [config.json]')
    const summary=await runSimulation(process.argv[2],process.argv[3]?loadJSON(process.argv[3]):{})
    console.log(JSON.stringify(summary))
    if(summary.simulation!=='pass'||summary.tolerances!=='pass')process.exitCode=4
  }catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=2}
}
