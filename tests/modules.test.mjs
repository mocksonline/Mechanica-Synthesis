import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {enumerateModules,adaptStop} from '../src/compose.mjs'
import {library} from '../src/module-library.mjs'
import {enumerateFunctions} from '../src/function-rules.mjs'
import {assembly} from '../src/assembly.mjs'
const read=f=>JSON.parse(readFileSync(f))
const example=(name='height-modules')=>read(new URL('../examples/'+name+'.json',import.meta.url))
const best=(d,opts)=>enumerateModules(d,opts).candidates.find(c=>c.record.status==='eligible')
test('legacy inputs retain v0.5 choices and price via graph adapter',()=>{
  for(const name of ['function','precision','fixed','infeasible']){
    const d=example('stop-'+name),prior=enumerateFunctions(d).candidates.find(c=>!c.record.errors.length),current=best(d)
    assert.equal(current?.record.cost,prior?.record.cost)
    if(!prior)continue
    assert.deepEqual(current.record.trace.slice(0,2).map(t=>t.module),prior.record.id.split('-'))
    assert.equal(current.ir.parts.length,prior.doc.parts.length)
    assert.deepEqual(current,best(adaptStop(d)))
  }
})
test('real shared module binds physical ports, vertical travel and costing',()=>{
 const d=example(),result=best(d),r=result.record
 assert.deepEqual(r.trace.map(t=>t.module),['twin','purchased','tube','plate'])
 assert.equal(r.trace[0].module,best(example('stop-precision')).record.trace[0].module)
 assert.equal(r.cost,230.3)
 assert.deepEqual(r.face.endpoints,[[-90,0,124],[-90,0,269]])
 assert(r.obligations.find(o=>o.key==='error').basis==='assumed')
 assert.equal(assembly(result.ir).solve({'lift.travel':85}).status,'pass')
 d.policy.allow.push('cnc');d.policy.maxSetupDirections=1
 assert.equal(best(d).record.cost,223.2)
})
test('node order and library order independent, repeatable extension, datum rotation',()=>{
 const d=example(),prior=best(d)
 d.nodes.reverse()
 assert.deepEqual(best(d,{registry:[...library].reverse()}),prior)
 d.nodes.push({id:'extra',op:'extend',from:'reach:seat',params:{length:15}})
 d.nodes.find(n=>n.id==='table').from='extra:seat'
 d.workspace=[160,110,360]
 const next=best(d)
 assert(next.ir.parts.some(p=>p.id==='extra.riser'))
 assert.equal(next.record.face.origin[0],-106)
 d.datum={axis:'Y',origin:[0,180,0]}
 d.goals[0].require.normal='Y';d.workspace=[120,360,160]
 assert.deepEqual(best(d).record.face.axis,[0,1,0])
})
test('unmatched input, occupied input, invalid operation or unknown promise cannot compile',()=>{
 for(const [code,mutate] of [
  ['MISSING_PORT',d=>d.nodes[1].from='lift:missing'],
  ['PORT_OCCUPIED',d=>d.nodes[2].from='root:datum'],
  ['PORT_KIND',d=>{d.nodes[1].from='base:seat';d.nodes[2].from='lift:carriage'}],
  ['UNSUPPORTED_FUNCTION',d=>d.nodes[1].op='servo'],
  ['UNKNOWN_PROMISE',d=>d.goals[0].require.ratedLoad=50],
  ['MISSING_PROMISE',d=>delete d.goals[0].require.error],
  ['INVALID_PROMISE',d=>d.goals[0].require.error='unknown'],
  ['UNKNOWN_FIELD',d=>d.nodes[0].params.pitch=5]
 ]){
  const d=example();mutate(d)
  assert.throws(()=>enumerateModules(d),{code})
 }
})
test('bounded promises, unoffered facts, dimensions and budget fail closed',()=>{
 for(const mutate of [
  d=>d.nodes[0].params.range=[-160,85],d=>d.goals[0].require.travel=[-70,85],
  d=>d.goals[0].require.datumRange=[123,269],d=>d.goals[0].require.normal='X',
  d=>d.goals[0].require.indicator=true,d=>d.goals[0].require.error=.01,
  d=>d.workspace[0]=110,d=>d.policy.budgetCNY=200,d=>d.nodes[2].params.length=0
 ]){
   const d=example();mutate(d);assert(!best(d))
 }
})
test('candidate with fabricated module output cannot replace a measured endpoint',()=>{
 const registry=library.map(m=>m.op!=='surface'?m:{...m,emit(args){
  const f=m.emit(args);f.port.facts.travel=[-500,500];return f
 }})
 const d=example();d.goals[0].require.travel=[-400,400]
 const result=enumerateModules(d,{registry})
 assert(!result.candidates.some(c=>c.record.status==='eligible'))
 assert(result.candidates.some(c=>c.record.errors.some(e=>e.code==='RANGE_MISMATCH')))
})
test('CLI validates before CAD, emits actual STEP only for passing assembly',()=>{
 const tmp=mkdtempSync(join(tmpdir(),'modules-'))
 const cli=fileURLToPath(new URL('../src/compose-cli.mjs',import.meta.url))
 function run(name,mutate,exit){
  const d=example(),file=join(tmp,name+'.json'),out=join(tmp,name)
  mutate(d);writeFileSync(file,JSON.stringify(d))
  const p=spawnSync(process.execPath,[cli,file,out],{encoding:'utf8'})
  assert.equal(p.status,exit,p.stdout+p.stderr)
  const report=read(join(out,'composition.json'))
  assert.equal(report.cadAttempts,exit?0:1)
  assert.equal(existsSync(join(out,'cad/assembly.step')),exit===0)
  return report
 }
 try{
  run('unknown',d=>d.goals[0].require.certified=true,2)
  run('port',d=>d.nodes[1].from='lift:absent',2)
  run('range',d=>d.nodes[0].params.range=[-999,999],4)
  run('unmet',d=>d.goals[0].require.width=99,4)
  assert.equal(run('ok',()=>{},0).selected.cost,230.3)
 }finally{rmSync(tmp,{recursive:true,force:true})}
})
