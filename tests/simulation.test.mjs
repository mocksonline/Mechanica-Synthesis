import test from "node:test";import assert from "node:assert/strict";import {tolerances} from "../src/simulate.mjs";import {loadJSON,plan} from "../src/planner.mjs";
const selected=()=>plan(loadJSON("examples/book_press/intent.json"),loadJSON("catalog/stock.json")).selected;
test("nominal tolerance budgets pass and deterministic Monte Carlo reproducible",()=>{const p=selected(),c={draws:500,seed:88};const a=tolerances(p,c);assert.equal(a.status,"pass");assert.deepEqual(a,tolerances(p,c));});
test("four deliberately excessive error budgets fail",()=>{for(const cfg of [{guide:{holeMinus:.51}},{screw:{axisOffset:.5}},{rail:{datumMismatch:.19}},{clamp:{shaftPlus:1.3}}])assert.equal(tolerances(selected(),cfg).status,"fail");});
test("invalid tolerance input is rejected rather than ignored",()=>{assert.throws(()=>tolerances(selected(),{guide:{axisOffset:-1}}));assert.throws(()=>tolerances(selected(),{guide:{unknown:1}}));});
