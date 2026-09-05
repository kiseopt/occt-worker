# File exchange

[中文](exchange.zh-CN.md) | [Documentation](README.md) | [API](api.md)

Import methods belong to `ShapeScope`; export methods belong to the client.
The kernel reads and writes bytes in memory. The application handles files, downloads,
and companion resources. The chosen Profile must include the required format.

## Export and reimport STEP

After installing the package, run this as a Node.js ES module. It writes `part.step`
in the current directory:

```js
import { readFile, writeFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const scope = await kernel.beginScope();

try {
  const box = await scope.makeBox([10, 20, 30]);
  const step = await kernel.exportSTEP(box);
  await writeFile("part.step", new Uint8Array(step));

  const imported = await scope.importSTEP(step);
  console.log(imported.rootCount, await kernel.bbox(imported.shape));
} finally {
  await scope.end();
}
```

`exportSTEP()` returns an `ArrayBuffer`. `importSTEP()` returns a combined `shape`,
individual root `shapes`, and `rootCount`. Imported shapes belong to the scope.

For assembly hierarchy, names, colors, and other metadata, use document methods such
as `importSTEPDocument()` and `exportSTEPDocument()`.

## Buffers and companion resources

Node.js `readFile()` returns a `Buffer`. Slice its actual byte range before passing
it to an import API so that unrelated pooled memory is not included:

```js
const file = await readFile("part.step");
const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const imported = await scope.importSTEP(data);
```

`WorkerClient` transfers ordinary input `ArrayBuffer` objects, detaching them when
sent. Pass `data.slice(0)` when you need to keep the original bytes. Shared buffers
are described in [host support](hosts.md).

Formats such as OBJ and glTF may reference other files. Supply those bytes through a
URI-to-`ArrayBuffer` `resources` map and save companion files returned by an export.
The kernel does not fetch textures or material files from the network. The format
sections below describe what is preserved and which limits apply.

All exchange methods use memory streams.

## STEP and IGES shape exchange

- STEP and IGES accept `mm`, `cm`, `m`, `inch`, or `foot` as the model unit.
- STEP shape and document export accepts `schema: "AP203" | "AP214" | "AP242"`; the default is `AP242`. Export uses the caller's timestamp or the protocol default instead of reading the clock.
- `exportSTEP()` and `exportIGES()` accept one shape or an array of independent roots. Import returns `{ shape, shapes, rootCount }`: `shape` is OCCT's combined result, and `shapes` contains one scope-owned handle per transferred root.
- Shape-only IGES accepts `mode: "faces"` (the default) or `mode: "brep"`.
- `Matrix12` is the public transform type and uses the protocol's row-major 3x4 affine layout.

## XCAF documents

- `exportSTEPDocument()` and `ShapeScope.importSTEPDocument()` round-trip an indexed part/assembly tree. Nodes can carry local transforms, names, RGBA colors, layers, visibility, physical material metadata, validation properties, and scope-owned shapes.
- Material density must be non-negative. Omitted density metadata uses `kg/m^3` and `mass density`. Native XCAF retains every material field. STEP retains material name, description, density, and density name, but can omit `densityValueType`; it represents PBR visual material through presentation color only.
- Native `exportXCAF()` and `importXCAF()` preserve the complete public PBR field set in binary and Worker-generated XML. XCAF binary is required for node RGBA colors, subshape RGBA styles, colored SHUO paths, and third-party XmlXCAF input; XML export rejects those fields instead of silently reducing their color data.
- `subshapeStyles` selects a zero-based `face` or `edge` index using the same ordering as `getSubShape()`. Face styles map to XCAF surface colors, and edge styles map to curve colors. These are definition-level styles; per-occurrence overrides for repeated STEP instances require SHUO.
- Native XCAF `views` preserve named camera projection, directions, zoom/window, optional view-volume clipping, associated node indices, and clipping-plane labels with origin, normal, and capping state.
- Native XCAF `shuo` preserves component paths as node-index sequences from upper usage to next usage. Optional per-occurrence RGBA `color` requires binary persistence.
- Dimensions, datums, and geometric tolerances can include `presentation: { shape, name? }`. Import returns the annotation topology as a scope-owned `ShapeHandle`.
- Datum records preserve name, description, identification, optional semantic name, and the referenced part node. Geometric-tolerance records preserve type, value, optional value type, semantic name, linked `datumIndices`, `materialRequirement`, `zoneModifier`/`zoneModifierValue`, all public OCCT `modifiers`, and `maxValueModifier`.
- STEP transfer rejects links that it cannot preserve, and a STEP document containing GDT must have exactly one root. This API is a bounded metadata surface, not a general XCAF authoring API; the XML boundary is defined in the [protocol specification](protocol.md).
- `exportIGESDocument()` and `ShapeScope.importIGESDocument()` preserve rooted hierarchy, names, RGBA colors, layers, and occurrence transforms through the OCCT IGESCAF bridge. IGES document export rejects `gdt`, `datums`, `geometricTolerances`, `views`, and `shuo` because the format path cannot preserve them.

## STL, OBJ, PLY, and VRML

- `ShapeScope.importSTL(data)` returns a shape by default. With `{ includeMesh: true }`, it also returns indexed geometry, duplicated per-facet normals, and the ASCII `solidName` or exact binary 80-byte `binaryHeader`. `exportSTL()` accepts matching metadata and `encoding: "binary" | "ascii"`; shape export also accepts `relative`. STL does not preserve vertex sharing, UVs, materials, or hierarchy, and exported facet normals follow triangle winding.
- `ShapeScope.importOBJ(data)` returns a shape by default. With `{ includeDocument: true, resources }`, it also returns indexed geometry, corner normals and UVs, object/group/material/smoothing ranges, material-library references, and parsed MTL data. `exportOBJ(mesh, { materialLibrary })` returns OBJ data plus URI-to-`ArrayBuffer` companion resources. The shape-only overload remains available.
- `importPLY()` and `exportPLY()` support PLY 1.0 ASCII and both binary byte orders. The shape path retains vertex normals and common UV properties; `{ includeMesh: true }` also returns indexed geometry, u8 RGBA vertex colors, and ordered `comments`/`objectInfo`. Mesh export rejects invalid indices and degenerate triangles.
- `importVRML()` and `exportVRML()` support VRML 1/2. `{ includeMesh: true }` returns indexed geometry, normals, optional UVs, and opaque u8 RGBA colors. VRML stores RGB only, so mesh export rejects non-opaque alpha.

## glTF and GLB

- `importGLTF()` auto-detects glTF 2.0 JSON and GLB. It preserves float or normalized integer `NORMAL` and `TEXCOORD_0` data and resolves sparse accessors for positions, normals, UVs, indices, and morph targets.
- `{ includeDocument: true, resources }` preserves the source document, resolves buffers and images by exact URI, and returns active-scene mesh buffers plus primitive-instance ranges. `shape` is optional for a valid document without triangles. The document remains in glTF Y-up coordinates; returned mesh buffers and shapes use platform Z-up coordinates.
- `exportGLTF()` returns GLB by default. With `format: "gltf"`, shape export returns glTF JSON with an embedded buffer; tessellation export includes positions, normals, and UVs. The mesh-document overload accepts the imported `document`, resolved `buffers`, and `resources`; resolved source buffers are authoritative, and evaluated Z-up arrays are not re-encoded.
- JSON export preserves external buffer URIs as companion resources and regenerates data URIs. GLB export combines buffers into its BIN chunk and returns external images as companion resources. Standard scene nodes, instances, materials, textures, animations, skins, cameras, extensions, and extras remain in the source document.
- `animationIndex` and `animationTime` must be supplied together. Translation, rotation, scale, and weight channels support `STEP`, `LINEAR`, and `CUBICSPLINE`; out-of-range times clamp to an endpoint. Sampling validates references, layouts, counts, target paths, interpolation modes, and finite values before evaluation.
- Explicit `morphWeights` must match every imported primitive's target count and override sampled node weights, then static node weights, then mesh weights. Morph accessors can be sparse.
- Skinning supports four influences through `JOINTS_0`, `WEIGHTS_0`, joint world transforms, and optional inverse bind matrices. Joints can use unsigned-byte or unsigned-short components; weights can use float or normalized unsigned-byte/unsigned-short components. Imported normals are transformed with the skinned geometry.
- Sampling does not mutate the returned source `document`.
- The TypeScript import boundary decodes `KHR_draco_mesh_compression` and `EXT_meshopt_compression` with the pinned Draco and meshoptimizer runtimes before kernel import. Document import retains the original compressed JSON and buffers for round-trip export.

Browser applications importing compressed glTF must also resolve the `draco3dgltf`
and `meshoptimizer` package imports, through a bundler or import map. Serving only
the `occt-worker` static files is sufficient for the basic modeling example, but
does not supply these decoder dependencies.

## BREP and format probing

- BREP is cache data bound to the exact running WASM identity. Store that identity with the bytes and reject mismatches before `importBREP()`; the standalone, isolated, and shared identity rules are defined by the [protocol specification](protocol.md#exchange-and-cache).
- `probeFormat()` recognizes BREP, STEP, IGES, STL, OBJ, PLY, glTF/GLB, VRML, and native XCAF binary/XML. It reports text or binary encoding and whether STEP assembly or presentation metadata is present.
