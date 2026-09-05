import { runPreview } from "../profiles/preview.mjs";
import { runMesh } from "../profiles/mesh.mjs";
import { runShared } from "../profiles/shared.mjs";
import { runWorkflow } from "../profiles/workflow.mjs";

const examples = { preview: runPreview, mesh: runMesh, shared: runShared, workflow: runWorkflow };
self.onmessage = async ({ data: { example, options } }) => {
  try {
    if (!Object.hasOwn(examples, example)) throw new TypeError("Unknown example");
    const started = performance.now();
    const result = await examples[example]({ ...options, onStage: (stage) => self.postMessage({ type: "stage", stage }) });
    const buffers = new Set();
    for (const value of [...Object.values(result.mesh), ...Object.values(result.edges)]) buffers.add(value.buffer);
    if (result.step) buffers.add(result.step);
    self.postMessage({ type: "result", result: { ...result, elapsedMs: performance.now() - started } }, [...buffers]);
  } catch (error) {
    self.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
