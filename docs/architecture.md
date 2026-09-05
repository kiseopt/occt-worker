# Runtime architecture

[中文](architecture.zh-CN.md) | [Documentation](README.md)

Applications call TypeScript methods. The client sends operations to a compiled OCCT
kernel and converts results into handles or typed arrays. A kernel instance owns its
geometry and memory.

There are three ways to load that kernel: one complete WASM file, a fixed Profile
in a Worker, or a shared Main with operation modules loaded as needed.

## Runtime forms

### Complete standalone kernel

`DirectClient.create(wasm)` runs the complete kernel on the calling thread.
`WorkerClient.create(factory, wasm)` runs it in a Worker and queues requests.
Both use `wasm/occt-worker.wasm`; Wasmtime uses a translated version of that file.

Each instance owns its own shapes. Two clients loading the same file still cannot
exchange shape handles.

### Isolated Profiles

A Profile is a named set of operations compiled into one WASM file.
`createProfileClient(profile, options)` starts that Profile in a Worker immediately.

`createWorkerProfileRuntime(options)` returns a factory. It starts the Worker when
called, which lets `GeometryEngine` load Profiles on first use. The engine can retain
several Profile runtimes at once and copy geometry between them when routing an operation.

`EngineCompatClient` accepts a `GeometryEngine` and exposes the `BaseClient` API used
by `ShapeScope` and `ParametricModel`. See the [API examples](api.md#clients-and-lifecycle).

### Shared Main and Sides

`SharedClient` loads `shared-main.mjs` and `shared-main.wasm`, then loads the Side
module needed by the first request for an operation. Sides share Main's memory,
allocator, function table, and shape storage. A shape created by one Side can therefore
be used directly by another.

`SharedClient` already extends `BaseClient` and provides scopes, queries, and exports.
It runs in the thread that creates it. To put it in a Worker, the application must
provide that Worker and its message interface.

Side loads are serialized, and concurrent requests for the same Side share a load
promise. Only successfully registered Sides are reported as loaded. Loaded Sides remain
resident until the whole instance is discarded.

Main includes OCCT dependencies, so loading Sides on demand does not guarantee a smaller
initial download than an isolated Profile. Compare the actual files in
[the artifact manifest](../protocol/artifacts.json).

## Profiles

| Profile ID | Operations and intended use |
| --- | --- |
| `preview` | STEP/BREP shape exchange, format probing, topology queries, and tessellation for viewing. |
| `core-modeling` | Geometry construction, modeling, booleans, analysis, and repair. Includes internal BREP transfer, but no tessellation or general file exchange. |
| `mesh` | Core modeling plus tessellation and triangulation inspection, editing, and repair. |
| `modeling-viewer` | Alias for `mesh`, using the same artifact. |
| `exchange` | Shape, document, and mesh file exchange, without general modeling. |
| `full-profile` | All protocol operations; its artifact is `full.wasm`. |

The exact membership is generated in the [Profile capability table](profile-capabilities.generated.md).
Profiles select operations; they do not describe geometric accuracy.

The standalone file and `full-profile` both provide the complete operation set,
but are separate distribution artifacts. A shared runtime can also provide all
operations after the necessary Sides load.

## Shape ownership and transfer

### Client handles

A `ShapeHandle` identifies a shape in one client instance. It also records the
client's generation, called an `epoch` in the implementation. A Worker restart changes
that generation and invalidates all its previous handles.

Scopes own shapes. Ending a scope releases its remaining shapes, including intermediate
results. Raw numeric handles do not carry the client identity; using one in another
instance can accidentally address an unrelated shape. Use the typed methods when
working with application shapes.

### GeometryEngine references

`GeometryEngine` returns `EngineShapeRef` values. One reference describes a logical
shape, which may have copies in several Profiles. Each copy is called a placement.

To use a shape in another Profile, the engine exports BREP bytes, adds a transfer
header containing version, build family, length, and checksum, then imports into a
new scope in the target Profile. The source remains available.

The copied shape is a new OCCT object. Logical identity is retained by the engine;
native object identity and operation history do not transfer with it. Source and
target copies can both consume memory.

Before dispatch and after completion, the engine checks that the participating runtime
generation is still valid. A restart during preparation or execution rejects the
request instead of publishing a result from an old runtime. Scope cleanup also checks
the generation so it cannot close a newly reused scope ID.

All inputs to an operation must be in one eligible Profile. A batch is not divided
among Profile runtimes. Release one copy with `ref.releasePlacement()`, all copies
with `engine.releaseShape(ref.logicalId)`, or all runtimes with `engine.close()`.

This internal transfer format serves matching Profile builds. Public BREP caches have
a stricter identity requirement, described in [the protocol](protocol.md#exchange-and-cache).

## Closing and switching runtimes

| API | Effect |
| --- | --- |
| `scope.end()` | Releases shapes owned by the scope. |
| `client.releaseAll()` | Clears that client's scopes, shapes, and kernel buffers. |
| `WorkerClient.close()` | Terminates its Worker, rejects pending requests, and invalidates handles. |
| `SharedClient.close()` | Disables the client and invalidates its handles. An application hosting it in a Worker must also terminate that Worker to discard the loaded modules. |
| `GeometryEngine.close()` | Closes started runtimes directly. Custom runtimes without `close()` receive `releaseAll` instead. |
| `SingleRuntimeSession.close()` | Rejects pending callers and closes the current runtime. |

`DirectClient` has no `close()`. Release its shapes and buffers, then drop references
to the client to make the instance eligible for garbage collection. Neither scope
cleanup nor `releaseAll()` shrinks a live WASM memory.

`SingleRuntimeSession.switchProfile()` supports applications that keep one Profile
active at a time. It rejects pending callers, waits for their underlying operations
to settle, closes the previous runtime, then starts the replacement. Give operations
a timeout when this wait must be bounded. Switching alone does not interrupt a stuck
operation. If replacement creation fails, the session closes.

After a switch, reload or recompute geometry in the new runtime. `GeometryEngine`
supports a different requirement: several Profiles may remain active together.

## Loading and integrity

The npm package includes the standalone binaries, TypeScript distribution, and manifests.
Shared files and isolated Profile files are separate release assets. A local rebuild
needs a local artifact URL; it does not change the published release assets.

`resolveArtifact(descriptor, options)` only returns a URL. Resolution uses, in order:

1. `options.resolve`;
2. `options.baseUrl`;
3. `options.defaultBase`;
4. `descriptor.url`;
5. the configured release base URL.

For official isolated Profiles, the loader verifies the bytes against the manifest hash
before starting the Worker, then checks its operations against the selected Profile.
Custom descriptors can also declare a hash and expected protocol, ABI, or build family.
These declarations are checks, not a replacement for choosing compatible binaries.

The shared loader checks build family, registration, and loaded operation sets.
It does not automatically hash the Main and Side downloads against the manifest.
Deploy those files together from a trusted location; deployments requiring checksum
verification must provide it in their asset delivery.

The default isolated browser loader caches bytes by URL, artifact name, and SHA-256.
It checks every cache hit and replaces corrupt entries. Custom `loadArtifact` callbacks
and shared loading bypass this cache. Compiled modules are not persisted.

## Memory

Artifact size is the number of bytes downloaded. `stats().wasmMemorySize` reports
linear-memory capacity, while live shape and buffer counts describe allocations
managed by the kernel. None of these alone measures total process memory.

WASM memory grows and normally stays at its largest capacity until the instance is
discarded. A browser also retains compiled code, JavaScript objects, and graphics data.
Measure a representative model on the target device when choosing Profiles.

A Worker can isolate a request queue and recover from JavaScript-visible failures.
It does not guarantee a separate operating-system process. Memory pressure can terminate
a page and its Worker together. A failed or unfinished load marker is not proof of
out-of-memory; see [host support](hosts.md).

## Capabilities

| Query | Meaning |
| --- | --- |
| `DirectClient.initialize()` or `WorkerClient.initialize()` | Operations exposed by the loaded kernel. |
| `SharedClient.initialize()` | Configured operations, including Sides that have not loaded yet. |
| `SharedClient.request("capabilities", {})` | Operations currently registered in Main. |
| `GeometryEngine.capabilities()` | Operations supported by registered Profile configurations; does not start or probe the runtimes. |
| `GeometryEngine.probeProfile(id)` | Starts the Profile if necessary and reads its actual capabilities. |

## Source organization

```text
TypeScript methods -> protocol requests -> C++ handlers -> OCCT
```

[protocol/modules.json](../protocol/modules.json) groups operations by purpose and
assigns C++ sources and OCCT dependencies to build units. Profiles select those units;
the shared mapping assigns operations to Sides. Generators produce CMake definitions,
Profile types, routing data, and capability tables from that configuration.

Operation schemas and defaults live in
[operation-contracts.json](../protocol/operation-contracts.json).
Published file identities live in [artifacts.json](../protocol/artifacts.json).
The [build guide](building.md) explains which generated files and binaries to update.
