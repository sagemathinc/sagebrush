// The S3 adapter's sizes (web/cloud/portable/r2-s3.ts) against a loopback stand-in for an endpoint that compresses: every
// request asks for the stored bytes (Accept-Encoding: identity, sent but not signed), and an answer without its
// length, or an encoded one (the encoded bytes' length), is an error, never a size (core's engine-publish, Nov 22 2026: R2 behind Cloudflare compressed a JSON
// object for a client's default gzip and dropped the length).  A ranged read still takes its size from Content-Range.
//   bun web/cloud/portable/test/r2-s3-length.ts
import { createServer, type AddressInfo, type Socket } from "node:net";
import { gzipSync } from "node:zlib";
import { PortableS3Bucket, S3Error } from "../r2-s3";
import { PortableR2ObjectBody } from "../r2";

function check(cond: unknown, what: string, evidence: unknown = null): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}
const BODY = Buffer.from(JSON.stringify({ files: "x".repeat(4000) }));
// (honest: honours Accept-Encoding; ignores: compresses anyway, as an edge may, chunked and with no length.  Raw HTTP
// over a socket, every header byte the test's: bun's node:http server adds a Content-Length: 0 of its own to a HEAD)
// (lengthed: compresses anyway and sends the compressed bytes' length, which isn't the object's)
let mode: "honest" | "ignores" | "lengthed" = "honest";
const seen: Record<string, string>[] = [];
function answer(sock: Socket, raw: string) {
  const [first, ...lines] = raw.split("\r\n");
  const method = first.split(" ")[0];
  const h: Record<string, string> = {};
  for (const l of lines) { const i = l.indexOf(":"); if (i > 0) h[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); }
  seen.push(h);
  const base = `Content-Type: application/json\r\nETag: "0123456789abcdef0123456789abcdef"\r\nLast-Modified: ${new Date(0).toUTCString()}\r\nConnection: close\r\n`;
  const range = /^bytes=(\d+)-(\d+)$/.exec(h.range ?? "");
  let head: string, body: Buffer = Buffer.alloc(0);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    head = `HTTP/1.1 206 Partial Content\r\n${base}Content-Range: bytes ${a}-${b}/${BODY.length}\r\nContent-Length: ${b - a + 1}\r\n`;
    body = BODY.subarray(a, b + 1);
  } else if (mode === "lengthed") {
    const z = gzipSync(BODY);
    head = `HTTP/1.1 200 OK\r\n${base}Content-Encoding: gzip\r\nContent-Length: ${z.length}\r\n`;
    if (method !== "HEAD") body = z;
  } else if (mode === "ignores") {
    head = `HTTP/1.1 200 OK\r\n${base}Content-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n`;
    const z = gzipSync(BODY);
    body = method === "HEAD" ? Buffer.alloc(0) : Buffer.concat([Buffer.from(z.length.toString(16) + "\r\n"), z, Buffer.from("\r\n0\r\n\r\n")]);
  } else {
    head = `HTTP/1.1 200 OK\r\n${base}Content-Length: ${BODY.length}\r\n`;
    if (method !== "HEAD") body = BODY;
  }
  sock.end(Buffer.concat([Buffer.from(head + "\r\n"), body]));
}
const server = createServer((sock) => {
  let buf = "";
  sock.on("data", (d) => { buf += d.toString("latin1"); if (buf.includes("\r\n\r\n")) answer(sock, buf.slice(0, buf.indexOf("\r\n\r\n"))); });
  sock.on("error", () => {});
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as AddressInfo).port;
const b = new PortableS3Bucket({ endpoint: `http://127.0.0.1:${port}`, bucket: "b", accessKeyId: "k", secretAccessKey: "s" });
let n = 0;
try {
  // (honest: the sizes are the object's, and every request asked for identity, unsigned)
  const h = await b.head("lib/x.json");
  check(h && h.size === BODY.length, "head: the object's size", h?.size);
  const g = await b.get("lib/x.json");
  check(g instanceof PortableR2ObjectBody && g.size === BODY.length && (await g.text()) === BODY.toString(), "get: the object, its size", (g as any)?.size);
  for (const r of seen) {
    check(r["accept-encoding"] === "identity", "a request asks for identity", r["accept-encoding"]);
    check(!/accept-encoding/.test(String(r.authorization)), "and doesn't sign it", r.authorization);
  }
  n += 4;
  // (an endpoint that compresses anyway, without a length or with the compressed bytes' length: head and a whole get
  // fail, never a size)
  for (const [m, op, run] of [["ignores", "head", () => b.head("lib/x.json")], ["ignores", "get", () => b.get("lib/x.json")],
    ["lengthed", "head", () => b.head("lib/x.json")], ["lengthed", "get", () => b.get("lib/x.json")]] as const) {
    mode = m;
    let err: unknown = null;
    try {
      const o = await run();
      err = { size: (o as any)?.size };
    } catch (e) {
      err = e;
    }
    check(err instanceof S3Error && err.code === "NoContentLength" && new RegExp(`^.*${op}: lib/x\\.json answered without its length`).test(err.message), `${m} ${op}: an answer without its length, or an encoded one, is an error`, String((err as any)?.message ?? JSON.stringify(err)));
    n++;
  }
  // (a ranged read: its size from Content-Range)
  const r = await b.get("lib/x.json", { range: { offset: 2, length: 5 } });
  check(r instanceof PortableR2ObjectBody && r.size === BODY.length && (await r.text()) === BODY.subarray(2, 7).toString(), "a ranged get: the size from Content-Range", (r as any)?.size);
  n++;
} finally {
  server.close();
}
console.log(`r2-s3 lengths: ${n} checks pass`);
