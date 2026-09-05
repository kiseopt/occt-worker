import assert from "node:assert/strict";
import test from "node:test";
import { SharedClient } from "../../dist/index.js";

test("shared Main exports and reimports STEP with optional OCCT resource files absent", async () => {
  const kernel = await SharedClient.create({
    baseUrl: new URL("../../artifacts/", import.meta.url),
    importFactory: async (url) => (await import(url)).default,
  });
  try {
    const scope = await kernel.beginScope();
    try {
      const box = await scope.makeBox([10, 20, 30]);
      const step = await kernel.exportSTEP(box, { timestamp: "2026-01-01T00:00:00" });
      assert.match(new TextDecoder().decode(step), /^ISO-10303-21;/);
      const restored = await scope.importSTEP(step);
      assert.equal(restored.rootCount, 1);
      assert.deepEqual(await kernel.bbox(restored.shape), await kernel.bbox(box));
      assert.ok(Math.abs((await kernel.massProps(restored.shape)).mass - 6000) < 1e-6);
    } finally {
      await scope.end();
    }
    const stats = await kernel.stats();
    assert.equal(stats.liveShapeHandles, 0);
    assert.equal(stats.liveBufferBytes, 0);
  } finally {
    kernel.close();
  }
});
