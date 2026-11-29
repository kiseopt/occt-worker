# 对应源码与重新链接

wasm 二进制静态链接了 Open CASCADE Technology。规范的版本、上游 URL 和 commit 统一定义在 `protocol/artifacts.json` 的 `sources` 字段中；构建、源码获取和发布流程直接消费这些字段。OCCT 源码树必须与上游 commit 一致，不允许本地补丁。

每个 GitHub tag 发布会在 wasm 二进制旁提供 `occt-worker-vX.Y.Z-corresponding-source.tar.gz` 及 SHA-256。该压缩包包含项目源码、构建/重新链接脚本、许可证、清单固定的源码树和生成的 `SOURCE-IDENTITIES.txt`。GitHub 自动生成的源码压缩包不会填充子模块，因此不能代替对应源码包。

npm 包只包含 JavaScript、声明、WASM/Wasmtime 二进制、原生 C ABI 头文件、产物清单、依赖锁与文档，不包含 C++ 实现、移动二进制或构建工具链。`2.0.0` 版本的完整源码位于 GitHub Release `v2.0` 的 `occt-worker-v2.0.0-corresponding-source.tar.gz`，下载后核对相邻 SHA-256，再解压；其中包含固定版本的上游源码和项目构建/重新链接脚本。

完整源码压缩包提供全部源码；以下已支持的获取与构建命令从保留 Git 元数据的源码 checkout 执行，以便校验上游 commit：

```text
npm run bootstrap:sources
npm ci
npm run build:wasm
```

`bootstrap:sources` 会按清单中的 commit 获取源码，拒绝覆盖不同版本的 checkout，并拒绝有修改的 OCCT 源码树。Git checkout 也可以执行 `git submodule update --init --recursive`。Emscripten 会由构建脚本按清单版本安装和激活。

变更 OCCT 源码身份时，清单和子模块必须同时指向同一个官方上游 commit。发布者仍需提供适用的 OCCT 对应源码、项目源码、构建脚本和许可证材料；本文件是工程指引，不是法律意见。

英文规范：[SOURCE.md](SOURCE.md)。
