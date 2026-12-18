// ci: web-runner order=597 chrome
// Sign-out across a project's tabs with the browser's own IndexedDB (#6318; the post-merge review of #6236): three tabs of
// one origin share this origin's drafts database (web/cocalc/drafts.js idbKv), as the per-project entry's tabs do.
//   A signs out and discards: the session marker becomes the record of that sign-out, then the scan;
//   C opens a notebook meanwhile, its session begun before the sign-out (CocalcProjectStore.load, the real activation):
//     it must not write the marker back;
//   B's autosave, 500 ms after the sign-out is done, must be refused: no draft survives a confirmed discard.
// And a session begun after the sign-out (signed in again) keeps drafts as before.
// The modules are bundled as they are (bun build) and served from a temporary directory; no build of the site needed.
//   node web/cocalc/test-signout-tabs-browser.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";
import { runChild } from "../test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
// (the bundle is built by a child awaited, not run synchronously, so this can fire during the build too and stop it, #5715)
let build;
setTimeout(() => { console.log("FAIL the test did not end within 120 s"); build?.kill(); process.exit(1); }, 120_000).unref();

const dir = mkdtempSync(join(tmpdir(), "sb-signout-tabs-"));
writeFileSync(join(dir, "entry.js"), `import { Drafts, idbKv, SESSION_MARKER } from ${JSON.stringify(join(here, "drafts.js"))};
import { CocalcProjectStore } from ${JSON.stringify(join(here, "store.js"))};
globalThis.T = { Drafts, idbKv, SESSION_MARKER, CocalcProjectStore };
`);
await (build = runChild(process.env.BUN ?? "bun", ["build", join(dir, "entry.js"), "--outfile", join(dir, "b.js"), "--format", "esm"]));
writeFileSync(join(dir, "index.html"), `<!doctype html><script type="module" src="b.js"></script>`);
const server = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
const port = await new Promise((r) => { const f = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) r(Number(m[1])); }; server.stdout.on("data", f); server.stderr.on("data", f); });
const base = `http://127.0.0.1:${port}/`;
const profile = mkdtempSync(join(tmpdir(), "sb-signout-tabs-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

// (one tab: a page at the served origin, driven over its own DevTools connection)
async function tab(cdp) {
  const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?${encodeURIComponent(base)}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  for (let i = 0; i < 100 && !(await ev("!!globalThis.T").catch(() => false)); i++) await sleep(100);
  return { ev, close: () => ws.close() };
}

try {
  const cdp = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${cdp}/json/version`)).json(); break; } catch { await sleep(100); } }
  const [A, B, C] = [await tab(cdp), await tab(cdp), await tab(cdp)];
  // (each tab's drafts of this origin, its own tab id; `since` 1000: a session begun long before the sign-out)
  const mk = (path, tabId) => `new T.Drafts({ kv: T.idbKv(), project: "p", path: ${JSON.stringify(path)}, tab: ${JSON.stringify(tabId)} })`;
  const doc = `{ name: "x", mode: "python", cells: [{ id: "c1", type: "code", code: "40+2" }] }`;
  const state = `(async () => { const kv = T.idbKv(); const keys = await kv.keys("sb-cocalc-draft"); const m = await kv.get(T.SESSION_MARKER); return { drafts: keys.length, marker: m ?? null }; })()`;

  ok(await A.ev(`(globalThis.d = ${mk("", "A")}).startSession(1000)`) === true, "A signs in: the marker written");
  ok(await B.ev(`(globalThis.d = ${mk("hw/b.ipynb", "B")}).writeDraft(${doc}, "s", 1).then(() => "kept", (e) => e.code)`) === "kept", "B, signed in, keeps a draft");

  // (A's confirmed discard: the marker first, then the scan; the history's deletion still to come)
  await A.ev(`d.endSession()`);
  ok(await A.ev(`d.discardAll()`) === 1, "A discards: the marker made the sign-out's record, the one draft found by the scan");

  // (C opens a notebook now, its session begun before the sign-out: the real activation, CocalcProjectStore.load)
  const c = await C.ev(`(async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [] }));
    const version = { size: bytes.length, mtime_ns: "1", ino: 1 };
    const files = { versions: async (ps) => ps.map((path) => ({ path, ...version })), read: async () => ({ bytes, version, sha256: "s1" }) };
    const session = { since: 1000, lapsed: false, caps: { write: false }, on: () => () => {}, placementRevision: () => "r1" };
    const drafts = ${mk("hw/c.ipynb", "C")};
    const store = new T.CocalcProjectStore({ files, session, path: "hw/c.ipynb", drafts });
    await store.load(); store.close();
    const write = await drafts.writeDraft(${doc}, "s", 1).then(() => "kept", (e) => e.code);
    return { write, marker: (await T.idbKv().get(T.SESSION_MARKER)) ?? null };
  })()`);
  ok(c.marker?.outBy?.unknown !== undefined && c.write === "SIGNED_OUT", `C opens a notebook during the sign-out (its session older): the marker not written back, its own draft refused (${JSON.stringify(c)})`);

  // (A's sign-out done; B's autosave 500 ms later)
  await sleep(500);
  const b = await B.ev(`d.writeDraft(${doc}, "s", 2).then(() => "kept", (e) => e.code)`);
  const s = await A.ev(state);
  ok(b === "SIGNED_OUT" && s.drafts === 0 && s.marker?.outBy?.unknown !== undefined, `B's autosave 500 ms after the sign-out: refused; no draft left, the marker still the sign-out's record (${b}, ${JSON.stringify(s)})`);

  // (signed in again: a session begun after the sign-out keeps drafts)
  const again = await C.ev(`(async () => { const d = ${mk("hw/c.ipynb", "C2")}; const on = await d.startSession(Date.now() + 1); const w = await d.writeDraft(${doc}, "s", 3).then(() => "kept", (e) => e.code); await d.discardAll(); return { on, w }; })()`);
  ok(again.on === true && again.w === "kept", `a session begun after the sign-out: the marker written, drafts kept (${JSON.stringify(again)})`);
  for (const t of [A, B, C]) t.close();
} catch (e) {
  ok(false, `${e?.message ?? e}`);
} finally {
  chrome.kill("SIGKILL"); server.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: sign-out across tabs with native IndexedDB, ${count} checks`);
process.exit(failures ? 1 : 0);
