# Host support

[中文](hosts.zh-CN.md) | [Documentation](README.md)

For a complete browser example, start with [Getting started](getting-started.md#browser-worker).
This page covers host adapters, cancellation, deployment, and Wasmtime.

## Tested environments

| Environment | Coverage |
| --- | --- |
| Node.js 20+ | Direct client and Worker behavior; CI uses Node 22 on Windows. |
| Desktop Chromium, Firefox, WebKit | Worker integration, failure recovery, artifact loading, and repeated resource cleanup. |
| Packed npm package | Node.js and Chromium consumer tests. |
| Wasmtime | A translated artifact and representative protocol operations. |

Browser versions are pinned through Playwright in [package.json](../package.json).
Toolchain and source versions are in [protocol/artifacts.json](../protocol/artifacts.json).
The browser tests do not establish support for mobile Safari or Android WebView; test
real devices before making that claim.

Node.js and browsers use `wasm/occt-worker.wasm`. Wasmtime uses the separate variant.
All instances require initialization; the provided clients do it automatically.
The [protocol](protocol.md#webassembly-serial-message-abi) describes custom host calls.

## Node.js worker_threads integration

Node Workers use `parentPort`; the package Worker entry expects a browser-style message
interface. The following two ES modules adapt that interface while reusing the package's
message handling, progress, cancellation, and buffer transfer.

Worker file, `node-kernel-worker.mjs`:

```js
import { parentPort } from "node:worker_threads";

globalThis.self = {
  addEventListener(type, listener) {
    if (type === "message") {
      parentPort.on("message", (data) => listener({ data }));
    }
  },
  postMessage: (message, transfer) => parentPort.postMessage(message, transfer),
};

await import("occt-worker/worker");
```

Application file in the same directory, `node-kernel.mjs`:

```js
import { readFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { WorkerClient } from "occt-worker";

const createWorker = () => {
  const worker = new Worker(new URL("./node-kernel-worker.mjs", import.meta.url));
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer),
    addEventListener(type, listener) {
      if (type === "message") worker.on("message", (data) => listener({ data }));
      else worker.on("error", (error) => listener({ error, message: error.message }));
    },
    terminate: () => { void worker.terminate(); },
  };
};

const file = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const kernel = await WorkerClient.create(createWorker, bytes);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([2, 3, 4]);
    console.log(await kernel.massProps(box));
  } finally {
    await scope.end();
  }
} finally {
  kernel.close();
}
```

After installing the package, run `node node-kernel.mjs`. Its box volume is 24.
The factory creates a new Worker each time so `WorkerClient` can replace it after a
timeout or runtime failure.

## Cancellation

A queued abort removes only that request. An active request can stop cooperatively
when its operation has cancellation checkpoints and `SharedArrayBuffer` is available.
The Worker then keeps its existing handles.

Cooperative operations include tessellation and edge tessellation, mesh-format exchange,
VRML, and STEP/IGES shape and XCAF document transfer. The generated operation policy
comes from [protocol/modules.json](../protocol/modules.json). An abort is observed at a
checkpoint; it is not an immediate deadline.

For other active operations, or without shared buffers, aborting terminates and rebuilds
the Worker. An active request timeout also rebuilds it. Old handles and the old queue
are invalidated. Timeouts begin at dispatch, excluding queue wait and initialization.

## SharedArrayBuffer and cross-origin isolation

Ordinary input buffers are transferred to a Worker and detached from the caller.
Shared inputs stay accessible to both threads, so the application must avoid modifying
them while a request uses them.

`requestShared()` copies each output from WASM memory into a `SharedArrayBuffer`.
It avoids transferring or cloning that host buffer across the Worker boundary; it
still copies the data out of WASM memory.

Browser shared buffers and cooperative cancellation require a secure context and
cross-origin isolation. Localhost is treated as a secure context. Typical response headers:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Check `crossOriginIsolated` in the page. With these headers, cross-origin scripts,
Workers, and other resources also need appropriate CORS or resource-policy headers.
Ordinary Worker requests do not require shared buffers.

## Artifact hosting and caching

Keep JavaScript, WASM, and the artifact manifest from the same build together.
Serve modules as JavaScript and WASM as `application/wasm`; ensure a failed file lookup
returns an HTTP error rather than an application's HTML fallback.

The default isolated Profile loader caches verified bytes using the browser Cache API.
A cache hit is checked by SHA-256; corrupt entries are replaced. Shared Main/Side loading
and custom loaders follow different paths. See [loading and integrity](architecture.md#loading-and-integrity).

A smaller download does not imply a proportionally smaller memory peak. A Worker may
share an operating-system process with the page, so memory pressure can terminate both.
`ArtifactLoadAttemptTracker` can report an unfinished load after a reload; it cannot
identify its cause. The [device tests](../tests/device/README.md) describe measurements.

## Wasmtime

Use `occt-worker/wasm/wasmtime`, which resolves to
`wasm/occt-worker.wasmtime.wasm`. The primary artifact uses the exception encoding
emitted by the pinned Emscripten toolchain. The Wasmtime build translates it with
Binaryen to the exception-reference encoding accepted by the pinned Wasmtime version.

The [build guide](building.md) gives conversion and verification commands.
[wasmtime-build.json](wasmtime-build.json) records the tested version, hash, and
covered operations. Its smoke test exercises initialization, scopes, primitives,
booleans, bounds, tessellation, structured errors, and cleanup.

A custom host must supply the imports listed in
[wasm-surface.json](../protocol/wasm-surface.json), initialize once, and follow the
[message ABI](protocol.md#webassembly-serial-message-abi).
The repository's [Wasmtime stubs](../tests/wasmtime/env-stubs.wat) are an embedding example.

`DirectClient` supplies deterministic clock, environment, and file-descriptor stubs:
writes are discarded with their byte count reported, reads and environment enumeration
are empty, and time advances from a fixed value. The `occt_worker_progress` and
`occt_worker_cancelled` imports connect supported algorithms to the host.
