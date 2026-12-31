import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {planarModel} from '../src/planar.mjs'
import {verifyTolerance} from '../src/planar-tolerance.mjs'
import {cosBounds,U} from '../src/planar-bounds.mjs'
const file=n=>fileURLToPath(new URL('../examples/tolerance-'+n+'.json',import.meta.url))
const example=(n='pass')=>JSON.parse(readFileSync(file(n)))
const rad=Math.PI/180
test('exact cardinal cosine and rational enclosures for known angles',()=>{
 const S=10n**27n
 for(const [a,f] of [[0,2],[60,1],[90,0],[120,-1],[180,-2],[270,0],[360,2],[-420,1]]){
  const [lo,hi]=cosBounds(BigInt(a)*U)
  assert(lo<=S*BigInt(f)/2n&&hi>=S*BigInt(f)/2n)
 }
 for(const v of [45,135,-315,765]){
  const [l,h]=cosBounds(BigInt(v)*U)
  assert(2n*l*l<=S*S&&2n*h*h>=S*S||2n*l*l>=S*S&&2n*h*h<=S*S)
 }
})
test('full rotation proof independent of sample count and branch; exact lower bounds',()=>{
 const d=example(),r=verifyTolerance(d)
 assert.equal(r.status,'proved');assert.deepEqual(r.closure.distanceBounds,[81.85,138.15])
 assert.deepEqual(r.closure.margins,{inner:44.72,outer:24.72})
 d.linkage.branch='negative';d.linkage.samples=2
 assert.deepEqual(verifyTolerance(d).closure,r.closure)
 assert.equal(r.fits.margin,.225);assert.equal(r.plates.margin,1.25)
})
test('independent grid audit of bounds and branch altitude, not used as proof',()=>{
 const d=example(),c=verifyTolerance(d).closure
 for(const a of [27.95,28,28.05])for(const g of [109.9,110,110.1])
 for(const b of [99.92,100.08])for(const f of [62.95,63.05])for(let i=0;i<=720;i++){
  const t=(i/2-.35)*rad,x=Math.sqrt(g*g+a*a-2*g*a*Math.cos(t))
  const height=Math.sqrt(((b+f)**2-x*x)*(x*x-(b-f)**2))/(2*x)
  assert(x>=c.distanceBounds[0]-1e-10&&x<=c.distanceBounds[1]+1e-10)
  assert(height>=c.branchAltitudeLower-1e-10)
 }
})
test('nominal passes but midpoint fails; reconstruct lengths and angle and reject actual linkage',()=>{
 const d=example('interior'),r=verifyTolerance(d),w=r.closure.witness
 assert.equal(r.nominalStatus,'pass');assert.equal(r.status,'counterexample')
 assert.equal(w.commandDeg,180);assert.equal(w.reason,'unreachable')
 const link=d.linkage
 for(const edge of link.lengths){
  assert(Math.abs(edge.mm-w.lengths[edge.between])<=d.errors[edge.between]+1e-9)
  edge.mm=w.lengths[edge.between]
 }
 link.joints[3].fixed=[w.lengths.AD,0]
 assert.throws(()=>planarModel(link),{code:'UNREACHABLE'})
 for(const t of link.drivers[0].rangeDeg){
  const x=Math.hypot(w.lengths.AD-w.lengths.AB*Math.cos(t*rad),w.lengths.AB*Math.sin(t*rad))
  assert(x>w.admissibleOpenInterval[0]&&x<w.admissibleOpenInterval[1])
 }
})
test('conservative dependency and no verified failure remain unresolved',()=>{
 const r=verifyTolerance(example('unknown'))
 assert.equal(r.status,'unresolved');assert.equal(r.closure.witness,null)
 assert(r.closure.margins.inner<0)
})
test('pin and layer failures, strict reserve equality and contact',()=>{
 const d=example('fit'),r=verifyTolerance(d)
 assert.equal(r.nominalStatus,'pass');assert.equal(r.closure.status,'proved')
 assert.equal(r.fits.radialClearance,-.025);assert.equal(r.plates.minGap,-.05)
 assert.equal(r.plates.witness.reason,'interference')
 d.fit.axisOffset=.305;d.layers.centerZ=.975
 const q=verifyTolerance(d)
 assert.equal(q.fits.margin,0);assert.equal(q.fits.status,'counterexample')
 assert.equal(q.plates.witness.reason,'contact')
})
test('zero-offset and mounting angles combine at the interior tangent',()=>{
 const d=example('interior')
 d.errors={AB:0,BC:.1,CD:0,AD:0,mountDeg:3,zeroDeg:2}
 d.linkage.drivers[0].rangeDeg=[30,175]
 const r=verifyTolerance(d),w=r.closure.witness
 assert.equal(w.reason,'singular');assert.equal(w.commandDeg,175)
 assert.equal(w.commandDeg+w.zeroDeg-w.mountDeg,180)
 assert.equal(w.zeroDeg,2);assert.equal(w.mountDeg,-3)
})
test('inner tangent, coincident circles, rotated datum and invalid declarations',()=>{
 const d=example()
 d.linkage.lengths[1].mm=145
 assert.equal(verifyTolerance(d).closure.status,'counterexample')
 d.linkage.lengths[0].mm=110;d.linkage.lengths[1].mm=130;d.linkage.lengths[2].mm=130
 assert.equal(verifyTolerance(d).closure.status,'counterexample')
 const y=example();y.linkage.joints[3].fixed=[0,110]
 assert.equal(verifyTolerance(y).status,'proved')
 for(const fn of [d=>delete d.errors.CD,d=>d.errors.zeroDeg=-1,d=>d.fit.axisOffset=.0000001,d=>d.fit.extra=0,d=>d.layers.thickness=4,d=>d.linkage.joints[3].fixed=[80,70]]){
  const a=example();fn(a);assert.throws(()=>verifyTolerance(a))
 }
})
test('actual entry point reports distinct statuses, deterministic evidence and non-overwrite',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fourbar-tolerance-'))
 try{
  const cli=fileURLToPath(new URL('../src/planar-tolerance-cli.mjs',import.meta.url))
  for(const [n,exit] of [['pass',0],['interior',4],['unknown',5],['fit',4]]){
   const out=join(dir,n),run=()=>spawnSync(process.execPath,[cli,file(n),out])
   assert.equal(run().status,exit)
   assert.deepEqual(JSON.parse(readFileSync(join(out,'tolerances.json'))),verifyTolerance(example(n)))
   assert.equal(run().status,2)
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
})
