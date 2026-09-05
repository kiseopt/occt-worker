# occt-worker

OCCT geometry modeling for Node.js and browser Workers, distributed as WebAssembly
with a TypeScript API.

[![CI](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml/badge.svg)](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/occt-worker.svg)](https://www.npmjs.com/package/occt-worker)

[中文](README.zh-CN.md) | [Documentation](docs/README.md) | [Getting started](docs/getting-started.md)

Create solids, run booleans and fillets, query geometry, generate meshes, and exchange
CAD files without installing a native CAD application. Supported formats include STEP,
IGES, BREP, STL, OBJ, PLY, VRML, glTF/GLB, and XCAF.

The package also includes a parameter and feature model, a 2D sketch solver, and
assembly definitions. See [capabilities and limits](docs/capabilities.md) for coverage.

## Install and run

Use Node.js 20 or newer and an ES module (`.mjs`, or a project with
`"type": "module"`).

```sh
npm install occt-worker
```

```js
import { readFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const wasm = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(wasm);
const scope = await kernel.beginScope();

try {
  const plate = await scope.makeBox([100, 60, 4]);
  const hole = await scope.makeCylinder(8, 4, { origin: [50, 30, 0] });
  const cut = await scope.booleanCut(plate, [hole]);
  console.log(await kernel.bbox(cut.shape));
} finally {
  await scope.end();
}
```

This cuts a cylindrical hole through a plate. Shapes belong to their creating scope;
ending the scope releases them, including intermediate results.

`DirectClient` performs geometry work on the calling thread. Use
[`WorkerClient`](docs/getting-started.md#browser-worker) to keep an application
responsive during long operations.

## Choose a client

| Need | Entry point |
| --- | --- |
| Run the complete kernel in a Node.js script | `DirectClient` |
| Run the complete kernel in a Worker | `WorkerClient` |
| Load a fixed subset of operations in a Worker | `createProfileClient` |
| Load operation modules as needed in one kernel instance | `SharedClient` |
| Coordinate several isolated kernels | `GeometryEngine`; `EngineCompatClient` exposes the scoped API |

The npm package includes the standalone WASM and its Wasmtime variant. Profile and
shared-module files are separate release assets. The [architecture guide](docs/architecture.md)
explains their loading, memory use, and shape ownership.

## Use the results

`tessellate()` returns typed arrays for positions, normals, triangle indices, and face
groups. They can be used with [Three.js](https://threejs.org/) or another renderer.
Face groups let an application map selected triangles back to CAD faces.

File import, export, metadata, and companion resources are covered in
[File exchange](docs/exchange.md). Parameters, recomputing features, and sketch
constraints are covered in [Parametric modeling](docs/parametric.md).

## Support and limits

- Node.js 20+; desktop Chromium, Firefox, and WebKit are covered by tests.
- Wasmtime uses the separate `occt-worker/wasm/wasmtime` export.
- Browser shared buffers and cooperative cancellation require cross-origin isolation.
- Worker replacement invalidates its previous shape handles. Reload or recompute the model.
- Mobile browsers and WebViews require testing on the target devices.
- Generic OCAF editing and parallel OCCT execution are outside the current API.

See [host setup](docs/hosts.md) for environment requirements and
[the API guide](docs/api.md) for resource cleanup and error handling.

## Development

For a source checkout, build the TypeScript package and run its tests:

```sh
git clone --recurse-submodules https://github.com/kiseopt/occt-worker.git
cd occt-worker
npm ci
npm test
```

The checkout contains prebuilt WASM files. C++ or protocol changes require rebuilding
the relevant files; see [Building and testing](docs/building.md) and
[Contributing](CONTRIBUTING.md).

## Project information

[Changelog](CHANGELOG.md) | [Issues](https://github.com/kiseopt/occt-worker/issues) |
[Releases](https://github.com/kiseopt/occt-worker/releases) |
[Security](SECURITY.md) | [Code of conduct](CODE_OF_CONDUCT.md)

Project code and documentation use [Apache-2.0](LICENSE-APACHE-2.0.txt). Distributed
binaries also contain OCCT and other dependencies with their own licenses. Read
[LICENSES.md](LICENSES.md), [NOTICE](NOTICE), and [corresponding source](SOURCE.md)
before redistributing them.

This independent project is not affiliated with or endorsed by Open Cascade SAS.
