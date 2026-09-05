# 宿主支持

[English](hosts.md) | [文档导航](README.zh-CN.md)

完整浏览器示例见[快速开始](getting-started.zh-CN.md#浏览器-worker)。
本文说明宿主适配、取消操作、部署和 Wasmtime。

## 已测试环境

| 环境 | 覆盖范围 |
| --- | --- |
| Node.js 20+ | 直接客户端和 Worker 行为；CI 在 Windows 上使用 Node 22。 |
| 桌面 Chromium、Firefox、WebKit | Worker 接入、故障恢复、产物加载和重复资源清理。 |
| 打包后的 npm 包 | Node.js 和 Chromium 消费者测试。 |
| Wasmtime | 转换后的产物和代表性协议操作。 |

浏览器版本通过 [package.json](../package.json) 中的 Playwright 固定，
工具链和源码版本见 [protocol/artifacts.json](../protocol/artifacts.json)。
桌面浏览器测试不能证明移动 Safari 或 Android WebView 可用，对这些环境应进行真机验证。

Node.js 和浏览器使用 `wasm/occt-worker.wasm`，Wasmtime 使用单独版本。
所有实例都需要初始化，包内客户端会自动完成。自定义宿主调用见
[协议](protocol.zh-CN.md#webassembly-串行消息-abi)。

## Node.js worker_threads 集成

Node Worker 使用 `parentPort`，包内 Worker 入口需要浏览器式消息接口。
下面两个 ES 模块完成接口适配，并复用包内的消息处理、进度、取消和缓冲区传输。

Worker 文件 `node-kernel-worker.mjs`：

```js
import { parentPort } from "node:worker_threads";

globalThis.self = {
  addEventListener(type, listener) {
    if (type === "message") {
      parentPort.on("message", (data) => listener({ data }));
    }
  },
  postMessage: (message, transfer) => parentPort.postMessage(message, transfer),
};

await import("occt-worker/worker");
```

同目录中的应用文件 `node-kernel.mjs`：

```js
import { readFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { WorkerClient } from "occt-worker";

const createWorker = () => {
  const worker = new Worker(new URL("./node-kernel-worker.mjs", import.meta.url));
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer),
    addEventListener(type, listener) {
      if (type === "message") worker.on("message", (data) => listener({ data }));
      else worker.on("error", (error) => listener({ error, message: error.message }));
    },
    terminate: () => { void worker.terminate(); },
  };
};

const file = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const kernel = await WorkerClient.create(createWorker, bytes);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([2, 3, 4]);
    console.log(await kernel.massProps(box));
  } finally {
    await scope.end();
  }
} finally {
  kernel.close();
}
```

安装包后运行 `node node-kernel.mjs`，盒体体积为 24。
创建函数每次都返回新的 Worker，因此 `WorkerClient` 能在超时或运行时故障后替换它。

## 取消操作

请求仍在排队时，取消只移除该请求。活动请求的操作有取消检查点，
且宿主可用 `SharedArrayBuffer` 时，可以协作停止计算，并保留 Worker 及其已有句柄。

支持的操作包括形状和边网格化、网格格式交换、VRML，以及 STEP/IGES 形状和 XCAF 文档传输。
操作策略来自 [protocol/modules.json](../protocol/modules.json)。
取消会在检查点被观察到，不保证立即返回。

其他活动操作或没有共享缓冲区时，取消会终止并重建 Worker。
活动请求超时也会重建 Worker，使旧句柄和旧队列失效。
超时从发送请求时开始计时，不包含队列等待和初始化。

## SharedArrayBuffer 与跨源隔离

普通输入缓冲区会被转移给 Worker，随后与调用方分离。
共享输入仍可由两边访问，因此应用在请求使用期间不能修改它。

`requestShared()` 把每份输出从 WASM 内存复制到 `SharedArrayBuffer`。
该宿主缓冲区跨 Worker 传递时无需转移或克隆，但从 WASM 内存取出数据时仍有一次复制。

浏览器共享缓冲区和协作取消需要安全上下文及跨源隔离，localhost 可视为安全上下文。
常用响应头为：

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

在页面中检查 `crossOriginIsolated`。配置后，跨源脚本、Worker 和其他资源还需要适当的
CORS 或资源策略响应头。普通 Worker 请求不要求共享缓冲区。

## 产物部署与缓存

JavaScript、WASM 和产物清单应来自同一次构建。
模块使用 JavaScript MIME 类型，WASM 使用 `application/wasm`。
文件不存在时应返回 HTTP 错误，避免返回应用的 HTML 兜底页面。

默认的独立 Profile 加载器使用浏览器 Cache API 缓存已经验证的字节。
每次命中后核验 SHA-256，损坏时重新下载。共享 Main/Side 和自定义加载器采用不同路径，
见[加载与校验](architecture.zh-CN.md#加载与校验)。

下载更小不代表内存峰值会按同样比例下降。Worker 可能与页面共用操作系统进程，
内存压力可能同时终止两者。`ArtifactLoadAttemptTracker` 能在刷新后报告上次加载未完成，
不能确定失败原因。测量方法见[设备测试](../tests/device/README.md)。

## Wasmtime

使用 `occt-worker/wasm/wasmtime`，它指向 `wasm/occt-worker.wasmtime.wasm`。
主产物使用固定 Emscripten 工具链生成的异常编码；
Wasmtime 构建通过 Binaryen 转换成所固定 Wasmtime 版本支持的异常引用编码。

转换和验证命令见[构建指南](building.zh-CN.md)。
[wasmtime-build.json](wasmtime-build.json)记录测试版本、哈希和覆盖操作。
冒烟测试包括初始化、作用域、基元、布尔、包围盒、网格化、结构化错误和清理。

自定义宿主需要提供 [wasm-surface.json](../protocol/wasm-surface.json) 中列出的导入，
完成一次初始化，再遵循[消息 ABI](protocol.zh-CN.md#webassembly-串行消息-abi)。
仓库的 [Wasmtime 导入实现](../tests/wasmtime/env-stubs.wat)可供嵌入时参考。

`DirectClient` 为时钟、环境和文件描述符提供确定性的导入实现：
写入被丢弃但报告已消费字节数，读取和环境枚举为空，时间从固定值递增。
`occt_worker_progress` 和 `occt_worker_cancelled` 则把支持的算法连接到宿主进度和取消状态。
