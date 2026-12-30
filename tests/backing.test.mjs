import test from "node:test";import assert from "node:assert/strict";import {backingSpec} from "../src/backing.mjs";import {loadJSON,normalize} from "../src/planner.mjs";
const intent=()=>loadJSON("examples/book_press/intent.json");
test("nominal circular spine slope is tangent and projects above guide",()=>{const s=backingSpec(intent());assert.equal(s.radius_mm,39);assert(Math.abs(s.tangent_angle_deg-22.61986495)<1e-6);assert(s.outer_rise_mm>=2);assert.equal(s.inner_rise_mm,12);assert.equal(s.preform_exposure_mm,3);assert(Math.abs(s.slope-15/36)<1e-9);});
test("too steep or buried backing insert fails validation",()=>{const i=intent();i.functions.backing.spineSag=10;assert.throws(()=>normalize(i),/too steep/);});
