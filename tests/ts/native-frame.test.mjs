import assert from 'node:assert/strict';
import test from 'node:test';

test('native binary frame preserves ranges and typed layouts, rejects invalid frame ranges', async()=>{
  const {encodeNativeFrame,decodeNativeFrame}=await import('../../dist/native-frame.js');
  const view=new Float32Array([9,1.5,2.5,8]).subarray(1,3);
  const original={view,indices:new Uint32Array([0,1,2]),blob:new Uint8Array([5,6]).buffer};
  const encoded=encodeNativeFrame(original);
  assert.equal(JSON.stringify(encoded.message).includes('base64'),false);
  const decoded=decodeNativeFrame(encoded.message,encoded.binaryPayload);
  assert.ok(decoded.view instanceof Float32Array);
  assert.deepEqual([...decoded.view],[1.5,2.5]);
  assert.ok(decoded.indices instanceof Uint32Array);
  assert.deepEqual([...decoded.indices],[0,1,2]);
  assert.deepEqual([...new Uint8Array(decoded.blob)],[5,6]);
  assert.throws(()=>decodeNativeFrame({$binary:{byteOffset:0,byteLength:4,type:'Float32Array'}},new ArrayBuffer(3)),/range/);
  assert.throws(()=>decodeNativeFrame({$binary:{byteOffset:0,byteLength:3,type:'Float32Array'}},new ArrayBuffer(3)),/length/);
  assert.throws(()=>decodeNativeFrame({$binary:{byteOffset:-1,byteLength:0,type:'ArrayBuffer'}},new ArrayBuffer(0)),/range/);
  assert.throws(()=>decodeNativeFrame({$binary:{byteOffset:0,byteLength:0,type:'Unknown'}},new ArrayBuffer(0)),/type/);
  assert.throws(()=>decodeNativeFrame({$binary:{byteOffset:0,byteLength:0,type:'ArrayBuffer'}}),/payload/);
});
