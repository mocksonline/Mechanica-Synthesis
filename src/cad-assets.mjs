import initOC from 'replicad-opencascadejs'
import {createRequire} from 'node:module'
import {makeBox,makeCylinder,setOC,measureVolume,measureDistanceBetween,exportSTEP} from 'replicad'
import {Matrix4,Quaternion,Vector3} from 'three'
import {ensure} from './assembly.mjs'
import {chainFor} from './cad-motion.mjs'
const require=createRequire(import.meta.url)
let ready
export function initCad(){
  return ready??=initOC({locateFile:()=>require.resolve('replicad-opencascadejs/wasm'),print:()=>{}}).then(setOC)
}
const xyz=(c,s,k)=>c.map((v,i)=>v+k*s[i])
const box=(c,s)=>makeBox(xyz(c,s,-.5),xyz(c,s,.5))
function cut(a,b){
  try{return a.cut(b)}finally{b.delete();a.delete()}
}
const near=(x,y)=>Math.abs(x-y)<1e-6
export function makeAsset(p){
  const asset=p.asset??(p.geometry==='solidBox'?{kind:'box'}:null)
  ensure(asset&&['box','cylinder','plate','tube'].includes(asset.kind),'MISSING_OR_UNKNOWN_ASSET',{id:p.id})
  const c=p.center.toArray(),s=p.size.toArray(),[x,y,z]=c,[l,w,h]=s
  const fields=['kind','bind',...(asset.kind==='tube'?['wall']:[]),...(asset.kind==='plate'?['holes']:[])]
  ensure(Object.keys(asset).every(k=>fields.includes(k)),'UNKNOWN_ASSET_FIELD',{id:p.id})
  ensure(!asset.bind||(typeof asset.bind==='object'&&!Array.isArray(asset.bind)),'INVALID_BIND',{id:p.id})
  const holes=asset.holes??[]
  ensure(s.every(v=>v>=.01&&v<=1e5)&&Array.isArray(holes)&&holes.length<=64,'ASSET_DIMENSIONS',{id:p.id})
  ensure(!holes.length||asset.kind==='plate','INVALID_HOLE_FACE',{id:p.id})
  ensure(p.geometry!=='solidBox'||asset.kind==='box'||(asset.kind==='plate'&&!holes.length),'NONBOX_REQUIRES_ENVELOPE',{id:p.id})
  const interfaces=[]
  function port(name,origin,axis){
    interfaces.push({name,origin,axis})
    const link=asset.bind?.[name]
    if(link===undefined)return
    const f=p.ports.get(link)?.frame
    ensure(f&&new Vector3().setFromMatrixPosition(f).distanceTo(new Vector3(...origin))<1e-6&&
      new Vector3(0,0,1).transformDirection(f).dot(new Vector3(...axis))>1-1e-9,'ASSET_PORT_MISMATCH',{id:p.id,name,link})
  }
  port('top',[x,y,z+h/2],[0,0,1]);port('bottom',[x,y,z-h/2],[0,0,-1])
  let expected=l*w*h,shape
  if(asset.kind==='tube'){
    const t=asset.wall
    ensure(Number.isFinite(t)&&t>0&&2*t<Math.min(w,h),'INVALID_TUBE_WALL',{id:p.id})
    port('start',[x-l/2,y,z],[-1,0,0]);port('end',[x+l/2,y,z],[1,0,0])
    expected-=l*(w-2*t)*(h-2*t)
  }
  if(asset.kind==='cylinder'){
    ensure(l===w,'CYLINDER_DIAMETER',{id:p.id})
    port('axis',c,[0,0,1]);expected=Math.PI*l*l*h/4
  }
  for(const [i,hole] of holes.entries()){
    ensure(hole&&Object.keys(hole).every(k=>['u','v','diameter'].includes(k)),'INVALID_THROUGH_HOLE',{id:p.id,i})
    const {u,v,diameter:d}=hole
    ensure([u,v,d].every(Number.isFinite)&&d>0&&Math.abs(u)+d/2<l/2&&Math.abs(v)+d/2<w/2,'HOLE_OUTSIDE_PLATE',{id:p.id,i})
    for(const prev of holes.slice(0,i))ensure(Math.hypot(u-prev.u,v-prev.v)>(d+prev.diameter)/2,'HOLES_OVERLAP',{id:p.id,i})
    port('hole'+i,[x+u,y+v,z+h/2],[0,0,1]);expected-=Math.PI*d*d*h/4
  }
  for(const name of Object.keys(asset.bind??{}))ensure(interfaces.some(i=>i.name===name),'UNKNOWN_ASSET_INTERFACE',{name})
  try{
    shape=asset.kind==='cylinder'?makeCylinder(l/2,h,[x,y,z-h/2],[0,0,1]):box(c,s)
    if(asset.kind==='tube')shape=cut(shape,box(c,[l+2,w-2*asset.wall,h-2*asset.wall]))
    for(const {u,v,diameter} of holes)shape=cut(shape,makeCylinder(diameter/2,h+2,[x+u,y+v,z-h/2-1],[0,0,1]))
    const volume=measureVolume(shape)
    ensure(volume>0&&Math.abs(volume-expected)<Math.max(1e-6,expected*1e-7),'ASSET_VOLUME',{id:p.id,volume,expected})
    const bounds=shape.boundingBox
    try{
      const [lo,hi]=bounds.bounds
      ensure(c.every((n,i)=>near(lo[i],n-s[i]/2)&&near(hi[i],n+s[i]/2)),'ASSET_BOUNDS',{id:p.id})
    }finally{bounds.delete()}
    return {shape,volume,interfaces,asset}
  }catch(e){try{shape?.delete()}catch{}throw e}
}
export function assetsFor(model,nominal){
  const assets=[]
  try{
    for(const p of model.parts.values()){
      const pose=nominal.placement.find(v=>v.id===p.id)
      const part={id:p.id,name:p.name??p.id,color:p.color??'#7f9fa9',matrix:pose.matrix,size:pose.size,center:pose.center,
        chain:chainFor(p.id,nominal,model.ir.joints),...makeAsset(p)}
      assets.push(part)
      const mesh=part.shape.mesh({tolerance:.03,angularTolerance:.18})
      Object.assign(part,{vertices:Array.from(mesh.vertices),normals:Array.from(mesh.normals),triangles:Array.from(mesh.triangles)})
      ensure(part.triangles.length>0&&part.vertices.every((n,i)=>Math.abs(n-part.center[i%3])<=part.size[i%3]/2+1e-5),'MESH_OUTSIDE_ENVELOPE',{id:p.id})
    }
    return assets
  }catch(e){release(assets);throw e}
}
export function release(items){for(const i of items)i.shape.delete()}
export function placeAssets(assets,solution){
  const placed=[]
  try{
    for(const {id,name,color,shape} of assets){
      const matrix=new Matrix4().fromArray(solution.placement.find(p=>p.id===id).matrix)
      const q=new Quaternion().setFromRotationMatrix(matrix).normalize()
      const v=new Vector3(q.x,q.y,q.z),angle=2*Math.atan2(v.length(),q.w)
      let copy=shape.clone()
      try{
        if(v.length()>1e-13)copy=copy.rotate(angle*180/Math.PI,[0,0,0],v.normalize().toArray())
        copy=copy.translate(new Vector3().setFromMatrixPosition(matrix).toArray())
        placed.push({id,name,color,shape:copy})
      }catch(e){try{copy.delete()}catch{}throw e}
    }
    return placed
  }catch(e){release(placed);throw e}
}
export async function stepFile(placed){
  const blob=exportSTEP(placed.map(p=>({name:p.id+' '+p.name,shape:p.shape,color:p.color})),{unit:'MM',modelUnit:'MM'})
  return Buffer.from(await blob.arrayBuffer())
}
export function inspectSolids(placed){
  const hits=[],unknown=[]
  let pairs=0,booleans=0
  for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){
    const a=placed[i],b=placed[j],pair={a:a.id,b:b.id}
    pairs++
    let common
    try{
      const distance=measureDistanceBetween(a.shape,b.shape)
      ensure(Number.isFinite(distance)&&distance>=0,'INVALID_DISTANCE')
      if(distance>1e-5)continue
      booleans++
      common=a.shape.intersect(b.shape)
      const volume=measureVolume(common)
      ensure(Number.isFinite(volume)&&volume>=-1e-8,'INVALID_INTERSECTION')
      if(volume>1e-6)hits.push({...pair,volume_mm3:volume})
      else unknown.push({...pair,reason:'CONTACT_OR_NEAR',distance_mm:distance,volume_mm3:volume})
    }catch(e){unknown.push({...pair,reason:'KERNEL_ERROR',message:String(e.message??e)})}
    finally{common?.delete()}
  }
  return {status:hits.length?'fail':unknown.length?'unresolved':'pass',pairs,booleans,hits,unknown}
}
