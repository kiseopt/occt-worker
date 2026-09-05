# Workflow selection

[中文](workflows.zh-CN.md) | [Documentation](README.md) | [Runnable examples](../examples/README.md)

Choose a runtime from all the operations a workflow needs. A modeling Profile
may be sufficient for creating and displaying a part, while importing the source
STEP file adds an exchange requirement.

## Common combinations

| Workflow | Starting choice | Reason |
| --- | --- | --- |
| Open STEP/BREP and display a shape | `preview` | Contains shape exchange, topology queries, and tessellation. |
| Construct geometry, perform booleans, and display it | `mesh` | Contains core modeling and tessellation. |
| Calculate geometry without display or general file exchange | `core-modeling` | Contains construction, booleans, analysis, and repair. |
| Convert supported CAD and mesh file formats | `exchange` | Contains shape, document, and mesh file exchange. Format-specific limits still apply. |
| Import STEP, edit geometry, display, and export STEP | Complete standalone kernel or `full-profile` | One instance contains every required operation and owns all shapes. |
| Perform that workflow with operation modules loaded on demand | `SharedClient` | Main and loaded Sides share shapes; Sides stay loaded until the instance is discarded. |
| Perform that workflow with independent Profile Workers | `GeometryEngine` with `exchange` and `mesh` | The engine routes operations and copies required shapes between the two instances. |
| Keep a viewer or an editor active one at a time | `SingleRuntimeSession` with the relevant Profile factories | Switching closes the previous instance; reimport or recompute geometry after switching. |

`mesh` contains `core-modeling`; `modeling-viewer` is its alias. `preview` and
`exchange` select other combinations of operations. The exact membership is in the
[Profile table](profile-capabilities.generated.md); file behavior is in
[File exchange](exchange.md).

## Import, edit, display, export

The [runnable workflow](../examples/profiles/workflow.mjs) starts from the bundled
100 x 60 x 8 mm [STEP plate](../examples/fixtures/mounting-plate.step), which already
has four mounting holes. It adds a center bore and returns the resulting mesh and
STEP bytes. All shapes and runtimes are released before it returns.

| Stage | API call | Complete kernel | `exchange + mesh` |
| --- | --- | --- | --- |
| Import the plate | `scope.importSTEP()` | Same instance | `exchange` |
| Construct the cutter | `scope.makeCylinder()` | Same instance | `mesh` |
| Cut the bore | `scope.booleanCut()` | Same instance | Copies the imported plate into `mesh`, then cuts it |
| Generate display data | `kernel.tessellate()` and `tessellateEdges()` | Same instance | `mesh` |
| Export the result | `kernel.exportSTEP()` | Same instance | Copies the edited shape into `exchange`, then exports it |

With the [example server](../examples/README.md) running, call both paths:

```js
const { runWorkflow } = await import("/examples/profiles/workflow.mjs");
const profiles = await runWorkflow({ mode: "profiles", radius: 7 });
const full = await runWorkflow({ mode: "full", radius: 7 });
console.log(profiles.volume, full.volume, profiles.bounds);
```

The example registers the official `exchange` and `mesh` factories and wraps the
engine with `EngineCompatClient`, so the modeling code uses the same scoped API in
both modes. A single `mesh` Profile cannot import or export STEP. The Profile choice
does not change the requested geometry or its tolerance.

## Cost of combining Profiles

For this model, the isolated path copies geometry twice: the imported plate moves
to the modeling instance, then the edited result is copied back for export.
Each transfer serializes BREP, checks its envelope, and reconstructs OCCT objects
in the destination. The source remains alive until released.

Two Profile Workers can therefore retain two kernels, source shapes, copied
shapes, and temporary transfer bytes at the same time. Their combined download
can also exceed a complete kernel. Compare the generated
[download sizes](artifact-sizes.generated.md), then measure startup, memory, and
editing latency with representative models on the target device.

Shared Main/Side avoids these cross-instance copies. Its Main download includes
OCCT dependencies, and loaded Sides remain resident. Use the same size table to
compare Main plus the Sides actually needed, including its JavaScript glue.

If the application always needs all workflow stages together, a complete kernel
keeps loading and shape ownership straightforward. Separate Profiles are useful
when the application needs independent runtimes or uses distinct subsets in
different workflows. See [Architecture](architecture.md) for ownership and switching.

## Validation and limits

`npm run test:examples` runs both workflow modes, checks their volume and bounds,
reimports the exported STEP through `preview`, and verifies cleanup in the minimal
examples. It also checks viewer downloads and error recovery.

The example exchanges geometry only. Applications that need assembly hierarchy,
names, colors, or other metadata should use document APIs and explicitly preserve
that metadata through their editing workflow. The cutter location is fixed for the
bundled plate; adjust it for another source model.
