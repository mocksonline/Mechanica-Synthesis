import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,existsSync,writeFileSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {enumerateFunctions,normalizeFunction} from '../src/function-rules.mjs'
import {assembly} from '../src/assembly.mjs'
import {defaultComponents} from '../src/catalog.mjs'
const example=(name='function')=>fileURLToPath(new URL('../examples/stop-'+name+'.json',import.meta.url))
const read=f=>JSON.parse(readFileSync(f))
const intent=()=>read(example())
const choices=d=>enumerateFunctions(d).candidates
const best=d=>choices(d).find(c=>!c.record.errors.length)
const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' != '+y)
test('function only graph -> deterministic routes and trace',()=>{
 const d=intent()
 assert(!('parts' in d));assert(!('joints' in d))
 const a=choices(d);assert.equal(a.length,4)
 assert.deepEqual(a,choices(d))
 assert.equal(a[0].record.id,'single-cnc')
 assert(a[0].record.selectedRoute.includes('indicator=fdm'))
 assert.equal(a[0].doc.parts.find(p=>p.id==='indicator').loadRole,'non_load_bearing')
 assert.deepEqual(a[0].record.trace.flatMap(t=>t.parts).sort(),a[0].doc.parts.map(p=>p.id).sort())
 d.functions.reverse();d.relations.reverse()
 assert.deepEqual(best(d).doc,a[0].doc)
})
test('centimetres and inches propagate to identical lengths; angles stay degrees',()=>{
 for(const [units,factor] of [['cm',10],['in',25.4]]){
  const d=intent();d.units=units
  d.workspace=d.workspace.map(n=>n/factor)
  d.functions[2].width/=factor;d.functions[2].height/=factor
  d.relations[0].range=d.relations[0].range.map(n=>n/factor)
  d.tolerance.faceError/=factor;d.tolerance.clearance/=factor
  assert.deepEqual(normalizeFunction(d),normalizeFunction(intent()))
  assert.deepEqual(best(d).doc,best(intent()).doc)
 }
})
test('unmatched port or unknown stock has no implicit dimensional fallback',()=>{
 const catalog=defaultComponents()
 catalog.find(c=>c.id==='demo-MGN12-block').series='wrong'
 assert.throws(()=>enumerateFunctions(intent(),catalog),{code:'NO_GUIDE'})
 const unknown=defaultComponents()
 unknown.find(c=>c.id==='demo-MGN12-rail').id='unknown'
 assert.throws(()=>enumerateFunctions(intent(),unknown),{code:'NO_GUIDE'})
})
test('constraints change structure, process, price and motion',()=>{
 const d=intent()
 d.tolerance.faceError=.22
 const twin=best(d)
 assert.equal(twin.record.id,'twin-cnc')
 assert.equal(twin.doc.parts.find(p=>p.id==='bridge').asset.holes.length,4)
 const solver=assembly(twin.doc)
 for(const x of [-110,0,110])for(const angle of [-25,0,25]){
  const pose=solver.solve({travel:x,angle})
  assert.equal(pose.status,'pass')
  for(const p of pose.placement.filter(p=>p.id.startsWith('block')))near(p.origin[0],x)
  const contact=pose.placement.find(p=>p.id==='face').ports.find(p=>p.id==='contact')
  near(contact.origin[0],x+4*Math.cos(angle*Math.PI/180))
  near(contact.origin[1],4*Math.sin(angle*Math.PI/180))
  near(contact.axis[0],Math.cos(angle*Math.PI/180))
 }
 const fixed=best(read(example('fixed')))
 assert.equal(fixed.record.id,'single-purchased')
 assert.equal(fixed.doc.drivers.length,1)
 assert.equal(fixed.doc.joints.find(j=>j.id==='faceJoint').kind,'fixed')
 const p=intent();p.policy.maxSetupDirections=0;p.policy.allow=['purchased','cut','cnc']
 assert.equal(best(p).record.id,'single-purchased')
 assert(!best(p).record.selectedRoute.includes('fdm'))
})
test('hard constraints and invalid graphs reject before geometry',()=>{
 for(const [mutate,code] of [
  [d=>d.workspace[1]=35,'WORKSPACE_Y'],[d=>d.workspace[2]=59,'WORKSPACE_Z'],
  [d=>d.tolerance.clearance=.9,'CLEARANCE'],[d=>d.tolerance.angleDeg=.01,'ANGLE_ERROR'],
  [d=>d.policy.allow=['purchased'],'FORBIDDEN_PROCESS'],[d=>d.policy.budgetCNY=10,'COST_LIMIT'],
  [d=>d.relations[0].range=[-155,155],'TRAVEL']]){
  const d=intent();mutate(d)
  assert(choices(d).every(c=>c.record.errors.some(e=>e.code===code)),code)
 }
 for(const change of [d=>d.units='m',d=>d.parts=[],d=>d.relations[0].axis='Y',d=>d.relations[1].from='bench',
  d=>d.relations[0].range=[20,10],d=>d.functions[2].id='bench',d=>d.tolerance.faceError=-1]){
  const d=intent();change(d);assert.throws(()=>normalizeFunction(d))
 }
})
test('actual CLI selects one CAD candidate, respects no-overwrite and rejects infeasible without STEP',()=>{
 const dir=mkdtempSync(join(tmpdir(),'functional-stop-'))
 const cli=fileURLToPath(new URL('../src/function-cli.mjs',import.meta.url))
 const run=(input,name)=>spawnSync(process.execPath,[cli,input,join(dir,name)],{encoding:'utf8'})
 try{
  const result=run(example(),'good')
  assert.equal(result.status,0,result.stderr+result.stdout)
  const report=read(join(dir,'good/synthesis.json'))
  assert.equal(report.cadAttempts,1)
  assert.equal(report.selected.cost,read(join(dir,'good/cad/report.json')).total_cost)
  assert(readFileSync(join(dir,'good/cad/assembly.step'),'utf8').startsWith('ISO-10303-21'))
  assert.equal(run(example(),'good').status,2)
  assert.equal(run(example('infeasible'),'rejected').status,4)
  assert.equal(read(join(dir,'rejected/synthesis.json')).cadAttempts,0)
  assert(!existsSync(join(dir,'rejected/cad')))
  writeFileSync(join(dir,'bad.json'),'{}')
  assert.equal(run(join(dir,'bad.json'),'bad').status,2)
  assert.equal(read(join(dir,'bad/synthesis.json')).errors[0].code,'SCHEMA')
 }finally{rmSync(dir,{recursive:true,force:true})}
})
