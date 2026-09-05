# 快速开始

[English](getting-started.md) | [文档导航](README.zh-CN.md)

本指南使用 npm 包附带的完整内核。可以先在 Node.js 中熟悉几何 API，
交互应用则使用浏览器 Worker。

## Node.js

要求 Node.js 20 或更高版本。在应用目录中安装：

```sh
npm install occt-worker
```

下面的程序使用 `model.mjs` 文件名，可通过 `node model.mjs` 运行：

```js
import { readFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const scope = await kernel.beginScope();

try {
  const base = await scope.makeBox([100, 60, 4]);
  const tool = await scope.makeCylinder(8, 4, { origin: [50, 30, 0] });
  const cut = await scope.booleanCut(base, [tool]);

  const bounds = await kernel.bbox(cut.shape);
  console.log(bounds.min, bounds.max);
} finally {
  await scope.end();
}
```

包围盒大约从 `[0, 0, 0]` 到 `[100, 60, 4]`，几何容差可能带来微小差异。
创建形状时调用 `scope` 上的方法；查询、网格化和导出则调用 `kernel` 上的方法。

`DirectClient` 返回 Promise，但 WASM 计算仍在调用线程中同步执行。
耗时操作会阻塞该线程。Node.js Worker 的接入方式见
[宿主适配示例](hosts.zh-CN.md#nodejs-worker_threads-集成)。

## 浏览器 Worker

把包内完整的 `dist/` 目录和 `wasm/occt-worker.wasm` 发布为应用的静态文件。
例如在 URL `/occt-worker/` 下提供以下目录：

```text
occt-worker/
  dist/                    (包内完整的 dist 目录)
    index.js
    worker-entry.js
    ...
  occt-worker.wasm
```

在页面加载的 ES 模块中运行：

```js
import { WorkerClient } from "/occt-worker/dist/index.js";

const response = await fetch("/occt-worker/occt-worker.wasm");
if (!response.ok) throw new Error("WASM download failed: " + response.status);

const kernel = await WorkerClient.create(
  () => new Worker("/occt-worker/dist/worker-entry.js", { type: "module" }),
  await response.arrayBuffer(),
);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([10, 20, 30]);
    const mesh = await kernel.tessellate(box);
    console.log(mesh.positions.length / 3, mesh.indices.length / 3);
  } finally {
    await scope.end();
  }
} finally {
  kernel.close();
}
```

通过 HTTP(S) 提供文件，并配置正确的 JavaScript 和 WASM MIME 类型。
浏览器模块导入需要服务器 URL 或 import map。使用打包工具时，应使用该工具生成的
Worker 和资源 URL；`occt-worker/worker` 这样的包导出本身不代表服务器上的文件地址。

此示例使用普通缓冲区即可运行。共享缓冲区和协作取消需要额外配置
[跨源隔离](hosts.zh-CN.md#sharedarraybuffer-与跨源隔离)。

仓库中的[浏览器示例](../examples/browser/index.html)使用本地 `dist/` 和 `wasm/`。
在源码目录中先运行 `npm ci` 和 `npm run build`，再通过 HTTP 服务打开它。

## 资源生命周期

只在作用域有效期间使用其中的形状。上面示例中的 `finally` 确保几何操作抛错时也会清理资源。

- `scope.end()` 释放该作用域内的全部形状。
- `kernel.release(shape)` 释放单个形状。
- `kernel.releaseAll()` 释放客户端的所有作用域、形状和内核缓冲区。
- `WorkerClient.close()` 终止 Worker，并拒绝尚未完成的请求。
- `DirectClient` 没有 `close()` 方法。结束作用域后，在不再需要整个实例时解除对客户端的引用。

Worker 重建后，之前的形状句柄全部失效。应创建新作用域，重新构造或导入模型。
相关行为见[错误与取消](api.zh-CN.md#错误取消与限制)。

## 查询可用操作

对上述客户端，`initialize()` 返回实际加载的 WASM 所提供的操作：

```js
const capabilities = await kernel.initialize();
console.log(capabilities.ops);
```

需要更小的能力集合时，参阅 [Profile](architecture.zh-CN.md#profile)。
`SharedClient.initialize()` 和 `GeometryEngine.capabilities()` 还会包含已配置、
但可能尚未加载的操作，区别见[能力查询](architecture.zh-CN.md#能力查询)。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 导入时找不到 `dist/` | 源码目录中先运行 `npm ci` 和 `npm run build`。 |
| Worker 或 WASM 加载失败 | 检查 HTTP 状态码、文件路径、MIME 类型和浏览器控制台。 |
| 操作不可用 | 检查 `capabilities.ops` 和所选 Profile，并使用同一版本的客户端与 WASM。 |
| 清理或重建后出现 `InvalidHandle` | 重新创建形状；保留句柄数字不能恢复形状。 |
| 无法使用共享缓冲区 | 检查 `crossOriginIsolated` 和宿主文档中的响应头。 |
| Profile 下载后哈希不匹配 | 使用与已安装清单一致的产物。本地重建时，通过 `baseUrl` 指向本地产物目录。 |

后续可阅读 [API](api.zh-CN.md)、[文件交换](exchange.zh-CN.md)或
[参数化建模](parametric.zh-CN.md)。修改内核本身请阅读[构建与测试](building.zh-CN.md)。
