$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/build-config.ps1"
$config = Get-OcctWasmBuildConfig
$repo = Split-Path -Parent $PSScriptRoot
$env:EMSDK = "$repo/vendor/emsdk"
& "$env:EMSDK/emsdk" install $config.EmsdkVersion
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$env:EMSDK/emsdk" activate $config.EmsdkVersion
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$env:PATH = "$env:EMSDK/upstream/emscripten:$env:PATH"
$env:EMCC_CORES = '2'
$env:BINARYEN_CORES = '2'
$install = "$repo/build/linux-wasm/occt-install"
if (-not (Test-Path "$install/include/opencascade/Standard.hxx")) {
& emcmake cmake -S occt -B build/linux-wasm/occt -G Ninja '-DCMAKE_BUILD_TYPE=Release' "-DCMAKE_INSTALL_PREFIX=$install" "-DCMAKE_C_FLAGS=$($config.OcctCFlags -join ' ')" "-DCMAKE_CXX_FLAGS=$($config.OcctCxxFlags -join ' ')" @($config.OcctCMakeArguments)
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& cmake --build build/linux-wasm/occt --target install --parallel 2
if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
$env:OCCT_WASM_ROOT = $install
& cmake --preset wasm
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& cmake --build --preset wasm
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Copy-Item build/platform/wasm/cpp/wasm/occt-worker.wasm wasm/occt-worker.wasm
& node scripts/verify-wasm.mjs
exit $LASTEXITCODE
