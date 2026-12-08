// Local development: serves public/ and the /api routes the same way Vercel does.
// Test without any keys:  REELIEF_MOCK_AI=1 npm run dev
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Load .env.local (or .env) so local runs see the same keys as Vercel.
for (const name of [".env.local", ".env"]) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".csv": "text/csv", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const port = Number(process.env.PORT || 3000);

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname.startsWith("/api/")) {
    const name = pathname.slice(5).replace(/[^a-z]/g, "");
    const file = path.join(root, "api", `${name}.js`);
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      return res.end("Not found");
    }
    try {
      // Windows needs a file:// URL here, not a D:\ path.
      const { default: handler } = await import(pathToFileURL(file).href);
      return await handler(req, res);
    } catch (e) {
      console.error(`[dev] /api/${name} failed:`, e);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "The local server hit an error. Check the Command Prompt window." }));
      }
      return;
    }
  }
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const full = path.join(root, "public", path.normalize(rel));
  if (!full.startsWith(path.join(root, "public")) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    return res.end("Not found");
  }
  res.writeHead(200, { "content-type": types[path.extname(full)] ?? "application/octet-stream" });
  fs.createReadStream(full).pipe(res);
});
server.listen(port, () => console.log(`Reelief running at http://localhost:${port}`));
