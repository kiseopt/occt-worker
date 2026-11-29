# Shared C++ kernel

The canonical implementation lives in `cpp/kernel/`: modeling operations,
shape scopes and handles, topology history, tessellation, exchange and protocol
dispatch. `protocol/modules.json` remains the source of module composition for
the standalone, isolated profile and shared Main/Side WASM builds. Generated
source lists refer to that canonical directory; there is no forwarding source
tree at the old location.

`cpp/wasm/` owns the resident WASM instance, the frozen `k_*` export surface and
shared-module bridge. `cpp/platform/` owns host cancellation/progress hooks and
memory accounting. No Emscripten, JNI, Objective-C or NAPI header is included by
the core. The public JavaScript imports and JSON protocol are unchanged.

Each native `Kernel` owns its arena, buffer store and atomic cancellation flag.
One worker must serialize calls to an individual kernel. Independent kernels
can compute concurrently; OCCT exchange operations serialize process-wide
because OCCT still uses `Interface_Static` and `UnitsMethods` globals. A native
progress indicator captures the cancellation atomic before OCCT starts parallel
work, so its `UserBreak()` also works on OCCT worker threads. An exchange waiting
for the shared lock observes cancellation at the next dispatch/OCCT checkpoint.

`OwnedByteBuffer` retains contiguous bytes and a shared immutable descriptor
for the result that produced them. Mesh descriptors retain position, normal,
index and face/edge grouping information; file descriptors retain layout and
length. Native consumers can read `BufferStore::owned(id).bytes.data()` directly.
Pointers remain valid until the buffer is released, rolled back or its kernel
is destroyed. Copy the owned value to retain bytes beyond that lifetime.

Cancellation is cooperative at OCCT polling boundaries. OCCT mesh model/edge
preprocessing does not poll the progress indicator, so extreme deflections on
one curved face can allocate large intermediate data before cancellation is
observed. The native E2E uses many bounded ordinary curved parts and asserts
in-flight cancellation completes within ten seconds; it does not claim that
pathological meshes can be interrupted at arbitrary instructions.

Native builds enable OCCT's built-in parallel algorithms, preserve exceptions,
and disable Xlib, OpenGL, GLES2, VTK, FreeImage, Draw and Visualization modules.
The OHOS build compiles a guarded copy of OCCT's stack-trace implementation from
`cmake/occt-musl.cmake`, avoiding musl's missing `execinfo.h` while leaving the
pinned OCCT submodule pristine.

On Windows with Visual Studio 2022, run:

```powershell
.tools/cmake-4.4.2-windows-x86_64/bin/cmake.exe -S . -B build/route2-native -G "Visual Studio 17 2022" -A x64
.tools/cmake-4.4.2-windows-x86_64/bin/cmake.exe --build build/route2-native --config Release --target kernel-native-e2e --parallel 4 -- /nodeReuse:false
.tools/cmake-4.4.2-windows-x86_64/bin/ctest.exe --test-dir build/route2-native -C Release --output-on-failure
```

The E2E executable writes `build/route2-native/kernel-native-e2e.json`, containing
actual OCCT protocol results. It exercises real geometry, owned mesh metadata,
STEP export/import, malformed input, invalid handles, pre-cancellation, in-flight
tessellation cancellation, and resource cleanup. The native C ABI, full WASM
rebuild/parity and mobile SDK validation are separate ordered steps.
