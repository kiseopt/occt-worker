# Documentation

[中文](README.zh-CN.md) | [Project overview](../README.md)

Start with [Getting started](getting-started.md) to run a model. Use the guides below
for the part of your application you are working on.

## Application guides

| Guide | Contents |
| --- | --- |
| [Getting started](getting-started.md) | Installation, Node.js, a browser Worker, and cleanup |
| [Runnable examples](../examples/README.md) | Minimal Profile clients, a model viewer, and downloads |
| [Workflow selection](workflows.md) | Combine import, modeling, display, and export; compare runtime choices |
| [API](api.md) | Clients, shape scopes, modeling, queries, meshes, and errors |
| [File exchange](exchange.md) | Import/export examples, format limits, metadata, and external resources |
| [Parametric modeling](parametric.md) | Parameters, feature recomputation, sketches, and assemblies |
| [Capabilities](capabilities.md) | Available operations and their limits |
| [Host support](hosts.md) | Browser deployment, Node Workers, shared buffers, and Wasmtime |

## Architecture and maintenance

| Guide | Contents |
| --- | --- |
| [Architecture](architecture.md) | Runtime choices, Profiles, shape ownership, loading, and memory |
| [Protocol](protocol.md) | Message frames, WASM calls, buffers, batches, and operation contracts |
| [Profile table](profile-capabilities.generated.md) | Generated operation coverage for each Profile |
| [Download sizes](artifact-sizes.generated.md) | Measured raw, gzip, and Brotli sizes with artifact hashes |
| [Building and testing](building.md) | Source checkout, generation, WASM builds, caches, and verification |
| [Native kernel](native-kernel.md) | Shared C++ kernel layout, memory buffers, and cancellation limits |
| [Native C ABI](native-abi.md) | Eight `extern "C"` entrypoints, threading, and buffer ownership |
| [Native client](native-client.md) | `KernelTransport`, `createNativeClient`, and binary framing |
| [Platform builds](platform-builds.md) | CMake presets for host native, WASM, Android, iOS, and HarmonyOS |
| [Multi-target release](four-target-release.md) | CI parity gate, OIDC npm publishing, and mobile Release assets |
| [Contributing](../CONTRIBUTING.md) | Change workflow and repository layout |
| [Changelog](../CHANGELOG.md) | Released changes |

[g0-build.json](g0-build.json) records the standalone WASM hash and imports/exports.
[wasmtime-build.json](wasmtime-build.json) records the Wasmtime artifact and smoke test.
[protocol/artifacts.json](../protocol/artifacts.json) lists the Profile and shared-module
files, hashes, source versions, and download locations.

## Distribution

[Corresponding source](../SOURCE.md), [licenses](../LICENSES.md), and
[notices](../NOTICE) describe the materials needed when redistributing the package.
Legal originals remain authoritative; translated summaries do not replace them.

English and Chinese guides describe the same APIs. Operation identifiers and option
names are kept as written in the code in both languages.
