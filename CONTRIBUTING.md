# Contributing

[中文](CONTRIBUTING.zh-CN.md) | [Building and testing](docs/building.md)

Keep changes aligned with the supported operations in [capabilities](docs/capabilities.md)
and the environments in [host support](docs/hosts.md).

## Change workflow

1. Prepare a checkout and build the TypeScript package using the [build guide](docs/building.md).
2. Change the owning implementation or authoritative definition under `protocol/`.
3. Add tests that demonstrate the behavior being changed, including relevant failure cases.
4. Regenerate definitions and rebuild any affected WASM files. A protocol change can require both.
5. Update the relevant English and Chinese guides and run the checks appropriate to the change.
6. Review the diff and include source, affected binaries, and their metadata together.

Describe the concrete problem, resulting behavior, and verification in a pull request.
For docs changes, verify local links and execute changed examples.
[Building and testing](docs/building.md#verification) lists the unit, type, browser,
package, Wasmtime, and shared-symbol checks.

## Repository map

| Directory | Contents |
| --- | --- |
| `cpp/kernel/` | Platform-independent C++ handlers, runtime storage, and dispatch |
| `cpp/wasm/`, `cpp/platform/` | Thin WASM entry and platform execution hooks |
| `protocol/` | Operation contracts, module configuration, errors, and artifact identities |
| `ts/src/` | Clients, model and sketch helpers, types, and generated runtime configuration |
| `tests/` | Kernel, TypeScript, browser, Wasmtime, device, and package checks |
| `scripts/` | Generation, tool bootstrap, builds, and verification |
| `docs/` | User guides, architecture, protocol, and build reports |
| `wasm/` | Standalone release and Wasmtime binaries |
| `artifacts/` | Isolated Profiles and shared Main/Side files |

Native kernel ownership, cancellation, and build commands are documented in
[Shared C++ kernel](docs/native-kernel.md).

Independent project contributions use Apache-2.0. Material copied from or applied to
OCCT retains its LGPL-2.1 plus exception terms and notices. See [licenses](LICENSES.md)
and [corresponding source](SOURCE.md).
