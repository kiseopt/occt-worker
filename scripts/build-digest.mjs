import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

/** Reproducible source/config identity, distinct from a binary's own SHA-256. */
export async function buildDigests() {
  const root = new URL("../", import.meta.url);
  const inputs = ["CMakeLists.txt", "CMakePresets.json", "scripts/generate-protocol.mjs", "scripts/build-digest.mjs", "scripts/build-config.ps1"];
  async function walk(path) {
    for (const entry of await readdir(new URL(path, root), { withFileTypes: true })) {
      const child = `${path}${entry.name}`;
      if (entry.isDirectory()) await walk(`${child}/`);
      else if (/\.(cpp|hpp|h|cmake|txt|json|map|exports)$/.test(child)
        && !child.endsWith("build_identity.generated.h")
        && child !== "protocol/artifacts.json") inputs.push(child);
    }
  }
  for (const path of ["cpp/", "cmake/", "protocol/"]) await walk(path);
  const hash = createHash("sha256");
  // Binary hashes change after linking; including them would make the identity
  // recursively depend on itself. Only source pins and ABI/build settings belong here.
  const { sources, protocolVersion, pluginAbiVersion, buildFamilies } = JSON.parse(
    await readFile(new URL("protocol/artifacts.json", root), "utf8"));
  hash.update(JSON.stringify({ sources, protocolVersion, pluginAbiVersion, buildFamilies }));
  for (const path of inputs.sort()) {
    // Git checkouts can use CRLF on Windows; text identity must survive Git's
    // line-ending normalization so local and runner builds describe one source.
    const text = (await readFile(new URL(path, root), "utf8")).replace(/\r\n/g, "\n");
    hash.update(path).update("\0").update(text).update("\0");
  }
  const source = hash.digest("hex");
  return Object.fromEntries(["native", "wasm"].map((runtime) => [runtime,
    createHash("sha256").update(source).update(runtime).digest("hex")]));
}
