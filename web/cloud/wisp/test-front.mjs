// ci: web-sync.11 order=82
// What stands in front of a relay in a container (front.mjs), in the real Workers runtime (Miniflare): a WebSocket, /health and
// /ready reach the relay, and nothing else does, however it is written.
//   node web/cloud/wisp/test-front.mjs
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// (this folder's own, else the site's, which CI installs, else core's for its Worker tests)
const from = (name) => {
  for (const at of ["package.json", "../site/package.json", "../../test-workers/package.json"])
    try { return createRequire(join(here, at)).resolve(name); } catch {}
  throw new Error(`${name} isn't installed: npm ci --ignore-scripts in web/cloud/site`);
};
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = require(from("miniflare"));

let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));

const dir = mkdtempSync(join(tmpdir(), "relay-front-")), ORIGIN = "https://test.page", KEY = randomBytes(32);
let child;
process.on("exit", () => { child?.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });

// a real relay whose /list answers: the list has a number
const list = "# list 17\n", LIST = `17 ${createHash("sha256").update(list).digest("hex")}`;
writeFileSync(join(dir, "blocked"), list); writeFileSync(join(dir, "ask"), randomBytes(32).toString("base64"), { mode: 0o400 });
const site = createServer((q, a) => { q.resume(); q.on("end", () => a.end('{"may":true}')); });
child = spawn(process.execPath, [join(here, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH ?? "", PORT: "0", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN,
  ACCOUNTS: "site", ASK_URL: `http://127.0.0.1:${await listen(site)}`, ASK_KEY_FILE: join(dir, "ask"), BLOCKED_FILE: join(dir, "blocked"), MIB_PER_DAY: "10" } });
const port = await new Promise((done, failed) => { let t = ""; for (const o of [child.stdout, child.stderr]) o.on("data", (b) => { t += b; const m = /"listening":(\d+)/.exec(t); if (m) done(m[1]); }); child.on("exit", () => failed(new Error("the relay didn't start: " + t))); });
// and one that only notes what reaches it, and says yes to everything
const came = [], noted = createServer((q, a) => { came.push([q.method, q.url, q.headers]); a.end("reached"); });
noted.on("upgrade", (q, s) => { came.push([q.method, q.url, q.headers]); s.end("HTTP/1.1 403 noted\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); });

const start = (to) => new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [{ name: "front", compatibilityDate: "2026-10-01",
  modules: [{ type: "ESModule", path: "main.mjs", contents: `import { front } from "./front.mjs";
    export default { fetch: (req) => front(req, (r) => fetch(new Request(r.url.replace("http://relay", "http://127.0.0.1:${to}"), r))) };` },
  { type: "ESModule", path: "front.mjs", contents: readFileSync(join(here, "front.mjs"), "utf8") }] }] }));
const closed = createServer(), nobody = await listen(closed); await new Promise((r) => closed.close(r));
const fronts = [start(port), start(await listen(noted)), start(nobody)];
const [real, note, away] = await Promise.all(fronts.map(async (mf) => (await mf.ready).port));

/** what the first line and the headers written here are answered: its status, and its text */
const raw = (to, line, headers = [], body = "") => new Promise((done) => {
  const s = connect(to, "127.0.0.1"); let t = "";
  s.on("connect", () => s.write([line, "Host: relay.example.edu", "Connection: " + (headers.some((h) => /^upgrade:/i.test(h)) ? "Upgrade" : "close"), ...headers, "", body].join("\r\n")));
  // (the server may keep the connection open: the answer has ended when as much has come as it said)
  s.on("data", (b) => { t += b.toString("latin1"); const [head, ...rest] = t.split("\r\n\r\n"), n = /\r\ncontent-length: (\d+)/i.exec(head); if (rest.length && (/^HTTP\/1.1 101/.test(t) || rest.join("").length >= Number(n?.[1] ?? Infinity))) s.destroy(); });
  s.on("error", () => {}); s.on("close", () => done([Number(t.split(" ")[1]) || 0, t.split("\r\n\r\n").slice(1).join("")]));
});
const get = (to, path) => fetch(`http://127.0.0.1:${to}${path}`).then(async (r) => [r.status, await r.text()]);
const WS = ["Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: " + randomBytes(16).toString("base64")];
const token = (account) => { const m = `${account}.${Math.floor(Date.now() / 1000) + 600}`; return `${m}.` + createHmac("sha256", KEY).update(m).digest("base64url"); };
/** {opened, first}: the relay's first packet through the front, or how it ended */
const dial = (t) => new Promise((done) => {
  const w = new WebSocket(`ws://127.0.0.1:${real}/`, { protocols: ["sagebrush-wisp.v1", "t." + t], headers: { Origin: ORIGIN } }); w.binaryType = "arraybuffer";
  w.onmessage = (e) => { done({ protocol: w.protocol, first: new Uint8Array(e.data)[0] }); w.close(); };
  w.onerror = w.onclose = () => done("refused");
});

const parts = {
  async throughIt() {
    same([await get(real, "/health"), await get(real, "/ready")], [[200, "ok\n"], [200, "ok\n"]], "1a /health and /ready answer");
    same(await dial(token("ann")), { protocol: "sagebrush-wisp.v1", first: 3 }, "1b a WebSocket with a good token opens, and the relay's first packet comes");
    same(await dial(token("ann") + "x"), "refused", "1b ...and with another one it doesn't");
    same([await get(away, "/health"), await raw(away, "GET / HTTP/1.1", WS)], [[503, ""], [503, ""]], "1c a relay that can't be reached: 503, without a word of why");
  },
  async list() {
    same(await get(port, "/list"), [200, LIST + "\n"], "2a the relay itself answers /list");
    for (const path of ["/list", "/list/", "//list", "/list?", "/list?x=/health", "/./list", "/health/../list", "/health/%2e%2e/list", "/%6cist", "/%2flist", "/LIST", "/list%00", "/list;x", "/list#/health"]) {
      const got = [await raw(real, `GET ${path} HTTP/1.1`), await raw(real, `GET ${path} HTTP/1.1`, WS)];
      ok(got.every(([s, t]) => (s === 404 || s === 400) && !t.includes("17")), `2b ${path}: not through the front, nor as a WebSocket`, got);
    }
  },
  async nothingElse() {
    for (const [what, line, ...more] of [["the start page", "GET / HTTP/1.1"], ["another path", "GET /x HTTP/1.1"], ["a query", "GET /health?x HTTP/1.1"], ["an empty query", "GET /ready? HTTP/1.1"], ["another path under it", "GET /health/x HTTP/1.1"],
      ["HEAD", "HEAD /health HTTP/1.1"], ["POST", "POST /health HTTP/1.1", ["Content-Length: 2"], "hi"], ["POST with GET's name in a header", "POST /list HTTP/1.1", ["X-HTTP-Method-Override: GET", "Content-Length: 0"]],
      ["the address in a header", "GET / HTTP/1.1", ["X-Original-URL: /list", "X-Rewrite-URL: /list"]], ["a WebSocket elsewhere", "GET /health HTTP/1.1", WS], ["a WebSocket with a token in its address", "GET /?t=a.1.b HTTP/1.1", WS], ["another upgrade", "GET / HTTP/1.1", ["Upgrade: h2c"]]]) {
      const [s] = await raw(note, line, ...more);
      same(s, 404, `3a ${what}: 404`);
    }
    same(came.length, 0, "3a ...and nothing of it has reached the relay");
    await raw(note, "GET /health HTTP/1.1", ["Cookie: a=b", "X-Other: c", "Authorization: Bearer d"]);
    await raw(note, "GET / HTTP/1.1", [...WS, "Origin: " + ORIGIN, "Sec-WebSocket-Protocol: sagebrush-wisp.v1, t.x", "Cookie: a=b", "X-Other: c", "Authorization: Bearer d"]);
    same(came.map(([m, u, h]) => [m, u, h.origin, h["sec-websocket-protocol"], ["cookie", "x-other", "authorization"].filter((x) => x in h)]),
      [["GET", "/health", undefined, undefined, []], ["GET", "/", ORIGIN, "sagebrush-wisp.v1, t.x", []]], "3b what does reach it has the page's origin and the protocols, and none of the other headers");
  },
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
await Promise.all(fronts.map((mf) => mf.dispose()));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of what stands in front passed`);
process.exit(failures ? 1 : 0);
