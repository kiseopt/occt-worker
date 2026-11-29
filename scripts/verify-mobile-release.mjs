import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const directory = process.argv[2];
if (!directory) throw Error('Usage: node scripts/verify-mobile-release.mjs DIRECTORY');
// HarmonyOS (occt-kernel-harmony-arm64.tar.gz) is deferred for now.
const expected = ['OcctKernel.xcframework.zip', 'occt-kernel-android-arm64.tar.gz'];
const names = (await readdir(directory)).sort();
if (JSON.stringify(names) !== JSON.stringify(expected)) throw Error(`Incomplete or unexpected mobile assets: ${names}`);
const sums = [];
for (const name of names) {
  const bytes = await readFile(join(directory, name));
  if (bytes.length < 1024) throw Error(`${name} is empty or truncated`);
  const zip = name.endsWith('.zip');
  if (zip ? bytes.readUInt32LE(0) !== 0x04034b50 : bytes.readUInt16LE(0) !== 0x8b1f) throw Error(`${name}: invalid archive signature`);
  sums.push(`${createHash('sha256').update(bytes).digest('hex')}  ${name}`);
}
await writeFile(join(directory, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
console.log(`Verified ${names.length} mobile archives; ${join(directory, 'SHA256SUMS.txt')}`);
