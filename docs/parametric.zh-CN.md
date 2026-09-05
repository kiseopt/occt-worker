# 参数化建模

[English](parametric.md) | [文档导航](README.zh-CN.md) | [API](api.zh-CN.md)

`ParametricModel` 在 TypeScript 中管理参数和建模步骤，并通过客户端调用内核。
它需要底层客户端具备模型所用的操作；`DirectClient`、`WorkerClient`、
`SharedClient`，以及连接 `GeometryEngine` 的 `EngineCompatClient` 都可提供该接口。

## 修改参数并重算

安装包后，在 Node.js ES 模块中运行：

```js
import { readFile } from "node:fs/promises";
import { DirectClient, ParametricModel } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const model = new ParametricModel(kernel, {
  parameters: { width: 10, depth: "width * 2" },
  features: [{ id: "base", type: "box", size: ["width", "depth", 3] }],
});

try {
  await model.recompute();
  console.log(await kernel.bbox(model.getShape("base")));
  model.setParameter("width", 15);
  await model.recompute();
  console.log(await kernel.bbox(model.getShape("base")));
} finally {
  await model.dispose();
}
```

首次包围盒尺寸约为 10 × 20 × 3，修改后约为 15 × 30 × 3。
每次成功重算会替换旧作用域，之前取得的形状句柄随后失效，需要重新调用 `getShape()`。
模型拥有重算产生的形状；结束使用时调用 `model.dispose()`。

模型定义序列化保存参数和步骤，不保存有效的内核句柄。
恢复后需要在当前客户端上重算。串行化的特征定义不作为单条协议请求发送给 WASM。

## 特征图与序列化

`ParametricModel` 在任意 `BaseClient` 之上提供可序列化特征层：

- 表达式支持命名参数和不依赖 `eval` 的算术运算；
- 特征依赖按拓扑排序，循环依赖会被拒绝；
- `recompute()` 在新作用域中构建，并原子发布结果；
- 并发重算和释放操作会串行执行；
- 序列化输出使用 `schemaVersion: 1`；`fromJSON()` 会迁移原始无版本格式，并拒绝未知的未来版本；
- 特征可标记为 `suppressed`；`getFeatureDiagnostics()` 返回上次重算的 `ok`、`suppressed` 或 `failed` 状态。

## 持久子形状引用

可选的 `subshapeReferences` 用于命名特征中的面或边：

- `initialIndex` 只在第一次成功重算时捕获持久签名。后续重算忽略该索引，改为按几何类型和父形状归一化后的子形状边界进行唯一匹配。
- `source: "id"` 沿唯一的特征历史路径跟随已有引用。布尔、圆柱孔、去特征、拉伸、旋转、放样、管道和 pipe-shell 扫掠、圆角、倒角、缝合、形状修复、同域统一及变换会自动提供可用的 OCCT 历史。
- OCCT 不提供辅助 pipe-shell 脊线的历史，因此该拓扑明确标记为未映射。删除或未映射的来源变为 `missing`，一对多映射变为 `ambiguous`。
- 对称候选确实需要按原始拓扑顺序选择时，可设置 `disambiguation: "initialIndex"`。默认行为仍是拒绝歧义。
- 操作有意替换曲线或曲面类型、且归一化边界仍唯一时，可设置 `allowGeometryReplacement: true`。未显式启用时，几何类型变化仍视为 `missing`。
- 圆角、倒角、抽壳、拔模、局部拉伸/旋转和去特征的选择字段接受 `{ reference: "id" }`。解析后的引用必须属于该特征输入，且拓扑类型符合要求。
- 引用缺失或存在歧义时，下游特征失败，不会发布部分重算结果。
- `getSubshapeReference()` 返回当前受作用域管理的句柄；`getSubshapeReferenceDiagnostics()` 返回 `resolved`、`missing` 或 `ambiguous` 状态及候选索引；`resolvePersistentSubshape(source, historyChain)` 用于显式组合历史。

签名匹配适用于保持归一化位置的尺寸变化和均匀拓扑变化，但不是缺少 OCCT 历史时的通用 B-Rep 命名算法。按初始索引消歧要求拓扑顺序稳定；允许几何类型替换则要求边界唯一。

## 特征定义与装配

- 基元特征包括长方体、圆柱、球体、圆锥、环面和楔体；轮廓特征包括多边形和面。
- 建模特征包括拉伸、旋转、放样、管道和 pipe-shell 扫掠、圆角、倒角、抽壳、偏移、拔模、局部拉伸、圆柱孔、去特征、平移、旋转、缩放、镜像、一般仿射变换，以及布尔切除/融合/求交。
- 可选的可序列化 `document` 定义带索引的零件和装配节点。重复零件节点可引用同一特征作为组件实例，并携带参数驱动变换、产品名称、RGBA 颜色、图层、可见性、物理与 PBR 材质及验证属性。
- `recompute()` 完成后，`toSTEPDocumentDefinition()` 将特征 ID 和变换表达式解析为 `exportSTEPDocument()` 与 `exportXCAF()` 接受的文档定义。

## 自由形几何与草图

- 参数化 `bezierCurve`、`bsplineCurve`、`bezierSurface` 和 `bsplineSurface` 特征可序列化自由形控制几何，并解析每个控制点坐标中的表达式。对应 `ShapeScope` 构造器支持时，也可使用有理权重、BSpline 次数、节点、重数、周期性标志和构造容差。
- `solveSketch()` 接受可序列化的二维直线、圆、圆弧和 BSpline 实体。几何约束包括 `coincident`、`fixed`、`horizontal`、`vertical`、`parallel`、`perpendicular`、`tangent`、`concentric`、`symmetry`、`equalLength` 和 `equalRadius`；尺寸约束包括 `distance`、`length` 和 `radius`。
- 结果包含收敛状态、残差、迭代次数、自由度和逐约束残差诊断。
- 相切约束适用于直线、圆和圆弧组合。BSpline 端点可以参与点引用约束，但 BSpline 相切不在此求解器范围内。未知约束和不支持的实体组合会被拒绝。
- 构造实体参与求解但不出现在结果中。参数化 `sketch` 会解析尺寸表达式，并把结果放置在任意三维平面上。
- 不提供 `profiles` 时，草图输出一条线框；有序轮廓会输出组合和稳定的 `sketchId.profileId` 线框引用，可直接用作 `face.outer` 和 `face.holes`。

特征图还支持缝合、形状修复、同域统一、截面和分割操作。
