# 变更记录

## 2.0.0 - 2026-11-30

### 新增

- 抽离纯 C++ OCCT 共享几何内核（`cpp/kernel/`），去除 Emscripten 及平台头文件依赖；
  网格与文件交换在内核层产出独立内存态 `OwnedByteBuffer`，原生构建支持协作式取消。
- 新增极简原生 C ABI（`cpp/c_abi/occt_c_abi.h`），导出 8 个 `extern "C"` 入口，
  提供按实例隔离的后台工作线程、全量异常兜底以及线程安全且幂等的 `occt_destroy` /
  `occt_release_buffer` 资源回收。
- TypeScript 新增 `KernelTransport`、`WorkerTransport`、`NativeClient` 与
  `createNativeClient(transport)`，复用 `BaseClient`、`ShapeHandle` 与 `ParametricModel`，
  采用零 Base64 二进制帧传输，并在关闭或通道错误时立即 reject 全部在途 Promise。
- 新增多端 CMake Presets（`host-native`、`wasm`、`android-arm64`、`ios-arm64`、
  `ios-simulator-arm64`、`harmony-arm64`）与 GitHub Actions 工作流
  （`.github/workflows/build-and-release.yml`），包含真实 WASM vs 原生动态库 5 夹具
  一致性门禁、Android `arm64-v8a`（16 KiB 对齐）与 iOS `OcctKernel.xcframework`
  发布压缩包及 `SHA256SUMS.txt`（HarmonyOS CI 与发布暂缓）。
- `initialize().buildFlags` 新增 `runtimeKind`（`'wasm' | 'native'`）与 `buildDigest`；
  原生模式下 `stats()` 同步返回 `nativeMemoryBytes`。
- 在 `docs/` 下补充原生内核、C ABI、原生客户端、平台构建与多端发布说明文档。

### 变更

- 既有 Web/Node WASM 公开 API（`BaseClient`、`WorkerClient`、`DirectClient`、
  `occt-worker/worker`、`occt-worker/wasm`、`occt-worker/wasm/wasmtime`）保持完全兼容；
  `WorkerClient` 内部改为通过 `WorkerTransport` 传输。
- npm 包（`2.0.0`，Git 标签 `v2.0`）仅包含运行时 JS、类型声明、WASM 产物与
  `cpp/c_abi/occt_c_abi.h`；移动端原生库仅作为 GitHub Release 附件分发。

### 修复

- 移除原生 OCCT 构建中的无头不兼容 GUI 依赖（Windows `USER32`/`GDI32` 弹窗与 Apple
  平台 `TKService` 未使用的 `UIKit`/`AppKit` 链接）。
- 将 Windows 引导脚本中的 `Expand-Archive` 替换为 `tar.exe`，修复新版 Windows runner
  下 PowerShell 5.1 解压报错。

## 1.3.3 - 2026-09-06

### 修复

- 为共享 Main 启用内存文件系统，使 STEP 交换中对可选 OCCT 配置文件的查询正常返回文件错误，
  避免直接终止运行时。
- 几何运行时在请求期间重建时，拒绝旧句柄和旧结果。
- 形状存储扩容后，阵列复制仍能正确使用来源形状。
- 多个操作模块首次并发加载后，共享客户端保持可用。
- 操作阻塞时，引擎关闭会直接终止 Worker。
- 超时、取消或结果处理失败后，释放未交付的形状结果。

### 变更

- 新增 preview、mesh、共享模块和 STEP 工作流示例，以及支持面选择、参数调整和 STEP/STL
  下载的 Three.js 模型查看器。
- 新增自动生成的原始、gzip 和 Brotli 下载体积表及中英文工作流指南，
  CI 检查示例并在发布打包前更新体积报告。
- 重建受影响的 WASM。独立版使用当前 ThinLTO 构建配置，
  大小从约 27.5 MB 增加到 33.5 MB。
- 按快速开始、API 使用、文件交换、参数化建模、架构和源码构建重组中英文文档。
- 修正客户端归属、返回值示例、取消、产物校验和 Node Worker 接入说明。

## 1.3.2 - 2026-09-02

### 变更

- 将所有 GitHub 官方 workflow Action 升级到当前主版本，移除已弃用的
  Node.js 20 Action 运行时。

## 1.3.1 - 2026-09-02

### 变更

- 扩充并重组中英文 API、协议、能力、宿主集成和运行时架构文档。
- 明确 standalone、isolated Profile 和 shared 运行时的 BREP 缓存身份要求，
  并同步生成的协议语义。
- 从公开文档和源码注释中移除过时的实施阶段术语。

## 1.3.0 - 2026-08-31

### 变更

- 发布用 WebAssembly 产物改为 `wasm-opt -O3`，不再使用 `--converge`。在 27 MB 产物上实测：
  收敛到不动点需 212 秒，而单趟 `-O3` 只需 34 秒，多出的 178 秒仅换来 288 字节；这一步在
  6 个大产物上各跑一次。发布产物相应增大约 0.001%。
- 发布标签改为提升由 main CI 针对同一提交构建出的不可变候选，不再从标签重新构建。只能为
  已经通过 main CI 的提交打标签。
- CI 将 standalone、shared、debug 三套 OCCT 拆为并行任务，分别缓存 OCCT install、ThinLTO
  codegen 和 Emscripten sysroot；浏览器测试改为矩阵并行，不再串行。
- Pull request 只构建 standalone 产物并运行精简测试矩阵。

### 新增

- 快速上手、API、协议、能力、宿主集成和行为准则文档的中文翻译，并与英文原文互相链接。
- `scripts/build-cache-key.mjs`、`scripts/write-candidate.mjs` 和
  `scripts/verify-candidate.mjs`，支撑缓存构建与候选提升流程。

## 1.2.0 - 2026-08-27

### 新增

- 模块化共享 Main/Side WebAssembly 产物和隔离运行时配置。
- 类型化几何引擎、产物解析和运行时兼容性检查。
- 扩展建模、拓扑、网格处理及 CAD/网格格式交换操作。

### 变更

- 公共协议和发布产物清单更新到 1.2.0。
- 按操作领域拆分内核源码和 TypeScript 类型，明确代码归属。

## 1.0.0 - 2026-08-24

首次公开发布。

### 新增

- 版本化消息协议，以及面向 Node 和浏览器 Worker 的 TypeScript 客户端。
- 经过选择的 OCCT 建模、拓扑、查询、网格化和格式交换操作。
- 可序列化参数特征、草图约束、子形引用和装配定义。
- 面向 Node/浏览器宿主的发布版 WebAssembly 产物，以及单独转换的 Wasmtime 产物。
- 可复现源码标识、协议生成证据、校验和及对应源码发布资产。

### 兼容性

- npm 包要求 Node.js `>=20`。
- CI 覆盖桌面 Chromium、Firefox 和 WebKit Worker 环境。
- Wasmtime 使用独立发布产物，CI 使用 Wasmtime 47.0.3。

### 已知限制

可视化、pthread/TBB 执行、通用 OCAF 编辑、移动浏览器内存限制，以及没有公开
操作的 OCCT toolkit 不属于 v1 能力范围。详见[能力矩阵](docs/capabilities.zh-CN.md)
和[宿主支持](docs/hosts.zh-CN.md)。
