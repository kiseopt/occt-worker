import { readFile, mkdir, writeFile } from "node:fs/promises";
import { DirectClient } from "../dist/index.js";

const kernel = await DirectClient.create(await readFile(new URL("../wasm/occt-worker.wasm", import.meta.url)));
const scope = await kernel.beginScope();
try {
  const plate = await scope.makeBox([100, 60, 8]);
  const tools = [];
  for (const x of [12, 88]) {
    for (const y of [12, 48]) tools.push(await scope.makeCylinder(5, 10, { origin: [x, y, -1] }));
  }
  const cut = await scope.booleanCut(plate, tools);
  const step = await kernel.exportSTEP(cut.shape, { timestamp: "2026-01-01T00:00:00" });
  const text = new TextDecoder().decode(step).replace(/[ \t]+$/gm, "");
  await mkdir(new URL("../examples/fixtures/", import.meta.url), { recursive: true });
  await writeFile(new URL("../examples/fixtures/mounting-plate.step", import.meta.url), text);
  console.log(`mounting-plate.step: ${Buffer.byteLength(text)} bytes`);
} finally {
  await scope.end();
}
