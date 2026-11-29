# Platform builds

Use CMake >= 3.25 and Ninja. All presets default to Release and two build jobs;
pass `--parallel N` explicitly to change memory usage. Run commands from the
repository root. Native targets embed static, position independent OCCT in one
C ABI dynamic library. No renderer or window system is enabled. OCCT 8 geometry
and exchange classes still transitively require selected TKService/TKV3d objects;
the final binary dependency check is the headless acceptance boundary.

| Preset | SDK setup | Artifact |
| --- | --- | --- |
| host-native | C/C++ compiler; MSVC developer shell on Windows | `build/platform/host-native/cpp/c_abi/occt_kernel.dll` (Windows), `libocct_kernel.so` (Linux), `libocct_kernel.dylib` (macOS) |
| wasm | Activate pinned `vendor/emsdk`; set `EMSDK` and `OCCT_WASM_ROOT` to matching static OCCT install | `build/platform/wasm/cpp/wasm/occt-worker.wasm` |
| android-arm64 | `ANDROID_NDK_HOME` points to NDK (tested with 27.1.12297006) | `build/platform/android-arm64/cpp/c_abi/libocct_kernel.so` (API 24, static libc++, 16 KiB pages) |
| ios-arm64 | Xcode on macOS | arm64 device framework |
| ios-simulator-arm64 | Xcode on macOS | arm64 simulator framework |
| harmony-arm64 | `HARMONY_NDK_HOME` points to native SDK with `build/cmake/ohos.toolchain.cmake` | `build/platform/harmony-arm64/cpp/c_abi/libocct_kernel.so` (musl, static libc++) |

```sh
cmake --preset host-native
cmake --build --preset host-native
ctest --preset host-native
cmake --preset android-arm64
cmake --build --preset android-arm64 --target occt_native
python scripts/validate-native-artifact.py build/platform/android-arm64/cpp/c_abi/libocct_kernel.so --arch arm64 --android --report build/platform/android-arm64/artifact.json
cmake --install build/platform/android-arm64 --prefix release-assets/android-arm64 --component NativeKernel --strip
```

On Windows an existing Visual Studio build may be reused without rebuilding
OCCT: `cmake --preset host-native -B build/route2-native -G "Visual Studio 17 2022" -A x64`,
then `cmake --build build/route2-native --config Release --parallel 2` and
`ctest --test-dir build/route2-native -C Release --output-on-failure`.
Use the matching binary subdirectory (`Release/`) in the artifact validator.

For WASM, build the pinned OCCT installation first with `scripts/build-wasm.ps1`
(or reuse that script's matching OCCT install). Keep `EMCC_CORES=2` and
`BINARYEN_CORES=2`; then run `cmake --preset wasm` and
`cmake --build --preset wasm`. The preset does not download or silently reuse an
unrelated compiler's static libraries. `OCCT_WASM_ROOT` is mandatory.

For iOS run `cmake -P scripts/build-ios-xcframework.cmake` on macOS. It builds
arm64 for both SDKs, validates each Mach-O binary, and passes both dynamic
frameworks to `xcodebuild -create-xcframework`. Result:
`release-assets/OcctKernel.xcframework`. Android NDK Release objects retain debug information by default; `--strip`
keeps the distributable compact while preserving the unstripped build for diagnostics.

The public C header is packaged in each
framework. Use a new output directory or deliberately remove the old output
before repeating packaging. Device and simulator are separate platform variants,
even though they share the same CPU architecture.

Harmony uses the SDK's official toolchain rather than pretending Linux glibc is
compatible with musl. The checked generated-copy adaptation in
`cmake/occt-musl.cmake` removes the pinned OCCT execinfo assumption. Windows uses
`cmake/occt-headless.cmake` to disable only upstream fault-dialog code in a generated
source copy; changes to the upstream guard fail configuration for review. The
pinned submodule remains pristine. Validate all final binaries with
`scripts/validate-native-artifact.py`, which writes architecture, dependencies,
SHA-256 and size to a repeatable JSON artifact.

## CI cache boundary

Cache OCCT objects/static archives and generated headers per target build tree,
separately from kernel objects and release packages. Include pinned OCCT commit,
SDK/compiler version, target triple, deployment/API level, CMake build flags,
`cmake/occt-*.cmake`, and static/PIC/LTO/exception mode in the cache key. Device and
simulator require separate keys. WASM OCCT installs already provide a clean
immutable cache boundary; ThinLTO cache is a separate acceleration cache. Native
currently embeds OCCT with `add_subdirectory`; retain the complete OCCT subtree
and top-level collected headers at a stable workspace path (an archive-only cache
would omit generated headers and CMake target metadata). CMake must always
reconfigure and Ninja check freshness after restore. Never cache the final
kernel as a substitute for compilation or parity gates. The headless and musl
adaptations are inputs to the OCCT cache identity.

Local evidence is under `build/route2-evidence/step5-*`. iOS and Harmony require
actual SDK CI validation; static configuration review on Windows is not a
successful target build.
