# TypeScript API

[English](api.md) | [文档导航](README.zh-CN.md) | [快速开始](getting-started.zh-CN.md)

从包的 `occt-worker` 入口导入公开 API。完整签名由包内的 `dist/index.d.ts`
及其导出的声明文件提供，可以通过编辑器查看。本文解释调用方式、结果和限制。

- [客户端与生命周期](#客户端与生命周期)
- [构造与建模](#构造建模与局部特征)
- [曲线与曲面](#曲线与曲面)
- [查询与诊断](#查询与诊断)
- [网格处理](#网格处理)
- [文件交换](exchange.zh-CN.md)
- [参数化建模](parametric.zh-CN.md)
- [错误与取消](#错误取消与限制)

## 客户端与生命周期

| 入口 | 用途 |
| --- | --- |
| `DirectClient.create(wasm, imports?, hooks?)` | 在调用线程运行已编译内核。 |
| `WorkerClient.create(factory, wasm, options?)` | 在 Worker 中运行，串行调度请求，支持超时恢复。 |
| `createProfileClient(profile, options)` | 在 Worker 中加载固定 Profile，并提供对应的方法类型。 |
| `SharedClient.create(options)` | 加载共享 Main，按操作加载 Side，直接提供 `BaseClient` API。 |
| `new EngineCompatClient(engine)` | 将 `GeometryEngine` 接入作用域、参数模型等高层 API。 |

### 作用域与句柄

创建形状的方法位于 `ShapeScope`，查询、网格化和导出方法位于客户端。
下面的 `kernel` 表示已经初始化的客户端：

```js
const scope = await kernel.beginScope();
try {
  const box = await scope.makeBox([10, 20, 30]);
  const moved = await scope.translate(box, [5, 0, 0]);
  console.log(await kernel.bbox(moved));
} finally {
  await scope.end();
}
```

各方法的返回值有所不同。基元和 `translate()` 等变换默认直接返回 `ShapeHandle`；
布尔操作返回带 `shape` 的对象。变换启用 `includeHistory: true` 后，也返回包含
`shape` 和 `history` 的对象。读取 `.shape` 前，应以方法声明的返回类型为准。

`scope.end()` 释放剩余形状。中间结果不会因为后续操作已经完成而自动释放。
`ShapeHandle` 带有客户端和运行代次信息，不能跨实例或在 Worker 重建后复用。
支持相应语法及运行环境的应用也可以使用 `await using` 管理作用域。

`scope.batch(operations)` 顺序执行多个操作，按协议中声明的结果路径包装形状句柄。
检查返回的 `error` 字段：批处理在首个错误处停止，已完成的结果仍由作用域持有。
具体结果格式见[批处理协议](protocol.zh-CN.md#batch-批量执行)。

`DirectClient` 没有 `close()`；`WorkerClient.close()` 终止 Worker。
共享实例、引擎和会话的清理区别见[关闭与切换](architecture.zh-CN.md#关闭与切换)。

### 使用共享客户端

以下浏览器示例使用[快速开始](getting-started.zh-CN.md#浏览器-worker)中的静态文件目录，
另外在产物目录中提供 Main、加载文件和配套 Side：

```js
import { SharedClient } from "/occt-worker/dist/index.js";

const kernel = await SharedClient.create({
  baseUrl: new URL("/occt-worker/artifacts/", location.href),
  importFactory: async (url) => (await import(url)).default,
});
```

可以直接调用 `kernel.beginScope()`；`EngineCompatClient` 则用于连接 `GeometryEngine`。
几何计算在当前线程执行；放入 Worker 时由应用提供宿主。
初始化和完整性检查的范围见[架构](architecture.zh-CN.md#加载与校验)。

### 使用多个 Profile 的高层 API

以下浏览器示例注册 `mesh` Profile，再将引擎包装成作用域 API。
应用提供的文件路径与[浏览器入门](getting-started.zh-CN.md#浏览器-worker)相同，
另需在 `/occt-worker/artifacts/` 提供所选 Profile 文件：

```js
import {
  GeometryEngine, EngineCompatClient, createWorkerProfileRuntime, RUNTIME_CONFIG,
} from "/occt-worker/dist/index.js";

const engine = new GeometryEngine();
engine.registerProfile(
  "mesh",
  RUNTIME_CONFIG.profiles.mesh.artifact.buildFamily,
  createWorkerProfileRuntime({
    profile: "mesh",
    baseUrl: new URL("/occt-worker/artifacts/", location.href),
    createWorker: () => new Worker("/occt-worker/dist/worker-entry.js", { type: "module" }),
  }),
);
const kernel = new EngineCompatClient(engine);

try {
  const scope = await kernel.beginScope();
  try {
    const box = await scope.makeBox([10, 20, 30]);
    console.log(await kernel.bbox(box));
  } finally {
    await scope.end();
  }
} finally {
  await kernel.close();
}
```

可用同样方式注册其他 Profile。直接调用引擎时使用 `EngineShapeRef`；
使用兼容客户端时，让客户端管理作用域及句柄转换。

### 底层请求与缓冲区

`request(op, args, options?)` 根据操作名称检查 TypeScript 参数和结果类型。
`requestUnsafe()` 允许调用方指定结果类型和自由参数对象。
两者都能发送原始协议字段；原始数字不能表达形状所属的实例。
优先使用 `scope.makeBox()`、`kernel.bbox()` 等方法，避免手动管理数字句柄。

`DirectClient.createBuffer()` 创建同线程复用的输入缓冲区。
通过 `{ bufferId }` 传给底层请求；每次 WASM 调用后重新取得 `view()`，
因为内存增长可能使旧视图失效。使用结束后调用 `freeBuffer()`。
`releaseAll()` 也会使这些缓冲区失效。

### 自定义内核

把自定义 `artifact` 传给 `createWorkerProfileRuntime`，使用 `resolve` 或
`baseUrl` 指向文件。描述符中提供的哈希及协议、ABI、构建系列声明会被核对。
实际加载后还会执行协议能力握手。

生成的 Profile 方法类型只描述正式 Profile。自定义内核应读取
`runtime.request("capabilities", {})`，从返回的操作集中选择调用。

## 构造、建模与局部特征

构造与建模方法包括：

- 基元，以及顶点、多边形、线框、面、壳、实体、复合体和复合实体构造；
- 有界解析面，以及有限的直线、圆锥曲线、偏移曲线、Bezier、BSpline 和螺旋线边；
- 拉伸、旋转、直纹、偏移、填充、裁剪、近似和延展曲面；
- 拉伸、旋转、放样、管道扫掠、布尔运算和 General Fuse；
- 拔模、局部棱柱/旋转、筋/槽、圆柱孔和去特征；
- 偏移、修复和变换。

N 边填充默认使用 C0 边界，并可添加 G1/G2 支持面约束。曲面裁剪支持在现有曲面上使用任意外边界线框和孔线框。

方法签名通过包的类型声明导出；操作名称和历史支持程度来自 `protocol/operations.json`。

### Fillet 与 chamfer 选项

`fillet()` 和 `chamfer()` 支持标量尺寸、逐边数组和半径变化规则：

- **标量模式：** `scope.fillet(shape, edgeIndices, radius)` 或 `scope.chamfer(shape, edgeIndices, distance)`。
- **逐边数组：** 与 `edgeIndices` 对齐的 `radii` 或 `distances` 数组，允许构建具有独立边倒角尺寸的轮廓。
- **线性变半径圆角：** `radius2` 定义从轮廓起点半径到终点 `radius2` 的线性过渡。
- **多点半径变化规则：** `radiusLaw` 对所有选中边使用同一组控制点；`radiusLaws` 为每条边分别指定控制点。每组控制点由从 `0` 到 `1` 严格递增的相对参数和对应的正数半径组成。
- **双距离模式（Chamfer）：** `distance2` 或 `distances2`，要求提供与 `edgeIndices` 对齐的 `referenceFaceIndices`。每个参考面必须邻接对应边，并指定第一距离所在侧。

```ts
// 示例：变半径圆角与双距离倒角
const filleted = await scope.fillet(baseBox, [0, 1], 2.0, {
  radius2: 5.0,
  includeHistory: true,
});

const chamfered = await scope.chamfer(baseBox, [2], 3.0, {
  distance2: 6.0,
  referenceFaceIndices: [0],
});
```

### General Fuse 单元选择

`selectGeneralFuseCells()` 会从输入形状重新运行 General Fuse，然后按规则筛选单元（Cell）：

- `take`: 从零开始的输入形状索引数组，单元必须来源于此集合。
- `avoid`: 从零开始的输入形状索引数组，单元不得包含此集合中的输入。
- `material`: 分配给选中单元的非零整数材质标签。
- `removeInternalBoundaries`: 合并相邻且具有相同非零材质标签的单元。
- `makeContainers`: 根据单元维度创建 wire、shell 或 compsolid。

### 局部特征与去特征

- `draftAngle()`: 对从零开始的输入面索引应用一个方向、角度和中性面（neutral plane）。
- `localPrism()`: 使用属于 base shape 的选中面执行非破坏的 `BRepFeat_MakePrism` add 或 cut。数值参数选择 length 模式；options 参数选择 `until`、`fromUntil`、`untilEnd`、`fromEnd` 或 `thruAll` 并附带界限形状。
- `localRevolution()`: 对应的 `BRepFeat_MakeRevol` 特征，支持 axis、angle、until/from 或 thru-all 模式。
- `linearForm()`: 原生 `BRepFeat_MakeLinearForm` 平面筋/槽特征：输入 profile wire、所在平面、厚度方向及可选反向方向（`operation: "add"` 或 `"cut"`）。
- `revolutionForm()`: 原生 `BRepFeat_MakeRevolutionForm` 旋转筋/槽特征，接受非负的 `height1`/`height2`。
- `cylindricalHole()`: 沿显式轴切削，支持 through-all、through-next、until-end、blind-length 和 axis-interval 模式。
- `defeature()`: 从实体、compsolid 或实体复合体中移除选定面并重建周围几何。
- `glue()`: 暴露 `BRepFeat_Gluer` 的显式局部印贴（imprint），通过匹配的面绑定和边绑定缝合。

## 曲线与曲面

### 子形状与曲线

- `scope.getSubShape(shape, type, index)`：返回从 0 开始索引的子形状句柄；该句柄由当前作用域管理。
- `curveDomain(edge)`：通过 `first` 和 `last` 返回原生参数区间，并返回 `periodic` 和 `period`。
- `curveGeometry(edge)`：返回解析曲线类型，以及该类型对应的几何参数字段。
- `curveContinuity(edge)`：返回 `c0`、`g1`、`c1`、`g2`、`c2`、`c3` 或 `cn`。
- `evaluateCurve(edge, parameter)`：返回 `point`、`d1` 和 `d2`。仅当 `tangentDefined` 或 `curvatureDefined` 表示对应值存在时，结果才包含 `tangent` 或 `curvature`。
- `curveControlData(edge)`：返回 Bezier 或 BSpline 的全部控制点、权重、节点、重数和周期性数据。
- `updateCurvePole(edge, index, point)`：复制底层曲线，修改一个从 0 开始索引的控制点并返回新边，不修改输入。新边保持原参数域和拓扑方向。
- `trimCurve()`：创建有限子区间边。`convertCurveToBSpline()` 转换这条有限边，而不是可能无界的基准曲线。

`makeEdgeHyperbola()` 和 `makeEdgeParabola()` 要求有限且严格递增的参数边界，因此返回的边具有有限拓扑域。`makeEdgeOffset()` 保持基准边的参数域，并遵循 OCCT 的“切线向量 × 参考方向”叉乘约定。

### 曲面

- `surfaceDomain(face)`：返回 `uFirst`、`uLast`、`vFirst`、`vLast`，以及 U/V 方向的周期性标记和周期。
- `surfaceGeometry(face)`：返回解析曲面类型，以及该类型对应的几何参数字段。
- `surfaceContinuity(face)`：分别返回 U 和 V 方向的连续性级别。
- `evaluateSurface(face, u, v)`：返回点、一阶和二阶 U/V 偏导数及混合偏导数。`normalDefined` 和 `curvatureDefined` 表示定向法线与曲率字段是否存在；非脐点结果还可包含两个主方向。
- `makeSurfaceExtrusion()`、`makeSurfaceRevolution()` 和 `makeSurfaceRuled()`：根据边的参数域构造有限面。
- `makeSurfaceOffset()`：替换支撑曲面，并保留输入面的外边界线框和孔线框。
- `makeSurfaceBezier()` 和 `makeSurfaceBSpline()`：使用 U 优先的 `poles[u][v]` 控制网，并可指定有理权重、节点、重数和周期性。
- `makeSurfaceFilling()`：根据闭合线框构造 N 边填充面。边界默认为 C0，可添加 G1/G2 支持面和内部点约束。
- `makeFaceOnSurface()`：复制任意外边界线框和孔线框，投影缺失的 pcurve，并裁剪现有支撑曲面；输入保持不变。
- `surfaceControlData()`：返回完整控制网。`updateSurfacePole()` 复制并修改一个控制点；`trimSurface()` 创建有限的矩形 UV 区域；两者均不修改输入。
- `convertSurfaceToBSpline()`：转换有限的解析面、Bezier 面或 BSpline 面。
- `surfaceIsoCurve(face, "u" | "v", parameter)`：创建按面的外边界和孔裁剪的作用域内边。`"u"` 表示固定 U，`"v"` 表示固定 V。

### BSpline 编辑与边界规则

- `editCurveBSpline()`：执行原生节点插入/删除、升阶、周期性转换或完整控制网替换，并返回新 BSpline 边。
- `editSurfaceBSpline()`：提供对应的 U/V 节点、阶数、周期性、方向和控制网操作，同时保留面的线框和 pcurve。
- `reparameterizeCurve()` 和 `reparameterizeSurface()`：精确仿射变换节点参数域；曲面边界 pcurve 会按新参数域重建。
- `reduceCurveDegree()` 和 `reduceSurfaceDegree()`：近似到请求的较低阶数，返回 `{ shape, maxError }`，并保留输入参数域和拓扑。
- 近似方法可通过 `variationalSmoothing` 的长度、曲率和挠率权重启用 OCCT 光顺。此模式使用 `degreeMax`、连续性和容差，不使用参数化方式或 `degreeMin`。

`makeSurfaceFilling.constraints` 按线框顺序使用从 0 开始的边索引，并通过支持面指定 `g1` 或 `g2` 连续性。未指定的边保持 C0。重复或越界的索引，以及缺少对应边 pcurve 的支持面都会被拒绝。`trimSurface()` 只接受一个四边界区域；任意裁剪拓扑会被拒绝，不会被静默丢弃。

## 查询与诊断

- `scope.middlePath()`：提取管状形状中两个所属面或线框之间的 OCCT 中心路径。
- `inspectTolerances()`：返回稳定且从 0 开始索引的面、边和顶点容差。`scope.setTolerance()` 在深复制结果上修改一个或全部拓扑层级，不修改输入。
- 投影、极值和交运算只针对有限拓扑，并遵守面的孔和外边界。驻点解连续时，极值结果设置 `parallel`，并返回具有代表性的全局最近点对。
- `intersectCurveCurve()` 和 `intersectSurfaceSurface()`：为孤立结果或一维结果创建受作用域管理的顶点或边句柄。
- `distance()`：返回全部最小距离解、内部实体状态，以及每个解的顶点、边或面支持信息。适用时还返回边参数和面 UV 参数。若 OCCT 的内部解引用了不属于相应输入的子形状，该侧可以不返回支持索引。
- `scope.sectionAnalysis()`：返回受作用域管理的截面形状、截面边索引与长度、两个输入上的可选祖先面索引，以及孤立截面顶点索引。还可请求曲线近似和输入 pcurve，且不改变 `section()` 的行为。
- `scope.projectHLR()`：执行不经过三角化的精确 B-Rep 隐藏线消除。它接受从相机指向模型的 `direction`、`up` 方向以及平行或透视投影；透视投影还要求正的 `focus`。返回的 `visible` 和 `hidden` 边复合体使用视图坐标：X 向右，Y 沿投影后的上方向，Z 为 0。

## 网格处理

### 三角化与网格修复

- `weldTessellation()`：在位置容差内合并顶点，默认保留硬法线和 UV 接缝，删除合并后塌缩的三角形，并重写 `faceGroups`。
- `recalculateVertexNormals()`：计算面积加权顶点法线。
- `generateTangents()`：为带 UV 的三角化结果生成归一化 `f32x4` 切线和手性数据。
- `findBoundaryLoops()`：返回顺序确定、方向一致且带索引的边界环。
- `fillPlanarHoles()`：对选定的简单平面环进行三角化，追加调用方指定的面组，保留位置与 UV，并重建法线。非流形、分支、方向不一致、非平面、退化和自交边界都会被拒绝。该方法不会推断外边界；开放表面同时包含外边界和孔时，应传入 `loopIndices`。
- `FaceSelectionMap`：把渲染三角形索引映射到从 0 开始的 OCCT 面索引，并提供每个面的反向三角形范围。`EdgeSelectionMap` 提供边折线顶点到 OCCT 边索引的对应关系。两者都会校验范围单位、边界和重叠。
- `simplifyTessellation()`：按 `targetTriangles` 或 `ratio` 执行确定性的顶点聚类简化，删除塌缩三角形，保留面组范围，并重建面积加权法线。
- `subdivideTessellation()`：执行一级或多级中点细分，插值 UV，保留面组范围，并重建法线。

内置的焊接、简化和细分操作会按输出索引重建 `faceGroups`，因此选择映射仍可使用。

### 网格交换

- STL、OBJ、PLY 和 VRML 保留仅交换形状的导入导出路径；启用网格或文档选项时，还会返回索引缓冲区和格式元数据。
- OBJ 图元范围按 `indices` 中的标量条目计数。
- PLY 的 `ascii`、`binary_little_endian` 和 `binary_big_endian` 输出都可由对应导入路径读取。
- glTF 文档路径保留源 JSON、已解析资源和图元实例范围；合法的无三角形文档可以没有 `shape`。

各格式的元数据边界和拒绝规则见下方[交换格式](#交换格式)及[协议规范](protocol.zh-CN.md)。

## 建模历史

- `fillet()` 和 `chamfer()` 启用 `includeHistory: true` 后，返回形状及完整的局部面/边历史，包括保留的子形状、生成的面、修改后的替代面和删除的输入。生成与删除相互独立，因此一条被删除的边仍可能生成圆角面或倒角面。
- `extrude()`、`revolve()`、`loft()` 和 `sweepPipe()` 返回 OCCT 构造器提供的完整局部历史。
- `sweepPipeShell()` 映射主脊线和轮廓，但 OCCT 不提供辅助脊线的映射，因此整体历史支持为部分支持。
- `sew()`、`fixShape()` 和 `unifySameDomain()` 返回修复流程的完整历史。`fixShape()` 会组合复制与修复历史，使映射仍指向调用方的原始形状。

## 参数化 CAD

参数、特征重算、草图、持久面边引用和装配见[参数化建模](parametric.zh-CN.md)，其中包含可运行示例和限制。

## Shape upgrade

`ShapeScope.shapeUpgrade()` 提供以下 OCCT ShapeUpgrade 模式：

- `continuity`：分割低连续性几何；
- `angle`：限制旋转类曲面的角跨度；
- `area`：按最大面积、近似分块数或固定 U/V 分割数拆分面；
- `closedFaces` 和 `closedEdges`：打开周期拓扑；
- `convertToBezier`：转换选定的 2D/3D 曲线和曲面类型；
- `removeInternalWires`：移除面积低于指定值的孔；
- `removeLocations`：把选定拓扑的位置变换固化到几何中。

分割和转换模式接受精度范围、曲面分段和适用的边模式（`0` 表示自由边，`1` 表示共享边，`2` 表示全部边）。这些操作可能改变拓扑，不提供持久拓扑历史。

## 网格与缓冲区边界

- 大型 BSpline 控制点数组可使用按 `f64x3` 紧密排列的 `Float64Array`。
- `tessellate()` 返回按面隔离的 `Float32Array` 位置和法线、`Uint32Array` 索引和分组，以及可选 UV。
- `triangulationData()` 读取现有面网格，不重新三角化；`validateTriangulation()` 报告属性和三角形问题。
- `replaceTriangulation()` 复制输入面，应用调用方提供的位置、索引、法线和 UV，并返回新面；输入保持不变。
- `repairTriangulation()` 复制输入形状，使用 OCCT BRepMesh 重建面网格并生成法线。
- 二进制导入接受 `ArrayBuffer` 和 `SharedArrayBuffer`。`WorkerClient` 会传输并分离普通输入缓冲区；共享输入仍由调用方持有，跨 Worker 边界时不会克隆。
- `WorkerClient.requestShared()` 为每个内核输出缓冲区新建 `SharedArrayBuffer`，并从 WASM 线性内存复制数据。共享缓冲区不会被传输；该过程仍有一次复制，并非直接零拷贝访问 WASM 内存。
- 普通导出和三角化缓冲区会在 Promise 完成前复制到宿主并释放内核缓冲区。

## 交换格式

导入导出示例、文档元数据、缓冲区及各格式限制见[文件交换](exchange.zh-CN.md)。

## 错误、取消与限制

内核操作失败时返回带稳定 `code` 的 `KernelError`。加载错误、TypeScript 参数错误、
引擎状态错误及取消原因也可能作为其他异常抛出，因此不能假定所有错误都是 `KernelError`。

解析后的操作失败通常带有 `details.operation`，交换错误还带有 `details.format`；
损坏的消息或运行时错误可能没有 `details`。

底层请求可接受数字超时，或 `{ timeoutMs, signal, onProgress }`。
进度回调收到 `{ operation, fraction }`，其中 `fraction` 在 0 到 1 之间。

| 情况 | WorkerClient 行为 |
| --- | --- |
| 请求仍在排队时取消 | 只移除该请求。 |
| 活动操作支持协作取消，且宿主可用共享缓冲区 | 设置取消标记，等待检查点；保留 Worker 和已有句柄。 |
| 活动操作不支持协作取消，或没有共享缓冲区 | 终止并重建 Worker，拒绝旧队列，使旧句柄失效。 |
| 活动请求超时 | 终止并重建 Worker，拒绝旧队列，使旧句柄失效。 |

`timeoutMs` 从请求发送给 Worker 时开始计时，不包含队列等待和 Worker 初始化。
具体支持协作取消的操作及浏览器配置见[宿主支持](hosts.zh-CN.md)。

`DirectClient` 和 `SharedClient` 的同步计算不能被同线程定时器强行打断。
计算完成后，如果超时、取消或结果处理失败使请求被拒绝，传输层会释放未交付的形状结果。
这不等于撤销任意操作的副作用，也不能解决一个永不返回的同步调用。
