#!/usr/bin/env node
import {mkdirSync,writeFileSync,readFileSync,existsSync,copyFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {loadJSON,plan} from "./planner.mjs";
import {auditFeatureCoverage} from "./manufacturing.mjs";
import {backingSpec} from "./backing.mjs";
import {localizeReport} from "./localize.mjs";
import {defaultTypes,defaultComponents,externalSources} from "./catalog.mjs";
import {init,createParts,verify,checkBookHeight,exportScene,stepBytes,disposeParts} from "./geometry.mjs";
const home=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const args=process.argv.slice(2);
const get=(key,defaultValue)=>{let ix=args.indexOf(key);return ix<0?defaultValue:args[ix+1];};
const output=(dir,name,data)=>writeFileSync(path.join(dir,name),JSON.stringify(data,null,2)+"\n");
const check=(name,status,detail)=>({name,status,detail});
async function main(){
 if(args[0]==="catalog"){
  const registry=defaultTypes(),stock=loadJSON(get("--catalog",path.join(home,"catalog/stock.json"))).profiles,records=[...stock,...defaultComponents()];
  const type=get("--type","component");
  if(args[1]==="list"){console.log(JSON.stringify({type,types:registry.list(type),components:registry.query(records,type)},null,2));return;}
  if(args[1]==="describe"&&args[2]){console.log(JSON.stringify(registry.describe(args[2]),null,2));return;}
  if(args[1]==="sources"){console.log(JSON.stringify(externalSources(),null,2));return;}
  throw new Error("Usage: catalog list --type TYPE | catalog describe TYPE | catalog sources");
 }
 if(args[0]!=="compile"||!args[1]){
  console.error("Usage: node src/cli.mjs compile PATH --out DIRECTORY [--catalog PATH] [--plan-only]");
  process.exitCode=2;return;
 }
 const intent=loadJSON(args[1]),cat=loadJSON(get("--catalog",path.join(home,"catalog/stock.json")));
 const out=path.resolve(get("--out","out"));if(existsSync(out))throw Object.assign(new Error("Output directory already exists; choose a fresh --out directory"),{code:"OUTPUT_EXISTS"});
 mkdirSync(out,{recursive:true});
 let report;
 try{report=plan(intent,cat);}catch(e){report={status:"invalid",error:{code:e.code??"INVALID_INTENT",message:e.message,detail:e.detail??{}}};output(out,"report.json",report);console.log(JSON.stringify(report));process.exitCode=2;return;}
 report.currency=cat.currency;report.cost_basis=cat.price_basis;report.geometry_basis=cat.geometry_basis;
 report.checks.push(check("Feature and setup policy",report.selected?"pass":"fail",report.selected?"Candidate selected from finite catalog under declared policy.":"No feasible candidate."));
 output(out,"intent.json",intent);
 if(!report.selected||args.includes("--plan-only")){
  output(out,"report.json",report);localizeReport(out);console.log(JSON.stringify({status:report.status,selected:report.selected?.id??null,candidates:report.candidates.length,report:path.join(out,"report.json")}));if(!report.selected)process.exitCode=3;return;
 }
 await init();
 // Exact CAD checks in nominal poses of all three attachment modes. Reject the entire engineering candidate on a collision.
 let chosen=null,nominal=[];
 for(const candidate of report.candidates.filter(c=>c.accepted)){
  const modes=["trim","backing","press"];const stash=[];let failure=false;
  for(const mode of modes){
   const gap=mode==="trim"?candidate.nom:candidate.nom+2*(mode==="backing"?intent.functions.backing.insertThickness:8);
   const pose={gap,travel:0,feed:gap/2};
   if(gap>candidate.gMax){failure=true;candidate.reasons.push({code:"MODE_GAP",mode,gap,max:candidate.gMax});break;}
   let parts=createParts(candidate,intent,{...pose,mode});
   let q=verify(parts);
   stash.push({parts,pose,mode,q});
   if(q.status!=="pass"){failure=true;candidate.reasons.push({code:"B_REP_INTERFERENCE",mode,detail:q});break;}
  }
  if(failure){candidate.accepted=false;candidate.geometry_rejected=true;stash.forEach(s=>disposeParts(s.parts));continue;}
  chosen=candidate;nominal=stash;break;
 }
 if(!chosen){report.status="geometry_infeasible";report.selected=null;report.costs=[];output(out,"report.json",report);console.log(JSON.stringify({status:report.status,report:path.join(out,"report.json")}));process.exitCode=4;return;}
 report.selected=chosen;report.costs=chosen.costs;
 // Real generated features must agree with the planned machining program.
 const trimParts=nominal.find(x=>x.mode==="trim").parts;
 const featureAudit=auditFeatureCoverage(chosen.manufacturing,trimParts);
 report.checks.push(check("Machining feature manifest coverage",featureAudit.status,featureAudit));
 const printedParts=trimParts.filter(p=>p.features.some(f=>f.op==="fdm_print"));
 const additiveOK=chosen.grip_route==="fdm"?chosen.additive?.accepted&&printedParts.length===1&&printedParts[0].id===chosen.additive.part.id:printedParts.length===0;
 report.checks.push(check("Additive manufacturing policy",additiveOK?"pass":"fail",{material:chosen.additive?.part.material??"无",mass_g:chosen.additive?.mass_g??0,minutes:chosen.additive?.part.machineMinutes??0}));
 if(chosen.additive)output(out,"additive.json",chosen.additive);
 output(out,"manufacturing.json",chosen.manufacturing);
 // Analytic interval checks for the declared simple axes/envelopes.
 const f=intent.functions,L=chosen.L;
 const runway=(L-f.trim.travel-f.trim.toolEnvelopeAlongTravel)/2;
 const rodClear=chosen.rodX-6-intent.workpiece.length/2;
 const supportClear=L/2-45-intent.workpiece.length/2;
 report.checks.push(check("Trim travel interval",runway>=f.trim.runwayEachEnd?"pass":"fail",{available_each_end_mm:runway,required_each_end_mm:f.trim.runwayEachEnd}));
 report.checks.push(check("Rod / workpiece interval",rodClear>=f.trim.minToolClearanceMM?"pass":"fail",{clearance_mm:rodClear}));
 report.checks.push(check("Support / hanging book interval",supportClear>=5?"pass":"fail",{clearance_mm:supportClear}));
 report.checks.push(check("Book width / usable jaw height",chosen.height.adequate?"pass":"fail",chosen.height));
 for(const n of nominal){const q=checkBookHeight(n.parts,chosen,n.mode);report.checks.push(check("Actual book height: "+n.mode,q.status,q));}
 report.checks.push(check("Backing shoulder tangent geometry","pass",{...backingSpec(intent),meaning:"Nominal target arc tangent at raised jaw tip; the preform is lifted above that by shoulder allowance."}));
 report.checks.push(check("Clamp span",chosen.gMax>=intent.workpiece.clampThickness.max+2*f.backing.insertThickness?"pass":"fail",{max_gap:chosen.gMax}));
 report.checks.push(check("Approximate jaw deflection","estimate",{mm:chosen.deflection_mm,limit_mm:f.clamp.maxJawDeflectionMM,method:"simply supported beam, illustrative catalog inertia, excludes joint compliance"}));
 // Sample endpoint trim poses at nominal and maximum jaw opening. Not a general continuous collision certificate.
 const samples=[
  {mode:"trim",gap:chosen.nom,travel:-f.trim.travel/2,feed:4},
  {mode:"trim",gap:chosen.nom,travel:f.trim.travel/2,feed:chosen.nom-4},
  {mode:"trim",gap:chosen.gMax,travel:-f.trim.travel/2,feed:chosen.nom-4},
  {mode:"backing",gap:chosen.gMax,travel:0,feed:0},
  {mode:"press",gap:chosen.gMax,travel:0,feed:0}
 ];
 let ok=true;let geometryChecks=[];
 for(const {mode,pose,q} of nominal){geometryChecks.push({mode,pose,...q});report.checks.push(check("Nominal B-rep: "+mode,q.status,q));if(q.status!=="pass")ok=false;}
 for(const pose of samples){
  let parts=createParts(chosen,intent,pose);
  try{const q=verify(parts);geometryChecks.push({mode:pose.mode,pose,...q});report.checks.push(check("Sampled B-rep: "+pose.mode,q.status,{pose,...q}));if(q.status!=="pass")ok=false;}
  finally{disposeParts(parts);}
 }
 if(report.checks.some(c=>c.status==="fail"))ok=false;
 report.status=ok?"prototype_pass":"prototype_geometry_failed";
 report.geometry_checks=geometryChecks;
 report.limitations.push("Exact B-rep overlap checks are performed only at the listed poses; interval checks cover simple declared envelopes, NOT arbitrary continuous 6D collision or tolerance robustness.","Book is reference only; cutter geometry is a blunt illustrative purchased-part blank and thread detail is simplified. Excluded visual-only bodies are listed in scene and never exported as manufacturing geometry.","No actual blade, fastener detailed BOM, fixture safety, stock vendor dimensions, tolerance, wrench access or load certification. DO NOT fabricate without engineering review.");
 report.artifacts=[];
 if(ok){
  for(const {mode,pose,parts} of nominal){
   const d=mode==="trim"?out:path.join(out,mode);mkdirSync(d,{recursive:true});
   const scene=exportScene(parts,chosen,intent,pose,mode);
   output(d,"scene.json",scene);
   writeFileSync(path.join(d,"assembly.step"),await stepBytes(parts));
   output(d,"features.json",parts.filter(p=>!p.visualOnly).map(p=>({id:p.id,name:p.name,category:p.category,features:p.features})));
   report.artifacts.push({mode,step:path.relative(out,path.join(d,"assembly.step")),scene:path.relative(out,path.join(d,"scene.json")),candidate:chosen.id,parts:scene.parts.length,triangles:scene.parts.reduce((n,p)=>n+p.triangles.length/3,0)});
  }
  // Derived nominal procurement list. Costs remain explicit estimated operation rows.
  const esc=x=>'"'+String(x??"").replaceAll('"','""')+'"';
  const csv=[["item","quantity","estimated_CNY","operation"],...chosen.costs.map(c=>[c.name,c.quantity,c.cost,c.op])].map(r=>r.map(esc).join(",")).join("\n")+"\n";
  writeFileSync(path.join(out,"costs.csv"),csv);
  writeFileSync(path.join(out,"cut_list.csv"),"profile,length_mm,quantity\n"+chosen.profile+","+chosen.L+",2\n");
  output(out,"assembly_sequence.json",{status:"draft",instructions:["Fix supporting beams to a stable bench outside the workpiece clearance envelope.","Attach fixed and moving jaws and matched guide strips; verify rail coplanarity in assembly.","Install matching rod and nut groups; confirm opening range.","Select only one mode: press pads, backing inserts, or plough carrier.","Check final component dimensions and use protective blade holder before use."],note:"Draft not validated as a complete collision-free assembly path."});
 }
 nominal.forEach(s=>disposeParts(s.parts));
 output(out,"report.json",report);
 localizeReport(out);
 if(ok)for(const mode of ["backing","press"])copyFileSync(path.join(out,"report.json"),path.join(out,mode,"report.json"));
 console.log(JSON.stringify({status:report.status,selected:chosen.id,cost:chosen.total_cost,candidates:report.candidates.length,geometry_checks:geometryChecks.length,report:path.join(out,"report.json")}));
 if(!ok)process.exitCode=4;
}
main().catch(e=>{console.error(JSON.stringify({status:"error",code:e.code??"COMPILE_FAILED",message:String(e.message??e)}));process.exitCode=1;});
