import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {DllTransport} from './transport.mjs';
const transport=new DllTransport(), waiting=new Map(); let id=0;
transport.onMessage((message,payload)=>{ const resolve=waiting.get(message.id); waiting.delete(message.id); resolve?.({message,payload}); });
transport.onError(error=>{for(const resolve of waiting.values()) resolve({error});waiting.clear();});
function call(op,args={}) { const request=++id; const promise=new Promise(resolve=>waiting.set(request,resolve));transport.send({type:'call',id:request,op,args});return {request,promise}; }
async function invoke(op,args={}) {const result=await call(op,args).promise;assert.equal(result.message?.ok,true,JSON.stringify(result));return result;}
const evidence={command:'node tests/native/transport-host-e2e.mjs',checks:[]};
try {
  const caps=await invoke('capabilities'); assert.equal(caps.message.result.buildFlags.runtimeKind,'native');
  const scope=(await invoke('beginScope')).message.result.scopeId;
  const box=(await invoke('makeBox',{scopeId:scope,size:[2,3,4]})).message.result.shape;
  const mesh=await invoke('tessellate',{shape:box});assert(mesh.payload.byteLength>0);
  const step=await invoke('exportSTEP',{shape:box});const descriptor=step.message.result.data.data.$binary;
  assert(descriptor.byteLength>100);
  const binary=step.payload.slice(descriptor.byteOffset,descriptor.byteOffset+descriptor.byteLength);
  const request=++id;const imported=new Promise(resolve=>waiting.set(request,resolve));
  transport.send({type:'call',id:request,op:'importSTEP',args:{scopeId:scope,data:{$inputBuffer:{$binary:{byteOffset:0,byteLength:binary.byteLength,type:'ArrayBuffer'}}}}},binary);
  assert.equal((await imported).message.ok,true);
  const shapes=[];for(let i=0;i<32;i++) shapes.push((await invoke('makeSphere',{scopeId:scope,radius:1,origin:[3*(i%8),3*Math.floor(i/8),0]})).message.result.shape);
  const compound=(await invoke('makeCompound',{scopeId:scope,shapes})).message.result.shape;
  const running=call('tessellate',{shape:compound,linearDeflection:0.005,angularDeflection:0.1});
  const queued=call('stats');transport.send({type:'cancel',id:queued.request});transport.send({type:'cancel',id:running.request});
  assert.equal((await running.promise).message.error.code,'Cancelled');assert.equal((await queued.promise).message.error.code,'Cancelled');
  await invoke('releaseAll'); evidence.stats=(await invoke('stats')).message.result;
  assert.equal(evidence.stats.liveShapeHandles,0);assert.equal(evidence.stats.liveBufferBytes,0);
  evidence.checks=['native identity','real mesh binary','STEP raw binary roundtrip','running native cancel','queued native cancel','buffer and shape cleanup'];
} finally {await transport.close();}
await mkdir('build/route2-evidence/native',{recursive:true});await writeFile('build/route2-evidence/native/transport-host-e2e.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
