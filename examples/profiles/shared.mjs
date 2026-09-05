import { RUNTIME_CONFIG, SharedClient } from "../../dist/index.js";
import { holeRadius, snapshot } from "./host.mjs";

// In the viewer this function runs inside a disposable Worker.
export async function runShared({ radius = 6, options = {} } = {}) {
  radius = holeRadius(radius);
  const kernel = await SharedClient.create({
    baseUrl: new URL("../../artifacts/", import.meta.url),
    importFactory: async (url) => (await import(url)).default,
    ...options,
  });
  try {
    const scope = await kernel.beginScope();
    let result;
    try {
      const flange = await scope.makeCylinder(32, 8);
      const hub = await scope.makeCylinder(17, 26, { origin: [0, 0, 8] });
      const joined = await scope.booleanFuse(flange, [hub]);
      const tools = [await scope.makeCylinder(radius, 36, { origin: [0, 0, -1] })];
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        tools.push(await scope.makeCylinder(3.5, 10, { origin: [25 * Math.cos(angle), 25 * Math.sin(angle), -1] }));
      }
      const cut = await scope.booleanCut(joined.shape, tools);
      result = { ...await snapshot(kernel, cut.shape), step: await kernel.exportSTEP(cut.shape) };
    } finally {
      await scope.end();
    }
    const actual = await kernel.request("capabilities", {});
    const loadedSides = [...new Set(actual.ops.map((op) => RUNTIME_CONFIG.shared.operationSides[op]).filter(Boolean))];
    return { ...result, runtime: "Shared Main/Side", loadedSides, stats: await kernel.stats() };
  } finally {
    kernel.close();
  }
}
