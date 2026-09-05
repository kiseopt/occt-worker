import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
async function markdownFiles(directory, recursive) {
  const paths = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isFile() && entry.name.endsWith(".md")) paths.push(path);
    if (recursive && entry.isDirectory()) paths.push(...await markdownFiles(path, true));
  }
  return paths;
}
const paths = [
  ...await markdownFiles(root, false),
  ...await markdownFiles(resolve(root, "docs"), true),
  ...await markdownFiles(resolve(root, "examples"), true),
  resolve(root, "tests/device/README.md"),
];
const files = new Map(await Promise.all(paths.map(async (path) => [path, (await readFile(path, "utf8")).replace(/\r\n/g, "\n")])));
const prose = (body) => body.replace(/```[^\n]*\n[\s\S]*?```/g, "");
const slug = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "").replace(/ /g, "-");
function anchors(body) {
  const seen = new Map();
  return new Set([...prose(body).matchAll(/^#{1,6} (.+)$/gm)].map((match) => {
    const name = slug(match[1].trim());
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return count ? `${name}-${count}` : name;
  }));
}
const failures = [];
let links = 0;
for (const [path, body] of files) {
  if ((body.match(/^```/gm)?.length ?? 0) % 2) failures.push(`${path}: unclosed code fence`);
  for (const match of prose(body).matchAll(/\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
    const link = match[1];
    if (/^[a-z]+:/i.test(link)) continue;
    links++;
    const [target, hash] = link.split("#");
    const absolute = target ? resolve(dirname(path), decodeURIComponent(target)) : path;
    try {
      const info = await stat(absolute);
      if (hash && info.isFile() && extname(absolute) === ".md") {
        const source = files.get(absolute) ?? await readFile(absolute, "utf8");
        if (!anchors(source).has(decodeURIComponent(hash))) failures.push(`${path}: missing anchor ${link}`);
      }
    } catch { failures.push(`${path}: missing target ${link}`); }
  }
}
assert.deepEqual(failures, []);
const codeBlocks = (body) => [...body.matchAll(/```(?:js|sh)\n([\s\S]*?)```/g)].map((match) => match[1]);
for (const base of ["README", "examples/README", "docs/workflows"]) {
  assert.deepEqual(codeBlocks(files.get(resolve(root, `${base}.md`))), codeBlocks(files.get(resolve(root, `${base}.zh-CN.md`))), `${base}: English and Chinese examples differ`);
}
console.log(`documentation: ${files.size} Markdown files, ${links} local links and anchors, 3 bilingual example sets verified`);
