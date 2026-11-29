import assert from "node:assert/strict";
import test from "node:test";
import { Worker } from "node:worker_threads";

// Real worker structured-clone/transfer boundary, independent of the OCCT runtime.
test("WorkerTransport transfers payloads and closes once", async () => {
  const { WorkerTransport } = await import("../../dist/worker-transport.js");
  const worker = new Worker(`const {parentPort}=require('node:worker_threads'); parentPort.on('message',m=>parentPort.postMessage(m));`, {eval:true});
  const adapter = {
    postMessage: (message, transfers) => worker.postMessage(message, transfers),
    terminate: () => { void worker.terminate(); },
    addEventListener: (type, listener) => worker.on(type, type === 'message'
      ? data => listener({data}) : error => listener({error,message:error.message})),
  };
  const transport = new WorkerTransport(adapter);
  const payload = new Uint8Array([11,22,33]).buffer;
  const response = new Promise(resolve => transport.onMessage((message,binary) => resolve({message,binary})));
  transport.send({type:'call',id:1,args:{}}, payload);
  assert.equal(payload.byteLength,0);
  const value = await response;
  assert.deepEqual(value.message,{type:'call',id:1,args:{}});
  assert.deepEqual([...new Uint8Array(value.binary)],[11,22,33]);
  let failures=0;
  transport.onError(()=>failures++);
  transport.close(); transport.close();
  assert.equal(failures,1);
  assert.throws(()=>transport.send({type:'call'}),/closed/);
});
