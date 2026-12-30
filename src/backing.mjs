/**
 * Nominal rounded-spine circle and its tangent direction.
 * Shoulder insert rises above the flat guide rails, allowing hammer access.
 * The pre-backing blank is lifted by shoulderExposure so the outer sections
 * can be worked. The target arc at zero lift is tangent to the insert shoulder.
 */
export function backingSpec(intent){
 const a=intent.workpiece.clampThickness.nominal/2;
 const b=intent.functions.backing;
 const sag=b.spineSag??3, rise=b.insertRise??12, exposure=b.shoulderExposure;
 if(!(a>0&&sag>0&&sag<a&&rise>0&&exposure>0))throw Error("Invalid round spine geometry");
 const radius=(a*a+sag*sag)/(2*sag);
 const tangent=2*Math.atan(sag/a);
 const slope=Math.tan(tangent), outerRise=rise-b.insertThickness*slope;
 if(tangent>35*Math.PI/180||outerRise<2)throw Error("Backing shoulder is too steep or fails to clear guide surface");
 return {radius_mm:radius,sag_mm:sag,tangent_angle_deg:tangent*180/Math.PI,slope,inner_rise_mm:rise,outer_rise_mm:outerRise,preform_exposure_mm:exposure};
}
