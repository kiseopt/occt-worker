# occt-worker

OCCT geometry modeling for Node.js and browser Workers, distributed as WebAssembly
with a TypeScript API.

[![CI](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml/badge.svg)](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/occt-worker.svg)](https://www.npmjs.com/package/occt-worker)

[中文](README.zh-CN.md) | [Profile selection](#choose-a-capability-profile) | [Documentation](docs/README.md) | [Getting started](docs/getting-started.md)

Create solids, run booleans and fillets, query geometry, generate meshes, and exchange
CAD files without installing a native CAD application. Supported formats include STEP,
IGES, BREP, STL, OBJ, PLY, VRML, glTF/GLB, and XCAF.

The package also includes a parameter and feature model, a 2D sketch solver, and
assembly definitions. See [capabilities and limits](docs/capabilities.md) for coverage.

## Choose a capability profile

Choose a set of operations, called a Profile, for your application. Use `preview`
to view STEP/BREP models, `mesh` to model and display geometry, and a complete kernel
for modeling with multiple import/export formats. For an initial integration, start
with the complete kernel used in the installation example below.

| Application need | Profile | Included operations and limits |
| --- | --- | --- |
| View STEP/BREP models | `preview` | STEP/BREP shape import/export, topology queries, and tessellation; excludes modeling and assembly document exchange. |
| Model and analyze geometry | `core-modeling` | Geometry construction, booleans, fillets, analysis, and repair; excludes tessellation and general file exchange. |
| Model geometry and generate meshes for display | `mesh` | All of `core-modeling`, plus tessellation and triangulation inspection, editing, and repair; excludes general file exchange. |
| Convert files and exchange CAD documents | `exchange` | STEP, IGES, BREP, XCAF, and mesh format import/export; excludes general modeling. |
| Model, tessellate, and exchange files in one kernel | `full-profile` | All protocol operations; the standalone kernel included in the npm package provides the same operation set. |

`modeling-viewer` is an alias for `mesh` and uses the same file. `mesh` includes
`core-modeling`; `preview` and `exchange` serve their own workflows. Modeling Profiles
also include BREP operations for transfers between kernels. Profiles determine the
available operations; geometric accuracy depends on the operation and its parameters.
See the [Profile capability table](docs/profile-capabilities.generated.md) for exact membership.

## Choose a loading method

| Need | Entry point and loading method | Effect on the application |
| --- | --- | --- |
| Use all operations directly | Complete standalone kernel: `DirectClient` or `WorkerClient` | Loads one complete WASM included in the npm package. The former computes on the calling thread; the latter computes in a Worker. |
| Load one selected set of operations | Isolated Profile: `createProfileClient(profile, options)` | Loads one WASM for a Profile from the table above in a Worker; each instance owns its shapes. |
| Load operation modules as they are used | Shared Main/Side: `SharedClient` | Loads the common Main kernel first, then the relevant Side operation module on first use. Modules share shapes and remain loaded. |
| Drive a native C++ library via a custom bridge | Native C ABI: `createNativeClient(transport)` | Uses the same `BaseClient` API over `KernelTransport` with zero-Base64 binary frames; native Android/iOS binaries are shipped as GitHub Release assets and the C header ships at `cpp/c_abi/occt_c_abi.h`. |

For several isolated Profiles working together, use `GeometryEngine` to route
operations and copy the required shapes. `EngineCompatClient` exposes the scoped API.
To keep one Profile at a time and switch with application modes, use
`SingleRuntimeSession`; reload or recompute shapes after switching.

Profile and shared-module files are separate release assets. The shared Main includes
OCCT dependencies, so compare actual files to assess initial download size.
`SharedClient` computes on the calling thread; running it in a Worker requires an
application-provided message interface. See the [API guide](docs/api.md#clients-and-lifecycle)
for loading examples and the [architecture guide](docs/architecture.md) for memory use
and shape ownership.

## Download sizes

<!-- artifact-sizes:start -->
Package 2.0.0, measured from this checkout's artifacts; gzip level 9, Brotli quality 5, 1 MiB = 1,048,576 bytes.

| Load | Raw MiB | gzip MiB | Brotli MiB |
| --- | ---: | ---: | ---: |
| Standalone kernel | 32.02 | 8.84 | 7.15 |
| `preview` | 12.15 | 3.74 | 3.11 |
| `core-modeling` | 21.27 | 6.38 | 5.22 |
| `mesh` | 21.80 | 6.52 | 5.34 |
| `exchange` | 17.78 | 5.08 | 4.16 |
| `full-profile` | 32.02 | 8.84 | 7.15 |
| Shared Main (including JS) | 35.80 | 8.84 | 7.07 |
| Shared Main + all Sides | 37.49 | 9.34 | 7.50 |

Files are compressed individually; client code, renderers, and models are excluded. See [Download sizes](docs/artifact-sizes.generated.md) for full data and measurement details.
<!-- artifact-sizes:end -->

## Examples and model viewer

The [interactive viewer source](examples/viewer/index.html) uses Three.js to display
actual OCCT results, with orbit controls, face selection, wireframe, hole radius edits,
STEP uploads, and STEP/STL downloads. Run it from a source checkout:

```sh
npm ci
npm run build
npm run demo
```

Open the local URL printed in the terminal, normally `http://127.0.0.1:4173/`.
If the port is occupied, the server tries the next port. All demo resources load
locally. See the [example guide](examples/README.md) for prerequisites and deployment.

| Example source | Contents |
| --- | --- |
| [preview](examples/profiles/preview.mjs) | STEP import, tessellation, export, and cleanup |
| [mesh](examples/profiles/mesh.mjs) | Build and tessellate a bracket with holes, then clean up |
| [SharedClient](examples/profiles/shared.mjs) | Load Sides as needed, build a flange, and export it |
| [Complete workflow](examples/profiles/workflow.mjs) | Import STEP, cut a bore, display, and export; compare a complete kernel with two Profiles |

See [Workflow selection](docs/workflows.md) for combinations of requirements and
the cost of copying shapes between Profiles.

## Install and run

This example uses the complete standalone kernel.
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
