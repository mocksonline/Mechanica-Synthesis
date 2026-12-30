import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {assembly} from '../src/assembly.mjs'
import {compileAssembly} from '../src/assembly-cli.mjs'
import {sweep} from '../src/sweep.mjs'
import {defaultComponents} from '../src/catalog.mjs'
const file=fileURLToPath(new URL('../examples/index-stage.json',import.meta.url))
const doc=()=>JSON.parse(readFileSync(file))
const near=(x,y)=>assert(Math.abs(x-y)<1e-8,x+' != '+y)
const err=(code,fn)=>assert.throws(fn,e=>e.code===code)
const place=(result,id)=>result.placement.find(p=>p.id===id)
test('determinism, derived parameters, inherited assembly faces and catalog',()=>{
  const d=doc(),a=compileAssembly(d),b=compileAssembly(doc())
  assert.deepEqual(a,b);assert.equal(a.status,'pass');assert.equal(a.parameters.reach,130)
  assert.equal(place(a.nominal,'rail').ports[0].role,'functional_face')
  assert.equal(place(a.nominal,'rail').ports[1].kind,'linear_rail')
  assert(a.motion.provenIntervals>0&&a.motion.samples<513)
  d.parameters.gap=4
  assert.deepEqual(place(assembly(d).solve(),'slide').origin,[0,0,14])
  const components=defaultComponents()
  components.find(c=>c.id==='demo-MGN12-block').series='wrong'
  err('PORT_NOMINAL_MISMATCH',()=>assembly(d,{components}))
})
test('prismatic, revolute, fixed placement and negative ratio',()=>{
  const d=doc();d.joints[0].ratio=-1
  const p=assembly(d).solve({stroke:55,turn:90})
  const tip=place(p,'pointer').ports[1].origin
  near(tip[0],-55);near(tip[1],42);near(tip[2],21)
  d.drivers.pop();d.joints[1]={id:'pin',kind:'fixed',from:'slide:pivot',to:'pointer:pivot',clockDeg:180,offset:2,opposed:true}
  const f=place(assembly(d).solve(),'pointer')
  near(f.ports[1].origin[0],-42);near(f.origin[2],23);near(f.ports[0].axis[2],-1)
})
test('reject ungrounded graph, missing driver, redundant or inconsistent constraint',()=>{
  const a=doc();delete a.parts[0].ground
  err('UNDERCONSTRAINED',()=>assembly(a))
  const b=doc();delete b.joints[0].driver
  err('UNDERCONSTRAINED',()=>assembly(b))
  const d=doc();d.joints.push({...d.joints[0],id:'copy'})
  err('OVERCONSTRAINED',()=>assembly(d).solve())
  d.joints.at(-1).offset=3
  err('CONSTRAINT_CONFLICT',()=>assembly(d).solve())
})
test('invalid input, expressions, cycles, axis frames and units',()=>{
  const a=doc();a.parameters.length='$reach';err('PARAMETER_CYCLE',()=>assembly(a))
  const b=doc();b.templates[0].extends='block';err('TEMPLATE_CYCLE',()=>assembly(b))
  const c=doc();c.templates[1].ports[0].x=[1,0,0];err('INVALID_FRAME',()=>assembly(c))
  const d=doc();d.drivers[0].unit='deg';err('DRIVER_UNIT',()=>assembly(d))
  err('DRIVER_RANGE',()=>assembly(doc()).solve({stroke:135}))
  err('UNKNOWN_DRIVER',()=>assembly(doc()).solve({bad:0}))
  const e=doc();e.parameters.gap=['/',1,0];err('INVALID_NUMBER',()=>assembly(e))
})
test('distance, free tolerance, parallel and coaxial residuals',()=>{
  const d=doc()
  d.checks[0].target=2.1
  assert.equal(assembly(d).solve().status,'pass')
  d.checks[0].target=2.101
  d.checks[3].target=42.02
  d.checks[1].to='pointer:pivot'
  d.checks[2].to='slide:guide'
  assert.deepEqual(assembly(d).solve().checks.map(c=>c.status),Array(4).fill('fail'))
})
test('adaptive sweep catches intermediate collision missed by all waypoints',()=>{
  const d=doc();d.parts.at(-1).ground.origin=[-47,0,12]
  const model=assembly(d)
  for(const q of d.path)assert.equal(sweep(model,[q,q]).status,'pass')
  const s=sweep(model,d.path)
  assert.equal(s.status,'fail')
  assert(s.hits.some(h=>h.a==='slide'&&h.b==='stop'&&h.t>0&&h.t<1))
  assert.equal(sweep(model,d.path,{maxSamples:3}).status,'unresolved')
  d.parts.at(-1).geometry='envelope'
  const e=compileAssembly(d);assert.equal(e.status,'unresolved');assert.equal(e.motion.hits.length,0)
})
test('rotating arm crosses stop between end poses, touching remains unresolved',()=>{
  const d=doc();d.path=[{stroke:0,turn:0},{stroke:0,turn:180}]
  d.parts.at(-1).ground.origin=[0,32,21]
  const result=compileAssembly(d)
  assert(result.motion.hits.some(h=>h.a==='pointer'&&h.q.turn===90))
  d.parts.at(-1).ground.origin=[0,0,-7]
  const s=compileAssembly(d)
  assert.equal(s.status,'unresolved');assert.equal(s.motion.hits.length,0)
})
test('no false clearance on dense reference trajectories with displaced pivot and rotating child slide',()=>{
  const d=doc()
  d.parts[2].ports.push({id:'track',kind:'datum',axis:[1,0,0],x:[0,1,0],origin:[30,0,14]})
  d.parts.push({id:'tip',geometry:'solidBox',center:[1,0,0],size:[3,3,3],ports:[{id:'slot',kind:'datum',origin:[0,0,-2]}]})
  d.joints.push({id:'extension',kind:'prismatic',from:'pointer:track',to:'tip:slot',driver:'stroke',ratio:-0.2})
  const m=assembly(d),q0=d.path[0],q1=d.path[1],bound=m.speeds(q0,q1).tip
  let prev
  for(let i=0;i<=200;i++){
    const pose=m.solve({stroke:-130+130*i/200,turn:90*i/200})
    const t=place(pose,'tip').matrix
    const xyz=[0,1,2].map(k=>t[12+k]+2.5*t[k]+1.5*t[4+k]+1.5*t[8+k])
    if(prev)assert(Math.hypot(...xyz.map((n,k)=>(n-prev[k])*200-bound.translation.toArray()[k]))<=bound.speed+1e-7)
    prev=xyz
  }
})
test('FDM load gate, face/setup costs, side-drilling budget, infeasible cap',()=>{
  const d=doc(),m=compileAssembly(d).manufacturing
  assert.equal(m.candidates.length,8);assert.equal(m.selected.total_cost,85.62)
  assert(m.selected.id.includes('pointer=printed'));assert.equal(m.selected.setupGroups.length,1)
  assert(m.candidates.some(c=>c.reasons.some(r=>r.code==='FEATURE_NOT_ALLOWED')))
  d.parts[2].loadRole='primary'
  assert(compileAssembly(d).manufacturing.selected.id.includes('pointer=saw'))
  d.policy.maxCncSetupDirectionsPerPart=0
  assert(compileAssembly(d).manufacturing.selected.id.includes('slide=stock'))
  d.policy.maxEstimatedCostCNY=1
  assert.equal(compileAssembly(d).manufacturing.selected,null)
})
test('CLI writes a fresh plan, refuses overwrites and reports collision exit code',()=>{
  const out=mkdtempSync(join(tmpdir(),'assembly-'))
  const cli=fileURLToPath(new URL('../src/assembly-cli.mjs',import.meta.url))
  const run=(input,path)=>spawnSync(process.execPath,[cli,input,join(out,path)],{encoding:'utf8'})
  assert.equal(run(file,'result.json').status,0)
  assert.equal(run(file,'result.json').status,2)
  assert.equal(run(join(file,'../index-stage-collision.json'),'bad.json').status,4)
})
test('nominal interference is checked even without path, and outside supplied path',()=>{
  const d=doc()
  d.parts.at(-1).ground.origin=[0,32,21]
  delete d.path
  assert.equal(compileAssembly(d).status,'fail')
  d.path=[{stroke:100,turn:90},{stroke:120,turn:90}]
  const p=compileAssembly(d)
  assert.equal(p.motion.status,'pass');assert.equal(p.status,'fail')
  assert.equal(p.nominal.interference.hits[0].a,'pointer')
})
test('point positioning, offset plane, transformed ground and shared affine drive',()=>{
  const d=doc()
  d.parts[0].ground={origin:[100,55,0],axis:[0,0,1],x:[0,1,0]}
  d.checks.push({id:'center',kind:'position',from:'slide:pivot',to:'pointer:pivot'})
  d.parts.push({id:'second',template:'block'})
  d.joints.push({id:'other',kind:'prismatic',from:'rail:guide',to:'second:guide',driver:'stroke',ratio:-0.5,offset:10})
  const p=assembly(d).solve({stroke:50})
  assert.equal(p.status,'pass')
  near(place(p,'slide').origin[1],105)
  near(place(p,'second').origin[1],40)
})
