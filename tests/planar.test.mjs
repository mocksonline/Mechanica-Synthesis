import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {Vector3} from 'three'
import {importSTEP,measureVolume} from 'replicad'
import {initCad} from '../src/cad-assets.mjs'
import {planarModel,solvePlanar} from '../src/planar.mjs'
import {motionMatrix} from '../src/planar-motion.mjs'
const file=n=>fileURLToPath(new URL('../examples/planar-'+n+'.json',import.meta.url))
const read=f=>JSON.parse(readFileSync(f))
const example=(n='rocker')=>read(file(n))
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' != '+b)
test('both signed assemblies close throughout one turn without jumps',()=>{
 for(const branch of ['positive','negative']){
  const m=planarModel({...example(),branch})
  assert.equal(m.mobility.beforeDrive,1);assert.equal(m.mobility.afterDrive,0)
  let prev
  for(let i=0;i<=720;i++){
   const p=solvePlanar(m,i/2)
   assert(p.residual<1e-9&&p.orientation*m.sign>0)
   if(prev)for(const key of ['BC','DC'])assert(Math.abs(p.angles[key]-prev.angles[key])<1)
   prev=p
  }
  const first=solvePlanar(m,0)
  near(prev.points.C[0],first.points.C[0]);near(prev.points.C[1],first.points.C[1])
  assert.throws(()=>solvePlanar(m,361),{code:'RANGE'})
 }
})
test('parallelogram keeps its platform parallel to a translated and rotated ground',()=>{
 const d=example('platform')
 d.joints[3].fixed=[10,130];d.drivers[0]={link:'AB',rangeDeg:[115,235],valueDeg:175}
 const m=planarModel(d)
 for(let theta=115;theta<=235;theta++){
  const p=solvePlanar(m,theta)
  near(p.angles.BC,90);near(p.angles.DC,theta)
  near(p.points.C[1]-p.points.B[1],110)
 }
})
test('continuous angle lift when input link exceeds ground span',()=>{
 const d=example();d.joints[3].fixed=[28,0];d.lengths[3].mm=28;d.lengths[0].mm=110
 const m=planarModel(d)
 for(const k of ['BC','DC'])near(solvePlanar(m,360).angles[k]-solvePlanar(m,0).angles[k],360)
})
test('strict interval rejects inaccessible and tangent interiors despite valid endpoints',()=>{
 const d=example('unreachable')
 assert.throws(()=>planarModel(d),e=>e.code==='UNREACHABLE'&&e.detail.margins.outer===-5)
 for(const a of [30,330]){
  const local=structuredClone(d)
  local.drivers[0]={link:'AB',rangeDeg:[a-1,a+1],valueDeg:a}
  assert(solvePlanar(planarModel(local),a).residual<1e-8)
 }
 d.lengths[1].mm=75
 assert.throws(()=>planarModel(d),{code:'SINGULAR'})
 const p=example('platform');p.drivers[0].rangeDeg=[0,145]
 assert.throws(()=>planarModel(p),{code:'SINGULAR'})
})
test('underconstraint, overconstraint, redundancy, conflicting lengths and branch diagnostics',()=>{
 for(const [code,mutate] of [
  ['UNDERCONSTRAINED',d=>d.drivers=[]],['UNDERCONSTRAINED',d=>d.lengths.shift()],
  ['OVERCONSTRAINED',d=>d.drivers.push(d.drivers[0])],['OVERCONSTRAINED',d=>d.joints[2].fixed=[0,1]],
  ['REDUNDANT',d=>d.lengths.push({between:'BA',mm:28})],['CONFLICT',d=>d.lengths.push({between:'BA',mm:29})],
  ['CONFLICT',d=>d.lengths[3].mm=111],['BRANCH',d=>delete d.branch],['SAMPLE_LIMIT',d=>d.samples=100]
 ]){
  const d=example();mutate(d);assert.throws(()=>planarModel(d),{code})
 }
})
test('real CLI, STEP round trip and off-grid local bore axes coincide with solved pivot positions',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'four-bar-'))
 const cli=fileURLToPath(new URL('../src/planar-cli.mjs',import.meta.url))
 const run=n=>spawnSync(process.execPath,[cli,file(n),join(tmp,n)],{encoding:'utf8'})
 try{
  const result=run('platform');assert.equal(result.status,0,result.stderr+result.stdout)
  const scene=read(join(tmp,'platform/scene.json')),r=read(join(tmp,'platform/report.json'))
  assert.equal(r.samples.length,9);assert.equal(r.brep,'pass')
  const theta=79.123,p=solvePlanar(planarModel(example('platform')),theta)
  for(const part of scene.parts){
   const matrix=motionMatrix(part,{theta})
   const targets=[part.location.start,part.location.end].filter(Boolean)
   targets.forEach((key,i)=>{
    const x=targets.length===1?0:part.asset.holes[i].u
    const v=new Vector3(x,0,0).applyMatrix4(matrix)
    near(v.x,p.points[key][0]);near(v.y,p.points[key][1])
   })
  }
  await initCad()
  const shape=await importSTEP(new Blob([readFileSync(join(tmp,'platform/assembly.step'))]))
  try{near(measureVolume(shape),scene.parts.reduce((s,p)=>s+p.volume,0))}finally{shape.delete()}
  assert.equal(run('unreachable').status,4)
  assert.equal(read(join(tmp,'unreachable/report.json')).code,'UNREACHABLE')
  assert(!existsSync(join(tmp,'unreachable/assembly.step')))
 }finally{rmSync(tmp,{recursive:true,force:true})}
})
