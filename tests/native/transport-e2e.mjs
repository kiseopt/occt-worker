import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createNativeClient, ParametricModel } from '../../dist/index.js';
import { DllTransport } from './transport.mjs';

const evidence = { command: 'node tests/native/transport-e2e.mjs', checks: [] };
const transport = new DllTransport();
const responses=[];
transport.onMessage(message=>{if(message.type==='response') responses.push(message);});
const client = await createNativeClient(transport);
try {
  const scope = await client.beginScope();
  const box = await scope.makeBox([2,3,4]);
  const bbox = await client.bbox(box);
  for (let i=0;i<3;i++) {
    assert(Math.abs(bbox.min[i]) < 1e-5);
    assert(Math.abs(bbox.max[i]-[2,3,4][i]) < 1e-5);
  }
  evidence.bbox = bbox;
  const mesh = await client.tessellate(box);
  assert(mesh.positions instanceof Float32Array && mesh.positions.length > 0);
  assert(mesh.indices instanceof Uint32Array && mesh.indices.length > 0);
  assert.equal(mesh.positions.length, mesh.normals.length);
  assert.equal(mesh.indices.length % 3, 0);
  assert(mesh.indices.every(index=>index<mesh.positions.length/3));
  const edges = await client.tessellateEdges(box);
  assert(edges.positions.length > 0);
  const step = await client.exportSTEP(box);
  assert(step instanceof ArrayBuffer && step.byteLength > 100);
  const imported = await scope.importSTEP(step);
  evidence.importedBBox = await client.bbox(imported.shape);
  for(let i=0;i<3;i++) assert(Math.abs(evidence.importedBBox.max[i]-bbox.max[i]) < 1e-5);
  await assert.rejects(client.requestUnsafe('unknownNativeOperation', {}));
  const shapes=[];
  for(let i=0;i<64;i++) shapes.push(await scope.makeSphere(1,{origin:[3*(i%8),3*Math.floor(i/8),0]}));
  const compound=await scope.makeCompound(shapes);
  const tessellationArgs={shape:compound,linearDeflection:0.001,angularDeflection:0.05};
  for(const mode of ['running-signal-queued-timeout','running-timeout-queued-signal']) {
    const controller=new AbortController(); const mark=responses.length;
    const running=client.request('tessellate',tessellationArgs,mode.startsWith('running-signal')?{signal:controller.signal}:{timeoutMs:20});
    const queued=client.request('stats',{},mode.startsWith('running-signal')?{timeoutMs:5}:{signal:controller.signal});
    const runningCheck=assert.rejects(running,error=>mode.startsWith('running-signal')?error.name==='AbortError':error.name==='TimeoutError');
    const queuedCheck=assert.rejects(queued,error=>mode.startsWith('running-signal')?error.name==='TimeoutError':error.name==='AbortError');
    await new Promise(resolve=>setTimeout(resolve,10));controller.abort();
    await Promise.all([runningCheck,queuedCheck]);
    await client.stats();
    const nativeCancelled=responses.slice(mark).filter(message=>message.error?.code==='Cancelled');
    assert.equal(nativeCancelled.length,2,JSON.stringify(responses.slice(mark)));
    evidence.checks.push(mode+' native callbacks');
  }
  const beforeLate=await client.stats(), lateController=new AbortController();
  await assert.rejects(client.request('makeBox',{scopeId:scope.scopeId,size:[1,1,1]}, {
    signal:lateController.signal,
    onProgress(progress) {if(progress.fraction===1) lateController.abort();},
  }),error=>error.name==='AbortError');
  const afterLate=await client.stats();
  assert.equal(afterLate.liveShapeHandles,beforeLate.liveShapeHandles);
  assert.equal(afterLate.liveBufferBytes,0);
  evidence.checks.push('late successful shape released after signal');
  await client.releaseAll();
  const model=new ParametricModel(client,{
    parameters:{width:2,depth:'width * 2'},
    features:[{id:'moved',type:'translate',input:'base',translation:[1,0,0]},{id:'base',type:'box',size:['width','depth',3]}],
  });
  await model.recompute(); const oldShape=model.getShape('moved');
  assert.deepEqual((await client.bbox(oldShape)).max.map(Math.round),[3,4,3]);
  model.setParameter('width',4); await model.recompute();
  assert.deepEqual((await client.bbox(model.getShape('moved'))).max.map(Math.round),[5,8,3]);
  await assert.rejects(client.bbox(oldShape),error=>error.code==='InvalidHandle');
  await model.dispose(); evidence.checks.push('ParametricModel recompute and disposal');
  evidence.stats = await client.stats();
  assert.equal(evidence.stats.liveShapeHandles, 0);
  assert.equal(evidence.stats.liveBufferBytes, 0);
  evidence.checks.push('bbox', 'mesh binary', 'edge binary', 'STEP binary roundtrip', 'kernel error', 'releaseAll');
} finally { client.close(); client.close(); await transport.close(); assert.equal(transport.process.exitCode,0); }
await assert.rejects(client.stats());
const closeTransport=new DllTransport();
const closeClient=await createNativeClient(closeTransport);
const closing=Array.from({length:4},()=>assert.rejects(closeClient.stats()));
closeClient.close();closeClient.close();await Promise.all(closing);await closeTransport.close();
assert.equal(closeTransport.process.exitCode,0);
const crashTransport = new DllTransport();
const crashClient = await createNativeClient(crashTransport);
const pending = Array.from({length:4},()=>assert.rejects(crashClient.stats()));
crashTransport.process.kill();
await Promise.all(pending);
await assert.rejects(crashClient.stats());
crashClient.close(); await crashTransport.close();
evidence.checks.push('terminal idempotent close and normal host exit', 'close rejects multiple in-flight', 'host crash rejects multiple in-flight');
// Inject adapter failures around a live DLL host; all geometry and responses remain real.
class FailingHost {
  host=new DllTransport(); listeners=0; unsubscribed=0; closes=0; sends=0;
  constructor(failures={}) {this.failures=failures;}
  subscribe(register,listener) {
    this.listeners++;const unsubscribe=register(listener);
    return ()=>{unsubscribe();this.listeners--;this.unsubscribed++;if(this.failures.unsubscribe) throw Error('Injected unsubscribe failure');};
  }
  onMessage(listener) {return this.subscribe(callback=>this.host.onMessage(callback),listener);}
  onError(listener) {
    const unsubscribe=this.subscribe(callback=>this.host.onError(callback),listener);
    if(this.failures.subscribeFatal) listener(Error('Injected synchronous subscription fatal'));
    return unsubscribe;
  }
  send(message,payload) {if(++this.sends===this.failures.sendAt) throw Error('Injected synchronous send failure');this.host.send(message,payload);}
  close() {this.closes++;void this.host.close();if(this.failures.close) throw Error('Injected close failure');}
  async assertClean() {await this.host.close();assert.equal(this.host.process.exitCode,0);assert.equal(this.listeners,0);assert.equal(this.unsubscribed,2);assert.equal(this.closes,1);}
}
const sendFailure=new FailingHost({sendAt:3});
const sendClient=await createNativeClient(sendFailure);
const acceptedBeforeFailure=assert.rejects(sendClient.stats(),/synchronous send failure/);
const failsSynchronously=assert.rejects(sendClient.stats(),/synchronous send failure/);
await Promise.all([acceptedBeforeFailure,failsSynchronously]);
await assert.rejects(sendClient.stats(),/synchronous send failure/);sendClient.close();await sendFailure.assertClean();
const cleanupFailure=new FailingHost({unsubscribe:true,close:true});
const cleanupClient=await createNativeClient(cleanupFailure);
const cleanupPending=Array.from({length:3},()=>assert.rejects(cleanupClient.stats(),/closed/));
cleanupClient.close();await Promise.all(cleanupPending);
await assert.rejects(cleanupClient.stats(),error=>error instanceof AggregateError && error.errors.length===4);
cleanupClient.close();await cleanupFailure.assertClean();
const subscriptionFatal=new FailingHost({subscribeFatal:true});
await assert.rejects(createNativeClient(subscriptionFatal),/synchronous subscription fatal/);
await subscriptionFatal.assertClean();
const progressTransport=new DllTransport();const progressClient=await createNativeClient(progressTransport);
await assert.rejects(progressClient.request('stats',{}, {onProgress(progress){if(progress.fraction===1) progressClient.close();}}),/closed/);
await progressTransport.close();assert.equal(progressTransport.process.exitCode,0);
evidence.checks.push('real host send failure rejects prior pending', 'throwing unsubscribe and close attempt all cleanup', 'synchronous subscription fatal removes all listeners and exits', 'completion progress close rejects pending');
await mkdir('build/route2-evidence/native', {recursive:true});
await writeFile('build/route2-evidence/native/transport-e2e.json', JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence,null,2));
