// Planar four-bar, fixed A,D. Branch sign is orient(B,D,C).
const rad=Math.PI/180
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const near=(a,b)=>Math.abs(a-b)<=1e-7
export function requirePlanar(test,code,message,detail={}){
  if(!test)throw Object.assign(Error(message),{code,detail})
}
const check=requirePlanar
function fields(o,keys){
  check(o&&typeof o==='object'&&!Array.isArray(o),'INVALID_OBJECT','需要对象')
  for(const key of Object.keys(o))check(keys.includes(key),'UNKNOWN_FIELD','未知的约束字段',{key})
}
function angle(x){return Number.isFinite(x)&&Math.abs(x)<=3600}
const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e5)
export function planarModel(doc){
  fields(doc,['schema','title','units','joints','lengths','drivers','branch','samples'])
  check(doc.schema==='mechanica.planar4r/0.7'&&doc.units==='mm'&&typeof doc.title==='string'&&doc.title.trim(),'SCHEMA','仅支持毫米制平面四转动副机构')
  check(Array.isArray(doc.joints)&&Array.isArray(doc.lengths)&&Array.isArray(doc.drivers),'INVALID_GRAPH','需要关节、长度约束和驱动数组')
  const joints=new Map()
  for(const j of doc.joints){
    fields(j,['id','kind','fixed'])
    check(['A','B','C','D'].includes(j.id)&&j.kind==='R','TOPOLOGY','关节必须是 A、B、C、D 四个平面转动副')
    check(!joints.has(j.id),'REDUNDANT','同一关节被重复声明',{id:j.id})
    if(['A','D'].includes(j.id))check(validPoint(j.fixed),'UNDERCONSTRAINED','地架铰点缺少固定坐标',{id:j.id})
    else check(j.fixed===undefined,'OVERCONSTRAINED','活动铰点被额外固定',{id:j.id})
    joints.set(j.id,j)
  }
  check(joints.size===4,'UNDERCONSTRAINED','四个关节未完整定义')
  const A=joints.get('A').fixed,D=joints.get('D').fixed,ground=dist(A,D)
  check(ground>=1&&ground<=5000,'GROUND','地架长度须在 1 至 5000 mm 内')
  const lengths=new Map()
  for(const link of doc.lengths){
    fields(link,['between','mm'])
    check(typeof link.between==='string'&&/^[ABCD]{2}$/.test(link.between),'LINK_ID','杆件端点无效')
    const key=[...link.between].sort().join('')
    check(['AB','BC','CD','AD'].includes(key),'OVERCONSTRAINED','附加对角约束会改变机构自由度',{key})
    check(Number.isFinite(link.mm)&&link.mm>=1&&link.mm<=5000,'LENGTH','杆长须在 1 至 5000 mm 内',{key})
    if(lengths.has(key)){
      const same=near(link.mm,lengths.get(key))
      check(false,same?'REDUNDANT':'CONFLICT',same?'重复的杆长约束':'同一杆件长度冲突',{key,first:lengths.get(key),second:link.mm})
    }
    if(key==='AD')check(near(link.mm,ground),'CONFLICT','地架校核长度与固定坐标冲突',{ground,declared:link.mm})
    lengths.set(key,link.mm)
  }
  const missing=['AB','BC','CD'].filter(k=>!lengths.has(k))
  check(!missing.length,'UNDERCONSTRAINED','活动杆长度约束不足',{missing,freeBeforeDrive:1+missing.length})
  check(doc.drivers.length>0,'UNDERCONSTRAINED','缺少主动输入，仍有一个自由度',{remaining:1})
  check(doc.drivers.length===1,'OVERCONSTRAINED','只允许一个主动驱动',{drivers:doc.drivers.length})
  const drive=doc.drivers[0]
  fields(drive,['link','rangeDeg','valueDeg'])
  check(drive.link==='AB','DRIVER','仅支持 AB 杆相对世界 +X 的逆时针角度')
  check(Array.isArray(drive.rangeDeg)&&drive.rangeDeg.length===2&&drive.rangeDeg.every(angle),'RANGE','驱动区间必须是有限角度对')
  const [lo,hi]=drive.rangeDeg
  check(lo<hi&&hi-lo<=360&&angle(drive.valueDeg)&&drive.valueDeg>=lo&&drive.valueDeg<=hi,'RANGE','角度区间必须递增且不超过一圈，名义角必须位于区间内')
  check(['positive','negative'].includes(doc.branch),'BRANCH','必须显式选择正或负装配分支')
  const samples=doc.samples===undefined?13:doc.samples
  check(Number.isInteger(samples)&&samples>=2&&samples<=33,'SAMPLE_LIMIT','等距抽检数量须在 2 至 33 内')
  const ab=lengths.get('AB'),bc=lengths.get('BC'),cd=lengths.get('CD')
  const phi=Math.atan2(D[1]-A[1],D[0]-A[0]),sign=doc.branch==='positive'?1:-1
  // |BD|^2 = g² + a² - 2ga cos(theta-phi). Endpoints and k*pi
  // contain all extrema. Strict inequalities keep the circle roots distinct.
  const angles=new Set([lo,hi])
  for(let k=Math.ceil((lo*rad-phi)/Math.PI);k<=Math.floor((hi*rad-phi)/Math.PI);k++)
    angles.add(Math.max(lo,Math.min(hi,(phi+k*Math.PI)/rad)))
  const extrema=[...angles].sort((a,b)=>a-b).map(theta=>({theta,distance:Math.hypot(ground-ab*Math.cos(theta*rad-phi),ab*Math.sin(theta*rad-phi))}))
  const lower=Math.abs(bc-cd),upper=bc+cd,guard=Math.max(ground,ab,bc,cd)*1e-8
  const nearest=extrema.reduce((x,y)=>x.distance<y.distance?x:y)
  const farthest=extrema.reduce((x,y)=>x.distance>y.distance?x:y)
  const margins={inner:nearest.distance-lower,outer:upper-farthest.distance}
  const evidence={extrema,lower,upper,guard,margins}
  check(margins.inner>=-guard&&margins.outer>=-guard,'UNREACHABLE','行程中存在两圆不相交的角度，无法闭合',evidence)
  check(margins.inner>guard&&margins.outer>guard,'SINGULAR','行程触及或过于接近圆相切、同心或分支合并状态',evidence)
  return {A,D,ground,ab,bc,cd,phi,sign,lo,hi,nominal:drive.valueDeg,samples,evidence,
    mobility:{freeCoordinates:['Bx','By','Cx','Cy'],lengthConstraints:3,beforeDrive:1,afterDrive:0,active:'AB',passive:['BC','DC'],groundCheck:lengths.has('AD')}}
}
export function solvePlanar(m,theta){
  const {A,D,ground,ab,bc,cd,phi,sign}=m
  check(Number.isFinite(theta)&&theta>=m.lo&&theta<=m.hi,'RANGE','驱动角越界',{theta,lo:m.lo,hi:m.hi})
  const t=theta*rad,B=[A[0]+ab*Math.cos(t),A[1]+ab*Math.sin(t)]
  const x=D[0]-B[0],y=D[1]-B[1],d=Math.hypot(x,y)
  const along=((bc-cd)*(bc+cd)+d*d)/(2*d)
  const h=Math.sqrt(((bc+cd)**2-d*d)*(d*d-(bc-cd)**2))/(2*d)
  const C=[B[0]+(along*x-sign*h*y)/d,B[1]+(along*y+sign*h*x)/d]
  // Factor the longer vector out of D-B to unwrap its argument continuously.
  const u=t-phi
  const diagonal=ground>=ab?phi+Math.atan2(-ab*Math.sin(u),ground-ab*Math.cos(u))
    :t+Math.PI+Math.atan2(ground*Math.sin(u),ab-ground*Math.cos(u))
  const angles={AB:theta,BC:(diagonal+sign*Math.atan2(h,along))/rad,DC:(diagonal+sign*Math.atan2(h,along-d))/rad}
  const residuals=[Math.abs(dist(A,B)-ab),Math.abs(dist(B,C)-bc),Math.abs(dist(C,D)-cd)]
  for(const [P,len,deg] of [[B,bc,angles.BC],[D,cd,angles.DC]])
    residuals.push(dist(C,[P[0]+len*Math.cos(deg*rad),P[1]+len*Math.sin(deg*rad)]))
  const residual=Math.max(...residuals),orientation=x*(C[1]-B[1])-y*(C[0]-B[0])
  check(residual<=1e-6&&orientation*sign>0,'CLOSURE_ERROR','闭环残差或分支符号不满足要求',{theta,residual,orientation})
  return {theta,points:{A,B,C,D},angles,residual,orientation}
}
