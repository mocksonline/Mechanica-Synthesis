# Mechanica Synthesis

AI-oriented mechanical design synthesis: compile compact functional requirements into cost-aware, checkable mechanical assemblies. Software prototype, **not a fabrication release**.

## v0.11: independent Lean 4 certificate checker

A separate Python/Lean checker reconstructs original v0.8/v0.9 inputs without trusting the JavaScript verifier's eligibility, candidate list or price. The Lean 4.12.0 kernel verifies rational-grid quantified fit and plate clearance, conservative conditional triangular closure inequalities, complete enumeration and the minimum cost within the proved eligible set. A cheaper unresolved route blocks a global optimality claim. This is intentionally a bounded checker, not formal verification of continuous CAD geometry or of the compiler as a whole.

```sh
# Requires Python 3.10+ and Lean 4.12.0 on PATH (or set LEAN to its absolute path).
npm run formal -- examples/route-standard.json out-lean-route
npm run formal -- --check examples/route-standard.json out-lean-route
npm run test:formal
```

[中文形式化核验说明](formal/README-zh.md) · [实际验收记录](formal/RESULT-zh.md). The Lean integration suite checked 7 original inputs and tampered examples. Exit code 0 means the supplied assumptions and conservative certificate hold; 4 is excluded; 5 is unresolved; 2 means invalid input or proof-check failure. No installed Lean is needed for the pre-existing `npm test` or `npm run ai` workflows.

## v0.10: unified AI-facing command

The command selects one of six implemented schemas using a fixed allowlist, passes arguments directly to the trusted Node entry point, and preserves output contracts and exit codes. There are no external AI calls.

```sh
npm run ai -- --list
npm run ai -- examples/route-standard.json out-ai-route
npm run ai -- examples/tolerance-unknown.json out-ai-unresolved  # expected exit 5
```

[中文 AI 入口及范围](AI-CLI-zh.md). The assembly 0.3 entry produces a plan; the separate v0.4 CAD entry (see below) remains available for explicitly defined geometric assets. 86 repository regression tests passed. A prototype compiler result is not fabrication certification.

## v0.9: tolerance-driven manufacturing route optimization

Enumerate machining, pin and installation options with explicit price, feature-side permission and dimensional-error bounds. Call the v0.8 verifier on each candidate; only proved and policy-compliant options are eligible. No nominal datum or linkage geometry is changed. Select the least expensive eligible route and retain rejection evidence.

```sh
node src/tolerance-routes.mjs examples/route-standard.json out-route
node src/tolerance-routes.mjs examples/route-tight.json out-tight
node src/tolerance-routes.mjs examples/route-infeasible.json out-route-fail  # expected exit 4
```

[中文公差制造路线说明](ROUTES-zh.md). 83 regression tests and three CLI examples were independently replayed. The output is a decision report, not a machining package; costs and capabilities are illustrative.

## v0.8: bounded tolerance verification

Independently verify planar four-bar closure over the entire input range and declared independent dimensional/installation errors, with outward-rounded integer bounds. Also check local pin-hole radial fit and axial plate separation. The three-state result distinguishes proof, confirmed counterexample, and unresolved; a nominal pass is not approval.

```sh
node src/planar-tolerance-cli.mjs examples/tolerance-pass.json out-tolerance
node src/planar-tolerance-cli.mjs examples/tolerance-interior.json out-fail  # expected exit 4
node src/planar-tolerance-cli.mjs examples/tolerance-unknown.json out-unresolved  # expected exit 5
```

[中文公差数学说明](TOLERANCE-zh.md). 79 regression tests and four actual CLI examples passed their expected outcome. This verifies stated idealized obligations only, not the motion of joints with play, non-mating pin collisions, load, or fabrication.

## v0.7: planar closed-loop kinematics

The independent four-revolute-joint solver computes continuous positive or negative assembly branches and checks full-range closure using extrema of the diagonal length. It diagnoses missing, redundant and conflicting constraints and singular or unreachable configurations. Real CAD is generated at the nominal pose and checked at discrete poses; the lightweight viewer recomputes the linkage for arbitrary driver angles.

```sh
node src/planar-cli.mjs examples/planar-rocker.json out-rocker
node src/serve.mjs out-rocker
node src/planar-cli.mjs examples/planar-unreachable.json out-unreachable  # expected exit 4
```

[中文平面闭环说明](PLANAR-zh.md). 70 regression tests, three browser examples and an unreachable between-endpoints counterexample passed. Continuous geometric collision clearance, load, and manufacturing tolerance are not established by this prototype.

## v0.6: composable functional modules

A typed module graph connects a datum, motion guide, mount, optional structural extension and work surface. It enumerates compatible implementations, validates the requested output promises, and forwards only eligible assemblies to the existing CAD compiler. The original v0.5 positioning stop and an independent vertical positioning surface reuse the same modules.

```sh
node src/compose-cli.mjs examples/height-modules.json out-height
node src/serve.mjs out-height/cad
node src/compose-cli.mjs examples/height-unmet.json out-height-fail  # expected exit 4
```

[中文模块组合说明](MODULES-zh.md). 64 regression tests, four browser examples, and two rejected cases were independently replayed. A serial graph with a translation and optional rotation is supported; closed loops, load, locking, fall protection and rigorous interval tolerance remain unverified.

## v0.5: function-graph lowering (positioning-stop family)

Declare the functional face, linear travel, optional rotation, workspace, tolerance and manufacturing policy; the compiler generates candidate part/port assemblies, compares illustrative costs and worst-case error budgets, then calls the generic assembly and CAD verifiers. It currently implements a single reusable positioning-stop function family, not arbitrary mechanism synthesis.

```sh
node src/function-cli.mjs examples/stop-function.json out-stop
node src/serve.mjs out-stop/cad
# expected exit 4; no STEP is released
node src/function-cli.mjs examples/stop-infeasible.json out-stop-fail
```

[中文功能图编译说明](FUNCTION-zh.md). Three passing independent inputs and one rejected input were replayed against the real browser and STEP exports, with 57 repository tests passing. All costs and component error bounds are illustrative, and sampled validation is not fabrication certification.

## v0.4: generic B-rep lowering and interactive review

The assembly IR now accepts explicit primitive CAD assets (box, cylinder, through-hole plate and rectangular tube), verifies their analytic dimensions/volume/bounds, exports nominal STEP, and displays the actual meshes with arbitrary-axis driven motion. CAD-based sampled overlap and clearance are kept separate from conservative swept-envelope evidence. Contact, overlapping envelopes without confirmed solid overlap, budget exhaustion and kernel errors remain unresolved rather than passing. Four examples exercise success, between-waypoint interference, exact contact and true clearance within intersecting envelopes.

```sh
node src/cad-cli.mjs examples/cad-stage.json out-cad
node src/serve.mjs out-cad
```

[中文实体编译与验收说明](CAD-zh.md). The working v0.2.1 bookbinding fixture is still a separate lowering family. All 51 repository tests and browser motion/STEP-download checks passed. General automatic topology/fixture synthesis and continuous B-rep proof remain future work.

## v0.3: general assembly intent IR (experimental)

The new independent `mechanica.assembly/0.3` entry point compiles inherited part/port definitions, unit-explicit parameters, fixed/prismatic/revolute joints and shared affine drivers into a deterministic placement plan. It detects underconstraint, redundant constraints and conflicts; a bounded manufacturing-route enumeration accounts for process and setup costs. Conservative adaptive OBB interval checks detect between-waypoint collisions in solid-box examples; unresolved contact or enclosure overlap cannot pass. It currently supports rooted directed assembly trees, not a closed-loop inverse solver or arbitrary B-rep continuous collision proof. The v0.4 CAD adapter adds actual geometry and display for declared primitive assets. The working bookbinding CAD demonstration remains separate.

```sh
node src/assembly-cli.mjs examples/index-stage.json plan.json
node src/assembly-cli.mjs examples/index-stage-collision.json collision.json  # expected exit 4
```

[中文装配语言说明](README-assembly-zh.md). The good example was independently replayed with 129 samples and 84 pair-interval separation certificates. The adversarial example detected a collision between supplied waypoints at segment 0, t=0.625. All 46 repository tests pass.

## v0.2: bookbinding fixture demonstration

This is a deliberately constrained compiler, not a general-purpose mechanical CAD system.
The bookbinding example declares the workpiece size, clamp range, required travel, trim and backing functions, and permitted manufacturing processes. The planner enumerates profile sections and two alternative fastening strategies, rejects forbidden or unaffordable candidates, and selects the lowest-cost surviving candidate. Parametric geometry is then generated in OpenCascade via Replicad. It rechecks nominal B-rep intersections and several explicitly listed motion-limit configurations. It exports STEP and a mesh-only human viewer. The AI reads the IR and validation reports, not a screenshot.

- Numerical dimensions in **mm**, currency **CNY**. All prices and profile properties in the example catalog are illustrative estimates, not actual supplier quotes.
- Two fastening realizations: cross-drilled profile vs removable single-face ear plates using T-slot fasteners. The default forbids side holes through stock profile. Side machining incurs a separate setup fee.
- Three nominal arrangements: trimming plough, backing inserts, press pads. The book core is a visual reference. A simplified blunt purchased tool blank, slider, metal handwheel core and optional FDM grip are modeled as separate assembly parts; the cutter is not a fabrication specification. Threads and some standard mounting hardware are simplified or omitted from the model; the design is not ready to make.
- Exact B-rep checking at sampled configurations plus analytic interval checks is **not** a proof of arbitrary continuous collision avoidance, toleranced assembly, stiffness, tool access or safety. No load or assembly-path certification. Real supplier geometry and engineering review are mandatory before fabrication.

## Local usage

Requires Node.js 22+ and npm. No server API key or AI service required.

```sh
npm ci
npm test
node src/cli.mjs compile examples/book_press/intent.json --out out
npm run simulate
npm run viewer
npm run serve
```

Open the local browser at http://127.0.0.1:8783/ . The viewer is a static Three.js client; OCCT runs only in the compiler process. It displays the selected compiled assembly and report; no CAD editing UI. The viewer can be independently served with a static HTTP server. The main output is trim mode; press and backing get separate output directories and STEP files.

Use a fresh output directory for each run. Input paths may be changed. `--plan-only` skips CAD creation for quick feasibility/cost comparisons.

```sh
node src/cli.mjs compile examples/book_press/intent.json --out out-plan --plan-only
```

Compiler status is written in `report.json`; nonzero exit means invalid or unfulfilled constraints, not a successful model. Never assume a generated STEP is a production release.

### Output contract

- `report.json`: selected candidate, all candidates, exact rejection reasons, cost estimate, interval checks, nominal and sampled interference results, limitations, output inventory.
- `intent.json`: input for traceability.
- `assembly.step`: exact parameterized B-rep assembly (visual-only objects excluded).
- `scene.json`: viewer mesh and part IDs; motion coefficients for pose preview. Mesh is not drawing/measurement authority.
- `features.json` and `manufacturing.json`: manufacturing feature records; signed local face directions and fixture groups determine setup-aware pricing. Actual generated features are audited against the planned list.
- `additive.json`: optional FDM grip process and illustrative cost estimate; no printed primary load-bearing components by default.
- `report.zh.md`, `report.zh.json`: Chinese human-readable acceptance report and localized viewer data.
- `simulation.json`, `tolerances.json`: sampled nominal B-rep motion checks and simplified tolerance-stack checks; generated by the simulation command.
- `costs.csv` and `cut_list.csv`: preliminary quote and primary jaw stock lengths, not a finalized purchase list.
- `assembly_sequence.json`: draft assembly steps, not certified.
- `backing/` and `press/`: modes of the same selected fixture.

## Typed component catalog

`catalog/types.json` defines an inheritable taxonomy for stock profiles, purchased fasteners, motion parts, and custom CNC/FDM parts. Nominal typed ports (thread diameter/pitch, slot size, shaft diameter, rail series) support query and compatibility checks. Example entries are not supplier-certified. External sources such as FreeCAD-library are recorded as metadata only; no bulk model download or redistribution is performed.

```sh
node src/cli.mjs catalog list --type purchased.fastener
node src/cli.mjs catalog sources
node src/simulate.mjs out examples/book_press/simulation-config.json
```

The viewer supports direct motion dragging and sliders, the three tool configurations, sample result review, and a Chinese acceptance report. A passed sampled check is not a continuous collision guarantee, and the simplified tolerance model is not a real toleranced assembly-path proof.

For the book fixture, clamp height is a hard constraint derived from book width, required clearance above the jaw base and the press pad extent. Nominal 40×160 mm stock is an illustrative catalog option, not a supplier-confirmed extrusion. A wider book requires an appropriately tall validated catalog section; otherwise compilation returns infeasible.

## Compiler architecture

1. **Intent IR**: type, functional geometry, ranges and limits; no entity-level CAD required.
2. **Template lowering**: map logical function to discrete realizations. The bookbinding example and positioning-stop function family use bounded enumeration; general constraint-driven synthesis is still under development.
3. **Manufacturing policy**: side feature count, setup directions, permission for custom flat plates, cost budget. Reject invalid candidates before expensive solid generation.
4. **Geometry**: licensed open-source Replicad/OCCT; simplified catalog geometry, typed profile and plate construction functions instead of arbitrary user-provided CAD code.
5. **Verification**: exact nominal and sampled configuration overlap checks; conservative simple interval checks. Fails closed for unmodeled features or failed checks.
6. **Artifacts**: traceable structured compiler output, CAD, BOM-like estimate and read-only human viewer.

### Roadmap

- Decouple logical function objects from the bookbinding lowering template; generalized typed connection ports and explicit keep-out/swept volumes.
- Replace example catalog shapes, costs and section properties with verified manufacturer data; exact fasteners, rods, drilling and installation accessibility.
- Add constraint solver (mixed discrete/continuous optimization) and guarded functional rewriting, e.g. T-slot connection vs side drilling, with proof obligations. Explore equality saturation only for valid functional rewrite rules.
- Add full tolerance and assembly path checks, structural verification, setup grouping for actual CNC pricing, and structured API/MCP layer.
- Add more independent fixture families before claiming general synthesis.

## Dependencies

Replicad (MIT), Replicad OpenCascadeJS (LGPL-2.1-only), Three.js (MIT), esbuild (MIT). Dependencies are obtained separately via npm; no bundled kernels or proprietary customer data. Check upstream licenses when distributing.
