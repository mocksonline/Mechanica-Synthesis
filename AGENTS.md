# Mechanica Synthesis contributor instructions

- This repository is a stand-alone mechanical compiler project. Do not copy customer/order data, private key material, external account config, or purchase credentials into it.
- Treat `examples/book_press` as one demonstration, not the architecture. Keep requirements, candidate synthesis, manufacturing policy, geometry, verification and presentation separate.
- AI input/output must be machine-readable with typed, unit-explicit function contracts and actionable diagnostics. The human viewer only displays compiled results.
- Prefer stock profiles and stock fasteners. Explicitly model manufacturing features and directions. A solution violating a hard process or geometric requirement must fail, not silently relax the requirement.
- Preserve exact CAD authority on the compiler side; preview meshes never certify fit. Explicitly distinguish nominal sampled verification, estimated cost/stiffness, and unverified manufacturing conditions.
- Never claim production readiness, full continuous collision proof, or certified safety based only on prototype checks.
- Run tests before committing. Do not commit generated out directories, dependency trees, private credentials, or confidential data. Keep changes incrementally reviewable; no force pushes.
- Keep user-facing acceptance reports in Chinese and preserve stable machine-readable diagnostic IDs.
- External catalogs are metadata-only until the user authorizes targeted asset acquisition; never bulk-download FreeCAD-library.
- FDM alternatives must be explicit, priced and validated; default to non-primary-load-bearing parts.
