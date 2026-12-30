import initOC from "replicad-opencascadejs";
import {createRequire} from "node:module";
import {setOC,makeBox,makeCylinder,makePolygon,basicFaceExtrusion,Vector,measureVolume,exportSTEP} from "replicad";
const require=createRequire(import.meta.url);
let ready;
export async function init(){return ready??=(async()=>setOC(await initOC({locateFile:()=>require.resolve("replicad-opencascadejs/wasm"),print:()=>{},printErr:(...a)=>console.error(...a)})))();}
const v=(x,y,z)=>[x,y,z];
const box=(x0,y0,z0,x1,y1,z1)=>makeBox(v(x0,y0,z0),v(x1,y1,z1));
const cylY=(x,y,z,r,len)=>makeCylinder(r,len,v(x,y,z),v(0,1,0));
const safe=s=>{try{s?.delete()}catch{}};
function cut(s,t){let n;try{n=s.cut(t);return n;}finally{safe(t);if(n!==s)safe(s);}}
function clearHole(s,x,y,z,r,len){return cut(s,cylY(x,y,z,r,len));}
function component(id,name,category,color,shape,motion={},features=[],visualOnly=false){return {id,name,category,color,shape,motion,features,visualOnly};}
const COLORS={profile:"#a9b5c3",rail:"#64788a",plate:"#3b596c",rod:"#9ca9b9",foot:"#526b7d",plough:"#7590aa",book:"#ead7ac",insert:"#ba9871",blade:"#c3c4d2",nut:"#4f5665"};
const MOVE={gap:[0,1,0]}, TRAVEL={travel:[1,0,0]}, BOTH={gap:[0,1,0],travel:[1,0,0]}, FEED={feed:[0,1,0],travel:[1,0,0]};
function profileBody(L,W,H,y0,side,rodX){
 let s=box(-L/2,y0,0,L/2,y0+W,H);
 // Nominal illustrative slots: rectangular mouth plus wider undercut, not vendor-certified.
 for(let z=20;z<H;z+=40){
  s=cut(s,box(-L/2-1,y0-.5,z-4,L/2+1,y0+6,z+4));
  s=cut(s,box(-L/2-1,y0+3,z-8,L/2+1,y0+8,z+8));
  s=cut(s,box(-L/2-1,y0+W-6,z-4,L/2+1,y0+W+.5,z+4));
  s=cut(s,box(-L/2-1,y0+W-8,z-8,L/2+1,y0+W-3,z+8));
 }
 // Longitudinal core voids approximate typical extrusion geometry.
 for(let z=20;z<H;z+=40){
  s=cut(s,makeCylinder(4, L+2,[-L/2-1,y0+W/2,z],[1,0,0]));
 }
 if(side)for(const x of [-rodX,rodX])s=clearHole(s,x,y0-1,H/2,6.6,W+2);
 return s;
}
function earPlate(sign,plan,y0){
 const {L,H,plate,rodX}=plan;
 const x0=sign>0?L/2-48:-L/2-30, x1=sign>0?L/2+30:-L/2+48;
 let s=box(x0,y0,6,x1,y0+plate,H-6);
 s=clearHole(s,sign*rodX,y0-1,H/2,6.6,plate+2);
 for(const z of [20,H-20])s=clearHole(s,sign*(L/2-24),y0-1,z,4.4,plate+2);
 return s;
}
function ringY(x,y,z,r,inner,len){return clearHole(cylY(x,y,z,r,len),x,y-1,z,inner,len+2);}
function shoe(x,y0,y1,H,length){
 let s=box(x-length/2,y0,H+5,x+length/2,y1,H+35);
 for(const [dx,r] of [[-25,4.25],[0,3.8],[25,4.25]])s=clearHole(s,x+dx,y0-1,H+20,r,y1-y0+2);
 return s;
}
function wedge(x0,L,y0,zTop,thick,mirror=false){
 // Thin wedge inserted between jaw and book; bevel away from paper.
 const a=mirror?y0+thick:y0, b=mirror?y0:y0+thick;
 const poly=makePolygon([[x0,a,zTop-60],[x0,b,zTop-60],[x0,b,zTop],[x0,a+(b-a)*0.45,zTop]]);
 let solid=basicFaceExtrusion(poly,new Vector([L,0,0]));safe(poly);return solid;
}
export function createParts(plan,intent,{gap=plan.nom,travel=0,feed=gap/2,mode="trim"}={}){
 const {L,W,H,plate,rodX,rodLength,gMax}=plan,side=plan.architecture==="side_drilled",a=[],book=intent.workpiece,f=intent.functions;
 const add=(...args)=>{a.push(component(...args));};
 add("jaw.fixed","固定型材夹梁 "+plan.profile,"profile",COLORS.profile,profileBody(L,W,H,-W,side,rodX),{},[{op:"cut_profile",length:L},...(side?[{op:"profile_side_drill",face:"Y",count:2}]:[])]);
 add("jaw.moving","活动型材夹梁 "+plan.profile,"profile",COLORS.profile,profileBody(L,W,H,gap,side,rodX),MOVE,[{op:"cut_profile",length:L},...(side?[{op:"profile_side_drill",face:"Y",count:2}]:[])]);
 for(let j=0;j<2;j++){
  const y=j?gap:-W;add("rail."+j,"平直滑行基准 "+(j+1),"guide",COLORS.rail,box(-L/2,y,H,L/2,y+W,H+5),j?MOVE:{},[{op:"cut_profile",length:L}]);
 }
 for(const sign of [-1,1]){
  const n=sign<0?"left":"right",x=sign*rodX;
  if(!side){
   add("ear.fixed."+n,"固定端单面钻孔耳板 "+n,"cnc",COLORS.plate,earPlate(sign,plan,-W-plate),{},[{op:"drill_face",normal:"Y",count:3}]);
   add("ear.moving."+n,"活动端单面钻孔耳板 "+n,"cnc",COLORS.plate,earPlate(sign,plan,gap+W),MOVE,[{op:"drill_face",normal:"Y",count:3}]);
  }
  const start=-W-(side?0:plate)-14;
  add("rod."+n,"M12夹紧螺杆（无螺纹细节） "+n,"standard",COLORS.rod,cylY(x,start,H/2,6,rodLength));
  const nutY0=-W-(side?0:plate)-10,nutY1=gap+W+(side?0:plate);
  add("nut.fixed."+n,"固定侧螺母组 "+n,"standard",COLORS.nut,ringY(x,nutY0,H/2,10,6.2,10));
  add("nut.moving."+n,"活动侧螺母组 "+n,"standard",COLORS.nut,ringY(x,nutY1,H/2,10,6.2,10),MOVE);
  const sx=sign*(L/2-25),span=2*W+gMax+30;
  add("support."+n,"支承横梁 "+n,"profile",COLORS.foot,box(sx-20,-W-15,-20,sx+20,-W-15+span,0),{},[{op:"cut_profile",length:span}]);
 }
 if(mode==="trim"){
  const l=f.trim.toolEnvelopeAlongTravel;
  const x=travel,s0=-W,s1=gap;
  add("plough.shoe.fixed","书刨固定导向座","cnc",COLORS.plough,shoe(x,s0,0,H,l),TRAVEL,[{op:"drill_face",normal:"Y",count:3}]);
  add("plough.shoe.moving","书刨活动导向座","cnc",COLORS.plough,shoe(x,s1,s1+W,H,l),BOTH,[{op:"drill_face",normal:"Y",count:3}]);
  for(const sign of [-1,1])add("plough.guide."+sign,"Ø8 书刨光轴","standard",COLORS.rod,cylY(x+sign*25,-W-5,H+20,4,2*W+gMax+10),TRAVEL);
  add("plough.screw","横向进给丝杆（无螺纹细节）","standard",COLORS.rod,cylY(x,-W-8,H+20,3.5,2*W+gMax+16),TRAVEL);
  add("plough.carriage","进给滑块","cnc",COLORS.plate,shoe(x,feed-4,feed+4,H,68),FEED,[{op:"drill_face",normal:"Y",count:3}]);
  // Blunt reference solid indicates the cutting plane. NOT a fabrication blade.
  add("blade.envelope","刀具位置示意（不供制造）","reference",COLORS.blade,box(x-18,feed-3,H+4,x+18,feed+3,H+5),FEED,[],true);
  add("workpiece","A5书芯（切削对象，示意）","reference",COLORS.book,box(-book.length/2,0,H+5-book.width,book.length/2,gap,H+5),{},[],true);
 }else if(mode==="backing"){
  const t=f.backing.insertThickness,raised=f.backing.shoulderExposure,workGap=gap-2*t;
  add("backing.fixed","起脊斜肩夹板 A","cnc",COLORS.insert,wedge(-book.length/2-8,book.length+16,0,H+5,t,false),{},[{op:"wedge_stock"}]);
  add("backing.moving","起脊斜肩夹板 B","cnc",COLORS.insert,wedge(-book.length/2-8,book.length+16,gap-t,H+5,t,true),MOVE,[{op:"wedge_stock"}]);
  add("workpiece","书芯起脊保留高度","reference",COLORS.book,box(-book.length/2,t,H+5+raised-book.width,book.length/2,t+workGap,H+5+raised),{},[],true);
 }else if(mode==="press"){
  const t=8,h=f.press.faceWidth,length=f.press.faceLength;
  add("press.fixed","大面积压板 A","cnc",COLORS.insert,box(-length/2,0,H-h,length/2,t,H+5),{},[{op:"saw_plate"}]);
  add("press.moving","大面积压板 B","cnc",COLORS.insert,box(-length/2,gap-t,H-h,length/2,gap,H+5),MOVE,[{op:"saw_plate"}]);
  add("workpiece","书芯夹压参考","reference",COLORS.book,box(-book.length/2,t,H-book.width,book.length/2,gap-t,H),{},[],true);
 }else throw new Error("Unsupported mode "+mode);
 return a;
}
function bbox(s){const b=s.boundingBox;try{return b.bounds.map(v=>Array.from(v));}finally{safe(b);}}
function aabbOverlap(a,b,t=.0002){return [0,1,2].every(k=>Math.min(a[1][k],b[1][k])-Math.max(a[0][k],b[0][k])>t);}
export function verify(parts){
 const solids=parts.filter(p=>!p.visualOnly),bounds=solids.map(p=>bbox(p.shape)),hits=[],invalid=[],count={broadphase:0,booleanTests:0};
 for(let a=0;a<solids.length;a++){
  const vol=measureVolume(solids[a].shape);
  if(!Number.isFinite(vol)||vol<1e-6)invalid.push({part:solids[a].id,volume:vol});
  for(let b=a+1;b<solids.length;b++){
   count.broadphase++;if(!aabbOverlap(bounds[a],bounds[b]))continue;
   count.booleanTests++;let overlap;
   try{overlap=solids[a].shape.intersect(solids[b].shape);const volume=measureVolume(overlap);if(volume>.002)hits.push({a:solids[a].id,b:solids[b].id,volume_mm3:volume});}
   catch(e){hits.push({a:solids[a].id,b:solids[b].id,error:String(e)});}
   finally{safe(overlap);}
  }
 }
 return {status:hits.length||invalid.length?"fail":"pass",count,hits,invalid};
}
export function exportScene(parts,plan,intent,pose,mode){
 const scene={title:intent.title+" / "+mode,units:"mm",mode,pose,ranges:{gap:[pose.gap,plan.gMax],travel:mode==="trim"?[-intent.functions.trim.travel/2,intent.functions.trim.travel/2]:[0,0],feed:mode==="trim"?[4,pose.gap-4]:[0,0]},parts:[]};
 for(const p of parts){
  const m=p.shape.mesh({tolerance:.1,angularTolerance:.25});
  scene.parts.push({id:p.id,name:p.name,category:p.category,color:p.color,vertices:Array.from(m.vertices),normals:Array.from(m.normals),triangles:Array.from(m.triangles),motion:p.motion,visualOnly:p.visualOnly,features:p.features});
 }
 return scene;
}
export async function stepBytes(parts){const shapes=parts.filter(p=>!p.visualOnly).map(p=>({shape:p.shape,name:p.name,color:p.color}));const b=exportSTEP(shapes,{unit:"MM",modelUnit:"MM"});return Buffer.from(await b.arrayBuffer());}
export function disposeParts(parts){for(const p of parts)safe(p.shape);}
