// Directed rigid frames. Local +Z is the joint axis / face normal, +X clocks it.
import {Matrix4,Vector3} from 'three'
import {defaultTypes,defaultComponents} from './catalog.mjs'
const V=(a)=>new Vector3(...a),M=()=>new Matrix4(),Z=new Vector3(0,0,1)
const rad=Math.PI/180
export function ensure(ok,code,detail={}){
  if(!ok)throw Object.assign(new Error(code),{code,detail})
}
const finite=(x,label)=>{ensure(Number.isFinite(x)&&Math.abs(x)<=1e9,'INVALID_NUMBER',{label,x});return x}
const valid=id=>typeof id==='string'&&/^[a-zA-Z_][\w.-]*$/.test(id)&&!Object.hasOwn(Object.prototype,id)
function index(items,label){
  ensure(Array.isArray(items),'EXPECTED_ARRAY',{label})
  const map=new Map()
  for(const x of items){ensure(valid(x?.id)&&!map.has(x.id),'INVALID_OR_DUPLICATE_ID',{label,id:x?.id});map.set(x.id,x)}
  return map
}
function parameters(defs){
  const values=Object.create(null),active=new Set()
  function get(name){
    ensure(valid(name)&&Object.hasOwn(defs,name),'UNKNOWN_PARAMETER',{name})
    if(Object.hasOwn(values,name))return values[name]
    ensure(!active.has(name),'PARAMETER_CYCLE',{name})
    active.add(name)
    values[name]=scalar(defs[name])
    active.delete(name)
    return values[name]
  }
  function scalar(x){
    if(typeof x==='string'&&x[0]==='$')return get(x.slice(1))
    if(Array.isArray(x)&&x.length===3){
      const [op,left,right]=x,a=scalar(left),b=scalar(right)
      const fn=new Map([['+',()=>a+b],['-',()=>a-b],['*',()=>a*b],['/',()=>a/b]]).get(op)
      ensure(fn,'UNKNOWN_EXPRESSION',{op})
      return finite(fn(),op)
    }
    return finite(x,'scalar')
  }
  for(const k of Object.keys(defs).sort())get(k)
  function resolve(x){
    if(typeof x==='string'&&x.startsWith('$'))return scalar(x)
    if(Array.isArray(x))return ['+','-','*','/'].includes(x[0])?scalar(x):x.map(resolve)
    if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,resolve(v)]))
    return x
  }
  return {values,resolve}
}
function vec(a){
  ensure(Array.isArray(a)&&a.length===3,'EXPECTED_XYZ',{a})
  return V(a.map(n=>finite(n,'coordinate')))
}
function frame({origin=[0,0,0],axis=[0,0,1],x=[1,0,0]}={}){
  const z=vec(axis).normalize(),u=vec(x).normalize()
  ensure(z.lengthSq()>.99&&u.lengthSq()>.99&&Math.abs(z.dot(u))<1e-8,'INVALID_FRAME',{axis,x})
  const y=z.clone().cross(u).normalize()
  return M().makeBasis(y.clone().cross(z),y,z).setPosition(vec(origin))
}
const point=m=>new Vector3().setFromMatrixPosition(m)
const axis=m=>Z.clone().transformDirection(m)
function delta(a,b){
  const m=a.clone().invert().multiply(b),e=m.elements
  return {distance:point(m).length(),angleDeg:Math.acos(Math.max(-1,Math.min(1,(e[0]+e[5]+e[10]-1)/2)))/rad}
}
function mergePorts(base,local){
  const ports=new Map(base)
  for(const [k,v] of index(local??[],'ports'))ports.set(k,{...ports.get(k),...v})
  return ports
}
export function assembly(doc,{types=defaultTypes(),components=defaultComponents()}={}){
  ensure(doc?.schema==='mechanica.assembly/0.3','INVALID_SCHEMA')
  const {values,resolve}=parameters(doc.parameters??{})
  const ir=resolve(doc),templates=index(ir.templates??[],'templates'),catalog=index(components,'catalog')
  const built=new Map(),resolving=new Set()
  function inherit(id){
    if(built.has(id))return built.get(id)
    ensure(templates.has(id),'UNKNOWN_TEMPLATE',{id})
    ensure(!resolving.has(id),'TEMPLATE_CYCLE',{id})
    resolving.add(id)
    const raw=templates.get(id),base=raw.extends?inherit(raw.extends):{}
    const t={...base,...raw,ports:mergePorts(base.ports,raw.ports)}
    built.set(id,t);resolving.delete(id);return t
  }
  for(const id of templates.keys())inherit(id)
  const parts=index(ir.parts,'parts'),drivers=index(ir.drivers??[],'drivers')
  ensure(parts.size>0&&parts.size<=128,'PART_LIMIT')
  for(const [id,p] of parts){
    const t=p.template?inherit(p.template):{}
    const def={...t,...p},ports=mergePorts(t.ports,p.ports)
    ensure(def.ground===undefined||(def.ground&&typeof def.ground==='object'&&!Array.isArray(def.ground)),'INVALID_GROUND',{id})
    for(const port of ports.values())delete port.catalog
    if(def.component){
      ensure(catalog.has(def.component),'UNKNOWN_COMPONENT',{id})
      def.record=catalog.get(def.component)
      const {ports:interfaces}=types.validate(def.record)
      for(const port of interfaces)if(ports.has(port.id)){
        const local=ports.get(port.id)
        ensure(!local.kind||local.kind===port.kind,'INCOMPATIBLE_PORT',{id,port:port.id})
        ports.set(port.id,{...local,...port,catalog:true})
      }
    }
    for(const port of ports.values()){
      ensure(typeof port.kind==='string'&&port.kind,'MISSING_PORT_KIND',{id,port:port.id})
      port.frame=frame(port)
    }
    const size=vec(def.size)
    ensure(size.toArray().every(n=>n>0),'INVALID_SIZE',{id})
    ensure(['solidBox','envelope'].includes(def.geometry),'GEOMETRY_KIND',{id})
    parts.set(id,{...def,ports,size,center:vec(def.center??[0,0,0])})
  }
  function endpoint(ref){
    const [id,key,...more]=typeof ref==='string'?ref.split(':'):[]
    const part=parts.get(id),port=part?.ports.get(key)
    ensure(port&&!more.length,'UNKNOWN_PORT',{ref})
    return {id,part,port}
  }
  const roots=new Map(),used=new Set(),pending=[],edges=[],remaining=new Set(parts.keys())
  for(const [id,p] of parts)if(p.ground){roots.set(id,frame(p.ground));remaining.delete(id)}
  for(const d of drivers.values()){
    ensure(['mm','deg'].includes(d.unit)&&Array.isArray(d.range)&&d.range.length===2,'INVALID_DRIVER',{id:d.id})
    const [a,b]=d.range.map(n=>finite(n,d.id))
    ensure(a<b&&finite(d.value,d.id)>=a&&d.value<=b,'DRIVER_RANGE',{id:d.id})
  }
  for(const [id,j] of index(ir.joints,'joints')){
    const a=endpoint(j.from),b=endpoint(j.to)
    ensure(['fixed','prismatic','revolute'].includes(j.kind),'JOINT_KIND',{id})
    if(a.port.catalog&&b.port.catalog){
      const c=types.compatible(a.part.record,a.port.id,b.part.record,b.port.id)
      ensure(c.compatible,c.reason,{id})
    }else ensure(a.port.kind===b.port.kind,'PORT_KIND_MISMATCH',{id})
    ensure(j.opposed===undefined||typeof j.opposed==='boolean','INVALID_OPPOSED',{id})
    const driver=drivers.get(j.driver)
    if(j.kind!=='fixed'){
      ensure(driver,'UNDERCONSTRAINED',{id,missing:j.driver??'driver'})
      ensure(driver.unit===(j.kind==='prismatic'?'mm':'deg'),'DRIVER_UNIT',{id})
      used.add(j.driver)
    }else ensure(j.driver===undefined,'FIXED_DRIVER',{id})
    const ratio=finite(j.ratio??1,id),offset=finite(j.offset??0,id)
    ensure(ratio!==0,'ZERO_RATIO',{id})
    const base=a.port.frame.clone().multiply(M().makeTranslation(0,0,offset))
      .multiply(M().makeRotationZ(finite(j.clockDeg??0,id)*rad))
    if(j.opposed)base.multiply(M().makeRotationX(Math.PI))
    pending.push({id,kind:j.kind,driver:j.driver,ratio,a:a.id,b:b.id,base,tail:b.port.frame.clone().invert()})
  }
  for(const d of drivers.keys())ensure(used.has(d),'UNUSED_DRIVER',{id:d})
  pending.sort((a,b)=>a.id<b.id?-1:1)
  const extras=[]
  while(pending.length){
    const i=pending.findIndex(e=>!remaining.has(e.a))
    if(i<0)break
    const [e]=pending.splice(i,1)
    if(!remaining.delete(e.b))extras.push(e)
    else edges.push(e)
  }
  ensure(!remaining.size,'UNDERCONSTRAINED',{unlocated:[...remaining],unrooted:pending.map(e=>e.id)})
  if(ir.freeTolerance)for(const [key,value] of Object.entries(ir.freeTolerance)){
    ensure(['mm','deg'].includes(key)&&finite(value,key)>=0&&(key!=='deg'||value<=90),'INVALID_TOLERANCE',{key})
  }
  const checks=[...index(ir.checks??[],'checks').values()].map(c=>{
    ensure(['parallel','coaxial','distance','plane','position'].includes(c.kind),'CHECK_KIND',{id:c.id})
    const tol=finite(c.tolerance??ir.freeTolerance?.mm??0,c.id)
    const angleTol=finite(c.angleToleranceDeg??ir.freeTolerance?.deg??0,c.id)
    ensure(tol>=0&&angleTol>=0&&angleTol<=90,'INVALID_TOLERANCE',{id:c.id})
    const target=finite(c.target??0,c.id)
    ensure(!target||['plane','distance'].includes(c.kind),'UNEXPECTED_TARGET',{id:c.id})
    ensure(c.kind!=='distance'||target>=0,'INVALID_DISTANCE',{id:c.id})
    return {...c,tol,angleTol,target,a:endpoint(c.from),b:endpoint(c.to)}
  })
  function state(input={}){
    for(const k of Object.keys(input))ensure(drivers.has(k),'UNKNOWN_DRIVER',{k})
    return Object.fromEntries([...drivers].map(([k,d])=>{
      const v=finite(Object.hasOwn(input,k)?input[k]:d.value,k)
      ensure(v>=d.range[0]&&v<=d.range[1],'DRIVER_RANGE',{k,v})
      return [k,v]
    }))
  }
  function solve(input={}){
    const q=state(input),frames=new Map(roots)
    function place(e){
      const v=e.kind==='fixed'?0:finite(e.ratio*q[e.driver],e.id)
      const motion=e.kind==='revolute'?M().makeRotationZ(v*rad):M().makeTranslation(0,0,v)
      return frames.get(e.a).clone().multiply(e.base).multiply(motion).multiply(e.tail)
    }
    for(const e of edges)frames.set(e.b,place(e))
    for(const e of extras){
      const error=delta(frames.get(e.b),place(e))
      ensure(false,error.distance>1e-7||error.angleDeg>1e-5?'CONSTRAINT_CONFLICT':'OVERCONSTRAINED',{joint:e.id,part:e.b,...error})
    }
    const reports=checks.map(c=>{
      const world=({id,port})=>frames.get(id).clone().multiply(port.frame)
      const a=world(c.a),b=world(c.b),z=axis(a),w=axis(b),v=point(b).sub(point(a))
      const angle=Math.atan2(z.clone().cross(w).length(),Math.abs(z.dot(w)))/rad
      const angleError=['parallel','coaxial','plane'].includes(c.kind)?angle:0
      const distance={parallel:0,coaxial:v.clone().cross(z).length(),distance:v.length(),position:v.length(),plane:v.dot(z)}[c.kind]
      const residual=Math.abs(distance-(['plane','distance'].includes(c.kind)?c.target:0))
      return {id:c.id,kind:c.kind,distance,residual,tolerance:c.tol,angleError,angleToleranceDeg:c.angleTol,
        status:residual<=c.tol+1e-9&&angleError<=c.angleTol+1e-9?'pass':'fail'}
    })
    const placement=[...parts.values()].map(p=>{
      const f=frames.get(p.id)
      return {id:p.id,component:p.component,geometry:p.geometry,size:p.size.toArray(),center:p.center.toArray(),
        matrix:f.toArray(),origin:point(f).toArray(),ports:[...p.ports.values()].map(port=>{
          const m=f.clone().multiply(port.frame)
          return {id:port.id,kind:port.kind,role:port.role,origin:point(m).toArray(),axis:axis(m).toArray()}
        })}
    })
    return {status:reports.some(c=>c.status==='fail')?'fail':'pass',q,placement,checks:reports}
  }
  // Upper bound on displacement per unit path time for any point of each box.
  function speeds(start,end){
    const parents=new Map(edges.map(e=>[e.b,e])),a=state(start),b=state(end),result={}
    // Leading translations without varying upstream rotation have constant
    // world velocity. Only their projection along the separating axis matters.
    const fixedOrientation=new Map(roots),linear=new Map()
    for(const e of edges){
      if(!fixedOrientation.has(e.a))continue
      const parent=fixedOrientation.get(e.a).clone().multiply(e.base)
      const change=e.kind==='fixed'?0:(b[e.driver]-a[e.driver])*e.ratio
      if(e.kind==='revolute'&&change!==0)continue
      if(e.kind==='prismatic')linear.set(e.b,axis(parent).multiplyScalar(change))
      if(e.kind==='revolute')parent.multiply(M().makeRotationZ(a[e.driver]*e.ratio*rad))
      fixedOrientation.set(e.b,parent.multiply(e.tail))
    }
    for(const p of parts.values()){
      let length=p.center.length()+p.size.length()/2,speed=0
      const translation=new Vector3()
      for(let edge=parents.get(p.id);edge;edge=parents.get(edge.a)){
        length+=point(edge.tail).length()
        if(edge.kind!=='fixed'){
          const u=a[edge.driver]*edge.ratio,v=b[edge.driver]*edge.ratio
          if(edge.kind==='revolute')speed+=Math.abs(v-u)*rad*length
          else{
            if(linear.has(edge.b))translation.add(linear.get(edge.b))
            else speed+=Math.abs(v-u)
            length+=Math.max(Math.abs(u),Math.abs(v))
          }
        }
        length+=point(edge.base).length()
      }
      result[p.id]={speed,translation}
    }
    return result
  }
  return {parameters:values,parts,drivers,solve,state,speeds,ir}
}
