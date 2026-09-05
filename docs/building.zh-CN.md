# 构建与测试

[English](building.md) | [文档导航](README.zh-CN.md)

npm 包和仓库均包含预编译 WASM。修改 TypeScript 或文档时可以使用这些文件；
修改 C++、协议定义或构建配置后，需要重新生成相关 WASM。

## 准备源码

使用 Node.js 20+ 和 npm。仓库的 PowerShell 构建脚本在 Windows CI 中执行，
会准备 CMake、Ninja 和固定版本的 Emscripten SDK。

```sh
git clone --recurse-submodules https://github.com/kiseopt/occt-worker.git
cd occt-worker
npm ci
npm run build
npm test
```

已有仓库可用 `git submodule update --init --recursive` 补齐源码。
依赖版本记录在 [protocol/artifacts.json](../protocol/artifacts.json)。
从解压的 npm 包重建时，参阅[对应源码说明](../SOURCE.zh-CN.md)。

[Dockerfile](../Dockerfile)提供 Linux 构建路径。下面的 PowerShell 命令针对 Windows；
Docker 构建使用自己的工具和输出目录。

## 确定重建范围

| 修改内容 | 需要执行的步骤 |
| --- | --- |
| 文档 | 检查链接、示例和对应语言页面。 |
| TypeScript 实现 | 运行 `npm run build` 和相关测试。 |
| 操作参数、结果或操作目录 | 修改 `protocol/`，生成代码，重建相关 WASM，再一起验证客户端与内核。 |
| C++ 操作实现 | 重建独立内核，以及包含该实现的每个 Profile 或 Side。 |
| OCCT 版本、编译选项或工具链 | 使用新的 OCCT 构建和安装目录，重建全部受影响产物。 |

`npm run build` 执行代码生成和 TypeScript 编译，不编译 C++。
协议生成可能同时改变 TypeScript 和 C++ 文件，只更新类型不会更新内核的实际行为。

## 构建 WASM

在仓库根目录中通过 PowerShell 运行：

```powershell
npm run build:wasm
npm run build:wasm:profiles
npm run build:wasm:shared
npm run build:wasm:wasmtime
```

| 命令 | 输出 |
| --- | --- |
| `build:wasm` | `wasm/occt-worker.wasm` 和 `docs/g0-build.json` |
| `build:wasm:profiles` | `artifacts/` 下的独立 Profile 文件，并更新对应清单哈希 |
| `build:wasm:shared` | `artifacts/` 下的共享 Main、JavaScript 加载文件和 Side，并更新对应清单哈希 |
| `build:wasm:wasmtime` | 将独立内核转换为 `wasm/occt-worker.wasmtime.wasm` |

只重建指定 Profile 时，使用脚本的 `-Profiles` 参数：

```powershell
./scripts/build-profiles.ps1 -Profiles core-modeling,mesh,full-profile
```

完整的共享构建会根据 Side 导入计算 Main 的导出列表。Side 的依赖或导入改变时，应执行完整构建。
只有现有 Main 已包含所需符号时，才使用 `-SidesOnly`。

调试版使用 `npm run build:wasm:debug` 构建，再运行 `npm run test:debug`。
普通的 `npm test` 使用发布版产物。

## 构建缓存

独立内核和 Profile 复用 `build/release/occt-install`。
共享构建需要可重定位代码，使用单独的 `build/release/shared/occt-install-pic`。
内核和 OCCT 分开构建，重新编译一个操作实现不会重新编译 OCCT。

本地脚本发现安装目录中的头文件后，会直接复用已有 OCCT 库，不会核验它的编译参数是否与
修改后的配置一致。更改 OCCT、Emscripten 或 OCCT 编译选项后，应先移走旧的
`build/release/`，在新目录中构建。调试版同样需要处理 `build/debug/`。
CI 缓存则会把依赖源码和构建配置计入缓存标识。

找不到 CMake 或 Ninja 时，检查 `scripts/bootstrap-tools.ps1` 返回的路径，以及激活
`vendor/emsdk/emsdk_env.ps1` 后当前终端的 `PATH`。

## 更新生成文件

修改以下输入后，运行 `npm run generate`：

| 输入文件 | 用途 |
| --- | --- |
| `protocol/operations.json` | 操作名称和历史支持程度 |
| `protocol/operation-contracts.json` | 参数、结果、默认值及缓冲区和句柄规则 |
| `protocol/modules.json` | 操作分组、C++ 构建单元、Profile 和 Side 分配 |
| `protocol/artifacts.json` | 产物位置、哈希、构建系列和源码版本 |
| `protocol/build-flags.json` | 能力查询所报告的构建特性 |

相关二进制全部重建后运行：

```powershell
node scripts/verify-artifacts.mjs --write
npm run build
npm run test:artifacts
```

清单哈希改变后，需要再次生成代码，让 TypeScript 运行配置使用新哈希。
本地产物应通过本地 URL 提供。修改仓库中的哈希不会更新已经发布到 GitHub Release 的附件。

## 验证

重建产物并更新身份清单后，重新生成下载体积表并检查文档链接：

```sh
npm run docs:sizes
npm run docs:check
```

体积生成器会将每个实测文件与身份清单核对。发布候选在打包前，使用 CI 实际产物生成体积表。
[示例测试](../examples/README.zh-CN.md#验证)覆盖 Profile 工作流和模型查看器，
修改这些示例后运行 `npm run test:examples`。

```powershell
npm test
node node_modules/typescript/bin/tsc -p tests/types/tsconfig.json
npx playwright install chromium firefox webkit
npm run test:browser:all
npm run test:package
```

浏览器测试会自行启动本地服务。安装包测试会打包当前源码，安装到临时消费者项目，再验证
Node.js 和 Chromium；它需要能够下载 npm 依赖，或使用已填充的 npm 缓存。

构建 Wasmtime 版本后，运行验证并更新报告：

```powershell
$wasmtimePath = ./scripts/bootstrap-wasmtime.ps1
./scripts/verify-wasmtime.ps1 -WasmtimePath $wasmtimePath
```

共享模块修改后，还需检查 Main 与所有 Side 的符号：

```powershell
$topology = Get-Content -Raw scripts/profile-topology.generated.json | ConvertFrom-Json
$closureArgs = @('--main', 'artifacts/shared-main.wasm')
foreach ($name in $topology.artifactModuleCandidates.PSObject.Properties.Name) {
  $closureArgs += @('--side', (Join-Path 'artifacts' $name))
}
node scripts/verify-symbol-closure.mjs @closureArgs
```

检查 `git diff --check` 和生成文件的差异。源码、受影响的二进制及更新后的清单应一起提交。
修改与审查要求见[贡献指南](../CONTRIBUTING.zh-CN.md)。
