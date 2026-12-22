// ci: web-sync.10 order=49 chrome
// My files (web/workspace/my-files.ts, my-files-ws.ts, my-files-bind.ts): this browser's workspace as the local copy of
// the account's own volume, against the REAL /api/cloud/v1 in Miniflare (test-harness.mjs startCloud, cloud on), from
// headless Chromiums (cloud-devices.mjs), each its own profile and session, with the Wasm core when it's here
// (cloud-core-pick.mjs, as test-cloud-two-tabs.mjs). Every case is a data-loss case; each checks nothing is lost:
//   1. the first browser makes the account's My files (a weak passphrase refused), claims it, and becomes its copy; the
//      files that were here before are held back (never uploaded without the person's word), new ones sync;
//   2. a second browser finds the same volume (a wrong passphrase refused), and pulls it: the held files aren't there;
//   3. "Move them to Cloud": the held files go up; the other browser gets them, a notebook as a notebook;
//   4. notebooks and boards through the volume both ways, as documents, with no echo (a document only pulled is never
//      pushed back);
//   5. offline, then the network back (the browser's own offline, through CDP): new files and edits wait, said
//      ("offline · N changes waiting to sync"); back online they go up by themselves; the other browser gets them;
//   6. two browsers edit one file and one notebook offline: back online, both versions kept on both, said (conflict);
//   7. a reload in the middle of a sync (held after its uploads, before its commit): nothing lost, it completes; a tab
//      killed the same way, reopened without the passphrase: locked, its change waiting, then unlocked and sent;
//   8. two tabs of one browser: one syncs (the Web Lock), the other's changes go up through it and its flush asks it;
//      the syncing tab gone, the other takes over;
//   9. this browser's storage full (a quota through CDP) while pulling: the sync fails as storage full, said; every
//      file here kept, the base not moved; with room again it converges;
//  10. sign out with changes not yet in Cloud: the guard flushes, then asks; "stay" keeps the session; either way the
//      changes stay here and go up later;
//  11. another account signed in on a browser that is this account's copy: nothing synced, said, every file kept;
//  12. one sync on these files: once bound, the workspace's own account sync runs no client here (a lease on and the
//      session its account), while an unbound workspace's still does.
//
//   CHROME=chromium node web/cloud/sync/test-my-files.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { moduleState, readPins, sha256 } from "../../../scripts/wasm-modules.mjs";
import { pickCore, WASM_NAME } from "./cloud-core-pick.mjs";
import { crash, device, deviceOrigin, offline, open } from "../../workspace/cloud-devices.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "../../workspace");
const WASM_FILE = join(here, "../../wasm", WASM_NAME);
const WASM_BYTES = existsSync(WASM_FILE) ? readFileSync(WASM_FILE) : null;
const CORE = (() => {
  const env = process.env;
  if (env.CLOUD_CORE) return { ...pickCore({ env }), path: resolve(process.cwd(), env.CLOUD_CORE) };
  const { pins, state: pinsState } = readPins();
  const bytes = WASM_BYTES && { sha256: sha256(WASM_BYTES), bytes: WASM_BYTES.length };
  const s = bytes ? moduleState(WASM_NAME, pins[WASM_NAME]) : null;
  const local = !!s && s.state === "local" && s.sha256 === bytes.sha256;
  const pick = pickCore({ env, bytes, pin: pins[WASM_NAME], pinsState, local });
  const path = { wasm: join(here, "cloud-core-wasm.ts"), "stand-in": join(here, "cloud-core-mock.ts") }[pick.core] ?? null;
  return { ...pick, path };
})();
console.log(`cloud core: ${CORE.label}`);

const A = "f1f1f1f1-0001-4f1f-8f1f-f1f1f1f1f101", B = "f1f1f1f1-0002-4f1f-8f1f-f1f1f1f1f102";
const PASS = "correct horse battery staple, my files";
let failures = 0, count = 0;
const J = JSON.stringify;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""));
  if (!c) failures++;
};

// ---- the page's bundle: the workspace, My files and its parts, the workspace sync's owner, the core
const dir = mkdtempSync(join(tmpdir(), "sb-my-files-"));
writeFileSync(join(dir, "entry.ts"), [
  `export { Workspace } from ${J(join(here, "api.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { MyFiles, MY_FILES, lineOf } from ${J(join(here, "my-files.ts"))};`,
  `export { readMyFiles, MY_FILES_REASON } from ${J(join(here, "my-files-bind.ts"))};`,
  `export { SyncOwner } from ${J(join(here, "sync-owner.ts"))};`,
  `export { signOutGuard } from ${J(join(here, "account.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export * as coreModule from ${J(CORE.path)};`,
].join("\n"));
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

const PAGE = `<!doctype html><title>my files</title><script type="module">
import * as m from "/m.js";
Object.assign(window, { m });
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
window.core = core;
window.inflight = new Map();
const fetch0 = window.fetch;
let fid = 0;
window.fetch = (u, i) => { const id = ++fid; inflight.set(id, (i?.method ?? "GET") + " " + String(u).slice(0, 120) + " @" + Math.round(performance.now())); return fetch0(u, i).finally(() => inflight.delete(id)); };
// (this browser's storage full, as IndexedDB says it: a put of a large value refused with QuotaExceededError while on)
window.full = false;
const put0 = IDBObjectStore.prototype.put;
const sizeOf = (v, d = 0) => v instanceof Uint8Array || v instanceof ArrayBuffer ? v.byteLength : typeof v === "string" ? v.length : v && typeof v === "object" && d < 3 ? Object.values(v).reduce((n, x) => n + sizeOf(x, d + 1), 0) : 0;
IDBObjectStore.prototype.put = function (v, k) { if (window.full && sizeOf(v) > (1 << 20)) throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); return k === undefined ? put0.call(this, v) : put0.call(this, v, k); };
const enc = new TextEncoder(), dec = new TextDecoder();
m.MY_FILES.pullMs = 400; m.MY_FILES.settleMs = 150; m.MY_FILES.countMs = 50; m.MY_FILES.requestMs = 8000;
window.asked = [];
window.passes = [];
window.commits = 0;
let gate = null;
window.gate = () => { window.atGate = false; let release; gate = new Promise((r) => (release = r)); window.release = () => { gate = null; release(); }; };
window.open_ = async () => { window.ws ??= await m.Workspace.open({ name: "mf-ws", mainName: "mf-main" }); return true; };
window.boot = async (o = {}) => {
  await open_();
  window.mf = new m.MyFiles({ ws, account: o.account ?? ${J(A)}, core, device: o.device ?? "dev",
    askPassphrase: async (q) => { asked.push(q); return passes.length ? passes.shift() : null; },
    session: sessionStorage, nudgeWorkspaceSync: () => window.owner?.nudge("off"),
    hooks: { beforeCommit: async (staged) => { window.commits++; if (!gate) return; window.staged = staged; window.atGate = true; await gate; } } });
  window.views = [];
  mf.onChange((v) => views.push(v));
  await mf.start();
  return view();
};
window.view = () => { const v = mf.view; return { state: v.state, pending: v.pending, held: v.held, holder: v.holder, conflicts: v.conflicts, line: v.line, vid: v.vid, quota: !!v.quota }; };
window.settled = () => mf.view.holder ? (mf.view.state === "saved" && mf.view.pending === 0) : false;
window.put = async (p, text) => { await ws.putFile(p, enc.encode(text)); return true; };
window.get = async (p) => { try { const r = await ws.read(p); return r.entry.kind === "file" ? dec.decode(r.content) : r.entry.kind === "notebook" ? { kind: "notebook", cells: r.content.cells.map((c) => c.code) } : { kind: "board", nodes: (r.content.nodes ?? []).map((n) => n.text) }; } catch { return null; } };
window.nb = async (p, cells) => { const e = await ws.stat(p); if (!e) await ws.create(p, { content: { mode: "python", cells: cells.map((code, i) => ({ id: "c" + i, code })) } }); else { const r = await ws.read(p); await ws.write(p, { ...r.content, cells: cells.map((code, i) => ({ id: "c" + i, code })) }, { base: r.rev }); } return true; };
window.board = async (p, texts) => { const e = await ws.stat(p); const doc = { title: "b", nodes: texts.map((text, i) => ({ id: "n" + i, text })) }; if (!e) await ws.create(p, { content: doc }); else { const r = await ws.read(p); await ws.write(p, doc, { base: r.rev }); } return true; };
window.ls = async () => (await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => e.path + ":" + e.kind).sort();
window.kinds = async () => Object.fromEntries((await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => [e.path, e.kind]));
window.baseGen = () => { const k = Object.keys(localStorage).find((x) => x.startsWith("sagebrush-cloud-folder:")); return k ? JSON.parse(localStorage.getItem(k)).generation : null; };
window.head = async () => (await new m.CloudClient("").head(mf.view.vid)).generation;
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A, B], cloud: true });
const devices = [], origins = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM_BYTES) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: WASM_BYTES };
  for (const cookie of [await h.signIn(A), await h.signIn(A)]) origins.push(await deviceOrigin({ target: h.url, cookie, pages }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  const tab = async (i) => { const P = await devices[i].tab(); await open(P, origins[i].origin + "/"); return P; };
  const reload = async (P, i) => { await open(P, origins[i].origin + "/?r=" + Date.now()); };
  let a = await tab(0);
  const b = await tab(1);
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const headOf = async (vid) => { const o = await bucket.get(`v/${vid}/HEAD`); return o ? JSON.parse(await o.text()).generation : null; };
  const settle = (P, ms) => P.until(`settled()`, ms).catch(async (e) => { throw new Error(`not settled: ${J(await P.ev(`view()`).catch(() => null))} in flight ${J(await P.ev(`[...inflight.values()]`).catch(() => null))} now ${await P.ev(`Math.round(performance.now())`).catch(() => null)}: ${e.message}`); });
  // (sent now: a sync run and awaited, then settled)
  const send = async (P) => { await P.ev(`mf.flush()`); await settle(P); };

  // ---- 1. the first browser: My files made, claimed, this browser its copy; the files from before held back
  // (and a DEV ?cloud= drive's folder, /Cloud/<volume id>: that drive's own sync's, never My files')
  await a.ev(`open_().then(() => Promise.all([put("/old.txt", "from before"), nb("/old.ipynb", ["x = 1"]), put("/Cloud/${"a".repeat(26)}/drive.txt", "a DEV drive's")]))`);
  const v1 = await a.ev(`(passes.push("short", ${J(PASS)}), boot({ device: "dev-a" }))`);
  const asked1 = await a.ev(`asked`);
  ok(asked1.length === 2 && asked1[0].creating && asked1[1].again && /12 characters|20 or more/.test(asked1[1].again), "1: no My files yet: a passphrase chosen to make it, a weak one refused", asked1);
  const vid = v1.vid;
  ok(/^[a-z2-7]{26}$/.test(vid ?? "") && (await a.ev(`new m.CloudClient("").ownVolume()`)) === vid, "1: …the volume made and claimed as the account's own", v1);
  const bound = await a.ev(`m.readMyFiles(ws).then(async (b) => ({ account: b.account === await m.accountHash(${J(A)}), vid: b.vid, held: b.held.length }))`);
  ok(bound.account && bound.vid === vid && bound.held === 2, "1: …this browser bound to it, the two files from before held back (a DEV drive's folder isn't My files')", bound);
  await a.ev(`put("/new.txt", "made after")`);
  await send(a);
  const va = await a.ev(`view()`);
  ok(va.state === "saved" && va.pending === 0 && va.held === 2 && va.line === "saved" && va.holder, "1: …a new file synced: the line says saved, the held files counted apart", va);

  // ---- 2. a second browser: the same volume, a wrong passphrase refused; pulls it, never the held files
  const v2 = await b.ev(`(passes.push("not the passphrase at all", ${J(PASS)}), boot({ device: "dev-b" }))`);
  const asked2 = await b.ev(`asked`);
  ok(v2.vid === vid && asked2.length === 2 && !asked2[0].creating && asked2[1].again === "That passphrase doesn't open your My files.", "2: another browser opens the same My files (a wrong passphrase refused, asked again)", { v2, asked2 });
  await send(b);
  ok((await b.ev(`get("/new.txt")`)) === "made after" && (await b.ev(`get("/old.txt")`)) === null, "2: …it pulls the new file, never the files held back in the first browser");

  // ---- 3. Move them to Cloud: the held files go up; the other browser gets them, a notebook as a notebook
  ok((await a.ev(`mf.moveHeld()`)) === 2, "3: Move them to Cloud: the two files from before");
  await a.until(`settled() && view().held === 0`);
  await b.ev(`mf.flush()`);
  ok((await b.ev(`get("/old.txt")`)) === "from before" && J(await b.ev(`get("/old.ipynb")`)) === J({ kind: "notebook", cells: ["x = 1"] }), "3: …the other browser gets them, the notebook as a notebook, its cells as they were");
  ok((await b.ev(`get("/Cloud/${"a".repeat(26)}/drive.txt")`)) === null && (await a.ev(`get("/Cloud/${"a".repeat(26)}/drive.txt")`)) === "a DEV drive's", "3: …never the DEV drive's folder (one sync on any file), which stays as it was");

  // ---- 4. notebooks and boards, both ways, as documents, with no echo
  {
    await b.ev(`Promise.all([nb("/old.ipynb", ["x = 1", "y = 2"]), board("/plan.board.json", ["first idea", "second"])])`);
    await send(b);
    await a.ev(`mf.flush()`);
    const got4 = [await a.ev(`get("/old.ipynb")`), await a.ev(`get("/plan.board.json")`)];
    ok(J(got4) === J([{ kind: "notebook", cells: ["x = 1", "y = 2"] }, { kind: "board", nodes: ["first idea", "second"] }]), "4: a notebook edited and a board made in one browser: the other has them, as documents", got4);
    await send(a);
    const g0 = await headOf(vid);
    await a.ev(`mf.flush()`); await b.ev(`mf.flush()`); await a.ev(`mf.flush()`);
    const g1 = await headOf(vid);
    ok(g1 === g0 && (await a.ev(`view().pending`)) === 0 && (await b.ev(`view().pending`)) === 0, "4: …and a document only pulled is never pushed back (no new generation, nothing waiting)", { g0, g1 });
  }

  // ---- 5. offline, then back: the changes wait, said; back online they go up by themselves
  {
    await offline(a, true);
    await a.until(`navigator.onLine === false`);
    await a.ev(`Promise.all([put("/offline.txt", "made offline"), put("/new.txt", "edited offline"), nb("/offline.ipynb", ["made = 'offline'"])])`);
    await a.until(`view().state === "offline" && view().pending === 3`);
    const vo = await a.ev(`view()`);
    ok(vo.line === "offline · 3 changes waiting to sync", "5: offline: three changes kept here, the line says so", vo);
    const g = await headOf(vid);
    ok((await a.ev(`get("/offline.txt")`)) === "made offline" && (await a.ev(`mf.flush(1000)`)) === 3 && (await headOf(vid)) === g, "5: …each readable here; a flush can't send them (still 3), HEAD unchanged");
    await offline(a, false);
    await a.until(`settled()`, 30000);
    ok((await headOf(vid)) > g, "5: back online: they go up by themselves (the browser's online event), the line saved");
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/offline.txt")`)) === "made offline" && (await b.ev(`get("/new.txt")`)) === "edited offline" && J(await b.ev(`get("/offline.ipynb")`)) === J({ kind: "notebook", cells: ["made = 'offline'"] }), "5: …and the other browser gets all three");
  }

  // ---- 6. two browsers edit one file and one notebook offline: both kept on both, said
  {
    await a.ev(`Promise.all([put("/shared.txt", "base"), nb("/shared.ipynb", ["base"])])`);
    await send(a);
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/shared.txt")`)) === "base", "6: (both browsers have shared.txt and shared.ipynb)");
    await offline(a, true); await offline(b, true);
    await a.ev(`Promise.all([put("/shared.txt", "from a"), nb("/shared.ipynb", ["from a"])])`);
    await b.ev(`Promise.all([put("/shared.txt", "from b"), nb("/shared.ipynb", ["from b"])])`);
    await a.until(`view().state === "offline" && view().pending === 2`); await b.until(`view().state === "offline" && view().pending === 2`);
    await offline(a, false); await offline(b, false);
    await a.until(`settled()`, 30000); await b.until(`settled()`, 30000);
    await a.ev(`mf.flush()`); await b.ev(`mf.flush()`); await a.ev(`mf.flush()`);
    const sharedOf = async (P) => { const out = {}; for (const [p, k] of Object.entries(await P.ev(`kinds()`))) if (p.startsWith("/shared")) out[p] = J(await P.ev(`get(${J(p)})`)) + ":" + k; return out; };
    const ta = await sharedOf(a), tb = await sharedOf(b);
    const texts = Object.values(ta).map((x) => x.split(":")[0]).sort();
    ok(J(ta) === J(tb) && Object.keys(ta).length === 4 && texts.includes(J("from a")) && texts.includes(J("from b")) && Object.entries(ta).filter(([p]) => p.endsWith(".ipynb")).every(([, v]) => v.endsWith(":notebook")) && Object.keys(ta).filter((p) => / \(conflict, dev-[ab]\)\.(txt|ipynb)$/.test(p)).length === 2,
      "6: back online: both versions of each kept on both browsers (a conflict copy each, the notebook's a notebook)", { ta, tb });
    const lines = [await a.ev(`view().line`), await b.ev(`view().line`)];
    ok(lines.some((l) => /conflict: both versions kept \(2 copies\)/.test(l)), "6: …and the browser that made the copies says so", lines);
  }

  // ---- 7. a reload in the middle of a sync; a tab killed there
  {
    await a.ev(`(gate(), put("/mid.txt", "written before the reload"))`);
    await a.until(`window.atGate === true`);
    const g = await headOf(vid);
    await reload(a, 0);
    ok((await headOf(vid)) === g, "7: a reload after the uploads, before the commit: HEAD unchanged");
    await a.ev(`boot({ device: "dev-a" })`);
    await send(a);
    ok((await a.ev(`get("/mid.txt")`)) === "written before the reload" && (await a.ev(`asked.length`)) === 0 && (await headOf(vid)) === g + 1, "7: …reloaded, the change is still here, the passphrase kept for this tab, and the sync completes");
    await a.ev(`(gate(), put("/killed.txt", "written before the crash"))`);
    await a.until(`window.atGate === true`);
    await crash(a);
    a = await tab(0);
    const vk = await a.ev(`boot({ device: "dev-a" })`);
    await a.until(`view().state === "locked" && view().pending >= 1`);
    ok((await a.ev(`get("/killed.txt")`)) === "written before the crash" && vk.state !== "saved", "7: a tab killed there, reopened (a new tab: no passphrase kept): locked, the change kept and counted", await a.ev(`view()`));
    await a.ev(`(passes.push(${J(PASS)}), mf.unlock())`);
    await send(a);
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/killed.txt")`)) === "written before the crash", "7: …unlocked, it goes up; the other browser has it");
  }

  // ---- 8. two tabs of one browser: one syncs; the other's changes go up through it; then it takes over
  {
    const a2 = await devices[0].tab();
    await open(a2, origins[0].origin + "/");
    await a2.ev(`boot({ device: "dev-a" })`);
    await a2.until(`view().state !== "starting"`);
    const [h1, h2] = [await a.ev(`view().holder`), await a2.ev(`view().holder`)];
    ok(h1 && !h2, "8: two tabs: the first holds the sync, the second doesn't", { h1, h2 });
    await a2.ev(`put("/from-tab-2.txt", "second tab")`);
    const left = await a2.ev(`mf.flush()`);
    await b.ev(`mf.flush()`);
    ok(left === 0 && (await b.ev(`get("/from-tab-2.txt")`)) === "second tab", "8: …a change in the second tab goes up through the first (its flush asks it): nothing left waiting", { left });
    await a.send("Page.close").catch(() => {});
    await a2.until(`view().holder === true`, 20000);
    await a2.ev(`put("/after-takeover.txt", "tab 2 alone")`);
    await a2.until(`view().state === "locked" && view().pending === 1`);
    await a2.ev(`(passes.push(${J(PASS)}), mf.unlock())`);
    await send(a2);
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/after-takeover.txt")`)) === "tab 2 alone", "8: …the first tab gone, the second takes over (unlocked there), and its change goes up");
    a = a2;
  }

  // ---- 9. this browser's storage full while pulling
  {
    const big = "x".repeat(3 << 20);
    await b.ev(`mf.flush()`);
    const before = await b.ev(`ls()`), gb = await b.ev(`baseGen()`);
    await b.ev(`(window.full = true)`);
    await a.ev(`put("/big.txt", ${J(big)})`);
    await send(a);
    await b.ev(`mf.flush()`);
    await b.until(`view().state === "error" || view().state === "saved"`);
    const vq = await b.ev(`view()`);
    const after = await b.ev(`ls()`);
    ok(vq.state === "error" && vq.quota && /storage is full: nothing was lost/.test(vq.line), "9: the browser's storage full while pulling: the sync fails as storage full, said", vq);
    ok(before.every((x) => after.includes(x)) && (await b.ev(`baseGen()`)) === gb, "9: …every file here kept, the base not moved", { before: before.length, after: after.length });
    await b.ev(`(window.full = false)`);
    await send(b);
    ok((await b.ev(`get("/big.txt")`)) === big, "9: …with room again, it converges");
  }

  // ---- 10. sign out with changes not in Cloud yet
  {
    await offline(a, true);
    await a.until(`navigator.onLine === false`);
    await a.ev(`put("/before-signout.txt", "not in Cloud yet")`);
    await a.until(`view().pending === 1`);
    const stay = await a.ev(`(async () => { const said = []; const go = await m.signOutGuard({ flush: () => mf.flush(500), unsent: () => mf.pendingNow(), confirm: (t) => (said.push(t), false) }); return { go, said }; })()`);
    ok(stay.go === false && stay.said.length === 1 && /1 change in My files hasn't reached Cloud yet/.test(stay.said[0]), "10: sign out offline with a change not in Cloud: flushed first, then asked; staying keeps the session", stay);
    const leave = await a.ev(`m.signOutGuard({ flush: () => mf.flush(500), unsent: () => mf.pendingNow(), confirm: () => true })`);
    const kept = await a.ev(`get("/before-signout.txt")`);
    ok(leave === true && kept === "not in Cloud yet" && (await a.ev(`m.readMyFiles(ws).then((b) => !!b)`)), "10: …signing out anyway keeps the change and this browser's copy");
    await offline(a, false);
    await settle(a, 30000);
    await send(a);
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/before-signout.txt")`)) === "not in Cloud yet", "10: …and it goes up once the account is back here online");
    const none = await a.ev(`(async () => { const said = []; const go = await m.signOutGuard({ flush: () => mf.flush(500), unsent: () => mf.pendingNow(), confirm: (t) => (said.push(t), false) }); return { go, said }; })()`);
    ok(none.go === true && none.said.length === 0, "10: nothing waiting: signing out asks nothing", none);
  }

  // ---- 11. another account on a browser that is this account's copy
  {
    const before = await a.ev(`ls()`);
    const other = await a.ev(`(async () => { const x = new m.MyFiles({ ws, account: ${J(B)}, core, device: "dev-a", askPassphrase: async () => { throw new Error("asked"); } }); await x.start(); return { state: x.view.state, line: x.view.line, sync: !!x.sync }; })()`);
    ok(other.state === "other-account" && !other.sync && /another account's My files/.test(other.line) && J(await a.ev(`ls()`)) === J(before), "11: another account signed in here: nothing synced, said, every file kept", other);
  }

  // ---- 12. one sync: bound, the workspace's own account sync runs no client; unbound, it does
  {
    const r = await a.ev(`(async () => {
      const ns = (await m.accountHash(${J(A)})) + ":main";
      const fake = async (url) => { const p = new URL(url, location.href).pathname; return p === "/api/share/me" ? new Response(JSON.stringify({ account_id: ${J(A)} }), { status: 200 }) : p === "/api/sync/v1/e2e/chain" ? new Response("{}", { status: 404 }) : new Promise(() => {}); };
      const lease = (w) => new Promise((res, rej) => { const tx = w.ws.transaction("meta", "readwrite"); const s = tx.objectStore("meta"); s.put({ ns }, "sync:current"); s.put(1, "sync:epoch"); s.put(2, "sync:proto"); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      const run = async (w) => { await lease(w); const o = m.SyncOwner.of(w, { origin: location.origin, fetch: fake }); o.start(); await o.reconciling; await new Promise((r) => setTimeout(r, 300)); await o.reconciling; const s = { client: !!o.client, reason: o.own.reason ?? null }; o.destroy(); return s; };
      const free = await m.Workspace.open({ name: "mf-free", mainName: "mf-free-main" });
      return { bound: await run(ws), free: await run(free), REASON: m.MY_FILES_REASON };
    })()`);
    ok(!r.bound.client && r.bound.reason === r.REASON, "12: this browser bound to My files: the workspace sync runs no client (its line says My files syncs these files)", r);
    ok(r.free.client, "12: …while a workspace that isn't bound still runs its client (the control)", r);
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
