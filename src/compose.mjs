import {readFileSync} from 'node:fs'
import {Vector3,Matrix4} from 'three'
import {normalizeFunction} from './function-rules.mjs'
import {assembly} from './assembly.mjs'
import {routes} from './routes.mjs'
import {library,components,fields,problem,datum} from './module-library.mjs'
const stock=JSON.parse(readFileSync(new URL('../catalog/stock.json',import.meta.url)))
const ensure=(test,...args)=>{if(!test)problem(...args)}
const cmp=(a,b)=>a===b?0:a<b?-1:1
const ref=(id,port)=>id+':'+port
const finite=x=>Number.isFinite(x)&&x>=0
const sortId=(a,b)=>cmp(a.id,b.id)
export function adaptStop(doc){
  const n=normalizeFunction(doc)
  const nodes=[{id:'motion',op:'translate',from:'root:datum',params:{range:n.stroke}},
    {id:'adapter',op:'mount',from:'motion:carriage',params:{}},
    {id:'tool',op:'surface',from:'adapter:seat',params:{width:n.width,depth:n.height,...(n.rotate?{yaw:n.yaw}:{})}}]
  const goals=[{port:'tool:work',require:{normal:'X',travel:n.stroke,yaw:n.yaw,width:n.width,depth:n.height,
    error:n.tolerance.faceError,angularError:n.tolerance.angleDeg,clearance:n.tolerance.clearance}}]
  if(n.indicator){
    nodes.push({id:'label',op:'indicate',from:'tool:work',params:{}})
    goals.push({port:'label:signal',require:{indicator:true}})
  }
  return {schema:'mechanica.modules/0.6',title:n.title,units:'mm',datum:{origin:[0,0,0],axis:'X'},nodes,goals,workspace:n.workspace,policy:n.policy}
}
// Promise polarity is explicit. No arbitrary field comparison or implicit defaults.
const tests={
  normal:(a,b)=>a===b,axis:(a,b)=>a===b,indicator:(a,b)=>a===true&&b===true,
  width:(a,b)=>a===b,depth:(a,b)=>a===b,
  error:(a,b)=>a<=b,angularError:(a,b)=>a<=b,clearance:(a,b)=>a>=b,
  datumRange:(a,b)=>a[0]<=b[0]&&a[1]>=b[1],travel:(a,b)=>a[0]<=b[0]&&a[1]>=b[1],yaw:(a,b)=>a[0]<=b[0]&&a[1]>=b[1]
}
function validateRequirement(key,v){
  ensure(Object.hasOwn(tests,key),'UNKNOWN_PROMISE','该项承诺没有验证规则',{key})
  const valid=['normal','axis'].includes(key)?['X','Y','Z'].includes(v):key==='indicator'?v===true:
    ['travel','yaw','datumRange'].includes(key)?Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]<=v[1]:finite(v)
  ensure(valid,'INVALID_PROMISE','承诺类型或范围无效',{key,v})
}
function prepare(d,registry){
  fields(d,['schema','title','units','datum','nodes','goals','workspace','policy'],'graph')
  ensure(d.schema==='mechanica.modules/0.6'&&d.units==='mm'&&typeof d.title==='string'&&d.title.trim(),'SCHEMA','需要 v0.6 模块图及毫米单位')
  const root=datum(d.datum)
  const p=d.policy
  fields(p,['allow','budgetCNY','maxSetupDirections'],'policy')
  ensure(finite(p.budgetCNY)&&Number.isInteger(p.maxSetupDirections)&&p.maxSetupDirections>=0&&p.maxSetupDirections<=6&&
    Array.isArray(p.allow)&&p.allow.length&&p.allow.every(x=>['cut','purchased','cnc','fdm'].includes(x)),'POLICY','制造许可或预算无效')
  ensure(Array.isArray(d.workspace)&&d.workspace.length===3&&d.workspace.every(x=>finite(x)&&x>0),'WORKSPACE','工作空间须为三个正数')
  ensure(Array.isArray(d.nodes)&&d.nodes.length>0&&d.nodes.length<=12,'GRAPH_SIZE','节点数须为 1 至 12')
  const pending=new Map(),outputs=new Map([['root:datum','datum']]),used=new Set(),order=[]
  let combinations=1
  for(const node of d.nodes){
    fields(node,['id','op','from','params'],'node')
    ensure(typeof node.id==='string'&&/^[a-zA-Z][a-zA-Z0-9_]*$/.test(node.id)&&node.id!=='root'&&!pending.has(node.id),'NODE_ID','节点标识无效或重复',{id:node.id})
    const variants=registry.filter(r=>r.op===node.op).sort(sortId)
    ensure(variants.length,'UNSUPPORTED_FUNCTION','没有对应能力模块',{id:node.id,op:node.op})
    ensure(typeof node.from==='string'&&node.from.length,'MISSING_PORT','节点未指定输入端口',{id:node.id})
    ensure(!used.has(node.from),'PORT_OCCUPIED','物理端口已被占用',{port:node.from})
    used.add(node.from)
    ensure(new Set(variants.map(m=>m.id)).size===variants.length,'DUPLICATE_MODULE','同一能力下的模块编号重复')
    const signature=variants[0]
    ensure(variants.every(m=>m.out===signature.out&&m.kind===signature.kind&&m.input===signature.input),'INCOMPATIBLE_VARIANTS','同类模块的接口声明不一致')
    fields(node.params,signature.params,node.id)
    outputs.set(ref(node.id,signature.out),signature.kind)
    pending.set(node.id,{...node,variants})
    combinations*=variants.length
    ensure(combinations<=64,'ENUM_LIMIT','候选组合超过上限 64')
  }
  for(const n of pending.values()){
    ensure(outputs.has(n.from),'MISSING_PORT','找不到输入端口',{id:n.id,port:n.from})
    ensure(outputs.get(n.from)===n.variants[0].input,'PORT_KIND','功能端口类型不兼容',{id:n.id,expected:n.variants[0].input,actual:outputs.get(n.from)})
  }
  const done=new Set(['root'])
  while(pending.size){
    const n=[...pending.values()].sort(sortId).find(n=>done.has(n.from.split(':')[0]))
    ensure(n,'CYCLE','存在无基准的闭环',{nodes:[...pending.keys()]})
    done.add(n.id);pending.delete(n.id);order.push(n)
  }
  ensure(Array.isArray(d.goals)&&d.goals.length>0,'MISSING_GOAL','没有功能验收目标')
  const goals=new Set()
  for(const g of d.goals){
    fields(g,['port','require'],'goal')
    ensure(outputs.has(g.port)&&!goals.has(g.port),'GOAL_PORT','验收端口不存在或重复',{port:g.port})
    goals.add(g.port)
    ensure(g.require&&typeof g.require==='object'&&!Array.isArray(g.require)&&Object.keys(g.require).length,'MISSING_PROMISE','缺少验收承诺')
    for(const [k,v] of Object.entries(g.require))validateRequirement(k,v)
    if(outputs.get(g.port)==='face')for(const k of ['normal','travel','yaw','width','depth','error','angularError','clearance'])
      ensure(Object.hasOwn(g.require,k),'MISSING_PROMISE','工作面缺少必要承诺',{key:k})
  }
  ensure([...goals].some(p=>outputs.get(p)==='face'),'MISSING_FUNCTION','必须声明可验收工作面')
  for(const k of outputs.keys())ensure(used.has(k)||goals.has(k),'UNUSED_OUTPUT','末端功能没有验收目标',{port:k})
  // Backward propagation of downstream span. Other module families need not consume it.
  const widths=new Map()
  for(const n of [...order].reverse()){
    n.width=Math.max(n.params.width??0,widths.get(ref(n.id,n.variants[0].out))??0)
    widths.set(n.from,n.width)
  }
  return {root,order}
}
function attach(ir,node,mod,frag,up){
  const id=k=>node.id+'.'+k
  const bind=k=>{
    if(k.startsWith('@')){
      const external=up.refs[Number(k.slice(1))]
      ensure(external,'UNBOUND_PORT','模块未提供所需实体端口',{node:node.id,k})
      return external
    }
    return id(k)
  }
  for(const p of frag.parts)ir.parts.push({...p,id:id(p.id)})
  for(const d of frag.drivers)ir.drivers.push({...d,id:id(d.id)})
  for(const type of ['joints','checks'])for(const j of frag[type])ir[type].push({...j,id:id(j.id),from:bind(j.from),to:bind(j.to),...(j.driver?{driver:id(j.driver)}:{})})
  const port={...frag.port,refs:frag.port.refs.map(bind)}
  ensure(port.kind===mod.kind&&port.refs.length,'UNBOUND_PORT','输出实体端口缺失',{node:node.id})
  for(const k of port.refs){
    const [part,key]=k.split(':')
    ensure(ir.parts.find(p=>p.id===part)?.ports.some(p=>p.id===key),'UNBOUND_PORT','实体端口引用不存在',{k})
  }
  return port
}
function corners(drivers){
  ensure(drivers.length===1||drivers.length===2,'DRIVER_COUNT','仅支持一个平移驱动及可选单转轴')
  const [a,b]=drivers,[lo,hi]=a.range
  if(!b)return [{[a.id]:lo},{[a.id]:hi}]
  const [c,d]=b.range
  return [[lo,c],[hi,c],[hi,d],[lo,d],[lo,c]].map(([u,v])=>({[a.id]:u,[b.id]:v}))
}
// Bound all local box corners at translation endpoints, using full circles
// around the single world rotation axis. No sampled workspace acceptance.
function envelope(model,ir,origin,pad){
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity)
  const [slide,turn]=ir.drivers
  const rot=ir.joints.find(j=>j.kind==='revolute')
  for(const travel of slide.range){
    const pose=model.solve({[slide.id]:travel})
    const placements=new Map(pose.placement.map(p=>[p.id,p]))
    let pivot,axis
    if(turn){
      const [part,port]=rot.to.split(':'),frame=placements.get(part).ports.find(p=>p.id===port)
      pivot=new Vector3(...frame.origin);axis=new Vector3(...frame.axis).normalize()
    }
    for(const p of pose.placement){
      let current=p.id,rotates=false
      while(true){
        const edge=ir.joints.find(j=>j.to.split(':')[0]===current)
        if(!edge)break
        if(edge===rot)rotates=true
        current=edge.from.split(':')[0]
      }
      const m=new Matrix4().fromArray(p.matrix)
      for(let bits=0;bits<8;bits++){
        const point=new Vector3(...p.center.map((v,k)=>v+(((bits>>k)&1) ? .5 : -.5)*p.size[k])).applyMatrix4(m)
        const center=rotates?pivot.clone().addScaledVector(axis,point.clone().sub(pivot).dot(axis)):point
        const radius=point.distanceTo(center)
        for(let k=0;k<3;k++){
          const r=rotates?radius*Math.sqrt(Math.max(0,1-axis.getComponent(k)**2)):0
          const v=center.getComponent(k)-origin[k]
          lo[k]=Math.min(lo[k],v-r);hi[k]=Math.max(hi[k],v+r)
        }
      }
    }
  }
  return {lo,hi,size:hi.map((v,i)=>Math.ceil((v-lo[i]+2*pad)*1e6)/1e6)}
}
export function enumerateModules(input,{registry=library,records=components()}={}){
  const d=input?.schema==='mechanica.function/0.5'?adaptStop(input):input
  const {root,order}=prepare(d,registry),candidates=[]
  function evaluate(mods){
    const ir={schema:'mechanica.assembly/0.3',title:d.title,parts:[],drivers:[],joints:[],checks:[],
      policy:{allowFdm:d.policy.allow.includes('fdm'),allowPrintedLoadBearing:false,maxProfileSideFeatures:0,maxCncSetupDirectionsPerPart:d.policy.maxSetupDirections,maxEstimatedCostCNY:d.policy.budgetCNY},
      sweep:{maxDepth:12,maxSamples:1025}}
    const ports=new Map([['root:datum',root]])
    const record={id:mods.map((m,i)=>order[i].id+'='+m.id).join('|'),trace:[],obligations:[],errors:[],status:'eligible',cost:null}
    const reject=(code,message,detail={})=>record.errors.push({code,message,...detail})
    let nodeId
    try{
      for(const [i,n] of order.entries()){
        const mod=mods[i],up=ports.get(n.from);nodeId=n.id
        const frag=mod.emit({up,params:n.params,width:n.width,records,policy:d.policy})
        const port=attach(ir,n,mod,frag,up),key=ref(n.id,mod.out)
        ports.set(key,port)
        record.trace.push({node:n.id,module:mod.id,input:n.from,output:key,...port})
      }
      ir.path=corners(ir.drivers)
      const model=assembly(ir),m=routes(model,stock),pick=m.selected??m.candidates[0]
      record.cost=pick.total_cost;record.route=pick.id;record.costs=pick.costs
      for(const step of pick.selections)if(!d.policy.allow.includes(step.process))reject('PROCESS','路线含未许可工艺',step)
      if(!m.selected)for(const e of pick.reasons)reject(e.code,'加工许可、装夹或预算未通过',{detail:e})
      const nominal=model.solve()
      for(const g of d.goals){
        const port=ports.get(g.port)
        if(port.kind==='face'){
          const [id,key]=port.refs[0].split(':')
          const readFace=pose=>pose.placement.find(p=>p.id===id).ports.find(p=>p.id===key)
          const face=readFace(nominal),axis='XYZ'.indexOf(d.datum.axis)
          const work=model.parts.get(id)
          ensure(work.geometry==='solidBox'&&work.size.y===port.facts.width&&work.size.z===port.facts.depth&&
            Math.abs(work.ports.get(key).frame.elements[12]-work.size.x/2)<1e-8,'GEOMETRY_CONTRACT','工作面尺寸或基准点未兑现',{id})
          const [slide,turn]=ir.drivers
          ensure(slide.unit==='mm'&&(!turn||turn.unit==='deg'),'DRIVER_TYPE','驱动顺序或单位不符合运动学适配器')
          const endpoints=slide.range.map(v=>readFace(model.solve({[slide.id]:v})))
          const actualTravel=endpoints.map(p=>p.origin[axis]-face.origin[axis])
          ensure(endpoints.every((p,i)=>p.origin.every((v,k)=>Math.abs(v-face.origin[k]-(k===axis?slide.range[i]:0))<1e-7)),
            'TRAVEL_MISMATCH','工作面运动与基准轴不符',{actualTravel})
          ensure(Math.abs(face.axis[axis]-1)<1e-8&&port.facts.normal===d.datum.axis,'DATUM_MISMATCH','工作面法向与声明不符',{port:g.port})
          ensure(slide.range.every((v,i)=>v===port.facts.travel?.[i])&&(turn?.range??[0,0]).every((v,i)=>v===port.facts.yaw?.[i]),'RANGE_MISMATCH','驱动区间与输出承诺不一致')
          port.facts.datumRange=endpoints.map(e=>Number(e.origin[axis].toFixed(8)))
          record.face={ref:port.refs[0],origin:face.origin,axis:face.axis,endpoints:endpoints.map(p=>p.origin)}
          if(turn){
            const parent=model.parts.get(id)
            const pivot=parent.ports.get('pivot')
            ensure(pivot,'UNBOUND_PORT','缺少工作面转轴')
            const jointAxis=nominal.placement.find(p=>p.id===id).ports.find(p=>p.id==='pivot').axis
            for(const angle of turn.range){
              const expected=new Vector3(...face.axis).applyAxisAngle(new Vector3(...jointAxis),angle*Math.PI/180)
              const measured=readFace(model.solve({[turn.id]:angle}))
              ensure(expected.distanceTo(new Vector3(...measured.axis))<1e-7,'YAW_MISMATCH','面法向偏转未兑现',{angle})
            }
          }
        }
        for(const [key,limit] of Object.entries(g.require)){
          const actual=port.facts[key]
          const known=Object.hasOwn(port.facts,key)&&actual!=null
          if(known)validateRequirement(key,actual)
          const ok=known&&tests[key](actual,limit)
          const item={port:g.port,key,actual,limit,ok,basis:['error','angularError','clearance'].includes(key)?'assumed':port.kind==='face'?'kinematics':'declared'}
          record.obligations.push(item)
          if(!ok)reject(known?'PROMISE_FAILED':'UNPROVEN',known?'输出承诺不满足要求':'模块没有提供该项承诺',item)
        }
      }
      const pad=Math.max(...[...ports.values()].map(p=>p.facts.error??0))
      record.bounds=envelope(model,ir,d.datum.origin,pad)
      record.bounds.size.forEach((v,k)=>{if(v>d.workspace[k])reject('WORKSPACE','装配外廓超过空间预算',{axis:'XYZ'[k],actual:v,limit:d.workspace[k]})})
    }catch(e){reject(e.code??'MODULE_ERROR',e.message,{node:nodeId,detail:e.detail})}
    if(record.errors.length)record.status='rejected'
    candidates.push({ir,record})
  }
  function visit(mods){
    if(mods.length===order.length)return evaluate(mods)
    for(const mod of order[mods.length].variants)visit([...mods,mod])
  }
  visit([])
  candidates.sort((a,b)=>(a.record.cost??Infinity)-(b.record.cost??Infinity)||cmp(a.record.id,b.record.id))
  return {graph:d,candidates}
}
