# TypeScript API

[中文](api.zh-CN.md) | [Documentation](README.md) | [Getting started](getting-started.md)

Import the public API from `occt-worker`. Complete signatures are provided by
`dist/index.d.ts` and the declarations it exports; your editor can navigate to them.
This guide explains usage, results, and limits.

- [Clients and lifecycle](#clients-and-lifecycle)
- [Construction and modeling](#construction-and-modeling)
- [Curves and surfaces](#curves-and-surfaces)
- [Queries and diagnostics](#queries-and-diagnostics)
- [Mesh processing](#mesh-processing)
- [File exchange](exchange.md)
- [Parametric modeling](parametric.md)
- [Errors and cancellation](#errors-cancellation-and-limits)

## Clients and lifecycle

| Entry point | Purpose |
| --- | --- |
| `DirectClient.create(wasm, imports?, hooks?)` | Run a compiled kernel on the calling thread. |
| `WorkerClient.create(factory, wasm, options?)` | Run in a Worker with serialized requests and timeout recovery. |
| `createProfileClient(profile, options)` | Load a fixed Profile in a Worker with its generated method types. |
| `SharedClient.create(options)` | Load shared Main and operation Sides; directly provides the `BaseClient` API. |
| `new EngineCompatClient(engine)` | Use `GeometryEngine` through scopes and the parametric API. |

### Scopes and handles

Shape creation methods belong to `ShapeScope`. Queries, tessellation, and exports
belong to the client. Here `kernel` is an initialized client:

```js
const scope = await kernel.beginScope();
try {
  const box = await scope.makeBox([10, 20, 30]);
  const moved = await scope.translate(box, [5, 0, 0]);
  console.log(await kernel.bbox(moved));
} finally {
  await scope.end();
}
```

Return values depend on the method. Primitives and transforms such as `translate()`
return a `ShapeHandle` directly by default. Boolean operations return an object with
`shape`; requesting transform history with `includeHistory: true` also returns an
object with `shape` and `history`. Check the method's declared return type before
accessing `.shape`.

`scope.end()` releases remaining shapes. Intermediate results are retained until
released, even after a later operation completes. `ShapeHandle` records its client
and runtime generation; it cannot be reused in another instance or after a Worker
restart. Applications with language and runtime support can also use `await using`.

`scope.batch(operations)` runs operations in order and wraps shape results at the
paths declared by the protocol. Check its returned `error` field: a batch stops at
the first failure, and completed results remain owned by the scope. See
[batch execution](protocol.md#batch-execution).

`DirectClient` has no `close()`; `WorkerClient.close()` terminates its Worker.
Shared clients, engines, and sessions have different cleanup behavior, described in
[closing and switching](architecture.md#closing-and-switching-runtimes).

### Use a shared client

This browser example uses the static layout from [Getting started](getting-started.md#browser-worker).
Also serve Main, its JavaScript glue, and matching Sides in the artifact directory:

```js
import { SharedClient } from "/occt-worker/dist/index.js";

const kernel = await SharedClient.create({
  baseUrl: new URL("/occt-worker/artifacts/", location.href),
  importFactory: async (url) => (await import(url)).default,
});
```

Call `kernel.beginScope()` directly. Use `EngineCompatClient` with `GeometryEngine`.
Geometry work runs on the current thread; the application supplies any Worker host.
See [loading and integrity](architecture.md#loading-and-integrity) for initialization checks.

### Use Profiles through the scoped API

This browser example registers the `mesh` Profile and wraps the engine with the
scoped API. Serve the files from the [browser setup](getting-started.md#browser-worker),
plus the selected Profile at `/occt-worker/artifacts/`:

```js
import {
  GeometryEngine, EngineCompatClient, createWorkerProfileRuntime, RUNTIME_CONFIG,
} from "/occt-worker/dist/index.js";

const engine = new GeometryEngine();
engine.registerProfile(
  "mesh",
  RUNTIME_CONFIG.profiles.mesh.artifact.buildFamily,
  createWorkerProfileRuntime({
    profile: "mesh",
    baseUrl: new URL("/occt-worker/artifacts/", location.href),
    createWorker: () => new Worker("/occt-worker/dist/worker-entry.js", { type: "module" }),
  }),
);
const kernel = new EngineCompatClient(engine);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([10, 20, 30]);
    console.log(await kernel.bbox(box));
  } finally {
    await scope.end();
  }
} finally {
  await kernel.close();
}
```

Register other Profiles in the same way. Direct engine calls use `EngineShapeRef`;
the compatibility client handles scopes and handle conversion for the higher API.

### Low-level requests and buffers

`request(op, args, options?)` checks TypeScript argument and result types against
the operation name. `requestUnsafe()` permits caller-defined result types and
freeform argument objects. Both can send raw protocol fields; numeric handles cannot
identify their owning instance. Prefer methods such as `scope.makeBox()` and
`kernel.bbox()` over managing numeric handles yourself.

`DirectClient.createBuffer()` creates reusable input storage in the same thread.
Pass `{ bufferId }` to a low-level call, reacquire `view()` after every WASM call
because memory growth may invalidate previous views, and release with `freeBuffer()`.
`releaseAll()` also invalidates these buffers.

### Custom kernels

Pass a custom `artifact` to `createWorkerProfileRuntime` and use `resolve` or
`baseUrl` to locate it. Declared hashes, protocol, ABI, and build family values are
checked when supplied. The loaded runtime also performs the protocol handshake.

Generated Profile method types describe official Profiles. For a custom kernel,
read `runtime.request("capabilities", {})` and select operations from that result.

## Construction and modeling

Construction and modeling methods cover:

- primitives and vertex, polygon, wire, face, shell, solid, compound, and compsolid construction;
- bounded analytic faces and finite line, conic, offset, Bezier, BSpline, and helix edges;
- extrusion, revolution, ruled, offset, filling, trimmed, approximation, and extension surfaces;
- extrusion, revolution, loft, pipe sweeps, booleans, and General Fuse;
- draft, local prism/revolution, rib/slot, cylindrical-hole, and defeaturing operations; and
- offsets, repair, and transforms.

N-side filling uses C0 boundaries by default and accepts optional G1/G2 support-face constraints. Wire-trimmed faces preserve arbitrary outer and hole wires on an existing surface.

Method signatures are exported through the package declarations; operation names and history levels come from `protocol/operations.json`.

### Fillet and chamfer options

`fillet()` and `chamfer()` support scalar dimensions, per-edge arrays, and variable law profiles:

- **Scalar mode:** `scope.fillet(shape, edgeIndices, radius)` or `scope.chamfer(shape, edgeIndices, distance)`.
- **Per-edge arrays:** `radii` or `distances` aligned with `edgeIndices`, building contours with independent per-edge sizes.
- **Linear evolution (fillet):** `radius2` creates a linear transition from the first radius at the start of the contour to `radius2` at its end.
- **Multipoint evolution law (fillet):** `radiusLaw` applies one shared profile, while `radiusLaws` accepts one profile per selected edge. Every profile contains strictly increasing relative parameters from `0` to `1` with positive radii.
- **Two-distance mode (chamfer):** `distance2` or `distances2` accompanied by `referenceFaceIndices` aligned with `edgeIndices`. Each reference face identifies the side on which the first distance is measured and must be adjacent to the corresponding edge.

```ts
// Example: variable fillet and two-distance chamfer
const filleted = await scope.fillet(baseBox, [0, 1], 2.0, {
  radius2: 5.0,
  includeHistory: true,
});

const chamfered = await scope.chamfer(baseBox, [2], 3.0, {
  distance2: 6.0,
  referenceFaceIndices: [0],
});
```

### General Fuse cell selection

`selectGeneralFuseCells()` reruns the General Fuse algorithm from its input shapes and filters cells according to selection rules:

- `take`: zero-based array of input shape indices that the cell must originate from.
- `avoid`: zero-based array of input shape indices that the cell must not contain.
- `material`: non-zero integer material tag assigned to selected cells.
- `removeInternalBoundaries`: merges adjacent cells sharing identical non-zero material tags.
- `makeContainers`: creates wires, shells, or compsolids according to cell dimension.

### Local features and defeaturing

- `draftAngle()`: applies a direction, angle, and neutral plane to zero-based input face indices.
- `localPrism()`: performs a non-destructive `BRepFeat_MakePrism` add or cut using selected faces of the base shape. Numeric argument selects length mode; options select `until`, `fromUntil`, `untilEnd`, `fromEnd`, or `thruAll` with required limiting shapes.
- `localRevolution()`: corresponding `BRepFeat_MakeRevol` feature with axis, angle, until/from limits, or thru-all mode.
- `linearForm()`: native `BRepFeat_MakeLinearForm` planar rib/slot from a profile wire, plane, and primary/opposing thickness directions (`operation: "add"` or `"cut"`).
- `revolutionForm()`: native `BRepFeat_MakeRevolutionForm` rotational rib/slot with non-negative `height1`/`height2`.
- `cylindricalHole()`: cuts along an explicit axis with through-all, through-next, until-end, blind-length, or axis-interval limits.
- `defeature()`: removes selected zero-based faces from a solid, compsolid, or compound of solids and reconstructs surrounding geometry.
- `glue()`: exposes `BRepFeat_Gluer` for explicit local imprinting using paired face and edge bindings.

## Curves and surfaces

### Subshapes and curves

- `scope.getSubShape(shape, type, index)` returns a handle for the zero-based indexed subshape. The current scope owns the returned handle.
- `curveDomain(edge)` returns the native parameter interval as `first` and `last`, together with `periodic` and `period`.
- `curveGeometry(edge)` returns the analytic type and the fields available for that type.
- `curveContinuity(edge)` returns `c0`, `g1`, `c1`, `g2`, `c2`, `c3`, or `cn`.
- `evaluateCurve(edge, parameter)` returns `point`, `d1`, and `d2`. It returns `tangent` and `curvature` only when `tangentDefined` and `curvatureDefined` indicate that those values exist.
- `curveControlData(edge)` returns all Bezier or BSpline poles, weights, knots, multiplicities, and periodicity data.
- `updateCurvePole(edge, index, point)` copies the underlying curve, changes one zero-based pole, and returns a new edge without modifying the input. The new edge preserves the input parameter domain and topology orientation.
- `trimCurve()` creates a finite sub-range edge. `convertCurveToBSpline()` converts that finite edge rather than its potentially unbounded basis curve.

`makeEdgeHyperbola()` and `makeEdgeParabola()` require finite, increasing parameter limits, so the returned edge has a finite topology domain. `makeEdgeOffset()` preserves the basis edge domain and follows OCCT's tangent/reference-direction cross-product convention.

### Surfaces

- `surfaceDomain(face)` returns `uFirst`, `uLast`, `vFirst`, and `vLast`, plus the U/V periodicity flags and periods.
- `surfaceGeometry(face)` returns the analytic type and the fields available for that type.
- `surfaceContinuity(face)` returns the U and V continuity levels separately.
- `evaluateSurface(face, u, v)` returns the point, first and second U/V derivatives, and the mixed derivative. `normalDefined` and `curvatureDefined` indicate whether the oriented normal and curvature fields are present. Non-umbilic results can also include the principal directions.
- `makeSurfaceExtrusion()`, `makeSurfaceRevolution()`, and `makeSurfaceRuled()` construct finite faces from edge domains.
- `makeSurfaceOffset()` replaces the support surface while preserving the input face's outer and hole wires.
- `makeSurfaceBezier()` and `makeSurfaceBSpline()` use U-major `poles[u][v]` control grids with optional rational weights, knots, multiplicities, and periodicity.
- `makeSurfaceFilling()` constructs an N-side face from a closed wire. Boundaries are C0 by default; G1/G2 support faces and interior points are optional.
- `makeFaceOnSurface()` copies arbitrary outer and hole wires, projects missing pcurves, and trims an existing support surface without modifying the inputs.
- `surfaceControlData()` returns the complete control net. `updateSurfacePole()` copies and edits one pole, and `trimSurface()` creates a finite rectangular UV patch without modifying the input.
- `convertSurfaceToBSpline()` converts a finite analytic, Bezier, or BSpline face.
- `surfaceIsoCurve(face, "u" | "v", parameter)` creates scoped edges clipped by the face's outer boundary and holes. `"u"` fixes U; `"v"` fixes V.

### BSpline editing and boundary rules

- `editCurveBSpline()` applies native knot insertion/removal, degree elevation, periodicity conversion, or complete control-net replacement and returns a new BSpline edge.
- `editSurfaceBSpline()` provides the corresponding U/V knot, degree, periodicity, direction, and control-net operations while preserving face wires and pcurves.
- `reparameterizeCurve()` and `reparameterizeSurface()` apply exact affine knot-domain changes. Surface boundary pcurves are rebuilt for the new parameter domain.
- `reduceCurveDegree()` and `reduceSurfaceDegree()` approximate to requested lower degrees and return `{ shape, maxError }` while preserving the input domain and topology.
- The approximation methods accept `variationalSmoothing` length, curvature, and torsion weights for OCCT fairing. This mode uses `degreeMax`, continuity, and tolerance; it does not use parameterization or `degreeMin`.

`makeSurfaceFilling.constraints` uses zero-based boundary edge indices in wire order and a support face for `g1` or `g2` continuity. Unspecified edges remain C0. Duplicate or out-of-range indices and support faces without an edge pcurve are rejected. `trimSurface()` accepts one four-edge boundary and rejects arbitrary trimmed topology instead of discarding it.

## Queries and diagnostics

- `scope.middlePath()` extracts the OCCT center path of a pipe-like shape between two face or wire subshapes that belong to it.
- `inspectTolerances()` returns stable, zero-based face, edge, and vertex tolerance entries. `scope.setTolerance()` edits one or all topology levels on a deep copy and leaves the input unchanged.
- Projection, extrema, and intersection methods operate on finite topology and respect face holes and outer boundaries. Extrema set `parallel` for a continuous stationary solution and then return representative global-nearest pairs.
- `intersectCurveCurve()` and `intersectSurfaceSurface()` create scoped vertex or edge handles for isolated and one-dimensional results.
- `distance()` returns every minimum-distance solution, the inner-solid state, and each solution's vertex, edge, or face support. Edge parameters and face UV parameters are included when available. A support index can be absent when OCCT's inner solution refers to a shape that is not a subshape of that input.
- `scope.sectionAnalysis()` returns the scoped section shape, indexed section edges and lengths, optional ancestor-face indices on both inputs, and indexed isolated section vertices. It can also request curve approximation and input pcurves without changing `section()`.
- `scope.projectHLR()` runs exact B-Rep hidden-line removal without tessellation. It accepts a camera-to-model `direction`, an `up` direction, and parallel or perspective projection. Perspective projection also requires a positive `focus`. The reusable `visible` and `hidden` edge compounds use view coordinates: X points right, Y follows the projected up direction, and Z is zero.

## Mesh processing

### Tessellation and mesh repair

- `weldTessellation()` merges vertices within a position tolerance, preserves hard normal and UV seams by default, removes collapsed triangles, and rewrites `faceGroups`.
- `recalculateVertexNormals()` computes area-weighted normals.
- `generateTangents()` returns normalized `f32x4` tangent and handedness data for tessellations with UVs.
- `findBoundaryLoops()` returns deterministically ordered, consistently oriented indexed boundary loops.
- `fillPlanarHoles()` triangulates selected simple planar loops, appends a caller-selected face group, preserves positions and UVs, and rebuilds normals. It rejects non-manifold, branching, inconsistently oriented, non-planar, degenerate, and self-intersecting boundaries. It does not infer outer boundaries; pass `loopIndices` when an open surface contains both outer boundaries and holes.
- `FaceSelectionMap` maps rendered triangle indices to zero-based OCCT face indices and exposes the reverse triangle ranges. `EdgeSelectionMap` provides the equivalent mapping for edge-polyline vertices. Both validate range units, bounds, and overlap.
- `simplifyTessellation()` applies deterministic vertex-cluster simplification by `targetTriangles` or `ratio`, removes collapsed triangles, retains face-group ranges, and rebuilds area-weighted normals.
- `subdivideTessellation()` applies midpoint refinement for one or more levels, interpolates UVs, retains face-group ranges, and rebuilds normals.

The built-in weld, simplify, and subdivision operations rebuild `faceGroups` with output indices, so selection maps remain usable.

### Mesh exchange

- STL, OBJ, PLY, and VRML retain their shape-only import/export paths. Mesh or document options additionally return indexed buffers and format metadata.
- OBJ primitive ranges address scalar entries in `indices`.
- PLY output in `ascii`, `binary_little_endian`, and `binary_big_endian` encoding is accepted by the matching import path.
- The glTF document path retains source JSON, resolved resources, and primitive-instance ranges. A valid document without triangles can omit `shape`.

See [Exchange formats](#exchange-formats) and the [protocol specification](protocol.md) for each format's metadata boundaries and rejection rules.

## Modeling history

- `fillet()` and `chamfer()` return full local face/edge history with `includeHistory: true`: retained subshapes, generated faces, modified replacements, and deleted inputs. Generation and deletion are independent, so a deleted edge can still generate a blend or chamfer face.
- `extrude()`, `revolve()`, `loft()`, and `sweepPipe()` return the full local history provided by their OCCT builders.
- `sweepPipeShell()` maps its spine and profiles, but not an auxiliary spine; its overall history support is therefore partial.
- `sew()`, `fixShape()`, and `unifySameDomain()` return full history for healing workflows. `fixShape()` composes copy and repair history so mappings still refer to the caller's original shape.

## Parametric CAD

See [Parametric modeling](parametric.md) for runnable examples, recomputation,
sketches, persistent face/edge references, assemblies, and their limits.

## Shape upgrade

`ShapeScope.shapeUpgrade()` exposes these shape-level OCCT ShapeUpgrade modes:

- `continuity`: divide low-continuity geometry;
- `angle`: limit angular spans on revolution-like surfaces;
- `area`: divide faces by maximum area, approximate part count, or fixed U/V counts;
- `closedFaces` and `closedEdges`: open periodic topology;
- `convertToBezier`: convert selected 2D/3D curve and surface families;
- `removeInternalWires`: remove holes below a caller-specified area; and
- `removeLocations`: bake selected topology locations into geometry.

Divide and conversion modes accept precision bounds, surface segmentation, and the applicable edge mode (`0` free, `1` shared, `2` all). These operations may change topology and do not provide persistent topology history.

## Buffers and mesh boundaries

- Large BSpline pole arrays can use `Float64Array` in packed `f64x3` order.
- `tessellate()` returns face-isolated `Float32Array` positions and normals, `Uint32Array` indices and groups, and optional UVs.
- `triangulationData()` reads an existing face mesh without retessellating. `validateTriangulation()` reports attribute and triangle issues.
- `replaceTriangulation()` copies the face, applies caller-supplied positions, indices, normals, and UVs, and returns the new face without modifying the input.
- `repairTriangulation()` copies the shape and rebuilds its face meshes with OCCT BRepMesh and generated normals.
- Binary imports accept `ArrayBuffer` and `SharedArrayBuffer`. `WorkerClient` transfers and detaches ordinary input buffers; shared inputs remain caller-owned and cross the worker boundary without cloning.
- `WorkerClient.requestShared()` creates a `SharedArrayBuffer` for every kernel output buffer and copies data from WASM linear memory into it. The shared buffers are not transferred. This still performs one copy; it is not zero-copy access to WASM memory.
- Ordinary export and tessellation buffers are copied out and released before their promises resolve.

## Exchange formats

See [File exchange](exchange.md) for import/export examples, document metadata,
buffers, companion resources, and format-specific limits.

## Errors, cancellation, and limits

Kernel operation failures are `KernelError` instances with a stable `code`.
Loading failures, TypeScript argument errors, engine state errors, and cancellation
reasons can use other error types. Do not assume every rejection is a `KernelError`.

Parsed operation failures normally include `details.operation`; exchange failures
also include `details.format`. Malformed frames and runtime errors may omit details.

Low-level requests accept a numeric timeout or `{ timeoutMs, signal, onProgress }`.
Progress callbacks receive `{ operation, fraction }`, with a fraction from 0 to 1.

| Event | WorkerClient behavior |
| --- | --- |
| Abort while queued | Remove only that request. |
| Abort an operation with cooperative support and shared buffers available | Set a cancellation flag and wait for a checkpoint; retain the Worker and existing handles. |
| Abort another active operation, or run without shared buffers | Terminate and rebuild the Worker, reject the old queue, and invalidate its handles. |
| Active request times out | Terminate and rebuild the Worker, reject the old queue, and invalidate its handles. |

`timeoutMs` starts when a request is sent to the Worker. It excludes queue wait and
Worker initialization. Supported cooperative operations and browser configuration are
described in [host support](hosts.md).

`DirectClient` and `SharedClient` synchronous calculations cannot be forcibly
interrupted by a timer on the same thread. If a completed result is rejected because
of a timeout, cancellation, or result processing failure, the transport releases
undelivered shape results. This does not undo arbitrary side effects or recover a
synchronous call that never returns.
