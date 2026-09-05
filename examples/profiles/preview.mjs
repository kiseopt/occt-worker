import { createProfileClient } from "../../dist/index.js";
import { readFixture, snapshot, workerOptions } from "./host.mjs";

export async function runPreview({ data, host } = {}) {
  const step = data ?? await readFixture();
  const kernel = await createProfileClient("preview", workerOptions(host));
  try {
    const scope = await kernel.beginScope();
    let result;
    try {
      const imported = await scope.importSTEP(step);
      result = {
        ...await snapshot(kernel, imported.shape),
        step: await kernel.exportSTEP(imported.shape),
        roots: imported.rootCount,
      };
    } finally {
      await scope.end();
    }
    return { ...result, runtime: "preview", stats: await kernel.stats() };
  } finally {
    kernel.close();
  }
}
