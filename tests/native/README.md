# Native / WASM parity

Build the npm distribution, full WASM artifact, and the host `occt_native` CMake target first. This harness runs the same five geometry fixtures through `WorkerClient` in a real Node worker and `createNativeClient` through the real C ABI shared library. Python 3 (standard-library ctypes only) bridges framed JSON and raw binary buffers; no Base64 or geometry mocks are used.

```sh
npm run build
node tests/native/parity-e2e.mjs /absolute/path/to/libocct_kernel.so
# macOS: /absolute/path/to/libocct_kernel.dylib
# Windows: D:/occt-worker/build/route2-native/cpp/c_abi/Release/occt_kernel.dll
```

`OCCT_NATIVE_LIBRARY` is the equivalent environment-variable input and also applies to `transport-e2e.mjs` and `transport-host-e2e.mjs`. Set `PYTHON` to select a Python interpreter. `PARITY_REPORT` overrides the default `build/route2-evidence/step6-parity.json` output path; its parent directory must already exist. A nonzero exit status fails the gate. The JSON contains both runtimes' capability metadata, every fixture's bbox/mass/topology/validity/mesh measurements, history and semantic query output, STEP roundtrip measurements, all rejected error codes, zero-live-resource stats, comparison deltas, and process cleanup results. Mesh triangle counts need not match across native parallel and WASM serial tessellation; both outputs must independently have finite vertices/normals and valid indices.

Run the native ABI boundary suite separately against the same build:

```sh
ctest --test-dir build/route2-native -C Release -R '^(c-abi-e2e|c-header-probe)$' --output-on-failure
node tests/native/transport-e2e.mjs
node tests/native/transport-host-e2e.mjs
```

C ABI JSON evidence is written by CTest under its build directory. The transport suites preserve their reports under `build/route2-evidence/native/` and verify cancellation, terminal rejection, clean host exit, and resource reclamation.
