// Local verification server only: serve an immutable built tree with one pinned wire policy.
// Every successful response's compressed BODY length is recorded, including worker/SW requests and repeats.
import { deadline } from "../test-deadline.mjs";
import { createServer } from "node:http";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { gzipSync, constants as zlibConstants } from "node:zlib";
import { createHash } from "node:crypto";
const mime = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain", ".webmanifest": "application/manifest+json" };
export async function serveBuilt(directory) {
  const root = realpathSync(directory), requests = [];
  const rules = [];
  let rule;
  for (const line of readFileSync(resolve(root, "_headers"), "utf8").split("\n")) {
    if (line.startsWith("/")) { rule = { path: line.trim(), headers: {} }; rules.push(rule); }
    else if (rule && /^\s+[^:#]+:/.test(line)) {
      const at = line.indexOf(":"); rule.headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  const headersFor = (path) => Object.assign({}, ...rules.filter((r) => r.path === path || r.path.endsWith("*") && path.startsWith(r.path.slice(0, -1))).map((r) => r.headers));
  let offline = false, sequence = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    // This local fixture has no account backend. Keep the page's optional
    // capability probe deterministic; it returns the documented null user.
    // The fixture response is charged and labelled separately from built files.
    const accountProbe = url.pathname === "/api/share/me";
    const syncProbe = url.pathname === "/api/sync/v1/status";
    const versionProbe = url.pathname === "/api/version";
    const fixture = accountProbe || syncProbe || versionProbe;
    let path;
    try {
      path = fixture ? resolve(root, "index.html") : realpathSync(resolve(root, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
      if (statSync(path).isDirectory()) path = realpathSync(resolve(path, "index.html"));
      if (!path.startsWith(root + sep)) throw new Error("outside build root");
    } catch { res.writeHead(404); res.end(); return; }
    const record = { sequence: ++sequence, path: url.pathname, query: url.search, method: req.method, started_ms: performance.now(), completed: false, aborted: false, emitted_encoded_body_bytes: 0, emission_measurement: "socket.bytesWritten minus HTTP response headers; partial responses remain incomplete" };
    requests.push(record);
    if (offline) { record.status = 0; record.aborted = true; record.completed = true; record.compressed_body_bytes = 0; record.ended_ms = performance.now(); req.socket.destroy(); return; }
    const raw = fixture ? Buffer.from((accountProbe || versionProbe) ? "null" : '{"available":false,"enabled":false}') : readFileSync(path), compressed = gzipSync(raw, { level: 9, strategy: zlibConstants.Z_DEFAULT_STRATEGY });
    const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    const body = gzip ? compressed : raw;
    Object.assign(record, { status: 200, canonical_artifact: fixture ? (accountProbe ? "fixture:anonymous-share-status" : syncProbe ? "fixture:sync-unavailable" : "fixture:no-cloud-release-version") : path.slice(root.length + 1), sha256: createHash("sha256").update(raw).digest("hex"), raw_body_bytes: raw.length, compressed_body_bytes: body.length, content_encoding: gzip ? "gzip" : "identity" });
    const socket = req.socket, beforeBytes = socket.bytesWritten;
    const emitted = () => { record.emitted_encoded_body_bytes = Math.max(0, Math.min(body.length, socket.bytesWritten - beforeBytes - Buffer.byteLength(res._header ?? ""))); };
    res.writeHead(200, { "Content-Type": fixture ? "application/json" : mime[extname(path)] ?? "application/octet-stream", "Content-Length": String(body.length), ...(gzip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}), "Cache-Control": "no-cache", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff", "X-SB-Response-ID": String(record.sequence), "Server-Timing": `sbresponse;desc="${record.sequence}"`, ...headersFor(url.pathname) });
    res.on("finish", () => { emitted(); record.completed = true; record.ended_ms = performance.now(); });
    res.on("close", () => { emitted(); if (!res.writableFinished) { record.aborted = true; record.partial_count_exact = false; record.ended_ms = performance.now(); } });
    res.end(body);
  });
  await deadline("Plotly", "server listen", (signal) => new Promise((ok, no) => {
    server.once("error", no);
    server.listen({ port: 0, host: "127.0.0.1", signal }, ok);
  }));
  return { url: `http://127.0.0.1:${server.address().port}/`, requests, setOffline(value) { offline = value; },
    close: () => deadline("Plotly", "server close", () => new Promise((ok, no) => {
      server.close((e) => e ? no(e) : ok());
      // A partial request can outlive the browser. Stop accepting before dropping clients.
      server.closeAllConnections();
    }), 5000) };
}
