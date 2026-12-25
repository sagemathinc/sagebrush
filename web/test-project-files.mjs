// ci: web-runner order=118 chrome
// A notebook's Python inside a cocalc.ai project (the Jan 4 plan, section 3, S10; web/project/notebook-files.ts), in
// headless Chromium against the built page, the session's file-sync client an in-page fake of its exact shape:
//   - the helper-code example: a module in a subfolder imports (`_code/helpers.py`), a data file in a subfolder reads
//     (`data/fermat.txt`), from the notebook's folder, its working folder and sys.path[0];
//   - lazily: only the files Python opens are read from the project, and a file elsewhere in the project reads too;
//   - a file Python writes in many pieces reaches the project once, by exclusive create, and the status line says so;
//   - writes only in the notebook's folder, as the person allows: elsewhere, a notebook, a new folder (the service has
//     no mkdir yet), and anything before File > Permissions allows it, are refused as PermissionError.
//   bun web/build.ts, then node web/test-project-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), "sb-projfiles-"));
const serve = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "inherit"] });
const port = await new Promise((r) => serve.stdout.once("data", (d) => r(Number(String(d).trim().split(/\s+/).pop()))));
const profile = join(tmp, "profile");
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--password-store=basic", "--remote-debugging-port=0", "--window-size=1280,900", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cdp = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
// (a page's dialog is answered at once, accepted, and its kind kept: leaving with project writes pending asks first)
const dialogs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Page.javascriptDialogOpening") { dialogs.push(m.params.type); ws.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(200); } return false; };
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

// The session's file-sync client, in the page, its exact shape (web/project/file-sync.ts): the project's files in
// window.__proj (path -> bytes), each call counted in window.__projCalls; no mkdir (not in the service yet). The project
// outlives a reload (sessionStorage, as a real project would), and pushes are refused RATE_LIMITED while
// localStorage.fakeRL is "1"; the session's project and account are given, so writes are kept in the browser too
const FAKE = `(() => {
  const enc = (s) => new TextEncoder().encode(s);
  const saved = JSON.parse(sessionStorage.getItem("fakeProj") ?? "null");
  const files = saved ? new Map(saved.map(([p, b, n]) => [p, { bytes: new Uint8Array(b), n }])) : new Map(Object.entries({
    "course/hw1/_code/__init__.py": "",
    "course/hw1/_code/helpers.py": "def f(n):\\n    return 2 ** 2 ** n + 1\\n",
    "course/hw1/data/fermat.txt": "3 5 17 257 65537\\n",
    "course/shared/notes.txt": "shared\\n",
  }).map(([p, s]) => [p, { bytes: enc(s), n: 1 }]));
  let n = Math.max(1, ...[...files.values()].map((f) => f.n));
  const persist = () => sessionStorage.setItem("fakeProj", JSON.stringify([...files].map(([p, f]) => [p, [...f.bytes], f.n])));
  const limited = () => localStorage.getItem("fakeRL") === "1";
  const calls = {};
  const count = (k) => (calls[k] = (calls[k] ?? 0) + 1);
  const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
  // (project-relative paths, "" the top, as the session's)
  const isDir = (d) => [...files.keys()].some((k) => k.startsWith(d === "" ? "" : d + "/"));
  const parent = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const err = (code, message) => ({ code, message });
  const filesApi = {
    async list(dir) {
      count("list");
      if (!isDir(dir)) throw err("NOT_FOUND", dir + ": no such folder");
      const pre = dir === "" ? "" : dir + "/", out = new Map();
      for (const [k, f] of files) if (k.startsWith(pre)) {
        const rest = k.slice(pre.length), name = rest.split("/")[0];
        out.set(name, rest.includes("/") ? { name, isDir: true, size: 0, version: "d" } : { name, isDir: false, size: f.bytes.length, version: "v" + f.n });
      }
      return [...out.values()];
    },
    async versions(paths) { count("versions"); return paths.map((path) => files.has(path) ? { path, size: files.get(path).bytes.length, mtime_ns: files.get(path).n, ino: 1 } : { path, missing: true }); },
    async read(p) { count("read"); const f = files.get(p); if (!f) throw err("NOT_FOUND", p); return { bytes: f.bytes.slice(), version: "v" + f.n, sha256: await sha(f.bytes) }; },
    async writeIfUnchanged(p, b, base) { count("writeIfUnchanged"); if (limited()) throw { code: "RATE_LIMITED", retryMs: 50 }; const f = files.get(p); if (!f || (await sha(f.bytes)) !== base) throw err("CONFLICT", p); files.set(p, { bytes: b.slice(), n: ++n }); persist(); return { version: "v" + n, sha256: await sha(b) }; },
    async create(p, b) { count("create"); if (limited()) throw { code: "RATE_LIMITED", retryMs: 50 }; if (files.has(p) || isDir(p)) throw err("EEXIST", p); if (!isDir(parent(p))) throw err("NOT_FOUND", parent(p)); files.set(p, { bytes: b.slice(), n: ++n }); persist(); return { version: "v" + n, sha256: await sha(b) }; },
    async rename(a, b) { count("rename"); const f = files.get(a); if (!f) throw err("NOT_FOUND", a); files.delete(a); files.set(b, f); },
    async trash(p) { count("trash"); files.delete(p); return { trashedAs: ".local/share/sagebrush/trash/" + p }; },
  };
  window.__proj = files;
  window.__projCalls = calls;
  globalThis.__sagebrushProject = { files: filesApi, projectId: "P-test", accountId: "A-test" };
})();`;

const W = "window.sagebrush.workspace";
const base = `http://127.0.0.1:${port}/`;
const go = async (url) => { await send("Page.navigate", { url }); await until("document.querySelector('#status')?.textContent.startsWith('ready')", 90000); await sleep(300); };
const enc = (s) => `new TextEncoder().encode(${JSON.stringify(s)})`;
const make = (p, content) => ev(`${W}.create(${JSON.stringify(p)}, { content: ${content} }).then((e) => e.ref)`);
const nb = (...codes) => `{ name: "main", mode: "python", cells: ${JSON.stringify(codes.map((code, i) => ({ id: "c" + (i + 1), type: "code", code })))} }`;
// (Run all: each cell's line, a new run's)
const runAll = async () => {
  await ev(`(() => { for (const o of document.querySelectorAll('#cells .cell .out')) o.textContent = ''; return 1; })()`);
  await ev("sagebrush.notebook.runAll().then(() => 1)");
  await until("[...document.querySelectorAll('#cells .cell .out')].length >= 2 && [...document.querySelectorAll('#cells .cell .out')].slice(0, 2).every((o) => /AT:|Error/.test(o.textContent))", 90000);
  return ev("[...document.querySelectorAll('#cells .cell .out')].slice(0, 2).map((o) => o.textContent || '(no output)')");
};
const out = (s) => ((s.match(/AT:(.*)/) ?? [])[1] ?? s).trim();
const projText = (p) => { const k = JSON.stringify(p.replace(/^\//, "")); return ev(`window.__proj.has(${k}) ? new TextDecoder().decode(window.__proj.get(${k}).bytes) : null`); };

const PROBE = [
  "import os, sys",
  "def t(f):",
  "    try: return str(f())",
  "    except Exception as e: return type(e).__name__",
  "import _code.helpers as h",
  "print('AT:' + '|'.join([os.getcwd(), sys.path[0], str(h.f(2)), open('data/fermat.txt').read().strip(), ','.join(sorted(os.listdir('.'))), t(lambda: open('/course/shared/notes.txt').read().strip())]))",
].join("\n");
const WRITE = [
  "import os",
  "def t(f):",
  "    try: return str(f())",
  "    except Exception as e: return type(e).__name__",
  "def big():",
  "    with open('out.csv', 'w') as f:",
  "        for i in range(2000): f.write(f'{i},{i*i}\\n')",
  "    return os.path.getsize('out.csv')",
  "print('AT:' + '|'.join([t(big), t(lambda: open('/course/shared/x.txt', 'w').write('x')), t(lambda: open('main.ipynb', 'w').write('{}')), t(lambda: os.makedirs('new/deeper'))]))",
].join("\n");

try {
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await go(base);
  check(await until(`!!${W}`, 60000), "the notebook page opens its workspace");
  await ev(`(async () => { for (const d of ["/course", "/course/hw1"]) await ${W}.mkdir(d); return 1; })()`);
  const ref = await make("/course/hw1/main.ipynb", nb(PROBE, WRITE));
  check(typeof ref === "string", "(the notebook is made in /course/hw1)");
  // (the session's client, present before the page starts any kernel)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
  await go(base + "?nb=" + encodeURIComponent(ref));
  check(await ev("!!globalThis.__sagebrushProject"), "(the page runs inside the fake project)");

  // ---- reads: lazy and recursive, from the notebook's folder
  const first = await runAll();
  const a = out(first[0]);
  const [cwd, path0, f2, fermat, listing, shared] = a.split("|");
  check(cwd === "/course/hw1" && path0 === "/course/hw1", `the working folder and sys.path[0] are the notebook's folder (${a})`);
  check(f2 === "17", `a module in a subfolder imports: _code.helpers.f(2) is 17 (${a})`);
  check(fermat === "3 5 17 257 65537", `a data file in a subfolder reads by its relative name (${a})`);
  check(listing === "_code,data", `the notebook's folder lists the project's subfolders (${listing})`);
  check(shared === "shared", `a file elsewhere in the project reads too (${shared})`);
  const reads = await ev("window.__projCalls.read ?? 0");
  check(reads === 4, `only the files Python opened were read from the project: 4 (${reads})`);

  // ---- writes: refused until the person allows them; then only in the notebook's folder
  const before = out(first[1]);
  check(before.split("|")[0] === "PermissionError", `before File > Permissions allows it, a write is refused (${before})`);
  check((await projText("/course/hw1/out.csv")) === null, "…and nothing reached the project");
  // (#5439: and it opens the permission prompt for that path, as a refused write of a notebook outside a project does)
  const prompt = await ev("document.querySelector('#filesbar')?.open ? document.querySelector('#fbtext').textContent : null");
  check(/trying to save out\.csv in \/course\/hw1 in the project\./.test(prompt ?? "") && !/browser|workspace/.test(prompt), `…and the permission prompt opens for it, naming the project as where it goes (${prompt})`);
  await allowFiles(send, ev);
  const w = out((await runAll())[1]);
  const [size, outside, notebook, makedirs] = w.split("|");
  const want = Array.from({ length: 2000 }, (_, i) => `${i},${i * i}\n`).join("");
  check(size === String(want.length), `out.csv written in 2000 pieces, read back at once: ${size} bytes`);
  check(await until(`window.__proj.has("course/hw1/out.csv")`, 10000), "it reaches the project (local first: within a second of the last write)");
  // (a slow machine takes more than a second for the 2000 pieces: then the first of them are sent before the last is written)
  const text = 'new TextDecoder().decode(window.__proj.get("course/hw1/out.csv").bytes)';
  check(await until(`${text} === ${JSON.stringify(want)}`, 10000), "…the whole file");
  check((await ev("window.__projCalls.create ?? 0")) === 1 && (await ev("window.__projCalls.writeIfUnchanged ?? 0")) < 10, "…by one exclusive create and at most a few more writes, not once a piece");
  check(await until(`/wrote out\\.csv to the project/.test(document.querySelector('#saved')?.textContent ?? '')`, 5000), "the status line says it: wrote out.csv to the project");
  check(outside === "PermissionError" && (await projText("/course/shared/x.txt")) === null, `a write outside the notebook's folder: PermissionError, nothing written (${outside})`);
  check(notebook === "PermissionError", `the notebook itself isn't written from Python (${notebook})`);
  check(makedirs === "PermissionError", `os.makedirs: PermissionError while the service can't make folders: ${makedirs}`);

  // ---- a file added in the project between runs: the next run lists it at once (a cell's start reads the listings again)
  await ev(`(() => { window.__proj.set("course/hw1/late.txt", { bytes: new TextEncoder().encode("l"), n: 9999 }); return 1; })()`);
  const third = out((await runAll())[0]);
  check((third.split("|")[4] ?? "").split(",").includes("late.txt"), `a file added in the project since the last run is listed by the next (${third.split("|")[4]})`);
  // (its out.csv is written again and not pushed yet (a second's idle): leaving the page now asks first)
  const asked0 = dialogs.length;
  await go(base);
  check(dialogs.slice(asked0).includes("beforeunload"), `leaving the page with a project write pending asks first (${dialogs.slice(asked0)})`);

  // ---- a write the project asks to wait for, then a reload with no prompt answered: the write is kept in the browser,
  // and the reloaded page pushes it once the project takes writes again (web/project/drafts.ts)
  await go(base + "?nb=" + encodeURIComponent(ref));
  await ev(`(() => { localStorage.setItem("fakeRL", "1"); return 1; })()`);
  const fourth = out((await runAll())[1]);
  const drafts = () => ev(`new Promise((r) => { const q = indexedDB.open("sb-project-drafts"); q.onsuccess = () => { const t = q.result.transaction("drafts").objectStore("drafts").getAll(); t.onsuccess = () => { r(t.result.map((d) => d.path + ":" + d.accountId)); q.result.close(); }; }; q.onerror = () => r([]); })`);
  check(fourth.split("|")[0] === String(want.length) && (await until(`new Promise((r) => { const q = indexedDB.open("sb-project-drafts"); q.onsuccess = () => { const t = q.result.transaction("drafts").objectStore("drafts").getAll(); t.onsuccess = () => { r(t.result.length > 0); q.result.close(); }; }; q.onerror = () => r(false); })`, 15000)),
    `a write the project asks to wait for is kept in the browser (${await drafts()})`);
  const nBefore = await ev(`window.__proj.get("course/hw1/out.csv")?.n ?? 0`);
  await go(base + "?nb=" + encodeURIComponent(ref));
  await ev(`(() => { localStorage.setItem("fakeRL", "0"); return 1; })()`);
  check(await until(`(window.__projCalls.writeIfUnchanged ?? 0) + (window.__projCalls.create ?? 0) > 0`, 30000), "…and the reloaded page pushes it again, with no cell run");
  check((await until(`new Promise((r) => { const q = indexedDB.open("sb-project-drafts"); q.onsuccess = () => { const t = q.result.transaction("drafts").objectStore("drafts").getAll(); t.onsuccess = () => { r(t.result.length === 0); q.result.close(); }; }; q.onerror = () => r(false); })`, 30000)) && (await projText("/course/hw1/out.csv")) === want && (await until(`(window.__proj.get("course/hw1/out.csv")?.n ?? 0) > ${nBefore}`, 5000)),
    `…it is in the project, and no longer kept (${await drafts()})`);

  // ---- a page that isn't cross-origin isolated (no shared memory for the worker to wait on): the notebook's files are its
  // workspace's, as without a project, and nothing is asked of the project
  await go(base);
  await ev(`${W}.create("/course/hw1/browser.txt", { content: ${enc("from the workspace")} }).then(() => 1)`);
  const ref2 = await make("/course/hw1/plain.ipynb", nb("print('AT:' + open('browser.txt').read())", "print('AT:x')"));
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(globalThis, 'crossOriginIsolated', { value: false });" });
  await go(base + "?nb=" + encodeURIComponent(ref2));
  const plain = out((await runAll())[0]);
  check(plain === "from the workspace", `not isolated: the workspace's file reads, as without a project (${plain})`);
  check((await ev("window.__projCalls.read ?? 0")) === 0 && (await ev("window.__projCalls.list ?? 0")) === 0, "…and nothing is asked of the project");
} catch (e) {
  check(false, "the test threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  serve.kill();
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
console.log(fails.length ? `${fails.length} FAILED` : "all passed");
process.exit(fails.length ? 1 : 0);
