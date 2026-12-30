# Mechanica Synthesis

AI-oriented mechanical design synthesis: compile compact functional requirements into cost-aware, checkable mechanical assemblies. Software prototype, **not a fabrication release**.

## v0.1: bookbinding fixture demonstration

This is a deliberately constrained compiler, not a general-purpose mechanical CAD system.
The bookbinding example declares the workpiece size, clamp range, required travel, trim and backing functions, and permitted manufacturing processes. The planner enumerates profile sections and two alternative fastening strategies, rejects forbidden or unaffordable candidates, and selects the lowest-cost surviving candidate. Parametric geometry is then generated in OpenCascade via Replicad. It rechecks nominal B-rep intersections and several explicitly listed motion-limit configurations. It exports STEP and a mesh-only human viewer. The AI reads the IR and validation reports, not a screenshot.

- Numerical dimensions in **mm**, currency **CNY**. All prices and profile properties in the example catalog are illustrative estimates, not actual supplier quotes.
- Two fastening realizations: cross-drilled profile vs removable single-face ear plates using T-slot fasteners. The default forbids side holes through stock profile. Side machining incurs a separate setup fee.
- Three nominal arrangements: trimming plough, backing inserts, press pads. A blunt tool envelope and book core are reference geometry, not manufactured objects. Threads and some standard mounting hardware are simplified or omitted from the model; the design is not ready to make.
- Exact B-rep checking at sampled configurations plus analytic interval checks is **not** a proof of arbitrary continuous collision avoidance, toleranced assembly, stiffness, tool access or safety. No load or assembly-path certification. Real supplier geometry and engineering review are mandatory before fabrication.

## Local usage

Requires Node.js 22+ and npm. No server API key or AI service required.

```sh
npm ci
npm test
node src/cli.mjs compile examples/book_press/intent.json --out out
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
- `features.json`: manufacturing feature records; local face directions are grouped for setup-aware pricing.
- `costs.csv` and `cut_list.csv`: preliminary quote and primary jaw stock lengths, not a finalized purchase list.
- `assembly_sequence.json`: draft assembly steps, not certified.
- `backing/` and `press/`: modes of the same selected fixture.

## Compiler architecture

1. **Intent IR**: type, functional geometry, ranges and limits; no entity-level CAD required.
2. **Template lowering**: map logical function to discrete realizations. Only one example family currently exists; we intentionally use bounded enumeration instead of a general constraint solver.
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
