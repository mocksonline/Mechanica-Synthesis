import {readFileSync} from "node:fs";
import {analyzeManufacturing,fixtureManufacturingProgram} from "./manufacturing.mjs";
import {defaultTypes} from "./catalog.mjs";
import {backingSpec} from "./backing.mjs";
import {estimateAdditive,gripRecipe} from "./additive.mjs";
const fail=(code,message,detail={})=>{throw Object.assign(new Error(message),{code,detail});};
const number=(n,label,lo,hi)=>{if(!Number.isFinite(n)||n<lo||n>hi)fail("INVALID_INTENT",label,{value:n,range:[lo,hi]});return n;};
const round=n=>Math.round(n*100)/100;
export function loadJSON(file){return JSON.parse(readFileSync(file,"utf8"));}
export function normalize(i){
 if(i?.schema!=="mechanica.intent/0.1"||i?.task!=="bookbinding_fixture")fail("UNSUPPORTED_IR","This prototype implements only the bookbinding_fixture lowering family.");
 const w=i.workpiece,f=i.functions,p=i.policy;
 if(!w||!f?.clamp||!f?.trim||!f?.backing||!f?.press||!p)fail("INVALID_INTENT","Missing typed functional requirements");
 const len=number(w.length,"workpiece.length",50,450), width=number(w.width,"workpiece.width",50,320);
 const t=w.clampThickness; if(!t)fail("INVALID_INTENT","clampThickness required");
 number(t.min,"thickness.min",5,100);number(t.nominal,"thickness.nominal",t.min,100);number(t.max,"thickness.max",t.nominal,100);
 if(!Array.isArray(f.clamp.gap)||f.clamp.gap.length!==2)fail("INVALID_INTENT","clamp.gap must be a range");
 number(f.clamp.gap[0],"gap min",0,t.min);number(f.clamp.gap[1],"gap max",t.max,120);
 number(f.clamp.minUnderBookClearanceMM??10,"minUnderBookClearanceMM",0,60);
 number(f.clamp.holdingForceN,"holdingForceN",10,1500);number(f.clamp.maxJawDeflectionMM,"maxJawDeflectionMM",.01,2);
 number(f.trim.travel,"trim.travel",len,550);number(f.trim.toolEnvelopeAlongTravel,"toolEnvelopeAlongTravel",100,160);
 number(f.trim.runwayEachEnd,"runwayEachEnd",5,50);number(f.trim.minToolClearanceMM,"minToolClearanceMM",.1,10);
 number(f.backing.insertThickness,"backing.insertThickness",5,20);number(f.backing.shoulderExposure,"shoulderExposure",1,7);
 number(f.backing.spineSag??3,"spineSag",.5,20);number(f.backing.insertRise??12,"insertRise",5,40);
 try{backingSpec(i)}catch(e){fail("BACKING_GEOMETRY",e.message)};
 number(f.press.faceLength,"press.faceLength",len,480);number(f.press.faceWidth,"press.faceWidth",width,350);
 if(!Array.isArray(p.allowedProfiles)||!p.allowedProfiles.length||!p.allowedProfiles.every(x=>typeof x==="string"))fail("INVALID_INTENT","allowedProfiles required");
 number(p.maxProfileSideFeatures,"maxProfileSideFeatures",0,100);number(p.maxCncSetupDirectionsPerPart,"maxCncSetupDirectionsPerPart",0,6);
 if(p.maxMachiningSetupBatches!==undefined)number(p.maxMachiningSetupBatches,"maxMachiningSetupBatches",0,100);number(p.maxEstimatedCostCNY,"maxEstimatedCostCNY",0,100000);
 if(typeof p.allowCustomFlatPlate!=="boolean")fail("INVALID_INTENT","allowCustomFlatPlate required");
 return i;
}
// Bench datum is the bottom of the 20mm support crossbars; Z=0 is the jaw base.
// The working face should also extend below the full book, not merely clear the bench.
export function heightEnvelope(intent,H){
 const w=intent.workpiece,f=intent.functions,baseZ=0,benchZ=-20;
 const required=f.clamp.minUnderBookClearanceMM??10;
 const trimBottom=H+5-w.width;
 const backingBottom=H+5+backingSpec(intent).inner_rise_mm+f.backing.shoulderExposure-w.width;
 const pressBottom=H-w.width,pressPadBottom=H-f.press.faceWidth;
 const minBookBottom=Math.min(trimBottom,backingBottom,pressBottom);
 const available=minBookBottom-baseZ;
 return {book_width_mm:w.width,jaw_height_mm:H,bench_z_mm:benchZ,base_z_mm:baseZ,trim_bottom_mm:trimBottom,backing_bottom_mm:backingBottom,press_bottom_mm:pressBottom,press_pad_bottom_mm:pressPadBottom,book_clearance_above_base_mm:available,book_clearance_above_bench_mm:minBookBottom-benchZ,required_clearance_mm:required,adequate:available>=required&&pressPadBottom>=baseZ};
}
export function enumerate(intent,catalog){
 const i=normalize(intent),{workpiece:w,functions:f,policy:p}=i,pr=catalog.prices;
 const L=Math.ceil(Math.max(f.trim.travel+f.trim.toolEnvelopeAlongTravel+2*f.trim.runwayEachEnd,w.length+100,f.press.faceLength+100)/20)*20;
 const gMax=f.clamp.gap[1],gMin=w.clampThickness.min,nom=w.clampThickness.nominal;
 const out=[];
 const registry=defaultTypes();
 const typedProfiles=registry.query(catalog.profiles,"stock.profile.tslot").map(x=>x.record);
 for(const profile of typedProfiles.filter(s=>p.allowedProfiles.includes(s.id))){
  for(const architecture of ["ear_plate","side_drilled"]) for(const grip_route of ["stock","fdm"]){
   const H=profile.height,W=profile.width,plate=8,side=architecture==="side_drilled",rodX=side?L/2-22:L/2+15;
   const height=heightEnvelope(i,H);
   const rodLength=Math.ceil((gMax+2*W+(side?0:2*plate)+30)/10)*10;
   // Simplified simply-supported central load, not a connection/section verification.
   const span=2*rodX;
   const deflection=f.clamp.holdingForceN*span**3/(48*69000*profile.I_lateral_mm4);
   const costs=[
    {name:"Two stock profiles",cost:2*L/1000*profile.price_per_m,quantity:2,op:"stock"},
    {name:"Saw cuts",cost:2*pr.saw_per_cut,quantity:2,op:"cut_profile"},
    {name:"Guide strips",cost:2*L/1000*pr.stock_guide_strip_per_m,quantity:2,op:"stock"},
    {name:"Threaded rods",cost:2*rodLength/1000*pr.threaded_rod_per_m,quantity:2,op:"stock"},
    {name:"Nuts and washers",cost:4*pr.nut_washer_set,quantity:4,op:"stock"},
    {name:"Support pair",cost:pr.support_pair,quantity:2,op:"stock"},
    {name:"Plough hardware",cost:pr.plough_stock_set,quantity:1,op:"stock"},
    {name:"Book plough blade",cost:pr.book_plough_blade,quantity:1,op:"stock"},
    {name:"Feed handwheel metal core",cost:pr.metal_grip_core,quantity:1,op:"stock"},
    {name:"Plough carrier stock",cost:pr.plough_cnc_blank,quantity:3,op:"stock"},
    {name:"Backing inserts",cost:pr.backing_insert_pair,quantity:2,op:"stock"},
    {name:"Press plates",cost:pr.press_plate_pair,quantity:2,op:"stock"},
    {name:"Manual assembly",cost:24*pr.hand_assembly_per_min,quantity:24,op:"labor"}
   ];
   if(!side) costs.push({name:"Four simple ear plates",cost:4*pr.flat_plate_blank,quantity:4,op:"stock"},{name:"T-slot fastener sets",cost:8*pr.t_slot_fastener_set,quantity:8,op:"stock"});
   const manufacturing=analyzeManufacturing(fixtureManufacturingProgram(architecture),p,pr);
   costs.push(...manufacturing.costs);
   const additive=grip_route==="fdm"?estimateAdditive(gripRecipe(),p,catalog):null;
   if(additive)costs.push(...additive.costs);else costs.push({name:"Stock handwheel grip",cost:pr.stock_grip,quantity:1,op:"stock"});
   const total=round(costs.reduce((a,b)=>a+b.cost,0)), reasons=[...manufacturing.diagnostics,...(additive?.diagnostics??[])];
   if(!Number.isFinite(total)||costs.some(c=>!Number.isFinite(c.cost)||c.cost<0))reasons.push({code:"MISSING_PRICE",message:"Cost table has unresolved price"});
   if(!side&&!p.allowCustomFlatPlate)reasons.push({code:"CUSTOM_PLATE_NOT_ALLOWED",message:"Ear-plate branch needs four one-face plates"});
   if(deflection>f.clamp.maxJawDeflectionMM)reasons.push({code:"ESTIMATED_STIFFNESS",message:"Simplified transverse jaw deflection exceeds target",estimate_mm:deflection,max_mm:f.clamp.maxJawDeflectionMM});
   if(total>p.maxEstimatedCostCNY)reasons.push({code:"COST_LIMIT",message:"Illustrative total exceeds cost policy",estimate:total,limit:p.maxEstimatedCostCNY});
   if(rodX-6 < w.length/2+f.trim.minToolClearanceMM)reasons.push({code:"ROD_WORKPIECE_INTERFERENCE",message:"Rod intersects workpiece envelope"});
   if(f.backing.insertThickness*2+w.clampThickness.max>gMax)reasons.push({code:"BACKING_GAP",message:"Backing inserts plus workpiece exceed clamp gap"});
   if(!height.adequate)reasons.push({code:"BOOK_HEIGHT",message:"Jaw height insufficient for book width and press-pad clearance",...height});
   if(L/2-45-w.length/2<5)reasons.push({code:"SUPPORT_KEEP_OUT",message:"Support overlaps workpiece envelope"});
   out.push({id:profile.id+"-"+architecture+"-"+grip_route,profile:profile.id,architecture,grip_route,additive,height,L,W,H,plate,rodX,rodLength,gMin,gMax,nom,deflection_mm:round(deflection*1000)/1000,total_cost:total,costs:costs.map(c=>({...c,cost:round(c.cost)})),accepted:!reasons.length,reasons,sideFeatures:manufacturing.sideFeatures,manufacturing});
  }
 }
 return out.sort((a,b)=>(a.total_cost-b.total_cost)||(p.preferFewerMachinedFeatures?(a.sideFeatures-b.sideFeatures):0)||a.id.localeCompare(b.id));
}
export function plan(intent,catalog){
 const candidates=enumerate(intent,catalog),selected=candidates.find(x=>x.accepted);
 return {status:selected?"planned":"infeasible",selected:selected??null,candidates,costs:selected?.costs??[],checks:[],limitations:[...intent.assumptions??[],"Estimated costs deliberately illustrative; no real supplier quote.","Catalog T-slot sections and mechanical properties are approximate placeholders.","No material/contact FEA, screw preload or toleranced assembly-path certification in v0.1."]};
}
