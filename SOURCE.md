# Corresponding source and relinking

[中文说明](SOURCE.zh-CN.md)

The wasm binary contains statically linked Open CASCADE Technology code. The canonical versions, upstream URLs, and commits are the `sources` entries in `protocol/artifacts.json`. Build, bootstrap, and release workflows consume those entries directly. The OCCT source tree must match its upstream commit without local patches.

Every tagged GitHub release attaches `occt-worker-vX.Y.Z-corresponding-source.tar.gz` and its `.sha256` checksum beside the wasm binaries. That archive contains the source of the tagged project, its build and relinking scripts, license and notice files, all populated source trees at the manifest commits, and a generated `SOURCE-IDENTITIES.txt`. Download this asset from the release's Assets section; GitHub's automatically generated source archives do not populate submodules and are not the corresponding-source asset.

The npm package contains JavaScript, declarations, canonical WASM and Wasmtime
binaries, the native C ABI header, artifact metadata, dependency lock and documentation.
It does not contain C++ implementation sources, mobile binaries or the build toolchain.
For version `2.0.0`, obtain `occt-worker-v2.0.0-corresponding-source.tar.gz` from the
Assets of GitHub Release `v2.0`, and verify its adjacent SHA-256 checksum. The archive supplies the complete source; the supported commands below
use a Git checkout so bootstrap can verify upstream commit identities. The source archive includes
all pinned upstream source trees and project build/relinking scripts. A Git source
checkout is also suitable after initializing its submodules.

From a source checkout with its Git metadata intact run:

```text
npm run bootstrap:sources
npm ci
npm run build:wasm
```

`bootstrap:sources` clones missing upstream repositories at the exact manifest commit,
refuses to overwrite a checkout at a different revision, and rejects a modified OCCT
tree. In a Git checkout, `git submodule update --init --recursive` obtains those same revisions.
`npm ci` uses the locked shrinkwrap. The Emscripten toolchain is installed and activated
at the manifest version by the build command. See `docs/four-target-release.md` in the
source archive for native/mobile builds and release gates.

Changing the OCCT source identity requires updating the manifest and submodule to the same official upstream commit. The build deliberately keeps the wasm as a separate runtime-loadable file. The complete source archive accompanies the binaries; npm installation alone does not provide the rebuild inputs. Binary distributors must accompany their distribution with the applicable OCCT corresponding source, the independent project source and build scripts, and the license files named in `LICENSES.md`, using a delivery method confirmed by their legal review; this engineering guidance is not legal advice.
