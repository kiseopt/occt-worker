import { createProfileClient } from "../../dist/index.js";
import { holeRadius, snapshot, workerOptions } from "./host.mjs";

export async function runMesh({ radius = 6, host } = {}) {
  radius = holeRadius(radius);
  const kernel = await createProfileClient("mesh", workerOptions(host));
  try {
    const scope = await kernel.beginScope();
    let result;
    try {
      const base = await scope.makeBox([100, 60, 8]);
      const wall = await scope.makeBox([100, 8, 55], [0, 52, 0]);
      const bracket = await scope.booleanFuse(base, [wall]);
      const tools = [];
      for (const x of [20, 80]) {
        tools.push(await scope.makeCylinder(radius, 10, { origin: [x, 22, -1] }));
        tools.push(await scope.makeCylinder(radius, 10, { origin: [x, 51, 35], direction: [0, 1, 0] }));
      }
      const cut = await scope.booleanCut(bracket.shape, tools);
      result = { ...await snapshot(kernel, cut.shape), volume: (await kernel.massProps(cut.shape)).mass };
    } finally {
      await scope.end();
    }
    return { ...result, runtime: "mesh", stats: await kernel.stats() };
  } finally {
    kernel.close();
  }
}
