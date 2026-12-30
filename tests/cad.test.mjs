import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {importSTEP,measureVolume} from 'replicad'
import {assembly} from '../src/assembly.mjs'
import {buildCad} from '../src/cad-cli.mjs'
import {chainFor,motionMatrix} from '../src/cad-motion.mjs'
import {initCad,makeAsset} from '../src/cad-assets.mjs'
const read=name=>JSON.parse(readFileSync(new URL('../examples/cad-'+name+'.json',import.meta.url)))
const near=(a,b)=>assert(Math.abs(a-b)<1e-5,a+' vs '+b)
test('nominal CAD, local mesh, world bounds and STEP reimport',async()=>{
 const {step,scene,report}=await buildCad(read('stage'))
 assert.equal(report.status,'pass');assert.equal(report.samples.length,17)
 const body=await importSTEP(new Blob([step]))
 try{
  near(measureVolume(body),scene.parts.reduce((n,p)=>n+p.volume,0))
  const bounds=body.boundingBox
  try{bounds.bounds.flat().forEach((v,i)=>near(v,[-175,-32,-5,175,69,28][i]))}finally{bounds.delete()}
 }finally{body.delete()}
 const part=id=>scene.parts.find(p=>p.id===id)
 near(part('rail').volume,350*(200-16*6))
 near(part('slide').volume,20*18*10-2*Math.PI*2.5**2*10)
 assert.equal(part('rail').interfaces.find(p=>p.name==='end').origin[0],175)
 assert(scene.parts.every(p=>p.vertices.length>0&&p.triangles.length>0&&p.vertices.length===p.normals.length))
})
test('real interior collision between safe keyframes',async()=>{
 const {report:r}=await buildCad(read('crash'))
 assert.equal(r.status,'fail')
 assert.equal(r.envelope,'unresolved')
 assert(r.samples.filter(s=>s.source.startsWith('路点')||s.source==='名义姿态').every(s=>s.status==='pass'))
 assert(r.samples.some(s=>s.brep.hits.some(h=>h.a==='slide'&&h.b==='stop'&&h.volume_mm3>300)))
})
test('touching does not pass, conservative overlap does not become a CAD collision',async()=>{
 const contact=(await buildCad(read('contact'))).report
 assert.equal(contact.status,'unresolved')
 assert.equal(contact.samples[0].brep.unknown[0].reason,'CONTACT_OR_NEAR')
 const {report,step}=await buildCad(read('clearance'))
 assert.equal(report.status,'unresolved');assert.equal(report.envelope,'unresolved');assert.equal(report.brep,'pass')
 const body=await importSTEP(new Blob([step]))
 const bounds=body.boundingBox
 try{bounds.bounds.flat().forEach((v,i)=>near(v,[-55,-10,-10,55,10,10][i]))}finally{bounds.delete();body.delete()}
})
test('reject invalid dimensions, hole declarations, underbounds and interface mismatch',async()=>{
 await initCad()
 for(const [id,change,code] of [
  ['rail',p=>p.asset.wall=6,'INVALID_TUBE_WALL'],
  ['rail',p=>p.asset.bind.start='right','ASSET_PORT_MISMATCH'],
  ['slide',p=>p.asset.holes[1].u=-5,'HOLES_OVERLAP'],
  ['slide',p=>p.asset.holes[0].depth=1,'INVALID_THROUGH_HOLE'],
  ['slide',p=>p.asset.holes[0].u=10,'HOLE_OUTSIDE_PLATE'],
  ['stop',p=>p.geometry='solidBox','NONBOX_REQUIRES_ENVELOPE'],
  ['stop',p=>p.size.x=9,'CYLINDER_DIAMETER']]){
  const p=assembly(read('stage')).parts.get(id);change(p);assert.throws(()=>makeAsset(p),e=>e.code===code)
 }
})
test('arbitrary world frame, negative ratio and shared drivers agree with original solver',()=>{
 const d=read('stage')
 d.parts[0].ground={axis:[1,1,1],x:[1,-1,0],origin:[30,31,32]}
 d.joints[1].opposed=true;d.joints[1].clockDeg=37;d.joints[1].offset=6;d.joints[1].ratio=-2
 const model=assembly(d),nom=model.solve()
 for(const q of [{stroke:33.3,turn:25},{stroke:-86,turn:152}]){
  const expected=model.solve(q)
  for(const item of nom.placement){
   const transformed=motionMatrix({...item,chain:chainFor(item.id,nom,d.joints)},q)
   const exact=expected.placement.find(p=>p.id===item.id)
   transformed.elements.forEach((v,i)=>near(v,exact.matrix[i]))
  }
 }
})
