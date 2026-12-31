import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {optimizeTolerance} from '../src/tolerance-routes.mjs'
const file=n=>fileURLToPath(new URL('../examples/route-'+n+'.json',import.meta.url))
const read=f=>JSON.parse(readFileSync(f))
const sample=()=>read(file('standard'))
test('cost selection, margins, nominal counterexample and immutable geometry',()=>{
 const d=sample(),copy=structuredClone(d),r=optimizeTolerance(d)
 assert.deepEqual(d,copy);assert.equal(r.candidates.length,12)
 assert.equal(r.selected.priceFen,12000);assert.equal(r.selected.premiumFen,6200)
 const cheap=r.candidates.find(c=>c.id==='basic|normal|jig')
 assert.equal(cheap.nominal,'pass');assert.equal(cheap.proof,'counterexample')
 assert.equal(cheap.deltaVsSelectedFen,-4300);assert.equal(cheap.eligible,false)
 assert(r.candidates.every(c=>!c.eligible||c.proof==='proved'))
 const tight=optimizeTolerance(read(file('tight')))
 assert.equal(tight.selected.priceFen,12950);assert.equal(tight.selected.marginsMM.radial,.025)
 assert.equal(optimizeTolerance(read(file('infeasible'))).selected,null)
})
test('unresolved is rejected even when cheapest and policy-compliant',()=>{
 const d=sample(),u=read(new URL('../examples/tolerance-unknown.json',import.meta.url))
 d.linkage=u.linkage
 const m=d.options.machining[0],i=d.options.installation[1]
 Object.assign(m.errors,{AB:3,BC:0,CD:0});Object.assign(i.errors,{AD:3,mountDeg:0,zeroDeg:0})
 d.options={machining:[m],pins:[d.options.pins[0]],installation:[i]}
 const r=optimizeTolerance(d)
 assert.equal(r.selected,null);assert.equal(r.candidates[0].proof,'unresolved')
 assert.deepEqual(r.candidates[0].reasons.map(e=>e.code),['CLOSURE_UNKNOWN'])
})
test('face limits, process whitelist, stable tie break, invalid inputs',()=>{
 const d=sample(),r=optimizeTolerance(d)
 const flip=r.candidates.find(c=>c.id==='flip|normal|jig')
 assert.equal(flip.proof,'proved');assert.deepEqual(flip.reasons.map(e=>e.code),['FACE','FACE_LIMIT'])
 assert(r.candidates[0].reasons.some(e=>e.code==='PROCESS'))
 d.options.pins[1].priceFen=800
 const a=optimizeTolerance(d)
 for(const list of Object.values(d.options))list.reverse()
 assert.deepEqual(optimizeTolerance(d).candidates,a.candidates)
 assert.equal(a.selected.id,'precise|normal|jig')
 for(const change of [x=>x.options.pins[0].priceFen=-1,x=>x.options.installation[0].errors.AD=-1,x=>x.options.pins[0].errors.AB=1,x=>x.options.pins=Array(100).fill(x.options.pins[0])]){
   const x=sample();change(x);assert.throws(()=>optimizeTolerance(x))
 }
})
test('actual CLI only writes reviews, no manufacturing package for infeasible input',()=>{
 const tmp=mkdtempSync(join(tmpdir(),'routes-'))
 try{
  for(const name of ['standard','tight','infeasible']){
   const out=join(tmp,name)
   const result=spawnSync(process.execPath,[fileURLToPath(new URL('../src/tolerance-routes.mjs',import.meta.url)),file(name),out])
   assert.equal(result.status,name==='infeasible'?4:0)
   assert.deepEqual(readdirSync(out).sort(),['review.txt','routes.json'])
   assert.deepEqual(read(join(out,'routes.json')),optimizeTolerance(read(file(name))))
  }
 }finally{rmSync(tmp,{recursive:true,force:true})}
})
