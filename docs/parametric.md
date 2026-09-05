# Parametric modeling

[中文](parametric.zh-CN.md) | [Documentation](README.md) | [API](api.md)

`ParametricModel` manages parameters and modeling steps in TypeScript and calls the
kernel through a client. That client must support the operations used by the model.
`DirectClient`, `WorkerClient`, `SharedClient`, and an `EngineCompatClient` wrapping
a `GeometryEngine` provide that interface.

## Change a parameter and recompute

After installing the package, run this as a Node.js ES module:

```js
import { readFile } from "node:fs/promises";
import { DirectClient, ParametricModel } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const model = new ParametricModel(kernel, {
  parameters: { width: 10, depth: "width * 2" },
  features: [{ id: "base", type: "box", size: ["width", "depth", 3] }],
});

try {
  await model.recompute();
  console.log(await kernel.bbox(model.getShape("base")));
  model.setParameter("width", 15);
  await model.recompute();
  console.log(await kernel.bbox(model.getShape("base")));
} finally {
  await model.dispose();
}
```

The bounds are approximately 10 x 20 x 3, then 15 x 30 x 3.
A successful recompute replaces the old scope, invalidating its previous shape handles.
Call `getShape()` again to obtain the current shape. The model owns its computed
shapes; end its lifetime with `model.dispose()`.

Serialization stores parameters and modeling steps, not live kernel handles. Recompute
after restoring a model with the current client. The feature definition is not sent
to WASM as a single protocol request.

## Feature graph and serialization

`ParametricModel` adds a serializable feature layer over any `BaseClient`:

- expressions support named parameters and arithmetic without `eval`;
- feature dependencies are topologically ordered, and cycles are rejected;
- `recompute()` builds in a fresh scope and publishes results atomically;
- concurrent recomputes and disposal are serialized;
- serialized output uses `schemaVersion: 1`; `fromJSON()` migrates the original unversioned representation and rejects unknown future versions; and
- features can be marked `suppressed`; `getFeatureDiagnostics()` reports `ok`, `suppressed`, or `failed` for the last recompute.

## Persistent subshape references

Optional serializable `subshapeReferences` name a feature face or edge:

- `initialIndex` captures a persistent signature on the first successful recompute. Later recomputes ignore that index and uniquely match the geometry family plus parent-normalized subshape bounds.
- `source: "id"` follows an earlier reference through the unique feature-history path to the target feature. Booleans, cylindrical holes, defeaturing, extrusion, revolution, loft, pipe and pipe-shell sweeps, fillet, chamfer, sewing, shape repair, same-domain unification, and transforms contribute their available OCCT histories automatically.
- Pipe-shell auxiliary-spine topology is explicitly unmapped because OCCT does not expose its history. Deleted or unmapped sources become `missing`; one-to-many mappings become `ambiguous`.
- `disambiguation: "initialIndex"` selects by the original zero-based topology order when a symmetric equal-signature candidate set is intentional. Strict ambiguity remains the default.
- `allowGeometryReplacement: true` permits a deliberate curve- or surface-family replacement when the normalized boundary remains unique. Without this opt-in, a family change remains `missing`.
- Fillet, chamfer, hollow, draft, local prism/revolution, and defeature selection fields accept `{ reference: "id" }`. The resolved reference must belong to the feature input and have the required topology type.
- A missing or ambiguous reference fails the downstream feature without publishing a partial recompute.
- `getSubshapeReference()` returns the current scope-owned handle. `getSubshapeReferenceDiagnostics()` reports `resolved`, `missing`, or `ambiguous` plus candidate indices. `resolvePersistentSubshape(source, historyChain)` remains available for explicit history composition.

Signature matching is stable for dimension and uniform topology changes that preserve normalized placement. It is not a universal B-Rep naming algorithm for operations without OCCT history; initial-index disambiguation assumes stable topology order, and geometry replacement requires unique bounds.

## Feature definitions and assemblies

- Primitive feature definitions include box, cylinder, sphere, cone, torus, and wedge. Profile features include polygon and face.
- Modeling features include extrusion, revolution, loft, pipe and pipe-shell sweeps, fillet, chamfer, hollow, offsets, draft, local prism, cylindrical holes, defeaturing, translation, rotation, scale, mirror, general affine transforms, and boolean cut/fuse/common.
- An optional serializable `document` defines indexed part and assembly nodes. Repeated part nodes reference one feature as component instances and carry parameter-driven transforms, product names, RGBA colors, layers, visibility, physical and PBR materials, and validation properties.
- After `recompute()`, `toSTEPDocumentDefinition()` resolves feature IDs and transform expressions into the document definition accepted by `exportSTEPDocument()` and `exportXCAF()`.

## Freeform geometry and sketches

Parametric `bezierCurve`, `bsplineCurve`, `bezierSurface`, and `bsplineSurface` features serialize freeform control geometry and resolve expressions in every pole coordinate. Rational weights, BSpline degrees, knots, multiplicities, periodic flags, and construction tolerances are supported where the corresponding `ShapeScope` constructor supports them.

- `solveSketch()` accepts serializable 2D line, circle, arc, and BSpline entities. Geometric constraints are `coincident`, `fixed`, `horizontal`, `vertical`, `parallel`, `perpendicular`, `tangent`, `concentric`, `symmetry`, `equalLength`, and `equalRadius`; dimensional constraints are `distance`, `length`, and `radius`.
- Results include convergence, residual, iterations, degrees of freedom, and per-constraint residual diagnostics.
- Tangency applies to line, circle, and arc pairs. BSpline endpoints can participate in point-reference constraints, but BSpline tangency is outside this bounded solver. Unknown constraints and unsupported entity combinations are rejected.
- Construction entities participate in solving but are omitted from output. A parametric `sketch` resolves dimensional expressions and places the result on an arbitrary 3D plane.
- Without `profiles`, a sketch publishes one wire. Ordered profiles publish a compound and stable `sketchId.profileId` wire references suitable for `face.outer` and `face.holes`.

The parametric feature graph also supports sewing, shape repair, same-domain unification, section, and split operations.
