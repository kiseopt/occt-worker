import { EngineCompatClient, GeometryEngine, RUNTIME_CONFIG, createWorkerProfileRuntime, WorkerClient } from "../../dist/index.js";
import { holeRadius, readFixture, snapshot, workerOptions } from "./host.mjs";

export async function runWorkflow({ data, radius = 6, mode = "profiles", host, onStage = () => {} } = {}) {
  radius = holeRadius(radius);
  if (!["profiles", "full"].includes(mode)) throw new TypeError("Unknown workflow mode");
  const input = data ?? await readFixture();
  const options = workerOptions(host);
  let kernel;
  let engine;
  if (mode === "profiles") {
    engine = new GeometryEngine();
    for (const profile of ["exchange", "mesh"]) {
      engine.registerProfile(profile, RUNTIME_CONFIG.profiles[profile].artifact.buildFamily,
        createWorkerProfileRuntime({ ...options, profile }));
    }
    kernel = new EngineCompatClient(engine);
  } else {
    const response = await fetch(new URL("../../wasm/occt-worker.wasm", import.meta.url));
    if (!response.ok) throw new Error(`Kernel download failed: ${response.status}`);
    kernel = await WorkerClient.create(options.createWorker, await response.arrayBuffer());
  }
  try {
    const scope = await kernel.beginScope();
    let result;
    try {
      onStage("import");
      const imported = await scope.importSTEP(input);
      onStage("model");
      const tool = await scope.makeCylinder(radius, 10, { origin: [50, 30, -1] });
      const cut = await scope.booleanCut(imported.shape, [tool]);
      onStage("mesh");
      const view = await snapshot(kernel, cut.shape);
      const volume = (await kernel.massProps(cut.shape)).mass;
      onStage("export");
      result = { ...view, volume, step: await kernel.exportSTEP(cut.shape), profiles: engine?.stats().startedProfiles };
    } finally {
      await scope.end();
    }
    return { ...result, runtime: mode === "profiles" ? "exchange + mesh" : "Standalone Worker" };
  } finally {
    await kernel.close();
  }
}
