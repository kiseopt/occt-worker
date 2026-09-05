# 文件交换

[English](exchange.md) | [文档导航](README.zh-CN.md) | [API](api.zh-CN.md)

导入方法位于 `ShapeScope`，导出方法位于客户端。内核处理内存中的字节，
文件读取、下载、保存和外部资源获取由应用完成。所选 Profile 必须支持对应格式。

## STEP 导出与重新导入

安装包后，在 Node.js ES 模块中运行。示例会在当前目录生成 `part.step`：

```js
import { readFile, writeFile } from "node:fs/promises";
import { DirectClient } from "occt-worker";

const bytes = await readFile(new URL(import.meta.resolve("occt-worker/wasm")));
const kernel = await DirectClient.create(bytes);
const scope = await kernel.beginScope();

try {
  const box = await scope.makeBox([10, 20, 30]);
  const step = await kernel.exportSTEP(box);
  await writeFile("part.step", new Uint8Array(step));

  const imported = await scope.importSTEP(step);
  console.log(imported.rootCount, await kernel.bbox(imported.shape));
} finally {
  await scope.end();
}
```

`exportSTEP()` 返回 `ArrayBuffer`。`importSTEP()` 返回组合形状 `shape`、
各根形状 `shapes` 和数量 `rootCount`。它们都归导入作用域所有。

需要装配层级、名称、颜色等元数据时，使用文档导入导出方法，如
`importSTEPDocument()` 和 `exportSTEPDocument()`。

## 缓冲区与配套资源

Node.js 的 `readFile()` 返回 `Buffer`。传给导入 API 前，截取它实际使用的字节，
避免把整个底层内存池传入：

```js
const file = await readFile("part.step");
const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const imported = await scope.importSTEP(data);
```

使用 `WorkerClient` 时，普通输入 `ArrayBuffer` 会被转移，发送后原缓冲区被分离。
之后还要使用原字节时，传入 `data.slice(0)`；共享缓冲区的行为见[宿主支持](hosts.zh-CN.md)。

OBJ、glTF 等格式可能引用其他文件。应用通过 URI 到 `ArrayBuffer` 的 `resources`
映射提供这些资源，并保存导出结果返回的配套文件。内核不会自动联网寻找纹理或材料文件。
下面列出各格式支持的内容和限制。

所有交换方法均使用内存流。

## STEP 与 IGES 形状交换

- STEP 和 IGES 接受 `mm`、`cm`、`m`、`inch` 或 `foot` 作为模型单位。
- STEP 形状和文档导出接受 `schema: "AP203" | "AP214" | "AP242"`，默认值为 `AP242`。导出使用调用方传入的时间戳或协议默认值，不读取系统时钟。
- `exportSTEP()` 和 `exportIGES()` 接受单个形状或由多个独立根组成的数组。导入返回 `{ shape, shapes, rootCount }`：`shape` 是 OCCT 合并后的结果，`shapes` 包含每个传输根对应的受作用域管理句柄。
- 仅交换形状时，IGES 还接受 `mode: "faces"`（默认）或 `mode: "brep"`。
- `Matrix12` 是公开变换类型，使用协议定义的行主序 3x4 仿射布局。

## XCAF 文档

- `exportSTEPDocument()` 和 `ShapeScope.importSTEPDocument()` 往返传输带索引的零件/装配树。节点可包含局部变换、名称、RGBA 颜色、图层、可见性、物理材料元数据、验证属性和受作用域管理的形状句柄。
- 材料密度不得为负。省略密度元数据时，单位和类型分别默认为 `kg/m^3` 和 `mass density`。原生 XCAF 保留全部材料字段。STEP 保留材料名称、描述、密度和密度名称，但可能省略 `densityValueType`；PBR 视觉材质也只能通过显示颜色表示。
- 原生 `exportXCAF()` 和 `importXCAF()` 在二进制文件及 Worker 生成的 XML 中保留完整的公开 PBR 字段。节点 RGBA 颜色、子形状 RGBA 样式、带颜色的 SHUO 路径及第三方 XmlXCAF 输入必须使用 XCAF 二进制格式；XML 导出会直接拒绝这些字段，避免静默降低颜色精度。
- `subshapeStyles` 按 `getSubShape()` 的同一顺序，使用从 0 开始的 `face` 或 `edge` 索引。面样式映射为 XCAF 表面颜色，边样式映射为曲线颜色。这些样式属于零件定义；重复 STEP 实例的逐实例覆盖需要使用 SHUO。
- 原生 XCAF `views` 保留命名相机的投影方式、方向、缩放/窗口、可选视体裁剪、关联节点索引，以及带原点、法向量和封盖状态的裁剪平面标签。
- 原生 XCAF `shuo` 把组件路径保存为从上层用法到下一层用法的节点索引序列。可选的逐实例 RGBA `color` 要求使用二进制格式。
- 尺寸、基准和几何公差可包含 `presentation: { shape, name? }`。导入时，图形标注拓扑以受作用域管理的 `ShapeHandle` 返回。
- 基准记录保留名称、描述、标识、可选语义名称和所引用的零件节点。几何公差记录保留类型、数值、可选数值类型、语义名称、关联的 `datumIndices`、`materialRequirement`、`zoneModifier`/`zoneModifierValue`、全部公开 OCCT `modifiers` 和 `maxValueModifier`。
- STEP 会拒绝无法保留的链接，包含 GDT 的 STEP 文档必须只有一个根节点。这里提供的是有边界的元数据接口，不是通用 XCAF 编辑 API；XML 的详细边界见[协议规范](protocol.zh-CN.md)。
- `exportIGESDocument()` 和 `ShapeScope.importIGESDocument()` 通过 OCCT IGESCAF 桥接保留根层级、名称、RGBA 颜色、图层和实例变换。IGES 无法保留 `gdt`、`datums`、`geometricTolerances`、`views` 和 `shuo`，文档导出会明确拒绝这些字段。

## STL、OBJ、PLY 与 VRML

- `ShapeScope.importSTL(data)` 默认返回形状。传入 `{ includeMesh: true }` 时，还会返回索引几何、逐面片法线，以及 ASCII `solidName` 或精确的 80 字节二进制 `binaryHeader`。`exportSTL()` 接受相应元数据和 `encoding: "binary" | "ascii"`；形状导出还接受 `relative`。STL 不保留顶点共享、UV、材质或层级，导出的面片法线由三角形绕序决定。
- `ShapeScope.importOBJ(data)` 默认返回形状。传入 `{ includeDocument: true, resources }` 时，还会返回索引几何、逐角点法线和 UV、对象/组/材质/平滑范围、材质库引用和解析后的 MTL 数据。`exportOBJ(mesh, { materialLibrary })` 返回 OBJ 数据及 URI 到 `ArrayBuffer` 的配套资源；形状重载仍然可用。
- `importPLY()` 和 `exportPLY()` 支持 PLY 1.0 ASCII 及两种二进制字节序。形状路径保留顶点法线和常见 UV 属性；`{ includeMesh: true }` 还会返回索引几何、u8 RGBA 顶点颜色及有序的 `comments`/`objectInfo`。网格导出会拒绝无效索引和退化三角形。
- `importVRML()` 和 `exportVRML()` 支持 VRML 1/2。传入 `{ includeMesh: true }` 时返回索引几何、法线、可选 UV 和不透明的 u8 RGBA 颜色。VRML 只能存储 RGB，因此网格导出会拒绝非不透明 alpha。

## glTF 与 GLB

- `importGLTF()` 自动识别 glTF 2.0 JSON 和 GLB。导入会保留浮点或归一化整数形式的 `NORMAL` 和 `TEXCOORD_0`，并解析位置、法线、UV、索引和变形目标的稀疏访问器。
- 传入 `{ includeDocument: true, resources }` 时，导入会保留源文档，按完整 URI 解析缓冲区和图像，并返回活动场景的网格缓冲区及图元实例范围。合法的无三角形文档可以没有 `shape`。文档保持 glTF Y-up 坐标，返回的网格缓冲区和形状则使用平台 Z-up 坐标。
- `exportGLTF()` 默认返回 GLB。形状导出使用 `format: "gltf"` 时，返回带内嵌缓冲区的 glTF JSON；三角化导出包含位置、法线和 UV。网格文档重载接受导入所得的 `document`、已解析 `buffers` 和 `resources`；解析后的源缓冲区是权威输入，计算所得的 Z-up 数组不会重新编码。
- JSON 导出将外部缓冲区 URI 保留为配套资源，并重新生成数据 URI。GLB 导出把缓冲区合并进 BIN 块，外部图像仍作为配套资源返回。标准场景节点、实例、材质、纹理、动画、骨骼、相机、扩展和附加数据保留在源文档中。
- `animationIndex` 和 `animationTime` 必须同时提供。平移、旋转、缩放和权重通道支持 `STEP`、`LINEAR` 和 `CUBICSPLINE`；超出关键帧范围的时间会钳制到端点。求值前会校验引用、布局、数量、目标路径、插值模式和有限数值。
- 显式 `morphWeights` 必须匹配每个导入图元的目标数量，其优先级依次高于采样节点权重、静态节点权重和网格权重。变形访问器可以是稀疏的。
- 蒙皮通过 `JOINTS_0`、`WEIGHTS_0`、关节世界变换和可选逆绑定矩阵支持四影响混合。关节可使用无符号 8 位或 16 位整数，权重可使用浮点数或归一化的无符号 8 位/16 位整数；导入法线会随蒙皮几何一起变换。
- 采样不会修改返回的源 `document`。
- TypeScript 导入层使用固定版本的 Draco 和 meshoptimizer 运行时解码 `KHR_draco_mesh_compression` 与 `EXT_meshopt_compression`，再将几何传入内核。文档导入会保留原始压缩 JSON 和缓冲区，以便往返导出。

浏览器应用导入压缩 glTF 时，还需要通过打包工具或 import map 解析
`draco3dgltf` 和 `meshoptimizer` 包。只提供 `occt-worker` 静态文件即可运行基础建模示例，
但这些文件不包含解码器依赖。

## BREP 与格式探测

- BREP 是绑定到当前 WASM 精确身份的缓存数据。应用必须同时保存该身份，并在调用 `importBREP()` 前拒绝不匹配的数据；standalone、isolated 和 shared 运行时的身份规则见[协议规范](protocol.zh-CN.md#交换与缓存)。
- `probeFormat()` 识别 BREP、STEP、IGES、STL、OBJ、PLY、glTF/GLB、VRML 和原生 XCAF 二进制/XML，报告文本或二进制编码，并指出 STEP 是否包含装配或显示元数据。
