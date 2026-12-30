import {defaultTypes,defaultComponents} from './catalog.mjs'
import {lowerLinear,lowerBridge,lowerFace} from './function-rules.mjs'

const option=(process,cost)=>({id:process,process,cost})
const round=n=>Number(n.toFixed(8))
const frames={
  X:[[1,0,0],[0,1,0],[0,0,1]],
  Y:[[0,1,0],[-1,0,0],[0,0,1]],
  Z:[[0,0,1],[0,1,0],[-1,0,0]]
}
export function problem(code,message,detail={}){throw Object.assign(Error(message),{code,detail})}
const need=(ok,...args)=>{if(!ok)problem(...args)}
export function fields(obj,allowed,where){
  need(obj&&typeof obj==='object'&&!Array.isArray(obj),'INVALID_OBJECT','需要对象',{where})
  for(const key of Object.keys(obj))need(allowed.includes(key),'UNKNOWN_FIELD','未知字段',{where,key})
}
const dim=(x,min,max,key)=>need(Number.isFinite(x)&&x>=min&&x<=max,'RANGE','尺寸或角度超出建模范围',{key,x,min,max})
const range=(v,min,max,key)=>{
  need(Array.isArray(v)&&v.length===2&&v[0]<v[1]&&v[0]<=0&&v[1]>=0,'RANGE','驱动区间须递增并包含名义零位',{key})
  v.forEach(x=>dim(x,min,max,key))
}
export function datum(d){
  fields(d,['axis','origin'],'datum')
  need(Object.hasOwn(frames,d.axis)&&typeof d.axis==='string','AXIS','只支持正 X、Y、Z 基准轴')
  need(Array.isArray(d.origin)&&d.origin.length===3&&d.origin.every(x=>Number.isFinite(x)&&Math.abs(x)<1e5),'DATUM','缺少有效的基准位置')
  return {kind:'datum',refs:[],facts:{axis:d.axis},meta:{frame:frames[d.axis],origin:d.origin}}
}
function catalogMatch(records){
  const types=defaultTypes()
  const byType=(kind,id)=>types.query(records,'purchased.motion.linear.'+kind).find(t=>t.record.id===id)?.record
  const rail=byType('rail','demo-MGN12-rail'),block=byType('block','demo-MGN12-block')
  need(rail?.length===350&&rail.series==='MGN12'&&block&&types.compatible(rail,'guide',block,'guide').compatible,
    'NO_INTERFACE','没有经过尺寸建模且导向端口匹配的目录组合')
  return {rail,block}
}
function fragment(){
  const g={parts:[],joints:[],drivers:[],checks:[]}
  g.add=(id,from,to,kind,driver)=>g.joints.push({id,from,to,kind,...(driver?{driver}:{})})
  return g
}
function output(g,kind,refs,facts,meta={}){
  return {parts:g.parts,joints:g.joints,drivers:g.drivers,checks:g.checks,port:{kind,refs,facts,meta}}
}
function guide(count){
  return {id:count===1?'single':'twin',op:'translate',input:'datum',out:'carriage',kind:'moving',params:['range'],
    emit({params,up,width,records}){
      range(params.range,-1000,1000,'range')
      const dual=count===2,maxWidth=dual?160:80
      const error=dual?.045:.09
      const match=catalogMatch(records)
      const runway=match.rail.length/2-19-Math.max(...params.range.map(Math.abs))
      need(runway>=5+error,'TRAVEL','滑块行程超出导轨可用范围',{runway,required:5+error})
      need(width<=maxWidth,'SPAN','功能面超出示例支承跨度',{width,maxWidth})
      const span=dual?Math.max(42,Math.ceil(width*.55)):0,positions=dual?[-span/2,span/2]:[0]
      const g=fragment()
      lowerLinear({...g,positions,match})
      const [x,y,z]=up.meta.frame
      for(const p of g.parts)if(p.ground){
        const [,v,w]=p.ground.origin
        p.ground={x,axis:z,origin:up.meta.origin.map((o,i)=>o+y[i]*v+z[i]*w)}
      }
      g.drivers.push({id:'travel',label:'直线行程',unit:'mm',value:0,range:params.range})
      return output(g,'moving',positions.map((_,i)=>'block'+i+':mount'),
        {axis:up.facts.axis,travel:params.range,maxWidth,linearError:error,angularError:dual?.055:.16,gap:1},
        {positions,span,runway,match:[match.rail.id,match.block.id]})
    }}
}
function bridge(method){
  return {id:method,op:'mount',input:'moving',out:'seat',kind:'mount',params:[],
    emit({up}){
      const {positions,span}=up.meta,dual=positions.length===2
      const holes=positions.flatMap(v=>[-11,11].map(u=>({u,v,diameter:5})))
      const g=fragment()
      lowerBridge({...g,method,positions,holes,dual,support:span+32})
      g.joints[0].from='@0'
      if(dual)g.checks[0].from='@1'
      return output(g,'mount',['bridge:pivot'],{...up.facts,linearError:round(up.facts.linearError+(method==='cnc'?.035:.065))})
    }}
}
const extend={id:'tube',op:'extend',input:'mount',out:'seat',kind:'mount',params:['length'],
  emit({params,up}){
    dim(params.length,12,120,'length')
    const g=fragment(),length=params.length
    // Box section stock, standing in the local +Z direction; its long dimension
    // is local X in the tube asset. The end frames map +X back to mount +Z.
    const end=(id,x)=>({id,kind:'pin',origin:[x,0,0],axis:[1,0,0],x:[0,1,0]})
    g.parts.push({id:'riser',name:'矩形管延伸座',geometry:'envelope',asset:{kind:'tube',wall:2},
      size:[length,20,20],ports:[end('in',-length/2),end('out',length/2)],color:'#6e8799',
      options:[option('cut',round(6+length*.09))]})
    g.joints.push({id:'extend',from:'@0',to:'riser:in',kind:'fixed',offset:1})
    return output(g,'mount',['riser:out'],{...up.facts,linearError:round(up.facts.linearError+.025)})
  }}
const plane={id:'plate',op:'surface',input:'mount',out:'work',kind:'face',params:['width','depth','yaw'],
  emit({up,params,policy}){
    dim(params.width,20,180,'width');dim(params.depth,10,90,'depth')
    const rotate=params.yaw!==undefined
    if(rotate)range(params.yaw,-90,90,'yaw')
    const g=fragment()
    lowerFace({...g,n:{width:params.width,height:params.depth,rotate,yaw:params.yaw,indicator:false,policy}})
    g.parts[0].name='工件定位面'
    g.joints[0].from='@0';g.checks[0].from='@0'
    const linearError=round(up.facts.linearError+.04),angularError=round(up.facts.angularError+(rotate?.08:0))
    const error=round(linearError+2*Math.hypot(4,params.width/2)*Math.sin(angularError*Math.PI/360))
    return output(g,'face',['face:contact','face:top'],{...up.facts,normal:up.facts.axis,width:params.width,depth:params.depth,
      yaw:params.yaw??[0,0],angularError,linearError,error,clearance:round(up.facts.gap-2*linearError)})
  }}
const mark={id:'flag',op:'indicate',input:'face',out:'signal',kind:'visual',params:[],
  emit({policy}){
    const g=fragment(),options=[option('purchased',9)]
    if(policy.allow.includes('fdm'))options.push({...option('fdm',0),print:{material:'PCTG-LW',orientation:'+Z',layerHeight:.2,minWallMM:2,
      estimatedSolidVolumeMM3:420,estimatedMaterialFraction:.65,machineMinutes:9,handlingMinutes:2}})
    g.parts.push({id:'flag',name:'非承力位置标识',geometry:'solidBox',asset:{kind:'box'},size:[6,14,5],
      ports:[{id:'seat',kind:'plane',origin:[0,0,-2.5]}],options,color:'#ad5643',loadRole:'non_load_bearing'})
    g.joints.push({id:'mark',from:'@1',to:'flag:seat',kind:'fixed',offset:1})
    return output(g,'visual',['flag:seat'],{indicator:true})
  }}
export const library=[guide(1),guide(2),bridge('cnc'),bridge('purchased'),extend,plane,mark]
export const components=defaultComponents
