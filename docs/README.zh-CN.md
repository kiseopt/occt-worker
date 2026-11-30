# 文档导航

[English](README.md) | [项目介绍](../README.zh-CN.md)

首次使用请从[快速开始](getting-started.zh-CN.md)运行一个模型，再按当前任务查阅对应指南。

## 应用开发

| 指南 | 内容 |
| --- | --- |
| [快速开始](getting-started.zh-CN.md) | 安装、Node.js、浏览器 Worker 和资源释放 |
| [可运行示例](../examples/README.zh-CN.md) | 最小分层客户端、模型查看器和下载 |
| [工作流选择](workflows.zh-CN.md) | 组合导入、建模、显示和导出，比较运行方式 |
| [API](api.zh-CN.md) | 客户端、形状作用域、建模、查询、网格和错误处理 |
| [文件交换](exchange.zh-CN.md) | 导入导出示例、格式限制、元数据和外部资源 |
| [参数化建模](parametric.zh-CN.md) | 参数、特征重算、草图和装配 |
| [能力与限制](capabilities.zh-CN.md) | 可用操作及其限制 |
| [宿主支持](hosts.zh-CN.md) | 浏览器部署、Node Worker、共享缓冲区和 Wasmtime |

## 架构与维护

| 指南 | 内容 |
| --- | --- |
| [架构](architecture.zh-CN.md) | 运行方式、Profile、形状归属、加载和内存 |
| [协议](protocol.zh-CN.md) | 消息格式、WASM 调用、缓冲区、批处理和操作契约 |
| [Profile 能力表](profile-capabilities.generated.zh-CN.md) | 从配置生成的各 Profile 操作范围 |
| [下载体积](artifact-sizes.generated.zh-CN.md) | 原始、gzip 和 Brotli 实测大小及产物哈希 |
| [构建与测试](building.zh-CN.md) | 源码准备、代码生成、WASM 构建、缓存和验证 |
| [原生内核（英文）](native-kernel.md) | 共享 C++ 内核结构、内存缓冲区与取消限制 |
| [原生 C ABI（英文）](native-abi.md) | 八个 `extern "C"` 入口、线程模型与缓冲区归属 |
| [原生客户端（英文）](native-client.md) | `KernelTransport`、`createNativeClient` 与二进制帧格式 |
| [多平台构建（英文）](platform-builds.md) | 宿主原生、WASM、Android、iOS 与 HarmonyOS 的 CMake Presets |
| [多端发布流程（英文）](four-target-release.md) | CI 一致性门禁、OIDC npm 发布与移动端 Release 产物 |
| [贡献指南](../CONTRIBUTING.zh-CN.md) | 修改流程和仓库结构 |
| [变更记录](../CHANGELOG.zh-CN.md) | 已发布版本的改动 |

[g0-build.json](g0-build.json) 记录独立版 WASM 的哈希及导入导出。
[wasmtime-build.json](wasmtime-build.json) 记录 Wasmtime 产物和冒烟测试。
[protocol/artifacts.json](../protocol/artifacts.json) 列出 Profile 和共享模块文件、
哈希、依赖源码版本及下载位置。

## 分发

再分发所需材料见[对应源码](../SOURCE.zh-CN.md)、[许可证](../LICENSES.zh-CN.md)和
[通知](../NOTICE.zh-CN.md)。法律原文具有权威性，翻译摘要不能替代原文。

中英文指南描述相同的 API，操作名称和选项名称均保留代码中的写法。
