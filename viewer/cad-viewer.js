import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {motionMatrix} from '../src/cad-motion.mjs'
const $=s=>document.querySelector(s)
const fmt=n=>Number(n.toFixed(5))
function add(parent,tag,text='',cls=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el
}
const labels={pass:'通过',fail:'失败',unresolved:'未决',none:'无路径'}
const tag=(el,status)=>{el.textContent=labels[status];el.className=status}
const note=(panel,msg)=>add(panel,'div',msg,'note')
async function load(file){
  const res=await fetch('./'+file+'.json',{cache:'no-store'})
  if(!res.ok)throw Error(file+' HTTP '+res.status)
  return res.json()
}
function run([data,r]){
  document.title=$('h1').textContent=data.title
  tag($('#status'),r.status)
  document.querySelectorAll('nav button').forEach((btn,i)=>btn.onclick=()=>{
    document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b===btn))
    document.querySelectorAll('section').forEach((s,j)=>s.hidden=i!==j)
  })
  const canvas=$('canvas'),world=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.01,1e5)
  camera.up.set(0,0,1);camera.position.set(1,-1,1)
  const controls=new OrbitControls(camera,canvas)
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  const draw=()=>renderer.render(world,camera)
  controls.addEventListener('change',draw)
  world.add(new T.HemisphereLight(0xffffff,0xacc0da,1.8))
  for(const [x,y,z,p] of [[4,-5,8,2],[-4,3,2,1.15]]){
    const light=new T.DirectionalLight(0xffffff,p);light.position.set(x,y,z);world.add(light)
  }
  let axis,selected,drag,start,focus,activeSample
  const entries=[],inputs=new Map(),sampleButtons=new Map()
  const q=Object.fromEntries(data.drivers.map(d=>[d.id,d.value]))
  const nominal={...q}
  const description=pose=>data.drivers.map(d=>fmt(pose[d.id])+(d.unit==='deg'?'°':' mm')).join(' / ')||'固定'
  function fit(home=false){
    const box=new T.Box3()
    for(const e of entries)if(e.mesh.visible)box.expandByObject(e.mesh)
    if(box.isEmpty())return draw()
    const {center,radius}=box.getBoundingSphere(new T.Sphere())
    const dir=home?new T.Vector3(1,-1,1):camera.position.clone().sub(controls.target)
    const a=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(camera.aspect,1))
    const distance=radius*1.08/Math.sin(a)
    camera.near=distance/1e4;camera.far=distance*1e3;camera.updateProjectionMatrix()
    controls.target.copy(center);camera.position.copy(center).addScaledVector(dir.normalize(),distance)
    controls.update();draw()
  }
  function appearance(){
    const bad=activeSample?.brep.hits??[],unknown=activeSample?.brep.unknown??[]
    for(const e of entries){
      const id=e.part.id,affected=p=>p.a===id||p.b===id
      const color=bad.some(affected)?0xd42714:unknown.some(affected)||focus&&affected(focus)?0xb76808:
        selected===e?0x006a61:e.part.chain.some(j=>j.driver===axis)?0x00483d:0
      e.mesh.material.emissive.setHex(color)
      e.btn.classList.toggle('active',selected===e)
    }
    $('#label').textContent=selected?selected.part.name+' · '+selected.part.id:'Z 向上 · mm'
    draw()
  }
  function update(pose,interval=null){
    focus=interval
    Object.assign(q,pose)
    for(const [key,{input,out,d}] of inputs){
      input.value=q[key];out.textContent=fmt(q[key])+(d.unit==='deg'?'°':' mm')
    }
    for(const e of entries){
      e.mesh.matrix.copy(motionMatrix(e.part,q));e.mesh.matrixWorldNeedsUpdate=true
    }
    activeSample=r.samples.find(s=>data.drivers.every(d=>Math.abs(s.q[d.id]-q[d.id])<1e-8))
    const badge=$('#badge')
    badge.textContent=focus?'未决区间 · 中点':activeSample?'实体抽检 · '+labels[activeSample.brep.status]:'当前姿态未抽检'
    badge.className=focus?'unresolved':activeSample?.brep.status??'none'
    for(const [s,b] of sampleButtons)b.classList.toggle('active',s===activeSample&&!focus)
    appearance()
  }
  function visibility(){
    for(const e of entries)e.mesh.visible=e.check.checked
    if(selected&&!selected.mesh.visible)selected=null
    const n=entries.filter(e=>e.mesh.visible).length
    $('#count').textContent='零件 '+n+' / '+entries.length
    $('#notice').textContent=n?'':'全部零件已隐藏'
    appearance()
  }
  for(const p of data.parts){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(p.vertices,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(p.normals,3));g.setIndex(p.triangles)
    const mesh=new T.Mesh(g,new T.MeshStandardMaterial({color:p.color,side:T.DoubleSide,roughness:.65,metalness:.15}))
    mesh.matrixAutoUpdate=false;world.add(mesh)
    const row=add($('#parts'),'div','','row'),btn=add(row,'button','','part')
    add(btn,'i').style.background=p.color;add(btn,'span',p.name)
    const check=add(row,'input');check.type='checkbox';check.checked=true;check.onchange=visibility
    check.setAttribute('aria-label','显示 '+p.name)
    const entry={part:p,mesh,check,btn}
    entries.push(entry)
    btn.onclick=()=>{check.checked=true;selected=entry;visibility()}
  }
  for(const d of data.drivers){
    const row=add($('#drivers'),'div','','row'),btn=add(row,'button',d.label??d.id),out=add(row,'output')
    const input=add($('#drivers'),'input')
    Object.assign(input,{type:'range',min:d.range[0],max:d.range[1],step:'any',value:d.value})
    input.setAttribute('aria-label',d.label??d.id)
    inputs.set(d.id,{input,out,btn,d})
    input.oninput=()=>update({[d.id]:input.valueAsNumber})
    btn.onclick=()=>{
      axis=axis===d.id?null:d.id
      for(const [k,v] of inputs)v.btn.classList.toggle('active',k===axis)
      canvas.style.cursor=axis?'grab':''
      appearance()
    }
  }
  $('#fit').onclick=()=>fit();$('#home').onclick=()=>fit(true)
  $('#show').onclick=()=>{entries.forEach(e=>e.check.checked=true);visibility();fit()}
  $('#reset').onclick=()=>update(nominal)
  const path=$('#path'),review=$('#review')
  function replay(pose,interval=null){
    for(const e of entries)e.check.checked=true
    selected=null;visibility();update(pose,interval)
  }
  add(path,'h2','实体抽检 · '+r.samples.length+' 个姿态')
  note(path,data.drivers.map(d=>d.label??d.id).join(' / ')+'　点击回放')
  const rank={fail:0,unresolved:1,pass:2}
  for(const s of [...r.samples].sort((a,b)=>rank[a.status]-rank[b.status])){
    const btn=add(path,'button','','sample')
    add(btn,'span',s.source+' · '+description(s.q));tag(add(btn,'span'),s.status)
    sampleButtons.set(s,btn);btn.onclick=()=>replay(s.q)
    for(const h of s.brep.hits)note(path,h.a+' × '+h.b+' · '+h.volume_mm3.toPrecision(5)+' mm³')
    for(const h of s.brep.unknown)note(path,h.a+' × '+h.b+(h.reason==='KERNEL_ERROR'?' · 计算异常':' · 接触或近接'))
    for(const c of s.checks)note(path,c.id+' · 约束超限')
  }
  if(r.motion?.unresolved.length){
    const group=document.createElement('div')
    path.prepend(group)
    add(group,'h2','未决区间 · 点击查看中点')
    for(const u of r.motion.unresolved){
      const [lo,hi]=u.interval,t=(lo+hi)/2,i=u.segment
      const btn=add(group,'button','第 '+(i+1)+' 段 ['+fmt(lo)+', '+fmt(hi)+'] · '+u.a+' × '+u.b,'sample interval')
      btn.onclick=()=>replay(Object.fromEntries(data.drivers.map(({id})=>[id,(1-t)*r.motion.path[i][id]+t*r.motion.path[i+1][id]])),u)
    }
  }
  add(review,'h2','验收范围')
  for(const [name,value] of [['名义包络',r.nominal.status],['名义功能约束',r.nominalChecks],['路径包络',r.envelope],['实体离散抽检',r.brep],['制造路线',r.manufacturing]]){
    const line=add(review,'div','','row');add(line,'span',name);tag(add(line,'span'),value)
  }
  for(const u of r.nominal.unresolved)note(review,'名义包络未决 · '+u.a+' × '+u.b)
  if(r.total_cost!=null)note(review,'预计成本 '+r.total_cost+' '+r.currency)
  note(review,'实体抽检 '+r.samples.length+' 个姿态，预算外 '+r.omitted+' 个。')
  for(const message of r.messages)note(review,message)
  const link=add(review,'a','下载中文验收报告');link.href='review.txt';link.download='review.txt'
  function hit(e){
    const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster()
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera)
    const h=ray.intersectObjects(entries.filter(t=>t.mesh.visible).map(t=>t.mesh),false)[0]
    return {entry:entries.find(t=>t.mesh===h?.object),point:h?.point}
  }
  canvas.addEventListener('pointerdown',e=>{
    if(drag){e.stopImmediatePropagation();return}
    start=e.isPrimary?[e.clientX,e.clientY]:null
    if(!start||e.button!==0||!axis)return
    const {entry,point}=hit(e)
    if(!entry?.part.chain.some(j=>j.driver===axis))return
    const local=point.applyMatrix4(entry.mesh.matrix.clone().invert())
    const d=inputs.get(axis).d
    drag={entry,local,d,id:e.pointerId,x:e.clientX,y:e.clientY}
    e.stopImmediatePropagation();start=null;controls.enabled=false;selected=entry
    canvas.setPointerCapture(e.pointerId);appearance()
  },true)
  canvas.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return
    const {entry,local,d}=drag,[min,max]=d.range
    function project(value){
      const p=local.clone().applyMatrix4(motionMatrix(entry.part,{...q,[d.id]:value})).project(camera)
      return new T.Vector2(p.x*canvas.clientWidth/2,-p.y*canvas.clientHeight/2)
    }
    const before=q[d.id],target=project(before).add(new T.Vector2(e.clientX-drag.x,e.clientY-drag.y))
    let v=before
    const h=Math.min(.001,(max-min)/1000)
    for(let i=0;i<5;i++){
      const tangent=project(v+h).sub(project(v-h)).multiplyScalar(.5/h)
      if(tangent.lengthSq()<1e-6)break
      const step=target.clone().sub(project(v)).dot(tangent)/tangent.lengthSq()
      const cap=d.unit==='deg'?20:max-min
      v=T.MathUtils.clamp(v+T.MathUtils.clamp(step,-cap,cap),min,max)
    }
    drag.x=e.clientX;drag.y=e.clientY;update({[d.id]:v})
  })
  function end(e){
    if(!drag||drag.id!==e.pointerId)return
    drag=null;controls.enabled=true
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,end,true)
  canvas.addEventListener('pointerup',e=>{
    if(start&&e.button===0&&Math.hypot(e.clientX-start[0],e.clientY-start[1])<4){selected=hit(e).entry;appearance()}
  })
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false);camera.aspect=w/h;fit()
  }
  update(nominal);visibility();resize();new ResizeObserver(resize).observe($('#view'))
}
Promise.all([load('scene'),load('report')]).then(run).catch(e=>$('#notice').textContent='无法加载装配 · '+e.message)
