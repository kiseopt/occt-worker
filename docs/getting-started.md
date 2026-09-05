# Getting started

[中文](getting-started.zh-CN.md) | [Documentation](README.md)

This guide uses the complete kernel shipped in the npm package. Start with Node.js
to check the geometry API, or use a browser Worker for an interactive application.

## Node.js

Use Node.js 20 or newer. In your application directory, install the package:

```sh
npm install occt-worker
```

The following program runs as `model.mjs` with `node model.mjs`:

```js
import { readFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const scope = await kernel.beginScope();

try {
  const base = await scope.makeBox([100, 60, 4]);
  const tool = await scope.makeCylinder(8, 4, { origin: [50, 30, 0] });
  const cut = await scope.booleanCut(base, [tool]);

  const bounds = await kernel.bbox(cut.shape);
  console.log(bounds.min, bounds.max);
} finally {
  await scope.end();
}
```

The bounds are approximately `[0, 0, 0]` to `[100, 60, 4]`; geometry tolerances
can add small differences. Construction uses methods on `scope`. Queries such as
`bbox()`, tessellation, and exports use methods on `kernel`.

`DirectClient` returns promises, but its WASM calculations run synchronously on the
calling thread. A long operation blocks that thread. For Node.js Workers, use the
[host adapter example](hosts.md#nodejs-worker_threads-integration).

## Browser Worker

Serve the package's `dist/` directory and `wasm/occt-worker.wasm` from your application's
static files. For example, publish this layout under the URL `/occt-worker/`:

```text
occt-worker/
  dist/                    (the complete package dist directory)
    index.js
    worker-entry.js
    ...
  occt-worker.wasm
```

Place this JavaScript in an ES module loaded by your page:

```js
import { WorkerClient } from "/occt-worker/dist/index.js";

const response = await fetch("/occt-worker/occt-worker.wasm");
if (!response.ok) throw new Error("WASM download failed: " + response.status);

const kernel = await WorkerClient.create(
  () => new Worker("/occt-worker/dist/worker-entry.js", { type: "module" }),
  await response.arrayBuffer(),
);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([10, 20, 30]);
    const mesh = await kernel.tessellate(box);
    console.log(mesh.positions.length / 3, mesh.indices.length / 3);
  } finally {
    await scope.end();
  }
} finally {
  kernel.close();
}
```

Serve over HTTP(S), with JavaScript and WASM MIME types. Browser module imports need
server URLs or an import map. In a bundled application, use the worker and asset URLs
produced by that bundler; a package export such as `occt-worker/worker` does not by
itself define a server URL.

This example works with ordinary buffers. To enable shared buffers and cooperative
cancellation, configure [cross-origin isolation](hosts.md#sharedarraybuffer-and-cross-origin-isolation).

The repository's [browser example](../examples/browser/index.html) uses the local
`dist/` and `wasm/` directories. Run `npm ci` and `npm run build` in a source
checkout before serving it.

## Resource lifetime

Keep shapes inside the lifetime of their scope. The `finally` blocks above ensure
cleanup when a geometry operation throws.

- `scope.end()` releases all shapes in that scope.
- `kernel.release(shape)` releases one shape.
- `kernel.releaseAll()` releases all scopes, shapes, and kernel buffers for the client.
- `WorkerClient.close()` terminates its Worker and rejects pending requests.
- `DirectClient` has no `close()` method. End its scopes and drop references to the
  client when the whole instance is no longer needed.

A Worker rebuild makes all its previous handles invalid. Create a fresh scope and
reconstruct or reload the model. See [errors and cancellation](api.md#errors-cancellation-and-limits).

## Discover operations

For the clients used above, `initialize()` reports operations available in the
loaded WASM:

```js
const capabilities = await kernel.initialize();
console.log(capabilities.ops);
```

When choosing a smaller capability set, see [Profiles](architecture.md#profiles).
`SharedClient.initialize()` and `GeometryEngine.capabilities()` also include
configured operations that may not have loaded yet; the [architecture guide](architecture.md#capabilities)
explains how to inspect those runtimes.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| An import cannot find `dist/` | In a checkout, run `npm ci` and `npm run build`. |
| Worker or WASM fails to load | Check the HTTP status, served paths, MIME types, and browser console. |
| An operation is unavailable | Check `capabilities.ops` and the selected Profile. Use client and WASM files from the same release. |
| `InvalidHandle` after cleanup or restart | Recreate the shape; a numeric handle cannot restore it. |
| Shared buffers are unavailable | Check `crossOriginIsolated` and the response headers described in host support. |
| Profile download reports a hash mismatch | Use artifacts matching the installed manifest. For a locally rebuilt kernel, provide the local artifact directory through `baseUrl`. |

Continue with [the API](api.md), [file exchange](exchange.md), or
[parametric modeling](parametric.md). To change the kernel itself, read
[Building and testing](building.md).
