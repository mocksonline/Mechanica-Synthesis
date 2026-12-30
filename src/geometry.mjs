import initOC from "replicad-opencascadejs";
import {createRequire} from "node:module";
import {backingSpec} from "./backing.mjs";
import {GRIP_DIMENSIONS} from "./additive.mjs";
import {setOC,makeBox,makeCylinder,makePolygon,makeLine,makeThreePointArc,assembleWire,makeFace,basicFaceExtrusion,Vector,measureVolume,exportSTEP} from "replicad";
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
function wedge(x0,L,y0,zTip,thick,slope,mirror=false){
 // Actual inner support edge is above the guide. The slope follows the
 // tangent of the nominal circular spine, falling outwards from the tip.
 const outer=mirror?y0+thick:y0, inner=mirror?y0:y0+thick;
 const poly=makePolygon([[x0,outer,zTip-70],[x0,inner,zTip-70],[x0,inner,zTip],[x0,outer,zTip-thick*slope]]);
 let solid=basicFaceExtrusion(poly,new Vector([L,0,0]));safe(poly);return solid;
}
function roundBook(length,y0,y1,zEdge,width,sag){
 const x=-length/2, zBottom=zEdge-width;
 const p0=[x,y0,zBottom],p1=[x,y1,zBottom],p2=[x,y1,zEdge],p3=[x,y0,zEdge],mid=[x,(y0+y1)/2,zEdge+sag];
 const edges=[makeLine(p0,p1),makeLine(p1,p2),makeThreePointArc(p2,mid,p3),makeLine(p3,p0)];
 const wire=assembleWire(edges), face=makeFace(wire), solid=basicFaceExtrusion(face,new Vector([length,0,0]));
 safe(face);safe(wire);for(const e of edges)safe(e);return solid;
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
  const l=Math.min(80,f.trim.toolEnvelopeAlongTravel-20);
  const x=travel,s0=-W,s1=gap;
  add("plough.shoe.fixed","书刨固定导向座","cnc",COLORS.plough,shoe(x,s0,0,H,l),TRAVEL,[{op:"drill_face",normal:"Y",count:3}]);
  add("plough.shoe.moving","书刨活动导向座","cnc",COLORS.plough,shoe(x,s1,s1+W,H,l),BOTH,[{op:"drill_face",normal:"Y",count:3}]);
  for(const sign of [-1,1])add("plough.guide."+sign,"Ø8 书刨光轴","standard",COLORS.rod,cylY(x+sign*25,-W-5,H+20,4,2*W+gMax+10),TRAVEL);
  // Metal screw extends into the separate handwheel core; the outer grip
  // is replaceable stock or a printed auxiliary ring, never the main load path.
  const knobY=gMax+W+5,knob=GRIP_DIMENSIONS;
  add("plough.screw","横向进给丝杆（简化螺纹）","standard",COLORS.rod,cylY(x,-W-8,H+20,3.5,2*W+gMax+25),TRAVEL);
  add("plough.knob.core","进给手轮金属芯（接口示意）","standard",COLORS.rod,ringY(x,knobY,H+20,knob.coreRadius,3.75,knob.length),TRAVEL);
  const isPrint=plan.grip_route==="fdm";
  add("plough.knob.grip",isPrint?"进给手轮打印握持环":"进给手轮外购握持环",isPrint?"printed":"standard",isPrint?"#d1965a":COLORS.nut,ringY(x,knobY,H+20,knob.outerRadius,knob.innerRadius,knob.length),TRAVEL,isPrint?[{op:"fdm_print",material:plan.additive?.part.material,orientation:"+Y",layerHeight:0.2}]:[]);
  add("plough.carriage","进给滑块","cnc",COLORS.plate,shoe(x,feed-4,feed+4,H,68),FEED,[{op:"drill_face",normal:"Y",count:3}]);
  // Blunt generic purchased cutter blank, not a dimensioned cutting-edge or sharpening design.
  const bf=makePolygon([[x-25,feed-3.4,H+3],[x+38,feed-3.4,H+3],[x+50,feed-1,H+3],[x+50,feed+1,H+3],[x+38,feed+3.4,H+3],[x-25,feed+3.4,H+3]]);
  const blade=basicFaceExtrusion(bf,new Vector([0,0,2]));safe(bf);
  add("plough.blade","书刨刀片（外购刀具选型示意）","standard","#d9e3ed",blade,FEED,[]);
  add("workpiece","A5书芯（切削对象，示意）","reference",COLORS.book,box(-book.length/2,0,H+5-book.width,book.length/2,gap,H+5),{},[],true);
 }else if(mode==="backing"){
  const t=f.backing.insertThickness, spec=backingSpec(intent),workGap=gap-2*t;
  const tip=H+5+spec.inner_rise_mm;
  add("backing.fixed","高出滑面的切线斜肩夹板 A","cnc",COLORS.insert,wedge(-book.length/2-8,book.length+16,0,tip,t,spec.slope,false),{},[{op:"wedge_stock"}]);
  add("backing.moving","高出滑面的切线斜肩夹板 B","cnc",COLORS.insert,wedge(-book.length/2-8,book.length+16,gap-t,tip,t,spec.slope,true),MOVE,[{op:"wedge_stock"}]);
  // Raised unbacked book: side edges protrude by the shoulder allowance.
  // Lowering the circular target by that allowance places its tangent at the insert inner tip.
  const sag=(workGap/2)*Math.tan(spec.tangent_angle_deg*Math.PI/360);
  add("workpiece","扒圆后露出的书脊（参考）","reference",COLORS.book,roundBook(book.length,t,t+workGap,tip+spec.preform_exposure_mm,book.width,sag),{},[],true);
 }else if(mode==="press"){
  const t=8,h=f.press.faceWidth,length=f.press.faceLength;
  add("press.fixed","大面积压板 A","cnc",COLORS.insert,box(-length/2,0,H-h,length/2,t,H+5),{},[{op:"saw_plate"}]);
  add("press.moving","大面积压板 B","cnc",COLORS.insert,box(-length/2,gap-t,H-h,length/2,gap,H+5),MOVE,[{op:"saw_plate"}]);
  add("workpiece","书芯夹压参考","reference",COLORS.book,box(-book.length/2,t,H-book.width,book.length/2,gap-t,H),{},[],true);
 }else throw new Error("Unsupported mode "+mode);
 return a;
}
function bbox(s){const b=s.boundingBox;try{return b.bounds.map(v=>Array.from(v));}finally{safe(b);}}
export function checkBookHeight(parts,plan,mode){
 const book=parts.find(p=>p.id==="workpiece"); if(!book)throw Error("Missing book reference for height verification");
 const actual=bbox(book.shape)[0][2], expected=plan.height[mode+"_bottom_mm"];
 const padBottom=mode==="press"?Math.min(...parts.filter(p=>p.id.startsWith("press.")).map(p=>bbox(p.shape)[0][2])):null;
 const ok=Math.abs(actual-expected)<1e-4&&actual-plan.height.base_z_mm>=plan.height.required_clearance_mm-1e-4&&(padBottom===null||padBottom>=plan.height.base_z_mm-1e-4);
 return {status:ok?"pass":"fail",mode,book_bottom_mm:actual,expected_bottom_mm:expected,clearance_mm:actual-plan.height.bench_z_mm,press_pad_bottom_mm:padBottom};
}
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
 const scene={title:intent.title+" / "+({trim:"裁切",backing:"起脊",press:"压平"}[mode]??mode),units:"mm",mode,pose,ranges:{gap:[pose.gap,plan.gMax],travel:mode==="trim"?[-intent.functions.trim.travel/2,intent.functions.trim.travel/2]:[0,0],feed:mode==="trim"?[4,pose.gap-4]:[0,0]},parts:[]};
 for(const p of parts){
  const m=p.shape.mesh({tolerance:.1,angularTolerance:.25});
  scene.parts.push({id:p.id,name:p.name,category:p.category,color:p.color,vertices:Array.from(m.vertices),normals:Array.from(m.normals),triangles:Array.from(m.triangles),motion:p.motion,visualOnly:p.visualOnly,features:p.features});
 }
 return scene;
}
export async function stepBytes(parts){const shapes=parts.filter(p=>!p.visualOnly).map(p=>({shape:p.shape,name:p.name,color:p.color}));const b=exportSTEP(shapes,{unit:"MM",modelUnit:"MM"});return Buffer.from(await b.arrayBuffer());}
export function disposeParts(parts){for(const p of parts)safe(p.shape);}
