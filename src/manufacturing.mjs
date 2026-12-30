/**
 * Manufacturing IR and policy gate. No geometry dependency.
 * Cost numbers are catalog inputs, not inferred commercial quotes.
 * A setup group may share setup charges only when the rule explicitly
 * declares the same process, local face direction, and compatible fixture.
 */
const rounding=n=>Math.round(n*100)/100;
const VALID_NORMALS=new Set(["+X","-X","+Y","-Y","+Z","-Z"]);
export const MACHINING_PROCESSES=Object.freeze({
  drill_face:{rate:"plate_hole",setup:"plate_setup_batch",stock:["flat_plate"],side:false},
  profile_side_drill:{rate:"profile_side_hole",setup:"profile_side_setup_batch",stock:["profile"],side:true},
  carrier_drill:{rate:"plough_hole",setup:"plough_setup_batch",stock:["carrier"],side:false}
});
const issue=(code,message,detail={})=>({code,message,...detail});
function normalizedDirection(v){
  if(v==="X"||v==="Y"||v==="Z")return "+"+v;
  return v;
}
function sortedCount(map){return [...map.entries()].sort(([a],[b])=>a.localeCompare(b));}
export function analyzeManufacturing(program,policy,prices){
  const diagnostics=[], costs=[],setupGroups=new Map(),featureGroups=new Map(),partDirections=new Map(),partIds=new Set(),featureTotals=new Map();
  let sideFeatures=0;
  if(program?.schema!=="mechanica.manufacturing/0.1"||!Array.isArray(program.parts)){
    return {accepted:false,diagnostics:[issue("MANUFACTURING_IR","Expected mechanica.manufacturing/0.1 parts array")],costs:[],setupGroups:[],sideFeatures:0,expectedFeatures:[]};
  }
  if(!Number.isInteger(policy?.maxProfileSideFeatures)||policy.maxProfileSideFeatures<0||!Number.isInteger(policy.maxCncSetupDirectionsPerPart)||policy.maxCncSetupDirectionsPerPart<0|| (policy.maxMachiningSetupBatches!==undefined&&(!Number.isInteger(policy.maxMachiningSetupBatches)||policy.maxMachiningSetupBatches<0)) || (policy.allowedMachiningFeatures!==undefined&&(!Array.isArray(policy.allowedMachiningFeatures)||!policy.allowedMachiningFeatures.every(x=>typeof x==="string")))){
    return {accepted:false,diagnostics:[issue("INVALID_MANUFACTURING_POLICY","Policy must specify nonnegative integer limits and optional process whitelist")],costs:[],setupGroups:[],sideFeatures:0,expectedFeatures:[]};
  }
  for(const part of program.parts){
    if(!part?.id||typeof part.id!=="string"||partIds.has(part.id)||!Array.isArray(part.features)){diagnostics.push(issue("INVALID_PART","Invalid or duplicate manufacturing part",{id:part?.id}));continue;}
    partIds.add(part.id);
    for(const f of part.features){
      const rule=MACHINING_PROCESSES[f?.op],normal=normalizedDirection(f?.normal);
      if(!rule){diagnostics.push(issue("UNSUPPORTED_FEATURE","Machining feature has no registered process rule",{part:part.id,op:f?.op}));continue;}
      if(!rule.stock.includes(part.stockClass)){diagnostics.push(issue("FEATURE_STOCK_MISMATCH","Feature is incompatible with the stock class",{part:part.id,op:f.op,stock:part.stockClass}));continue;}
      if(!VALID_NORMALS.has(normal)||!Number.isInteger(f.count)||f.count<1||f.count>1000){diagnostics.push(issue("FEATURE_PARAMETERS","Feature requires a signed local machining normal and positive integer count",{part:part.id,op:f.op,normal,count:f.count}));continue;}
      if(policy.allowedMachiningFeatures&&!policy.allowedMachiningFeatures.includes(f.op))diagnostics.push(issue("FEATURE_FORBIDDEN","Process not permitted by whitelist",{part:part.id,op:f.op}));
      if(rule.side)sideFeatures+=f.count;
      if(!partDirections.has(part.id))partDirections.set(part.id,new Set());
      partDirections.get(part.id).add(normal);
      const featureKey=part.id+"|"+f.op+"|"+normal;
      featureTotals.set(featureKey,(featureTotals.get(featureKey)||0)+f.count);
      const fee=prices[rule.rate],setupFee=prices[rule.setup];
      if(!Number.isFinite(fee)||fee<0||!Number.isFinite(setupFee)||setupFee<0){diagnostics.push(issue("MISSING_PRICE","Unknown or invalid operation/setup price",{part:part.id,op:f.op,rate:rule.rate,setup:rule.setup}));continue;}
      const g=featureGroups.get(f.op)||{name:f.op,cost:0,quantity:0,op:f.op};
      g.cost+=fee*f.count;g.quantity+=f.count;featureGroups.set(f.op,g);
      const setupKey=[f.op,part.stockClass,normal,f.setupGroup??part.id].join("|");
      if(!setupGroups.has(setupKey))setupGroups.set(setupKey,{key:setupKey,process:f.op,stock:part.stockClass,normal,fixture:f.setupGroup??part.id,parts:[],fee:setupFee});
      const sg=setupGroups.get(setupKey);if(!sg.parts.includes(part.id))sg.parts.push(part.id);
    }
  }
  if(sideFeatures>policy.maxProfileSideFeatures)diagnostics.push(issue("FEATURE_NOT_ALLOWED","Profile side features exceed the permitted count",{required:sideFeatures,allowed:policy.maxProfileSideFeatures}));
  for(const [id,normals] of partDirections)if(normals.size>policy.maxCncSetupDirectionsPerPart)diagnostics.push(issue("SETUP_DIRECTION_LIMIT","Too many distinct local machining directions",{part:id,required:normals.size,allowed:policy.maxCncSetupDirectionsPerPart,normals:[...normals]}));
  if(policy.maxMachiningSetupBatches!==undefined&&setupGroups.size>policy.maxMachiningSetupBatches)diagnostics.push(issue("SETUP_BATCH_LIMIT","Machining setup batches exceed the process budget",{required:setupGroups.size,allowed:policy.maxMachiningSetupBatches}));
  const labels={drill_face:"Plate through holes on one face",profile_side_drill:"Profile side drilling",carrier_drill:"Plough drill operations"};
  const setupLabels={drill_face:"Plate machining setup",profile_side_drill:"Profile side setup",carrier_drill:"Plough fixture setup"};
  for(const [,g] of sortedCount(featureGroups))costs.push({...g,name:labels[g.op],cost:rounding(g.cost)});
  const setupCosts=new Map();
  for(const sg of setupGroups.values()){
    const k=sg.process,group=setupCosts.get(k)||{name:setupLabels[k],op:"setup",process:k,quantity:0,cost:0};
    group.quantity++;group.cost+=sg.fee;setupCosts.set(k,group);
  }
  for(const [,g] of sortedCount(setupCosts))costs.push({...g,cost:rounding(g.cost)});
  return {accepted:diagnostics.length===0,diagnostics,costs,sideFeatures,setupGroups:[...setupGroups.values()],expectedFeatures:sortedCount(featureTotals).map(([key,count])=>{const [part,op,normal]=key.split("|");return {part,op,normal,count};})};
}
export function fixtureManufacturingProgram(architecture){
  const parts=["plough.shoe.fixed","plough.shoe.moving","plough.carriage"].map(id=>({id,stockClass:"carrier",features:[{op:"carrier_drill",normal:"+Y",count:3,setupGroup:"matching_carrier_drill_jig"}]}));
  if(architecture==="side_drilled"){
    for(const id of ["jaw.fixed","jaw.moving"])parts.push({id,stockClass:"profile",features:[{op:"profile_side_drill",normal:"+Y",count:2,setupGroup:"matching_profile_drill_jig"}]});
  }else if(architecture==="ear_plate"){
    for(const end of ["left","right"])for(const jaw of ["fixed","moving"])parts.push({id:"ear."+jaw+"."+end,stockClass:"flat_plate",features:[{op:"drill_face",normal:"+Y",count:3,setupGroup:"matching_ear_plate_jig"}]});
  }else throw new Error("Unknown realization architecture: "+architecture);
  return {schema:"mechanica.manufacturing/0.1",parts};
}
// Compare lowered feature plan to actual named generated part feature metadata.
// This verifies recipe coverage, not the physical machinability of the B-rep.
export function auditFeatureCoverage(analysis,parts){
  const actual=new Map(),unknown=[];
  for(const part of parts){
    for(const f of part.features??[]){
      let op=f.op;
      if(op==="drill_face"&&part.id.startsWith("plough."))op="carrier_drill";
      if(!MACHINING_PROCESSES[op]){
        if(!["cut_profile","wedge_stock","saw_plate","fdm_print"].includes(op))unknown.push({part:part.id,feature:f});
        continue;
      }
      const normal=normalizedDirection(f.normal??f.face),key=[part.id,op,normal].join("|");
      actual.set(key,(actual.get(key)||0)+f.count);
    }
  }
  const expected=new Map(analysis.expectedFeatures.map(f=>[[f.part,f.op,f.normal].join("|"),f.count]));
  const mismatches=[];
  for(const key of new Set([...actual.keys(),...expected.keys()])){
    if(actual.get(key)!==expected.get(key))mismatches.push({feature:key,actual:actual.get(key)??0,expected:expected.get(key)??0});
  }
  return {status:mismatches.length||unknown.length?"fail":"pass",mismatches,unknown,expectedCount:expected.size,actualCount:actual.size};
}
