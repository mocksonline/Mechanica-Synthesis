import test from "node:test";import assert from "node:assert/strict";
import {estimateAdditive,gripRecipe} from "../src/additive.mjs";
import {loadJSON,plan} from "../src/planner.mjs";
const intent=()=>loadJSON("examples/book_press/intent.json"),stock=()=>loadJSON("catalog/stock.json");
test("optional FDM can realize auxiliary grip with a finite estimated cost",()=>{const p=plan(intent(),stock());assert.equal(p.selected.grip_route,"fdm");assert(p.selected.additive.accepted);assert(p.selected.additive.mass_g>0);});
test("forbidding FDM switches to purchased handwheel",()=>{const i=intent();i.policy.allowFdm=false;const p=plan(i,stock());assert.equal(p.selected.grip_route,"stock");assert(p.candidates.filter(c=>c.grip_route==="fdm").every(c=>!c.accepted));});
test("FDM cannot silently become the main load path",()=>{const p=estimateAdditive({...gripRecipe(),loadRole:"primary_clamp"},intent().policy,stock());assert(!p.accepted);assert(p.diagnostics.some(x=>x.code==="FDM_LOAD_BEARING"));});
test("unknown material and under-width wall fail closed",()=>{assert(!estimateAdditive({...gripRecipe("UNKNOWN"),minWallMM:.5},intent().policy,stock()).accepted);});
