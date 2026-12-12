// sb cloud in the browser (prototype): the stand-in for the Worker that would serve a signed-in user's volume.
// GET /v/<volume>/<key> (optionally with a Range header) -> the object from DEV R2, signed here with SigV4, so the
// credential never reaches the client. Listens on 127.0.0.1 only; serves only test volumes (bench-, cf-, trial-).
// Counts bytes served per request (the client's cost).
//   SBCLOUD_CREDS=<file> SBCLOUD_BUCKET=<bucket> node proxy.mjs [port]
import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";

// (parsed as the CLI does: key=value or key: value lines, values trimmed of spaces and quotes)
const creds = Object.fromEntries(fs.readFileSync(process.env.SBCLOUD_CREDS, "utf8").split("\n")
  .map((l) => l.match(/^\s*([^=:]+?)\s*[=:]\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']+|["']+$/g, "")]));
const bucket = process.env.SBCLOUD_BUCKET;
const host = creds.s3_endpoint.replace(/^https?:\/\//, "").replace(/\/$/, "");
const TEST = /^(bench-|cf-|trial-)[A-Za-z0-9_.-]+$/;
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

function signed(method, key, range, body) {
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amz.slice(0, 8);
  const path = "/" + enc(bucket + "/" + key);
  const payload = sha(body ?? "");
  const headers = { host, "x-amz-content-sha256": payload, "x-amz-date": amz };
  if (range) headers.range = range;
  const names = Object.keys(headers).sort();
  const canon = [method, path, "", ...names.map((n) => `${n}:${headers[n]}`), "", names.join(";"), payload].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha(canon)].join("\n");
  let k = hmac("AWS4" + creds.secret_access_key, day);
  for (const p of ["auto", "s3", "aws4_request"]) k = hmac(k, p);
  const sig = crypto.createHmac("sha256", k).update(toSign).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.access_key_id}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}`;
  return { host, path, headers };
}

let served = 0, requests = 0;
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/stats") { res.end(JSON.stringify({ requests, served })); return; }
  if (u.pathname === "/stats/reset") { requests = 0; served = 0; res.end("{}"); return; }
  const m = u.pathname.match(/^\/v\/([^/]+)\/(.+)$/);
  if (!m || !TEST.test(m[1]) || m[2].includes("..")) { res.statusCode = 403; res.end("no"); return; }
  const key = `vols/${m[1]}/${decodeURIComponent(m[2])}`;
  if (req.method === "PUT") {
    // (writes only under sbx/: the prototype's extension objects, never the repository)
    if (!m[2].startsWith("sbx/")) { res.statusCode = 403; res.end("no"); return; }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const o = signed("PUT", key, null, body);
      const out = https.request({ method: "PUT", host: o.host, path: o.path, headers: { ...o.headers, "content-length": body.length } }, (r) => {
        r.resume(); r.on("end", () => { res.statusCode = r.statusCode; res.end(); });
      });
      out.on("error", (e) => { res.statusCode = 502; res.end(String(e.message)); });
      out.end(body);
    });
    return;
  }
  const o = signed("GET", key, req.headers.range);
  https.get({ host: o.host, path: o.path, headers: o.headers }, (r) => {
    requests++;
    res.writeHead(r.statusCode, { "content-type": "application/octet-stream", "access-control-allow-origin": "*" });
    r.on("data", (c) => { served += c.length; res.write(c); });
    r.on("end", () => res.end());
  }).on("error", (e) => { res.statusCode = 502; res.end(String(e.message)); });
}).listen(Number(process.argv[2] || 8787), "127.0.0.1", () => console.log("proxy on 127.0.0.1:" + (process.argv[2] || 8787)));
