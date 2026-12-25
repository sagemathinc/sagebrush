// ci: web-runner order=123 chrome
// Functions compiled without a marker, in the browser's worker, with the switch on (design/jit-auto.md; it is off for
// everyone, and here only `_njit.auto(True)` in the cells turns it on), in headless Chromium against the built worker:
//   - off, nothing is watched, and the compiler is not fetched;
//   - on, a hot function called with what compiled code does not take (lists, objects, a namedtuple) does not fetch it either;
//   - on, a hot function is compiled, with the interpreter's result, stores and errors;
//   - a wrong result, put into the compiled code on purpose, is found by a check: Python's is returned, the function
//     stays with Python, a line says so, and the report is kept in this browser's storage and nowhere else: no message
//     to the page and no request has it, the same report again is one report, and the newest 20 are kept;
//   - where storage is refused the report is in the session, and the line on the screen promises no more.
//   bun web/build.ts, then node web/test-jit-auto.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "./test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), "sb-jit-auto-"));
const serve = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "ignore"] });
const site = await new Promise((r) => serve.stdout.once("data", (d) => r(Number(String(d).trim().split(/\s+/).pop()))));
const profile = join(tmp, "profile");
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cdp = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300 && !targets; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); } catch { await sleep(100); }
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  waiting.get(m.id)?.(m.result ?? m.error);
  waiting.delete(m.id);
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result?.value;
};
let fails = 0;
const check = (ok, what, got) => {
  console.log((ok ? "ok   " : "FAIL ") + what + (ok || got === undefined ? "" : ": " + JSON.stringify(got).slice(0, 1500)));
  if (!ok) fails++;
};
// Code of this test runs in the worker before the worker's own. It records each request, adds 1 to the results of a
// compiled function while `spoil` is on, and with `closed` its storage is refused. `spoil` arrives as a message of the
// test's, the only one the worker does not see.
const PRELUDE = (closed) => `
  const real = Function;
  let spoil = false;
  const make = (target, args) => {
    const made = Reflect.construct(target, args);
    if (args[0] !== "H" || args[2] !== "K") return made;
    return (...xs) => { const run = made(...xs); return (...ys) => { const r = run(...ys); return spoil && typeof r === "number" ? r + 1 : r; }; };
  };
  // (the minifier may drop the "new")
  self.Function = new Proxy(real, { construct: make, apply: (target, self, args) => make(target, args) });
  addEventListener("message", (e) => { if (e.data?.spoil !== undefined) { spoil = e.data.spoil; e.stopImmediatePropagation(); } });
  const asked = [];
  const note = (url, body) => { asked.push(String(url?.url ?? url) + " " + String(body ?? "")); };
  const f = self.fetch; self.fetch = (u, o) => { note(u, o?.body); return f(u, o); };
  const { open, send } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (m, u, ...r) { note(u); return open.call(this, m, u, ...r); };
  XMLHttpRequest.prototype.send = function (b) { note("", b); return send.call(this, b); };
  addEventListener("message", (e) => { if (e.data?.asked) { e.stopImmediatePropagation(); postMessage({ asked }); } });
  ${closed ? `Object.defineProperty(self, "indexedDB", { value: { open() { throw new DOMException("denied", "SecurityError"); } } });` : ""}
`;
// The site, and beside it /tested-open.js and /tested-closed.js: workers that run PRELUDE and then the site's worker, under
// the headers the site gives that one (its content security policy is the worker's own).
const server = createServer(async (q, a) => {
  const [, kind, part] = /^\/tested-(open|closed)(-first)?\.js$/.exec(q.url) ?? [];
  const r = await fetch(`http://127.0.0.1:${site}${kind ? "/sagebrush-worker.js" : q.url}`);
  const headers = Object.fromEntries([...r.headers].filter(([k]) => !["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)));
  const own = !kind ? null : part ? PRELUDE(kind === "closed") : `import "./tested-${kind}-first.js"; import "./sagebrush-worker.js";`;
  a.writeHead(r.status, headers);
  a.end(own ?? Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();
const start = (name, kind = "open") => ev(`(() => {
  const w = new Worker(${JSON.stringify(`tested-${kind}.js`)}, { type: "module" });
  const s = (window.__sessions ??= {})[${JSON.stringify(name)}] = { w, all: [], runs: new Map(), next: 1 };
  w.onmessage = (e) => {
    const m = e.data;
    if (m?.asked) return s.gotAsked(m.asked);
    s.all.push(m);
    const r = s.runs.get(m?.id);
    if (!r) return;
    if (m.stream) r.out[m.stream] += m.text;
    if (m.done) { s.runs.delete(m.id); r.res({ ...r.out, error: m.error ?? null }); }
  };
  w.postMessage({ files: [] });
  w.postMessage({ init: { limits: null } });
  return true;
})()`);
const run = (name, code) => ev(`new Promise((res) => {
  const s = window.__sessions[${JSON.stringify(name)}], id = s.next++, r = { res, out: { stdout: "", stderr: "" } };
  s.runs.set(id, r);
  setTimeout(() => { if (s.runs.delete(id)) res({ ...r.out, error: "timed out" }); }, 60000);
  s.w.postMessage({ id, code: ${JSON.stringify(code)} });
})`);
const spoil = (name, on) => ev(`(window.__sessions[${JSON.stringify(name)}].w.postMessage({ spoil: ${on} }), true)`);
const asked = (name) => ev(`new Promise((r) => { const s = window.__sessions[${JSON.stringify(name)}]; s.gotAsked = r; s.w.postMessage({ asked: true }); })`);
const messages = (name) => ev(`JSON.stringify(window.__sessions[${JSON.stringify(name)}].all, (k, v) => ArrayBuffer.isView(v) || v instanceof ArrayBuffer ? null : v)`);
const kept = () => ev(`(async () => {
  if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-jit-reports")) return [];
  const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-jit-reports"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const all = await new Promise((ok, no) => { const r = db.transaction("reports").objectStore("reports").get("newest"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  db.close();
  return (all ?? []).map((r) => r.text);
})()`);
const until = async (f) => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await sleep(50); } return null; };

const FUNCTIONS = `
import numpy as np
def secret_total(a, out):
    s = 0.0
    for i in range(len(a)):
        s += a[i]
        out[i] = s
    return float(s)
def root(a):
    s = 0.0
    for x in a:
        if x < 0: raise ValueError(f"negative: {x}")
        s += x ** 0.5
    return float(s)
a = np.arange(1501.) + 0.5
b = a.copy(); b[1400] = -1.0
`;
const USE = `
out = np.zeros(1501)
print([secret_total(a, out) for k in range(5)][-1], out[3], out[1499], root(a) == root(a))
try: root(b)
except ValueError as e: print(e)
`;
const WANT = "1126500.5 8.0 1125000.0 True\nnegative: -1.0\n";
// (a check comes when the time saved allows one: after some hundreds of calls)
const MANY = `
out = np.zeros(1501)
r = [secret_total(a, out) for k in range(3000)]
print(r[-1], out[3], len(set(r[-100:])))
`;
// (hot, and called with what compiled code does not take: the sum is the interpreter's)
const OTHERS = `
import collections, re, numpy as np
class P: pass
class Rational: pass
class T(tuple): pass
class F(float): pass
def others(a, n):
    s = 0
    for k in range(n): s += k
    return s
Q = collections.namedtuple("Q", "x y")
values = [[1], {1: 2}, "a", len, P(), Rational(), T((1, 2)), Q(1, 2), ((1, [2]), 3), F(2), 1j, {1}, range(3), np.zeros((2, 2, 2)), np.zeros(3, "c16"), np.uint8(1)]
def fresh():
    d = {}
    exec(SOURCE, d)
    return d["others"]
SOURCE = "def others(a, n):\\n    s = 0\\n    for k in range(n): s += k\\n    return s\\n"
print({f(a, 200000) for a in values for f in [fresh()] for k in range(4)})
for a in values: others(a, 200000)
print(len(re.findall("a is .*, which is not supported", _njit.report())), "a is of type Rational, which" in _njit.report(), "a is a 3-D array of float64, which" in _njit.report())
`;
const COMPILER = /mod-jit\.pre\./;

try {
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await until(() => ev(`document.readyState === "complete"`));

  await start("off");
  let r = await run("off", FUNCTIONS + USE + "import _njit; print(repr(_njit.report()))");
  check(r.stdout === WANT + "''\n" && r.stderr === "" && r.error === null, "off: the results, and nothing is watched", r);
  check(!(await asked("off")).some((x) => COMPILER.test(x)), "off: the compiler is not fetched");

  await start("on");
  await run("on", "import _njit; _njit.auto(True)");
  r = await run("on", OTHERS);
  const [sums, said] = r.stdout.split("\n");
  check(sums === "{19999900000}" && /^\d+ True True$/.test(said) && parseInt(said) >= 16 && r.stderr === "", "on: hot functions called with other objects are reported", r);
  check(!(await asked("on")).some((x) => COMPILER.test(x)), "on: the compiler is not fetched for that");
  r = await run("on", FUNCTIONS + USE);
  check(r.stdout === WANT && r.stderr === "" && r.error === null, "on: the same results, stores and error", r);
  r = await run("on", "print(_njit.stats(secret_total)[0] > 0, _njit.stats(root)[0] > 0, _njit.report().count('root (not marked)'), _njit.report().count('secret_total (not marked)'))");
  check(r.stdout === "True True 1 1\n", "on: the functions run compiled", r);
  check((await asked("on")).filter((x) => COMPILER.test(x)).length === 1, "on: the compiler is fetched once");
  r = await run("on", MANY);
  check(r.stdout === "1126500.5 8.0 1\n" && r.stderr === "", "on: 3,000 calls, some of them checked", r);
  r = await run("on", "import re; print(int(re.search(r'secret_total.* (\\d+) checks? against', _njit.report())[1]) > 0)");
  check(r.stdout === "True\n", "on: checks were made", r);
  check((await kept()).length === 0, "no report without a fault");

  await spoil("on", true);
  r = await run("on", MANY);
  check(r.stdout === "1126500.5 8.0 1\n", "a wrong result is found by a check, and Python's is used from then on", r);
  check(/^secret_total is no longer compiled: .*Nothing was sent anywhere; _njit\.report\(\) shows the details, and this browser keeps a copy where its settings allow\.\n$/.test(r.stderr), "one line says so", r);
  const texts = await until(async () => { const k = await kept(); return k.length ? k : null; });
  check(texts?.length === 1 && /def secret_total\(a, out\):/.test(texts[0]) && /^Compiled: 1126501\.5\. Python: 1126500\.5\.$/m.test(texts[0]), "the report is kept in this browser", texts);
  check(!/def secret_total/.test((await messages("on")).replaceAll(JSON.stringify(FUNCTIONS).slice(1, -1), "")), "no message to the page has it");
  check(!(await asked("on")).some((x) => /secret_total/.test(x)), "no request has it");
  r = await run("on", "print(_njit.report())");
  check(texts !== null && r.stdout.includes(texts[0].trim()), "_njit.report() shows it", r);

  await start("again");
  await run("again", "import _njit; _njit.auto(True)");
  await run("again", FUNCTIONS);
  await spoil("again", true);
  await run("again", MANY);
  await sleep(300);
  check((await kept()).length === 1, "the same report again is one report", (await kept()).length);
  await run("again", `
import numpy as np
for n in range(23):
    exec(f"def fault_{n:02}(a):\\n    s = 0.0\\n    for x in a: s += x\\n    return float(s)")
    f = globals()[f"fault_{n:02}"]
    for k in range(1500): f(a)
`);
  const many = await until(async () => { const k = await kept(); return k.some((t) => t.includes("fault_22(")) ? k : null; });
  check(many?.length === 20 && many[19].includes("fault_22(") && many[0].includes("fault_03("), "the newest 20 are kept", many?.map((t) => t.slice(0, 40)));

  // Two tabs. The first meets 23 faults, and its cell goes on; the second meets one and keeps its report; then the
  // first cell ends, and its reports come. The newest are the last 19 of the first, and the second's.
  const FAULTS = (name, n) => `
import time, numpy as np
b = np.arange(1501.) + 0.5
for n in range(${n}):
    exec(f"def ${name}_{n:02}(a):\\n    s = 0.0\\n    for x in a: s += x\\n    return float(s)")
    f = globals()[f"${name}_{n:02}"]
    for k in range(1500): f(b)
`;
  await start("one"); await start("two");
  for (const s of ["one", "two"]) { await run(s, "import _njit; _njit.auto(True)"); await spoil(s, true); }
  await run("two", "import numpy");
  let ended = false;
  const first = run("one", FAULTS("early", 23) + "print('all', 23, 'met')\nt = time.time()\nwhile time.time() < t + 6: pass\n").then((r) => { ended = true; return r; });
  for (let i = 0; i < 6 && !await until(async () => (await messages("one")).includes("all 23 met")); i++);
  await run("two", FAULTS("late", 1));
  const between = await until(async () => { const k = await kept(); return k.some((t) => t.includes("late_00(")) ? k : null; });
  check(between !== null && !ended, "the second tab's report is kept while the first tab's cell runs");
  await first;
  const both = await until(async () => { const k = await kept(); return k.some((t) => t.includes("early_22(")) ? k : null; });
  check(both?.length === 20 && both[19].includes("late_00(") && both[18].includes("early_22(") && both[0].includes("early_04("), "the newest of both tabs are kept, by their time", both?.map((t) => t.slice(0, 40)));

  await start("closed", "closed");
  await run("closed", "import _njit; _njit.auto(True)");
  await run("closed", FUNCTIONS);
  await spoil("closed", true);
  r = await run("closed", MANY + "print('Compiled: 1126501.5' in _njit.report())");
  check(r.stdout === "1126500.5 8.0 1\nTrue\n" && /where its settings allow/.test(r.stderr) && r.error === null, "where storage is refused, the session has the report", r);
} finally {
  ws.close();
  chrome.kill();
  serve.kill();
  server.close();
  await sleep(300);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10 });
}
console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
