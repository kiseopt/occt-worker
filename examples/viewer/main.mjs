import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import "./icons.mjs";
const $ = (id) => document.getElementById(id);
const names = { mesh: "Mounting bracket", preview: "STEP mounting plate", shared: "Flanged hub", workflow: "STEP plate with new bore" };
const runtimes = { mesh: "mesh", preview: "preview", shared: "Shared Main/Side", workflow: "exchange + mesh" };
const canvas = $("canvas");
const viewport = $("viewport");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
} catch (error) {
  $("loading").hidden = true;
  $("error").hidden = false;
  $("error").textContent = `3D rendering unavailable: ${error.message}`;
  document.documentElement.dataset.state = "error";
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0xedf1f3);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 10000);
camera.up.set(0, 0, 1);
camera.position.set(140, -180, 140);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.autoRotateSpeed = 1.2;
scene.add(new THREE.HemisphereLight(0xffffff, 0x77858c, 2.3));
const key = new THREE.DirectionalLight(0xffffff, 3.5);
key.position.set(80, -100, 150);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 1.6);
fill.position.set(-70, 70, 50);
scene.add(fill);
const ground = new THREE.GridHelper(200, 20, 0xa6b4bc, 0xd7dfe3);
ground.rotation.x = Math.PI / 2;
scene.add(ground);
const group = new THREE.Group();
scene.add(group);
const material = new THREE.MeshStandardMaterial({ color: 0x358d83, roughness: 0.38, metalness: 0.23, side: THREE.DoubleSide });
const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x24483f, transparent: true, opacity: 0.65 });
const selectedMaterial = new THREE.MeshBasicMaterial({ color: 0xe5b747, transparent: true, opacity: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
let model;
let lines;
let highlight;
let result;
let inputFile;
let activeWorker;
let sequence = 0;
let timeout;
let radius = 60;
let animation;

function clearSelection() {
  if (highlight) { group.remove(highlight); highlight.geometry.dispose(); highlight = undefined; }
  $("selection").textContent = "No face selected";
}

function clearModel() {
  clearSelection();
  for (const object of [model, lines]) {
    if (object) { group.remove(object); object.geometry.dispose(); }
  }
  model = lines = result = undefined;
  for (const id of ["triangles", "faces", "dimensions", "duration"]) $(id).textContent = "-";
  $("download").disabled = true;
}

function fit(direction) {
  const axis = direction ?? camera.position.clone().sub(controls.target).normalize();
  const vertical = THREE.MathUtils.degToRad(camera.fov) / 2;
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  const distance = radius / Math.sin(Math.min(vertical, horizontal)) * 1.18;
  controls.target.set(0, 0, 0);
  camera.position.copy(axis.clone().normalize().multiplyScalar(distance));
  camera.near = Math.max(radius / 1000, 0.01);
  camera.far = radius * 100;
  camera.updateProjectionMatrix();
  controls.minDistance = radius * 0.2;
  controls.maxDistance = radius * 20;
  controls.update();
}

function resize() {
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  if (model) fit();
}
const observer = new ResizeObserver(resize);
observer.observe(viewport);
resize();

function showModel(value) {
  clearModel();
  result = value;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(value.mesh.positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(value.mesh.normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(value.mesh.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  radius = Math.max(geometry.boundingSphere.radius, 1);
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  group.position.copy(center).negate();
  model = new THREE.Mesh(geometry, material);
  group.add(model);

  // Each OCCT edge is a polyline; connect only consecutive vertices within its group.
  const segments = [];
  const positions = value.edges.positions;
  for (let i = 0; i < value.edges.edgeGroups.length; i += 3) {
    const start = value.edges.edgeGroups[i + 1];
    const count = value.edges.edgeGroups[i + 2];
    for (let j = start; j < start + count - 1; j++) {
      for (const vertex of [j, j + 1]) segments.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
    }
  }
  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
  lines = new THREE.LineSegments(edgeGeometry, edgeMaterial);
  lines.visible = $("edges").checked;
  group.add(lines);
  ground.position.z = geometry.boundingBox.min.z - center.z - radius * 0.003;
  ground.scale.setScalar(radius / 60);
  $("triangles").textContent = (value.mesh.indices.length / 3).toLocaleString("en-US");
  $("faces").textContent = (value.mesh.faceGroups.length / 3).toLocaleString("en-US");
  const dimensions = value.bounds.max.map((maximum, i) => maximum - value.bounds.min[i]);
  $("dimensions").textContent = dimensions.map((size) => size.toFixed(1)).join(" x ");
  $("duration").textContent = `${(value.elapsedMs / 1000).toFixed(2)} s`;
  $("runtime").textContent = value.runtime;
  $("format").querySelector('[value="step"]').disabled = !value.step;
  if (!value.step) $("format").value = "stl";
  $("download").disabled = false;
  fit(new THREE.Vector3(1.15, -1.65, 1.2));
}

function stop() {
  sequence++;
  clearTimeout(timeout);
  activeWorker?.terminate();
  activeWorker = undefined;
  $("cancel").disabled = true;
  $("loading").hidden = true;
}

function fail(message) {
  stop();
  $("error").textContent = message;
  $("error").hidden = false;
  $("status").textContent = "Failed";
  document.documentElement.dataset.state = "error";
}

function run() {
  if (!$("parameters").hidden && !$("radius").reportValidity()) return;
  stop();
  clearModel();
  const example = $("example").value;
  $("error").hidden = true;
  $("loading").hidden = false;
  $("loading-text").textContent = "Building model";
  $("cancel").disabled = false;
  $("model-name").textContent = inputFile && example === "preview" ? inputFile.name : names[example];
  $("source").href = `../profiles/${example}.mjs`;
  $("status").textContent = "Building";
  document.documentElement.dataset.state = "running";
  let worker;
  try {
    worker = new Worker(new URL("./job.mjs", import.meta.url), { type: "module" });
  } catch (error) {
    fail(error.message);
    return;
  }
  activeWorker = worker;
  timeout = setTimeout(() => { if (activeWorker === worker) fail("Calculation timed out after 90 seconds."); }, 90000);
  worker.onmessage = ({ data }) => {
    if (activeWorker !== worker) return;
    if (data.type === "stage") {
      const stages = { import: "Importing STEP", model: "Cutting bore", mesh: "Generating mesh", export: "Exporting STEP" };
      $("loading-text").textContent = stages[data.stage] ?? "Building model";
      return;
    }
    if (data.type === "error") { fail(data.message); return; }
    try {
      showModel(data.result);
      stop();
      $("status").textContent = "Ready";
      document.documentElement.dataset.state = "ready";
    } catch (error) { fail(error.message); }
  };
  worker.onerror = (event) => { if (activeWorker === worker) fail(event.message || "Model Worker failed"); };
  worker.onmessageerror = () => { if (activeWorker === worker) fail("Cannot read model Worker response"); };
  worker.postMessage({ example, options: {
    radius: Number($("radius").value),
    mode: document.querySelector('input[name="execution"]:checked').value,
    ...(inputFile && example === "preview" ? { data: inputFile.data } : {}),
  } });
}

function updateExample() {
  const example = $("example").value;
  $("parameters").hidden = example === "preview";
  $("workflow-mode").hidden = example !== "workflow";
  $("runtime").textContent = example === "workflow" && document.querySelector('input[name="execution"]:checked').value === "full" ? "Standalone Worker" : runtimes[example];
  $("filename").hidden = !inputFile || example !== "preview";
  run();
}
$("example").addEventListener("change", () => { inputFile = undefined; updateExample(); });
$("rebuild").addEventListener("click", run);
$("cancel").addEventListener("click", () => { stop(); $("status").textContent = "Canceled"; document.documentElement.dataset.state = "canceled"; });
document.querySelectorAll('input[name="execution"]').forEach((input) => input.addEventListener("change", updateExample));
document.querySelectorAll('input[name="display"]').forEach((input) => input.addEventListener("change", () => { material.wireframe = input.value === "wireframe" && input.checked; }));
$("edges").addEventListener("change", () => { if (lines) lines.visible = $("edges").checked; });
$("grid").addEventListener("change", () => { ground.visible = $("grid").checked; });
$("rotate").addEventListener("change", () => { controls.autoRotate = $("rotate").checked; });
document.querySelectorAll(".swatch").forEach((button) => button.addEventListener("click", () => {
  material.color.set(button.dataset.color);
  document.querySelectorAll(".swatch").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
}));
$("fit").addEventListener("click", () => fit());
$("iso").addEventListener("click", () => fit(new THREE.Vector3(1.15, -1.65, 1.2)));
$("top").addEventListener("click", () => fit(new THREE.Vector3(0, -0.0001, 1)));
$("open").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  if (!file) return;
  stop();
  const request = sequence;
  try {
    const data = await file.arrayBuffer();
    if (request !== sequence) return;
    inputFile = { name: file.name, data };
    $("filename").textContent = file.name;
    $("example").value = "preview";
    updateExample();
  } catch (error) { if (request === sequence) fail(error.message); }
  finally { $("file").value = ""; }
});
$("download").addEventListener("click", () => {
  if (!result || !model) return;
  try {
    const format = $("format").value;
    const data = format === "step" ? result.step : new STLExporter().parse(new THREE.Mesh(model.geometry, material), { binary: true });
    if (!data) throw new Error("No STEP solid is available for this model");
    const url = URL.createObjectURL(new Blob([data], { type: format === "step" ? "application/step" : "model/stl" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${$("example").value}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { $("error").hidden = false; $("error").textContent = error.message; }
});

const raycaster = new THREE.Raycaster();
let pointerDown;
canvas.addEventListener("pointerdown", (event) => { pointerDown = [event.clientX, event.clientY]; });
canvas.addEventListener("pointerup", (event) => {
  if (!model || !pointerDown || Math.hypot(event.clientX - pointerDown[0], event.clientY - pointerDown[1]) > 5) return;
  const rect = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
  const hit = raycaster.intersectObject(model)[0];
  clearSelection();
  if (!hit) return;
  const index = hit.faceIndex * 3;
  for (let i = 0; i < result.mesh.faceGroups.length; i += 3) {
    const [face, start, count] = result.mesh.faceGroups.subarray(i, i + 3);
    if (index < start || index >= start + count) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", model.geometry.getAttribute("position").clone());
    geometry.setIndex(new THREE.BufferAttribute(result.mesh.indices.slice(start, start + count), 1));
    highlight = new THREE.Mesh(geometry, selectedMaterial);
    group.add(highlight);
    $("selection").textContent = `Face ${face}`;
    break;
  }
});
canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); fail("3D context lost. Reload the page to restore rendering."); });
function render() {
  animation = requestAnimationFrame(render);
  controls.update();
  renderer.render(scene, camera);
}
render();
run();
window.addEventListener("pagehide", () => {
  stop();
  cancelAnimationFrame(animation);
  observer.disconnect();
  clearModel();
  controls.dispose();
  ground.geometry.dispose();
  ground.material.dispose();
  material.dispose();
  edgeMaterial.dispose();
  selectedMaterial.dispose();
  renderer.dispose();
}, { once: true });
