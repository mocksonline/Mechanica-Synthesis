/** Lightweight FDM process and cost model. Explicitly not a slicer or strength simulation. */
export const GRIP_DIMENSIONS=Object.freeze({outerRadius:16,innerRadius:7.1,length:12,coreRadius:7});
const mm3=Math.PI*(GRIP_DIMENSIONS.outerRadius**2-GRIP_DIMENSIONS.innerRadius**2)*GRIP_DIMENSIONS.length;
export function gripRecipe(material="PCTG-LW"){
 return {id:"plough.knob.grip",type:"custom.printed.fdm",process:"fdm_print",material,loadRole:"auxiliary_grip",orientation:"+Y",layerHeight:0.2,estimatedSolidVolumeMM3:mm3,estimatedMaterialFraction:0.65,machineMinutes:16,handlingMinutes:3,minWallMM:3};
}
const round=n=>Math.round(n*100)/100;
export function estimateAdditive(part,policy,catalog){
 const reasons=[],costs=[],material=catalog.additive?.materials?.find(x=>x.id===part.material);
 if(policy?.allowFdm!==true)reasons.push({code:"FDM_NOT_ALLOWED",message:"FDM is disabled by policy"});
 if(policy?.allowedPrintMaterials&&!policy.allowedPrintMaterials.includes(part.material))reasons.push({code:"FDM_MATERIAL_NOT_ALLOWED",message:"Print material excluded by policy",material:part.material});
 if(part.loadRole!=="auxiliary_grip"&&part.loadRole!=="non_load_bearing"&&policy?.allowPrintedLoadBearing!==true)reasons.push({code:"FDM_LOAD_BEARING",message:"Printed main load path is not permitted"});
 const rates=catalog.additive?.rates??{};
 if(!material||!Number.isFinite(material.density_g_cm3)||material.density_g_cm3<=0||!Number.isFinite(material.price_cny_kg)||material.price_cny_kg<0||!Number.isFinite(rates.machine_cny_min)||rates.machine_cny_min<0||!Number.isFinite(rates.handling_cny_min)||rates.handling_cny_min<0)reasons.push({code:"FDM_PARAMETER_ERROR",message:"Print material density or rate data missing"});
 if(!Number.isFinite(part.estimatedSolidVolumeMM3)||part.estimatedSolidVolumeMM3<=0||!(part.estimatedMaterialFraction>0&&part.estimatedMaterialFraction<=1)||!Number.isFinite(part.machineMinutes)||part.machineMinutes<=0||!Number.isFinite(part.layerHeight)||part.layerHeight<=0||!Number.isFinite(part.minWallMM)||part.minWallMM<1.6||!/^[-+][XYZ]$/.test(part.orientation))reasons.push({code:"FDM_PARAMETER_ERROR",message:"Invalid print geometry or minimum wall"});
 const mass_g=material&&Number.isFinite(material.density_g_cm3)?part.estimatedSolidVolumeMM3*part.estimatedMaterialFraction/1000*material.density_g_cm3:null;
 if(!reasons.length){
  costs.push({name:"FDM material",cost:round(mass_g/1000*material.price_cny_kg),quantity:round(mass_g),op:"fdm_print"});
  costs.push({name:"FDM machine time",cost:round(part.machineMinutes*rates.machine_cny_min),quantity:part.machineMinutes,op:"fdm_print"});
  costs.push({name:"FDM postprocessing",cost:round(part.handlingMinutes*rates.handling_cny_min),quantity:part.handlingMinutes,op:"labor"});
 }
 return {accepted:!reasons.length,diagnostics:reasons,costs,part,mass_g:mass_g===null?null:round(mass_g),basis:"Illustrative mass and time model, not sliced material/print time; no torque or layer-strength guarantee."};
}
