# Native client transport

`createNativeClient(transport)` initializes a host-managed native kernel and
returns a `NativeClient`, which extends `BaseClient`. Existing `ShapeScope`,
`ShapeHandle`, and `ParametricModel` APIs work with the resulting client:

```ts
import { createNativeClient, type KernelTransport } from "occt-worker";

declare const transport: KernelTransport; // supplied by the application's shell
const client = await createNativeClient(transport);
try {
  const scope = await client.beginScope();
  const shape = await scope.makeBox([2, 3, 4]);
  const mesh = await client.tessellate(shape); // Float32Array / Uint32Array
  const step = await client.exportSTEP(shape); // ArrayBuffer
  await scope.end();
} finally {
  client.close();
}
```

The shell implements `send(message, binaryPayload?)`, `onMessage(listener)`,
`onError(listener)`, and `close()`. Both subscription methods return an
unsubscribe function. `send` accepts a structured JSON-compatible message and
an optional raw `ArrayBuffer`. Delivery may be synchronous. The host reports
channel loss or closure through `onError`, including closure initiated through
the transport itself. Client closure is permanent and idempotent: all in-flight
promises reject immediately and old shape handles become invalid. WorkerClient
continues to restart its own WorkerTransport using the existing worker factory.

Calls use `{type: "call", id, op, args}` and cancellation uses
`{type: "cancel", id}`. Replies use `{type: "response", id, ok, result?, error?}`;
errors retain the kernel's `{code, message, details?}` shape. Optional progress
frames use `{type: "progress", id, fraction}`. A `{type: "fatal", error?}` frame
terminates the client. The client reports progress boundaries 0 and 1 even when
the host has no intermediate progress notifications. Cancellation and timeout
send the request ID to the host and reject immediately; the host must still
deliver each accepted terminal response so that late successful handles can be
released. Native requests do not restart the native instance on timeout.

Binary values are replaced in the JSON frame by
`{$binary: {byteOffset, byteLength, type}}`. Offsets describe bounded slices of
the accompanying raw binary payload. Supported types are `ArrayBuffer`,
`DataView`, and the standard typed array names, including `Float32Array` and
`Uint32Array`. The receiver validates ranges and element sizes and creates owned
JS buffers. This protocol avoids Base64; crossing a host boundary can still copy
bytes. Shared output requests copy the decoded bytes into `SharedArrayBuffer`.

The shell maps `$inputBuffer` wrappers to C ABI upload IDs, retaining uploads
until their terminal callbacks. It maps native `{bufferId, byteLength, layout}`
outputs to `{layout, data: {$binary: ...}}`, copies their bytes into the reply
payload, and releases those native IDs even on delivery failure. Closing must
destroy the native instance and release its remaining handles and buffers.
See [the C ABI lifetime contract](native-abi.md) for callback and destruction
rules. The executable [DLL transport example](../tests/native/transport.mjs)
and its [Python host](../tests/native/transport-host.py) demonstrate this mapping
against a real compiled library; they are test infrastructure and are not public
package exports.

Run `node tests/native/transport-e2e.mjs` after building the host DLL and running
`npm run build`. The runner verifies native modeling, binary mesh/STEP roundtrip,
cancellation, timeout, late-result cleanup, parametric recomputation, and terminal
failure behavior. Its repeatable JSON evidence is under `build/route2-evidence/`.
