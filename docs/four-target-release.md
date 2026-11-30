# Four target release preparation

The npm version is `2.0.0`; this release deliberately uses Git tag `v2.0`.
The tag is independent of npm's required three-part SemVer. The immutable npm
candidate and modular artifact URLs use that exact tag. Public root, worker,
WASM and Wasmtime exports remain available. Native mobile libraries are Release
assets, never npm contents. The npm tarball retains runtime exports, the C ABI header, artifact metadata,
dependency lock, licensing notices and source acquisition instructions. Project
implementation source, reproduction scripts and presets live in the complete
corresponding-source Release archive.
The Release includes the existing complete corresponding-source archive and
modular WASM downloads as well as the mobile archives (`occt-kernel-android-arm64.tar.gz`,
`OcctKernel.xcframework.zip`) and `SHA256SUMS.txt`. HarmonyOS (`harmony-arm64`) is
deferred from the `2.0.0` CI/Release matrix and can be re-enabled when
`HARMONY_NDK_URL` and `HARMONY_NDK_SHA256` are configured.

## Required repository setup

Configure the npm package's existing Trusted Publisher for GitHub owner `kiseopt`,
repository `occt-worker`, workflow filename `release.yml` (case-sensitive), and the
existing environment setting if one was explicitly configured. This workflow does
not select a GitHub environment; an npm publisher requiring one must be corrected
or the matching environment explicitly added to its publishing job. Keep the
`npm publish` action enabled. No `NPM_TOKEN` is used. GitHub-hosted runners, Node 22,
npm 11.6.2 and `id-token: write` are used for OIDC and provenance.

npm validates the calling workflow identity for reusable workflows. The top-level
`release.yml` therefore owns the publish command and calls
`build-and-release.yml` only for builds. Moving npm publishing to another top-level
workflow changes the configured identity and requires updating npm first.
See [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/), including
its reusable-workflow troubleshooting guidance. Repository write access is needed
for Release assets; OIDC does not grant Git push permission.

Set repository Actions variables `HARMONY_NDK_URL` and `HARMONY_NDK_SHA256` to a
public HTTPS tar archive of the official Linux HarmonyOS native SDK and its exact
SHA-256. The archive must contain `build/cmake/ohos.toolchain.cmake` below its native
SDK directory; nested archive directories are discovered automatically. Credentials
must not be embedded in the URL. A missing variable fails the Harmony matrix leg
with an explicit configuration error, while Linux parity, Android and iOS continue.
Publishing requires the entire reusable workflow to succeed and exactly the three
validated mobile archives to be present. Android installs the locally validated NDK `27.1.12297006`;
iOS requires Xcode on `macos-15`. Cache keys include target, pinned OCCT source
identity, CMake configuration and SDK identity. There is no SDK-free substitute.

## Validation and promotion

`ci.yml` retains the full Windows WASM/Wasmtime/profile/shared/debug build,
existing browser regressions, packed consumer test and complete corresponding
source archive. It creates an immutable candidate on main. The reusable four-target
workflow runs for PRs and branch pushes; `release.yml` invokes it again on tags or
manual dispatch, requiring Linux real host C ABI tests and five-fixture native vs
WASM parity, Android/Harmony ELF validation and iOS device/simulator validation.
The publishing job locates a successful main CI candidate for exactly the tagged
commit, verifies all candidate hashes, validates mobile asset completeness and
writes mobile checksums before publishing. A successful npm publication gates
making the staged GitHub Release public. Reruns accept an existing npm version only
when its integrity matches the tested candidate.

After local review, authenticate Git using Git Credential Manager or GitHub CLI
(`gh auth login --hostname github.com --git-protocol https`, then
`gh auth setup-git`). These credentials authorize Git operations only; npm still
uses OIDC in Actions. Commit the intended files on the current
`codex/route2-occt-worker` branch and push that branch. Merge it into main through
the repository review/merge process, then wait for `ci.yml` and four-target
validation on the resulting main commit to pass. Read the full commit SHA from
that successful main candidate run and tag that exact verified SHA; a merge may
produce a different SHA from the branch tip. Do not tag an untested commit.

```sh
git push -u origin codex/route2-occt-worker
# Merge the branch into main through the repository process before continuing.
gh run list --workflow ci.yml --branch main
gh run watch <successful-main-candidate-run-id> --exit-status
gh run view <successful-main-candidate-run-id> --json headSha --jq .headSha
git fetch origin main
git tag v2.0 <verified-main-candidate-full-commit-sha>
git push origin refs/tags/v2.0
```

If automatic tag dispatch did not occur, or a release run needs retrying after
repository configuration was fixed, keep the exact same tag and dispatch:

```sh
gh workflow run release.yml --ref v2.0
```

If the immutable main candidate expired, rebuild it for the same main commit first:

```sh
gh workflow run ci.yml --ref main
```

Then wait for its success and dispatch `release.yml --ref v2.0`. The release refuses
any main candidate whose SHA differs from the tag. Do not use a local `npm publish`
command to bypass the four-target gates. No push, tag, npm publish or public Release
is implied by local workflow syntax checks. iOS and Harmony still require actual
GitHub runner compilation when their SDKs are unavailable locally.
