# 可运行示例

[English](README.md) | [项目介绍](../README.zh-CN.md) | [工作流选择](../docs/workflows.zh-CN.md)

## 启动模型演示

在源码目录中使用 Node.js 20+ 运行：

```sh
npm ci
npm run build
npm run demo
```

打开终端打印的地址，默认是 `http://127.0.0.1:4173/`，端口被占用时自动换用下一个端口。
服务只绑定本机，内核、Three.js 和 Lucide 均从本地文件加载，运行时不会从 CDN 下载模块。

源码目录需包含 `wasm/occt-worker.wasm` 和 `artifacts/` 中的配套文件。
重建内核后，应更新清单并运行 `npm run build`，再打开演示。
步骤见[构建与测试](../docs/building.zh-CN.md)。npm 包附带完整独立内核；
使用已安装的 npm 包时，Profile 和共享模块需要另行取得。

![查看器中的 OCCT 安装支架](../docs/images/model-viewer.png)

演示默认显示 `mesh` Profile 计算出的支架。还可切换到 STEP 安装板、共享模块构造的法兰，
以及“导入 STEP 后增加中心孔”的工作流。工作流可选择 `exchange + mesh` 或完整独立 Worker。

拖动模型进行旋转，滚轮或触摸手势调整缩放，点击表面可选中对应的 CAD 面。
显示控件可切换边线、线框、颜色和自动旋转。修改孔半径后重新构建，即可计算新几何。
打开 STEP 使用 `preview` Profile；切换到其他示例会恢复该示例的内置模型。

所有示例都可以从显示的三角网格下载 STL。preview、shared 和工作流还可以下载 STEP。
`mesh` Profile 提供建模和网格化，因此该示例只提供 STL 下载。STL 不记录单位，
本示例使用毫米。下载文件保留模型原始坐标，查看器中的居中显示不会改变导出坐标。

界面显示的构建时间包含加载、编译、计算和导出；浏览器缓存和此前运行情况都会影响结果，
因此它不能作为严格的性能基准。

## 最小分层示例

每个模块都会在结束作用域、关闭客户端后返回已复制的网格或文件数据，不返回仍存活的形状句柄。
源码中的导入使用仓库内的相对 `dist/` 路径；应用使用已安装的包时，从 `occt-worker` 导入。

### preview

[preview.mjs](profiles/preview.mjs) 加载一个 Profile Worker，导入 STEP、网格化、导出，
并在 `finally` 中清理。启动本地服务后，可以在浏览器模块或控制台中调用：

```js
const { runPreview } = await import("/examples/profiles/preview.mjs");
const result = await runPreview();
console.log(result.bounds, result.mesh.indices.length / 3, result.stats);
```

传入 `{ data: stepArrayBuffer }` 可读取自己的 STEP 文件。这是形状交换示例，
装配名称、颜色和层级需要使用文档交换接口。

### mesh

[mesh.mjs](profiles/mesh.mjs) 构造底板和立板，将它们合并后切出四个孔，再生成面网格和边线：

```js
const { runMesh } = await import("/examples/profiles/mesh.mjs");
const result = await runMesh({ radius: 6 });
console.log(result.volume, result.mesh.positions, result.stats);
```

按示例零件的尺寸，孔半径限定为 2-10 mm。[host.mjs](profiles/host.mjs) 包含 Worker 地址，
以及收集面网格、边线和包围盒的三次调用。通过 `host` 参数可覆盖 `baseUrl`、`createWorker`
和 `loadArtifact`，适配其他部署目录或宿主。

### SharedClient

[shared.mjs](profiles/shared.mjs) 创建 `SharedClient`，构造法兰并导出 STEP，
在 `finally` 中释放形状、关闭客户端。共享内核在调用线程计算，演示通过
[job.mjs](viewer/job.mjs) 在 Worker 中运行这个模块，任务结束后终止 Worker，丢弃已加载的 Main 和 Side。
最小浏览器调用如下：

```js
const worker = new Worker("/examples/viewer/job.mjs", { type: "module" });
worker.onmessage = ({ data }) => {
  if (data.type === "stage") return;
  try {
    if (data.type === "error") console.error(data.message);
    else console.log(data.result.mesh, data.result.loadedSides, data.result.stats);
  } finally {
    worker.terminate();
  }
};
worker.onerror = (event) => {
  console.error(event.message);
  worker.terminate();
};
worker.postMessage({ example: "shared", options: { radius: 6 } });
```

完整演示还提供 90 秒超时、取消、下载控件，以及过期结果检查。
Main 本身包含 OCCT 依赖，比较加载方案时请结合[体积表](../docs/artifact-sizes.generated.zh-CN.md)。

## STEP 工作流

[workflow.mjs](profiles/workflow.mjs) 导入安装板、切出中心孔、生成网格，再导出 STEP。
两种运行方式执行相同的操作：

```js
const { runWorkflow } = await import("/examples/profiles/workflow.mjs");
const isolated = await runWorkflow({ mode: "profiles", radius: 7 });
const full = await runWorkflow({ mode: "full", radius: 7 });
console.log(isolated.volume, full.volume);
```

刀具位置按内置的 100 x 60 x 8 mm 安装板设定，处理其他模型时应调整刀具位置和深度。
能力范围、形状传输和内存取舍见[工作流选择](../docs/workflows.zh-CN.md)。

## 源码与部署

| 文件 | 用途 |
| --- | --- |
| [viewer/index.html](viewer/index.html)、[main.mjs](viewer/main.mjs)、[style.css](viewer/style.css) | 模型查看器与控件 |
| [viewer/job.mjs](viewer/job.mjs) | 每次计算使用一个任务结束后即关闭的 Worker |
| [profiles/](profiles/) | 可运行的客户端示例 |
| [fixtures/mounting-plate.step](fixtures/mounting-plate.step) | 由 OCCT 生成的模型，无需下载外部模型 |
| [generate-example-model.mjs](../scripts/generate-example-model.mjs) | 模型的生成源码；运行 `npm run examples:fixture` |
| [serve.mjs](serve.mjs) | 配置 WASM 和模块 MIME 类型的本地静态服务 |
| [browser/index.html](browser/index.html) | 原有共享缓冲区传输冒烟示例 |
| [node-batch.mjs](node-batch.mjs) | 原有 Node.js 批处理示例 |

静态部署时保留 `examples/`、`dist/`、`wasm/`、`artifacts/`、`node_modules/three/`
和 `node_modules/lucide/` 的相对目录，或调整 import map 与资源地址。
本地服务仅开放示例所需资源及这两个依赖。使用打包工具时，应换成该工具生成的 Worker 和资源地址。
Three.js（MIT）和 Lucide（ISC）是查看器的开发依赖，分发它们的文件时保留相应许可证通知。

查看器使用普通缓冲区，无需跨源隔离。原有传输冒烟示例使用共享缓冲区，
提供的本地服务已配置所需隔离响应头。Three.js 渲染需要 WebGL2。

## 验证

```sh
npx playwright install chromium
npm run test:examples
npm run docs:check
```

`test:examples` 运行分层示例和两种工作流，检查体积、STEP 往返交换、资源清理、下载、
错误恢复、取消，以及桌面和手机尺寸的渲染。截图保存到 `build/examples/`。
可用 `-- --browser=firefox` 或 `-- --browser=webkit` 选择其他已安装的浏览器，
用 `-- --update-screenshot` 更新本指南的截图。

Firefox 测试会启用软件 WebGL，以适配 Windows 无界面运行环境。
Windows 无界面 WebKit 在调整视口后，可能不再将 WebGL 画布合成到截图，尽管绘图缓冲区仍包含模型。
该环境会按每个手机尺寸重新加载页面；Chromium 和 Firefox 还覆盖同一页面的尺寸变化。
这些测试使用模拟视口，移动设备仍需在其实际浏览器中验证。
