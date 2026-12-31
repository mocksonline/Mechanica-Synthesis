import {Matrix4} from 'three'
import {solvePlanar} from './planar.mjs'
export function poseMatrix(item,pose){
  const [x,y]=pose.points[item.start]
  if(!item.end)return new Matrix4().makeTranslation(x,y,item.z)
  const [u,v]=pose.points[item.end]
  return new Matrix4().makeRotationZ(Math.atan2(v-y,u-x)).setPosition((x+u)/2,(y+v)/2,item.z)
}
export function motionMatrix(part,q){
  // The viewer uses tiny out-of-range differences for drag derivatives.
  const m=part.loop
  return poseMatrix(part.location,solvePlanar(m,Math.max(m.lo,Math.min(m.hi,q.theta))))
}
