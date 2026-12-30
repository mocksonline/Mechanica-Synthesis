import test from "node:test";import assert from "node:assert/strict";import {loadJSON,plan,normalize} from "../src/planner.mjs";
const intent=()=>loadJSON("examples/book_press/intent.json"),catalog=()=>loadJSON("catalog/stock.json");
test("zero side machining selects four flat plates",()=>{const p=plan(intent(),catalog());assert.equal(p.status,"planned");assert.equal(p.selected.architecture,"ear_plate");assert.equal(p.selected.sideFeatures,0);assert(p.candidates.filter(c=>c.architecture==="side_drilled").every(c=>!c.accepted&&c.reasons.some(r=>r.code==="FEATURE_NOT_ALLOWED")));});
test("allow transverse holes yields the cheaper alternative",()=>{const i=intent();i.policy.maxProfileSideFeatures=4;const a=plan(intent(),catalog()),b=plan(i,catalog());assert.equal(b.selected.architecture,"side_drilled");assert(b.selected.total_cost<a.selected.total_cost);});
test("high side setup cost causes optimizer to return to ears",()=>{const i=intent(),c=catalog();i.policy.maxProfileSideFeatures=4;c.prices.profile_side_setup_batch=100;assert.equal(plan(i,c).selected.architecture,"ear_plate");});
test("cannot silently ignore cost ceiling",()=>{const i=intent();i.policy.maxEstimatedCostCNY=10;assert.equal(plan(i,catalog()).status,"infeasible");});
test("no valid process route fails closed",()=>{const i=intent();i.policy.allowCustomFlatPlate=false;assert.equal(plan(i,catalog()).status,"infeasible");});
test("longer input recompiles profile length",()=>{const i=intent();i.workpiece.length=240;i.functions.trim.travel=250;i.functions.press.faceLength=250;const a=plan(intent(),catalog()),b=plan(i,catalog());assert(b.selected.L>a.selected.L);});
test("invalid inputs rejected",()=>{const i=intent();i.workpiece.clampThickness.max=1;assert.throws(()=>normalize(i),/thickness/);});
test("too small working gap is infeasible for backing",()=>{const i=intent();i.functions.clamp.gap[1]=45;assert.equal(plan(i,catalog()).status,"infeasible");});

test("A5 width rejects low jaws, selects 160 mm nominal profile",()=>{const p=plan(intent(),catalog());assert.equal(p.selected.H,160);assert.equal(p.selected.height.book_clearance_above_base_mm,12);assert(p.candidates.filter(c=>c.H<160).every(c=>c.reasons.some(r=>r.code==="BOOK_HEIGHT")));});
test("oversize book fails closed if no available jaw clears it",()=>{const i=intent();i.workpiece.width=180;i.functions.press.faceWidth=190;assert.equal(plan(i,catalog()).status,"infeasible");});
