# 运行时架构

[English](architecture.md) | [文档导航](README.zh-CN.md)

应用调用 TypeScript 方法，客户端把操作发送给编译好的 OCCT 内核，再把结果转换成句柄或
类型化数组。每个内核实例拥有自己的几何对象和内存。

内核有三种加载方式：完整的单个 WASM、Worker 中的固定 Profile，以及按需加载操作模块的共享 Main。

## 运行方式

### 完整独立内核

`DirectClient.create(wasm)` 在调用线程上运行完整内核。
`WorkerClient.create(factory, wasm)` 在 Worker 中运行，并将请求排队。
两者都使用 `wasm/occt-worker.wasm`，Wasmtime 使用该文件的转换版本。

每个实例管理自己的形状。即使两个客户端加载相同文件，它们的形状句柄也不能互用。

### 独立 Profile

Profile 是编译进一个 WASM 文件的一组命名操作。
`createProfileClient(profile, options)` 会立即在 Worker 中启动该 Profile。

`createWorkerProfileRuntime(options)` 返回一个创建函数，调用它时才启动 Worker。
`GeometryEngine` 据此在首次使用时加载 Profile，也可以同时保留多个 Profile，
在路由操作时把几何复制到需要它的实例中。

`EngineCompatClient` 接受 `GeometryEngine`，提供 `ShapeScope` 和
`ParametricModel` 所使用的 `BaseClient` API。示例见[API 指南](api.zh-CN.md#客户端与生命周期)。

### 共享 Main 与 Side

`SharedClient` 先加载 `shared-main.mjs` 和 `shared-main.wasm`，再在首次请求某个操作时
加载对应 Side。Side 共享 Main 的内存、分配器、函数表和形状存储，
因此一个 Side 创建的形状可以直接交给另一个 Side。

`SharedClient` 已继承 `BaseClient`，直接提供作用域、查询和导出。
它在创建它的线程中运行。放入 Worker 时，需要应用提供 Worker 及其消息接口。

Side 依次加载，同一 Side 的并发请求共用一次加载。只有注册成功的 Side 才计入已加载列表。
加载后，Side 会一直驻留到整个实例被丢弃。

Main 包含 OCCT 依赖，因此按需加载 Side 不保证首次下载一定比独立 Profile 小。
比较时应以[产物清单](../protocol/artifacts.json)中的实际文件为准。

## Profile

| Profile ID | 操作范围与用途 |
| --- | --- |
| `preview` | STEP/BREP 形状交换、格式探测、拓扑查询，以及查看模型所需的网格化。 |
| `core-modeling` | 几何构造、建模、布尔、分析和修复。包含内部 BREP 传输，不含网格化和常规文件交换。 |
| `mesh` | 核心建模，加上网格化和三角化数据的检查、编辑、修复。 |
| `modeling-viewer` | `mesh` 的别名，使用相同产物。 |
| `exchange` | 形状、文档和网格文件交换，不含通用建模。 |
| `full-profile` | 全部协议操作，产物文件名为 `full.wasm`。 |

精确范围见生成的 [Profile 能力表](profile-capabilities.generated.zh-CN.md)。
Profile 选择操作范围，不决定几何精度。

独立版文件和 `full-profile` 都提供完整操作集，但属于不同的分发产物。
共享实例加载所需 Side 后，也能提供完整操作集。

## 形状归属与传输

### 客户端句柄

`ShapeHandle` 标识某个客户端实例内的形状，同时记录该客户端的运行代次，
实现中称为 `epoch`。Worker 重建会改变代次，使旧句柄全部失效。

作用域拥有形状。结束作用域时，会释放其中剩余的形状和中间结果。
原始数字句柄不包含客户端身份，交给另一个实例时，可能恰好指向不相关的形状。
应用代码应使用带类型和来源检查的方法。

### GeometryEngine 引用

`GeometryEngine` 返回 `EngineShapeRef`。它代表一个逻辑形状，可以在多个 Profile
中拥有副本；每个副本在实现中称为 placement。

跨 Profile 使用形状时，引擎导出 BREP 字节，加上包含版本、构建系列、长度和校验值的头部，
再导入目标 Profile 的新作用域。来源形状仍然保留。

副本是新的 OCCT 对象。引擎保留逻辑身份，原生对象身份和操作历史不会随之迁移。
来源和目标副本可能同时占用内存。

引擎在发送请求前及接收结果后检查运行代次。如果准备或执行期间发生重建，
请求会失败，旧运行时的结果不会被发布。作用域清理同样检查代次，
避免误关新运行时复用相同 ID 的作用域。

一个操作的全部输入必须位于同一个可执行它的 Profile。批处理不会被拆到多个 Profile。
`ref.releasePlacement()` 释放单个副本，`engine.releaseShape(ref.logicalId)` 释放
该逻辑形状的全部副本，`engine.close()` 关闭全部运行时。

内部传输适用于配套构建的 Profile。公开 BREP 缓存有更严格的身份要求，见
[协议中的缓存规则](protocol.zh-CN.md#交换与缓存)。

## 关闭与切换

| API | 行为 |
| --- | --- |
| `scope.end()` | 释放作用域拥有的形状。 |
| `client.releaseAll()` | 清理客户端的所有作用域、形状和内核缓冲区。 |
| `WorkerClient.close()` | 终止 Worker，拒绝未完成请求，使旧句柄失效。 |
| `SharedClient.close()` | 停用客户端并使句柄失效。若由应用放入 Worker，还需终止该 Worker 才能丢弃已加载模块。 |
| `GeometryEngine.close()` | 直接关闭已启动的运行时。自定义运行时没有 `close()` 时，改为发送 `releaseAll`。 |
| `SingleRuntimeSession.close()` | 拒绝尚未完成的调用并关闭当前运行时。 |

`DirectClient` 没有 `close()`。释放形状和缓冲区后，需要解除对客户端的引用，
实例才有机会被垃圾回收。结束作用域和 `releaseAll()` 都不会缩小仍在使用的 WASM 内存。

`SingleRuntimeSession.switchProfile()` 适合一次只保留一个 Profile 的应用。
它先拒绝未完成的调用，等待底层操作结束，关闭原运行时，再创建替代运行时。
需要限制等待时间时，应给操作设置超时。切换本身不会中断卡住的操作。
替代运行时创建失败后，会话关闭。

切换后需要在新运行时中重新加载或计算几何。`GeometryEngine` 则允许多个 Profile 同时运行。

## 加载与校验

npm 包包含独立版二进制、TypeScript 编译结果和清单。
共享模块与独立 Profile 作为单独发布附件提供。本地重建后应使用本地 URL；
仓库里的修改不会改变已发布附件。

`resolveArtifact(descriptor, options)` 只返回 URL，优先级依次为：

1. `options.resolve`；
2. `options.baseUrl`；
3. `options.defaultBase`；
4. `descriptor.url`；
5. 配置的默认发布地址。

正式的独立 Profile 在启动 Worker 前核验清单哈希，随后核对实际操作集与所选 Profile。
自定义描述符也可声明哈希及预期协议、ABI、构建系列。这些声明用于检查，
仍需要调用方选取相互兼容的文件。

共享加载器检查构建系列、注册结果和已加载操作集，不会自动按清单哈希验证 Main 和 Side 下载。
部署时应从可信位置一起提供这些文件；需要校验下载内容的应用，应在资源分发层完成校验。

默认的独立 Profile 浏览器加载器按 URL、产物名称和 SHA-256 缓存字节，
每次命中后重新验证，损坏时重新下载。自定义 `loadArtifact` 和共享加载不使用该缓存，
已编译模块也不会被持久化。

## 内存

产物大小表示下载字节数。`stats().wasmMemorySize` 表示线性内存容量，
活动形状和缓冲区数量则描述内核管理的分配。这些值都不能单独代表整个进程的内存占用。

WASM 内存增长后，通常会保持最大容量，直到实例被丢弃。
浏览器还会保留编译代码、JavaScript 对象和图形数据。
选择 Profile 时，应使用典型模型在目标设备上测量。

Worker 可以隔离请求队列，并从 JavaScript 能观察到的故障中恢复，
但不保证拥有独立的操作系统进程。内存压力可能同时终止页面和 Worker。
未完成的加载标记也不能证明是内存不足，环境限制见[宿主支持](hosts.zh-CN.md)。

## 能力查询

| 查询 | 含义 |
| --- | --- |
| `DirectClient.initialize()` 或 `WorkerClient.initialize()` | 已加载内核实际提供的操作。 |
| `SharedClient.initialize()` | 配置的全部操作，包括尚未加载的 Side。 |
| `SharedClient.request("capabilities", {})` | Main 中当前已经注册的操作。 |
| `GeometryEngine.capabilities()` | 已注册 Profile 配置支持的操作，不会启动或探测运行时。 |
| `GeometryEngine.probeProfile(id)` | 必要时启动该 Profile，读取实际能力。 |

## 源码组织

```text
TypeScript 方法 -> 协议请求 -> C++ 操作实现 -> OCCT
```

[protocol/modules.json](../protocol/modules.json)按用途组织操作，并为构建单元指定 C++ 源码和
OCCT 依赖。Profile 选择构建单元，共享映射则把操作分配给 Side。
生成器据此输出 CMake 定义、Profile 类型、路由数据和能力表。

操作结构和默认值来自 [operation-contracts.json](../protocol/operation-contracts.json)，
发布文件身份来自 [artifacts.json](../protocol/artifacts.json)。
需要更新哪些生成文件和二进制，见[构建指南](building.zh-CN.md)。
