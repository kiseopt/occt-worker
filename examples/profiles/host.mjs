export function workerOptions(overrides = {}) {
  return {
    baseUrl: new URL("../../artifacts/", import.meta.url),
    createWorker: () => new Worker(new URL("../../dist/worker-entry.js", import.meta.url), { type: "module" }),
    ...overrides,
  };
}

export async function readFixture() {
  const response = await fetch(new URL("../fixtures/mounting-plate.step", import.meta.url));
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  return response.arrayBuffer();
}

export async function snapshot(kernel, shape) {
  const mesh = await kernel.tessellate(shape, { linearDeflection: 0.15, angularDeflection: 0.3 });
  const edges = await kernel.tessellateEdges(shape, { linearDeflection: 0.15 });
  const bounds = await kernel.bbox(shape);
  return { mesh, edges, bounds };
}

export function holeRadius(value = 6) {
  if (!Number.isFinite(value) || value < 2 || value > 10) throw new RangeError("Hole radius must be between 2 and 10 mm");
  return value;
}
