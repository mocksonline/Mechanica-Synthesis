import {defaultTypes,defaultComponents} from './catalog.mjs'
import {assembly} from './assembly.mjs'
import {routes} from './routes.mjs'
import {readFileSync} from 'node:fs'
const stock=JSON.parse(readFileSync(new URL('../catalog/stock.json',import.meta.url)))
export const rules=[
  {id:'linear',requires:'基准沿 X 滑移，目录导轨和滑块 guide 端口公称匹配。',cost:'每轨导轨 48 元，滑块 32 元。',verify:'行程端余量、导向误差、单轨悬伸或双轨跨距。'},
  {id:'bridge',requires:'单轨短托板或双轨跨接板。采用外购预制板或单面钻孔。',cost:'成品按跨度计价，自制另计孔数和装夹。',verify:'孔边距、局部 +Z 加工面、双滑块同驱同步、装夹许可。'},
  {id:'face',requires:'挡面固定或绕 Z 偏转，标识件可选。',cost:'锯切挡板及转台估价，标识件比较外购与 FDM。',verify:'挡面外缘误差、全行程空间、非承力打印限制、实体离散检查。'}
]
export const limits=['目录型号仅作公称匹配，价格、外形和误差上界均为示例假设，未经供应商确认。',
  '几何表示功能体及给定运动副。安装层与轴承内部、紧固件、转轴和锁止机构未建模。间隔是预留接口空间，不能据此制造。',
  '误差预算只覆盖声明的定位与角偏项，不含热变形、承载、工件接触、寿命或实际工艺能力。']
const reject=(code,message,detail={})=>{throw Object.assign(Error(message),{code,detail})}
const check=(v,code,msg,detail)=>{if(!v)reject(code,msg,detail)}
function keys(o,allowed,where){
  check(o&&typeof o==='object'&&!Array.isArray(o),'OBJECT','需要对象',{where})
  for(const key of Object.keys(o))check(allowed.includes(key),'UNKNOWN_FIELD','存在未识别字段',{where,key})
}
const finite=(x,min,max,name)=>{
  check(Number.isFinite(x)&&x>=min&&x<=max,'RANGE','参数超出允许范围',{name,min,max,value:x})
  return x
}
const round=x=>Number(x.toFixed(8))
export function normalizeFunction(doc){
  keys(doc,['schema','title','units','functions','relations','workspace','tolerance','policy'],'根')
  check(doc.schema==='mechanica.function/0.5','SCHEMA','功能意图版本不支持')
  check(['mm','cm','in'].includes(doc.units),'UNIT','长度单位须为 mm、cm 或 in')
  check(typeof doc.title==='string'&&doc.title.trim(),'TITLE','需要工程名称')
  const scale={mm:1,cm:10,in:25.4}[doc.units]
  const mm=(x,min,max,k)=>finite(round(finite(x,-1e5,1e5,k)*scale),min,max,k)
  const roles=new Map(),ids=new Set()
  check(Array.isArray(doc.functions)&&Array.isArray(doc.relations),'GRAPH','功能图必须有节点和关系数组')
  for(const n of doc.functions){
    keys(n,n?.role==='stopFace'?['id','role','width','height']:['id','role'],'功能')
    check(typeof n.id==='string'&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(n.id)&&!ids.has(n.id),'FUNCTION_ID','功能标识缺失或重复',{id:n.id})
    check(['base','positioner','stopFace','indicator'].includes(n.role)&&!roles.has(n.role),'ROLE','角色未知或重复',{role:n.role})
    ids.add(n.id);roles.set(n.role,n)
  }
  check(['base','positioner','stopFace'].every(k=>roles.has(k)),'MISSING_ROLE','必须提供基准、定位和挡面功能')
  const edges=new Map()
  for(const e of doc.relations){
    keys(e,e?.kind==='fixed'?['from','to','kind']:['from','to','kind','axis','range'],'关系')
    check(ids.has(e.from)&&ids.has(e.to)&&!edges.has(e.to),'GRAPH_LINK','关系端点缺失或重复定位',{from:e.from,to:e.to})
    edges.set(e.to,e)
  }
  check(edges.size===roles.size-1,'GRAPH_SIZE','关系数量与功能树不符')
  function edge(a,b,kinds,axis){
    const e=edges.get(roles.get(b).id)
    check(e?.from===roles.get(a).id&&kinds.includes(e.kind),'GRAPH_LINK','功能连接不符合规则',{a,b,kinds})
    if(e.kind==='fixed')return [0,0]
    check(e.axis===axis&&Array.isArray(e.range)&&e.range.length===2,'AXIS','方向或范围错误',{a,b,axis})
    const [lo,hi]=e.range.map(x=>axis==='X'?mm(x,-1000,1000,b):finite(x,-90,90,b))
    check(lo<hi&&lo<=0&&hi>=0,'MOTION_RANGE','运动范围必须递增并包含零位',{a,b,lo,hi})
    return [lo,hi]
  }
  const stroke=edge('base','positioner',['slide'],'X'),yaw=edge('positioner','stopFace',['fixed','rotate'],'Z')
  if(roles.has('indicator'))edge('stopFace','indicator',['fixed'])
  const f=roles.get('stopFace'),t=doc.tolerance,p=doc.policy
  keys(t,['faceError','angleDeg','clearance'],'公差')
  keys(p,['allow','budgetCNY','maxSetupDirections'],'制造许可')
  check(Array.isArray(p.allow)&&p.allow.length&&new Set(p.allow).size===p.allow.length&&p.allow.every(x=>['purchased','cnc','cut','fdm'].includes(x)),'PROCESS','未知、空或重复的加工许可')
  check(Array.isArray(doc.workspace)&&doc.workspace.length===3,'WORKSPACE','需要 X、Y、Z 三个工作空间上限')
  check(Number.isInteger(p.maxSetupDirections),'SETUP','加工面数量必须为整数')
  return {title:doc.title,width:mm(f.width,20,180,'挡面宽'),height:mm(f.height,10,90,'挡面高'),indicator:roles.has('indicator'),
    workspace:doc.workspace.map(x=>mm(x,1,3000,'空间')),stroke,yaw,rotate:yaw[0]!==yaw[1],
    tolerance:{faceError:mm(t.faceError,0,10,'挡面误差'),angleDeg:finite(t.angleDeg,0,10,'角偏'),clearance:mm(t.clearance,0,5,'最小间隙')},
    policy:{allow:[...p.allow],maxSetupDirections:finite(p.maxSetupDirections,0,6,'装夹方向'),budgetCNY:finite(p.budgetCNY,0,1e6,'预算')},
    source:Object.fromEntries([...roles].map(([k,v])=>[k,v.id]))}
}
// Only the illustrative MGN12 family has a dimensional and cost model here.
function pairs(records){
  const types=defaultTypes()
  const query=kind=>types.query(records,'purchased.motion.linear.'+kind).map(x=>x.record)
  const matches=[]
  for(const rail of query('rail'))for(const block of query('block')){
    const match=types.compatible(rail,'guide',block,'guide')
    if(match.compatible&&rail.series==='MGN12'&&rail.length===350&&rail.id==='demo-MGN12-rail'&&block.id==='demo-MGN12-block')
      matches.push({rail,block,match:match.reason})
  }
  check(matches.length,'NO_GUIDE','找不到具有已建模尺寸且端口匹配的导轨与滑块',{port:'guide',series:'MGN12'})
  return matches
}
const option=(process,cost,extra={})=>({id:process,process,cost,...extra})
const port=(id,kind,origin=[0,0,0],xAxis=false)=>({id,kind,origin,...(xAxis?{axis:[1,0,0],x:[0,1,0]}:{})})
const body=(id,name,size,ports,options,color)=>({id,name,size,geometry:'solidBox',asset:{kind:'box'},ports,options,color})
// Small graph rewrites append to one shared IR builder. The bridge connects
// the guide subgraph to a functional face through a single clocked pivot.
export function lowerLinear({positions,match,parts,add,checks}){
  for(const [i,y] of positions.entries()){
    const rail='rail'+i,block='block'+i
    parts.push({...body(rail,'直线导轨 '+(i+1),[match.rail.length,12,8],[port('guide','linear_rail',[0,0,10],true)],[option('purchased',48)],'#647e93'),
      component:match.rail.id,ground:{origin:[0,y,4]}})
    parts.push({...body(block,'定位滑块 '+(i+1),[38,26,10],[port('guide','linear_block',[0,0,0],true),port('mount','plane',[0,0,5])],[option('purchased',32)],'#308d88'),component:match.block.id})
    add('linear'+i,rail+':guide',block+':guide','prismatic','travel')
    checks.push({id:'guide'+i,kind:'coaxial',from:rail+':guide',to:block+':guide'})
  }
}
export function lowerBridge({method,support,positions,holes,dual,parts,joints,checks}){
  const bridgeRoute=method==='cnc'?option('cnc',round(6+support*.07),{stockClass:'flat_plate',features:[{op:'drill_face',normal:'+Z',count:holes.length}]}):option('purchased',round(32+support*.13))
  parts.push({...body('bridge',dual?'双轨跨接板':'单轨安装板',[34,support,8],
    [...positions.map((y,i)=>port('seat'+i,'plane',[0,y,-4])),port('pivot','pin',[0,0,4])],[bridgeRoute],'#80959f'),
    geometry:'envelope',asset:{kind:'plate',holes}})
  joints.push({id:'seat',kind:'fixed',from:'block0:mount',to:'bridge:seat0',offset:1})
  if(dual)checks.push({id:'synchronized',kind:'distance',from:'block1:mount',to:'bridge:seat1',target:1,tolerance:1e-6})
}
export function lowerFace({n,parts,joints,drivers,checks}){
  const face=body('face','定位挡面',[8,n.width,n.height],[port('pivot','pin',[0,0,-n.height/2]),
    {...port('contact','face',[4,0,0],true),role:'functional_face'},port('top','plane',[0,0,n.height/2])],
    [option('cut',round(8+n.width*n.height*.002+(n.rotate?16:0)))],'#d39338')
  parts.push(face)
  if(n.rotate)drivers.push({id:'angle',label:'挡面角度',unit:'deg',value:0,range:n.yaw})
  joints.push({id:'faceJoint',from:'bridge:pivot',to:'face:pivot',offset:2,kind:n.rotate?'revolute':'fixed',...(n.rotate?{driver:'angle'}:{})})
  checks.push({id:'faceHeight',kind:'plane',from:'bridge:pivot',to:'face:pivot',target:2})
  if(n.indicator){
    const options=[option('purchased',9)]
    if(n.policy.allow.includes('fdm'))options.push(option('fdm',0,{print:{material:'PCTG-LW',orientation:'+Z',layerHeight:.2,minWallMM:2,
      estimatedSolidVolumeMM3:6*14*5,estimatedMaterialFraction:.65,machineMinutes:9,handlingMinutes:2}}))
    parts.push({...body('indicator','非承力位置标识',[6,14,5],[port('seat','plane',[0,0,-2.5])],options,'#ad5643'),loadRole:'non_load_bearing'})
    joints.push({id:'mark',from:'face:top',to:'indicator:seat',kind:'fixed',offset:1})
  }
}
function design(n,match,count,method){
  const dual=count===2,span=dual?Math.max(42,Math.ceil(n.width*.55)):0
  const support=span+32,positions=dual?[-span/2,span/2]:[0]
  const holes=positions.flatMap(v=>[-11,11].map(u=>({u,v,diameter:5})))
  const parts=[],joints=[],checks=[]
  const drivers=[{id:'travel',label:'定位行程',unit:'mm',value:0,range:n.stroke}]
  const add=(id,from,to,kind='fixed',driver)=>joints.push({id,from,to,kind,...(driver?{driver}:{})})
  const graph={n,match,positions,method,support,holes,dual,parts,joints,drivers,checks,add}
  lowerLinear(graph)
  lowerBridge(graph)
  lowerFace(graph)
  const [a,b]=n.stroke,[c,d]=n.yaw
  const path=n.rotate?[{travel:a,angle:c},{travel:b,angle:c},{travel:b,angle:d},{travel:a,angle:d},{travel:a,angle:c}]:[{travel:a},{travel:b}]
  const doc={schema:'mechanica.assembly/0.3',title:n.title,parts,joints,drivers,checks,path,
    freeTolerance:{mm:n.tolerance.faceError,deg:n.tolerance.angleDeg},sweep:{maxDepth:12,maxSamples:1025},
    policy:{allowFdm:n.policy.allow.includes('fdm'),allowPrintedLoadBearing:false,maxProfileSideFeatures:0,
      maxCncSetupDirectionsPerPart:n.policy.maxSetupDirections,maxEstimatedCostCNY:n.policy.budgetCNY}}
  const errors=[],issue=(code,message,detail)=>errors.push({...detail,code,message})
  const required=['purchased','cut',...(method==='cnc'?['cnc']:[])]
  for(const process of required)if(!n.policy.allow.includes(process))issue('FORBIDDEN_PROCESS','工艺未获许可',{process})
  const edge=Math.max(Math.abs(a),Math.abs(b)),runway=match.rail.length/2-edge-19
  const basis={guide:dual?.045:.09,bridge:method==='cnc'?.035:.065,face:.04,angleDeg:round((dual?.055:.16)+(n.rotate?.08:0))}
  const radius=Math.hypot(n.width/2,4)
  const error=round(basis.guide+basis.bridge+basis.face+2*radius*Math.sin(basis.angleDeg*Math.PI/360))
  const clearance=round(1-2*(basis.guide+basis.bridge+basis.face))
  // Conservative full driver product, centered X/Y and positive Z. Independent of sampled path.
  const extent=[2*Math.max(match.rail.length/2+.1,edge+Math.max(19,radius)+error),
    2*Math.max(support/2+error,radius+error),30+n.height+(n.indicator?6:0)+error].map(round)
  const verify=(condition,code,message,actual,limit)=>{if(!condition)issue(code,message,{actual,limit})}
  verify(runway>=5+basis.guide,'TRAVEL','滑块行程超出导轨可用范围，端余量不足',runway,5+basis.guide)
  verify(n.width<= (dual?160:80),'SPAN','挡面超出该结构的示例支承跨度',n.width,dual?160:80)
  verify(error<=n.tolerance.faceError,'FACE_ERROR','挡面边缘最坏位置误差超限',error,n.tolerance.faceError)
  verify(basis.angleDeg<=n.tolerance.angleDeg,'ANGLE_ERROR','角偏预算超限',basis.angleDeg,n.tolerance.angleDeg)
  verify(clearance>=n.tolerance.clearance,'CLEARANCE','预留间隙扣除双侧偏差后不足',clearance,n.tolerance.clearance)
  extent.forEach((v,i)=>verify(v<=n.workspace[i],'WORKSPACE_'+'XYZ'[i],'工作空间不足，方向 '+'XYZ'[i],v,n.workspace[i]))
  const m=routes(assembly(doc),stock)
  if(!m.selected)for(const e of m.candidates[0].reasons)issue(e.code,({COST_LIMIT:'候选超过预算',SETUP_DIRECTION_LIMIT:'加工面数量超限'})[e.code]??'制造规则拒绝',e)
  const cost=m.selected?.total_cost??m.candidates[0].total_cost
  const trace=[
    {rule:'linear',functions:[n.source.base,n.source.positioner],parts:parts.filter(p=>p.component).map(p=>p.id),obligations:['TRAVEL','SPAN','ANGLE_ERROR']},
    {rule:'bridge',functions:[n.source.positioner,n.source.stopFace],parts:['bridge'],obligations:['SETUP_DIRECTION_LIMIT','CLEARANCE']},
    {rule:'face',functions:[n.source.stopFace,...(n.indicator?[n.source.indicator]:[])],parts:['face',...(n.indicator?['indicator']:[])],obligations:['WORKSPACE_X','WORKSPACE_Y','WORKSPACE_Z','FACE_ERROR']}
  ]
  return {doc,record:{id:(dual?'twin':'single')+'-'+method,trace,count,method,
    match:{rail:match.rail.id,block:match.block.id,port:'guide',status:match.match},cost,errors,
    dimensions:{span,support,runway,extent},tolerances:{basis,error,clearance},selectedRoute:m.selected?.id,
    costItems:m.selected?.costs??m.candidates[0].costs,status:errors.length?'rejected':'eligible'}}
}
export function enumerateFunctions(input,records=defaultComponents()){
  const normalized=normalizeFunction(input),candidates=[]
  for(const pair of pairs(records))for(const count of [1,2])for(const method of ['cnc','purchased'])
    candidates.push(design(normalized,pair,count,method))
  candidates.sort((a,b)=>a.record.cost-b.record.cost||(a.record.id<b.record.id?-1:1))
  return {normalized,candidates}
}
