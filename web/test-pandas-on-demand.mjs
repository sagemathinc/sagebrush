// ci: web-browser/notebook order=195
// pandas on demand (QRPM 1b): the site's notebooks' package set, built by
// web/build.ts and named in pkgset/latest.json, in headless Chromium against
// web/dist as built (web/serve.py behind a proxy that records each path and
// the bytes served under pkg/):
// - latest.json names a set with pandas, source only (no precompiled chunk,
//   so its id doesn't move with the core's build);
// - a notebook that never imports pandas fetches none of its chunks;
// - `import pandas` in a cell fetches its source chunk, once, and runs
//   (a DataFrame, a read_csv of a file the notebook wrote), with the plain
//   worker and with the runner;
// - nothing else under pkg/ is fetched for it;
// - a notebook that keeps an earlier set (web/pkgsets/) imports pandas from that
//   one, in a browser that has nothing of it yet.
//   bun web/build.ts && node web/test-pandas-on-demand.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { browserCall, socketOpen } from "./test-deadline.mjs";
import { devtoolsPort, devtoolsTargets, launchChrome, startServe } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";

const here = new URL(".", import.meta.url).pathname;
const dist = join(here, "dist");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };
setTimeout(() => { console.log("FAIL the test did not end within 400 s"); process.exit(1); }, 400_000).unref();

// the set the build published
const S = JSON.parse(readFileSync(join(dist, "pkgset", "latest.json"), "utf8")).id;
const index = JSON.parse(readFileSync(join(dist, "pkgset", S + ".json"), "utf8"));
const ids = Object.keys(index.packages);
const pandas = index.packages[ids.find((id) => id.startsWith("@sagebrush/pandas@"))];
ok(/^[0-9a-f]{64}$/.test(S) && !!pandas, `latest.json names a set with pandas (${ids.join(", ")})`);
ok(pandas && Object.keys(pandas.pre).length === 0, "source only: no precompiled chunk");
const SRC = `/pkg/${pandas?.src.sha256}.json`;

// (each way out ends the servers, a wait that fails before its suite's own cleanup included; launchChrome does it for Chrome)
const servers = new Set();
process.on("exit", () => { for (const p of servers) p.kill("SIGKILL"); });
// web/dist behind a recording proxy
async function site() {
  const { child: server, port: listening } = startServe(() => { const p = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "ignore"] }); servers.add(p); return p; });
  const upstream = await listening;
  const asked = [];
  const bytes = new Map(); // a pkg/ path -> bytes served
  const front = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    asked.push(path);
    const up = request({ host: "127.0.0.1", port: upstream, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      if (path.startsWith("/pkg/")) r.on("data", (d) => bytes.set(path, (bytes.get(path) ?? 0) + d.length));
      r.pipe(res);
    });
    up.on("error", () => { res.destroy(); });
    req.pipe(up);
  });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const stop = () => new Promise((r) => { server.kill(); front.closeAllConnections?.(); front.close(() => r()); });
  return { url: `http://127.0.0.1:${front.address().port}/`, asked, bytes, stop };
}

// a Chrome with a fresh profile, one tab
async function chromium() {
  const { chrome, profile, close: end } = launchChrome("sb-pandas-demand-chrome-", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const port = await devtoolsPort(profile, undefined, { child: chrome });
  // (every wait of the start bounded, and named if it fails: one of them once hung until the 400 s above, without a word)
  const target = (await devtoolsTargets(port)).find((t) => t.type === "page");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await socketOpen(ws);
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); }, 120_000);
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (expr, ms = 30000) => { for (let i = 0; i < ms / 100; i++) { if (await ev(expr)) return true; await sleep(100); } return false; };
  await send("Page.enable");
  await send("Runtime.enable");
  const cell = (k) => `document.querySelectorAll('.cell')[${k}]`;
  const t = {
    errors, ev, until,
    // (the person allowing the notebook's file changes, as a person does; a refusing interpreter is replaced by a plain one)
    allow: async () => { await allowFiles(send, ev); return until("sagebrush.kernel.ready", 60000); },
    open: async (url) => { await send("Page.navigate", { url }); return until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000); },
    // a run in a new last cell, waited for: its output
    run: async (code, ms = 120000) => {
      const k = await ev(`(() => { const cs = [...document.querySelectorAll('.cell')]; if (cs.at(-1).querySelector('textarea').value.trim()) document.querySelector('#add').click(); return document.querySelectorAll('.cell').length - 1; })()`);
      await ev(`(() => { const c = ${cell(k)}; const ta = c.querySelector('textarea'); ta.value = ${JSON.stringify(code)}; ta.dispatchEvent(new Event('input', {bubbles: true})); c.querySelector('[data-a=run]').click(); })()`);
      await until(`${cell(k)}?.querySelector('.time')?.textContent.endsWith(' ms')`, ms);
      return String(await ev(`${cell(k)}?.querySelector('.out')?.textContent ?? ''`));
    },
  };
  const close = async () => {
    ws.close();
    await end();
  };
  return { t, close };
}

const PANDAS = [
  "import pandas as pd",
  "df = pd.DataFrame({'a': [1, 2, 3], 'b': [0.5, 1.5, 2.5]})",
  "print(df.shape, df['a'].sum(), list(df.columns))",
  "open('pts.csv', 'w').write('x,y\\n1,2\\n3,4\\n')",
  "print(pd.read_csv('pts.csv')['y'].mean())",
].join("\n");

for (const runner of ["0", "1"]) {
  const s = await site(), c = await chromium();
  const what = runner === "1" ? "the runner" : "the plain worker";
  try {
    const { t } = c;
    ok(await t.open(s.url + "?runner=" + runner), `${what}: the notebook page is ready`);
    // (its cells write a CSV and read it back; and a notebook that may not change files never gets a plain worker)
    ok(await t.allow(), `${what}: file changes allowed for this notebook`);
    const plain = await t.run("print(sum(range(10)))");
    ok(plain.includes("45"), `${what}: a cell without pandas runs (${JSON.stringify(plain)})`);
    await sleep(1000);
    ok(!s.asked.some((p) => p.startsWith("/pkg/")), `${what}: no package chunk fetched before an import asks for one (${s.asked.filter((p) => p.startsWith("/pkg/")).join(", ")})`);
    const out = await t.run(PANDAS);
    ok(out.includes("(3, 2) 6 ['a', 'b']") && out.includes("3.0"), `${what}: import pandas runs (${JSON.stringify(out)})`);
    const pkg = s.asked.filter((p) => p.startsWith("/pkg/"));
    ok(pkg.length === 1 && pkg[0] === SRC, `${what}: exactly pandas' source chunk fetched, once (${pkg.join(", ")})`);
    console.log(`     (${what}: ${s.bytes.get(SRC) ?? 0} bytes served for the chunk; the set's index ${s.asked.includes(`/pkgset/${S}.json`) ? "fetched" : "NOT fetched"})`);
    const again = await t.run("import pandas\nprint(pandas.Series([1, 2]).sum())");
    ok(again.includes("3") && s.asked.filter((p) => p.startsWith("/pkg/")).length === 1, `${what}: a second import fetches nothing more (${JSON.stringify(again)})`);
    ok(!t.errors.length, `${what}: no exceptions on the page: ` + JSON.stringify(t.errors));
  } finally { await c.close(); await s.stop(); }
}

// a notebook of the page that keeps an earlier set: both sets are served, and it goes on with its own
const KEPT = readdirSync(join(here, "pkgsets")).map((f) => f.slice(0, -5));
ok(KEPT.length > 0 && !KEPT.includes(S), `kept sets beside the latest: ${KEPT.map((k) => k.slice(0, 12)).join(", ")}`);
for (const kept of KEPT) for (const runner of ["0", "1"]) {
  const s = await site(), c = await chromium();
  const what = `${runner === "1" ? "the runner" : "the plain worker"}, a notebook that keeps set ${kept.slice(0, 12)}`;
  try {
    const { t } = c;
    for (const id of [S, kept]) {
      const r = await fetch(`${s.url}pkgset/${id}.json`), b = Buffer.from(await r.arrayBuffer());
      ok(r.status === 200 && createHash("sha256").update(b).digest("hex") === id, `the site serves set ${id.slice(0, 12)} (${r.status})`);
    }
    ok(await t.open(s.url + "?runner=" + runner) && await t.allow(), `${what}: the notebook page is ready`);
    await t.ev(`(async () => { sagebrush.notebook.setMeta({ pkgset: ${JSON.stringify(kept)} }); await sagebrush.notebook.saved(); })()`);
    // (opened again, as a person comes back to it: its interpreter starts with the set it keeps)
    const from = s.asked.length;
    ok(await t.open(s.url + "?runner=" + runner) && await t.until("sagebrush.kernel.ready", 60000), `${what}: opened again`);
    ok(await t.ev("sagebrush.notebook.meta.pkgset") === kept, `${what}: it still names that set`);
    const out = await t.run("import pandas as pd\nprint(pd.DataFrame({'a': [1, 2, 3]})['a'].sum())");
    const asked = s.asked.slice(from).filter((p) => /^\/(pkgset|pkg)\//.test(p));
    ok(out.trim().startsWith("6") && asked.includes(`/pkgset/${kept}.json`), `${what}: import pandas runs (${JSON.stringify(out.slice(0, 300))}; ${asked.join(", ")})`);
    ok(!asked.includes(`/pkgset/${S}.json`) && await t.ev("sagebrush.notebook.meta.pkgset") === kept, `${what}: with its own set, not the latest`);
    ok(!t.errors.length, `${what}: no exceptions on the page: ` + JSON.stringify(t.errors));
  } finally { await c.close(); await s.stop(); }
}

console.log(failures ? `${failures} failures` : "all passed");
process.exit(failures ? 1 : 0);
