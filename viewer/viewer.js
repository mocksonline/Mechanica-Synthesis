import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'

const modeNames={trim:'裁切',backing:'起脊',press:'压平'}
const mode=new URLSearchParams(location.search).get('mode')
const folder=['backing','press'].includes(mode)?mode+'/':''
const $ = s => document.querySelector(s)
function add(parent,tag,text,cls=''){
  const el=document.createElement(tag)
  el.textContent=text ?? ''
  el.className=cls
  parent.append(el)
  return el
}
const array=v=>Array.isArray(v)?v:[]
const fmt=v=>typeof v==='number'?v.toLocaleString('zh-CN',{maximumFractionDigits:6}):v??'—'
async function load(file){
  const res=await fetch('./'+(file==='scene'?folder:'')+file+'.json',{cache:'no-store'})
  if(!res.ok) throw Error(file+'.json HTTP '+res.status)
  return res.json()
}
document.querySelectorAll('nav button').forEach((btn,i)=>btn.onclick=()=>{
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b===btn))
  document.querySelectorAll('section').forEach((s,j)=>s.hidden=i!==j)
})
function badge(el,status){
  const key=String(status??'').toLowerCase()
  const pass=['prototype_pass','true','pass','passed','ok','accepted','success','通过'].includes(key)
  const fail=['prototype_geometry_failed','geometry_infeasible','invalid','infeasible','false','fail','failed','rejected','error','未通过'].includes(key)
  el.textContent=pass?'通过':fail?'未通过':(key==='estimate'?'估算':status||'未评定')
  el.classList.add(pass?'ok':fail?'bad':'badge')
}
function report(data){
  badge($('#status'),data.status)
  const modes=add($('#modes'),'div','','row')
  for(const item of array(data.artifacts)){
    if(!Object.hasOwn(modeNames,item.mode)) continue
    const btn=add(modes,'button',modeNames[item.mode],item.mode===(mode||'trim')?'active':'')
    btn.onclick=()=>location.search='?mode='+item.mode
  }
  modes.hidden=!modes.children.length
  const pane=$('#report'), chosen=data.selected||{}
  function row(name,value){
    const line=add(pane,'div','','row')
    add(line,'span',name)
    return add(line,'b',fmt(value))
  }
  const heading=name=>add(pane,'h2',name)
  const note=text=>text&&add(pane,'div',text,'note')
  note(data.error?.message)
  heading('选定方案')
  row('方案',chosen.id)
  for(const [name,value] of [['架构',chosen.architecture],['型材',chosen.profile]]){
    if(value!=null) row(name,typeof value==='object'?JSON.stringify(value):value)
  }
  row('总成本 '+(data.currency||''),chosen.total_cost).id='total'
  for(const item of array(data.costs)) row(item.name,item.cost)
  heading('验收检查')
  if(!array(data.checks).length) note('暂无检查记录')
  for(const item of array(data.checks)){
    badge(row(item.name),item.status)
    if(item.detail && typeof item.detail==='object'){
      const detail=add(pane,'details','','note')
      add(detail,'summary','检查数据')
      add(detail,'div',JSON.stringify(item.detail,null,2)).style.whiteSpace='pre-wrap'
    }else note(item.detail)
  }
  heading('候选方案 · 成本')
  if(!array(data.candidates).length) note('暂无候选方案')
  for(const c of array(data.candidates)){
    const value=row(c.id,c.total_cost)
    value.before(document.createElement('span'))
    badge(value.previousElementSibling,c.accepted)
    note(array(c.reasons).map(r=>typeof r==='object'?((r.code?r.code+' · ':'')+(r.message||JSON.stringify(r))):r).join('、'))
  }
  if(array(data.limitations).length) heading('适用限制')
  array(data.limitations).forEach(note)
}
load('report').then(report).catch(e=>{
  $('#status').textContent='报告不可用'
  $('#report').textContent='无法加载验收报告。'+e.message
})

function viewer(data){
  if(data.title) document.title=$('h1').textContent=data.title
  const canvas=$('canvas'), scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.01,1e6)
  camera.up.set(0,0,1)
  camera.position.set(1,-1,1)
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const controls=new OrbitControls(camera,canvas)
  scene.add(new T.HemisphereLight(0xffffff,0xacc0da,1.75))
  for(const [x,y,z,p] of [[4,-5,8,2],[-4,3,2,1.15]]){
    const light=new T.DirectionalLight(0xffffff,p)
    light.position.set(x,y,z)
    scene.add(light)
  }
  const entries=[], pose={...data.pose}, units=data.units||'mm'
  let selected
  function draw(){
    renderer.render(scene,camera)
    const q=camera.quaternion.clone().invert()
    $('#axis').innerHTML=['X','Y','Z'].map((a,i)=>{
      const v=new T.Vector3().setComponent(i,1).applyQuaternion(q)
      const color=['#b45045','#27795a','#356fbb'][i]
      return '<g stroke="'+color+'"><path d="M41 41l'+v.x*25+' '+(-v.y*25)+'" stroke-width="2"/><text stroke="none" fill="'+color+'" x="'+(41+33*v.x)+'" y="'+(45-33*v.y)+'" text-anchor="middle" font-size="12">'+a+'</text></g>'
    }).join('')
  }
  function fit(home=false){
    const box=new T.Box3()
    for(const {mesh} of entries) if(mesh.visible) box.expandByObject(mesh)
    if(box.isEmpty()) return draw()
    const {center,radius}=box.getBoundingSphere(new T.Sphere())
    const dir=home?new T.Vector3(1,-1,1):camera.position.clone().sub(controls.target)
    const angle=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(camera.aspect,1))
    const distance=Math.max(radius,.01)*1.1/Math.sin(angle)
    camera.near=distance/10000
    camera.far=distance*1000
    camera.updateProjectionMatrix()
    controls.target.copy(center)
    camera.position.copy(center).addScaledVector(dir.normalize(),distance)
    controls.update()
    draw()
  }
  function select(entry){
    selected=entry
    for(const e of entries){
      e.line.classList.toggle('active',e===entry)
      e.mesh.material.emissive.setHex(e===entry?0x006459:0)
    }
    $('#label').textContent=entry?[entry.name,entry.part.id!==entry.name?entry.part.id:null].filter(Boolean).join(' · '):'Z 向上 · '+units
    draw()
  }
  function visibility(){
    const n=entries.filter(e=>e.mesh.visible=e.check.checked).length
    $('#count').textContent='零件 '+n+' / '+entries.length
    if(selected&&!selected.mesh.visible) select()
    $('#error').textContent=n?'':'全部零件已隐藏'
    draw()
  }
  for(const part of array(data.parts)){
    const vertices=array(part.vertices), indices=array(part.triangles)
    if(vertices.length<9||vertices.length%3||!vertices.every(Number.isFinite)||indices.length%3||
      indices.some(i=>!Number.isInteger(i)||i<0||i>=vertices.length/3)) continue
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    if(indices.length) geometry.setIndex(indices)
    if(array(part.normals).length===vertices.length) geometry.setAttribute('normal',new T.Float32BufferAttribute(part.normals,3))
    else geometry.computeVertexNormals()
    const material=new T.MeshStandardMaterial({color:part.color||'#91a8ba',side:T.DoubleSide,roughness:.65,metalness:.16,transparent:!!part.visualOnly,opacity:part.visualOnly?.48:1,depthWrite:!part.visualOnly})
    const mesh=new T.Mesh(geometry,material)
    scene.add(mesh)
    const line=add($('#list'),'div','','row part'), name=part.name||part.id||'零件 '+(entries.length+1)
    add(line,'i').style.background='#'+material.color.getHexString()
    const btn=add(line,'button',name)
    if(part.category||part.visualOnly) add(line,'small',part.visualOnly?'仅参考':part.category)
    const check=add(line,'input')
    check.type='checkbox'
    check.checked=true
    check.setAttribute('aria-label','显示 '+name)
    check.onchange=visibility
    const entry={part,mesh,line,check,name}
    entries.push(entry)
    btn.onclick=()=>{check.checked=true;visibility();select(entry)}
  }
  if(!entries.length) throw Error('没有可显示的三角网格')
  if(entries.length!==array(data.parts).length) add($('#list'),'div','部分网格无效，未显示','note')
  function move(){
    for(const {part,mesh} of entries){
      mesh.position.set(0,0,0)
      for(const key of ['gap','travel','feed']){
        const v=part.motion?.[key]
        if(array(v).length===3) mesh.position.addScaledVector(new T.Vector3(...v),(pose[key]??0)-(data.pose?.[key]??0))
      }
    }
    draw()
  }
  const panel=$('#motion'), resetters=[]
  const head=add(panel,'div','','row')
  add(head,'b','运动预览')
  add(head,'button','名义姿态').onclick=()=>{resetters.forEach(fn=>fn());move()}
  for(const [key,name] of Object.entries({gap:'间隙',travel:'行程',feed:'进给'})){
    const [min,max]=array(data.ranges?.[key])
    if(!Number.isFinite(min)||!Number.isFinite(max)||min>=max) continue
    const label=add(panel,'label','','row')
    label.htmlFor=key
    add(label,'span',name)
    const out=add(label,'output'), input=add(panel,'input')
    Object.assign(input,{id:key,type:'range',min,max,step:'any'})
    function set(value){
      pose[key]=value
      input.value=value
      out.textContent=fmt(value)+' '+units
    }
    input.oninput=()=>{set(input.valueAsNumber);move()}
    resetters.push(()=>set(data.pose?.[key]??0))
    resetters.at(-1)()
  }
  add(panel,'small','运动预览不重新验算，检查结果限于报告所列条件。')
  add(panel,'hr')
  panel.hidden=!resetters.length
  $('#show').onclick=()=>{entries.forEach(e=>e.check.checked=true);visibility();fit()}
  $('#home').onclick=()=>fit(true)
  $('#fit').onclick=()=>fit()
  let start
  canvas.addEventListener('pointerdown',e=>{start=e.isPrimary?[e.clientX,e.clientY]:null})
  canvas.addEventListener('pointerup',e=>{
    if(!start||e.button!==0||Math.hypot(e.clientX-start[0],e.clientY-start[1])>4)return
    const rect=canvas.getBoundingClientRect(), ray=new T.Raycaster()
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera)
    const hit=ray.intersectObjects(entries.filter(e=>e.mesh.visible).map(e=>e.mesh),false)[0]
    const entry=entries.find(e=>e.mesh===hit?.object)
    select(entry)
    entry?.line.scrollIntoView({block:'nearest'})
  })
  controls.addEventListener('change',draw)
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    fit()
  }
  resize()
  new ResizeObserver(resize).observe($('#view'))
  visibility()
  select()
}
load('scene').then(viewer).catch(e=>$('#error').textContent='模型载入失败 · '+e.message)
