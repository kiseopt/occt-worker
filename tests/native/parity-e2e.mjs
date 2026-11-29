import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { createNativeClient, WorkerClient } from '../../dist/index.js';
import { DllTransport } from './transport.mjs';

// Both transports execute these exact fixtures; there are no recorded geometry responses.
const fixtures = [
  ['extrusion', async scope => {
    const wire=await scope.makePolygon([[0,0,0],[10,0,0],[10,8,0],[0,8,0]]);
    return {shape:await scope.extrude(await scope.makeFace(wire),[0,0,4])};
  }],
  ['boolean-chamfer', async scope => {
    const box=await scope.makeBox([10,10,10]);
    const cut=await scope.booleanCut(box,[await scope.makeBox([4,4,12],[3,3,-1])]);
    return {shape:await scope.chamfer(cut.shape,[0],0.25)};
  }],
  ['native-history', async (scope,client) => {
    const box=await scope.makeBox([4,4,4]), tool=await scope.makeBox([4,4,4],[2,0,0]);
    const result=await scope.booleanCut(box,[tool],{includeHistory:true});
    assert(result.history.generated.length+result.history.modified.length>0);
    const counts=await client.topologyCounts(result.shape);
    for(const group of ['retained','modified','generated']) for(const entry of result.history[group]) {
      for(const target of Array.isArray(entry.to)?entry.to:[entry.to]) assert(target.index>=0 && target.index<counts[target.type]);
    }
    return {...result,semantic:await client.classifyPoint(result.shape,[1,1,1])};
  }],
  ['step-roundtrip', async (scope,client) => {
    const shape=await scope.makeBox([3,5,7],[2,-1,4]);
    const bytes=await client.exportSTEP(shape); assert(bytes instanceof ArrayBuffer && bytes.byteLength>100);
    const imported=await scope.importSTEP(bytes);
    return {shape:imported.shape,original:await measure(client,shape),stepBytes:bytes.byteLength};
  }],
  ['sphere', async scope => ({shape:await scope.makeSphere(3,{origin:[2,3,4]})})],
];
function near(a,b,path='') {
  if(typeof a==='number') {assert(Number.isFinite(a)&&Number.isFinite(b));assert(Math.abs(a-b)<=1e-5,`${path}: ${a} != ${b}`);return Math.abs(a-b);}
  assert.deepEqual(Object.keys(a),Object.keys(b),path);
  return Math.max(0,...Object.keys(a).map(key=>near(a[key],b[key],`${path}.${key}`)));
}
async function measure(client,shape) {
  const bbox=await client.bbox(shape),massProps=await client.massProps(shape),valid=await client.isValid(shape),topology=await client.topologyCounts(shape);
  assert.equal(valid,true);
  const mesh=await client.tessellate(shape),edges=await client.tessellateEdges(shape);
  assert(mesh.positions instanceof Float32Array && mesh.indices instanceof Uint32Array);
  assert(mesh.positions.length>0 && mesh.positions.length%3===0 && mesh.indices.length>0 && mesh.indices.length%3===0);
  assert.equal(mesh.normals.length,mesh.positions.length);
  assert(mesh.positions.every(Number.isFinite) && mesh.normals.every(Number.isFinite));
  assert(mesh.indices.every(index=>index<mesh.positions.length/3));
  assert(edges.positions.length>0 && edges.positions.every(Number.isFinite));
  return {bbox,massProps,valid,topology,mesh:{vertices:mesh.positions.length/3,triangles:mesh.indices.length/3,maxIndex:Math.max(...mesh.indices),indicesValid:true},edgeVertices:edges.positions.length/3};
}
async function rejectedCode(action) {try {await action();assert.fail('Expected rejection');}catch(error){assert.equal(typeof error.code,'string');return error.code;}}
async function run(client) {
  const result={capabilities:await client.initialize(),fixtures:[],errors:{}};
  for(const [name,build] of fixtures) {
    const scope=await client.beginScope();
    try {
      const built=await build(scope,client),metrics=await measure(client,built.shape);
      if(built.original) {near(built.original.bbox,metrics.bbox);near(built.original.massProps,metrics.massProps);assert.deepEqual(built.original.topology,metrics.topology);}
      result.fixtures.push({name,...metrics,...(built.history?{history:built.history,semantic:built.semantic}:{}),...(built.original?{original:built.original,stepBytes:built.stepBytes}:{})});
    } finally {await scope.end();}
  }
  const scope=await client.beginScope();
  try {
    const box=await scope.makeBox([1,1,1]);await client.release(box);
    result.errors.invalidHandle=await rejectedCode(()=>client.bbox(box));
    result.errors.corruptSTEP=await rejectedCode(()=>scope.importSTEP(new TextEncoder().encode('broken STEP').buffer));
    result.errors.invalidDimensions=await rejectedCode(()=>scope.makeBox([-1,2,3]));
    result.errors.unknownOperation=await rejectedCode(()=>client.requestUnsafe('noSuchOperation',{}));
  } finally {await scope.end();}
  await client.releaseAll();result.stats=await client.stats();
  assert.equal(result.stats.liveShapeHandles,0);assert.equal(result.stats.liveBufferBytes,0);return result;
}
const output=process.env.PARITY_REPORT ?? 'build/route2-evidence/step6-parity.json';
const evidence={command:process.argv.join(' '),library:process.argv[2]??process.env.OCCT_NATIVE_LIBRARY,passed:false};
let native,wasm,transport,worker;
try {
  transport=new DllTransport(evidence.library);native=await createNativeClient(transport);
  const bytes=await readFile(new URL('../../wasm/occt-worker.wasm',import.meta.url));
  wasm=await WorkerClient.create(()=>{
    worker=new Worker(new URL('../ts/node-worker.mjs',import.meta.url));
    return {postMessage:(message,transfer)=>worker.postMessage(message,transfer),terminate:()=>{void worker.terminate();},addEventListener:(type,listener)=>worker.on(type==='message'?'message':'error',value=>listener(type==='message'?{data:value}:{error:value,message:value.message}))};
  },bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  evidence.wasm=await run(wasm);evidence.native=await run(native);
  assert.equal(evidence.wasm.capabilities.buildFlags.runtimeKind,'wasm');assert.equal(evidence.native.capabilities.buildFlags.runtimeKind,'native');
  evidence.comparisons=fixtures.map(([name],index)=>{
    const a=evidence.wasm.fixtures[index],b=evidence.native.fixtures[index];
    const bboxMaxDelta=near(a.bbox,b.bbox),massPropsMaxDelta=near(a.massProps,b.massProps);
    assert.deepEqual(a.topology,b.topology);assert.equal(a.valid,b.valid);
    if(a.history) {assert.deepEqual(a.history,b.history);assert.equal(a.semantic,b.semantic);}
    return {name,bboxMaxDelta,massPropsMaxDelta,valid:true,topologyEqual:true,meshIndicesValid:true,...(a.history?{historyEqual:true,semanticEqual:true}:{}),...(a.original?{stepRoundtrip:true}:{})};
  });
  assert.deepEqual(evidence.wasm.errors,evidence.native.errors);evidence.passed=true;
} catch(error) {evidence.failure=error.stack;throw error;}
finally {
  native?.close();wasm?.close();if(transport) {await transport.close();assert.equal(transport.process.exitCode,0);evidence.nativeHostExitCode=transport.process.exitCode;}
  if(worker) {await worker.terminate();evidence.workerTerminated=true;}
  await mkdir(new URL('../../build/route2-evidence/',import.meta.url),{recursive:true});await writeFile(output,JSON.stringify(evidence,null,2));
}
console.log(JSON.stringify({passed:evidence.passed,fixtures:evidence.comparisons,errors:evidence.native.errors,report:output},null,2));
