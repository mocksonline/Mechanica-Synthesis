import {Matrix4,Vector3} from 'three'
// Product of world-space joint motions about their nominal axes, root first.
export function motionMatrix(part,q){
  const m=new Matrix4()
  for(const j of part.chain){
    const value=(q[j.driver]-j.zero)*j.ratio
    const axis=new Vector3(...j.axis).normalize()
    if(j.kind==='prismatic')m.multiply(new Matrix4().makeTranslation(...axis.multiplyScalar(value).toArray()))
    else{
      const center=new Vector3(...j.origin)
      m.multiply(new Matrix4().makeTranslation(...center.toArray()))
       .multiply(new Matrix4().makeRotationAxis(axis,value*Math.PI/180))
       .multiply(new Matrix4().makeTranslation(...center.negate().toArray()))
    }
  }
  return m.multiply(new Matrix4().fromArray(part.matrix))
}
export function chainFor(id,nominal,joints){
  const chain=[]
  while(true){
    const joint=joints.find(j=>j.to.split(':')[0]===id)
    if(!joint)break
    if(joint.kind!=='fixed'){
      const port=nominal.placement.find(p=>p.id===id).ports.find(p=>p.id===joint.to.split(':')[1])
      chain.unshift({kind:joint.kind,driver:joint.driver,zero:nominal.q[joint.driver],
        ratio:joint.ratio??1,axis:port.axis,origin:port.origin})
    }
    id=joint.from.split(':')[0]
  }
  return chain
}
