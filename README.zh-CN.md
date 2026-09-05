# occt-worker

在 Node.js 和浏览器 Worker 中使用 OCCT 建模，通过 WebAssembly 和 TypeScript API
完成几何计算。

[![CI](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml/badge.svg)](https://github.com/kiseopt/occt-worker/actions/workflows/ci.yml)
[![npm 版本](https://img.shields.io/npm/v/occt-worker.svg)](https://www.npmjs.com/package/occt-worker)

[English](README.md) | [文档导航](docs/README.zh-CN.md) | [快速开始](docs/getting-started.zh-CN.md)

无需安装原生 CAD 应用，即可创建实体、进行布尔运算和圆角处理、查询几何、生成网格及交换文件。
支持 STEP、IGES、BREP、STL、OBJ、PLY、VRML、glTF/GLB 和 XCAF。

包中还提供参数与特征模型、二维草图求解器和装配定义。具体范围见[能力与限制](docs/capabilities.zh-CN.md)。

## 安装并运行

使用 Node.js 20 或更高版本。示例需在 ES 模块中运行：文件扩展名使用 `.mjs`，
或在项目中设置 `"type": "module"`。

```sh
npm install occt-worker
```

```js
import { readFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const wasm = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(wasm);
const scope = await kernel.beginScope();

try {
  const plate = await scope.makeBox([100, 60, 4]);
  const hole = await scope.makeCylinder(8, 4, { origin: [50, 30, 0] });
  const cut = await scope.booleanCut(plate, [hole]);
  console.log(await kernel.bbox(cut.shape));
} finally {
  await scope.end();
}
```

这段代码会在板件上切出一个圆柱孔。形状由创建它的作用域管理；
结束作用域时，会一并释放最终形状和中间结果。

`DirectClient` 在调用线程上执行几何计算。交互应用中的耗时操作应使用
[`WorkerClient`](docs/getting-started.zh-CN.md#浏览器-worker)，让主线程继续响应界面操作。

## 选择客户端

| 需求 | 入口 |
| --- | --- |
| 在 Node.js 脚本中运行完整内核 | `DirectClient` |
| 在 Worker 中运行完整内核 | `WorkerClient` |
| 在 Worker 中加载固定的一组操作 | `createProfileClient` |
| 在同一个内核实例中按需加载操作模块 | `SharedClient` |
| 协调多个独立内核 | `GeometryEngine`；通过 `EngineCompatClient` 使用作用域 API |

npm 包包含独立版 WASM 及其 Wasmtime 版本。Profile 和共享模块文件作为单独的发布附件提供。
[架构说明](docs/architecture.zh-CN.md)介绍它们的加载方式、内存使用和形状归属。

## 使用计算结果

`tessellate()` 返回位置、法线、三角形索引和面分组的类型化数组，可以交给
[Three.js](https://threejs.org/) 或其他渲染器。面分组用于把选中的三角形对应回 CAD 面。

文件导入导出、元数据和配套资源见[文件交换](docs/exchange.zh-CN.md)。
参数、特征重算和草图约束见[参数化建模](docs/parametric.zh-CN.md)。

## 支持范围

- 支持 Node.js 20+；测试覆盖桌面 Chromium、Firefox 和 WebKit。
- Wasmtime 使用独立的 `occt-worker/wasm/wasmtime` 导出。
- 浏览器中的共享缓冲区和协作取消需要跨源隔离。
- Worker 重建后，旧形状句柄失效，需要重新导入或计算模型。
- 移动浏览器和 WebView 需要在目标设备上验证。
- 当前 API 不包含通用 OCAF 编辑和 OCCT 并行执行。

环境配置见[宿主支持](docs/hosts.zh-CN.md)，资源释放和错误处理见[API 指南](docs/api.zh-CN.md)。

## 开发

检出源码后，构建 TypeScript 包并运行测试：

```sh
git clone --recurse-submodules https://github.com/kiseopt/occt-worker.git
cd occt-worker
npm ci
npm test
```

仓库包含预编译 WASM。修改 C++ 或协议后，需要重建相关文件，步骤见
[构建与测试](docs/building.zh-CN.md)和[贡献指南](CONTRIBUTING.zh-CN.md)。

## 项目信息

[变更记录](CHANGELOG.zh-CN.md) | [问题反馈](https://github.com/kiseopt/occt-worker/issues) |
[发布版本](https://github.com/kiseopt/occt-worker/releases) |
[安全政策](SECURITY.zh-CN.md) | [行为规范](CODE_OF_CONDUCT.zh-CN.md)

项目代码和文档采用 [Apache-2.0](LICENSE-APACHE-2.0.txt)。
分发的二进制还包含 OCCT 等依赖，适用各自的许可证。再分发前请阅读
[许可证说明](LICENSES.zh-CN.md)、[通知](NOTICE.zh-CN.md)和[对应源码说明](SOURCE.zh-CN.md)。

本项目独立开发，与 Open Cascade SAS 无关联，也未获其背书。
