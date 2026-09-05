# Runnable examples

[中文](README.zh-CN.md) | [Project](../README.md) | [Workflow selection](../docs/workflows.md)

## Start the model viewer

Run these commands from a source checkout with Node.js 20+:

```sh
npm ci
npm run build
npm run demo
```

Open the URL printed by the server, normally `http://127.0.0.1:4173/`. An occupied
port is skipped. The server binds to the local machine and uses local files for the
kernel, Three.js, and Lucide. It does not fetch runtime modules from a CDN.

The checkout must contain `wasm/occt-worker.wasm` and the matching files in
`artifacts/`. If you rebuilt a kernel, update its manifest and run `npm run build`
before opening the viewer. See [Building and testing](../docs/building.md).
The npm package ships the standalone binary; Profiles and shared modules must be
obtained separately when using an installed package.

![OCCT mounting bracket in the viewer](../docs/images/model-viewer.png)

The viewer starts with a bracket computed by the `mesh` Profile. Other examples
load a STEP mounting plate, build a flange with shared modules, and cut a new bore
through an imported STEP plate. The workflow can run with either `exchange + mesh`
or a complete standalone Worker.

Drag to orbit and use the wheel or a touch gesture to zoom. Click a surface to select
its CAD face. Display controls change edges, wireframe, color, and rotation. Change
the hole radius and rebuild to calculate new geometry. Open STEP uses the `preview`
Profile; selecting another example restores its built-in model.

All examples offer STL download from their displayed triangulation. STEP download
is available for preview, shared, and workflow results. The `mesh` Profile provides
modeling and tessellation; its example therefore offers STL only. STL has no unit
metadata; the examples use millimeters. Exported coordinates retain the model's
original origin, independently of how it is centered in the viewer.

The displayed build time includes loading, compilation, calculation, and export.
Browser caches and prior runs affect it, so it is not a controlled performance benchmark.

## Minimal Profile examples

Each module returns copied mesh/file data after ending its scope and closing its
client. It returns no live shape handles. Imports in these files use the checkout's
relative `dist/` path; applications importing an installed package use `occt-worker`.

### preview

[preview.mjs](profiles/preview.mjs) loads one Profile Worker, imports STEP,
tessellates the shape, exports it, and cleans up in `finally`. With the local server
running, this can be called from a browser module or the browser console:

```js
const { runPreview } = await import("/examples/profiles/preview.mjs");
const result = await runPreview();
console.log(result.bounds, result.mesh.indices.length / 3, result.stats);
```

Pass `{ data: stepArrayBuffer }` to inspect your own STEP file. This example uses
shape exchange; assembly names, colors, and hierarchy require document exchange.

### mesh

[mesh.mjs](profiles/mesh.mjs) constructs a bracket, fuses its base and upright,
cuts four holes, and generates faces and edge polylines:

```js
const { runMesh } = await import("/examples/profiles/mesh.mjs");
const result = await runMesh({ radius: 6 });
console.log(result.volume, result.mesh.positions, result.stats);
```

The radius is constrained to 2-10 mm for these fixture dimensions.
[host.mjs](profiles/host.mjs) contains the Worker URLs and the three calls that
collect tessellation, edge polylines, and bounds. A `host` option can override
`baseUrl`, `createWorker`, and `loadArtifact` for another deployment or host.

### SharedClient

[shared.mjs](profiles/shared.mjs) creates a `SharedClient`, constructs a flange,
and exports STEP. Its `finally` blocks release shapes and close the client.
Shared calculations execute on the calling thread. The viewer runs this module
in [job.mjs](viewer/job.mjs), then terminates the Worker to discard its loaded Main
and Sides. A minimal browser invocation of that Worker is:

```js
const worker = new Worker("/examples/viewer/job.mjs", { type: "module" });
worker.onmessage = ({ data }) => {
  if (data.type === "stage") return;
  try {
    if (data.type === "error") console.error(data.message);
    else console.log(data.result.mesh, data.result.loadedSides, data.result.stats);
  } finally {
    worker.terminate();
  }
};
worker.onerror = (event) => {
  console.error(event.message);
  worker.terminate();
};
worker.postMessage({ example: "shared", options: { radius: 6 } });
```

The complete viewer adds a 90-second deadline, cancellation, download controls,
and stale-result handling. Main includes its own OCCT dependencies; inspect the
[size table](../docs/artifact-sizes.generated.md) when comparing loading choices.

## STEP workflow

[workflow.mjs](profiles/workflow.mjs) imports the mounting plate, cuts its center
bore, generates a mesh, and exports STEP. The same operation sequence runs in both modes:

```js
const { runWorkflow } = await import("/examples/profiles/workflow.mjs");
const isolated = await runWorkflow({ mode: "profiles", radius: 7 });
const full = await runWorkflow({ mode: "full", radius: 7 });
console.log(isolated.volume, full.volume);
```

The tool is positioned for the bundled 100 x 60 x 8 mm plate. Adapt the cutter
position and depth for other models. See [Workflow selection](../docs/workflows.md)
for operation coverage, shape transfers, and memory tradeoffs.

## Source and deployment

| File | Purpose |
| --- | --- |
| [viewer/index.html](viewer/index.html), [main.mjs](viewer/main.mjs), [style.css](viewer/style.css) | Model viewer and controls |
| [viewer/job.mjs](viewer/job.mjs) | One calculation per disposable Worker |
| [profiles/](profiles/) | Runnable client examples |
| [fixtures/mounting-plate.step](fixtures/mounting-plate.step) | Generated OCCT model, no external model download |
| [generate-example-model.mjs](../scripts/generate-example-model.mjs) | Source of the fixture; run `npm run examples:fixture` |
| [serve.mjs](serve.mjs) | Local static server with WASM and module MIME types |
| [browser/index.html](browser/index.html) | Existing shared-buffer transport smoke example |
| [node-batch.mjs](node-batch.mjs) | Existing Node.js batch example |

For static hosting, preserve the relative layout of `examples/`, `dist/`, `wasm/`,
`artifacts/`, `node_modules/three/`, and `node_modules/lucide/`, or update the import
map and resource URLs. The local server serves only the example resources and these
two dependencies. If bundling the viewer, use the bundler's Worker and asset URLs.
Three.js (MIT) and Lucide (ISC) are development dependencies for the viewer; retain
their license notices when distributing their files.

The viewer uses ordinary buffers and runs without cross-origin isolation. The
older transport smoke example uses shared buffers; the provided server supplies
the required isolation headers. WebGL2 is required for Three.js rendering.

## Verification

```sh
npx playwright install chromium
npm run test:examples
npm run docs:check
```

`test:examples` runs the Profile examples and both workflow modes, checks volume,
STEP round trips, resource cleanup, downloads, error recovery, cancellation, and
desktop/mobile rendering. Screenshots are saved under `build/examples/`.
Use `-- --browser=firefox` or `-- --browser=webkit` to choose another installed
browser. `-- --update-screenshot` refreshes the image in this guide.

Firefox tests enable software WebGL for headless Windows runners. On Windows,
headless WebKit can stop compositing a resized WebGL canvas into screenshots even
while its drawing buffer contains the model. That runner reloads at each mobile
size; Chromium and Firefox also cover resizing the existing page. These are
simulated viewports, and mobile devices still need testing on their own browsers.
