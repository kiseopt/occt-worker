import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".md": "text/plain; charset=utf-8", ".step": "application/step", ".png": "image/png", ".svg": "image/svg+xml" };
const allowed = /^(examples\/|dist\/|wasm\/|artifacts\/|docs\/|node_modules\/(three|lucide)\/|README(?:\.zh-CN)?\.md$)/;

export function createDemoServer() {
  return createServer(async (request, response) => {
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (pathname === "/") {
        response.writeHead(302, { Location: "/examples/viewer/index.html" }).end();
        return;
      }
      const resource = pathname.slice(1);
      if (!allowed.test(resource) || resource.includes("\\")) throw new Error("not found");
      const path = await realpath(resolve(root, resource));
      const within = relative(root, path);
      if (within.startsWith(`..${sep}`) || within === ".." || isAbsolute(within) || !allowed.test(within.split(sep).join("/"))) throw new Error("not found");
      const info = await stat(path);
      if (!info.isFile()) throw new Error("not found");
      response.writeHead(200, {
        "Content-Type": types[extname(path)] ?? "application/octet-stream",
        "Content-Length": info.size,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      });
      if (request.method === "HEAD") response.end();
      else createReadStream(path).on("error", () => response.destroy()).pipe(response);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const requested = process.argv.find((arg) => arg.startsWith("--port="));
  let port = requested ? Number(requested.split("=")[1]) : 4173;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port");
  const server = createDemoServer();
  let attempts = 0;
  server.on("error", (error) => {
    if (error.code === "EADDRINUSE" && ++attempts < 20 && port < 65535) server.listen(++port, "127.0.0.1");
    else { console.error(error); process.exitCode = 1; }
  });
  server.on("listening", () => console.log(`occt-worker demo: http://127.0.0.1:${port}/`));
  server.listen(port, "127.0.0.1");
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
}
