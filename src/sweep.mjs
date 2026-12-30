import {Vector3,Matrix4} from 'three'
import {ensure} from './assembly.mjs'
const eps=1e-7
function obb(p){
  const m=new Matrix4().fromArray(p.matrix)
  const axes=[0,1,2].map(i=>new Vector3().setFromMatrixColumn(m,i).normalize())
  return {...p,axes,center:new Vector3(...p.center).applyMatrix4(m)}
}
// Positive = a separating projection. Negative = penetration on all tested axes.
function sat(a,b){
  const axes=[...a.axes,...b.axes]
  let uncertain=false
  for(const u of a.axes)for(const v of b.axes){
    const n=u.clone().cross(v)
    if(n.lengthSq()>1e-20)axes.push(n.normalize())
    else if(n.lengthSq()>1e-28)uncertain=true
  }
  const d=a.center.clone().sub(b.center)
  const radius=(p,n)=>p.axes.reduce((s,u,i)=>s+Math.abs(n.dot(u))*p.size[i]/2,0)
  let gap=-Infinity,normal
  for(const n of axes){
    const value=Math.abs(n.dot(d))-radius(a,n)-radius(b,n)
    if(value>gap){gap=value;normal=n}
  }
  return {gap,normal,uncertain}
}
export function sweep(model,path,{maxDepth=10,maxSamples=513}={}){
  ensure(Array.isArray(path)&&path.length>=2&&path.length<=64,'INVALID_PATH')
  ensure(Number.isInteger(maxDepth)&&maxDepth>=0&&maxDepth<=18&&Number.isInteger(maxSamples)&&maxSamples>=path.length&&maxSamples<=4097,'SWEEP_BUDGET')
  const points=path.map(q=>{
    ensure(q&&typeof q==='object'&&[...model.drivers.keys()].every(k=>Object.hasOwn(q,k)),'INCOMPLETE_WAYPOINT')
    return model.state(q)
  })
  const pairs=[]
  for(const a of model.parts.keys())for(const b of model.parts.keys())if(a<b)pairs.push([a,b])
  const hits=new Map(),unresolved=new Map(),violations=new Map()
  let samples=0,provenIntervals=0
  function evaluate(q,segment,t){
    const s=model.solve(q)
    samples++
    for(const c of s.checks)if(c.status==='fail'&&!violations.has(c.id))violations.set(c.id,{segment,t,q,check:c})
    return new Map(s.placement.map(p=>[p.id,obb(p)]))
  }
  function inspect(pair,boxes,segment,t,q){
    const [a,b]=pair,x=boxes.get(a),y=boxes.get(b),{gap,normal,uncertain}=sat(x,y)
    if(!uncertain&&gap < -eps&&x.geometry==='solidBox'&&y.geometry==='solidBox'){
      hits.set(pair,{a,b,segment,t,q,projectionOverlap:-gap,method:'solidBox SAT'})
    }
    return {gap,normal}
  }
  for(const [i,q] of points.entries()){
    const segment=Math.max(0,i-1),t=i===0?0:1,boxes=evaluate(q,segment,t)
    for(const pair of pairs)if(!hits.has(pair))inspect(pair,boxes,segment,t,q)
  }
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1],speed=model.speeds(a,b)
    function visit(lo,hi,depth,candidates){
      if(!candidates.length)return
      const t=(lo+hi)/2
      const q=Object.fromEntries(Object.keys(a).map(k=>[k,(1-t)*a[k]+t*b[k]]))
      const boxes=samples<maxSamples?evaluate(q,i,t):null
      const next=[]
      for(const pair of candidates){
        if(hits.has(pair))continue
        const [u,v]=pair
        const {gap,normal}=boxes?inspect(pair,boxes,i,t,q):{gap:null}
        const relative=speed[u].translation.clone().sub(speed[v].translation)
        const projected=normal?Math.abs(relative.dot(normal)):relative.length()
        const bound=(speed[u].speed+speed[v].speed+projected)*(hi-lo)/2
        if(hits.has(pair))continue
        if(boxes&&gap>bound+eps){provenIntervals++;continue}
        if(!boxes||depth===maxDepth||(bound===0&&relative.lengthSq()===0)){
          if(!unresolved.has(pair))unresolved.set(pair,{a:u,b:v,segment:i,interval:[lo,hi],gap,bound,
            reason:!boxes?'SAMPLE_LIMIT':bound===0&&relative.lengthSq()===0?'STATIC_CONTACT_OR_ENVELOPE':'DEPTH_LIMIT'})
        }else next.push(pair)
      }
      if(next.length){visit(lo,t,depth+1,next);visit(t,hi,depth+1,next)}
    }
    visit(0,1,0,pairs)
  }
  for(const pair of hits.keys())unresolved.delete(pair)
  return {status:hits.size||violations.size?'fail':unresolved.size?'unresolved':'pass',
    path:points,maxSamples,maxDepth,samples,provenIntervals,hits:[...hits.values()],
    unresolved:[...unresolved.values()],sampledConstraintFailures:[...violations.values()],
    scope:'Piecewise-linear driver path only. Separation via midpoint SAT axis and conservative point-speed bounds. Only solid boxes confirm overlap. Envelope overlap, touching or exhausted budget cannot prove clearance. Functional checks sampled only; no tolerance, load or manufacturing proof.'}
}
