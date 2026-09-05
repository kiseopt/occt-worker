# 工作流选择

[English](workflows.md) | [文档导航](README.zh-CN.md) | [可运行示例](../examples/README.zh-CN.md)

应按完整工作流所需的操作选择运行方式。创建零件并显示时，建模 Profile 可能已经足够；
如果还要导入源 STEP 文件，就需要把文件交换能力一起考虑。

## 常见组合

| 工作流 | 建议起点 | 原因 |
| --- | --- | --- |
| 打开 STEP/BREP 并显示形状 | `preview` | 包含形状交换、拓扑查询和网格化。 |
| 构造几何、执行布尔并显示 | `mesh` | 包含核心建模和网格化。 |
| 计算几何，无需显示或常规文件交换 | `core-modeling` | 包含构造、布尔、分析和修复。 |
| 转换受支持的 CAD 与网格文件格式 | `exchange` | 包含形状、文档和网格文件交换，仍需遵守各格式限制。 |
| 导入 STEP、编辑、显示，再导出 STEP | 完整独立内核或 `full-profile` | 一个实例提供所需的全部操作，统一保存形状。 |
| 在上述流程中按需加载操作模块 | `SharedClient` | Main 与已加载的 Side 共用形状；Side 驻留到整个实例被丢弃。 |
| 使用独立 Profile Worker 完成上述流程 | `GeometryEngine` 配合 `exchange` 和 `mesh` | 引擎路由操作，并在两个实例间复制所需形状。 |
| 查看器与编辑器一次只保留一个 | `SingleRuntimeSession` 配合所需 Profile 工厂 | 切换会关闭旧实例，需要重新导入或计算几何。 |

`mesh` 包含 `core-modeling`，`modeling-viewer` 是其别名。`preview` 和 `exchange`
选择其他操作组合。精确范围见 [Profile 能力表](profile-capabilities.generated.zh-CN.md)，
文件行为见[文件交换](exchange.zh-CN.md)。

## 导入、编辑、显示、导出

[可运行工作流](../examples/profiles/workflow.mjs) 从内置的
100 x 60 x 8 mm [STEP 安装板](../examples/fixtures/mounting-plate.step) 开始。
原模型已有四个安装孔，示例增加中心孔，再返回网格和 STEP 字节。
函数返回前会释放全部形状并关闭运行时。

| 阶段 | API 调用 | 完整内核 | `exchange + mesh` |
| --- | --- | --- | --- |
| 导入安装板 | `scope.importSTEP()` | 同一个实例 | `exchange` |
| 构造刀具 | `scope.makeCylinder()` | 同一个实例 | `mesh` |
| 切出中心孔 | `scope.booleanCut()` | 同一个实例 | 将导入的安装板复制到 `mesh`，再切孔 |
| 生成显示数据 | `kernel.tessellate()` 和 `tessellateEdges()` | 同一个实例 | `mesh` |
| 导出结果 | `kernel.exportSTEP()` | 同一个实例 | 将编辑后的形状复制到 `exchange`，再导出 |

启动[示例服务](../examples/README.zh-CN.md)后，可调用两条路径：

```js
const { runWorkflow } = await import("/examples/profiles/workflow.mjs");
const profiles = await runWorkflow({ mode: "profiles", radius: 7 });
const full = await runWorkflow({ mode: "full", radius: 7 });
console.log(profiles.volume, full.volume, profiles.bounds);
```

示例注册官方 `exchange` 和 `mesh` 工厂，再用 `EngineCompatClient` 包装引擎，
两种模式便可使用相同的作用域 API 完成建模。单独的 `mesh` Profile 无法导入或导出 STEP。
选择 Profile 不会改变所请求的几何或容差。

## 组合 Profile 的成本

对于这个模型，独立 Profile 路径会复制两次几何：先把导入的安装板复制到建模实例，
再把编辑结果复制回文件交换实例。每次传输都需要序列化 BREP、检查传输封装，
并在目标实例中重新构造 OCCT 对象。来源对象会保留到被释放为止。

因此，两个 Profile Worker 可能同时保留两份内核、来源形状、复制后的形状和临时传输字节。
它们的下载合计也可能大于完整内核。先比较自动生成的
[下载体积](artifact-sizes.generated.zh-CN.md)，再使用实际模型在目标设备上测量启动时间、
内存占用和编辑延迟。

共享 Main/Side 可以避免这些跨实例复制。Main 下载包含 OCCT 依赖，已加载的 Side 持续驻留。
比较时，应将 Main、JS 胶水文件和实际需要的 Side 一起计入。

应用始终同时需要全部阶段时，完整内核的加载和形状管理较直接。
需要独立运行时，或不同工作流分别使用不同能力范围时，可以采用独立 Profile。
形状归属和切换行为见[架构说明](architecture.zh-CN.md)。

## 验证与范围

`npm run test:examples` 会运行两种模式，检查体积和包围盒，
通过 `preview` 重新导入导出的 STEP，并核验最小示例的资源清理。
测试还覆盖查看器下载和错误恢复。

示例仅交换几何。需要装配层级、名称、颜色或其他元数据的应用，应使用文档 API，
并在编辑过程中明确保留这些元数据。刀具位置按内置安装板设定，处理其他源模型时应调整。
