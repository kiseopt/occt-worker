# 贡献指南

[English](CONTRIBUTING.md) | [构建与测试](docs/building.zh-CN.md)

修改应符合[能力与限制](docs/capabilities.zh-CN.md)中列出的操作范围，
以及[宿主支持](docs/hosts.zh-CN.md)中列出的环境。

## 修改流程

1. 按[构建指南](docs/building.zh-CN.md)准备源码并编译 TypeScript 包。
2. 修改对应实现，或 `protocol/` 中负责该行为的定义。
3. 添加能验证变化的测试，并覆盖相关失败情况。
4. 重新生成定义并构建受影响的 WASM。协议修改可能同时需要这两步。
5. 更新对应的中英文指南，运行与改动相关的检查。
6. 审阅差异，将源码、受影响的二进制及其元数据一起提交。

提交说明应写清具体问题、修改后的行为和验证结果。
文档修改需要检查本地链接，并运行有变化的示例。
单元、类型、浏览器、安装包、Wasmtime 和共享符号检查见
[构建指南的验证步骤](docs/building.zh-CN.md#验证)。

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| `cpp/kernel/` | 平台无关的 C++ 操作实现、运行时存储和分发 |
| `cpp/wasm/`、`cpp/platform/` | WASM 薄入口与平台执行钩子 |
| `protocol/` | 操作契约、模块配置、错误和产物身份 |
| `ts/src/` | 客户端、模型及草图辅助代码、类型和生成的运行配置 |
| `tests/` | 内核、TypeScript、浏览器、Wasmtime、设备和安装包检查 |
| `scripts/` | 代码生成、工具准备、构建和校验 |
| `docs/` | 使用指南、架构、协议和构建报告 |
| `wasm/` | 独立发布版和 Wasmtime 二进制 |
| `artifacts/` | 独立 Profile 和共享 Main/Side 文件 |

原生内核的内存所有权、取消与构建命令见
[共享 C++ 内核](docs/native-kernel.md)。

独立项目代码按 Apache-2.0 接收贡献。
从 OCCT 复制或用于修改 OCCT 的内容保留 LGPL-2.1 加例外条款及其通知，
详见[许可证](LICENSES.zh-CN.md)和[对应源码](SOURCE.zh-CN.md)。
