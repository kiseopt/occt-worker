# occt-worker 路线 2 进度

- 工作区 `D:\occt-worker`，基线 `1e1f963`（`1.3.3`）。
- 目标为 npm `occt-worker@2.0.0`（npm 版本须为完整 SemVer），Git 标签按指令为 `v2.0`。
- npm 发布沿用 GitHub Actions Trusted Publishing（OIDC）。
- `[ ]` 未通过，`[x]` 实测通过，`[~]` 配置通过、待对应 SDK 编译实测。

- [x] **Step 1：纯 C++ 内核解耦（`cpp/kernel/`）**
  - 将所有 OCCT 建模算子、`ShapeHandle` 表、`Scope` 管理、`NativeHistory` 拓扑历史追踪、网格化（`tessellate` / `tessellateEdges`）、`importSTEP` / `exportSTEP` / `exportSTL` / `exportGLTF`、包围盒/体积统计及命令分发器收口到 `cpp/kernel/`，**零 Emscripten / JNI / ObjC / NAPI 头文件依赖**。
  - `tessellate`、`tessellateEdges`、`exportSTEP`、`exportSTL`、`exportGLTF` 在 C++ 内核层产出独立内存态 `OwnedByteBuffer`（连续字节内存 + 元数据描述，供未来原生 3D 引擎直接读指针上传 GPU）。
  - 所有内核入口最外层全量 `try / catch (const Standard_Failure&) / catch (const std::exception&) / catch (...)`，映射为与现有 WASM 协议完全一致的结构化错误 JSON。
  - 非 `__EMSCRIPTEN__` 原生构建支持 OCCT 多线程并行选项与协作式取消标志（`std::atomic<bool>` / `Message_ProgressIndicator`）；对依赖 glibc 特有符号（如 `execinfo.h`）增加 `#if defined(__OHOS__)` 或标准 CMake 检测守卫，兼容鸿蒙 NEXT musl libc。

  - 变更前，现有 WASM 产物的 `node --test tests/ts/*.test.mjs`（退出码 0，412 通过）和 `npm run test:browser:all`（退出码 0，Chromium、Firefox、WebKit 均通过）作为回归基线。日志位于 `build/route2-evidence/baseline-node.log`、`build/route2-evidence/baseline-browser.log`。
  - 变更前，宿主 CMake 配置以退出码 1 命中 `occt-worker must be built with Emscripten`，记录在 `artifacts/route2/p1.1/native-before.log`。

  - 目录迁移后，`npm run build` 退出码 0（协议和构建清单重新生成，TypeScript 编译成功）。`npm run docs:check` 退出码 0（46 个文档、388 个本地链接与锚点、17 项产物大小校验）。日志 `build/route2-evidence/step1-npm-build.log`、`build/route2-evidence/step1-docs.log`。

  - `pwsh -NoProfile -File build/route2-evidence/step1-wasm-config.ps1 -Target <full|profiles|shared>`。首次 profile 和 shared 因重复路径退出 1，修复后重跑三种均退出 0。保留 `build/route2-evidence/step1-wasm-config-*-first.log` 与最终日志。此项只验证配置生成。

  - 宿主编译 `cmake -S . -B build/route2-native -G "Visual Studio 17 2022" -A x64`，随后 `cmake --build build/route2-native --config Release --target kernel-native-e2e --parallel 4 -- /nodeReuse:false`，最终退出码 0。编译日志 `build/route2-native/build-final.log`，可执行文件 `build/route2-native/cpp/kernel/Release/kernel-native-e2e.exe`（29,258,752 字节）。
  - `ctest --test-dir build/route2-native -C Release -R '^kernel-native-e2e$' --output-on-failure` 退出码 0，1 个真实原生场景、18 条检查全部通过（布尔历史、bbox、体积、合法性、网格见证、STL/GLTF/STEP、错误、运行中取消、资源释放）。证据 `build/route2-native/ctest.log` 与 `build/route2-native/kernel-native-e2e.json`。
  - 极密单曲面压力夹具暴露 OCCT 网格化部分阶段不轮询取消。保留失败日志 `build/route2-native/ctest-extreme-mesh-red.log` 和复现夹具 `build/route2-native/extreme-mesh-red-fixture.cpp`。常规多曲面夹具验证在 10 秒内实际取消。

- [x] **Step 2：极简原生 C ABI 与后台线程池（`cpp/c_abi/occt_c_abi.h`）**
  - 导出纯 C (`extern "C"`) 接口（不把几十个 OCCT 算子逐个暴露，走统一命令分发）：
    - `occt_abi_version()`
    - `occt_create(const char* config_json)` → 返回 `OcctInstanceId`（独立状态 + 独立后台 C++ 工作线程，禁止阻塞调用线程）
    - `occt_destroy(OcctInstanceId inst)` → 线程安全且幂等：取消在途任务、等待后台线程安全退出、自动回收该实例名下全部未释放的 `ShapeHandle` 与 `OcctBufferId`
    - `occt_invoke_async(inst, req_id, req_json, req_buf_id, callback, user_data)`
    - `occt_cancel(inst, req_id)`
    - `occt_alloc_buffer(const uint8_t* data, size_t len)`、`occt_get_buffer_ptr(OcctBufferId id, size_t* out_len)`、`occt_release_buffer(OcctBufferId id)`（线程安全且幂等，重复释放或无效 ID 不崩溃）
  - 协议能力与统计对齐：
    - `initialize()` 返回保留 `protocolVersion`、`kernelVersion`、`occtVersion`、`ops`、`historySupport`、`buildFlags`，并在 `buildFlags` 中补充 `runtimeKind: 'wasm' | 'native'` 与 `buildDigest`；
    - `stats()` 保持 `liveShapeHandles`、`liveBufferBytes`、`wasmMemorySize`（原生模式下填当前估算内存字节，并可附加 `nativeMemoryBytes`），确保释放后句柄与缓冲字节计数归零。

  - `cmake --build build/route2-native --config Release --target c-abi-e2e c-header-probe kernel-native-e2e --parallel 4 -- /nodeReuse:false` 最终退出码 0。真实宿主 `build/route2-native/cpp/c_abi/Release/occt_kernel.dll` 为 29,281,792 字节。日志 `build/route2-native/step2-build-final.log`。
  - `ctest --test-dir build/route2-native -C Release --output-on-failure` 退出码 0，真实 DLL、C 头文件及链接、原生内核共 3/3 通过。C ABI 报告记录 457 条通过检查，156 个接受请求与 156 个完成回调。证据 `build/route2-native/step2-ctest-final.log`、`build/route2-native/c-abi-e2e.json`。
  - `dumpbin /exports` 验证仅导出八个 C ABI 符号，见 `build/route2-native/step2-exports.log`。Windows OCCT 信号设施引入 `USER32` 消息函数，图形与窗口工具包配置验证留待 Step 5。

- [x] **Step 3：Emscripten 薄壳回归（`cpp/wasm/`）**
  - 重构 Emscripten 绑定使其仅作为 `cpp/kernel/` 的薄转发层；
  - 重新编译出 `occt-worker.wasm` 与 `dist/worker-entry.js`，更新包内哈希/清单并跑通仓库既有全部单元/集成测试，证明 WASM 路径零回归。

  - `emcmake cmake -S . -B build/route2-wasm/kernel -G Ninja -DCMAKE_BUILD_TYPE=Release -DOCCT_ROOT=D:/occt-worker/build/candidates/p1/full-thinlto/occt-install -DOCCT_WORKER_THINLTO_CACHE=D:/occt-worker/build/route2-wasm/thinlto-cache` 和 `cmake --build build/route2-wasm/kernel --parallel 2` 退出 0。使用 Emscripten 内置 `-O3` 优化，`EMCC_CORES=2`、`BINARYEN_CORES=2`。复制产物到 `wasm/occt-worker.wasm` 后 `node scripts/verify-wasm.mjs` 退出 0，导入/导出与冻结表一致。33,574,757 字节，SHA-256 `941595414dd74f52cef8439c9905e7fdbe4bb1faead04f45eb6b39d1b37a8a58`。
  - `scripts/build-shared.ps1 -BuildRoot D:/occt-worker/build/route2-shared -OcctInstall D:/occt-worker/build/release/shared/occt-install-pic -Jobs 2` 退出 0，重建 Main 和 9 个 Side 模块。`npm run test:artifacts` 退出 0，核对 16 项产物。五个 isolated profile 用已签入的产物验证，未从当前源码重新编译。
  - `npm test`（含生成 `dist/worker-entry.js`）412/412，`npm run test:browser:all` 3/3（每端 5 轮，每轮 23.125 MiB），`npm run test:package`、`npm run test:examples`、`npm run docs:check` 均退出 0。Wasmtime 产物重新转换，并通过 Wasmtime 47.0.3 冒烟。命令日志和真实 WorkerClient 元数据证据见 `build/route2-evidence/step3-*.log`、`build/route2-evidence/step3-worker-metadata.json`。

- [x] **Step 4：TS 传输抽象 `KernelTransport` 与 `createNativeClient`**
  - 抽离平台无关接口 `KernelTransport`（`send(message, binaryPayload?)`、`onMessage`、`onError`、`close`）；
  - 现有 `WorkerClient` 改为使用 `WorkerTransport`，对外签名、进度回调、取消、自动重启与 `Transferable` 行为 100% 不变；
  - 新增导出 `createNativeClient(transport)` 与相关类型，复用同一套 `BaseClient`、`ShapeHandle`、`ParametricModel` 与错误映射，支持零 Base64 二进制往返（正确还原 `Float32Array` / `Uint32Array` / `ArrayBuffer`）；
  - 当 `transport` 触发致命错误或调用 `close()` 时，所有在途 Promise 立即 reject，多次 `close()` 幂等安全。

  - `npm test` 退出码 0，414/414 通过。`npm run test:browser:all` 退出码 0，Chromium、Firefox、WebKit 各 5 轮均保持 23.125 MiB。`npm run test:examples`、`npm run test:package`（363 文件，19,727,621 字节）、`npm run docs:check`、`git diff --check` 均退出 0。证据 `build/route2-evidence/step4-*.log`、`build/examples/chromium/`。
  - `node tests/native/transport-e2e.mjs` 与 `node tests/native/transport-host-e2e.mjs` 实际加载宿主 DLL，均退出 0。验证二进制网格和 STEP 往返、取消、超时、模型重算、错误时拒绝在途请求、线程退出及句柄/缓冲清零。重跑产物 `build/route2-evidence/native/transport-{e2e,host-e2e}.json`。

- [x] **Step 5：CMake 四端构建矩阵与本机真实编译**
  - 提供清晰 `CMakeLists.txt` + Presets / Toolchain（`host-native`、`wasm`、`android-arm64`、`ios-arm64` XCFramework、`harmony-arm64` musl）。
  - 在本机真实编出 **宿主原生动态库** 与 **Web WASM**；若本机已安装 Android/iOS/鸿蒙 SDK 则同步实测编译，未安装的平台做 CMake 配置静态检查并在打卡单标 `[~]`。

  - [x] Windows x86_64 DLL。`cmake --preset host-native -B build/route2-native -G "Visual Studio 17 2022" -A x64` 配置退出 0。组合构建日志 `build/route2-evidence/step5-host-build.log` 第 510 行已链接 DLL，第 6759–6760 行重新链接 DLL 与 ABI 端到端测试。随后停止了重复编译 OCCT 的可选目标，独立 `ctest` 回归退出码 0、3/3 通过。`python scripts/validate-native-artifact.py build/route2-native/cpp/c_abi/Release/occt_kernel.dll --arch x86_64 --report build/route2-evidence/step5-host-artifact.json` 退出 0，29,280,256 字节且无 USER32/GDI32。`ctest --test-dir build/route2-native -C Release -R '^(c-abi-e2e|c-header-probe)$' --output-on-failure` 退出 0，真实 DLL 与 C 头部两项通过。
  - [x] WASM。`cmake --preset wasm -B build/route2-wasm/kernel` 和相应的 `cmake --build build/route2-wasm/kernel --parallel 2` 退出 0，产物字节与 Step 3 完全相同。`build/route2-evidence/step5-wasm-artifact.json` 保存了大小与哈希。
  - [x] Android arm64-v8a。`cmake --preset android-arm64`、`cmake --build --preset android-arm64 --target occt_native --parallel 6`、`cmake --install build/platform/android-arm64 --prefix build/route2-evidence/android-package --component NativeKernel --strip` 最终退出 0。去符号 ELF 文件 37,539,296 字节，PT_LOAD 段 16 KiB 对齐，八个 C ABI 导出，SHA-256 `9f9f8646d76650e88b229d268bcf04db2a0c4ebb560a9e820011f363011a29ea`。证据 `build/route2-evidence/step5-android-*`。
  - [~] iOS arm64 device 和 simulator。`cmake --list-presets=all` 与 `cmake -P cmake/toolchains/ios.cmake` 静态检查通过。`cmake -P scripts/build-ios-xcframework.cmake` 本机退出 1，提示需要 macOS/Xcode。完整 CI 定义在 Step 7 落地后进行目标机编译。
  - [~] HarmonyOS arm64 musl。preset 静态检查通过。`cmake --preset harmony-arm64` 本机退出 1，缺少 `HARMONY_NDK_HOME` 下的官方 `ohos.toolchain.cmake`。完整 CI 定义在 Step 7 落地后进行目标机编译。
  - 本步实测产物使用进入 Step 5 时生成的内核摘要。CMake 冻结后在 Step 7 重新生成摘要并验证最终发版产物，详见 `build/route2-evidence/step5-build-identity.json`。

- [x] **Step 6：强制实测验收——C ABI 健壮性 + WASM vs 原生 C++ 同夹具一致性**
  - 真实调用本机原生动态库跑 C ABI 冒烟与边界用例：
    1. 建模 + `tessellate` + `tessellateEdges` + `exportSTEP` + 再 `importSTEP` + `stats()` 句柄与缓冲归零；
    2. 传入非法 JSON / 损坏 STEP / 无效 `ShapeHandle` → 返回结构化错误且进程不崩溃；
    3. 并发请求 + `occt_cancel` → 正确取消、无死锁、无句柄泄漏；
    4. 重复调用 `occt_release_buffer` 与未释放句柄直接调用 `occt_destroy` → 幂等安全无 double-free、无线程挂起。
  - **WASM vs 原生 C++ 双端一致性测试**：用同一组不少于 5 个代表性几何夹具（基础拉伸、多特征布尔/倒角、带 `NativeHistory` 语义查询的造型、STEP 导出再导入往返、异常输入拒绝），分别走 `WorkerClient`（WASM）和 `createNativeClient`（驱动真实本机原生动态库），逐项断言 `bbox`（≤1e-5）、`massProps`（≤1e-5）、有效性、面/边拓扑数量、网格非空且索引无越界、STEP 往返与错误码完全一致。

  - `node tests/native/parity-e2e.mjs build/route2-evidence/parity-host/occt_kernel.dll` 退出 0。复用 Step 5 已验真的原生 DLL 快照（SHA-256 `7e0d39e7d2dcec1751cac93c14be43e1a2e157dcaef79b20c29bcbebf99fc82c`）和真实 Node Worker/WASM。拉伸、布尔/倒角、NativeHistory、STEP 往返及球体共 5/5。bbox 和 massProps 最大绝对差均为 0，拓扑、有效性、网格索引、历史和错码一致，两端句柄及缓冲均归零。证据 `build/route2-evidence/step6-parity.{json,log}`。
  - `ctest --test-dir build/route2-native -C Release -R '^(c-abi-e2e|c-header-probe)$' --output-on-failure` 退出 0，2/2 通过。实际 DLL 457 条检查，156 个接受请求均收到终态回调。`node tests/native/transport-e2e.mjs` 和 `node tests/native/transport-host-e2e.mjs` 退出 0。证据 `build/route2-evidence/step6-c-abi.{json,log}` 和 `step6-transport-*.log`。

- [ ] **Step 7：GitHub Actions 四端 CI 工作流与 npm/Release 发布准备**
  - 新增 `.github/workflows/build-and-release.yml`（PR/push 跑编译与双端一致性门禁；Tag `v*` 与 `workflow_dispatch` 触发发版）：
    1. `actions/cache` 按 `OCCT 版本 + 目标平台 + CMake 编译配置哈希` 缓存 OCCT 预编译静态库；
    2. 并发矩阵：`wasm-and-parity`（`ubuntu-latest`，含 Step 6 同夹具一致性门禁）、`android-arm64`（`ubuntu-latest` + Android NDK → `occt-kernel-android-arm64.tar.gz`）、`ios-xcframework`（`macos-15` + Xcode → `OcctKernel.xcframework.zip`）、`harmony-arm64`（`ubuntu-latest` + 参数化 `vars.HARMONY_NDK_URL` / 镜像，无硬编码凭据 → `occt-kernel-harmony-arm64.tar.gz`）；
    3. `publish-npm`（使用 OIDC Trusted Publishing）与 `publish-release`（上传三端原生压缩包 + `SHA256SUMS.txt`）必须 `needs` 必填构建与一致性测试全部成功；
  - 将 `package.json` 版本更新为 `2.0.0`，执行 `npm pack --dry-run` 核验包清单（确认包含 JS、声明文件、`dist/worker-entry.js`、`wasm/occt-worker.wasm`、`cpp/c_abi/occt_c_abi.h`，且**不含**任何 `.so`/`.dylib`/`.dll`/`.xcframework`）；
  - 校验 workflow YAML 语法并执行 `git diff --check`；按第 1 节发布门禁决定直接触发发布或暂停提供人工发布指令。

  - 最终源码标识下，MSBuild 分别重编 `build/route2-native/cpp/kernel/occt_kernel.vcxproj` 与 `build/route2-native/cpp/c_abi/occt_native.vcxproj`（`/p:Configuration=Release /p:Platform=x64 /p:BuildProjectReferences=false /m:1 /nodeReuse:false /v:m`），退出码均为 0，复用已编译 OCCT 静态库。最终宿主 DLL 29,280,256 字节，SHA-256 `74168b6667b013f142c72030687f71e25f61c5ac182cd2029860d70302345565`。`ctest --test-dir build/route2-native -C Release --output-on-failure` 退出码 0，3/3 通过。
  - `node tests/native/parity-e2e.mjs build/route2-native/cpp/c_abi/Release/occt_kernel.dll` 对最终源码下的两种真实运行时退出码 0，5/5 夹具通关，bbox 与 massProps 的最大绝对差仍为 0。通过检查报告确认两端内核摘要与最终生成值一致。证据 `build/route2-evidence/step7-final-parity.{json,log}`、`step7-final-native-ctest.{log,xml}`、`step7-final-host-artifact.json`。

  - [x] 本地发布准备。`actionlint` 1.7.12、`git diff --check`、`npm run docs:check` 均退出 0。`release.yml` 保持 npm Trusted Publishing 的顶层工作流身份。新矩阵独立构建 Linux WASM 与原生、Android、iOS 和 Harmony，并将一致性和产物检查接入两个发布 job。缺移动产物的校验返回退出码 1。
  - `node --test tests/ts/*.test.mjs` 414/414，`npm run test:browser:all` 三端通过，`npm run test:examples` 真 Chromium 中通过，`npm run test:artifacts` 验证 16 项。最终重编 canonical、Wasmtime、shared Main/9 Sides 和五个 isolated profiles。`node scripts/verify-wasm.mjs` 冻结导入和导出的验证通过。新 canonical WASM SHA-256 `e5f99e76bc524252eb8010adf17d9721d4a3a418e1169fed84c246097333f125`。
  - `npm pack --dry-run --json`、`node scripts/verify-npm-package.mjs build/route2-evidence/step7-pack-dry-run.json`、`npm run test:package` 均退出 0。包共 168 个文件，压缩后 19,377,688 字节，解包后 71,550,624 字节。含公开 JS/类型、worker、canonical/Wasmtime WASM、C 头文件与运行时元数据。移动端动态库和实现源码位于各自的 GitHub Release 产物或完整源码归档中。发布手册最终修订后，`npm pack --dry-run --ignore-scripts --json` 和包清单检查退出码 0，仍为 168 个文件，压缩后 19,378,070 字节，解包后 71,551,177 字节。完整命令输出见 `build/route2-evidence/step7-*`。
  - 去除三个文件末尾多余空行后复验提交状态。原生 DLL、WASM、shared、profiles 与 Wasmtime 重编成功。最终 `ctest` 3/3、最终源码摘要配对验证 5/5、Node 414/414，所有 bbox 与 massProps 差值为 0。最终 canonical SHA-256 `c5a2c294d65dc08f0b773d0ae680cadd4c1ce8e3ab02ca2a61134a233e351433`，最终宿主 DLL SHA-256 `18f470ec1e064a8619e1b3e54ec9025b3ef12466abfa30b6489dc00a6a37e9f1`。最终包清单退出 0，168 个文件、19,378,104 字节，完整产物索引 `build/route2-evidence/step7-whitespace-final-summary.json`，一致性数据 `step7-whitespace-parity.json`，最终包清单 `step7-final-pack-verified.json`。
  - [ ] 远端发布。非交互 `git -c http.sslBackend=openssl push --dry-run origin HEAD:refs/heads/codex/route2-occt-worker` 返回 128，GitHub HTTPS 无法读取用户名。`npm view occt-worker@2.0.0 version` 返回 E404。远端尚无 `v2.0`，iOS 和 Harmony 的 CI 实测及 OIDC 发布待 GitHub 登录和仓库配置。具体操作见 [发布手册](four-target-release.md)。

## 继续执行提示词

> 仅在 D:/occt-worker 继续路线 2 的 Step 7。先读 docs/ROUTE2_OCCT_WORKER_PROGRESS.md 和 docs/four-target-release.md，核对当前 Git 状态和 Step 7 本地证据。用有推送权限的 GitHub 身份推送已验证的分支。确认 npm Trusted Publisher 绑定 release.yml，配置 HARMONY_NDK_URL 与 HARMONY_NDK_SHA256。待主分支的同一提交通过 CI 后，对该提交打 v2.0，跟踪四端构建、一致性测试及 OIDC 发布，验证 npm 2.0.0、三个原生包和 SHA256SUMS.txt。记录实际的运行链接和退出状态，保持其他仓库不动。
