import { readFile } from 'node:fs/promises';
const path = process.argv[2];
if (!path) throw Error('Usage: node scripts/verify-npm-package.mjs NPM_PACK_JSON');
const [pack] = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const names = new Set(pack.files.map(file => file.path));
for (const required of [
  'dist/index.js', 'dist/index.d.ts', 'dist/worker-entry.js',
  'wasm/occt-worker.wasm', 'wasm/occt-worker.wasmtime.wasm',
  'cpp/c_abi/occt_c_abi.h', 'protocol/artifacts.json', 'npm-shrinkwrap.json',
  'SOURCE.md', 'SOURCE.zh-CN.md', 'LICENSES.md', 'THIRD-PARTY-NOTICES.txt',
]) if (!names.has(required)) throw Error(`Package is missing ${required}`);
for (const name of names) {
  if (/\.(so(?:\.\d+)*|dll|dylib)$/i.test(name) || /\.xcframework(?:\/|$)/i.test(name)) {
    throw Error(`Native binary must be a GitHub Release asset: ${name}`);
  }
  if (/^(scripts|ts|cmake|examples|artifacts)\//.test(name)
      || name.startsWith('cpp/') && name !== 'cpp/c_abi/occt_c_abi.h') {
    throw Error(`Implementation source must be in the corresponding-source archive: ${name}`);
  }
}
console.log(JSON.stringify({version:pack.version,files:names.size,size:pack.size,unpackedSize:pack.unpackedSize,integrity:pack.integrity}));
