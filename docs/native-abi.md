# Native C ABI v1

For the TypeScript shell boundary, see [Native client transport](native-client.md).

The C-only contract is [occt_c_abi.h](../cpp/c_abi/occt_c_abi.h).
The shared library is named `occt_kernel.dll`, `libocct_kernel.so`, or
`libocct_kernel.dylib` for the target platform. Each instance owns one background
worker, a kernel, and its pending requests; geometry never runs in the submitting
thread. `occt_invoke_async` copies the request text before returning. The caller
must keep `user_data` alive until its terminal callback returns.

Version 1 uses positive IDs within JavaScript's exact integer range. `request_id`
is authoritative for the ordinary `{id,op,args}` protocol envelope. Acceptance
returns `OCCT_OK`, after which exactly one terminal callback runs on the worker.
Rejected calls never invoke the callback. JSON is capped at 16 MiB; an instance
accepts at most 256 pending calls and 32 MiB of pending request text. Excess work
returns `OCCT_BUSY` without entering the queue.

Callbacks borrow their response bytes only for the callback duration. Binary
outputs retain the existing `{bufferId,byteLength,layout}` wire shape and use
global native buffer IDs. `occt_get_buffer_ptr` returns a direct pointer, with no
Base64 conversion. The pointer stays valid until explicit release, `releaseAll`,
or destruction of its owning instance; callers must synchronize those lifetime
boundaries with their own reads. Release is idempotent and thread-safe.

Uploads initially have no owner and attach to their first consuming instance.
Every BufferRef may identify a different upload or a range of one upload;
`req_buf_id` supplies the ID only for an omitted or zero `bufferId`. The bridge
validates and copies each input range into a local kernel allocation, moves
output allocations into native ownership, and removes temporary local buffers.
Keep referenced input buffers alive until the terminal callback returns;
acceptance copies request JSON and does not eagerly copy queued binary inputs.
An instance cannot consume another instance's buffers. `stats().liveBufferBytes`
includes that instance's native allocations until they are released; process
resident memory supplies the native estimate for the retained `wasmMemorySize`
field and optional `nativeMemoryBytes`.

Cancel and completion linearize under one instance lock. Cancellation before
completion revokes new handles and outputs; completion that wins the lock emits
its terminal response. Cancellation never carries into the following request.
The OCCT polling limits described in [the core notes](native-kernel.md) apply.

Destroy rejects new calls, cancels pending work, and drains its accepted callbacks.
An external caller then joins the worker; concurrent external destroys wait for
that same join. Destruction from any instance callback requests shutdown without
waiting, avoiding self-destruction and mutual-callback deadlocks. The worker
reclaims heavy state promptly, retaining only lifecycle bookkeeping until a
subsequent external destroy joins it. Before unloading the library, externally
destroy every instance and ensure no API calls remain in flight.

`buildFlags.runtimeKind` distinguishes native/WASM. `buildDigest` is a generated,
reproducible SHA-256 of canonical source and build configuration with the runtime
kind included. It is a build-input identity, distinct from a binary-file digest.

Host verification on Windows:

```powershell
.tools/cmake-4.4.2-windows-x86_64/bin/cmake.exe --build build/route2-native --config Release --target c-abi-e2e c-header-probe kernel-native-e2e --parallel 4 -- /nodeReuse:false
.tools/cmake-4.4.2-windows-x86_64/bin/ctest.exe --test-dir build/route2-native -C Release --output-on-failure
```

The DLL E2E writes `build/route2-native/c-abi-e2e.json`. The separate C11 probe
compiles the public header as C and calls the actual shared library.
