# Building and testing

[中文](building.zh-CN.md) | [Documentation](README.md)

The npm package and repository contain prebuilt WASM. TypeScript or documentation
work can use those files. Changes to C++, protocol definitions, or build settings
require new WASM files.

## Prepare a checkout

Use Node.js 20+ and npm. The repository's PowerShell build scripts are exercised
on Windows in CI and bootstrap CMake, Ninja, and the pinned Emscripten SDK.

```sh
git clone --recurse-submodules https://github.com/kiseopt/occt-worker.git
cd occt-worker
npm ci
npm run build
npm test
```

For an existing checkout, initialize missing sources with
`git submodule update --init --recursive`. Source identities are recorded in
[protocol/artifacts.json](../protocol/artifacts.json).
To rebuild an unpacked npm package, follow [corresponding source](../SOURCE.md).

The [Dockerfile](../Dockerfile) provides a Linux build path. The PowerShell commands
below describe the Windows workflow; a Docker build has its own tool and output paths.

## Choose what to rebuild

| Change | Required work |
| --- | --- |
| Documentation | Check links, examples, and translated pages. |
| TypeScript implementation | `npm run build`, then relevant tests. |
| Operation arguments, results, or operation catalog | Update `protocol/`, generate code, rebuild affected WASM targets, then test the client and kernel together. |
| C++ handler | Rebuild the standalone kernel and every Profile or Side containing that handler. |
| OCCT revision, compiler flags, or toolchain | Use fresh OCCT build/install directories and rebuild all affected artifacts. |

`npm run build` runs generators and TypeScript compilation. It does not compile C++.
Generated protocol changes can alter both TypeScript and C++ output, so regenerating
types alone does not update the runtime.

## WASM builds

Run these commands from the repository root in PowerShell:

```powershell
npm run build:wasm
npm run build:wasm:profiles
npm run build:wasm:shared
npm run build:wasm:wasmtime
```

| Command | Output |
| --- | --- |
| `build:wasm` | `wasm/occt-worker.wasm` and `docs/g0-build.json` |
| `build:wasm:profiles` | Isolated files in `artifacts/`; updates their manifest hashes |
| `build:wasm:shared` | Shared Main, JavaScript glue, and Sides in `artifacts/`; updates their manifest hashes |
| `build:wasm:wasmtime` | Translates the standalone binary into `wasm/occt-worker.wasmtime.wasm` |

For a selected Profile rebuild, use the script's `-Profiles` option:

```powershell
./scripts/build-profiles.ps1 -Profiles core-modeling,mesh,full-profile
```

A full shared build computes Main's export list from Side imports. Use it when Side
dependencies or imports change. `-SidesOnly` is for changes whose required Main symbols
are already present.

Debug builds use `npm run build:wasm:debug`; run `npm run test:debug` afterward.
Ordinary `npm test` uses the release artifacts.

## Build caches

Standalone and Profile builds reuse `build/release/occt-install`. Shared builds use
a separate `build/release/shared/occt-install-pic` because they need relocatable code.
Kernel and OCCT builds are separate: recompiling a handler does not recompile OCCT.

The local scripts reuse an existing OCCT install when its headers are present. They
do not verify that its compiler flags match a changed configuration. After changing
OCCT, Emscripten, or OCCT build flags, move the old `build/release/` directory aside
and build in a fresh one. Apply the same rule to `build/debug/` for debug changes.
CI keys its caches by source and build configuration.

If CMake or Ninja cannot be found, check the paths returned by
`scripts/bootstrap-tools.ps1` and the current shell's `PATH` after activating
`vendor/emsdk/emsdk_env.ps1`.

## Update generated data

Edit these inputs, then run `npm run generate`:

| Input | Purpose |
| --- | --- |
| `protocol/operations.json` | Operation names and history support |
| `protocol/operation-contracts.json` | Arguments, results, defaults, and buffer/handle semantics |
| `protocol/modules.json` | Operation groups, C++ build units, Profiles, and Side assignments |
| `protocol/artifacts.json` | Artifact locations, hashes, build families, and source identities |
| `protocol/build-flags.json` | Features reported by capabilities |

After rebuilding all required binaries:

```powershell
node scripts/verify-artifacts.mjs --write
npm run build
npm run test:artifacts
```

Generate again after the manifest hashes change so the TypeScript runtime configuration
uses those hashes. A local binary must be served from a local artifact URL. Updating a
hash in a checkout does not update files already attached to a published GitHub release.

## Verification

After rebuilding the artifacts and refreshing their manifests, regenerate the
download tables and check documentation links:

```sh
npm run docs:sizes
npm run docs:check
```

The size generator verifies every measured file against its identity manifest.
The release candidate runs it against the CI artifacts before packing the package.
The [example suite](../examples/README.md#verification) covers Profile workflows
and the model viewer; run `npm run test:examples` after changing those examples.

```powershell
npm test
node node_modules/typescript/bin/tsc -p tests/types/tsconfig.json
npx playwright install chromium firefox webkit
npm run test:browser:all
npm run test:package
```

Browser tests start their own local server. The package test packs the current
checkout, installs it into a temporary consumer project, and tests Node.js and Chromium.
It requires access to npm dependencies or a populated npm cache.

After building the Wasmtime variant, update its verification report:

```powershell
$wasmtimePath = ./scripts/bootstrap-wasmtime.ps1
./scripts/verify-wasmtime.ps1 -WasmtimePath $wasmtimePath
```

Shared changes also require a symbol check across Main and every Side:

```powershell
$topology = Get-Content -Raw scripts/profile-topology.generated.json | ConvertFrom-Json
$closureArgs = @('--main', 'artifacts/shared-main.wasm')
foreach ($name in $topology.artifactModuleCandidates.PSObject.Properties.Name) {
  $closureArgs += @('--side', (Join-Path 'artifacts' $name))
}
node scripts/verify-symbol-closure.mjs @closureArgs
```

Review `git diff --check` and the generated changes. Commit source, affected binaries,
and their updated manifests together. See [Contributing](../CONTRIBUTING.md) for
change and review expectations.
