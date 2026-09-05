# Changelog

## 1.3.3 - 2026-09-06

### Fixed

- Enable the shared Main's in-memory filesystem so optional OCCT resource probes
  during STEP exchange return normal file errors instead of aborting the runtime.
- Reject stale handles and results when a geometry runtime restarts during a request.
- Keep array-copy source shapes valid when the kernel's shape storage grows.
- Keep shared clients usable during concurrent first loads of operation modules.
- Close engine workers directly when an operation is blocked.
- Release undelivered shape results after a timeout, cancellation, or result-processing failure.

### Changed

- Added runnable preview, mesh, shared-module, and STEP workflow examples with a
  Three.js model viewer, face selection, parameter edits, and STEP/STL downloads.
- Added generated raw, gzip, and Brotli download tables and bilingual workflow
  guides; CI checks the examples and updates size reports before release packing.
- Rebuilt affected WASM files. The standalone artifact now uses the current ThinLTO
  build configuration, increasing its size from about 27.5 MB to 33.5 MB.
- Reorganized English and Chinese documentation around getting started, API use,
  file exchange, parametric modeling, architecture, and source builds.
- Corrected client ownership, return-value examples, cancellation, artifact checks,
  and Node Worker integration guidance.

## 1.3.2 - 2026-09-02

### Changed

- Updated all GitHub-maintained workflow actions to their current major releases,
  removing deprecated Node.js 20 action runtime usage.

## 1.3.1 - 2026-09-02

### Changed

- Expanded and reorganized the English and Chinese API, protocol, capability,
  host integration, and runtime architecture documentation.
- Clarified BREP cache identity requirements for standalone, isolated Profile,
  and shared runtimes, with matching generated protocol semantics.
- Removed obsolete implementation-stage terminology from public documentation
  and source comments.

## 1.3.0 - 2026-08-31

### Changed

- Release WebAssembly artifacts are optimized with `wasm-opt -O3` without `--converge`.
  Converging to a fixed point was measured at 212s versus 34s for a further 288 bytes on
  a 27 MB artifact, and six large artifacts run this step. Release artifacts are
  correspondingly about 0.001% larger.
- A release tag now promotes an immutable candidate built by the main CI run for that
  exact commit, instead of rebuilding from the tag. A tag can only be pushed for a commit
  that has already passed CI on main.
- CI runs the standalone, shared and debug OCCT trees as parallel jobs, caches each OCCT
  install, the ThinLTO codegen and the Emscripten sysroot, and runs browser tests as a
  matrix rather than serially.
- Pull requests build only the standalone artifact and run a reduced test matrix.

### Added

- Chinese translations of the getting started, API, protocol, capabilities, host
  integration and code of conduct documents, cross-linked with their English originals.
- `scripts/build-cache-key.mjs`, `scripts/write-candidate.mjs` and
  `scripts/verify-candidate.mjs` supporting the cached build and candidate promotion.

## 1.2.0 - 2026-08-27

### Added

- Modular shared Main/Side WebAssembly artifacts and isolated runtime profiles.
- A typed geometry engine, artifact resolution, and runtime compatibility checks.
- Expanded modeling, topology, mesh processing, and CAD/mesh exchange operations.

### Changed

- The public protocol and release artifact manifests are updated to version 1.2.0.
- Kernel sources and TypeScript types are split by operation domain for clearer ownership.

## 1.0.0 - 2026-08-24

Initial public release.

### Added

- A versioned message protocol and TypeScript clients for Node and browser Workers.
- Curated OCCT modeling, topology, query, tessellation, and exchange operations.
- Serializable parametric features, sketch constraints, subshape references, and assembly definitions.
- Release WebAssembly artifacts for Node/browser hosts and a separately translated Wasmtime artifact.
- Reproducible source identities, generated protocol evidence, checksums, and corresponding-source release assets.

### Compatibility

- Node.js `>=20` is required by the package.
- Desktop Chromium, Firefox, and WebKit Worker environments are covered by CI.
- Wasmtime support uses the separately published artifact and Wasmtime 47.0.3 in CI.

### Known limits

Visualization, pthread/TBB execution, generic OCAF authoring, mobile browser memory
limits, and OCCT toolkits without a public operation are outside the v1 surface. See
the [capability matrix](docs/capabilities.md) and [host support](docs/hosts.md).
