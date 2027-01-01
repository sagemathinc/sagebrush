// ci: web-sync.14 order=10 chrome
// My files (web/workspace/my-files.ts, my-files-ws.ts, my-files-bind.ts): this browser's workspace as the local copy of
// the account's own volume, against the REAL /api/cloud/v1 in Miniflare (test-harness.mjs startCloud, cloud on), from
// headless Chromiums (cloud-devices.mjs), each its own profile and session, with the Wasm core when it's here
// (cloud-core-pick.mjs, as test-cloud-two-tabs.mjs). Every case is a data-loss case; each checks nothing is lost:
//   1. the first browser, not set up: nothing is made and it's no copy yet; set up, it makes the account's My files and
//      becomes its copy; the files that were here before are held back (never uploaded without the person's word),
//      new ones sync;
//   2. a second browser, not approved: locked, and nothing of it changes; approved, it opens the same volume and pulls it:
//      the held files aren't there;
//   3. "Move them to Cloud": the held files go up; the other browser gets them, a notebook as a notebook;
//   4. notebooks and boards through the volume both ways, as documents, with no echo (a document only pulled is never
//      pushed back);
//   5. offline, then the network back (the browser's own offline, through CDP): new files and edits wait, said
//      ("offline · N changes waiting to sync"); back online they go up by themselves; the other browser gets them;
//   6. two browsers edit one file and one notebook offline: back online, both versions kept on both, said (conflict);
//   7. a reload in the middle of a sync (held after its uploads, before its commit): nothing lost, it completes; a tab
//      killed the same way, reopened with its keys gone: locked, its change waiting, then unlocked and sent;
//   8. two tabs of one browser: one syncs (the Web Lock), the other's changes go up through it and its flush asks it;
//      the syncing tab gone, the other takes over;
//   9. this browser's storage full (a quota through CDP) while pulling: the sync fails as storage full, said; every
//      file here kept, the base not moved; with room again it converges;
//  10. sign out with changes not yet in Cloud: the guard flushes, then asks; "stay" keeps the session; either way the
//      changes stay here and go up later;
//  11. another account signed in on a browser that is this account's copy: nothing synced, said, every file kept;
//  12. one sync on these files: once bound, the workspace's own account sync runs no client here (a lease on and the
//      session its account), while an unbound workspace's still does;
//  13. a newly bound browser holding a file where Cloud has one of the same name: the held one moved aside, still held,
//      never uploaded; a file put in Trash before binding and restored after: held too, never uploaded;
//  14. one browser, two accounts: a file made while another account is signed in here (its My files running, or not),
//      or while nobody is, or in a tab that still runs this account's My files while another account signed in from
//      another tab: never uploaded to this account's Cloud; another account's file is never held as this one's;
//  15. Move them to Cloud from the tab that doesn't sync: the tab that does uploads them (never another account's);
//  16. two locked tabs: this browser approved in the one that doesn't sync unlocks the one that does; its change goes up;
//  17. Cloud failing (503) on the config during the first unlock: said, tried again, then syncing;
//  18. a file removed here, edited in Cloud, and made again here after the sync listed: both versions kept;
//  19. a notebook edited here right after a pull wrote it: the edit goes up, never taken for the pulled text;
//  20. a notebook removed in Cloud and edited here between the sync's check and its removal: kept, and back in Cloud;
//  21. a file replaced by a folder of the same name in Cloud, and a folder by a file: both converge, nothing blocked;
//  22. a file over Cloud's limit: named in every tab; replaced by a small one offline, it is a change waiting (counted,
//      and a sign-out asks);
//  23. a connection slower than the time between two looks at Cloud: the sync ends, "saved" is said, a flush returns;
//  24. a change that lands while the changes are being counted: counted;
//  25. a notebook saved without its entry's time moving (as the notebook page saves): seen, and goes up;
//  26. a file of this account's edited, removed or renamed while another account was signed in: never this account's
//      change in Cloud; the file back as Cloud has it, the edit held here; this account's own unsent edit goes up;
//  27. a page whose account isn't read yet (a sign-in's own address opened, offline): what is made meanwhile waits, said;
//      read as another account, it never goes to this one's Cloud; read as this one, it goes up;
//  28. a notebook in Cloud this browser can't read: said; changed there again, the sync still ends; one made here at its
//      path, or an older version edited here, is kept beside it, never written over it;
//  29. another account's session while My files was being set up: nothing is made or claimed, this browser isn't bound;
//  30. a push slower than its lease: the lease renewed; a request with a large body given longer than one without;
//  31. names: one this browser doesn't allow stays only in Cloud, said, and the rest syncs; one typed in two Unicode forms on
//      two devices is one name, both contents kept; two such names side by side in Cloud: both kept, under other names;
//  32. signed out in one tab: every tab closes the volume, and nothing is sent; signed in again, they open by themselves;
//  33. a file from before files had ids, moved into My files: still the account's once it has one, its edits go up;
//  35. another tool's notebook edited here, then put back as it was: sent, and the sync ends; one saved again just before it is
//      sent, its entry's time not moved: sent as it is by then, at once;
//  36. this browser's copies deleted (a sign-out, or this browser removed): only what was read back from Cloud and is as it
//      was then; an edit since, a file never sent or never read back, and Trash stay; nothing is removed in Cloud; and with
//      another tab that doesn't stop, nothing is deleted;
//  49. a browser whose files another sync has (the notebook page's, on, or one left by an earlier version): never bound
//      without the person's word, whichever it is; turned off earlier, or never on, bound as any other; turned on, or a file
//      listed by it, right before the binding: not bound; the word given stands only for what the person was shown, and for
//      the account signed in then; the binding, the files held and that sync's end are one step;
//  34. this browser's copy opens only for its account: signed out, or another account in, it doesn't; signed in, it does;
//  37. a tab closed right after a save made offline: the file is still the account's, and goes up the next time;
//  38. a sign-out while My files is still opening: waited for, or the changes counted all the same and asked about; where
//      that can't be known, asked too;
//  39. a workspace sync already running in another tab when this browser is bound: it stops by itself, its lease ends, no
//      save is noted or kept for it any more, and it can't be turned on again;
//  40. the feed blocked and the tab that syncs hidden: another tab that is visible has others' changes looked for;
//  41. two versions of a file whose path leaves no room for a copy's name: said, both kept where they are, and the other
//      files sync; a long ending is shortened instead;
//  42. a file just pulled, another account signed in at that moment: still this account's once it is back;
//  43. told of something newer while a look is on its way: looked again, with no timed look to rely on;
//  44. a new file never takes an identity another file has;
//  45. who is signed in here: an answer to an older question changes nothing; another account's turn counts from the first
//      page that asked; its turn no longer counts once this account's changes are all in Cloud, but one that ended since does;
//  46. signed out while this browser opens My files for the first time: it stays closed, and this browser is no copy;
//  47. this browser was removed: only the removed device's keys go, not those of an approval in another tab since;
//  48. the files to look at while a removal isn't finished: one listed as too large to save is refused, none of it read;
//  66. two copies of one account's files in one browser, another account signed in between: each copy answers for its own
//      changes only;
//  67. a page that has the files open while another account is signed in here writes nothing any more, whoever is in when it
//      does: a save that waited, too; signed out and in as the same account, it goes on.
//  68. what another sync had here taken over (my-files-bind.ts TAKE_OVER, my-files-other.ts bindHere), in two browsers of that sync one after the other: each file once in both, a
//      conflict copy only where the contents differ; a file that sync only listed gives its name up to Cloud's; what isn't
//      this account's stays held; in two tabs, the same;
//  69. the notebook a first visit makes in every browser: not counted and never sent while nobody has changed it, and the
//      account's own of that name is written into it; changed, a file like any other;
//  70. three browsers of another sync, taken over one after the other with an edit after each: no conflict copy, but for a
//      text that Cloud never had;
//  71. files made here while another account was signed in stay held, by who was in when they were made; and how far one sync
//      looks back for what a file was in Cloud once (EARLIER);
//  72. notebooks that sync brought and nobody opened, one run again since, and older versions of data files;
//  73. a folder of names without contents where Cloud has a file, contents that came after the binding, a first visit's
//      notebook changed as another account, and a sign-out right before the binding;
//  90. a sign-out while Cloud hasn't got all that opens these files (HEAD, its index files and snapshot, each pack), or doesn't say
//      so: every copy stays, with the record and what is kept of the index; a browser that was removed keeps its copies too, and
//      its access ends;
//
//   CHROME=chromium node web/cloud/sync/test-my-files.mjs
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { moduleState, readPins, sha256 } from "../../../scripts/wasm-modules.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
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

const A = "f1f1f1f1-0001-4f1f-8f1f-f1f1f1f1f101", B = "f1f1f1f1-0002-4f1f-8f1f-f1f1f1f1f102", C = "f1f1f1f1-0003-4f1f-8f1f-f1f1f1f1f103";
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
  `export { Workspace, registerJournalWriter } from ${J(join(here, "api.ts"))};`,
  `export { CloudClient, CloudError } from ${J(join(here, "cloud-client.ts"))};`,
  `export { MyFiles, MY_FILES, NeedsKeys, lineOf } from ${J(join(here, "my-files.ts"))};`,
  `export { FIRST_FILES } from ${J(join(here, "my-files-first.ts"))};`,
  `export { readMyFiles, MY_FILES_REASON, TAKE_OVER } from ${J(join(here, "my-files-bind.ts"))};`,
  `export * as other from ${J(join(here, "my-files-other.ts"))};`,
  `export { DriveKeys } from ${J(join(here, "my-files-keys.ts"))};`,
  `export { download, DOWNLOAD_MAX } from ${J(join(here, "place-download.ts"))};`,
  `export * as others from ${J(join(here, "e2e", "others-stay.ts"))};`,
  `export { SyncOwner } from ${J(join(here, "sync-owner.ts"))};`,
  `export { MADE, madeDigest } from ${J(join(here, "sync-kept.ts"))};`,
  `export { openHistoryDb, IdbPatchStore } from ${J(join(here, "..", "notebook", "stores.js"))};`,
  `export * as hist from ${J(join(here, "..", "notebook", "history.js"))};`,
  `export { installAgentHistory } from ${J(join(here, "agent-history.ts"))};`,
  `export { PROTO, PROTO_UNSEALED } from ${J(join(here, "sync-old.ts"))};`,
  `export { signOutGuard } from ${J(join(here, "account.ts"))};`,
  `export { browserName } from ${J(join(here, "browser-name.ts"))};`,
  `export { switchToIf } from ${J(join(here, "sync-outbox.ts"))};`,
  // (the notebook page's sync itself, as its client calls it)
  `export { confirmedIndex } from ${J(join(here, "sync-confirmed.ts"))};`,
  `export { install, queued } from ${J(join(here, "sync-fetch.ts"))};`,
  `export { Outbox, Fenced } from ${J(join(here, "sync-outbox.ts"))};`,
  `export { syncOffIf } from ${J(join(here, "sync-pins.ts"))};`,
  `export { REPLAY, replayOf } from ${J(join(here, "sync-replay.ts"))};`,
  `export { configureD11 } from ${J(join(here, "sync-rewrite.ts"))};`,
  `export { VolumeSync, EARLIER } from ${J(join(here, "cloud-volume.ts"))};`,
  `export { READ_BACK } from ${J(join(here, "my-files-read.ts"))};`,
  `export { IdbStore, setSaveGate } from ${J(join(here, "..", "notebook", "stores.js"))};`,
  `export { readPast } from ${J(join(here, "my-files-bind.ts"))};`,
  `export * as signedIn from ${J(join(here, "signed-in.ts"))};`,
  `export * as mfModule from ${J(join(here, "my-files.ts"))};`,
  `export * as wsModule from ${J(join(here, "my-files-ws.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export * as coreModule from ${J(CORE.path)};`,
].join("\n"));
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

const PAGE = `<!doctype html><title>my files</title><script type="module">
import * as m from "/m.js";
Object.assign(window, { m });
m.FIRST_FILES.on = false; // (files from before are held here, as in a browser that had another account: test-my-files-first.mjs has the others)
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
window.core = core;
window.inflight = new Map();
window.requests = 0;
const fetch0 = window.fetch;
let fid = 0;
window.fetch = (u, i) => { const id = ++fid; window.requests++; inflight.set(id, (i?.method ?? "GET") + " " + String(u).slice(0, 120) + " @" + Math.round(performance.now())); return (window.slow ? new Promise((r) => setTimeout(r, window.slow)) : Promise.resolve()).then(() => fetch0(u, i)).finally(() => inflight.delete(id)); };
// (this browser's storage full, as IndexedDB says it: a put of a large value refused with QuotaExceededError while on)
window.full = false;
const put0 = IDBObjectStore.prototype.put;
const sizeOf = (v, d = 0) => v instanceof Uint8Array || v instanceof ArrayBuffer ? v.byteLength : typeof v === "string" ? v.length : v && typeof v === "object" && d < 3 ? Object.values(v).reduce((n, x) => n + sizeOf(x, d + 1), 0) : 0;
IDBObjectStore.prototype.put = function (v, k) { if (window.full && sizeOf(v) > (1 << 20)) throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); return k === undefined ? put0.call(this, v) : put0.call(this, v, k); };
const enc = new TextEncoder(), dec = new TextDecoder();
m.MY_FILES.pullMs = 1500; m.MY_FILES.pullUpMs = 100; m.MY_FILES.settleMs = 150; m.MY_FILES.countMs = 50; m.MY_FILES.requestMs = 8000; m.MY_FILES.retryMs = 300;
if (m.wsModule.MY_FILES_WS) m.wsModule.MY_FILES_WS.docCheckMs = 300;
${TEST_KEYS}
// (the workspace's own account sync, started as in a browser that has the account's keys; nothing is sealed or opened here,
// as no server answers it)
window.syncKeys = async () => ({ kind: "sealed", recoveryUnconfirmed: false, e2e: {
  keys: { account: "abcdefghijklmnopqrstuvwxya", device: { id: "d", sign: async () => new Uint8Array(64) }, recoveryUnconfirmed: false, chain: async () => ({ head: "h", currentEpoch: 1 }), epochKeys: async () => null },
  kit: { sealOps() {}, sopsItem() {}, envHashOf() {}, verifyRow() {}, PULL_START: 1, SealedHalt: class extends Error {}, sealFile() {}, openFile() {}, sealedSize: () => 0 },
} });
window.commits = 0;
let gate = null;
window.gate = () => { window.atGate = false; let release; gate = new Promise((r) => (release = r)); window.release = () => { gate = null; release(); }; };
window.open_ = async (name) => { window.ws ??= await m.Workspace.open(name ? { name, mainName: name + "-main" } : { name: "mf-ws", mainName: "mf-main" }); return true; };
// (who is signed in here, as the account control writes it (signed-in.ts): an account's hash, or "" nobody)
// (a page that has the files open loads again when another account is signed in, in any tab: here it is as one that has;
//  \`stays\`: one that stays open, row 67)
const again = () => { if (window.ws && !window.stays) ws.seen = m.signedIn.accountsSeen(); };
addEventListener("storage", (e) => { if (e.key === m.signedIn.SIGNED_IN_KEY) again(); });
window.signAs = async (account) => { await m.signedIn.setSignedInHere(account); again(); return true; };
window.boot = async (o = {}) => {
  await open_();
  await signAs(o.account ?? ${J(A)});
  window.mf = new m.MyFiles({ ws, account: o.account ?? ${J(A)}, core, finishRead: m.confirmedIndex(ws), device: o.device ?? "dev", ...(o.since === undefined ? {} : { since: o.since }),
    keys: testKeys(o.account ?? ${J(A)}, core), nudgeWorkspaceSync: () => m.SyncOwner.of(ws).nudge("off"), // (as the Agents page gives it: an owner it never started)
    hooks: { beforeCommit: async (staged) => { window.commits++; if (!gate) return; window.staged = staged; window.atGate = true; await gate; } } });
  window.views = [];
  mf.onChange((v) => views.push(v));
  await mf.start();
  return view();
};
window.view = () => { const v = mf.view; return { state: v.state, need: v.need ?? null, pending: v.pending, held: v.held, holder: v.holder, conflicts: v.conflicts, line: v.line, vid: v.vid, quota: !!v.quota }; };
window.settled = () => mf.view.holder ? (mf.view.state === "saved" && mf.view.pending === 0) : false;
window.put = async (p, text) => { await ws.putFile(p, enc.encode(text)); return true; };
window.get = async (p) => { try { const r = await ws.read(p); return r.entry.kind === "file" ? dec.decode(r.content) : r.entry.kind === "notebook" ? { kind: "notebook", cells: r.content.cells.map((c) => c.code) } : { kind: "board", nodes: (r.content.nodes ?? []).map((n) => n.text) }; } catch { return null; } };
window.nb = async (p, cells) => { const e = await ws.stat(p); if (!e) await ws.create(p, { content: { mode: "python", cells: cells.map((code, i) => ({ id: "c" + i, code })) } }); else { const r = await ws.read(p); await ws.write(p, { ...r.content, cells: cells.map((code, i) => ({ id: "c" + i, code })) }, { base: r.rev }); } return true; };
window.board = async (p, texts) => { const e = await ws.stat(p); const doc = { title: "b", nodes: texts.map((text, i) => ({ id: "n" + i, text })) }; if (!e) await ws.create(p, { content: doc }); else { const r = await ws.read(p); await ws.write(p, doc, { base: r.rev }); } return true; };
window.texts = async () => { const out = []; for (const e of await ws.list("/", { recursive: true })) if (e.kind === "file" || e.kind === "notebook") out.push(JSON.stringify(await get(e.path))); return out; };
window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (the sync's own listing, once: \`f\` run right after it, before the sync goes on)
window.afterSyncList = (f) => { const files = mf.sync.files, l0 = files.list; files.list = async (...sets) => { const st = new Error().stack ?? ""; const r = await l0.call(files, ...sets); if (/attempt/.test(st)) { files.list = l0; await f(); } return r; }; return true; };
window.ls = async () => (await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => e.path + ":" + e.kind).sort();
window.kinds = async () => Object.fromEntries((await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => [e.path, e.kind]));
window.baseGen = () => mf.sync.fresh().then(() => mf.sync.agreed()?.generation ?? null);
window.head = async () => (await new m.CloudClient("").head(mf.view.vid)).generation;
// (another tool on the same volume, with files of its own: no workspace, any bytes)
window.tool = async (pass, o = {}) => {
  const files = new Map(), sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const f = { list: async () => new Map(await Promise.all([...files].map(async ([p, b]) => [p, await sha(b)]))), sha: async (p) => (files.has(p) ? sha(files.get(p)) : null), read: async (p) => files.get(p), write: async (p, b) => (files.set(p, new Uint8Array(b)), true), remove: async (p) => files.delete(p), rename: async (x, y) => (files.set(y, files.get(x)), files.delete(x), "done") };
  const client = o.client ?? new m.CloudClient(""), kept = new Map(), vid = mf.view.vid;
  const sync = new m.VolumeSync(f, { vid, client, device: "tool", repo: await m.VolumeSync.open(client, core, vid, pass), store: { get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v) }, ...(o.now ? { now: o.now } : {}) });
  return { put: (p, t) => void files.set(p, enc.encode(t)), del: (p) => void files.delete(p), text: (p) => (files.has(p) ? dec.decode(files.get(p)) : null), paths: () => [...files.keys()].sort(), sync: () => sync.sync() };
};
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A, B, C], cloud: true });
const devices = [], origins = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM_BYTES) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: WASM_BYTES };
  const cookies = [await h.signIn(A), await h.signIn(A)];
  for (const cookie of cookies) origins.push(await deviceOrigin({ target: h.url, cookie, pages }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  const tab = async (i) => { const P = await devices[i].tab(); await open(P, origins[i].origin + "/"); return P; };
  const reload = async (P, i) => { await open(P, origins[i].origin + "/?r=" + Date.now()); };
  let a = await tab(0);
  let b = await tab(1);
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const headOf = async (vid) => { const o = await bucket.get(`v/${vid}/HEAD`); return o ? JSON.parse(await o.text()).generation : null; };
  const settle = (P, ms) => P.until(`settled()`, ms).catch(async (e) => { throw new Error(`not settled: ${J(await P.ev(`view()`).catch(() => null))} in flight ${J(await P.ev(`[...inflight.values()]`).catch(() => null))} now ${await P.ev(`Math.round(performance.now())`).catch(() => null)}: ${e.message}`); });
  // (sent now: a sync run and awaited, then settled)
  const send = async (P) => { await P.ev(`mf.flush()`); await settle(P); };

  // ---- 1. the first browser: My files made, claimed, this browser its copy; the files from before held back
  // (and a DEV ?cloud= drive's folder, /Cloud/<volume id>: that drive's own sync's, never My files')
  await a.ev(`open_().then(() => Promise.all([put("/old.txt", "from before"), nb("/old.ipynb", ["x = 1"]), put("/Cloud/${"a".repeat(26)}/drive.txt", "a DEV drive's")]))`);
  const v0 = await a.ev(`boot({ device: "dev-a" })`);
  ok(v0.state === "locked" && v0.need === "setup" && !(await a.ev(`m.readMyFiles(ws)`)) && (await a.ev(`new m.CloudClient("").ownVolume()`)) === null, "1: not set up: locked, and nothing is made, nor is this browser its copy", v0);
  const v1 = await a.ev(`(giveKey(${J(PASS)}), mf.unlock().then(() => view()))`);
  const vid = v1.vid;
  ok(/^[a-z2-7]{26}$/.test(vid ?? "") && (await a.ev(`new m.CloudClient("").ownVolume()`)) === vid, "1: …the volume made and claimed as the account's own", v1);
  const bound = await a.ev(`m.readMyFiles(ws).then(async (b) => ({ account: b.account === await m.accountHash(${J(A)}), vid: b.vid, held: b.held.length }))`);
  ok(bound.account && bound.vid === vid && bound.held === 2, "1: …this browser bound to it, the two files from before held back (a DEV drive's folder isn't My files')", bound);
  await a.ev(`put("/new.txt", "made after")`);
  await send(a);
  await a.until(`view().held === 2`, 10000).catch(() => {}); // (counted a moment after)
  const va = await a.ev(`view()`);
  ok(va.state === "saved" && va.pending === 0 && va.held === 2 && va.line === "saved · 2 files only in this browser" && va.holder, "1: …a new file synced: the line says saved, and how many files are in this browser only", va);

  // ---- 2. a second browser: the same volume once it's approved; pulls it, never the held files
  const w2 = await b.ev(`boot({ device: "dev-b" })`);
  ok(w2.state === "locked" && w2.need === "approve" && !(await b.ev(`m.readMyFiles(ws)`)) && (await b.ev(`ls()`)).length === 0, "2: another browser, not approved: locked, and nothing of it changes", w2);
  const v2 = await b.ev(`(giveKey(${J(PASS)}), mf.unlock().then(() => view()))`);
  ok(v2.vid === vid && v2.state !== "locked", "2: …approved, it opens the same My files", v2);
  await send(b);
  ok((await b.ev(`get("/new.txt")`)) === "made after" && (await b.ev(`get("/old.txt")`)) === null, "2: …it pulls the new file, never the files held back in the first browser");

  // ---- 3. Move them to Cloud: the held files go up; the other browser gets them, a notebook as a notebook
  ok((await a.ev(`mf.moveHeld()`)) === 2, "3: Move them to Cloud: the two files from before");
  // (counted anew too: a count begun just before the move can say "nothing waits" for a moment, with neither sent)
  await a.until(`settled() && view().held === 0 && mf.pendingNow().then((n) => n === 0)`);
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
    // (the files counted while the sync that made a copy still runs, which finds it by its name)
    await a.ev(`put("/told.txt", "base")`);
    await send(a);
    await b.ev(`mf.flush()`);
    await offline(b, true);
    await b.ev(`put("/told.txt", "from b")`);
    await a.ev(`put("/told.txt", "from a")`);
    await send(a);
    await b.ev(`(window.told = [], mf.onCopied = (p) => told.push(...p), gate(), true)`);
    await offline(b, false);
    await b.until(`window.atGate === true`, 30000);
    await b.ev(`(mf.recount(), true)`);
    const early = await b.until(`view().conflicts.includes("told (conflict, dev-b).txt")`, 10000).then(() => true, () => false), before = await b.ev(`told`);
    await b.ev(`(release(), true)`);
    await b.until(`settled()`, 30000);
    await b.ev(`mf.flush()`);
    ok(early && J(before) === "[]" && J(await b.ev(`told`)) === J(["told (conflict, dev-b).txt"]), "6: a copy that a count of the files finds before its sync is done: told once, as it is", { early, before, told: await b.ev(`told`) });
    // (both write `name` apart; b's sync, which makes the copy, held before its commit)
    const LISTEN = `(window.told = [], mf.onCopied = (p) => told.push(...p), true)`, copyOf = (name) => name + " (conflict, dev-b).txt", UNTOLD = `JSON.parse(localStorage.getItem("sagebrush-myfiles-untold:" + view().vid) ?? "[]")`;
    const apart = async (P, name) => {
      await a.ev(`put("/${name}.txt", "base")`);
      await send(a);
      await P.ev(`mf.flush()`);
      await offline(P, true);
      await P.ev(`put("/${name}.txt", "from b")`);
      await a.ev(`put("/${name}.txt", "from a")`);
      await send(a);
      await P.ev(`(gate(), true)`);
      await offline(P, false);
      await P.until(`window.atGate === true`, 30000);
    };
    // (the page loaded again after the count, before the commit)
    await apart(b, "again");
    await b.ev(`(mf.recount(), true)`);
    await b.until(`view().conflicts.includes(${J(copyOf("again"))})`, 10000);
    await reload(b, 1);
    await b.ev(`(() => { window.told = []; const t = setInterval(() => { if (!window.mf) return; clearInterval(t); mf.onCopied = (p) => told.push(...p); }, 0); return boot({ device: "dev-b" }); })()`);
    await b.ev(`mf.flush()`);
    await b.until(`settled()`, 30000);
    await b.ev(`mf.flush()`);
    ok(J(await b.ev(`told`)) === J([copyOf("again")]) && J(await b.ev(UNTOLD)) === "[]", "6: …and the page loaded again before that sync is done: told once, after it", [await b.ev(`told`), await b.ev(UNTOLD)]);
    // (a second tab counts it first, is told by the one that syncs, and syncs itself once that one is gone)
    const b2 = await devices[1].tab();
    await open(b2, origins[1].origin + "/");
    await b2.ev(`boot({ device: "dev-b" })`);
    await b2.ev(LISTEN);
    await b2.until(`view().state !== "starting" && !view().holder`);
    await apart(b, "next");
    await b2.ev(`(mf.recount(), true)`);
    await b2.until(`view().conflicts.includes(${J(copyOf("next"))})`, 10000);
    // (another change waits already, and is on its way as the tab goes)
    await b.ev(`put("/more.txt", "one more")`);
    await b.ev(`(void mf.sync.sync(), release(), gate(), true)`); // (a second round of the same sync)
    await b2.until(`told.length > 0`, 30000);
    await b.until(`window.atGate === true`, 30000);
    await b.send("Page.close").catch(() => {});
    await b2.until(`view().holder === true`, 20000);
    await send(b2);
    await b2.ev(`mf.flush()`);
    ok(J(await b2.ev(`told`)) === J([copyOf("next")]), "6: …counted first in a tab that doesn't sync, which then takes over: told once there", await b2.ev(`told`));
    b = b2;
    // (one a count finds and no sync speaks of, given another name: nothing is kept of it)
    await b.ev(`put("/${copyOf("past")}", "found by its name")`);
    await b.until(`${UNTOLD}.length === 1`, 10000);
    await b.ev(`ws.rename("/${copyOf("past")}", "/past-resolved.txt").then(() => true)`);
    await send(b);
    await b.until(`!view().conflicts.includes(${J(copyOf("past"))})`, 10000);
    ok(J(await b.ev(UNTOLD)) === "[]", "6: …one that has another name now isn't waited for any more", await b.ev(UNTOLD));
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
    ok((await a.ev(`get("/mid.txt")`)) === "written before the reload" && (await headOf(vid)) === g + 1, "7: …reloaded, the change is still here, My files opens by itself, and the sync completes");
    await a.ev(`(gate(), put("/killed.txt", "written before the crash"))`);
    await a.until(`window.atGate === true`);
    await crash(a);
    a = await tab(0);
    await a.ev(`dropKey()`);
    const vk = await a.ev(`boot({ device: "dev-a" })`);
    await a.until(`view().state === "locked" && view().pending >= 1`);
    ok((await a.ev(`get("/killed.txt")`)) === "written before the crash" && vk.state !== "saved", "7: a tab killed there, reopened with this browser's keys gone: locked, the change kept and counted", await a.ev(`view()`));
    await a.ev(`(giveKey(${J(PASS)}), mf.unlock())`);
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
    await send(a2);
    await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/after-takeover.txt")`)) === "tab 2 alone", "8: …the first tab gone, the second takes over, and its change goes up");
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
    const other = await a.ev(`(async () => { const x = new m.MyFiles({ ws, account: ${J(B)}, core, device: "dev-a", keys: { need: async () => { throw new Error("asked"); }, open: async () => { throw new Error("asked"); }, close() {}, forget: async () => {} } }); await x.start(); return { state: x.view.state, line: x.view.line, sync: !!x.sync }; })()`);
    ok(other.state === "other-account" && !other.sync && /another account's My files/.test(other.line) && J(await a.ev(`ls()`)) === J(before), "11: another account signed in here: nothing synced, said, every file kept", other);
  }

  // ---- 12. one sync: bound, the workspace's own account sync runs no client; unbound, it does
  {
    const r = await a.ev(`(async () => {
      const ns = (await m.accountHash(${J(A)})) + ":main";
      const fake = async (url) => { const p = new URL(url, location.href).pathname; return p === "/api/share/me" ? new Response(JSON.stringify({ account_id: ${J(A)} }), { status: 200 }) : p === "/api/sync/v1/e2e/chain" ? new Response("{}", { status: 404 }) : new Promise(() => {}); };
      const lease = (w) => new Promise((res, rej) => { const tx = w.ws.transaction("meta", "readwrite"); const s = tx.objectStore("meta"); s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO, "sync:proto"); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      const run = async (w) => { await lease(w); const o = m.SyncOwner.of(w, { origin: location.origin, fetch: fake, e2eStart: syncKeys }); o.start(); await o.reconciling; await new Promise((r) => setTimeout(r, 300)); await o.reconciling; const s = { client: !!o.client, reason: o.own.reason ?? null }; o.destroy(); return s; };
      const free = await m.Workspace.open({ name: "mf-free", mainName: "mf-free-main" });
      return { bound: await run(ws), free: await run(free), REASON: m.MY_FILES_REASON };
    })()`);
    ok(!r.bound.client && r.bound.reason === r.REASON, "12: this browser bound to My files: the workspace sync runs no client (its line says My files syncs these files)", r);
    ok(r.free.client, "12: …while a workspace that isn't bound still runs its client (the control)", r);
  }
  // (each case below reports its own failure and lets the next run)
  const quiet = (p) => p.catch((e) => { console.log("  (" + String(e?.message ?? e).slice(0, 200) + ")"); return null; });
  const trySend = async (P, ms = 20000) => { await quiet(P.ev(`mf.flush()`)); await quiet(P.until(`settled()`, ms)); };
  /** This browser's copies deleted (MyFiles.clear) while it's offline but for the look at Cloud right before: what waits here
   *  hasn't gone up, and Cloud says what it has. */
  const clearLooking = async (P, o) => {
    await P.ev(`(() => { const r = mf.read, f = r.inCloud, at = async (n) => { while (window.lookNet !== n) await sleep(20); };
      window.lookNet = window.looking = 0;
      r.inCloud = async (files) => { delete r.inCloud; window.looking = 1; await at(1); try { return await f.call(r, files); } finally { window.looking = 2; await at(2); } };
      window.looked = mf.clear(${J(o)}).finally(() => { delete r.inCloud; }); return true; })()`);
    await P.until(`window.looking === 1`, 20000);
    await offline(P, false); await P.until(`navigator.onLine === true`);
    await P.ev(`(window.lookNet = 1, true)`); await P.until(`window.looking === 2`, 20000);
    await offline(P, true); await P.until(`navigator.onLine === false`);
    return P.ev(`(window.lookNet = 2, window.looked)`);
  };
  /** Nothing deleted, for Cloud couldn't be asked. */
  const askedOnly = (r) => r.done === false && r.wiped === 0 && r.why === "asked";
  // (the account signed in again: opened again by itself)
  const unlock = (P) => quiet(P.until(`view().state !== "locked" && mf.sync?.unlocked`, 10000));
  const hasText = async (P, t) => (await P.ev(`texts()`)).some((x) => x.includes(t));

  // ---- 13. a newly bound browser's own files: one where Cloud has a file of that name, one restored from Trash
  const c = await devices[1].tab();
  await open(c, origins[1].origin + "/");
  {
    await a.ev(`put("/same.txt", "cloud version")`);
    await send(a);
    await c.ev(`open_("mf-c").then(async () => { await put("/same.txt", "held version"); await put("/pre-existing.txt", "from before, moved from the second tab"); window.trashed = await ws.remove("/trashed-before.txt").catch(async () => { await put("/trashed-before.txt", "trashed before binding"); return ws.remove("/trashed-before.txt"); }); return true; })`);
    await c.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-c" }))`);
    await trySend(c);
    await a.ev(`mf.flush()`);
    const cl = await c.ev(`ls()`), aside = cl.find((p) => /^\/same \(conflict, dev-c\)\.txt:file$/.test(p));
    ok((await c.ev(`get("/same.txt")`)) === "cloud version" && !!aside && (await c.ev(`get(${J((aside ?? ":").split(":")[0])})`)) === "held version" && (await c.ev(`mf.heldFiles()`)).includes((aside ?? ":").split(":")[0]),
      "13: a newly bound browser's held file where Cloud has one of that name: Cloud's written at its name, the held one moved aside, still held", { cl, held: await c.ev(`mf.heldFiles()`) });
    ok(!(await hasText(a, "held version")), "13: …and the held contents never uploaded: the other browser never gets them", await a.ev(`ls()`));
    await c.ev(`ws.restore(trashed.path).then(() => true)`);
    await quiet(c.until(`mf.heldFiles().then((h) => h.includes("/trashed-before.txt"))`, 5000));
    await trySend(c);
    await a.ev(`mf.flush()`);
    ok((await c.ev(`mf.heldFiles()`)).includes("/trashed-before.txt") && !(await hasText(a, "trashed before binding")), "13: a file put in Trash before binding, restored after: held, never uploaded", await c.ev(`mf.heldFiles()`));
  }

  // ---- 14. two accounts on one browser: nothing made under another account (or none) goes to this one's Cloud
  {
    await c.ev(`(mf.stop(), signAs(${J(B)}))`);
    const vB = await c.ev(`(async () => { window.mfB = new m.MyFiles({ ws, account: ${J(B)}, core, device: "dev-c", keys: testKeys(${J(B)}, core) }); await mfB.start(); await put("/second-account.txt", "B's own file"); await sleep(400); mfB.stop(); return mfB.view.state; })()`);
    ok(vB === "other-account", "14: another account signed in here: My files says it's another account's", vB);
    // (signed out: nobody's)
    await c.ev(`signAs(null).then(() => put("/signed-out.txt", "made while signed out"))`);
    // (this account again: My files as before)
    await c.ev(`boot({ device: "dev-c" })`);
    await unlock(c);
    await trySend(c);
    // (a tab of this browser still running this account's My files while another account signs in from another tab)
    await b.ev(`signAs(${J(B)})`);
    await c.until(`localStorage.getItem("sagebrush-signed-in") !== ""`);
    await c.ev(`sleep(100).then(() => put("/while-b.txt", "made while B was signed in"))`);
    await c.ev(`sleep(400)`);
    await b.ev(`signAs(${J(A)})`);
    await c.ev(`sleep(200)`);
    await unlock(c);
    await unlock(b);
    await trySend(c);
    await a.ev(`mf.flush()`);
    const got = { second: await hasText(a, "B's own file"), out: await hasText(a, "made while signed out"), whileB: await hasText(a, "made while B was signed in") };
    ok(!got.second, "14: a file made while another account was signed in here (its My files running): never uploaded to this account's Cloud", got);
    ok(!got.out && !got.whileB, "14: …nor one made while nobody was signed in, nor one made while another account was signed in from another tab", got);
    const held14 = await c.ev(`mf.heldFiles()`);
    ok(held14.includes("/signed-out.txt") && held14.includes("/while-b.txt") && !held14.includes("/second-account.txt") && (await c.ev(`get("/second-account.txt")`)) === "B's own file",
      "14: …those nobody owns are held (Move them to Cloud), another account's never is; every file kept", held14);
  }

  // ---- 15. Move them to Cloud from the tab that doesn't sync: the tab that does uploads them
  const c2 = await devices[1].tab();
  await open(c2, origins[1].origin + "/");
  {
    await c2.ev(`open_("mf-c").then(() => boot({ device: "dev-c" }))`);
    await c2.until(`view().state !== "starting"`);
    ok((await c.ev(`view().holder`)) && !(await c2.ev(`view().holder`)), "15: (two tabs on the newly bound browser: the first syncs)");
    const moved = await c2.ev(`mf.moveHeld()`);
    await quiet(c2.ev(`mf.flush()`));
    await trySend(c);
    await a.ev(`mf.flush()`);
    ok(moved >= 1 && (await hasText(a, "from before, moved from the second tab")), "15: Move them to Cloud in the tab that doesn't sync: the tab that does uploads them; the other browser gets them", { moved, a: await a.ev(`ls()`) });
    // (the first tab is in the background now, where a browser runs its timers once a second: its count follows then)
    await quiet(c.until(`view().held === 0`, 5000));
    ok(!(await hasText(a, "B's own file")) && (await c.ev(`view().held`)) === 0, "15: …never another account's file, and both tabs agree nothing is held", { held: await c.ev(`view()`) });
  }

  // ---- 16. two locked tabs: unlocked in the one that doesn't sync
  {
    await c2.ev(`dropKey()`);
    await c.send("Page.close").catch(() => {});
    await c2.send("Page.close").catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    const c3 = await devices[1].tab(); await open(c3, origins[1].origin + "/");
    await c3.ev(`open_("mf-c").then(() => boot({ device: "dev-c" }))`);
    await c3.until(`view().holder === true && view().state === "locked"`, 10000);
    const c4 = await devices[1].tab(); await open(c4, origins[1].origin + "/");
    await c4.ev(`open_("mf-c").then(() => boot({ device: "dev-c" }))`);
    await c4.until(`view().state === "locked"`, 10000);
    const unlocked = await c4.ev(`(giveKey(${J(PASS)}), mf.unlock())`);
    await c4.ev(`put("/after-unlock.txt", "unlocked from the second tab")`);
    await quiet(c4.until(`view().state === "saved" && view().pending === 0`, 15000));
    await quiet(c4.ev(`mf.flush()`));
    await a.ev(`mf.flush()`);
    const st = [await c3.ev(`view().state`), await c4.ev(`view().state`)];
    ok(unlocked === true && !st.includes("locked") && (await hasText(a, "unlocked from the second tab")), "16: two locked tabs: unlocked in the one that doesn't sync, the one that does syncs; its change goes up", { unlocked, st });
    await c3.send("Page.close").catch(() => {});
    await c4.send("Page.close").catch(() => {});
  }

  // ---- 17. Cloud failing on the config during the first unlock: said, tried again, then syncing
  {
    let failed = 0;
    origins[1].rewrite((url, status) => (/\/objects\/config/.test(url) && failed++ === 0 ? 503 : null));
    const d = await devices[1].tab(); await open(d, origins[1].origin + "/");
    const v = await d.ev(`open_("mf-d").then(() => (giveKey(${J(PASS)}), boot({ device: "dev-d" }))).then((v) => v, (e) => ({ threw: String(e) }))`);
    ok(failed >= 1 && v.state !== "starting" && !v.threw, "17: Cloud answering 503 for the config during the first unlock: said (not left opening)", v);
    await quiet(d.until(`settled()`, 15000));
    await d.ev(`put("/after-503.txt", "after a failed first unlock")`);
    await trySend(d);
    await a.ev(`mf.flush()`);
    const synced = await quiet(d.until(`settled()`, 15000)) !== null;
    ok(synced && (await hasText(a, "after a failed first unlock")), "17: …tried again by itself, then syncing: its change goes up", await d.ev(`view()`));
    const words = await d.ev(`(async () => { const n = views.length; let asks = 0; const p = mf.sync.sync; mf.sync.sync = function (...a) { asks++; return p.apply(this, a); }; await sleep(5000); mf.sync.sync = p; return { seen: views.slice(n).map((v) => v.line), asks }; })()`);
    ok(words.asks > 1 && words.seen.length === 0, "17: looking for others' changes says nothing by itself: the line never comes and goes", words);
    origins[1].rewrite(null);
    await d.send("Page.close").catch(() => {});
  }

  // ---- 18. a file removed here, edited in Cloud, made again here after the receiving sync listed: both kept
  {
    await a.ev(`put("/x.txt", "base")`); await send(a); await b.ev(`mf.flush()`);
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await a.ev(`put("/x.txt", "edited in Cloud")`); await send(a);
    await b.ev(`ws.remove("/x.txt").then(() => afterSyncList(() => put("/x.txt", "made again here")))`);
    await offline(b, false);
    await quiet(b.until(`settled()`, 15000));
    await trySend(b);
    await a.ev(`mf.flush()`);
    const tb = await b.ev(`texts()`), ta = await a.ev(`texts()`);
    ok([tb, ta].every((t) => t.includes(J("made again here")) && t.includes(J("edited in Cloud"))), "18: removed here, edited in Cloud, made again here after the sync listed: both versions kept, on both browsers", { b: tb.filter((x) => /again|Cloud/.test(x)), a: ta.filter((x) => /again|Cloud/.test(x)) });
  }

  // ---- 19. a notebook edited here right after a pull wrote it
  {
    await a.ev(`nb("/race.ipynb", ["base"])`); await send(a); await b.ev(`mf.flush()`);
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await a.ev(`nb("/race.ipynb", ["edited in Cloud"])`); await send(a);
    await b.ev(`(() => { const w0 = ws.write; ws.write = async function (p, c, o) { const r = await w0.call(ws, p, c, o); if (p === "/race.ipynb") { ws.write = w0; await nb("/race.ipynb", ["edited here right after the pull"]); } return r; }; return true; })()`);
    await offline(b, false);
    await quiet(b.until(`settled()`, 15000));
    await trySend(b);
    await a.ev(`mf.flush()`);
    ok((await hasText(a, "edited here right after the pull")) && (await hasText(b, "edited here right after the pull")), "19: a notebook edited here right after a pull wrote it: the edit kept and sent, never taken for the pulled text", { a: await a.ev(`get("/race.ipynb")`), b: await b.ev(`get("/race.ipynb")`), pending: await b.ev(`view().pending`) });
  }

  // ---- 20. a notebook removed in Cloud, edited here between the sync's check and its removal
  {
    await a.ev(`nb("/del.ipynb", ["keep me"])`); await send(a); await b.ev(`mf.flush()`);
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await a.ev(`ws.remove("/del.ipynb").then(() => true)`); await send(a);
    await b.ev(`(() => { const r0 = ws.remove; ws.remove = async function (p, ...rest) { if (p === "/del.ipynb") { ws.remove = r0; await nb("/del.ipynb", ["edited while Cloud removed it"]); } return r0.call(ws, p, ...rest); }; return true; })()`);
    await offline(b, false);
    await quiet(b.until(`settled()`, 15000));
    await trySend(b);
    await a.ev(`mf.flush()`);
    ok(J(await b.ev(`get("/del.ipynb")`)) === J({ kind: "notebook", cells: ["edited while Cloud removed it"] }) && (await hasText(a, "edited while Cloud removed it")), "20: a notebook removed in Cloud and edited here meanwhile: kept here, and back in Cloud", { b: await b.ev(`get("/del.ipynb")`), state: await b.ev(`view()`) });
  }

  // ---- 21. a file replaced by a folder of its name in Cloud, and the reverse: both converge, nothing blocked
  {
    await a.ev(`put("/path", "a file named path")`); await send(a); await b.ev(`mf.flush()`);
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await a.ev(`ws.remove("/path").then(() => put("/path/sub.txt", "now a folder"))`); await send(a);
    await b.ev(`put("/unrelated.txt", "unrelated change")`);
    await offline(b, false);
    const s21 = (await quiet(b.until(`settled()`, 15000))) !== null;
    await a.ev(`mf.flush()`);
    ok((await b.ev(`get("/path/sub.txt")`)) === "now a folder" && s21 && (await a.ev(`get("/unrelated.txt")`)) === "unrelated change", "21: a file replaced by a folder of its name in Cloud: the folder here too, and an unrelated change goes up", await b.ev(`view()`));
    await a.ev(`put("/dir2/sub.txt", "in a folder")`); await send(a); await b.ev(`mf.flush()`);
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await a.ev(`ws.remove("/dir2").then(() => put("/dir2", "now a file"))`); await send(a);
    await offline(b, false);
    const s21b = (await quiet(b.until(`settled()`, 15000))) !== null;
    ok((await b.ev(`get("/dir2")`)) === "now a file" && s21b, "21: …and a folder replaced by a file of its name: the file here too", await b.ev(`view()`));
  }

  // ---- 22. a file over Cloud's limit: named in every tab; replaced by a small one, a change waiting
  {
    await a.ev(`ws.putFile("/huge.bin", new Uint8Array(64 * 1024 * 1024 + 1)).then(() => true)`);
    await quiet(a.until(`view().state === "saved" && /too large for Cloud/.test(view().line)`, 60000));
    const a3 = await devices[0].tab(); await open(a3, origins[0].origin + "/");
    await a3.ev(`boot({ device: "dev-a" })`);
    await quiet(a3.until(`/too large for Cloud/.test(view().line)`, 10000));
    ok(/too large for Cloud/.test(await a.ev(`view().line`)) && /too large for Cloud/.test(await a3.ev(`view().line`)), "22: a file over Cloud's limit: named in the tab that syncs and the one that doesn't", [await a.ev(`view().line`), await a3.ev(`view().line`)]);
    await offline(a, true); await a.until(`navigator.onLine === false`);
    await a.ev(`put("/huge.bin", "nine byte")`);
    await quiet(a.until(`view().pending === 1`, 10000));
    const v22 = await a.ev(`view()`);
    const asked22 = await a.ev(`(async () => { const said = []; await m.signOutGuard({ flush: () => mf.flush(300), unsent: () => mf.pendingNow(), confirm: (t) => (said.push(t), false) }); return said; })()`);
    ok(v22.pending === 1 && !/too large/.test(v22.line) && asked22.length === 1 && /1 change in My files/.test(asked22[0]), "22: …replaced by a small one offline: one change waiting, no longer called too large, and a sign-out asks", { v22, asked22 });
    await offline(a, false);
    await quiet(a.until(`settled()`, 30000));
    await a3.send("Page.close").catch(() => {});
  }

  // ---- 23. a connection slower than the time between two looks at Cloud
  {
    await trySend(a); await trySend(a);
    const asks = await a.ev(`(async () => { const n = window.requests; await mf.sync.sync(); return window.requests - n; })()`);
    ok(asks <= 2, "23: a look at Cloud with nothing new there: its head only, however many changes went up before", { asks });
    await a.ev(`(window.slow = m.MY_FILES.pullMs + 200, sleep(4000))`);
    const s23 = (await quiet(a.until(`settled()`, 20000))) !== null;
    const took = await a.ev(`(async () => { const t = performance.now(); const left = await mf.flush(20000); return { left, ms: Math.round(performance.now() - t) }; })()`);
    ok(s23 && took.left === 0 && took.ms < 19000, "23: a connection slower than the time between two looks at Cloud: the sync ends, saved is said, and a flush returns", { s23, took, v: await a.ev(`view()`) });
    await a.ev(`put("/slow.txt", "over a slow connection")`);
    await quiet(a.until(`settled()`, 60000));
    await a.ev(`(window.slow = 0)`);
    await trySend(a); await b.ev(`mf.flush()`);
    ok((await b.ev(`get("/slow.txt")`)) === "over a slow connection", "23: …and a change goes up over it");
  }

  // ---- 24. a change that lands while the changes are being counted
  {
    await trySend(a);
    await offline(a, true); await a.until(`navigator.onLine === false`);
    await a.ev(`(async () => { await sleep(300); const p0 = mf.sync.pending; let first; const counted = new Promise((r) => (first = r)); mf.sync.pending = async function () { const r = await p0.call(mf.sync); first(); await sleep(400); return r; }; await put("/count-1.txt", "one"); await counted; await put("/count-2.txt", "two"); await sleep(1500); mf.sync.pending = p0; return true; })()`);
    const v24 = await a.ev(`view()`);
    ok(v24.pending === 2, "24: a change that lands while the changes are being counted: counted too", v24);
    await offline(a, false);
    await quiet(a.until(`settled()`, 15000));
  }

  // ---- 25. a notebook saved without its entry's time moving, as the notebook page saves (its touch at most every 30 s)
  {
    await a.ev(`nb("/page.ipynb", ["first"])`); await trySend(a);
    await a.ev(`mf.flush().then(() => ws.stat("/page.ipynb")).then((e) => ws.mainTx("notebooks", "readonly", (st) => st.get(e.ref)).then((r) => ws.mainTx("notebooks", "readwrite", (st) => st.put({ ...r, cells: [{ id: "c0", code: "saved by the notebook page" }], rev: r.rev + 1, updated: Date.now() })))).then(() => true)`);
    await a.ev(`sleep(2500)`);
    await trySend(a);
    await b.ev(`mf.flush()`);
    ok(J(await b.ev(`get("/page.ipynb")`)) === J({ kind: "notebook", cells: ["saved by the notebook page"] }), "25: a notebook saved without its entry's time moving (the notebook page's own save): seen, and in Cloud", await b.ev(`get("/page.ipynb")`));
  }

  // ---- 26. this account's files changed while another account was signed in here
  {
    await a.ev(`Promise.all([put("/kept/edit.txt", "A's text"), put("/kept/gone.txt", "A's, removed by B"), put("/kept/gone2.txt", "A's, removed for good by B"), put("/kept/old-name.txt", "A's, renamed by B"), nb("/kept/n.ipynb", ["A's cell"]), put("/kept/mine.txt", "A's first")])`);
    await trySend(a); await b.ev(`mf.flush()`);
    await b.ev(`(mf.stop(), sleep(300).then(() => put("/kept/mine.txt", "A's own edit, not sent yet")).then(() => sleep(20)))`);
    await b.ev(`signAs(${J(B)}).then(() => sleep(20)).then(async () => { await put("/kept/edit.txt", "B's words"); await nb("/kept/n.ipynb", ["B's cell"]); await ws.remove("/kept/gone.txt"); const t = await ws.remove("/kept/gone2.txt"); await ws.emptyTrash([t.path]); await ws.rename("/kept/old-name.txt", "/kept/new-name.txt"); await sleep(20); return true; })`);
    await b.ev(`signAs(${J(A)}).then(() => boot({ device: "dev-b" }))`);
    await unlock(b);
    await trySend(b); await trySend(a);
    const on = async (P) => ({ edit: await P.ev(`get("/kept/edit.txt")`), n: await P.ev(`get("/kept/n.ipynb")`), gone: await P.ev(`get("/kept/gone.txt")`), gone2: await P.ev(`get("/kept/gone2.txt")`), name: await P.ev(`get("/kept/old-name.txt")`), mine: await P.ev(`get("/kept/mine.txt")`) });
    const want = J({ edit: "A's text", n: { kind: "notebook", cells: ["A's cell"] }, gone: "A's, removed by B", gone2: "A's, removed for good by B", name: "A's, renamed by B", mine: "A's own edit, not sent yet" });
    const ta = await on(a), tb = await on(b);
    ok(J(ta) === want && !(await hasText(a, "B's words")) && !(await hasText(a, "B's cell")), "26: this account's files edited, removed or renamed while another account was signed in here: as they were in Cloud, its own unsent edit sent", ta);
    const held26 = await b.ev(`mf.heldFiles()`);
    ok(J(tb) === want && (await hasText(b, "B's words")) && (await hasText(b, "B's cell")) && held26.filter((p) => p.startsWith("/kept/")).length === 3, "26: …here too, the other account's edits kept beside them, held back (never sent without the person's word)", { tb, held26 });
    await a.ev(`mf.flush()`); await b.ev(`mf.flush()`);
    ok((await b.ev(`view()`)).state === "saved" && !(await hasText(a, "B's words")), "26: …and it stays so at the next syncs", await b.ev(`view()`));
  }

  // ---- 27. a page whose account isn't read yet: what's made meanwhile is decided by who it is read as
  {
    const load = `(m.signedIn.accountAsked?.() ?? Date.now())`;
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await b.ev(`(window.askedB = ${load}, sleep(20).then(() => put("/unread-b.txt", "made before B's account was read")).then(() => sleep(400)))`);
    const waiting = await b.ev(`Promise.all([mf.pendingNow(), mf.heldFiles()]).then(([n, h]) => ({ n, held: h.includes("/unread-b.txt") }))`);
    ok(waiting.n === 1 && !waiting.held, "27: made while the account isn't read yet: counted as waiting", waiting);
    await b.ev(`signAs(${J(B)}).then(() => sleep(20)).then(() => signAs(${J(A)}))`);
    await offline(b, false);
    await quiet(b.until(`settled()`, 15000));
    await trySend(b); await a.ev(`mf.flush()`);
    ok(!(await hasText(a, "made before B's account was read")) && (await b.ev(`mf.heldFiles()`)).includes("/unread-b.txt"), "27: …read as another account: never in this account's Cloud, held here");
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await b.ev(`(${load}, sleep(20).then(() => put("/unread-a.txt", "made before A's account was read")).then(() => sleep(300)))`);
    await offline(b, false);
    await quiet(b.until(`settled()`, 15000));
    await trySend(b); await a.ev(`mf.flush()`);
    ok(await hasText(a, "made before A's account was read"), "27: …Cloud answering as this account: it goes up");
    await offline(b, true); await b.until(`navigator.onLine === false`);
    await b.ev(`(${load}, sleep(20).then(() => put("/unread-none.txt", "made before nobody was read")).then(() => sleep(400)))`);
    await b.ev(`signAs(null).then(() => sleep(20)).then(() => signAs(${J(A)}))`);
    await offline(b, false);
    await unlock(b); await trySend(b); await a.ev(`mf.flush()`);
    ok(!(await hasText(a, "made before nobody was read")) && (await b.ev(`mf.heldFiles()`)).includes("/unread-none.txt"), "27: …read as signed out: held, not the account's known before", await b.ev(`mf.heldFiles()`));
  }

  // ---- 28. a notebook in Cloud this browser can't read
  {
    await a.ev(`tool(${J(PASS)}).then(async (t) => { window.t = t; await t.sync(); t.put("bad.ipynb", "{ not a notebook"); return (await t.sync()).state; })`);
    await trySend(b);
    ok((await b.ev(`get("/bad.ipynb")`)) === null && (await b.ev(`view().state`)) === "saved", "28: (a notebook this browser can't read is left in Cloud)", await b.ev(`view()`));
    await a.ev(`(t.put("bad.ipynb", "{ still not a notebook"), t.sync().then((s) => s.state))`);
    await b.ev(`put("/beside-bad.txt", "goes up all the same")`);
    await trySend(b); await a.ev(`t.sync().then((s) => s.state)`);
    ok((await b.ev(`view().state`)) === "saved" && (await a.ev(`t.text("beside-bad.txt")`)) === "goes up all the same", "28: …changed there again: the sync still ends, other changes go up", await b.ev(`view()`));
    ok(/only in Cloud, can't be opened here: bad\.ipynb/.test(await b.ev(`view().line`)), "28: …and it's said", await b.ev(`view().line`));
    await b.ev(`nb("/bad.ipynb", ["made here at its path"])`);
    await trySend(b); await a.ev(`t.sync().then((s) => s.state)`);
    const copies = (name) => a.ev(`t.paths().filter((p) => p.startsWith(${J(name)} + " (conflict, dev-b)")).map((p) => t.text(p))`);
    const at28 = { bad: await a.ev(`t.text("bad.ipynb")`), copy: await copies("bad") };
    ok(at28.bad === "{ still not a notebook" && at28.copy.length === 1 && at28.copy[0].includes("made here at its path"), "28: …one made here at its path: kept beside it in Cloud, never written over it", { at28, v: await b.ev(`view()`), ls: (await b.ev(`ls()`)).filter((p) => /bad/.test(p)), held: await b.ev(`mf.heldFiles()`) });
    await b.ev(`nb("/later.ipynb", ["the older version"])`); await trySend(b); await a.ev(`t.sync().then((s) => s.state)`);
    await a.ev(`(t.put("later.ipynb", "{ a later format"), t.sync().then((s) => s.state))`);
    await trySend(b); await b.ev(`put("/after-later.txt", "x")`); await trySend(b); await trySend(b);
    await a.ev(`t.sync().then((s) => s.state)`);
    const later = { there: await a.ev(`t.text("later.ipynb")`), copy: await copies("later"), here: await b.ev(`get("/later.ipynb")`) };
    ok(later.there === "{ a later format" && later.copy.length === 0 && J(later.here) === J({ kind: "notebook", cells: ["the older version"] }), "28: a newer version in Cloud this browser can't read, of a notebook it has: Cloud keeps the newer one, this browser its own", later);
    await b.ev(`nb("/later.ipynb", ["the older version, edited"])`); await trySend(b); await a.ev(`t.sync().then((s) => s.state)`);
    const edited = { there: await a.ev(`t.text("later.ipynb")`), copy: await copies("later") };
    ok(edited.there === "{ a later format" && edited.copy.length === 1 && edited.copy[0].includes("the older version, edited"), "28: …its older version edited here: a copy beside the newer one, never over it", edited);
    // (a page loaded again tries once more, and takes it if it can now)
    await a.ev(`(t.put("later.ipynb", JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "code", id: "x", source: "readable again", metadata: {}, outputs: [], execution_count: null }] })), t.sync().then((s) => s.state))`);
    await trySend(b);
    ok(J((await b.ev(`get("/later.ipynb")`))?.cells) === J(["readable again"]) && !/only in Cloud.*later/.test(await b.ev(`view().line`)), "28: …readable again: here too", await b.ev(`view().line`));
  }

  // ---- 28b. one cell edited in both browsers, and a folder with nothing in it but another has the name of the copy
  {
    const book = (code) => J({ cells: [{ cell_type: "code", id: "one", metadata: {}, source: code, execution_count: null, outputs: [] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
    const there = (code) => a.ev(`(t.put("cell.ipynb", ${J(book(code))}), t.sync().then((s) => s.state))`);
    await a.ev(`t.sync().then((s) => s.state)`); await there("1\n2\n3"); await trySend(b);
    await there("A\n2\n3");
    await b.ev(`(async () => { const r = await ws.read("/cell.ipynb"), c = structuredClone(r.content); c.cells[0].code = "1\\n2\\nB"; await ws.mkdir("/cell (conflict, dev-b).ipynb"); await ws.mkdir("/cell (conflict, dev-b).ipynb/notes"); await ws.write("/cell.ipynb", c, { base: r.rev }); return true; })()`);
    await trySend(b);
    const got = { ls: (await b.ev(`ws.list("/", { recursive: true })`)).filter((e) => e.path.startsWith("/cell")).map((e) => e.path + ":" + e.kind).sort(), one: await b.ev(`get("/cell.ipynb")`), copy: await b.ev(`get("/cell (conflict, dev-b 2).ipynb")`) };
    ok(J(got) === J({ ls: ["/cell (conflict, dev-b 2).ipynb:notebook", "/cell (conflict, dev-b).ipynb/notes:folder", "/cell (conflict, dev-b).ipynb:folder", "/cell.ipynb:notebook"], one: { kind: "notebook", cells: ["A\n2\nB"] }, copy: { kind: "notebook", cells: ["1\n2\nB"] } }),
      "28b: one cell edited in both, folders where its copy would be: they stay, the copy has the next name", got);
    // (…whose name only looks the same, made after the sync looked)
    const NAME = "\u00e9.ipynb", sent = (code) => a.ev(`(t.put(${J(NAME)}, ${J(book(code))}), t.sync().then((s) => s.state))`);
    await a.ev(`t.sync().then((s) => s.state)`); await sent("1\n2\n3"); await trySend(b); await sent("A\n2\n3");
    const like = await b.ev(`(async () => {
      const n = "/" + ${J(NAME)}, folder = "/e\\u0301 (conflict, dev-b).ipynb", r = await ws.read(n), c = structuredClone(r.content), files = mf.sync.files, put = files.put;
      c.cells[0].code = "1\\n2\\nB";
      files.put = async (...x) => { files.put = put; await ws.mkdir(folder); await ws.mkdir(folder + "/notes"); return put(...x); };
      await ws.write(n, c, { base: r.rev }); return true; })()`);
    await trySend(b);
    const ls = (await b.ev(`ws.list("/", { recursive: true })`)).map((e) => e.path + ":" + e.kind).filter((p) => /^\/(\u00e9|e\u0301)/.test(p)).sort();
    ok(like && J(ls) === J(["/e\u0301 (conflict, dev-b).ipynb/notes:folder", "/e\u0301 (conflict, dev-b).ipynb:folder", "/\u00e9 (conflict, dev-b 2).ipynb:notebook", "/\u00e9.ipynb:notebook"]), "28b: …a folder whose name only looks like the copy's, made meanwhile: it stays too", ls);
  }

  // ---- 29. another account's session while My files was being set up
  {
    const e = await devices[1].tab();
    origins[1].session(await h.signIn(C));
    await open(e, origins[1].origin + "/");
    await e.ev(`(async () => { await open_("mf-e"); giveKey(${J(PASS)}); await signAs(${J(C)}); window.x = new m.MyFiles({ ws, account: ${J(C)}, core, device: "dev-e", keys: testKeys(${J(C)}, core, () => { window.askedNow = true; return new Promise((r) => (window.answer = r)); }) }); void x.start(); return true; })()`);
    await e.until(`window.askedNow === true`, 15000);
    origins[1].session(await h.signIn(B));
    await e.ev(`(answer(), true)`);
    await quiet(e.until(`x.view.state === "error" || !!x.sync`, 15000));
    const v29 = await e.ev(`(async () => ({ state: x.view.state, line: x.view.line, bound: !!(await m.readMyFiles(ws)), own: await new m.CloudClient("").ownVolume() }))()`);
    ok(v29.state === "error" && /another account/.test(v29.line) && !v29.bound && v29.own === null, "29: another account's session while My files was being set up: nothing claimed for it, this browser not bound, said", v29);
    await e.ev(`(x.stop(), signAs(${J(A)}))`);
    origins[1].session(cookies[1]);
    await e.send("Page.close").catch(() => {});
    await unlock(b);
  }

  // ---- 30. slow uploads: the push's lease renewed, a request's time by its size
  {
    const r30 = await a.ev(`(async () => {
      let t = Date.now(), renewed = 0;
      class Slow extends m.CloudClient { async putObject(...x) { await super.putObject(...x); t += 6 * 60000; } async renew(...x) { renewed++; return super.renew(...x); } }
      const s = await tool(${J(PASS)}, { client: new Slow(""), now: () => t });
      s.put("slow-push.txt", "a push slower than its lease");
      return { state: (await s.sync()).state, renewed };
    })()`);
    ok(r30.state === "idle" && r30.renewed >= 1, "30: a push slower than its lease: the lease renewed while it uploads", r30);
    const t30 = await a.ev(`(async () => {
      const f0 = window.fetch, k = { ...m.MY_FILES }; Object.assign(m.MY_FILES, { requestMs: 200, minRate: 1 });
      window.fetch = (u, i) => new Promise((r, no) => { i.signal.addEventListener("abort", () => no(i.signal.reason)); setTimeout(() => r(new Response("ok")), 600); });
      const run = (body) => m.mfModule.timedFetch("/x", { method: "PUT", ...(body ? { body } : {}) }).then(() => "sent", () => "gave up");
      try { return [await run(new Uint8Array(2000)), await run(null)]; } finally { window.fetch = f0; Object.assign(m.MY_FILES, k); }
    })()`).catch((e) => String(e).slice(0, 200));
    ok(J(t30) === J(["sent", "gave up"]), "30: …a request with a large body given longer; one without an answer given up", t30);
  }

  // ---- 31. names
  {
    await a.ev(`t.sync().then((s) => s.state)`);
    await a.ev(`(t.put("Trash/odd.txt", "a name the workspace keeps for itself"), t.put("beside-odd.txt", "synced all the same"), t.sync().then((s) => s.state))`);
    await trySend(b);
    const v31 = await b.ev(`view()`);
    ok(v31.state === "saved" && (await b.ev(`get("/beside-odd.txt")`)) === "synced all the same" && /only in Cloud, can't be opened here/.test(v31.line), "31: a name this browser doesn't allow: only in Cloud, said, the rest synced", v31);
    const NFC = "caf\u00e9", NFD = "cafe\u0301";
    await offline(a, true); await offline(b, true);
    await a.until(`navigator.onLine === false`); await b.until(`navigator.onLine === false`);
    await a.ev(`Promise.all([put(${J(`/${NFC}.txt`)}, "typed on a"), put(${J(`/${NFC}-dir/a.txt`)}, "in a's folder")])`);
    await b.ev(`Promise.all([put(${J(`/${NFD}.txt`)}, "typed on b"), put(${J(`/${NFD}-dir/b.txt`)}, "in b's folder")])`);
    await offline(a, false); await trySend(a);
    await offline(b, false); await quiet(b.until(`settled()`, 15000));
    for (const P of [b, a, b, a]) await trySend(P, 8000);
    const st31 = [await a.ev(`view()`), await b.ev(`view()`)], all31 = ["typed on a", "typed on b", "in a's folder", "in b's folder"];
    const has31 = [];
    for (const P of [a, b]) for (const x of all31) has31.push(await hasText(P, x));
    ok(st31.every((v) => v.state === "saved" && v.pending === 0) && has31.every(Boolean), "31: one name typed in two Unicode forms on two devices, offline: both sync, both contents on both", { st31, has31 });
    await a.ev(`t.sync().then((s) => s.state)`);
    await a.ev(`(t.put(${J(`two-${NFC}.txt`)}, "one form"), t.put(${J(`two-${NFD}.txt`)}, "the other form"), t.sync().then((s) => s.state))`);
    for (const P of [b, a, b, a]) await trySend(P, 8000);
    ok((await b.ev(`view().state`)) === "saved" && (await hasText(b, "one form")) && (await hasText(b, "the other form")) && (await hasText(a, "one form")) && (await hasText(a, "the other form")), "31: two such names side by side in Cloud: both contents on every device, nothing blocked", await b.ev(`view()`));
  }

  // ---- 32. signed out in one tab: every tab closes the volume; signed in again, they open by themselves
  {
    const b2 = await devices[1].tab(); await open(b2, origins[1].origin + "/");
    await b2.ev(`boot({ device: "dev-b" })`);
    await b2.ev(`mf.unlock()`); // (a tab that doesn't sync opens the volume only when it needs it)
    const both = async () => [await b.ev(`mf.sync.unlocked`), await b2.ev(`mf.sync.unlocked`)];
    const before = await both(), g = await headOf(vid);
    await b2.ev(`signAs(null)`);
    await b.ev(`put("/signed-out-32.txt", "made while signed out").then(() => sleep(1500))`);
    const after = await both(), said = await b.ev(`view().state`);
    ok(J(before) === "[true,true]" && J(after) === "[false,false]" && said === "locked" && (await headOf(vid)) === g, "32: signed out in one tab: every tab closes the volume, and nothing is sent (the one it was signed out in too)", { before, after, said });

    // (signed out while a tab is just opening the volume)
    await b.ev(`(window.slow = 400, true)`);
    await b2.ev(`signAs(${J(A)})`);
    await b.ev(`(window.opening = mf.unlock(), sleep(300))`);
    const early = await b.ev(`mf.sync.unlocked`);
    await b2.ev(`signAs(null)`);
    const late = await b.ev(`opening.then((open) => sleep(2500).then(() => { window.slow = 0; return [open, mf.sync.unlocked, view().state]; }))`);
    ok(J([early, late]) === J([false, [false, false, "locked"]]), "32: …also a tab that was just opening it", { early, late });
    await b2.ev(`signAs(${J(A)})`);
    await quiet(b.until(`mf.sync.unlocked`, 10000)); await quiet(b2.until(`view().state !== "locked"`, 10000));
    ok((await both())[0] && (await b2.ev(`view().state`)) !== "locked", "32: …signed in again, My files opens by itself", await both());

    // ---- 34. this browser's copy opens only for its account
    const opens = async (who) => { await b2.ev(`signAs(${who ? J(who) : "null"})`); const p = await devices[1].tab(); await open(p, origins[1].origin + "/"); const r = await p.ev(`open_().then(() => "open", (e) => e.code)`); await p.send("Page.close").catch(() => {}); return r; };
    const got34 = [await opens(null), await opens(B), await opens(A)];
    ok(J(got34) === J(["locked", "locked", "open"]), "34: this browser's copy: closed while nobody, or another account, is signed in; open for its account", got34);
    await b2.send("Page.close").catch(() => {});
    await unlock(b);
  }

  // ---- 33. a file from before files had ids
  {
    const f = await devices[1].tab(); await open(f, origins[1].origin + "/");
    const old = `ws.mainTx("files", "readwrite", (st) => st.put(enc_("an old file"), "/from-before-ids.txt")).then(() => new Promise((r, no) => { const tx = ws.ws.transaction("entries", "readwrite"); tx.objectStore("entries").put({ path: "/from-before-ids.txt", kind: "file", ref: "/from-before-ids.txt", size: 11, created: 1000, updated: 1000 }); tx.oncomplete = () => r(true); tx.onerror = () => no(tx.error); }))`;
    await f.ev(`(window.enc_ = (t) => new TextEncoder().encode(t), open_("mf-f").then(() => ${old}))`);
    await f.ev(`put("/in-trash.txt", "in Trash as this browser was bound").then(() => ws.remove("/in-trash.txt")).then(() => true)`);
    await f.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-f", since: 0 }))`);
    await trySend(f);
    const held33 = await f.ev(`mf.heldFiles()`);
    await a.ev(`mf.flush()`);
    ok(held33.includes("/from-before-ids.txt") && !(await hasText(a, "an old file")), "33: a file from before files had ids: held, like any other", held33);
    await f.ev(`mf.moveHeld()`); await trySend(f);
    await f.ev(`ws.list("/Trash").then((l) => ws.restore(l.find((x) => x.trashed?.from === "/in-trash.txt").path)).then(() => sleep(300))`); await trySend(f); await a.ev(`mf.flush()`);
    ok((await f.ev(`mf.heldFiles()`)).includes("/in-trash.txt") && !(await hasText(a, "in Trash as this browser was bound")), "33: one in Trash as this browser was bound, restored after the others were moved: still held", await f.ev(`mf.heldFiles()`));
    // (the page's own migrator, whenever it gets to it)
    await f.ev(`ws.stat("/from-before-ids.txt").then((e) => ws.locked(() => ws.migrateOne(e))).then(() => put("/from-before-ids.txt", "an old file, edited"))`);
    await trySend(f); await a.ev(`mf.flush()`);
    ok(await hasText(a, "an old file, edited"), "33: …moved into My files, then given its id: still the account's, its edits go up", { held: await f.ev(`mf.heldFiles()`), v: await f.ev(`view()`) });
    await f.send("Page.close").catch(() => {});

    // ---- 36. signed out while this browser is becoming the account's copy
    const g = await devices[1].tab(); await open(g, origins[1].origin + "/");
    await g.ev(`open_("mf-g").then(() => put("/before-36.txt", "here before"))`);
    await g.ev(`(() => { const list = ws.list; ws.list = async function (...x) { if (x[0] === "/Trash") { ws.list = list; await signAs(null); } return list.apply(this, x); }; return (giveKey(${J(PASS)}), boot({ device: "dev-g", since: 0 }).then(() => true, String)); })()`);
    await g.ev(`sleep(1500)`);
    const at36 = await g.ev(`m.readMyFiles(ws).then((b) => [b, mf.binding, !!mf.sync?.unlocked, view().state])`);
    ok(J(at36) === J([null, null, false, "locked"]), "36: signed out while this browser is becoming the account's copy: it doesn't become one, and nothing is open", at36);
    await g.ev(`signAs(${J(A)})`);
    await g.ev(`mf.unlock()`); await trySend(g);
    ok((await g.ev(`mf.heldFiles()`)).join() === "/before-36.txt" && (await g.ev(`mf.sync.unlocked`)), "36: …signed in again, it does, with what was here held", await g.ev(`view()`));
    await g.send("Page.close").catch(() => {});
  }

  // ---- 35. a notebook known by the text it was pulled as, and by one hashed a moment ago
  {
    const theirs = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, cells: [{ cell_type: "code", id: "c-one", metadata: {}, execution_count: null, outputs: [], source: ["x = 1"] }] }, null, 3);
    await a.ev(`tool(${J(PASS)}).then(async (t) => { window.t = t; await t.sync(); t.put("tool.ipynb", ${J(theirs)}); return (await t.sync()).state; })`);
    await trySend(b);
    await b.ev(`ws.read("/tool.ipynb").then((r) => (window.was = r.content, nb("/tool.ipynb", ["x = 1", "y = 2"])))`); await trySend(b);
    await a.ev(`t.sync()`);
    const edited = await a.ev(`t.text("tool.ipynb").includes("y = 2")`);
    await b.ev(`ws.write("/tool.ipynb", was).then(() => mf.flush(8000))`);
    await a.ev(`t.sync()`); await quiet(b.until(`settled()`, 10000));
    ok(edited && (await b.ev(`settled()`)) && (await a.ev(`t.text("tool.ipynb")`)).includes("x = 1") && !(await a.ev(`t.text("tool.ipynb")`)).includes("y = 2"), "35: another tool's notebook edited here, then put back as it was: in Cloud, and nothing left waiting", await b.ev(`view()`));
    // (the page's own save lands as the sync is about to read it)
    await b.ev(`(() => { m.wsModule.MY_FILES_WS.docCheckMs = 15000; const files = mf.sync.files, r0 = files.read; files.read = async (p) => { if (p === "tool.ipynb") { files.read = r0; const e = await ws.stat("/tool.ipynb"), r = await ws.mainTx("notebooks", "readonly", (st) => st.get(e.ref)); await ws.mainTx("notebooks", "readwrite", (st) => st.put({ ...r, cells: [{ id: "c0", code: "saved again" }], rev: r.rev + 1, updated: Date.now() })); } return r0.call(files, p); }; return nb("/tool.ipynb", ["saved once"]); })()`);
    const looks = `performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/head")).length`, before = await b.ev(looks);
    await b.ev(`mf.flush(5000)`);
    await a.ev(`t.sync()`);
    ok((await a.ev(`t.text("tool.ipynb")`)).includes("saved again") && (await b.ev(looks)) - before < 20, "35: …one saved again as it's about to be sent: sent as it is by then, without asking Cloud over and over", { looks: (await b.ev(looks)) - before, v: await b.ev(`view()`) });
    await b.ev(`(m.wsModule.MY_FILES_WS.docCheckMs = 300, true)`);
  }

  // ---- 35. what a pull makes here has the identity the sync chose: known for the account's if the tab closes just then
  {
    await b.ev(`(() => { window.madeAs = {}; const c = ws.create; ws.create = function (p, o) { madeAs[p] = o?.ident ?? null; return c.apply(this, arguments); }; return true; })()`);
    await a.ev(`Promise.all([put("/chosen.txt", "made there"), put("/chosen.py", "1")])`); await trySend(a); await trySend(b);
    const chosen = await b.ev(`Promise.all(["/chosen.txt", "/chosen.py"].map((p) => ws.stat(p).then((e) => [madeAs[p] ?? null, e && m.wsModule.identOf(e)])))`);
    ok(chosen.every(([as, is]) => !!as && as === is), "35: a file a pull makes here is made with the identity the sync chose for it", chosen);
    await b.ev(`(delete ws.create, true)`);
  }

  // ---- 36. this browser's copies deleted
  {
    const g = await devices[1].tab(); await open(g, origins[1].origin + "/");
    await g.ev(`open_("mf-g").then(() => (giveKey(${J(PASS)}), m.MY_FILES.readMs = 1e9, boot({ device: "dev-g" })))`);
    await trySend(g); await trySend(a);
    const names = `ls().then((l) => l.filter((x) => !x.startsWith("/Cloud/")))`;
    const cloud = await a.ev(names);
    // (another tab that syncs, and doesn't hear that it must stop)
    await g.ev(`(mf.ch.onmessage = null, true)`);
    const g2 = await devices[1].tab(); await open(g2, origins[1].origin + "/");
    await g2.ev(`open_("mf-g").then(() => boot({ device: "dev-g" }))`);
    const n0 = (await g2.ev(names)).length;
    const deaf = await g2.ev(`(m.MY_FILES.aloneMs = 1500, mf.clear())`);
    ok((await g.ev(`view().holder`)) && deaf.done === false && deaf.wiped === 0 && (await g2.ev(names)).length === n0, "36: another tab that syncs doesn't stop: nothing is deleted", deaf);
    await g2.send("Page.close").catch(() => {});
    await g.ev(`mf.restart()`);
    await trySend(g); await g.ev(`mf.read.check()`);
    // (sent, and Cloud unreadable: not read back)
    await g.ev(`Promise.all([put("/wipe/unread.txt", "sent, never read back"), put("/wipe/trash.txt", "put in Trash")])`); await trySend(g);
    await g.ev(`ws.remove("/wipe/trash.txt").then(() => true)`); await trySend(g);
    origins[1].refuse((method, url) => method === "GET" && /\/objects\//.test(url));
    const l10 = await g.ev(names), r10 = await g.ev(`mf.clear({ read: true })`);
    origins[1].refuse(null);
    ok(askedOnly(r10) && J(await g.ev(names)) === J(l10), "36: Cloud's files can't be read: every copy stays, and it says that Cloud couldn't be asked", { r10, l10, now: await g.ev(names) });
    // (only what was to be read back before fails; the look right before the deletion goes through)
    await quiet(g.until(`mf.sync?.unlocked`, 20000)); await g.ev(`(mf.read.check = async () => { throw new Error("not read back"); }, true)`);
    const r1 = await g.ev(`mf.clear({ read: true })`);
    const l1 = await g.ev(names);
    ok(r1.done && r1.wiped > 0 && l1.includes("/wipe/unread.txt:file") && !l1.includes("/new.txt:file"), "36: a file sent and never read back from Cloud is kept; what a pull brought is deleted", { r1, l1 });
    await quiet(g.until(`mf.sync?.unlocked`, 20000)); await trySend(g); await trySend(a);
    ok(J((await a.ev(names)).filter((x) => cloud.includes(x))) === J(cloud) && (await g.ev(`get("/new.txt")`)) === (await a.ev(`get("/new.txt")`)), "36: …nothing is removed in Cloud, and all of it comes back here", { a: await a.ev(names), cloud });
    // (changed here and there, and put together here: sent, but nobody has read it back yet)
    {
      const text = (first, last) => first + "\\n2\\n3\\n4\\n" + last + "\\n", has = () => g.ev(`mf.read.files().then((f) => f.has("wipe/both.txt"))`);
      await g.ev(`put("/wipe/both.txt", "${text(1, 5)}")`); await trySend(g); await trySend(a);
      await g.ev(`(mf.read.check = async () => {}, true)`);
      await offline(g, true); await g.until(`navigator.onLine === false`);
      await g.ev(`put("/wipe/both.txt", "${text(1, "here")}")`);
      await a.ev(`put("/wipe/both.txt", "${text("there", 5)}")`); await trySend(a);
      await offline(g, false); await trySend(g);
      const now = await g.ev(`get("/wipe/both.txt")`), sent = await g.ev(`settled()`), before = await has();
      await g.ev(`(delete mf.read.check, mf.read.check())`);
      ok(now === "there\n2\n3\n4\nhere\n" && sent && before === false && (await has()), "36: a file put together here and sent: in Cloud for certain only once it is read back", { now, sent, before, after: await has() });
    }
    // (read back; then one edited and one made, offline)
    await g.ev(`Promise.all([put("/wipe/sent.txt", "sent"), put("/wipe/edited.txt", "one")])`); await trySend(g);
    await g.ev(`mf.read.check()`);
    await offline(g, true); await g.until(`navigator.onLine === false`);
    await g.ev(`Promise.all([put("/wipe/edited.txt", "two, not sent"), put("/wipe/new.txt", "never sent")])`);
    const l20 = await g.ev(names), r20 = await g.ev(`mf.clear({ read: true })`);
    ok(askedOnly(r20) && J(await g.ev(names)) === J(l20), "36: offline: every copy stays, and it says that Cloud couldn't be asked", { r20, l20, now: await g.ev(names) });
    const r2 = await clearLooking(g, { read: true }), l2 = await g.ev(names);
    ok(r2.done && !l2.includes("/wipe/sent.txt:file") && !l2.includes("/wipe/unread.txt:file") && (await g.ev(`get("/wipe/edited.txt")`)) === "two, not sent" && (await g.ev(`get("/wipe/new.txt")`)) === "never sent" && r2.kept >= 2, "36: read back: deleted; edited since, or never sent: kept", { r2, l2 });
    ok((await g.ev(`ws.list("/Trash").then((l) => l.some((e) => e.trashed?.from === "/wipe/trash.txt"))`)), "36: …and Trash stays");
    await offline(g, false);
    await quiet(g.until(`mf.sync?.unlocked`, 20000)); await trySend(g); await trySend(a);
    ok((await hasText(a, "two, not sent")) && (await hasText(a, "never sent")) && (await a.ev(`get("/wipe/sent.txt")`)) === "sent", "36: …online again, they go up, and what was deleted here is still in Cloud", await a.ev(names));
    // (a page closed right after a sync, before anything was looked up in Cloud, and by the next page removed)
    await g.ev(`put("/wipe/late.txt", "sent, not looked up")`); await trySend(g);
    const again = async () => { await open(g, origins[1].origin + "/"); await g.ev(`open_("mf-g").then(() => (m.MY_FILES.readMs = 1e9, boot({ device: "dev-g" })))`); await g.until(`!!mf.sync`, 20000); };
    await again();
    const notes = await g.ev(`(mf.keepNotes(["", "wipe/late.txt"]), mf.keyNotes())`);
    // (and what a notebook noted of files of this account; not another's)
    await g.ev(`(() => { for (const [k, of] of [["one", ws.filesOf], ["nobody", ""], ["other", "f".repeat(64)]]) localStorage.setItem("sagebrush-files-saving:nb:" + k + ".1", JSON.stringify({ of, workspace: ws.identity.workspace, at: Date.now(), cells: [["c", [["/wipe/x.txt", "file"]], 0]] })); return true; })()`);
    const r4 = await g.ev(`mf.clear()`), l4 = await g.ev(names), noted4 = await g.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-files-saving:")).map((k) => (localStorage.getItem(k) && k.split(":").pop())).sort()`);
    await g.ev(`(localStorage.removeItem("sagebrush-files-saving:nb:other.1"), true)`);
    ok(J(noted4) === '["other.1"]', "36: …and what its notebooks noted of files not saved yet, but not another account's", noted4);
    ok(notes.removed.length === 1 && J(await g.ev(`mf.keyNotes()`)) === J({ otherKey: false, removed: [] }), "36: …and the names in what was to be said of a change of keys go with them", notes);
    ok(r4.done && !l4.includes("/new.txt:file") && !l4.includes("/wipe/sent.txt:file") && l4.includes("/wipe/late.txt:file"), "36: a page closed right after a sync: in the next one, what a pull brought is deleted still, and what was only sent is kept", { r4, l4 });
    // (another tab takes the sync over, and there is more to pull)
    await quiet(g.until(`mf.sync?.unlocked`, 20000)); await trySend(g);
    const w = await devices[1].tab(); await open(w, origins[1].origin + "/"); await w.ev(`open_("mf-g").then(() => (m.MY_FILES.readMs = 1e9, boot({ device: "dev-g" })))`);
    await w.until(`!!mf.sync`, 20000);
    await w.ev(`(mf.recount = () => {}, true)`); // (it hasn't looked at the sync's record since that one wrote it last)
    await a.ev(`put("/wipe/more.txt", "one more")`); await trySend(a); await trySend(g);
    await g.ev(`(mf.stop(), true)`);
    await w.until(`view().holder`, 20000);
    await a.ev(`put("/wipe/more2.txt", "two more")`); await trySend(a); await trySend(w);
    const r5 = await w.ev(`mf.clear()`), l5 = await w.ev(names);
    ok(r5.done && !["/new.txt", "/wipe/sent.txt", "/wipe/more.txt", "/wipe/more2.txt"].some((x) => l5.includes(x + ":file")) && l5.includes("/wipe/late.txt:file"), "36: …and in a tab that takes the sync over", { r5, l5 });
    await quiet(w.until(`mf.sync?.unlocked`, 20000)); await trySend(w);
    await w.send("Page.close").catch(() => {});
    await again(); await quiet(g.until(`mf.sync?.unlocked`, 20000)); await trySend(g);
    // (three tabs: the one that syncs, one that waits to, and the one that deletes, which asked for its turn last)
    const more = [];
    for (let i = 0; i < 2; i++) { const t = await devices[1].tab(); await open(t, origins[1].origin + "/"); await t.ev(`open_("mf-g").then(() => boot({ device: "dev-g" }))`); more.push(t); }
    await g.ev(`mf.read.check()`);
    const r3 = await more[1].ev(`(m.MY_FILES.aloneMs = 4000, mf.clear({ hold: true }))`), left3 = (await more[1].ev(names)).filter((x) => cloud.includes(x));
    ok(r3.done && r3.wiped > 0 && r3.open.length === 0 && left3.length === 0, "36: with more tabs open than the one that syncs, each lets go, it's done, and no copy is left or comes back meanwhile", { r3, left3, holders: await Promise.all([g, ...more].map((t) => t.ev(`view().holder`))) });
    for (const t of more) await t.send("Page.close").catch(() => {});
    await g.send("Page.close").catch(() => {});
  }

  // ---- 49. what is deleted at the end of a browser's copy is what was put in Trash for it, nothing that has its name by then
  {
    const g = await devices[1].tab(); await open(g, origins[1].origin + "/");
    await g.ev(`open_("mf-w").then(() => (giveKey(${J(PASS)}), m.MY_FILES.readMs = 1e9, boot({ device: "dev-w" })))`);
    await g.ev(`Promise.all([put("/w49/one.txt", "in Cloud"), put("/w49/two.txt", "in Cloud too"), nb("/w49/n.ipynb", ["x = 1"])])`);
    await trySend(g); await g.ev(`mf.read.check()`);
    const g2 = await devices[1].tab(); await open(g2, origins[1].origin + "/"); await g2.ev(`open_("mf-w")`);
    // (just before Trash is emptied, another tab puts one back and puts a file of its own there under that name; and the
    //  notebook's page saves it once more)
    await g.ev(`(() => { const f = ws.emptyTrash; ws.emptyTrash = async function (...x) { if (x[0]?.includes("/Trash/one.txt")) { window.atTrash = true; await new Promise((r) => (window.goTrash = r)); } return f.apply(this, x); }; window.clearing = mf.clear({ read: true, hold: true }); return true; })()`);
    await g.until(`window.atTrash === true`, 30000);
    await g2.ev(`(async () => {
      await ws.restore("/Trash/one.txt");
      await put("/mine49/one.txt", "only ever here"); await ws.remove("/mine49/one.txt");
      const n = await ws.stat("/Trash/n.ipynb");
      const r = await ws.mainTx("notebooks", "readonly", (st) => st.get(n.ref));
      await ws.mainTx("notebooks", "readwrite", (st) => st.put({ ...r, cells: [{ id: "c0", code: "typed since" }], rev: r.rev + 1 }));
    })()`);
    await g.ev(`(goTrash(), true)`);
    const r49 = await g.ev(`clearing`);
    const at49 = await g2.ev(`(async () => ({ one: await get("/Trash/one.txt"), back: await get("/w49/one.txt"), two: [await ws.stat("/Trash/two.txt"), await get("/w49/two.txt")], nb: (await get("/Trash/n.ipynb"))?.cells }))()`);
    ok(r49.done && J(at49) === J({ one: "only ever here", back: "in Cloud", two: [null, null], nb: ["typed since"] }), "49: a file put back from Trash as the copies are deleted, another put there under its name, and a notebook written since: each stays; the rest is gone", { r49, at49 });
    await g2.send("Page.close").catch(() => {});
    await g.send("Page.close").catch(() => {});
  }

  // ---- 50. the tab that syncs stops until the deletion is over, whichever tab deletes
  {
    const [p, q] = [await devices[1].tab(), await devices[1].tab()];
    for (const t of [p, q]) { await open(t, origins[1].origin + "/"); await t.ev(`open_("mf-l").then(() => (giveKey(${J(PASS)}), m.MY_FILES.readMs = 1e9, boot({ device: "dev-l" })))`); }
    await trySend(p);
    await p.ev(`Promise.all([put("/l50/a.txt", "a"), put("/l50/b.txt", "b")])`); await trySend(p); await p.ev(`mf.read.check()`);
    const held = [await p.ev(`view().holder`), await q.ev(`view().holder`)];
    // (the last step held for 1.5 s: longer than the other tab takes to start again and pull)
    await q.ev(`(() => { const f = ws.emptyTrash; ws.emptyTrash = async function (...x) { await sleep(1500); return f.apply(this, x); }; return true; })()`);
    const was = `ls().then((l) => l.filter((x) => !x.startsWith("/Cloud/")).length)`;
    const r50 = await q.ev(`mf.clear({ read: true, hold: true })`), after = [await q.ev(was), await p.ev(`view().holder`), await p.ev(`sleep(1500).then(() => ${was})`)];
    ok(J(held) === "[true,false]" && r50.done && r50.wiped > 1 && J(after) === "[0,false,0]", "50: signed out in a tab that doesn't sync, the last step slow: every copy is gone, and stays gone; the other tab doesn't sync meanwhile", { held, r50, after, ls: await p.ev(`ls()`) });
    // (that page gone, the other one goes on)
    await q.send("Page.close").catch(() => {});
    await quiet(p.until(`view().holder && settled()`, 20000));
    ok((await p.ev(`get("/l50/a.txt")`)) === "a", "50: …and once the tab that deleted them is gone, it syncs again", await p.ev(`view()`));
    // (cut off in the middle: what is left here is this account's as before, and nothing is removed in Cloud)
    await p.ev(`(() => { const f = ws.remove; let n = 0; ws.remove = function (...x) { if (++n === 2) { window.cut = true; return new Promise(() => {}); } return f.apply(this, x); }; void mf.read.check().then(() => mf.clear({ read: true, hold: true })); return true; })()`);
    await p.until(`window.cut === true`, 30000);
    await reload(p, 1);
    await p.ev(`open_("mf-l").then(() => (giveKey(${J(PASS)}), boot({ device: "dev-l" })))`); await trySend(p); await trySend(a);
    ok((await p.ev(`get("/l50/a.txt")`)) === "a" && (await p.ev(`get("/l50/b.txt")`)) === "b" && (await a.ev(`get("/l50/a.txt")`)) === "a" && (await a.ev(`get("/l50/b.txt")`)) === "b" && (await p.ev(`mf.heldFiles()`)).length === 0, "50: the page closed in the middle of it: all is there again, none removed in Cloud, none held, no copy made", { v: await p.ev(`view()`), ls: await p.ev(`ls()`) });
    await p.send("Page.close").catch(() => {});
  }

  // ---- 51. what the person did offline and Cloud hasn't yet, across a sign-out that deletes the copies
  {
    const g = await devices[1].tab(); await open(g, origins[1].origin + "/");
    const start = `open_("mf-d").then(() => (giveKey(${J(PASS)}), m.MY_FILES.readMs = 1e9, boot({ device: "dev-d" })))`;
    await g.ev(start);
    await g.ev(`Promise.all(["gone", "emptied", "named", "edited", "theirs", "kept", "both"].map((n) => put("/d51/" + n + ".txt", n + " one")))`);
    await trySend(g); await trySend(a); await g.ev(`mf.read.check()`);
    // (one never read back stays here; it's deleted in Cloud meanwhile)
    await g.ev(`put("/d51/unread.txt", "unread one")`); await trySend(g); await trySend(a);
    await offline(g, true); await g.until(`navigator.onLine === false`);
    await g.ev(`(async () => {
      const t = await ws.remove("/d51/emptied.txt"); await ws.emptyTrash([t.path]);
      await ws.remove("/d51/gone.txt"); await ws.remove("/d51/theirs.txt"); await ws.remove("/d51/both.txt");
      await ws.rename("/d51/named.txt", "/d51/renamed.txt");
      await put("/d51/edited.txt", "edited two");
    })()`);
    await a.ev(`Promise.all([put("/d51/theirs.txt", "theirs two"), ws.remove("/d51/both.txt").then(() => true), ws.remove("/d51/unread.txt").then(() => true)])`); await trySend(a);
    const here51 = await g.ev(`ls()`), r510 = await g.ev(`mf.clear({ read: true })`);
    ok(askedOnly(r510) && J(await g.ev(`ls()`)) === J(here51) && (await g.ev(`mf.pendingNow()`)) === 7, "51: files deleted, renamed and changed offline, then a sign-out offline: every copy stays, and all seven changes still wait", { r510, n: await g.ev(`mf.pendingNow()`) });
    const n0 = await g.ev(`mf.pendingNow()`), r51 = await clearLooking(g, { read: true }), n1 = await g.ev(`mf.pendingNow()`);
    ok(r51.done && r51.wiped > 0 && (await g.ev(`get("/d51/kept.txt")`)) === null && (await g.ev(`get("/d51/unread.txt")`)) === "unread one" && n0 === 7 && n1 === 7, "51: files deleted, renamed and changed offline, then this browser's copies deleted: all seven changes are still counted as waiting", { r51, n0, n1 });
    // (another account signed in here meanwhile, and the page loaded again; back online only once the first is in again)
    await g.ev(`signAs(${J(B)}).then(() => sleep(50))`);
    await offline(g, false);
    await reload(g, 1);
    const other = [await g.ev(`${start}.then(() => "opened", (e) => e.code)`), await a.ev(`mf.flush().then(() => get("/d51/gone.txt"))`)];
    ok(J(other) === J(["locked", "gone one"]), "51: …another account signed in here meanwhile: these files don't open for it, and nothing of them goes up", other);
    await g.ev(`signAs(${J(A)})`);
    await g.ev(start); await trySend(g); await trySend(a);
    const d51 = (P) => P.ev(`(async () => { const o = {}; for (const e of await ws.list("/d51")) o[e.path.slice(5)] = await get(e.path); return o; })()`), want = { "edited.txt": "edited two", "kept.txt": "kept one", "renamed.txt": "named one", "theirs.txt": "theirs two" };
    const got51 = [await d51(a), await d51(g)];
    ok(got51.every((x) => J(Object.fromEntries(Object.entries(x).sort())) === J(want)), "51: …signed in again, all of it goes up: the deletions, one whose Trash was emptied too, the new name, the edit (no second copy); a file changed in Cloud since comes back as it is there, one deleted there goes here", { got51, v: await g.ev(`view()`) });
    // (the same of a browser with nothing to send: what it still has isn't taken back to an older version, nor removed for not
    //  being in one)
    const heads = `(older) => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!/\\/head$/.test(String(u?.url ?? u)) || !r.ok) return r; const h = await r.json(); return Response.json(older === undefined ? (window.headNow = h) : window.old ? { ...older, generation: h.generation + 1 } : h); }; }`;
    await g.ev(`(${heads})()`);
    await g.ev(`put("/d51/seen.txt", "seen one")`); await trySend(g); await g.ev(`mf.client.head(view().vid)`);
    const older = await g.ev(`headNow`);
    await g.ev(`Promise.all([put("/d51/seen.txt", "seen two"), put("/d51/since.txt", "since")])`); await trySend(g); await trySend(a);
    const let51 = await g.ev(`mf.clear({ hold: true })`);
    await reload(g, 1);
    await g.ev(`(window.old = true, (${heads})(${J(older)}))`);
    await g.ev(start);
    await quiet(g.until(`view().state === "error"`, 20000));
    const seen51 = async (P) => [await P.ev(`get("/d51/seen.txt")`), await P.ev(`get("/d51/since.txt")`)], back = { let51, v: await g.ev(`view()`), here: await seen51(g), there: await seen51(a) };
    ok(let51.done && back.v.state === "error" && /older version/.test(back.v.line) && J([back.here, back.there]) === J([["seen two", "since"], ["seen two", "since"]]), "51: …then Cloud answers with an older version of the files: that is said, and nothing here is changed", back);
    await g.ev(`(window.old = false, true)`); await trySend(g); await trySend(a);
    ok(J([await d51(g), await d51(a)].map((x) => Object.keys(x).sort().join())) === J(Array(2).fill([...Object.keys(want), "seen.txt", "since.txt"].sort().join())) && J(await seen51(g)) === J(["seen two", "since"]), "51: …and with the right one again it goes on, each file once", { ls: await d51(g), v: await g.ev(`view()`) });
    await g.send("Page.close").catch(() => {});
  }

  // ---- 52. the files open in any tab let go of first
  {
    const [p, q] = [await devices[1].tab(), await devices[1].tab()];
    const start = (leave) => `open_("mf-o").then(async () => { giveKey(${J(PASS)}); m.MY_FILES.readMs = 1e9; const b = m.MyFiles.prototype.start; m.MyFiles.prototype.start = function () { this.h.leave ??= ${leave}; return b.call(this); }; await boot({ device: "dev-52" }); })`;
    // (one has text not saved in a file, kept in a copy as it's let go of; the other a file it can't let go of)
    await open(p, origins[1].origin + "/"); await open(q, origins[1].origin + "/");
    await q.ev(start(`(over) => { window.told = (window.told ?? 0) + 1; over.then(() => { window.isOver = true; }); return { files: ["/o52/typed.txt"], left: sleep(700).then(() => put("/o52/typed (copy).txt", "typed, not saved")).then(() => []) }; }`));
    await p.ev(start(`() => ({ files: ["/o52/frame.txt", "/o52/ok.txt"], left: sleep(100).then(() => ["/o52/frame.txt"]) })`));
    await p.ev(`Promise.all(["typed", "frame", "ok", "page"].map((n) => put("/o52/" + n + ".txt", n)))`);
    await trySend(q); await q.ev(`mf.read.check()`); await p.ev(`mf.flush()`);
    // (and a page of one document, which says what it has open to whoever asks)
    const w = await devices[1].tab(); await open(w, origins[1].origin + "/");
    await w.ev(`(() => { const ch = (window.ps = new BroadcastChannel("sagebrush-ps")); ch.onmessage = (e) => { if (e.data?.q) ch.postMessage({ a: e.data.q, from: "page", procs: [{ kind: "notebook", name: "page", path: "/o52/page.txt" }] }); }; return true; })()`);
    const r52 = await p.ev(`mf.clear({ read: true, hold: true })`), here = await p.ev(`ls().then((l) => l.filter((x) => x.startsWith("/o52/")).map((x) => x.slice(5, -5)).sort())`);
    const during = [await q.ev(`window.told`), await q.ev(`!!window.isOver`)];
    ok(r52.done && J([...r52.open].sort()) === J(["/o52/frame.txt", "/o52/page.txt"]) && J(here.filter((x) => !/copy/.test(x))) === J(["frame.txt", "page.txt"]) && J(during) === "[1,false]", "52: every tab lets go of its open files first, and nothing opens there until it's over; one that couldn't be, and what a page has open, stay, and are said", { r52, here, during });
    await w.send("Page.close").catch(() => {});
    await p.send("Page.close").catch(() => {});
    await quiet(q.until(`window.isOver === true && view().holder && settled()`, 20000)); await trySend(a);
    ok((await a.ev(`get("/o52/typed (copy).txt")`)) === "typed, not saved" && (await q.ev(`get("/o52/typed (copy).txt")`)) === "typed, not saved", "52: …what was typed and not saved is in a copy, in Cloud too", await q.ev(`ls()`));
    // (a copy made with no way to Cloud: only here, and it stays)
    await offline(q, true); await q.until(`navigator.onLine === false`);
    await q.ev(`mf.h.leave = () => ({ files: ["/o52/typed.txt"], left: put("/o52/typed (copy 2).txt", "typed offline").then(() => []) })`);
    await q.ev(`mf.read.check().catch(() => {})`);
    const here52 = await q.ev(`ls()`), r520 = await q.ev(`mf.clear({ read: true, hold: true })`), kept52 = await q.ev(`ls()`);
    ok(askedOnly(r520) && here52.every((x) => kept52.includes(x)) && (await q.ev(`get("/o52/typed (copy 2).txt")`)) === "typed offline", "52: …offline: every copy stays, what was typed too", { r520, here52, kept52 });
    const r = await clearLooking(q, { read: true, hold: true });
    ok(r.done && r.open.length === 0 && (await q.ev(`get("/o52/typed.txt")`)) === null && (await q.ev(`get("/o52/typed (copy 2).txt")`)) === "typed offline", "52: …made offline, it's only here: never taken for one in Cloud, it stays", { r, ls: await q.ev(`ls()`) });
    await offline(q, false);
    await q.send("Page.close").catch(() => {});
    // (a tab that doesn't sync, and says nothing of what it has open)
    const [s, u] = [await devices[1].tab(), await devices[1].tab()];
    for (const t of [s, u]) { await open(t, origins[1].origin + "/"); await t.ev(start(`undefined`)); }
    await trySend(s); await s.ev(`mf.read.check()`);
    await u.ev(`(mf.ch.onmessage = null, true)`);
    const n = `ls().then((l) => l.length)`, n52 = await s.ev(n), mute = await s.ev(`(m.MY_FILES.aloneMs = 1500, mf.clear({ hold: true }))`);
    ok(mute.done === false && mute.wiped === 0 && (await s.ev(`view().holder`)) && (await s.ev(n)) === n52, "52: a tab that doesn't say what it has open: nothing is deleted", { mute, v: await s.ev(`view()`) });
    for (const t of [s, u]) await t.send("Page.close").catch(() => {});
  }

  // ---- 46. signed out while a browser opens My files for the first time: it becomes no copy of it
  {
    const p = await devices[1].tab(), q = await devices[1].tab();
    await open(p, origins[1].origin + "/"); await open(q, origins[1].origin + "/");
    // (`during`: signed out only while its keys are asked for; else before)
    const start = (during) => p.ev(`(async () => { await open_("mf-h"); giveKey(${J(PASS)}); window.asked = 0; window.shut = 0; window.go = null; window.mf = new m.MyFiles({ ws, account: ${J(A)}, core, device: "dev-h", keys: testKeys(${J(A)}, core, async () => { asked++; if (${during}) await new Promise((r) => (window.go = r)); }) }); const keys = mf.h.keys, close = keys.close; keys.close = function () { shut++; return close?.call(this); }; window.booting = mf.start(); return true; })()`);
    const state = () => p.ev(`booting.then(async () => [view().state, mf.sync !== null, !!(await m.readMyFiles(ws)), asked, shut])`);
    await q.ev(`signAs(null)`);
    await start(false);
    const before = await state();
    await p.ev(`(mf.stop(), true)`);
    await q.ev(`signAs(${J(A)})`);
    await start(true);
    await p.until(`!!window.go`, 15000);
    await q.ev(`signAs(null)`);
    await p.ev(`(go(), true)`);
    const during = await state();
    ok(J([before, during]) === J([["locked", false, false, 0, 1], ["locked", false, false, 1, 1]]), "46: signed out in another tab before My files opens here for the first time, or while it does: it stays closed, its keys too, and this browser is no copy of it", { before, during });
    await q.ev(`signAs(${J(A)})`);
    await p.ev(`(window.go = null, mf.stop(), true)`);
    await start(false);
    ok(await p.ev(`booting.then(() => m.readMyFiles(ws)).then((b) => !!b && !!mf.sync?.unlocked)`), "46: …signed in again, it opens", await p.ev(`view()`));
    // ---- 47. removed: the keys that go are the removed device's
    const gone = await p.ev(`(async () => {
      mf.stop();
      const calls = [], load = async () => { throw Object.assign(new Error("gone"), { code: "no_device", removed: true, device: "the-old-one" }); };
      const keys = new m.DriveKeys({ account: ${J(A)}, core, client: new m.CloudClient(""), chunk: async () => ({ DeviceKeys: { load }, forgetKeys: async (...a) => { calls.push(a.slice(1)); } }) });
      window.ws = await m.Workspace.open({ name: "mf-38", mainName: "mf-38-main" });
      window.mf = new m.MyFiles({ ws, account: ${J(A)}, core, device: "dev-i", keys });
      // (another tab's recovery, begun since: which browsers stay is still to be said)
      const id = await keys.id(), told = [], stop = m.others.onOthersUnsaid(id, (x) => told.push(x));
      await m.others.setOthersUnsaid(id, true);
      await mf.start();
      const removed = calls.splice(0), unsaid = [await m.others.othersUnsaid(id)];
      await keys.forget();
      unsaid.push(await m.others.othersUnsaid(id));
      await m.others.setOthersUnsaid(id, false);
      for (let i = 0; i < 100 && told.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
      stop();
      return { removed, asked: calls, need: view().need, unsaid, told, now: await m.others.othersUnsaid(id) };
    })()`);
    ok(J([gone.removed, gone.asked, gone.need]) === J([[["the-old-one"]], [[]], "removed"]), "47: this browser was removed: the keys of that device go, never another's; at the person's word, whichever is here", gone);
    ok(J([gone.unsaid, gone.told, gone.now]) === J([[true, true], [true, false], false]), "47: …and what another tab's recovery left to be said stays, both times, until it's said; whoever waits for it is told", gone);
    // ---- 48. the files to look at while a removal isn't finished: one listed as too large is refused with nothing of it read
    const large = await p.ev(`(async () => {
      const read = [], repo = {
        loadIndex: async () => {}, snapshot: async () => ({}),
        list: async () => [["large.bin", m.DOWNLOAD_MAX.bytes + 1], ["small.txt", 5]].map(([name, size]) => ({ name, size, type: "file", mtime_ms: 0 })),
        read: async (s, path) => { read.push(path); return new TextEncoder().encode("small"); },
      };
      const keys = new m.DriveKeys({ account: ${J(A)}, core: { openWithKey: async () => repo }, client: { ownVolume: async () => "v", read: async () => new Uint8Array(0), head: async () => ({ index: [], snapshot: "s" }) },
        chunk: async () => ({ VolumeKeys: class { openOlder = async () => ({ mk: new Uint8Array(32), number: 1, print: "p" }); } }) });
      keys.use({});
      const loc = await keys.older(), get = (path, folder = false) => m.download(loc, path, folder).then((d) => d.data.text(), (e) => e.code);
      const files = (await loc.walk("/", { files: 9, folders: 9, bytes: Infinity })).files.length;
      return { files, large: await get("/large.bin"), all: await get("/", true), none: read.splice(0), small: await get("/small.txt"), read };
    })()`);
    ok(J(large) === J({ files: 2, large: "too_large", all: "too_large", none: [], small: "small", read: ["small.txt"] }), "48: while a removal isn't finished: a file listed as too large to save is refused before any of it is read", large);
    // (what came for one file serves the next, until one ends badly: too much at once, stopped, or it can't be read)
    const kept = await p.ev(`(async () => {
      let asked = 0, broken = false;
      const repo = {
        loadIndex: async () => {}, snapshot: async () => ({}),
        list: async () => ["a.txt", "b.txt"].map((name) => ({ name, size: 5, type: "file", mtime_ms: 0 })),
        read: async (s, path, fetch) => { const b = await fetch("data/pack"); if (broken) { broken = false; throw new Error("broken"); } return b; },
      };
      const keys = new m.DriveKeys({ account: ${J(A)}, core: { openWithKey: async () => repo }, client: { ownVolume: async () => "v", read: async (v, kind) => { if (kind === "data") asked++; return new Uint8Array(5); }, head: async () => ({ index: [], snapshot: "s" }) },
        chunk: async () => ({ VolumeKeys: class { openOlder = async () => ({ mk: new Uint8Array(32), number: 1, print: "p" }); } }) });
      keys.use({});
      const loc = await keys.older(), read = async (signal) => { await loc.readInParts("/a.txt", () => {}, { signal }).catch(() => {}); return asked; }, out = [await read(), await read()];
      await loc.walk("/", { files: 1, folders: 9, bytes: 9 }).catch(() => {}); out.push(await read());
      await read(AbortSignal.abort()); out.push(await read());
      broken = true; await read(); out.push(await read());
      return out;
    })()`);
    ok(J(kept) === J([1, 1, 2, 3, 4]), "48: …and what came for one file serves the next, until one ends badly", kept);
    for (const x of [p, q]) await x.send("Page.close").catch(() => {});
  }
  const newTab = async (name, before) => { const p = await devices[1].tab(); await open(p, origins[1].origin + "/"); if (before) await p.ev(before); await p.ev(`open_(${J(name)})`); return p; };
  const closeTab = (p) => p.send("Page.close").catch(() => {});

  // ---- 37. closed right after a save made offline
  {
    let p = await newTab("mf-save");
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-s" }))`);
    await trySend(p);
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`put("/first-37.txt", "settled first")`);
    await p.until(`view().pending === 1`);
    // (from here on nothing a page does after a save gets done: as in one closed at once)
    await p.ev(`(mf.claim = () => new Promise(() => {}), put("/second-37.txt", "saved as the tab closed"))`);
    await p.ev(`ws.locked(() => ws.adopt("/", "page-37", ".ipynb", { kind: "notebook", ref: crypto.randomUUID(), mode: "python" })).then(() => true)`);
    await closeTab(p);
    p = await newTab("mf-save");
    await p.ev(`boot({ device: "dev-s" })`);
    const back = await p.ev(`mf.heldFiles()`);
    await trySend(p); await a.ev(`mf.flush()`);
    ok(back.length === 0 && (await a.ev(`get("/first-37.txt")`)) === "settled first" && (await a.ev(`get("/second-37.txt")`)) === "saved as the tab closed", "37: a tab closed right after a save made offline: both files go up the next time, a new notebook of the notebook page's is the account's too, nothing held", { back, v: await p.ev(`view()`) });
    ok((await p.ev(`new Promise((r) => { const q = ws.ws.transaction("meta").objectStore("meta").getAllKeys(); q.onsuccess = () => r(q.result.filter((k) => String(k).startsWith("myfiles:"))); })`)).length === 0, "37: …and no note of who made what is left");
    // (signed out, or another account signed in from another tab, as it is saved: nobody's by that, however it closes)
    await p.ev(`(mf.claim = () => new Promise(() => {}), signAs(null).then(() => put("/nobody-37.txt", "signed out 37")))`);
    await closeTab(p);
    const q = await devices[1].tab(); await open(q, origins[1].origin + "/");
    await q.ev(`signAs(${J(A)}).then(() => open_("mf-save")).then(() => boot({ device: "dev-s" }))`);
    await trySend(q); await a.ev(`mf.flush()`);
    ok(J(await q.ev(`mf.heldFiles()`)) === J(["/nobody-37.txt"]) && !(await hasText(a, "signed out 37")), "37: …one saved while nobody was signed in, the tab closed the same way: held, never sent", await q.ev(`mf.heldFiles()`));
    await closeTab(q);
    // (a page where My files doesn't run, as the notebook page: its files are the account's once it has read who is in)
    const w = await newTab("mf-save");
    await w.ev(`put("/unread-37.txt", "made on a page that never asked")`);
    await w.ev(`signAs(${J(A)}).then(() => put("/no-myfiles-37.txt", "made where My files doesn't run"))`);
    await closeTab(w);
    const x = await newTab("mf-save");
    await x.ev(`boot({ device: "dev-s" })`);
    await trySend(x); await a.ev(`mf.flush()`);
    ok(J(await x.ev(`mf.heldFiles()`)) === J(["/nobody-37.txt", "/unread-37.txt"]) && (await a.ev(`get("/no-myfiles-37.txt")`)) === "made where My files doesn't run", "37: a file made on a page of this browser where My files doesn't run: the account's, where that page had read who is signed in; else held", await x.ev(`mf.heldFiles()`));
    await closeTab(x);
  }

  // ---- 38. a sign-out while My files is still opening
  {
    let p = await newTab("mf-open");
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-o" }))`);
    await p.ev(`put("/edit-38.txt", "first")`); await trySend(p);
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`put("/edit-38.txt", "edited offline")`); await p.until(`view().pending === 1`);
    await closeTab(p);
    p = await newTab("mf-open");
    // (the lookup of the account's own volume held until told)
    await p.ev(`(() => { const own = m.CloudClient.prototype.ownVolume, held = new Promise((r) => (window.letOwn = r)); m.CloudClient.prototype.ownVolume = async function () { await held; return own.call(this); }; void boot({ device: "dev-o" }); return true; })()`);
    await p.until(`!!window.mf`);
    const guard = (ms) => `(async () => { const said = [], at = view().state; const go = await m.signOutGuard({ flush: () => mf.flush(${ms}), unsent: () => mf.pendingNow(), confirm: (t) => (said.push(t), false) }); return { at, go, said }; })()`;
    const g1 = await p.ev(guard(300));
    ok(g1.at === "starting" && g1.go === false && g1.said.length === 1 && /^1 change in My files hasn't reached Cloud yet/.test(g1.said[0]), "38: a sign-out while My files is still opening, an edit from before not sent: counted all the same, and asked", g1);
    const later = p.ev(guard(15000));
    await p.ev(`(setTimeout(letOwn, 500), true)`);
    const g2 = await later;
    await a.ev(`mf.flush()`);
    ok(g2.at === "starting" && g2.go === true && g2.said.length === 0 && (await a.ev(`get("/edit-38.txt")`)) === "edited offline", "38: …opened while it waits: the edit sent, and nothing asked", g2);
    const unknown = await p.ev(`(async () => { const said = [], ask = (unsent) => m.signOutGuard({ flush: async () => {}, unsent, confirm: (t) => (said.push(t), false) }); return { go: [await ask(async () => null), await ask(async () => { throw new Error("no"); }), await ask(async () => 0)], said }; })()`);
    ok(J(unknown.go) === "[false,false,true]" && unknown.said.length === 2 && unknown.said.every((t) => /still opening, so it isn't known/.test(t)), "38: …where it can't be known whether anything waits: asked, never taken for nothing", unknown);
    await closeTab(p);
  }

  // ---- 53. a sign-out while My files is still opening: waited for in sight, never passed over
  {
    const p = await newTab("mf-guard");
    const DLG = `document.querySelector("dialog.sbacct-dlg[open]")`, press = (t) => p.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(t)}).click(), true)`);
    const ask = (opening) => p.ev(`(() => { window.asked = []; window.out = undefined; window.__sbAccountHooks = { opening: () => ${opening}, flush: async () => asked.push("flush"), unsent: async () => 0, signOut: async (n) => (asked.push("copies"), true) }; void m.signOutGuard({ leave: async () => (asked.push("leave"), true) }).then((x) => { window.out = x; }); return true; })()`);
    const end = async () => { await p.until(`window.out !== undefined`, 10000); return [await p.ev(`out`), await p.ev(`asked`), await p.ev(`!!${DLG}`)]; };
    await ask(`new Promise((r) => { window.opened = r; })`);
    await p.until(`!!${DLG}`, 5000);
    const said = await p.ev(`${DLG}.innerText`), waiting = await p.ev(`sleep(9000).then(() => [window.out === undefined, !!${DLG}, asked.length])`);
    await p.ev(`(opened(true), true)`);
    const on = await end();
    ok(/still opening/.test(said) && J(waiting) === "[true,true,0]" && J(on) === J([true, ["flush", "copies"], false]), "53: signing out while My files still opens: said, and waited for however long; then its own question", { said, waiting, on });
    await ask(`Promise.resolve(false)`);
    await p.until(`/couldn't be opened/.test(${DLG}?.innerText ?? "")`, 5000);
    const cant = await p.ev(`${DLG}.innerText`);
    await press("Stay");
    const stay = await end();
    ok(/copies of your files weren't deleted/.test(cant) && J(stay) === J([false, [], false]), "53: …it can't be opened: the copies weren't deleted, said; Stay stays", { cant, stay });
    await ask(`Promise.reject(new Error("no"))`);
    await p.until(`/couldn't be opened/.test(${DLG}?.innerText ?? "")`, 5000);
    await press("Sign out all the same");
    const same = await end();
    ok(J(same) === J([true, ["leave"], false]), "53: …or signs out all the same, by the person's word, what is open let go of first", same);
    await closeTab(p);
  }

  // ---- 54. a browser's name in the list of them
  {
    const p = await newTab("mf-guard");
    const names = await p.ev(`["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"].map((ua) => { Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true }); return m.browserName(); })`);
    ok(J(names) === J(["Safari on iOS", "Safari on macOS", "Chrome on Android"]), "54: a phone's browser is called by what it runs on", names);
    await closeTab(p);
  }

  // ---- 62. more files in Cloud than this browser, or one folder of it, may hold: those there is no room for are only in Cloud,
  // said so, and the rest goes on; they come once there is room
  {
    // (more than the account's other files beside each other, of which every one has room)
    await a.ev(`Promise.all(Array.from({ length: 152 }, (_, x) => put("/full-62/" + x + ".txt", "62 " + x)))`); await trySend(a);
    const p = await newTab("mf-62");
    const limits = await p.ev(`(() => { const l = { ...ws.limits }; ws.limits.maxFolderEntries = 150; return l; })()`);
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-62" }))`);
    await quiet(p.until(`mf.view.noRoom?.length > 0 && settled()`, 30000));
    const list = `ls().then((l) => l.filter((x) => x.startsWith("/full-62/")).length)`;
    const v = await p.ev(`({ state: mf.view.state, line: mf.view.line, noRoom: mf.view.noRoom, unread: mf.view.unread })`), here = await p.ev(list);
    ok(limits.maxFolderEntries === 10000 && limits.maxEntries === 100000 && here === 150 && v.noRoom?.filter((x) => x.startsWith("full-62/")).length === 2 && v.noRoom.length === 2 && !v.unread?.some((x) => x.startsWith("full-62/")) && v.state === "saved" && /files are only in Cloud: this browser, or a folder in it, holds as many files as it can\. Nothing was lost/.test(v.line), "62: a folder of 152 where 150 have room: 150 are here, two are said to be only in Cloud", { v, here });
    await p.ev(`put("/beside-62.txt", "made beside it")`); await trySend(p); await trySend(a);
    ok((await a.ev(`get("/beside-62.txt")`)) === "made beside it" && (await a.ev(list)) === 152, "62: …a file made here goes up all the same, and nothing is taken for deleted");
    await p.ev(`ws.limits.maxFolderEntries = 10000`); await trySend(p);
    ok((await p.ev(list)) === 152 && !(await p.ev(`mf.view.noRoom`)), "62: …and they come once there is room", await p.ev(`mf.view`));
    // (in all)
    await p.ev(`ws.entryCount().then((n) => { ws.limits.maxEntries = n + 2; })`);
    await a.ev(`Promise.all([1, 2, 3, 4].map((x) => put("/all-62/" + x + ".txt", "62 all " + x)))`); await trySend(a);
    await quiet(p.until(`mf.view.noRoom?.length === 3 && settled()`, 30000));
    ok((await p.ev(`mf.view.noRoom?.length`)) === 3 && (await p.ev(`ls().then((l) => l.filter((x) => x.startsWith("/all-62/")).length)`)) === 1, "62: …as many as this browser may hold: a folder and one file had room", await p.ev(`mf.view`));
    await p.ev(`ws.limits.maxEntries = 100000`); await trySend(p);
    ok((await p.ev(`ls().then((l) => l.filter((x) => x.startsWith("/all-62/")).length)`)) === 4, "62: …the rest once there is room");
    // (full to the last place, and nothing was deleted here yet, so Trash isn't there: a deletion from elsewhere still comes,
    // and so what was changed here goes)
    const trash = `ws.stat("/Trash").then((e) => !!e)`, none = await p.ev(trash);
    await p.ev(`ws.entryCount().then((n) => { ws.limits.maxEntries = n; })`);
    await a.ev(`ws.remove("/all-62/1.txt")`); await trySend(a);
    await p.ev(`put("/beside-62.txt", "edited while full")`); await trySend(p); await trySend(a);
    ok(!none && (await p.ev(trash)) && (await p.ev(`get("/all-62/1.txt")`)) === null && (await p.ev(`mf.view.state`)) === "saved" && (await a.ev(`get("/beside-62.txt")`)) === "edited while full", "62: full, and one deleted elsewhere: it goes to Trash here, and a change made here goes up", await p.ev(`mf.view`));
    await p.ev(`ws.limits.maxEntries = 100000`);
    // (Trash has a place at the top: one more file there has none, and isn't asked for again and again)
    await p.ev(`ws.list("/").then((l) => { ws.limits.maxFolderEntries = l.length + 1; window.made62 = 0; const f = ws.create; ws.create = function (...x) { made62++; return f.apply(this, x); }; })`);
    await a.ev(`put("/top-62.txt", "at the top")`); await trySend(a); await trySend(p); await trySend(p);
    ok(J(await p.ev(`mf.view.noRoom`)) === J(["top-62.txt"]) && (await p.ev(`made62`)) === 0, "62: a file at the top, where Trash has the last place: only in Cloud, and not tried", await p.ev(`[mf.view, made62]`));
    await p.ev(`ws.limits.maxFolderEntries = 10000`); await trySend(p);
    ok((await p.ev(`get("/top-62.txt")`)) === "at the top", "62: …and it comes once there is room");
    // (a board larger than one may be here: that's no want of room, and it isn't tried again and again)
    await p.ev(`(ws.limits.maxBoardBytes = 20, made62 = 0, true)`);
    await a.ev(`board("/large-62.board.json", ["an idea"])`); await trySend(a); await trySend(p); await trySend(p);
    const large = await p.ev(`[mf.view.state, mf.view.unread?.includes("large-62.board.json"), !!mf.view.noRoom, made62]`);
    ok(J(large) === J(["saved", true, false, 1]), "62: a board larger than one may be here: said to be only in Cloud, tried once", large);
    await a.ev(`ws.remove("/large-62.board.json")`); await trySend(a); await trySend(p);
    await p.ev(`(ws.limits.maxBoardBytes = 64 * 2 ** 20, true)`);
    // (a file in the place of a folder. Trash has room for what goes)
    await p.ev(`ws.emptyTrash()`);
    await a.ev(`Promise.all([put("/swap-62/sub/x.txt", "x"), put("/swap-62/b.txt", "b"), put("/swap-62/c.txt", "c")])`); await trySend(a); await trySend(p);
    await p.ev(`ws.limits.maxFolderEntries = 3`);
    await a.ev(`ws.remove("/swap-62/sub").then(() => put("/swap-62/sub", "a file now"))`); await trySend(a); await trySend(p);
    ok((await p.ev(`get("/swap-62/sub")`)) === "a file now" && !(await p.ev(`mf.view.noRoom`)), "62: a full folder, one in it now a file: it is one here too", await p.ev(`mf.view`));
    await p.ev(`ws.limits.maxFolderEntries = 10000`);
    await closeTab(p);
  }

  // ---- 63. the record of what was agreed, in the browser's own IndexedDB: a row a file; one of before, in localStorage, is dropped
  {
    await a.ev(`Promise.all([1, 2, 3].map((x) => put("/rec-63/" + x + ".txt", "63 " + x)))`); await trySend(a);
    const raw = `(async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-my-files-record"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const all = (s, f, q) => new Promise((ok) => { const r = db.transaction(s).objectStore(s)[f](q); r.onsuccess = () => ok(r.result); });
      // (this folder's: the other tabs' have theirs beside it)
      const key = (await all("meta", "getAllKeys")).find((k) => k.includes('"dev-63"')), range = IDBKeyRange.bound([key], [key, []]);
      const files = await all("files", "getAllKeys", range), shas = await all("files", "getAll", range), meta = await all("meta", "get", key);
      db.close();
      return { key, old: localStorage.getItem(key), files: Object.fromEntries(files.map((k, i) => [k[1], shas[i]])), base: meta?.base ?? null };
    })()`;
    let p = await newTab("mf-63");
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-63" }))`); await trySend(p);
    const r = await p.ev(raw), listed = await p.ev(`ls()`);
    ok(!r.old && ["1", "2", "3"].every((x) => /^[0-9a-f]{64}$/.test(r.files["rec-63/" + x + ".txt"] ?? "")) && Object.keys(r.files).length === listed.length && r.base.generation === await p.ev(`head()`), "63: what was agreed is in IndexedDB, a row a file, and nothing of it in localStorage", { old: r.old, n: Object.keys(r.files).length, listed: listed.length, base: r.base });
    await closeTab(p);
    // (as a build of before left it: all of it in localStorage. A file is changed here before the new build opens, and one removed in Cloud)
    p = await newTab("mf-63");
    const old = JSON.stringify({ ...r.base, files: r.files });
    await p.ev(`(async () => { localStorage.setItem(${J(r.key)}, ${J(old)}); await new Promise((ok, no) => { const q = indexedDB.open("sagebrush-my-files-record"); q.onerror = no; q.onsuccess = () => { const t = q.result.transaction(["meta", "files"], "readwrite"); t.objectStore("meta").delete(${J(r.key)}); t.objectStore("files").delete(IDBKeyRange.bound([${J(r.key)}], [${J(r.key)}, []])); t.oncomplete = () => { q.result.close(); ok(); }; }; }); await put("/rec-63/1.txt", "63 1, changed here"); return true; })()`);
    await a.ev(`ws.remove("/rec-63/2.txt").then(() => true)`); await trySend(a);
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-63" }))`); await trySend(p); await trySend(a);
    const s = await p.ev(raw), left = `ls().then((l) => l.filter((x) => x.startsWith("/rec-63/")))`, both = [await p.ev(left), await a.ev(left)], texts = [await a.ev(`get("/rec-63/1.txt")`), await a.ev(`get("/rec-63/1 (conflict, dev-63).txt")`)];
    const all63 = ["/rec-63/1 (conflict, dev-63).txt:file", "/rec-63/1.txt:file", "/rec-63/2.txt:file", "/rec-63/3.txt:file"];
    ok(!s.old && Object.keys(s.files).filter((x) => x.startsWith("rec-63/")).length === 4 && both.every((l) => J([...l].sort()) === J([...all63].sort())) && J(texts) === J(["63 1", "63 1, changed here"]), "63: a record of before is dropped: contents are compared, of a file that differs both are kept, and nothing is lost", { texts, both, files: Object.keys(s.files).length, old: s.old?.slice(0, 90) });
    // (a second tab: it knows at once what the first one agreed)
    const q = await newTab("mf-63");
    await q.ev(`boot({ device: "dev-63" })`);
    await quiet(q.until(`view().state === "saved" && view().pending === 0`, 20000));
    await p.ev(`put("/rec-63/new.txt", "from the first tab")`); await trySend(p);
    await quiet(q.until(`view().state === "saved" && view().pending === 0`, 5000));
    ok((await q.ev(`view()`)).pending === 0 && (await q.ev(`baseGen()`)) === (await p.ev(`baseGen()`)), "63: …and another tab goes by the same record", await q.ev(`view()`));
    await closeTab(q); await closeTab(p);
  }

  // ---- 65. the volume's index, kept in the browser: a page opened again asks Cloud only for what is new of it; and it goes with
  // this browser's copies
  {
    const count = `performance.setResourceTimingBufferSize(5000); window.asked = () => performance.getEntriesByType("resource").filter((e) => /\\/index\\/[0-9a-f]{64}/.test(e.name)).length`;
    const kept = `(async () => { const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-my-files-index"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); const l = await new Promise((ok) => { const r = db.transaction("parts").objectStore("parts").getAllKeys(); r.onsuccess = () => ok(r.result); }); db.close(); return l.length; })()`;
    const boot = `(giveKey(${J(PASS)}), boot({ device: "dev-65" }))`;
    let p = await newTab("mf-65", count);
    await p.ev(boot); await trySend(p); await new Promise((r) => setTimeout(r, 500));
    const there = await p.ev(kept);
    await closeTab(p);
    p = await newTab("mf-65", count);
    await p.ev(boot); await trySend(p);
    const again = await p.ev(`asked()`);
    // (without the other tab of this browser: what that one has asked Cloud for first is kept here for this one too)
    await offline(b, true); await b.until(`navigator.onLine === false`);
    // (contents that Cloud never had: of those it has, no index is new)
    await a.ev(`put("/index-65.txt", "new in 65")`); await trySend(a); await trySend(p);
    const one = await p.ev(`asked()`), came = await p.ev(`get("/index-65.txt")`);
    await offline(b, false); await b.until(`navigator.onLine === true`);
    ok(there > 1 && again === 0 && one >= 1 && one <= 2 && came === "new in 65", "65: the index is kept here: a page opened again asks for none of it, and then for what is new", { there, again, one, came });
    // (a tab that stops syncing while it still writes some of it: another tab takes over once that is done, not before)
    const q = await newTab("mf-65", count);
    await q.ev(boot); await q.ev(`sleep(500)`);
    const second = await q.ev(`(window.t65 = setInterval(() => { if (view().holder) { window.held65 = Date.now(); clearInterval(t65); } }, 5), view().holder)`);
    const wrote = await p.ev(`(async () => { const { index } = mf; let at = 0; index.last = index.last.then(() => sleep(1500)).then(() => { at = Date.now(); }); mf.stop(); await index.last; return at; })()`);
    await quiet(q.until(`!!window.held65`, 20000));
    const took = await q.ev(`window.held65 ?? null`);
    ok(!second && wrote > 0 && took >= wrote, "65: …another tab syncs only once this one writes no more of it", { second, wrote, took });
    await closeTab(p); p = q;
    const gone = await p.ev(`mf.clear({ read: true, hold: true }).then((r) => r.done)`), left = await p.ev(kept);
    ok(gone && left === 0, "65: …and goes when this browser's copies are deleted", { gone, left });
    await closeTab(p);
  }

  // ---- 64. the account's room in Cloud is used up, or nearly: said, and it goes on by itself once there is some
  {
    const p = await newTab("mf-64");
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-64" }))`); await trySend(p);
    await p.ev(`(() => { const f = window.fetch; window.room = null; window.fetch = async (u, o) => {
      if (!/\\/pushes$/.test(String(u?.url ?? u)) || !window.room) return f(u, o);
      if (window.room === "none" || window.room === "never") return new Response(JSON.stringify({ error: { code: "full", message: "no", full: { what: "stored", used: 50e9, max: window.room === "none" ? 50e9 : 0 } } }), { status: 507 });
      const r = await f(u, o);
      return new Response(JSON.stringify({ ...(await r.json()), stored: 43e9, stored_max: 50e9 }), { status: r.status });
    }; })()`);
    await p.ev(`(window.room = "none", put("/full-64.txt", "waits"))`);
    await quiet(p.until(`view().state === "error"`, 20000));
    const v = await p.ev(`view()`);
    ok(v.state === "error" && v.pending === 1 && /the 50 GB this account has in Cloud are used up: what changes here stays here\. Nothing was lost/.test(v.line) && /1 change waiting to sync/.test(v.line) && !/couldn't sync/.test(v.line), "64: no room in Cloud: said, with what waits", v);
    await p.ev(`(window.room = "never", put("/full-64.txt", "waits"))`); await quiet(p.ev(`mf.flush()`)); await quiet(p.until(`/no room in Cloud now/.test(view().line)`, 20000));
    const x = await p.ev(`view()`);
    ok(x.state === "error" && x.pending === 1 && /this account has no room in Cloud now: what is there stays, to open, download or delete, and what changes here stays here\. Nothing was lost/.test(x.line), "64: …and an account with none at all is told so", x);
    await p.ev(`(window.room = "some", true)`); await trySend(p); await trySend(a);
    const w = await p.ev(`view()`);
    ok(w.state === "saved" && w.pending === 0 && /saved · Cloud is 86 % full/.test(w.line) && (await a.ev(`get("/full-64.txt")`)) === "waits", "64: …with room again it goes up; and nearly full is said", w);
    await closeTab(p);
  }

  // ---- 55. what is deleted here, and when: only the account's files, as they were looked at, that Cloud has with these
  // bytes, and only once no sync runs in any tab
  {
    let p = await devices[1].tab(); await open(p, origins[1].origin + "/");
    const start = `open_("mf-n").then(() => (giveKey(${J(PASS)}), m.MY_FILES.readMs = 1e9, boot({ device: "dev-n" })))`;
    await p.ev(`open_("mf-n").then(() => put("/l55/held.txt", "was here before"))`);
    await p.ev(start); await trySend(p);
    await p.ev(`window.sha = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("")`);
    await p.ev(`Promise.all([put("/l55/sent.txt", "sent"), put("/l55/typed.txt", "one")])`); await trySend(p);
    const wiped = await p.ev(`(async () => {
      const f = ws.remove; ws.remove = async function (path, ...x) { if (path === "/l55/typed.txt") { ws.remove = f; await put(path, "typed just then"); } return f.call(this, path, ...x); };
      const n = await mf.copy.wipe(new Map([["l55/held.txt", await sha("was here before")], ["l55/sent.txt", await sha("sent")], ["l55/typed.txt", await sha("one")]]));
      ws.remove = f;
      return [n, await get("/l55/held.txt"), await get("/l55/sent.txt"), await get("/l55/typed.txt"), await mf.heldFiles()];
    })()`);
    ok(J(wiped) === J([1, "was here before", null, "typed just then", ["/l55/held.txt"]]), "55: one that isn't My files' stays, and so does one changed just as it's deleted", wiped);
    // (read back: Cloud has another version by now, or this browser does)
    const ipynb = (code) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3" } }, cells: [{ cell_type: "code", id: "c-one", metadata: {}, execution_count: null, outputs: [], source: [code] }] }, null, 3);
    await trySend(p); await trySend(a);
    await a.ev(`tool(${J(PASS)}).then(async (t) => { window.t = t; await t.sync(); t.put("l55/doc.ipynb", ${J(ipynb("x = 1"))}); return (await t.sync()).state; })`);
    await p.ev(`Promise.all(["same", "theirs", "mine"].map((n) => put("/l55/" + n + ".txt", n + " one")))`); await trySend(p); await trySend(a);
    const back = `(mf.read.forget(), mf.read.check().then(() => mf.read.files()).then((f) => [...f.keys()].filter((x) => /^l55\\/(same|theirs|mine|doc)/.test(x)).sort()))`;
    const all = await p.ev(back), pairs = `Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-myfiles-aliases:")).map((k) => [k, localStorage.getItem(k)])`, was = await p.ev(pairs);
    await p.ev(`(mf.sync.sync = async () => mf.sync.state, true)`);
    await a.ev(`put("/l55/theirs.txt", "theirs two")`); await trySend(a);
    await a.ev(`t.sync().then(() => (t.put("l55/doc.ipynb", ${J(ipynb("x = 2"))}), t.sync())).then((s) => s.state)`);
    await p.ev(`put("/l55/mine.txt", "mine two")`);
    // (the other workspaces of this browser pull the document too, and here they share the page's storage: this one's is as
    //  it left it)
    await trySend(b);
    await p.ev(`(${J(was)}.forEach(([k, v]) => localStorage.setItem(k, v)), true)`);
    const some = await p.ev(back);
    ok(J([all, some]) === J([["l55/doc.ipynb", "l55/mine.txt", "l55/same.txt", "l55/theirs.txt"], ["l55/same.txt"]]), "55: read back from Cloud: not one that has other bytes there by now, a document neither, nor one changed here since", { all, some });
    await p.ev(`(delete mf.sync.sync, true)`); await trySend(p); await trySend(a);
    // (a sync in the middle of writing what it pulled)
    // (held from before it's there: p hears of it by itself)
    await p.ev(`mf.read.check()`);
    await p.ev(`(() => { const f = mf.sync.files, w = f.write; f.write = async function (...x) { if (x[0] === "l55/slow.txt") { window.writing = true; await new Promise((r) => (window.goOn = r)); } return w.apply(this, x); }; return true; })()`);
    await a.ev(`put("/l55/slow.txt", "slow")`); await trySend(a);
    await p.ev(`(void mf.sync.sync(), true)`);
    await p.until(`window.writing === true`, 20000);
    const midway = await p.ev(`(window.cl = mf.clear({ hold: true }).then((r) => (window.ended = r)), sleep(2500).then(async () => [!!window.ended, await get("/l55/same.txt")]))`);
    await p.ev(`(goOn(), true)`);
    const after = await p.ev(`cl.then(async (r) => [r.done, await get("/l55/same.txt"), await get("/l55/slow.txt")])`);
    ok(J([midway, after]) === J([[false, "same one"], [true, null, null]]), "55: while a sync runs nothing is deleted yet; once it has ended, what it brought is too", { midway, after });
    await p.send("Page.close").catch(() => {});
    // (what a pull brought, and then nothing could be sent: known after a reload all the same)
    p = await devices[1].tab(); await open(p, origins[1].origin + "/"); await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`put("/l55/outgoing.txt", "not sent")`);
    await a.ev(`put("/l55/incoming.txt", "came")`); await trySend(a);
    origins[1].refuse((method, url) => /\/commit$/.test(url));
    await offline(p, false);
    await quiet(p.until(`get("/l55/incoming.txt").then((t) => t === "came" && view().state === "error")`, 20000));
    const refused = await p.ev(`view().state`);
    await p.send("Page.close").catch(() => {});
    p = await devices[1].tab(); await open(p, origins[1].origin + "/"); await p.ev(start);
    const kept55 = await p.ev(`mf.clear({ hold: true }).then(async (r) => [r.done, await get("/l55/incoming.txt"), await get("/l55/outgoing.txt")])`);
    ok(refused === "error" && J(kept55) === J([true, null, "not sent"]), "55: a pull, then an upload that's refused, and a reload: what the pull brought is deleted, what wasn't sent stays", { refused, kept55 });
    origins[1].refuse(null);
    await p.send("Page.close").catch(() => {});
    // (another tab deletes while this one writes the last file of a pull)
    p = await devices[1].tab(); await open(p, origins[1].origin + "/"); await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    const o55 = await devices[1].tab(); await open(o55, origins[1].origin + "/"); await o55.ev(start);
    await p.ev(`(() => { const f = mf.sync.files, w = f.write; f.write = async function (...x) { if (x[0] === "l55/last.txt") { window.writing = true; await new Promise((r) => (window.goOn = r)); } return w.apply(this, x); }; return true; })()`);
    await a.ev(`put("/l55/last.txt", "the last one")`); await trySend(a);
    await p.ev(`(void mf.sync.sync(), true)`);
    await p.until(`window.writing === true`, 20000);
    await o55.ev(`(m.MY_FILES.aloneMs = 15000, window.cl = mf.clear({ hold: true }), true)`);
    await new Promise((r) => setTimeout(r, 1500));
    await p.ev(`(goOn(), true)`);
    const last = await o55.ev(`cl.then(async (r) => [r.done, await get("/l55/last.txt"), await get("/l55/same.txt")])`);
    ok(J(last) === J([true, null, null]), "55: another tab deletes while this one writes the last file it pulled: once that's written it goes too", last);
    for (const t of [p, o55]) await t.send("Page.close").catch(() => {});
    // (a tab that lets go of its files, but goes on syncing)
    p = await devices[1].tab(); await open(p, origins[1].origin + "/"); await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    const q = await devices[1].tab(); await open(q, origins[1].origin + "/"); await q.ev(start);
    await p.ev(`(() => { const f = mf.ch.onmessage; mf.ch.onmessage = (e) => { if (e.data?.t === "clear") window.toldTo = true; else f.call(mf.ch, e); }; return true; })()`);
    const n = `ls().then((l) => l.length)`, n55 = await q.ev(n), on = await q.ev(`(m.MY_FILES.aloneMs = 1500, mf.clear({ hold: true }))`);
    ok((await p.ev(`window.toldTo === true && view().holder`)) && on.done === false && on.wiped === 0 && (await q.ev(n)) === n55, "55: another tab doesn't end its sync in time: nothing is deleted", on);
    for (const t of [p, q]) await t.send("Page.close").catch(() => {});
  }

  // ---- 56. this browser's keys (my-files-keys.ts): two looks at once, and a change of keys that wants a sign-in
  {
    const p = await devices[1].tab(); await open(p, origins[1].origin + "/");
    const r = await p.ev(`(async () => {
      await open_("mf-keys-56"); await signAs(${J(A)});
      const D = {}, answers = [], out = {}, chunk = (load, more = {}) => async () => ({ DeviceKeys: { load, standing: async () => "exists" }, ...more });
      const keys = new m.DriveKeys({ account: ${J(A)}, core, client: new m.CloudClient(""), chunk: chunk(() => new Promise((r) => answers.push(r))) });
      const one = keys.need(), two = keys.need();
      while (answers.length < 2) await sleep(10);
      answers[1](D); const later = await two;
      answers[0](null); out.looks = [later, await one, keys.current === D];
      const client = Object.assign(new m.CloudClient(""), { ownVolume: async () => null, createVolume: async () => ({ vid: "v" }) });
      const wants = new m.DriveKeys({ account: ${J(A)}, core: { newVolume: async () => ({ config: new Uint8Array(1), key: new Uint8Array(1) }) }, client, chunk: chunk(async () => D, { VolumeKeys: class { async store() { throw Object.assign(new Error("sign in again"), { code: "fresh_auth_required" }); } } }) });
      window.mf = new m.MyFiles({ ws, account: ${J(A)}, core, client, device: "dev-o", keys: wants });
      await mf.start().catch((e) => (out.threw = String(e)));
      // (the keys found open it once more, by themselves)
      for (let i = 0; i < 100 && !mf.view.need && mf.view.state !== "error"; i++) await sleep(100);
      out.asks = [mf.view.state, mf.view.need ?? null, mf.view.line];
      mf.stop();
      return out;
    })()`);
    ok(J(r.looks) === J([null, null, true]), "56: two looks at this browser's keys at once, the first answered last: what the later one found stands", r);
    ok(J(r.asks) === J(["locked", "sign_in", "not syncing yet: confirm that it's you"]) && !r.threw, "56: the first key wants a recent sign-in: that is asked for, not said as an error", r);
    await p.send("Page.close").catch(() => {});
  }

  // ---- 39. a workspace sync already running in another tab when this browser is bound
  {
    const p = await newTab("mf-old");
    const n = (P, store) => P.ev(`new Promise((r) => { const q = ws.ws.transaction(${J(store)}).objectStore(${J(store)}).count(); q.onsuccess = () => r(q.result); })`);
    const lease = (P) => P.ev(`new Promise((r) => { const q = ws.ws.transaction("meta").objectStore("meta").get("sync:current"); q.onsuccess = () => r(q.result); })`);
    await p.ev(`(async () => {
      const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device;
      const fake = async (url) => { const u = new URL(url, location.href).pathname; return u === "/api/share/me" ? new Response(JSON.stringify({ account_id: ${J(A)} }), { status: 200 }) : u === "/api/sync/v1/e2e/chain" ? new Response("{}", { status: 404 }) : new Response("{}", { status: 503 }); };
      await new Promise((res, rej) => { const tx = ws.ws.transaction("meta", "readwrite"), s = tx.objectStore("meta"); s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO, "sync:proto"); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      window.old = m.SyncOwner.of(ws, { origin: location.origin, fetch: fake, e2eStart: syncKeys }).start();
      return true;
    })()`);
    await p.until(`!!old.client`, 10000);
    await p.ev(`put("/old-39.txt", "before My files")`);
    const before = { pins: await n(p, "pins"), pending: await n(p, "pending"), reconciles: await p.ev(`old.stats.reconciles`) };
    const q = await newTab("mf-old");
    await q.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-l" }))`);
    ok((await q.ev(`view().state`)) === "other-sync" && !(await q.ev(`m.readMyFiles(ws)`)) && (await p.ev(`!!old.client`)) && !(await lease(p)).off, "39: a workspace sync running here: this browser isn't made My files' copy by itself, and the sync goes on", await q.ev(`view()`));
    await q.ev(`mf.lookOther().then((x) => mf.useHere(x))`);
    await quiet(p.until(`!old.client && old.own.reason === m.MY_FILES_REASON`, 5000));
    ok(before.pins === 1 && !(await p.ev(`!!old.client`)) && (await p.ev(`old.own.reason === m.MY_FILES_REASON`)), "39: …the person says so: the workspace sync running in one tab when another makes this browser My files' copy: it stops by itself", { before, own: await p.ev(`old.own`) });
    await quiet(p.until(`new Promise((r) => { const q = ws.ws.transaction("pins").objectStore("pins").count(); q.onsuccess = () => r(q.result === 0); })`, 10000));
    const pending = await n(p, "pending");
    await p.ev(`put("/new-39.txt", "one").then(() => put("/new-39.txt", "two")).then(() => put("/new-39.txt", "three")).then(() => put("/new-39.txt", "four"))`);
    await trySend(q); await a.ev(`mf.flush()`);
    const after = { pins: await n(p, "pins"), pending: await n(p, "pending"), lease: await lease(p) };
    ok(after.pins === 0 && after.pending === pending && after.lease.off === true && (await a.ev(`get("/new-39.txt")`)) === "four", "39: …what it kept is let go, and a file made and edited three times leaves nothing with it, while My files sends it", { before, pending, after });
    const again = await p.ev(`m.switchToIf(ws, ${J("0".repeat(64))} + ":1:" + ws.device).catch((e) => String(e))`);
    ok(again === null && (await lease(p)).off === true, "39: …nor can it be turned on again here", { again, lease: await lease(p) });
    // (a browser bound before, whose old lease is still on: ended at the next start)
    await p.ev(`new Promise((res, rej) => { const tx = ws.ws.transaction("meta", "readwrite"), s = tx.objectStore("meta"); s.put({ ns: ${J("0".repeat(64))} + ":1:" + ws.device, gen: 9 }, "sync:current"); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); })`);
    await p.ev(`(old.destroy(), boot({ device: "dev-l" }))`);
    ok((await lease(p)).off === true, "39: …and a browser bound before, its old lease still on: ended as My files starts", await lease(p));
    await closeTab(p); await closeTab(q);
  }

  // ---- 40. no feed, the tab that syncs hidden, another one visible
  {
    const as = (state) => `(Object.defineProperty(document, "visibilityState", { configurable: true, get: () => ${J(state)} }), m.CloudClient.prototype.feed = async () => { throw new Error("blocked"); }, true)`;
    const p = await newTab("mf-seen", as("hidden"));
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-v" }))`);
    await trySend(p);
    const q = await newTab("mf-seen", as("visible"));
    await q.ev(`boot({ device: "dev-v" })`);
    await quiet(q.until(`view().state === "saved"`, 10000));
    ok((await p.ev(`view().holder`)) && !(await q.ev(`view().holder`)), "40: (two tabs, the one that syncs hidden)");
    await p.ev(`sleep(3000)`); // (what it still had to do is done: a browser runs a hidden page's timers once a second)
    await a.ev(`put("/elsewhere-40.txt", "made on another device")`); await send(a);
    await quiet(q.until(`get("/elsewhere-40.txt")`, 15000));
    ok((await q.ev(`get("/elsewhere-40.txt")`)) === "made on another device", "40: the feed blocked, a change from another device: it comes, for the visible tab asks", { p: await p.ev(`view()`), q: await q.ev(`view()`) });
    // (none visible: nothing is asked of Cloud)
    await q.ev(as("hidden"));
    await p.ev(`sleep(2500)`);
    const asked = await p.ev(`(async () => { const n = requests; await sleep(5000); return requests - n; })()`);
    ok(asked === 0, "40: …both hidden: nothing is asked of Cloud", asked);
    await closeTab(p); await closeTab(q);
  }

  // ---- 62. a folder renamed or deleted in one browser, in the other: one folder there too, in Trash as here, and none left empty
  {
    const g = await devices[1].tab(); await open(g, origins[1].origin + "/");
    await g.ev(`open_("mf-w").then(() => (giveKey(${J(PASS)}), boot({ device: "dev-w" })))`); await trySend(g);
    await a.ev(`(async () => { await put("/w62/x.txt", "x"); await nb("/w62/in/n.ipynb", ["1 + 1"]); await put("/w62/in/z.txt", "z"); })()`); await trySend(a); await trySend(g);
    const at62 = (P) => P.ev(`(async () => ({ here: (await ws.list("/", { recursive: true })).filter((e) => /^\\/w62/.test(e.path)).map((e) => e.path + (e.kind === "folder" ? "/" : "")).sort(), trash: (await ws.list("/Trash")).filter((e) => /^\\/w62/.test(e.trashed?.from ?? "")).map((e) => e.trashed.from + (e.kind === "folder" ? "/" : "")).sort() }))()`);
    const under = (d) => [d + "/", d + "/in/", d + "/in/n.ipynb", d + "/in/z.txt", d + "/x.txt"], was62 = await at62(g);
    await a.ev(`ws.rename("/w62", "/w62b").then(() => true)`); await trySend(a); await trySend(g);
    const named = await at62(g);
    ok(J(was62) === J({ here: under("/w62"), trash: [] }) && J(named) === J({ here: under("/w62b"), trash: ["/w62/"] }), "62: a folder renamed in one browser: in the other under its new name alone, the old one whole in Trash", { was62, named });
    await a.ev(`ws.remove("/w62b").then(() => true)`); await trySend(a); await trySend(g);
    const gone62 = await at62(g);
    ok(J(gone62) === J({ here: [], trash: ["/w62/", "/w62b/"] }), "62: …deleted there: in Trash here as one folder, as there", gone62);
    await g.ev(`ws.list("/Trash").then((l) => ws.restore(l.find((e) => e.trashed?.from === "/w62b").path)).then(() => true)`); await trySend(g); await trySend(a);
    const back62 = [await at62(g), await at62(a)];
    ok(back62.every((x) => J(x.here) === J(under("/w62b"))) && (await a.ev(`get("/w62b/in/n.ipynb")`))?.cells?.join() === "1 + 1" && (await a.ev(`get("/w62b/x.txt")`)) === "x", "62: …put back here: there again too, with all that was in it", back62);
    // (a file typed in as the folder goes, and a file somebody made in it here: both stay, with their folder)
    // (made while it hasn't heard of the other name: it may sync by itself)
    await offline(g, true); await g.until(`navigator.onLine === false`);
    await a.ev(`ws.rename("/w62b", "/w62c").then(() => true)`); await trySend(a);
    await g.ev(`put("/w62b/mine.txt", "made here").then(() => true)`);
    await offline(g, false); await g.until(`navigator.onLine === true`); await trySend(g); await trySend(a);
    const kept62 = [await at62(g), await at62(a)];
    ok(kept62.every((x) => J(x.here) === J(["/w62b/", "/w62b/mine.txt", ...under("/w62c")].sort())), "62: …renamed there as a file is made in it here: that file stays, the others are at the new name", kept62);
    await a.ev(`Promise.all([ws.remove("/w62b"), ws.remove("/w62c")]).then(() => true)`); await trySend(a); await trySend(g);
    // (an empty folder somebody made in it here isn't the other browser's to delete)
    await a.ev(`put("/w62d/x.txt", "x").then(() => true)`); await trySend(a); await trySend(g);
    await g.ev(`ws.mkdir("/w62d/mine/more", { parents: true }).then(() => true)`);
    await a.ev(`ws.rename("/w62d", "/w62e").then(() => true)`); await trySend(a); await trySend(g);
    const empty62 = await at62(g);
    ok(J(empty62.here) === J(["/w62d/", "/w62d/mine/", "/w62d/mine/more/", "/w62e/", "/w62e/x.txt"]) && empty62.trash.includes("/w62d/x.txt"), "62: …an empty folder made in it here: that one stays where it is", empty62);
    // (what Trash can't take whole goes file by file, and the sync goes on: one too deep there, one whose name with " (2)" is too long)
    const deep = "/w62f" + "/d".repeat(30), long = "/w62" + "l".repeat(251);
    await a.ev(`(async () => { await put(${J(deep + "/x.txt")}, "x"); await put(${J(long + "/x.txt")}, "1"); })()`); await trySend(a); await trySend(g);
    await a.ev(`ws.remove(${J(long)}).then(() => ws.rename("/w62f", "/w62j")).then(() => true)`); await trySend(a); await trySend(g);
    await a.ev(`(async () => { await put(${J(long + "/x.txt")}, "2"); await put("/w62g.txt", "after"); })()`); await trySend(a); await trySend(g);
    await a.ev(`ws.remove(${J(long + "/x.txt")}).then(() => put("/w62g.txt", "after that")).then(() => true)`); await trySend(a); await trySend(g);
    const hard = await at62(g), after62 = await g.ev(`get("/w62g.txt")`);
    ok(hard.here.includes("/w62j" + "/d".repeat(30) + "/x.txt") && !hard.here.includes(deep + "/x.txt") && !hard.here.includes(long + "/x.txt") && hard.trash.includes(deep + "/x.txt") && hard.trash.includes(long + "/") && hard.trash.includes(long + "/x.txt") && after62 === "after that", "62: …a folder Trash can't take whole: its files go one by one, and the syncs after it are done", { after62, here: hard.here.map((x) => x.slice(0, 12) + "…" + x.slice(-12)), trash: hard.trash.map((x) => x.slice(0, 12) + "…" + x.slice(-12)) });
    // (a file made at the folder's own name: the folder is one thing in Trash all the same, and put back as one)
    await a.ev(`(async () => { await put("/w62k/x.txt", "x"); await put("/w62k/in/y.txt", "y"); })()`); await trySend(a); await trySend(g);
    await a.ev(`ws.remove("/w62k").then(() => put("/w62k", "a file now")).then(() => true)`); await trySend(a); await trySend(g);
    const way62 = await at62(g), file62 = await g.ev(`get("/w62k")`);
    await g.ev(`ws.list("/Trash").then((l) => ws.restore(l.find((e) => e.trashed?.from === "/w62k" && e.kind === "folder").path)).then(() => true)`);
    const put62 = (await at62(g)).here.filter((p) => p.startsWith("/w62k"));
    ok(file62 === "a file now" && way62.trash.includes("/w62k/") && !way62.trash.some((p) => p.startsWith("/w62k/") && p !== "/w62k/") && J(put62) === J(["/w62k", "/w62k (2)/", "/w62k (2)/in/", "/w62k (2)/in/y.txt", "/w62k (2)/x.txt"]), "62: …a file made at its name there: the folder whole in Trash here, and put back with all that was in it", { file62, way62, put62 });
    // (…it can't go whole, for a folder in it that was emptied here, or for its length in Trash: those in it that can do)
    const far = "/w62" + "p".repeat(11), at4 = far + ("/" + "a".repeat(250)).repeat(4) + "/y";
    await a.ev(`(async () => { for (const p of ["/w62n/n/x.txt", "/w62n/s/y.txt", "/w62n/s/z.txt", ${J(far + "/x.txt")}, ${J(at4)}]) await put(p, p.slice(-5)); })()`); await trySend(a); await trySend(g);
    await offline(g, true); await g.until(`navigator.onLine === false`);
    await g.ev(`(async () => { await ws.rename("/w62n/n/x.txt", "/w62o.txt"); await ws.rename(${J(far + "/x.txt")}, "/w62q.txt"); })()`);
    await a.ev(`(async () => { await ws.remove("/w62n"); await ws.rename(${J(far)}, "/w62r"); for (const p of ["/w62n", ${J(far)}]) await put(p, "a file now"); })()`); await trySend(a);
    await offline(g, false); await g.until(`navigator.onLine === true`); await trySend(g); await trySend(a);
    const part62 = await at62(g), state62 = await g.ev(`mf.view.state`), files62 = await g.ev(`Promise.all(["/w62n", ${J(far)}, "/w62o.txt", "/w62q.txt"].map(get))`), bits = part62.trash.filter((p) => p.startsWith("/w62n/") || p.startsWith(far));
    // (put back once the file at that name is out of the way)
    await g.ev(`ws.rename("/w62n", "/w62s").then(() => ws.list("/Trash")).then((l) => ws.restore(l.find((e) => e.trashed?.from === "/w62n/s" && e.kind === "folder").path)).then(() => true)`).catch((e) => console.log("put back:", String(e).slice(0, 300)));
    const put62n = (await at62(g)).here.filter((p) => /[yz]\.txt$/.test(p) && !p.startsWith("/w62k"));
    ok(state62 === "saved" && J(files62) === J(["a file now", "a file now", "x.txt", "x.txt"]) && bits.includes("/w62n/s/") && bits.includes(far + "/" + "a".repeat(250) + "/") && !bits.some((p) => /\/(y|[yz]\.txt)$/.test(p)) && put62n.length === 2, "62: …a file made at the name of one that can't go whole: the folders in it that can do, each put back with all that was in it", { state62, files62, bits: bits.map((x) => x.slice(0, 20) + "…" + x.slice(-8)), put62n });
    // (one beside them that this browser can't read is only in Cloud: the folder stays)
    await a.ev(`put("/w62m/x.txt", "x").then(() => tool(${J(PASS)})).then(async (t) => { await mf.flush(); window.t = t; await t.sync(); t.put("w62m/n.ipynb", "{ not a notebook"); return (await t.sync()).state; })`); await trySend(g);
    const only62 = await g.ev(`mf.view.unread ?? []`);
    await a.ev(`(async () => { await t.sync(); t.del("w62m/x.txt"); await t.sync(); })().then(() => true)`); await trySend(g);
    const lone62 = await at62(g);
    ok(only62?.some((p) => p.endsWith("w62m/n.ipynb")) && lone62.here.includes("/w62m/") && !lone62.here.includes("/w62m/x.txt") && lone62.trash.includes("/w62m/x.txt") && !lone62.trash.includes("/w62m/"), "62: …one beside it that this browser can't read, only in Cloud: the folder stays, its file goes by itself", { only62, here: lone62.here.filter((p) => p.startsWith("/w62m")), trash: lone62.trash.filter((p) => p.startsWith("/w62m")) });
    // (a file written here once the sync has listed it, and one written as the folder goes: kept, with what was written)
    for (const [k, when] of [["h", "stat"], ["i", "remove"]]) {
      await a.ev(`(async () => { await put("/w62${k}/x.txt", "x"); await put("/w62${k}/y.txt", "y"); })()`); await trySend(a); await trySend(g);
      // (there before it is told: it may sync by itself)
      await g.ev(`(() => { const was = ws.${when}; ws.${when} = async function (p, ...x) { if (p === "/w62${k}") { delete ws.${when}; await put("/w62${k}/x.txt", "typed here"); globalThis.typed62 = "${k}"; } return was.call(ws, p, ...x); }; return true; })()`);
      await a.ev(`ws.remove("/w62${k}").then(() => true)`); await trySend(a); await trySend(g);
      const typed = [await g.ev(`get("/w62${k}/x.txt")`), await g.ev("globalThis.typed62"), (await at62(g)).trash.includes(`/w62${k}/`)];
      ok(J(typed) === J(["typed here", k, false]), `62: …a file in it written here ${when === "stat" ? "after the sync has listed it" : "as the folder goes"}: kept as written`, typed);
      await trySend(g); await trySend(a);
    }
    await g.send("Page.close").catch(() => {});
  }

  // ---- 41. paths that leave no room for a conflict copy's name
  {
    const deep = "/" + Array(4).fill("d".repeat(252)).join("/"), wide = "/a." + "x".repeat(250), way = "/way-41", inside = `${way}/${Array(3).fill("d".repeat(252)).join("/")}/${"e".repeat(244)}/n.txt`;
    const p = await newTab("mf-long");
    await p.ev(`put(${J(deep + "/held.txt")}, "held here")`);
    await a.ev(`put(${J(deep + "/held.txt")}, "a's own")`);
    await a.ev(`put(${J(deep + "/away.txt")}, "as agreed")`); await send(a);
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-n" }))`);
    await quiet(p.until(`get("/first-37.txt")`, 20000));
    await quiet(p.until(`view().state === "saved"`, 40000));
    ok((await p.ev(`get(${J(deep + "/held.txt")})`)) === "held here" && /too long to keep both/.test(await p.ev(`view().line`)) && (await p.ev(`get(${J(deep + "/away.txt")})`)) === "as agreed", "41: a held file where Cloud has one, no room for its new name: it stays, said, and the others come", await p.ev(`view()`));
    await offline(a, true); await offline(p, true);
    await a.until(`navigator.onLine === false`); await p.until(`navigator.onLine === false`);
    await a.ev(`Promise.all([put(${J(deep + "/note.txt")}, "a's note"), put(${J(wide)}, "a's wide"), put(${J(way)}, "a file on a")])`);
    await p.ev(`Promise.all([put(${J(deep + "/note.txt")}, "p's note"), put(${J(wide)}, "p's wide"), put(${J(inside)}, "in a folder on p"), put("/other-41.txt", "nothing to do with it")])`);
    await offline(a, false); await trySend(a);
    await offline(p, false);
    await quiet(p.until(`view().tooLong?.length === 3 && view().state !== "syncing"`, 15000).catch(async () => { throw new Error(J(await p.ev(`mf.view`))); }));
    await p.ev(`mf.flush()`); await a.ev(`mf.flush()`);
    const v41 = await p.ev(`({ state: mf.view.state, line: mf.view.line, tooLong: mf.view.tooLong, nameTaken: mf.view.nameTaken, pending: mf.view.pending, message: mf.view.message })`);
    ok((await a.ev(`get("/other-41.txt")`)) === "nothing to do with it" && v41.state !== "error", "41: two versions of a file at a path of 1,021 characters: an unrelated file goes up all the same", v41);
    ok((await p.ev(`get(${J(deep + "/note.txt")})`)) === "p's note" && (await a.ev(`get(${J(deep + "/note.txt")})`)) === "a's note" && J(v41.tooLong) === J([deep + "/held.txt", deep + "/note.txt", way].map((x) => x.slice(1)).sort()) && /not synced, Cloud has another version and the path is too long to keep both/.test(v41.line) && !/something else has the name/.test(v41.line),
      "41: …each device keeps its own, nothing written over, and it's said which aren't synced and why", v41);
    ok((await p.ev(`get(${J(inside)})`)) === "in a folder on p" && (await a.ev(`get(${J(way)})`)) === "a file on a", "41: …also a folder in the way of a file, one of whose files has no room to move with it", v41);
    const wides = await Promise.all([a, p].map((P) => P.ev(`Promise.all([get(${J(wide)}), ls().then((l) => l.filter((x) => x.startsWith("/a.xxx") && x.includes(" (conflict, dev-n):")).length)])`)));
    ok(wides.every(([t, n]) => t === "a's wide" && n === 1) && (await hasText(a, "p's wide")), "41: a name whose ending is too long to keep whole: shortened, both versions on both devices", wides);
    // (told of nothing new, a look doesn't read the file again)
    const reads = `performance.getEntriesByType("resource").filter((e) => /\\/objects\\/data/.test(e.name)).length`;
    const r0 = await p.ev(`(performance.setResourceTimingBufferSize(5000), ${reads})`);
    await p.ev(`ws.remove(${J(way)}).then(() => mf.flush()).then(() => mf.flush())`);
    const r1 = await p.ev(reads);
    await p.ev(`mf.flush().then(() => mf.flush())`);
    ok((await p.ev(`get(${J(way)})`)) === "a file on a" && (await p.ev(reads)) === r1, "41: the folder put in Trash: the file comes in its place; and a look that finds nothing new reads nothing again", { r0, r1, r2: await p.ev(reads) });
    // (never settled here: what has no room for its name goes on waiting)
    const looked = async () => { await p.ev(`mf.flush()`); await quiet(p.until(`view().state !== "syncing"`, 5000)); };
    // (one of another account's making at such a path)
    await p.ev(`signAs(${J(B)}).then(() => put(${J(deep + "/away.txt")}, "someone else's"))`);
    await p.ev(`signAs(${J(A)})`); await unlock(p);
    await p.ev(`mf.flush()`); await a.ev(`mf.flush()`);
    const away41 = { inCloud: await a.ev(`get(${J(deep + "/away.txt")})`), sent: await hasText(a, "someone else's"), here: await p.ev(`get(${J(deep + "/away.txt")})`), view: await p.ev(`view()`) };
    ok(away41.inCloud === "as agreed" && !away41.sent && away41.here === "someone else's" && away41.view.state !== "error", "41: one changed there while another account was signed in: never sent, kept here, the sync goes on", away41);
    // (one Cloud has in a form this browser can't read, with one made here at its path)
    await a.ev(`tool(${J(PASS)}).then(async (t) => { window.t = t; await t.sync(); t.put(${J((deep + "/b.ipynb").slice(1))}, "{ not a notebook"); return (await t.sync()).state; })`);
    await looked();
    await p.ev(`nb(${J(deep + "/b.ipynb")}, ["made here"]).then(() => put("/after-41.txt", "goes up too"))`);
    await looked(); await a.ev(`mf.flush()`);
    ok((await a.ev(`get("/after-41.txt")`)) === "goes up too" && J(await p.ev(`get(${J(deep + "/b.ipynb")})`)) === J({ kind: "notebook", cells: ["made here"] }) && (await a.ev(`t.sync().then(() => t.text(${J((deep + "/b.ipynb").slice(1))}))`)) === "{ not a notebook", "41: …and one Cloud has in a form this browser can't read: both stay where they are, the others sync", await p.ev(`view()`));
    // (renamed: both go)
    await p.ev(`ws.rename(${J(deep + "/note.txt")}, "/note-41.txt").then(() => true)`);
    await looked(); await a.ev(`mf.flush()`);
    ok((await a.ev(`get("/note-41.txt")`)) === "p's note" && (await p.ev(`get(${J(deep + "/note.txt")})`)) === "a's note" && !(await p.ev(`mf.view.tooLong`))?.some((x) => x.endsWith("/note.txt")), "41: the file here renamed: both versions on both devices", await p.ev(`view()`));
    await closeTab(p);
  }

  // ---- 42. another account signed in just as a pulled file is written
  {
    const p = await newTab("mf-pull");
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-q" }))`);
    await trySend(p);
    await p.ev(`(() => { const c0 = ws.create; ws.create = async function (at, ...x) { const r = await c0.call(this, at, ...x); if (at === "/pulled-42.txt") { ws.create = c0; await signAs(${J(B)}); window.came = true; } return r; }; return true; })()`);
    await a.ev(`put("/pulled-42.txt", "from the other device")`); await send(a);
    await quiet(p.until(`window.came === true`, 15000));
    await p.ev(`sleep(600)`);
    await p.ev(`signAs(${J(A)})`); await unlock(p); await trySend(p);
    const held = await p.ev(`mf.heldFiles()`);
    await p.ev(`put("/pulled-42.txt", "edited after")`); await trySend(p); await a.ev(`mf.flush()`);
    ok((await p.ev(`window.came === true`)) && held.length === 0 && (await a.ev(`get("/pulled-42.txt")`)) === "edited after", "42: a file just pulled as another account came in: still this account's, and its edits go up", { held, v: await p.ev(`view()`) });
    await closeTab(p);
  }

  // ---- 43. told of something newer while a look is on its way
  {
    const p = await newTab("mf-told", `(Object.assign(m.MY_FILES, { pullMs: 3600000, pullUpMs: 3600000 }), true)`);
    await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-t" }))`);
    await trySend(p);
    await quiet(p.until(`mf.feed?.up`, 10000));
    // (a look that has read where the volume is, and goes on only when told)
    // (from rest: one asked for while another runs is followed by a second in any case; and the notebooks just pulled are
    //  followed by a look of their own)
    await p.ev(`(async () => { await sleep(500); while (mf.sync.busy || mf.settle || mf.docs) await sleep(20); const c = mf.client, h0 = c.head; c.head = async function (...x) { c.head = h0; const r = await h0.apply(this, x); window.atHead = true; await new Promise((go) => (window.goOn = go)); return r; }; void mf.sync.sync(); return true; })()`);
    await p.until(`window.atHead === true`);
    await a.ev(`put("/told-43.txt", "sent while the other looked")`); await send(a);
    await quiet(p.until(`!!mf.told`, 10000));
    const told = await p.ev(`!!mf.told && mf.sync.busy && !mf.sync.again`);
    await p.ev(`(goOn(), true)`);
    await quiet(p.until(`get("/told-43.txt")`, 10000));
    ok(told && (await p.ev(`get("/told-43.txt")`)) === "sent while the other looked", "43: told of something newer while a look is on its way: looked again", { told, v: await p.ev(`view()`) });

    // ---- 44. an identity another file has
    const taken = await p.ev(`(async () => { await put("/first-44.txt", "the first"); const e = await ws.stat("/first-44.txt"), r = await ws.create("/second-44.txt", { content: enc_("the second"), ident: e.fid }).then(() => "made", (x) => x.code); return { r, second: !!(await ws.stat("/second-44.txt")), first: await get("/first-44.txt") }; })()`.replace("enc_(", "new TextEncoder().encode("));
    ok(J(taken) === J({ r: "storage", second: false, first: "the first" }), "44: a new file with another file's identity: refused, and the other is as it was", taken);
    await closeTab(p);
  }

  // ---- 49. another sync on this browser's files (with the switch off: every file held, as each moment is looked at; on: the
  //      rows after the first ones, 68 to 70, and the page's own suite, test-agents-other-sync.mjs)
  {
    const DB = `m.TAKE_OVER.on = window.takes49 === true; const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device; const change = (store, f) => new Promise((res, rej) => { const tx = ws.ws.transaction(store, "readwrite"); f(tx.objectStore(store)); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); });
      const metaOf = (k) => new Promise((r) => { const q = ws.ws.transaction("meta").objectStore("meta").get(k); q.onsuccess = () => r(q.result ?? null); });
      const yes = async () => mf.useHere(await mf.lookOther());
      const is = async () => ({ v: view(), other: mf.view.other ?? null, bound: !!(await m.readMyFiles(ws)), held: (await m.readMyFiles(ws))?.held?.length ?? null, lease: await metaOf("sync:current") });`;
    const inPage = (P, code) => P.ev(`(async () => { ${DB} ${code} })()`);
    const rows = [
      ["on", `s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO, "sync:proto");`, true, true],
      ["on, of an earlier version", `s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto");`, true, true],
      ["on, from before there was a marker", `s.put({ ns, gen: 1 }, "sync:current");`, true, true],
      ["on as another account", `s.put({ ns: "0".repeat(64) + ":1:" + ws.device, gen: 1 }, "sync:current"); s.put(m.PROTO, "sync:proto");`, true, true],
      ["an earlier version's marker, nothing on", `s.put(m.PROTO_UNSEALED, "sync:proto");`, true, false],
      ["what one leaves, no marker", `s.put(3, "sync:epoch");`, true, false],
      ["not to be read", `s.put({ ns: 5 }, "sync:current"); s.put(m.PROTO, "sync:proto");`, true, false],
      ["turned off earlier", `s.put({ ns, gen: 2, off: true }, "sync:current"); s.put(2, "sync:epoch"); s.put(m.PROTO, "sync:proto");`, false],
      ["an earlier version's, turned off", `s.put({ ns, gen: 2, off: true }, "sync:current"); s.put(2, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto");`, false],
      ["never on", ``, false],
    ];
    let i = 0;
    for (const [what, put, asks, on] of rows) {
      const p = await newTab("mf-49-" + i++);
      const r = await inPage(p, `giveKey(${J(PASS)}); await window.put("/mine.txt", "here before"); await change("meta", (s) => { ${put} }); const before = await metaOf("sync:current"); await boot({ device: "dev-o" }); const first = await is(); if (!first.bound) await yes(); const then = await is(); return { before, first, then, text: await get("/mine.txt") };`);
      const first = asks ? !r.first.bound && r.first.v.state === "other-sync" && r.first.other.on === on && r.first.other.otherAccount === (what === "on as another account") && J(r.first.lease) === J(r.before) : r.first.bound;
      ok(first, `49: ${what}: ${asks ? "not My files' copy, and that sync as it was" : "My files' copy, as any other"}`, r);
      ok(r.then.bound && r.then.held === 1 && r.then.v.state !== "other-sync" && r.then.lease?.off !== undefined === !!r.before && r.text === "here before", `49: …${asks ? "once the person says so, it is" : "and it is"}: the file from before held back, that sync off`, r);
      await closeTab(p);
    }
    // (on: this account's go into My files with the yes; another account's, and what isn't on, stay held)
    for (const [what, put, asks, on] of rows) {
      const p = await newTab("mf-49-" + i++), its = on && what !== "on as another account";
      const r = await inPage(p, `window.takes49 = m.TAKE_OVER.on = true; giveKey(${J(PASS)}); await window.put("/takes-49-${i}.txt", "here before ${i}"); await change("meta", (s) => { ${put} }); await boot({ device: "dev-o" }); const asked = !(await is()).bound; if (asked) await yes(); return { asked, then: await is(), files: await mf.heldFiles(), text: await get("/takes-49-${i}.txt") };`);
      const sent = its && (await trySend(p), (await trySend(a), await a.ev(`get("/takes-49-${i}.txt")`)) === "here before " + i);
      ok(r.asked === asks && r.then.bound && J(r.files) === J(its ? [] : [`/takes-49-${i}.txt`]) && r.text === "here before " + i && sent === its && (await a.ev(`get("/takes-49-${i}.txt")`)) === (its ? "here before " + i : null), `49: the switch on, ${what}: ${its ? "its file is in My files, and comes to the other browser" : "its file stays held, and doesn't go to Cloud"}`, { r, sent });
      await closeTab(p);
    }
    // (`code` done as the files here are listed for the binding, right before its transaction)
    const before = (code) => `const list = ws.list; ws.list = async function (...x) { if (x[0] === "/Trash") { ws.list = list; ${code} } return list.apply(this, x); };`;
    const p = await newTab("mf-49-race");
    const r1 = await inPage(p, `giveKey(${J(PASS)}); await put("/mine.txt", "here before"); ${before(`await m.switchToIf(ws, ns);`)} await boot({ device: "dev-o" }); return is();`);
    ok(!r1.bound && r1.v.state === "other-sync" && r1.lease && !r1.lease.off, "49: a sync turned on in another tab right before the binding: this browser isn't My files' copy, and that sync goes on", r1);
    const listed = `const e = await ws.stat("/mine.txt"); await change("entries", (s) => s.put({ ...e, remote: true, fetch: e.sha256 }));`;
    const r2 = await inPage(p, `const own = await ws.stat("/mine.txt"); ${before(listed)} await yes(); const r = await is(); await sleep(1500); const later = await is(); await change("entries", (s) => s.put(own)); return { r, later };`);
    ok(!r2.r.bound && r2.r.v.state === "other-sync" && r2.r.other.coming === 1 && !r2.later.bound && !r2.later.lease.off, "49: the person says so, and that sync lists a file not here yet right before the binding: waited for", r2);
    // (longer than two of its looks: MY_FILES.retryMs is 300 here, and it looks every other time)
    const r3 = await inPage(p, `const word = await metaOf("myfiles-instead"); await sleep(2500); return { word, r: await is() };`);
    ok(!r3.word && !r3.r.bound && r3.r.v.state === "other-sync" && !r3.r.lease.off, "49: …and that yes counts no more: the file there, and nothing said again, nothing changes by itself", r3);
    const r3b = await inPage(p, `await yes(); return is();`);
    ok(r3b.bound && r3b.lease.off === true, "49: …said again, it is", r3b);
    await closeTab(p);
    const c = await newTab("mf-49-word");
    const r4 = await inPage(c, `giveKey(${J(PASS)}); await m.switchToIf(ws, ns); await boot({ device: "dev-o" }); ${before(`await change("meta", (s) => { s.put({ ns, gen: 7 }, "sync:current"); s.put(9, "sync:epoch"); });`)} await yes(); return is();`);
    ok(!r4.bound && r4.v.state === "other-sync" && !r4.lease.off, "49: that sync turned off and on again after the person said so: asked again", r4);
    const r5 = await inPage(c, `const shown = await mf.lookOther(); await change("meta", (s) => s.put(11, "sync:epoch")); await mf.useHere(shown); const stale = await is(); await yes(); return { stale, r: await is() };`);
    ok(!r5.stale.bound && r5.r.bound, "49: …or while the question was open: said for what is there now only", r5);
    await closeTab(c);
    const d = await newTab("mf-49-other"), cookie = await h.signIn(B);
    const r6 = await inPage(d, `dropKey(); await m.switchToIf(ws, ns); await boot({ device: "dev-o" }); await yes(); return is();`);
    origins[1].session(cookie);
    const r7 = await inPage(d, `mf.stop(); await boot({ device: "dev-o", account: ${J(B)} }); return is();`);
    origins[1].session(cookies[1]);
    ok(!r6.bound && r6.v.state === "locked" && r6.v.need === "approve" && !r6.lease.off, "49: the person says so before this browser is approved: that sync goes on until it is", r6);
    ok(!r7.bound && r7.v.state === "other-sync", "49: …and another account signed in then is asked for itself", r7);
    const r8 = await inPage(d, `mf.stop(); await put("/lost.txt", "x"); const e = await ws.stat("/lost.txt"); await nb("/here.ipynb", ["1"]); const n = await ws.stat("/here.ipynb");
      await change("entries", (s) => { s.put({ ...e, remote: true }); s.put({ ...n, remote: true }); s.put({ ...n, path: "/there.ipynb", ident: "there-49", ref: "there-49", remote: true }); });
      await signAs(${J(A)}); await boot({ device: "dev-o" }); await change("meta", (s) => s.delete("myfiles-instead")); const v = await mf.start().then(() => mf.view.other); return v;`);
    ok(r8?.coming === 0 && r8.away === 2, "49: a file that can't be had and a notebook that isn't here are counted, one whose contents are here isn't", r8);
    await closeTab(d);
    // (each change made exactly between two steps: `F` puts it in a transaction of its own, begun right before the one that
    //  binds, or right behind it)
    const at = (where, F) => `{ const db = ws.ws, t0 = db.transaction; db.transaction = function (stores, mode, ...x) { const all = [stores].flat(), is = mode === "readwrite" && all.length === 2 && all.includes("meta") && all.includes("entries"), f = () => { delete db.transaction; ${F} }; if (is && ${J(where)} === "before") f(); const t = t0.call(db, stores, mode, ...x); if (is && ${J(where)} === "behind") f(); return t; }; }`;
    const YES_IS = `await metaOf("myfiles-instead")`, OTHER = `"0".repeat(64) + ":1:" + ws.device`;
    {
      const q = await newTab("mf-49-shown");
      const a1 = await inPage(q, `giveKey(${J(PASS)}); await m.switchToIf(ws, ns); await boot({ device: "dev-o" }); const shown = await mf.lookOther(); await change("meta", (s) => s.put({ ns: ${OTHER}, gen: 5 }, "sync:current")); await mf.lookOther(); await mf.useHere(shown); return { r: await is(), yes: ${YES_IS} };`);
      ok(!a1.r.bound && !a1.yes && !a1.r.lease.off && a1.r.other?.otherAccount === true, "49: the question open, that sync put on as another account, and seen here since: the yes stands for what was shown, so nothing is decided", a1);
      const a2 = await inPage(q, `await change("meta", (s) => { s.put({ ns, gen: 6 }, "sync:current"); s.put(20, "sync:epoch"); }); const shown = await mf.lookOther(); await change("meta", (s) => s.put(22, "sync:epoch")); await mf.lookOther(); await mf.useHere(shown); return { r: await is(), yes: ${YES_IS} };`);
      ok(!a2.r.bound && !a2.yes && !a2.r.lease.off, "49: …the same where it was turned off and on again meanwhile", a2);
      const a3 = await inPage(q, `const shown = await mf.lookOther(); await signAs(${J(B)}); const said = await mf.useHere(shown); const word = ${YES_IS}; await signAs(${J(A)}); mf.stop(); await boot({ device: "dev-o" }); return { said, yes: word, r: await is() };`);
      ok(a3.said === null && !a3.yes && !a3.r.bound && a3.r.v.state === "other-sync" && !a3.r.lease.off, "49: another account signed in while the question was open: no yes is kept, and the first one is asked again once it's back", a3);
      await closeTab(q);
    }
    // (that sync as its client runs it (sync-client.ts), without a server: `op`s of another device, kept in the index and shown
    //  here by its own confirmedIndex, and the contents fetched put in place by its own install)
    const SYNC = `const id = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const seqNow = async () => (await metaOf("sync:" + ns + ":cursor")) ?? 0;
      const ops = async (list) => { const at = await seqNow(); return list.map((o, i) => ({ seq: at + 1 + i, device: "fedcba9876543210", dseq: at + 1 + i, t: 1900000000000 + at + i, by: "person", ...o })); };
      const page = async (list) => m.confirmedIndex(ws)({ ns, ops: await ops(list), after: await seqNow() });
      const on = async () => { await m.switchToIf(ws, ns); await new m.Outbox(ws, await metaOf("sync:current")).begin(await ws.lastSeq()); };
      const file = async (path, text, more = {}) => ({ op: "create", path, kind: "file", fid: id(), sha256: await sha(text), size: text.length, ...more });
      const bring = async (text) => { for (;;) { const list = await m.queued(ws, ns, 100); if (!list.length) return; for (const it of list) await m.install(ws, ns, it, new TextEncoder().encode(text)); } };
      // (a folder of 24 files of that sync's, here with their contents; then its next steps are small: 10 files each)
      const folder = async (path) => { const top = id(); await page([{ op: "mkdir", path, kind: "folder", fid: top }, ...(await Promise.all(Array.from({ length: 24 }, (_, i) => file(path + "/f" + i + ".txt", "srv", { parent: top }))))]); await bring("srv"); m.configureD11({ chunk: 10, page: 10, planPage: 100, validatePage: 10, backoffMin: 10, backoffMax: 20, fails: 3, deadlineMs: 900000 }); return top; };
      const said = (p) => p.then(() => "done", (e) => (e instanceof m.Fenced ? "refused" : String(e?.message ?? e)));
      // (its next write held as it is about to be made: what it is to write is known, and its transaction not begun)
      const held = () => { const lk = ws.locked; let go, at; const there = new Promise((r) => (at = r)), on = new Promise((r) => (go = r)); ws.locked = async function (...x) { ws.locked = lk; at(); await on; return lk.apply(this, x); }; return { there, go }; };
      // (a large move of it stopped for good before its step \`phase\` number \`k\`, as when its page is closed there)
      const stopAt = (phase, k = 1) => new Promise((r) => { let n = 0; m.REPLAY.before = async (p) => { if (p !== phase || ++n < k) return; r(true); await new Promise(() => {}); }; });
      const all = async (under) => { const out = []; for (const dir of ["/", "/Trash"]) for (const e of await ws.list(dir, { recursive: true })) if (e.kind === "file" && e.path.startsWith(under)) out.push([e.path, e.remote ? null : await get(e.path)]); return out; };
      const whole = (list, n) => list.length === n && list.every((x) => x[1] === "srv");`;
    const inSync = (P, code) => P.ev(`(async () => { ${DB} ${SYNC} ${code} })()`);
    for (const [what, first, next, is] of [
      ["a changed file", `await page([await file("/srv.txt", "srv")]); await bring("srv"); const f = (await ws.stat("/srv.txt")).fid;`, `{ op: "write", path: "/srv.txt", kind: "file", fid: f, sha256: await sha("newer"), base: await sha("srv"), size: 5 }`, `ws.stat("/srv.txt").then(async (e) => [!!e.remote, e.sha256 === (await sha("srv")), await get("/srv.txt")])`],
      ["a new file", ``, `await file("/srv.txt", "srv")`, `ws.stat("/srv.txt").then((e) => !!e)`],
      ["a notebook", ``, `{ op: "create", path: "/srv.ipynb", kind: "notebook", ref: crypto.randomUUID() }`, `ws.stat("/srv.ipynb").then((e) => !!e)`],
    ]) {
      const q = await newTab("mf-49-page-" + what.replace(/\W/g, ""));
      const r = await inSync(q, `giveKey(${J(PASS)}); await put("/first.txt", "1"); await on(); ${first} await boot({ device: "dev-o" }); const before = await ${is};
        const h = held(), run = said(page([${next}])); await h.there; await yes(); const r = await is(); h.go(); return { before, r, run: await run, after: await ${is}, why: (await metaOf("sync:current")).why };`);
      ok(r.r.bound && r.r.lease.off && r.why === "myfiles" && r.run === "refused" && J(r.after) === J(r.before), `49: ${what} that sync's page was about to write as this browser is bound: refused, nothing of it is here`, r);
      const c = await inSync(q, `mf.stop(); window.ws = null; await open_("mf-49-control-" + ${J(what.replace(/\W/g, ""))}); return true;`) && await inSync(q, `await on(); ${first} const before = await ${is}; const h = held(), run = said(page([${next}])); await h.there; h.go(); return { before, run: await run, after: await ${is} };`);
      ok(c.run === "done" && J(c.after) !== J(c.before), "49: …which it writes where nothing changed", c);
      await closeTab(q);
    }
    {
      // (that sync on from before there was a marker: this version doesn't go on with it, so what isn't here isn't waited for)
      const q = await newTab("mf-49-install");
      const go = (yes) => `await on(); await page([await file("/late.txt", "srv")]); await change("meta", (s) => s.delete("sync:proto")); const [it] = await m.queued(ws, ns, 1); ${yes ? `await boot({ device: "dev-o" });` : ""}
        const h = held(), run = m.install(ws, ns, it, new TextEncoder().encode("srv")).then((x) => x, (e) => (e instanceof m.Fenced ? "refused" : String(e))); await h.there; ${yes ? `await yes();` : ""} const r = ${yes ? `await is()` : "null"}; h.go(); const out = await run, e = await ws.stat("/late.txt"); return { r, out, remote: !!e.remote, bytes: await new Promise((r) => { const q = ws.ws.transaction("fileBytes").objectStore("fileBytes").get(e.fid); q.onsuccess = () => r(q.result?.length ?? null); }) };`;
      const r = await inSync(q, `giveKey(${J(PASS)}); ${go(true)}`);
      ok(r.r.bound && r.r.lease.off && r.out === "refused" && r.remote && r.bytes === null, "49: a file's contents about to be put in place as this browser is bound: refused, none of them are here", r);
      const c = await inSync(q, `mf.stop(); window.ws = null; await open_("mf-49-install-control"); return true;`) && await inSync(q, go(false));
      ok(c.out === "installed" && !c.remote && c.bytes === 3, "49: …which are put in place where nothing changed", c);
      await closeTab(q);
    }
    // (a large folder's move of that sync cut off with its files on their way: some at a place of the move's own)
    const cutOff = async (name, more = "") => {
      const p = await newTab(name);
      const was = await inSync(p, `await put("/first.txt", "1"); await on(); const top = await folder("/big"); const at = stopAt("sweep", 2); void page([{ op: "rename", path: "/big", to: "/bag", kind: "folder", fid: top }]).catch(() => {}); await at;
        const rows = await new Promise((r) => { const q = ws.ws.transaction("entries").objectStore("entries").getAllKeys(); q.onsuccess = () => r(q.result); }); ${more} return { under: rows.filter((k) => k.startsWith("/big/")).length, record: rows.some((k) => k === "\\u0001rw"), other: rows.filter((k) => !k.startsWith("/")).length };`);
      ok(was.record && was.under < 24 && was.other > 1, `49: (a folder's move of that sync cut off half way: ${was.under} of 24 files still at the old place)`, was);
      await closeTab(p);
      return newTab(name);
    };
    const MOVED = `const files = await all("/bag/"), old = await all("/big"); const heldNow = await mf.heldFiles();`;
    const moved = (r) => r.r.bound && r.whole && r.old === 0 && r.r.held === 25 && r.held === 25;
    const movedIs = `return { ...x, r: await is(), whole: whole(files, 24), old: old.length, held: heldNow.length };`;
    {
      const q = await cutOff("mf-49-move-off", `await m.syncOffIf(ws);`);
      const r = await inSync(q, `giveKey(${J(PASS)}); const x = { first: await boot({ device: "dev-o" }).then(is) }; ${MOVED} ${movedIs}`);
      ok(moved(r) && r.r.lease.off, "49: …that sync turned off then: its move is finished first, then this browser is My files' copy, every file at its new place and held", r);
      await closeTab(q);
    }
    {
      const q = await cutOff("mf-49-move-on");
      const w = await inSync(q, `giveKey(${J(PASS)}); await boot({ device: "dev-o" }); const first = await is(); await yes(); return { first, then: await is(), word: await metaOf("myfiles-instead") };`);
      ok(w.first.other?.half === "moving" && !w.then.bound && w.then.v.state === "other-sync" && !w.then.lease.off && !w.word, "49: …that sync on: its move is waited for, whatever the person says", w);
      const r = await inSync(q, `await page([]); await sleep(1500); const x = { before: await is() }; await yes(); ${MOVED} ${movedIs}`);
      ok(!r.before.bound && r.before.other?.half === undefined && moved(r), "49: …the notebook page having finished it, the person is asked again; every file at its new place and held", r);
      await closeTab(q);
    }
    {
      const q = await cutOff("mf-49-move-stuck");
      const w = await inSync(q, `giveKey(${J(PASS)}); m.REPLAY.cut = () => { throw new Error("can't (test)"); }; m.configureD11({ fails: 2, backoffMin: 10, backoffMax: 20 }); const run = await said(page([])); await boot({ device: "dev-o" }); const first = await is(); await yes(); return { run, first, then: await is() };`);
      ok(w.run !== "done" && w.first.other?.half === "stuck" && w.first.other.on && !w.then.bound && !w.then.lease.off, "49: …a move that doesn't get on, that sync on: said so, not as something on its way", w);
      const off = await inSync(q, `await m.syncOffIf(ws); m.REPLAY.reload(); await mf.start(); return is();`);
      ok(!off.bound && off.v.state === "other-sync" && off.other?.half === "stuck" && !off.other.on, "49: …the same with that sync off, as it can't be finished here either: never bound with files between two places", off);
      const r = await inSync(q, `m.REPLAY.cut = null; m.REPLAY.reload(); await mf.start(); const x = {}; ${MOVED} ${movedIs}`);
      ok(moved(r), "49: …and once it can be (a reload tries again), it is, and this browser My files' copy", r);
      await closeTab(q);
    }
    {
      const q = await newTab("mf-49-move-own");
      const r = await inSync(q, `giveKey(${J(PASS)}); await on(); const top = await folder("/big"); let n = 0; m.Workspace.rewriteCut = () => { if (++n >= 2) throw new Error("held (test)"); }; await ws.rename("/big", "/bag"); while (n < 2) await sleep(10);
        const rows = await new Promise((r) => { const q = ws.ws.transaction("entries").objectStore("entries").getAllKeys(); q.onsuccess = () => r(q.result); });
        await boot({ device: "dev-o" }); const first = await is(); await yes(); const r = await is(); m.Workspace.rewriteCut = null; await ws.driveRewrite(); await ws.rewriteSettled(20000);
        const files = await all("/bag/"), list = (await mf.heldFiles()).sort(); return { under: rows.filter((k) => k.startsWith("/big/")).length, first, r, whole: whole(files, 24), same: JSON.stringify(list) === JSON.stringify(files.map((x) => x[0]).sort()), held: list.length };`);
      ok(r.under > 0 && r.under < 24 && r.first.other?.half === undefined && r.r.bound && r.r.held === 24 && r.whole && r.same, "49: a large move of the person's own under way: not waited for, and held are exactly the files, at the place they go to", r);
      await closeTab(q);
    }
    {
      // (…and one that failed there and is tried once more, as this browser is bound: what held it is gone by then)
      const q = await newTab("mf-49-again");
      const r = await inSync(q, `await on(); const top = await folder("/gone"); m.configureD11({ planPage: 10, fails: 2 }); let steps = 0; m.REPLAY.cut = (at) => { if (at === "forget" && ++steps > 1) throw new Error("can't (test)"); };
        const first = await said(page([{ op: "forget", path: "/gone", kind: "folder", fid: top }])), left = (await all("/")).length, was = await m.replayOf(ws, ns); m.REPLAY.cut = null; m.REPLAY.reload();
        let go; const on1 = new Promise((r) => (go = r)), there = new Promise((r) => { m.REPLAY.before = async (p) => { if (p !== "again") return; r(true); await on1; }; }); const again = said(page([])); await there;
        giveKey(${J(PASS)}); await boot({ device: "dev-o" }); await yes(); const r = await is(), mine = (await mf.heldFiles()).length; mf.stop(); go(); const run = await again; await sleep(300); return { first, phase: was?.phase, failed: !!was?.failed, left, r, held: mine, run, marker: !!(await m.replayOf(ws, ns)), after: (await all("/gone/")).length };`);
      ok(r.phase === "forget" && r.failed && r.left > 0 && r.left < 24 && r.r.bound && r.held === r.left && r.after === r.left && !r.marker, `49: a deletion of that sync that failed, tried again there as this browser is bound: the ${r.left} files that were held are all there`, r);
      await closeTab(q);
    }
    {
      // (another device deleted a large folder for good; that sync cut off as it takes it away here, 10 of its files gone)
      const p = await newTab("mf-49-forget");
      const was = await inSync(p, `await on(); const top = await folder("/gone"); m.configureD11({ planPage: 10 }); const at = stopAt("forget", 2); void page([{ op: "forget", path: "/gone", kind: "folder", fid: top }]).catch(() => {}); await at; await change("meta", (s) => s.put(m.PROTO_UNSEALED, "sync:proto")); return { left: (await all("/")).length, marker: (await m.replayOf(ws, ns))?.phase };`);
      await closeTab(p);
      const q = await newTab("mf-49-forget");
      const r = await inSync(q, `giveKey(${J(PASS)}); await boot({ device: "dev-o" }); await yes(); const r = await is(), there = await all("/"); mf.stop();
        const fake = async (url) => { const u = new URL(url, location.href).pathname; return u === "/api/share/me" ? new Response(JSON.stringify({ account_id: ${J(A)} }), { status: 200 }) : u.startsWith("/api/sync/v1/e2e/chain") ? new Response(JSON.stringify({ entries: [], head: null }), { status: 200 }) : new Response("{}", { status: 503 }); };
        const owner = m.SyncOwner.of(ws, { origin: location.origin, fetch: fake, e2eStart: syncKeys }).start(); await owner.reconcile(); await page([]).catch(() => {}); await sleep(1000); const files = await all("/gone/"), more = (await all("/")).map((x) => x[0]).filter((x) => !x.startsWith("/gone/")); owner.destroy(); return { r, more, own: owner.own, there: there.length, whole: whole(files, there.length), after: files.length };`);
      ok(was.marker === "forget" && was.left > 0 && was.left < 24 && r.r.bound && r.r.held === was.left && r.there === was.left && r.whole, `49: a large deletion of that sync cut off half way, then this browser bound and the notebook page opened: the ${was.left} files that were held are all there`, { was, r });
      await closeTab(q);
    }
    {
      // (a large move of that sync that hasn't begun in the files: what it has reserved goes with that sync)
      const p = await newTab("mf-49-reserved");
      const was = await inSync(p, `await on(); const top = await folder("/big"); await ws.mkdir("/own"); for (let i = 0; i < 24; i++) await put("/own/o" + i + ".txt", "srv"); const at = stopAt("pass"); void page([{ op: "rename", path: "/big", to: "/bag", kind: "folder", fid: top }]).catch(() => {}); await at; return (await m.replayOf(ws, ns))?.phase;`);
      await closeTab(p);
      const q = await newTab("mf-49-reserved");
      const r = await inSync(q, `giveKey(${J(PASS)}); m.configureD11({ chunk: 10, page: 10 }); await boot({ device: "dev-o" }); const first = await is(); await yes(); const r = await is(); const move = await ws.rename("/own", "/mine").then(() => "done", (e) => e.code ?? String(e)); await ws.rewriteSettled(20000);
        return { first, r, move, own: whole(await all("/mine/"), 24), theirs: whole(await all("/big/"), 24), marker: !!(await m.replayOf(ws, ns)) };`);
      ok(was === "pass" && r.first.other?.half === undefined && r.r.bound && r.r.held === 48 && r.move === "done" && r.own && r.theirs && !r.marker, "49: a large move of that sync that hadn't begun in the files: not waited for, and a large folder of the person's own is moved after", { was, r });
      await closeTab(q);
    }
    {
      const q = await newTab("mf-49-saved");
      const r = await inPage(q, `giveKey(${J(PASS)}); await put("/first.txt", "1"); await m.switchToIf(ws, ns); await boot({ device: "dev-o" }); await put("/fresh49.txt", "x"); const e = await ws.stat("/fresh49.txt"); await change("entries", (s) => s.delete("/fresh49.txt"));
        window.bound0 = null; ${at("before", `const t = t0.call(db, ["entries", "meta"], "readwrite"), g = t.objectStore("meta").get("myfiles-keys"); g.onsuccess = () => { window.bound0 = !!g.result; }; t.objectStore("entries").put(e);`)}
        await yes(); return { r: await is(), bound0, held: await mf.heldFiles() };`);
      await trySend(q); await trySend(a);
      ok(r.r.bound && r.bound0 === false && J(r.held) === J(["/first.txt", "/fresh49.txt"]) && (await a.ev(`get("/fresh49.txt")`)) === null, "49: a file saved here right before the binding: held back like the others, not in Cloud", r);
      await q.ev(`put("/after49.txt", "after")`); await trySend(q); await trySend(a);
      ok((await a.ev(`get("/after49.txt")`)) === "after", "49: …one saved after it goes up");
      await closeTab(q);
    }
    {
      const q = await newTab("mf-49-more");
      const listed = `{ ...n, path: "/there49.ipynb", ident: "there49", ref: "there49", remote: true }`;
      const r = await inPage(q, `giveKey(${J(PASS)}); await nb("/here49.ipynb", ["1"]); window.n = await ws.stat("/here49.ipynb"); await m.switchToIf(ws, ns); await boot({ device: "dev-o" });
        ${at("before", `t0.call(db, "entries", "readwrite").objectStore("entries").put(${listed});`)}
        await yes(); const first = await is(); await yes(); return { first, then: await is(), files: await mf.heldFiles(), view: mf.view.held };`);
      ok(!r.first.bound && r.first.v.state === "other-sync" && r.first.other.away === 1 && !r.first.lease.off, "49: that sync lists a notebook without its contents right before the binding, more than the person was told of: asked again", r.first);
      ok(r.then.bound && r.then.lease.off, "49: …the person says so again, told of it: bound", r.then);
      await quiet(q.until(`view().held === 1`, 5000));
      const count = await inPage(q, `return { files: await mf.heldFiles(), view: view().held, moved: await mf.moveHeld() };`);
      ok(J(count) === J({ files: ["/here49.ipynb"], view: 1, moved: 1 }), "49: a notebook whose contents aren't here isn't counted among the files stored only here: as many as can be moved", count);
      await closeTab(q);
    }
    {
      // (what the account's server answers a browser taken off its list)
      const q = await newTab("mf-49-off-list");
      const r = await inPage(q, `giveKey(${J(PASS)}); await m.switchToIf(ws, ns); await boot({ device: "dev-o" }); mf.stop(); window.did = []; let there = true;
        mf.client.ownVolume = async () => { throw new m.CloudError(403, "removed", "removed"); }; mf.h.keys.need = async () => (there ? "removed" : "approve"); mf.h.keys.forget = async (gone) => { did.push([gone, view().state]); there = false; };
        await mf.unlock(); return { did, r: await is() };`);
      ok(r.did.length === 1 && r.did[0][0] === true && r.r.v.state === "other-sync" && !r.r.bound && !r.r.lease.off, "49: a browser that isn't among the account's any more, its files another sync's: its keys go at once, and that sync stays as it was", r);
      await closeTab(q);
    }
  }

  // ---- 66. two copies of one account's files in one browser (two workspaces), another account signed in between
  {
    const d = await device();
    devices.push(d);
    const tab = async (name) => { const P = await d.tab(); await open(P, origins[1].origin + "/"); await P.ev(`open_(${J(name)})`); await P.ev(`(giveKey(${J(PASS)}), boot({ device: ${J(name)}, since: 0 }))`); await unlock(P); await trySend(P); return P; };
    const p = await tab("mf-66-one"), q = await tab("mf-66-two");
    await p.ev(`put("/both-66.txt", "agreed 66")`); await trySend(p); await trySend(q);
    ok((await q.ev(`get("/both-66.txt")`)) === "agreed 66", "66: two copies of an account's files in one browser: each has the other's file");
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`signAs(${J(B)}).then(() => sleep(20)).then(() => Promise.all([put("/both-66.txt", "another's words 66"), put("/new-66.txt", "another's file 66")])).then(() => sleep(20)).then(() => signAs(${J(A)}))`);
    // (the other copy looks first, and has nothing more to send)
    await unlock(q); await trySend(q); await q.ev(`sleep(100)`); await trySend(q);
    await offline(p, false); await unlock(p); await trySend(p); await trySend(q);
    const r = { q: await q.ev(`Promise.all([texts().then((l) => l.some((x) => x.includes("another's words 66"))), texts().then((l) => l.some((x) => x.includes("another's file 66")))])`), one: await q.ev(`get("/both-66.txt")`), held: (await p.ev(`mf.heldFiles()`)).filter((x) => /66/.test(x)).length, p: await p.ev(`Promise.all([texts().then((l) => l.some((x) => x.includes("another's words 66"))), texts().then((l) => l.some((x) => x.includes("another's file 66")))])`) };
    ok(!r.q[0] && !r.q[1] && r.one === "agreed 66", "66: …what the one had changed under the other account stays in it, whatever the other copy has looked at since", r);
    ok(r.p[0] && r.p[1] && r.held === 2, "66: …kept there, held back", r);
    await p.ev(`put("/both-66.txt", "its own again 66")`); await trySend(p); await trySend(q);
    ok((await q.ev(`get("/both-66.txt")`)) === "its own again 66", "66: …and its account's own changes go up as ever");
    // (200 changes of account, more than the list keeps apart: this account's own unsent edit falls into a time that is nobody's own)
    await p.ev(`put("/own-66.txt", "agreed too 66")`); await trySend(p); await trySend(q);
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`put("/own-66.txt", "its own, not sent 66").then(() => sleep(20)).then(async () => { for (let i = 0; i < 100; i++) { await signAs(${J(B)}); await signAs(${J(A)}); } })`);
    await offline(p, false); await unlock(p); await trySend(p); await unlock(q); await trySend(q);
    const o = { here: await p.ev(`texts().then((l) => l.some((x) => x.includes("its own, not sent 66")))`), held: (await p.ev(`mf.heldFiles()`)).filter((x) => /own-66/.test(x)).length, at: await q.ev(`get("/own-66.txt")`), there: await q.ev(`texts().then((l) => l.some((x) => x.includes("its own, not sent 66")))`), line: await p.ev(`view().held`) };
    ok(o.here && ((o.held === 1 && o.line > 0 && o.at === "agreed too 66" && !o.there) || o.at === "its own, not sent 66"), "66: …200 changes of account later its own unsent edit is still here, held back and asked about, or it went up", o);
    // (My files of another volume opened later in the same page: the note is each volume's own)
    const noted = await q.ev(`(async () => { const now = Date.now(), was = mf.sync, at = async () => { mf.pastNow(now); await sleep(100); return (await m.readPast(ws, mf.sync.vid)).length > 0; }, r = [await at()]; try { mf.sync = { vid: "another-66" }; r.push(await at()); } finally { mf.sync = was; } return r; })()`);
    ok(J(noted) === "[true,true]", "66: …and what a copy has seen to is noted for each volume, also for one opened later in the same page", noted);
    // (a sync that left a file out hasn't seen to everything: what another account's turn may have changed of that one still counts)
    const left = await q.ev(`(async () => { const was = mf.sync, vid = "third-66", r = [], idle = async (more) => { mf.askedAt = Date.now(); mf.onSyncState({ state: "idle", generation: mf.at, snapshot: null, conflicts: [], ...more }); await sleep(100); r.push((await m.readPast(ws, vid)).length > 0); };
      try { mf.sync = Object.assign(Object.create(was), { vid }); await idle({ trouble: { "x.txt": "the disk failed" } }); await idle({}); } finally { mf.sync = was; } return r; })()`);
    ok(J(left) === "[false,true]", "66: …only once a sync has left no file out", left);
    await closeTab(p); await closeTab(q);
  }

  // ---- 67. a page that has the files open while another account is signed in here writes nothing any more
  {
    const d = await device();
    devices.push(d);
    const tab = async (name) => { const P = await d.tab(); await open(P, origins[1].origin + "/"); await P.ev(`open_(${J(name)})`); return P; };
    const q = await tab("mf-67"), p = await tab("mf-67"); // (p has it open from before it is an account's copy)
    await q.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-67", since: 0 }))`); await unlock(q);
    await p.ev(`signAs(${J(A)}).then(() => put("/page-67.txt", "agreed 67")).then(() => (window.stays = true))`); await trySend(q);
    // (its save waits for the workspace, or for the page to go on, as the account changes there and back)
    const late = `(window.did = ws.putFile("/page-67.txt", new TextEncoder().encode("a late save 67")).then(() => "saved", (e) => e.code + ": " + e.message), window.made = ws.create("/made-67.txt", { content: new TextEncoder().encode("made late 67") }).then(() => "saved", (e) => e.code), true)`;
    await q.ev(`(void ws.locked(() => new Promise((r) => (window.letGo67 = r))), true)`);
    await q.until(`typeof window.letGo67 === "function"`);
    await q.ev(`signAs(${J(B)})`);
    const during = await p.ev(`ws.others`);
    await p.ev(late);
    await q.ev(`signAs(${J(A)}).then(() => letGo67())`);
    const r = { during, did: await p.ev(`did`), made: await p.ev(`made`), here: await q.ev(`get("/page-67.txt")`), others: await p.ev(`ws.others`) };
    await unlock(q); await trySend(q);
    ok(r.during && r.others && /^locked: another account was signed in here/.test(r.did) && r.made === "locked" && r.here === "agreed 67" && !(await hasText(q, "late 67")) && !(await hasText(q, "late save 67")), "67: a page open across another account's time here: what it saves then, or once its account is back, is refused, and it says so", r);
    // (one waiting for the lock as it begins; one that heard of nothing)
    await p.ev(`(ws.seen = m.signedIn.accountsSeen(), true)`);
    await q.ev(`(window.letGo67 = null, void ws.locked(() => new Promise((r) => (window.letGo67 = r))), true)`); await q.until(`!!window.letGo67`);
    await p.ev(late); await p.ev(`sleep(50)`);
    await q.ev(`signAs(${J(B)}).then(() => signAs(${J(A)})).then(() => letGo67())`);
    const w = { did: await p.ev(`did`), made: await p.ev(`made`), here: await q.ev(`get("/page-67.txt")`) };
    ok(/^locked:/.test(w.did) && w.made === "locked" && w.here === "agreed 67", "67: …so is a save that waited for the workspace as the account changed there and back", w);
    await p.ev(`(ws.seen = m.signedIn.accountsSeen(), true)`);
    // (asked before the lock, with it, and in the change's own transaction: each refuses by itself; a workspace has the
    //  count from before it was opened, not from its end)
    const asks = await p.ev(`(async () => { const out = []; for (const k of [1, 2, 3, 9]) { let n = 0; ws.own = () => { if (++n === k) throw Object.assign(new Error("asked"), { code: "locked" }); }; out.push(await ws.putFile("/asks-67.txt", new TextEncoder().encode("asks " + k)).then(() => n, (e) => e.message)); } delete ws.own; return out; })()`);
    const opened = await p.ev(`(async () => { const n = m.signedIn.accountsSeen().n, opening = m.Workspace.open({ name: "mf-67-late", mainName: "mf-67-late-main" }); await signAs(${J(B)}); await signAs(${J(A)}); const w = await opening, r = [w.seen.n === n, m.signedIn.accountsSeen().n !== n]; w.close(); return r; })()`);
    ok(J(asks) === J(["asked", "asked", "asked", 3]) && J(opened) === "[true,true]", "67: …asked at each of the three places, and counted from before the files were opened", { asks, opened });
    // (a notebook's and a board's contents are written in a transaction of their own, before their entry's: another account
    //  that comes in just before it, and one that comes in just after)
    const docs = await p.ev(`(async () => {
      const COUNT = "sagebrush-signed-in-count", out = {};
      const comes = () => { const [n, who] = localStorage.getItem(COUNT).split(" "); localStorage.setItem(COUNT, (Number(n) + 5) + " " + who + " " + n); };
      for (const [kind, p, doc, text] of [["notebook", "/doc-67.ipynb", (t) => ({ mode: "python", cells: [{ type: "code", code: t }] }), (c) => c.cells[0].code], ["board", "/doc-67.board.json", (t) => ({ title: "doc-67", nodes: [], note: t }), (c) => c.doc.note]]) {
        ws.seen = m.signedIn.accountsSeen();
        const e = await ws.create(p, { kind, content: doc("old") });
        const at = async () => { const x = await ws.read(e.path); const c = x.content ?? x; return JSON.stringify(c).includes("new") ? "new" : JSON.stringify(c).includes("old") ? "old" : "neither"; };
        const wrote = async () => (await ws.stat(e.path)).updated;
        const own = ws.own, why = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ws), "othersWhy");
        let n = 0; ws.own = () => { own.call(ws); if (++n === 2) comes(); };
        const did = await ws.write(e.path, doc("new")).then(() => "saved", (x) => x.code); delete ws.own;
        out[kind] = [did, await at()];
        ws.seen = m.signedIn.accountsSeen(); n = 0;
        const was = await wrote(); await sleep(5);
        let asked = false; const once = () => { if (!asked) { asked = true; comes(); } };
        if (kind === "board") ws.own = () => { own.call(ws); if (++n === 3) once(); };
        else Object.defineProperty(ws, "othersWhy", { configurable: true, get() { const v = why.get.call(ws); if (++n === 2) once(); return v; } });
        const then = await ws.write(e.path, doc("new 2")).then(() => "saved", (x) => x.code); delete ws.own; delete ws.othersWhy;
        out[kind].push(then, await at(), asked, (await wrote()) > was);
      }
      return out;
    })()`);
    ok(J([docs.notebook, docs.board]) === J(Array(2).fill(["locked", "old", "saved", "new", true, true])), "67: …a notebook or a board it refuses is as it was; one written just before the other account came in is saved, and noted as every save", docs);
    // (the notebook page's own save, which asks its page and waits for the workspace)
    await p.ev(`(async () => { ws.seen = m.signedIn.accountsSeen(); m.setSaveGate(() => ws.othersWhy); const e = await ws.create("/page-67.ipynb", { kind: "notebook", content: { cells: [{ type: "code", code: "old" }] } }); window.st67 = new m.IdbStore(ws.main, e.ref); window.nb67 = await st67.load(); return true; })()`);
    await q.ev(`(ws.seen = m.signedIn.accountsSeen(), window.letGo67 = null, void ws.locked(() => new Promise((r) => (window.letGo67 = r))), true)`); await q.until(`!!window.letGo67`);
    await p.ev(`(window.nbDid = st67.save({ ...nb67, cells: [{ ...nb67.cells[0], code: "late" }], baseRev: nb67.rev }).then((x) => x?.saved ?? String(x), (e) => "threw " + e.message), true)`); await p.ev(`sleep(100)`);
    await q.ev(`signAs(${J(B)}).then(() => signAs(${J(A)})).then(() => letGo67())`);
    const nb = await p.ev(`(async () => { const did = await nbDid, r = await new m.IdbStore(ws.main, st67.id).load(); m.setSaveGate(null); return [did, r.cells[0].code]; })()`);
    ok(/^not saved: another account was signed in here/.test(nb[0]) && nb[1] === "old", "67: …so is a notebook page's save that waited for the workspace", nb);
    const vs = await p.ev(`(async () => { const e = await ws.stat("/page-67.txt"), n = (await ws.versionsUsage("/page-67.txt")).count, did = await ws.keepVersion(e, new TextEncoder().encode("a version 67")).then(() => "kept", (x) => x.code); return [ws.others, did, (await ws.versionsUsage("/page-67.txt")).count === n]; })()`);
    ok(J(vs) === `[true,"locked",true]`, "67: …and a text kept as a version of a file", vs);
    await p.ev(`(ws.seen = m.signedIn.accountsSeen(), true)`);
    const same = await q.ev(`signAs("").then(() => signAs(${J(A)})).then(() => true)`) && await p.ev(`ws.putFile("/page-67.txt", new TextEncoder().encode("its own 67")).then(() => ws.others)`);
    await unlock(q); await trySend(q);
    ok(same === false && (await q.ev(`get("/page-67.txt")`)) === "its own 67", "67: …but signed out and in again as the same account, it saves as before", same);
    await closeTab(p); await closeTab(q);
  }

  // ---- 68. what another sync had here, taken over (its rows are of the switch on): two browsers of that sync, one after the other
  {
    const what = "68", dir = "/t68";
    const inPage = (P, code) => P.ev(`(async () => { const D = ${J(dir)}, ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device;
      const store = (name, mode, f) => new Promise((res, rej) => { const tx = ws.ws.transaction(name, mode), q = f(tx.objectStore(name)); tx.oncomplete = () => res(q?.result ?? null); tx.onerror = () => rej(tx.error); });
      const is = async () => { const b = await m.readMyFiles(ws), l = await store("meta", "readonly", (s) => s.get("sync:current")), e = (await ws.list("/", { recursive: true })).filter((x) => b?.held.includes(m.wsModule.identOf(x))); return { bound: !!b, held: e.map((x) => x.path.slice(D.length)).sort(), lease: l && [!!l.off, l.why ?? null], state: mf.view.state, sync: !!mf.sync }; };
      // (a notebook with results: "code>result"; and as that sync has a file of another device's: listed, nothing of it here)
      const nbr = (p, ...cells) => ws.create(p, { content: { mode: "python", cells: cells.map((x, i) => { const [code, out] = x.split(">"); return { id: "c" + i, code, outputs: out ? [{ output_type: "stream", name: "stdout", text: out }] : [], n: out ? 1 : null }; }) } });
      const flag = async (p) => { const e = await ws.stat(p); await store("entries", "readwrite", (s) => s.put({ ...e, remote: true })); return e; };
      const listOnly_ = async (p) => { const e = await flag(p); if (e.kind === "file") await store("fileBytes", "readwrite", (s) => s.delete(e.fid)); else if (e.kind === "board") await store("boards", "readwrite", (s) => s.delete(e.ref)); else await ws.deleteNotebook(e.ref); };
      ${code} })()`);
    const ON = `await store("meta", "readwrite", (s) => { s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto"); });`;
    const START = `giveKey(${J(PASS)}); m.TAKE_OVER.on = true;`;
    const show = (P) => P.ev(`(async () => { const out = {}; for (const e of await ws.list(${J(dir)}, { recursive: true })) { if (e.kind === "folder") continue; const c = e.remote ? null : await ws.read(e.path); out[e.path.slice(${dir.length})] = !c ? (e.cloud ? "(in Cloud)" : "(a name)") : e.kind === "file" ? new TextDecoder().decode(c.content) : e.kind === "board" ? c.content.nodes.map((n) => n.text).join() : c.content.cells.map((x) => x.code + ">" + (x.outputs ?? []).map((o) => [o.text].flat().join("")).join("")).join(" "); } return out; })()`);

    const x = await newTab("mf-68a");
    const r1 = await inPage(x, `${START} await ws.mkdir(D);
      await put(D + "/same.txt", "same"); await put(D + "/differs.txt", "of x"); await put(D + "/x.txt", "only x"); await board(D + "/plan.board.json", ["one", "two"]);
      await nbr(D + "/n.ipynb", "a = 1>1", "b = 2", "c = 3>x"); await nbr(D + "/ran.ipynb", "r = 1>x"); await nbr(D + "/other.ipynb", "x>x"); await nbr(D + "/here.ipynb", "came>"); await flag(D + "/here.ipynb");
      await put(D + "/deep/er/f.txt", "deep"); await put(D + "/gone.txt", "in Trash"); await ws.remove(D + "/gone.txt");
      await put(D + "/others.txt", "another account's"); const other = m.wsModule.identOf(await ws.stat(D + "/others.txt")), whose = await m.accountHash(${J(B)}); await store("meta", "readwrite", (s) => s.put(whose, "myfiles:made:" + other));
      ${ON} await boot({ device: "dev-x" });
      const asked = await is(); await mf.useHere(await mf.lookOther()); const then = await is(); for (let i = 0; i < 200 && !mf.sync; i++) await sleep(50); return { asked, then, syncs: !!mf.sync };`);
    ok(!r1.asked.bound && J(r1.asked.lease) === J([false, null]) && r1.asked.state === "other-sync" && !r1.asked.sync, `${what}: nothing is taken over before the person says that My files takes that sync's place`, r1.asked);
    ok(r1.then.bound && J(r1.then.lease) === J([true, "myfiles"]) && r1.syncs && J(r1.then.held) === J(["/others.txt"]), `${what}: …then all of it is, as that sync ends; held is only what was made as another account`, r1);
    await trySend(x);
    const mine = { "/deep/er/f.txt": "deep", "/differs.txt": "of x", "/here.ipynb": "came>", "/n.ipynb": "a = 1>1 b = 2> c = 3>x", "/other.ipynb": "x>x", "/plan.board.json": "one,two", "/ran.ipynb": "r = 1>x", "/same.txt": "same", "/others.txt": "another account's", "/x.txt": "only x" };
    const sorted = (o) => J(Object.fromEntries(Object.entries(o).sort(([p], [q]) => (p < q ? -1 : 1))));
    ok(sorted(await show(x)) === sorted(mine), `${what}: the first browser's files are as they were`, await show(x));

    // (the other browser of that sync: the same files, some only listed, one changed since; in two tabs)
    const y = await newTab("mf-68b");
    await inPage(y, `${START} await ws.mkdir(D); await put(D + "/same.txt", "same"); await put(D + "/differs.txt", "of y"); await put(D + "/y.txt", "only y");
      await board(D + "/plan.board.json", ["?"]); await listOnly_(D + "/plan.board.json"); await put(D + "/x.txt", "?"); await listOnly_(D + "/x.txt"); await nbr(D + "/here.ipynb", "?"); await listOnly_(D + "/here.ipynb");
      await put(D + "/deep", "?"); await listOnly_(D + "/deep"); await board(D + "/never.board.json", ["?"]); await listOnly_(D + "/never.board.json");
      await nbr(D + "/n.ipynb", "a = 1", "b = 2>2", "c = 3"); await nbr(D + "/ran.ipynb", "r = 1>y"); await nbr(D + "/other.ipynb", "y>y"); ${ON} await boot({ device: "dev-y" }); return true;`);
    const y2 = await newTab("mf-68b");
    await inPage(y2, `${START} void boot({ device: "dev-y" }); await sleep(300); return true;`);
    await y.ev(`mf.lookOther().then((o) => mf.useHere(o))`);
    for (const P of [y, y2]) await quiet(P.until(`!!mf.sync`, 15000));
    const r2 = await inPage(y, `return is();`);
    ok(r2.bound && J(r2.held) === J([]), `${what}: the second browser: all of it taken over, in one of its tabs`, r2);
    for (let i = 0; i < 2; i++) { await quiet(y.ev(`mf.flush()`)); await quiet(y2.ev(`mf.flush()`)); }
    await quiet(Promise.any([y.until(`settled()`, 20000), y2.until(`settled()`, 20000)]));
    await trySend(x); await quiet(y.ev(`mf.flush()`)); await trySend(x);
    const both = { ...mine, "/n.ipynb": "a = 1>1 b = 2>2 c = 3>x", "/y.txt": "only y" }, got = [await show(x), await show(y)];
    ok(!(await a.ev(`get("/t68/others.txt")`)) && got[0]["/others.txt"] && !("/others.txt" in got[1]), `${what}: another account's file stays in its browser, never sent`, got);
    delete both["/others.txt"]; delete got[0]["/others.txt"];
    // (this browser's copies: of the two whose contents differ)
    const copies = got.map((o) => Object.keys(o).filter((p) => p.includes("(conflict")));
    const texts = got.map((o) => copies[0].map((p) => o[p]).sort());
    const plain = got.map((o) => Object.fromEntries(Object.entries(o).filter(([p]) => !p.includes("(conflict"))));
    const seen = plain.map((o, i) => sorted({ ...both, ...(i ? { "/never.board.json": "(a name)" } : {}) }));
    ok(J(plain.map(sorted)) === J(seen), `${what}: in both browsers each file once: the same contents one file, a notebook's results of both, a name without contents Cloud's file, or a name still`, plain);
    ok(copies[0].length === 3 && J(copies[0].sort()) === J(copies[1].sort()) && J(texts) === J([["of y", "r = 1>y", "y>y"], ["of y", "r = 1>y", "y>y"]]), `${what}: …and a conflict copy only where the contents differ, or two results of one cell`, { copies, texts });
    const trash = [await x.ev(`ws.list("/Trash").then((l) => l.map((e) => e.path))`), await y.ev(`ws.list("/Trash").then((l) => l.map((e) => e.path))`)];
    ok(J(trash) === J([["/Trash/gone.txt"], []]), `${what}: nothing went to Trash by it`, trash);
    await closeTab(y2); await closeTab(y); await closeTab(x);
  }

  // ---- 70. three browsers of another sync, taken over one after the other, with an edit after each
  {
    const T = {}, ON = `const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device; await new Promise((ok, no) => { const tx = ws.ws.transaction("meta", "readwrite"), s = tx.objectStore("meta"); s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO, "sync:proto"); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });`;
    // (a notebook: its code, and its results after ">")
    const SPECIAL = /^.(ran|own|meta|att)\b/;
    const show = (P, special = false) => P.ev(`(async () => { const o = {}; for (const e of await ws.list("/e61", { recursive: true })) if (${SPECIAL}.test(e.path.slice(4)) === ${special}) o[e.path.slice(4)] = e.kind === "notebook" ? (await ws.read(e.path)).content.cells.map((c) => c.code + (c.outputs?.length ? ">" + c.outputs[0].text : "")).join() : new TextDecoder().decode((await ws.read(e.path)).content); return o; })()`);
    for (const n of ["x", "y", "z"]) {
      const P = (T[n] = await newTab("mf-70" + n));
      await P.ev(`(async () => { giveKey(${J(PASS)}); m.TAKE_OVER.on = true; await ws.mkdir("/e61"); await put("/e61/f.txt", "one"); await put("/e61/same.txt", "same"); await put("/e61/both.txt", ${J(n === "z" ? "z's own" : "one")}); await nb("/e61/n.ipynb", ["a = 1"]);
        const N = ${J(n)}, cell = (code, out, more) => ({ id: "c0", code, outputs: out ? [{ output_type: "stream", name: "stdout", text: out }] : [], n: out ? 1 : null, ...more }), make = (p, c) => ws.create("/e61/" + p, { content: { mode: "python", cells: [c] } });
        await make("ran.ipynb", cell("r = 1", N === "x" && "result")); await make("own.ipynb", cell("r = 1", N === "x" ? "of x" : N === "y" && "of y"));
        await make("meta.ipynb", cell("r = 1", N === "x" && "result", { metadata: { tags: [N === "x" ? "t" : "u"] } })); await make("att.ipynb", { id: "c0", type: "markdown", code: "![](attachment:a.png)", attachments: { "a.png": { "image/png": N === "x" ? "AAAA" : "BBBB" } } });
        ${ON} await boot({ device: "dev-61${n}" }); return true; })()`);
      await P.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(P.until(`!!mf.sync`, 15000)); await trySend(P); await trySend(P);
      T[n + 0] = await show(P); T[n + 1] = await show(P, true);
      // (each run on the first computer, and then edited there: another cell, so the result stays)
      if (n === "x") { await P.ev(`(async () => { for (const p of ["ran", "own", "meta", "att"]) { const r = await ws.read("/e61/" + p + ".ipynb"); await ws.write("/e61/" + p + ".ipynb", { ...r.content, cells: [...r.content.cells, { id: "c1", code: "later" }] }, { base: r.rev }); } return true; })()`); await trySend(P); }
      if (n !== "z") { await P.ev(`Promise.all([put("/e61/f.txt", "after ${n}"), nb("/e61/n.ipynb", ["a = 1 # ${n}"]), ${n === "x" ? `put("/e61/both.txt", "changed by x")` : 1}]).then(() => true)`); await trySend(P); await trySend(P); }
    }
    const want = (n) => ({ "/both.txt": n === "x" ? "one" : "changed by x", "/f.txt": n === "x" ? "one" : n === "y" ? "after x" : "after y", "/n.ipynb": n === "x" ? "a = 1" : n === "y" ? "a = 1 # x" : "a = 1 # y", "/same.txt": "same" });
    ok(J(T.x0) === J(want("x")) && J(T.y0) === J(want("y")), "70: a file changed in Cloud since, and here as Cloud had it once: Cloud's, and no copy", { x: T.x0, y: T.y0 });
    const copies = (o) => Object.keys(o).filter((p) => p.includes("(conflict")).map((p) => p.slice(1, 4)).sort().join();
    ok(T.y1["/ran.ipynb"] === "r = 1>result,later" && !Object.keys(T.y1).some((p) => /^.ran .conflict/.test(p)), "70: a notebook run and then edited on the first computer, here without results: Cloud's, its result too, and no copy", T.y1);
    ok(copies(T.y1) === "att,met,own" && Object.entries(T.y1).some(([p, t]) => /^.own .conflict/.test(p) && t === "r = 1>of y"), "70: …one with a result of its own, other metadata, or another picture: a copy", T.y1);
    const copy = Object.keys(T.z0).filter((p) => p.includes("(conflict"));
    ok(J(Object.fromEntries(Object.entries(T.z0).filter(([p]) => !copy.includes(p)))) === J(want("z")) && copy.length === 1 && T.z0[copy[0]] === "z's own", "70: …so in the third browser, where the version is an older one; a text Cloud never had there is kept as a copy", T.z0);
    for (const n of ["x", "y"]) for (let i = 0; i < 2; i++) await trySend(T[n]);
    const all = [await show(T.x), await show(T.y), await show(T.z)], ran = [await show(T.x, true), await show(T.y, true)].map((o) => o["/ran.ipynb"]);
    ok(ran.every((t) => t === "r = 1>result,later"), "70: …the result is there in both", ran);
    ok(J(all[0]) === J(T.z0) && J(all[1]) === J(T.z0) && J(all[2]) === J(T.z0), "70: …the same in all three", all);
    for (const n of ["x", "y", "z"]) await closeTab(T[n]);
  }

  // ---- 71. files made here while another account was signed in (no mark says so: they are from before My files), and how far
  //      one looks back for what a file was in Cloud once
  {
    const ON = `const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device; await new Promise((ok, no) => { const tx = ws.ws.transaction("meta", "readwrite"), s = tx.objectStore("meta"); s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto"); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });`;
    const p = await newTab("mf-71");
    await p.ev(`(async () => { giveKey(${J(PASS)}); m.TAKE_OVER.on = true; await ws.mkdir("/t71"); await put("/t71/before.txt", "mine before"); await sleep(20);
      await signAs(${J(B)}); await sleep(20); await put("/t71/theirs.txt", "of B"); await put("/t71/touched.txt", "of B"); await nb("/t71/theirs.ipynb", ["b = 1"]); await sleep(20);
      await signAs(""); await sleep(20); await signAs(${J(A)}); await sleep(20); await put("/t71/touched.txt", "of B, saved again by A"); await put("/t71/mine.txt", "mine since"); ${ON} await boot({ device: "dev-71" }); return true; })()`);
    const shown = await p.ev(`mf.lookOther()`);
    await p.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(p.until(`!!mf.sync`, 15000)); await trySend(p); await trySend(p);
    const held = await p.ev(`mf.heldFiles()`), three = ["/t71/theirs.ipynb", "/t71/theirs.txt", "/t71/touched.txt"];
    ok(shown.other.others === 3 && J(held) === J(three), "71: files another account made here, untouched since or saved again by this one: the question counts them, and they stay held", { shown, held });
    const q = await newTab("mf-71q");
    await q.ev(`(async () => { giveKey(${J(PASS)}); await boot({ device: "dev-71q" }); return true; })()`); await trySend(q);
    const there = await q.ev(`ws.list("/t71", { recursive: true }).then((l) => l.map((e) => e.path).sort())`);
    ok(J(there) === J(["/t71/before.txt", "/t71/mine.txt"]), "71: …and don't go to Cloud; this account's do, those from before the other's time too", there);
    ok((await p.ev(`mf.moveHeld()`)) === 3 && (await trySend(p), await trySend(q), await q.ev(`get("/t71/touched.txt")`)) === "of B, saved again by A", "71: …until the person moves them");
    // (a file here as Cloud had it two versions ago: found, or, looking back less far than that, both are kept)
    await q.ev(`put("/t71/old.txt", "one").then(() => true)`); await trySend(q);
    for (const t of ["two", "three"]) { await q.ev(`put("/t71/old.txt", ${J(t)}).then(() => true)`); await trySend(q); }
    const got = {};
    for (const [n, far] of [["far", 3000], ["near", 1]]) {
      const x = await newTab("mf-71" + n);
      await x.ev(`(async () => { giveKey(${J(PASS)}); m.TAKE_OVER.on = true; m.EARLIER.snapshots = ${far}; await ws.mkdir("/t71"); await put("/t71/old.txt", "one"); ${ON} await boot({ device: "dev-71${n}" }); return true; })()`);
      await x.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(x.until(`!!mf.sync`, 15000)); await trySend(x); await trySend(x);
      got[n] = await x.ev(`(async () => { const l = (await ws.list("/t71")).filter((e) => /^.t71.old/.test(e.path)), out = []; for (const e of l) out.push(await get(e.path)); return [await get("/t71/old.txt"), out.sort()]; })()`);
      await closeTab(x);
    }
    ok(J(got.far) === J(["three", ["three"]]), "71: a file here as Cloud had it two versions ago: Cloud's, and no copy", got.far);
    ok(J(got.near) === J(["three", ["one", "three"]]), "71: …further back than one looks: both are kept", got.near);
    for (const P of [p, q]) await closeTab(P);
  }

  // ---- 72. taken over: a notebook that sync brought and nobody opened, one run again since, and a data file whose newer version
  //      never came
  {
    // (a browser of its own: synced histories are in one database for all of a browser's workspaces, a sign of that sync for good)
    const d = await device();
    devices.push(d);
    const newTab = async (name) => { const P = await d.tab(); await open(P, origins[1].origin + "/"); await P.ev(`open_(${J(name)})`); return P; };
    const ON = `const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device; await change("meta", (s) => { s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto"); });`;
    const START = `giveKey(${J(PASS)}); m.TAKE_OVER.on = true; const change = (store, f, db = ws.ws) => new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"); f(tx.objectStore(store)); tx.oncomplete = () => ok(true); tx.onerror = () => no(tx.error); });
      const ran = async (p, out) => { const e = await ws.stat(p), content = { mode: "python", cells: [{ id: "c0", code: "f()", outputs: [{ output_type: "stream", name: "stdout", text: out }], n: 1 }] }; if (e) await ws.write(p, { ...(await ws.read(p)).content, cells: content.cells }, { base: (await ws.read(p)).rev }); else await ws.create(p, { content }); };`;
    // (notebooks as that sync leaves one that arrived: its synced history, and no record)
    const ARRIVED = `for (const k of ["notebooks", "boards"]) m.registerJournalWriter(k); await ws.activateJournal(); m.hist.DOC_SYNC.on = true;
      let fails = null; const load = async () => ({ ...m.hist, journalClasses: (s) => { const { JournalStore, ...rest } = m.hist.journalClasses(s); return { ...rest, JournalStore: class extends JournalStore { async load() { if (this.id === fails) throw new Error("a test's"); return super.load(); } } }; } });
      m.installAgentHistory({ load, db: () => m.openHistoryDb(), IdbPatchStore: m.IdbPatchStore, IdbStore: m.IdbStore });
      const arrived = async (p, code) => { await nb(p, [code]); const e = await ws.stat(p), made = await ws.fromHistory(e.ref); await change("notebooks", (s) => s.delete(e.ref), ws.main); await change("entries", (s) => s.put({ ...e, remote: true })); return made ? e.ref : null; };`;
    const show = (P) => P.ev(`(async () => { const o = {}; for (const e of await ws.list("/t72", { recursive: true })) { const c = e.remote ? null : await ws.read(e.path).catch(() => null); o[e.path.slice(4)] = !c ? "(not here)" : e.kind === "notebook" ? c.content.cells.map((x) => x.code + (x.outputs?.length ? ">" + x.outputs[0].text : "")).join() : new TextDecoder().decode(c.content); } return o; })()`);
    const x = await newTab("mf-72x");
    await x.ev(`(async () => { ${START} await ws.mkdir("/t72"); await ran("/t72/ran.ipynb", "old"); await ran("/t72/both.ipynb", "NEW"); await nb("/t72/brought.ipynb", ["of x"]); await put("/t72/newer.txt", "newest, in Cloud"); ${ON} await boot({ device: "dev-72x" }); return true; })()`);
    // (Cloud has had the old result before the new one: only so is it known below which is the older)
    await x.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(x.until(`!!mf.sync`, 15000)); await trySend(x, 90000);
    await x.ev(`(async () => { ${START} await ran("/t72/ran.ipynb", "NEW"); return true; })()`); await trySend(x); await trySend(x);
    const y = await newTab("mf-72y");
    const seen = await y.ev(`(async () => { ${START} await ws.mkdir("/t72"); await ran("/t72/ran.ipynb", "old"); await ran("/t72/both.ipynb", "old");
      ${ARRIVED}
      const refs = [await arrived("/t72/brought.ipynb", "of y"), await arrived("/t72/only.ipynb", "only y"), await arrived("/t72/fails.ipynb", "not made")]; fails = refs[2];
      // (data files as it leaves one whose newer version can't be had, or has no room)
      const older = async (p, t, more) => { await put(p, t); const e = await ws.stat(p); await change("entries", (s) => s.put({ ...e, had: e.size, sha256: "0".repeat(64), size: 99, rev: (e.rev ?? 0) + 1, remote: true, ...more })); };
      const why = { why: "not to be had", at: Date.now() };
      await older("/t72/newer.txt", "older, here", { fetchFailed: { ...why, final: true } }); await older("/t72/lone.txt", "older, only here", { fetchFailed: { ...why, room: { n: 1, next: 0 } } });
      await put("/t72/after.txt", "after");
      ${ON} await boot({ device: "dev-72y" }); const was = await mf.lookOther(); return { arrived: refs.map((r) => !!r), other: was?.other, state: mf.view.state }; })()`);
    ok(J(seen.arrived) === "[true,true,true]" && seen.other?.older === 2 && seen.other.away === 0 && seen.other.others === 0, "72: before the yes: two data files have an older version here, and nothing is only a name", seen);
    await y.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(y.until(`!!mf.sync`, 15000)); await trySend(y); await trySend(y); await trySend(x);
    const got = [await show(x), await show(y)], held = await y.ev(`mf.heldFiles()`), names = Object.keys(got[1]), copy = (of) => names.find((n) => n.startsWith(`/${of} (conflict`));
    ok(got[1]["/ran.ipynb"] === "f()>NEW" && got[0]["/ran.ipynb"] === "f()>NEW" && !copy("ran"), "72: a notebook run again in Cloud, here as it was before: Cloud's newer result, in both", got);
    ok(got.every((o) => o["/both.ipynb"] === "f()>NEW" && o[copy("both")] === "f()>old" && Object.keys(o).filter((n) => n.startsWith("/both")).length === 2), "72: …with another result here than Cloud ever had: which is newer isn't known, so both are kept, once each, in both", got);
    ok(got[0]["/only.ipynb"] === "only y" && got[0]["/brought.ipynb"] === "of x" && got[1][copy("brought")] === "of y" && got[0][copy("brought")] === "of y", "72: one that sync brought and nobody opened here goes to Cloud like any other; where Cloud has another, both are kept", got);
    ok(got[0]["/after.txt"] === "after", "72: …and it holds up no other file", got);
    ok(held.includes("/t72/fails.ipynb") && !("/fails.ipynb" in got[0]), "72: one whose contents couldn't be made out of its history stays here, held", held);
    ok(got[1]["/newer.txt"] === "newest, in Cloud" && got[1][copy("newer")] === "older, here" && got[1]["/lone.txt"] === "older, only here", "72: a data file's older version is still here, under a name, and opens", got[1]);
    ok(held.length === 3 && !Object.values(got[0]).some((t) => /^older/.test(t)), "72: …held: it goes up only by the person's word", { held, x: got[0] });
    await y.ev(`mf.moveHeld()`); await trySend(y); await trySend(x);
    ok(Object.values(await show(x)).filter((t) => /^older/.test(t)).length === 2, "72: …and then it does", await show(x));
    // (one that nobody opened here is its history alone: while the histories can't be read, nothing takes it for a mere name)
    const un = await y.ev(`(async () => { ${START} await nb("/t72/unread.ipynb", ["of y, unread"]); const e = await ws.stat("/t72/unread.ipynb"), made = await ws.fromHistory(e.ref);
      const open = indexedDB.open; window.readAgain = () => { delete indexedDB.open; }; indexedDB.open = function (n, ...a) { if (n === "sagebrush-history") throw new Error("a test's"); return open.call(indexedDB, n, ...a); };
      await change("notebooks", (s) => s.delete(e.ref), ws.main); await change("entries", (s) => s.put({ ...e, remote: true }));
      const C = await ws.cloudFiles(), gone = await C.unname(ws, e.path, e.ident ?? e.ref); return { made: !!made, unread: !!(await ws.contentIds()).unread, gone, still: !!(await ws.stat(e.path)), ref: e.ref }; })()`);
    ok(un.made && un.unread && !un.gone && un.still, "72: a notebook here only as its history, while that can't be read: it doesn't give its name up", un);
    await x.ev(`nb("/t72/unread.ipynb", ["of x"])`); await trySend(x); await trySend(y); await trySend(y);
    const af = await y.ev(`(async () => { readAgain(); const l = (await ws.list("/t72")).filter((e) => e.kind === "notebook" && /unread/.test(e.path)), mine = l.find((e) => e.ref === ${J(un.ref)}); if (mine) await ws.fromHistory(mine.ref);
      return { paths: l.map((e) => e.path).sort(), mine: mine?.path ?? null, text: mine ? (await ws.read(mine.path)).content.cells.map((c) => c.code).join() : null }; })()`);
    ok(af.paths.includes("/t72/unread.ipynb") && af.paths.length === 2 && af.mine !== "/t72/unread.ipynb" && af.text === "of y, unread", "72: …where Cloud has a file of that name: that one comes, and this one is still listed beside it, with its text", af);
    // (one with nothing in it here at all is only a name: it makes way too while that can't be known, and goes once it can)
    const bareNb = await y.ev(`(async () => { ${START} await nb("/t72/bare.ipynb", ["of nobody"]); const { ref, ...e } = await ws.stat("/t72/bare.ipynb");
      await change("notebooks", (s) => s.delete(ref), ws.main); await change("entries", (s) => s.put({ ...e, ref: crypto.randomUUID(), remote: true }));
      const open = indexedDB.open; window.readAgain = () => { delete indexedDB.open; }; indexedDB.open = function (n, ...a) { if (n === "sagebrush-history") throw new Error("a test's"); return open.call(indexedDB, n, ...a); };
      return { unread: !!(await ws.contentIds()).unread }; })()`);
    const bares = `(async () => (await ws.list("/t72")).filter((e) => /bare/.test(e.path)).map((e) => e.path + (e.remote ? "*" : "")).sort())()`;
    await x.ev(`nb("/t72/bare.ipynb", ["of x"])`); await trySend(x); await trySend(y); await trySend(y);
    const b0 = await y.ev(bares); await y.ev(`readAgain()`);
    // (the next sync that has anything to do looks)
    await x.ev(`nb("/t72/next.ipynb", ["next"])`); await trySend(x); await trySend(y); await quiet(y.until(`ws.stat("/t72/next.ipynb").then(Boolean)`, 15000)); await trySend(y);
    await quiet(y.until(`!mf.view.conflicts.some((c) => /bare/.test(c))`, 15000)); // (the line is counted anew a moment after)
    const b1 = await y.ev(bares), says = await y.ev(`mf.view.conflicts`);
    ok(bareNb.unread && b0.length === 2 && b1.join() === "/t72/bare.ipynb" && !says.some((c) => /bare/.test(c)), "72: …one with nothing in it here makes way too, and goes once the histories can be read: no conflict stays", { bareNb, b0, b1, says });
    await closeTab(x); await closeTab(y);
    // (what goes is what the question said: one that sync brought and nobody opened here goes, where its history is here. One
    //  started with no version yet isn't said and stays; nor does one go whose history came between the question and the yes)
    const f = await newTab("mf-72f");
    const f0 = await f.ev(`(async () => { ${START} ${ARRIVED} await ws.mkdir("/t72"); await put("/t72/first.txt", "a");
      const ids = {}; for (const n of ["here", "empty", "late"]) ids[n] = await arrived("/t72/" + n + ".ipynb", n);
      for (const e of await ws.list("/", { recursive: true })) await change("entries", (s) => s.put({ ...e, created: 1 }));
      const db = await m.openHistoryDb(), rows = await new Promise((ok) => { const q = db.transaction("history").objectStore("history").getAll(); q.onsuccess = () => ok(q.result); });
      const of = (id) => { const reg = rows.find((r) => r.time === "d:local:" + id); return { m: rows.find((r) => r.nb === reg.nb + reg.v.h && r.time === "m"), j: rows.find((r) => r.nb === reg.nb + reg.v.h && r.time === "j"), all: rows.filter((r) => r.nb === id + ":s1") }; };
      const empty = of(ids.empty), late = of(ids.late); await change("history", (s) => { for (const r of [empty.j, ...empty.all, late.m]) s.delete([r.nb, r.time]); }, db);
      ${ON} await boot({ device: "dev-72f" }); const shown = await mf.lookOther();
      await change("history", (s) => { s.put(late.m); }, db); db.close(); const now = (await mf.lookOther()).other;
      await mf.useHere(shown); return { versions: empty.all.length, said: shown.other.earlyNames, away: shown.other.away, now: now.earlyNames }; })()`);
    await quiet(f.until(`!!mf.sync`, 15000)); await trySend(f); await trySend(f);
    const fk = await f.ev(`mf.heldFiles()`), fu = await f.ev(`Object.keys(mf.sync?.loadBase()?.files ?? {}).filter((p) => /^t72.*(first.txt|here|empty|late)/.test(p)).sort()`);
    ok(f0.versions > 0 && J(f0.said) === J(["/t72/first.txt", "/t72/here.ipynb"]) && f0.away === 1 && f0.now.includes("/t72/late.ipynb"), "72: the question names a notebook nobody opened here whose history is here, not one with none of its history", f0);
    ok(fu.includes("t72/first.txt") && fu.includes("t72/here.ipynb") && !fu.some((p) => /empty|late/.test(p)), "72: …and just those go", { fu, fk });
    ok(fk.includes("/t72/empty.ipynb") && fk.includes("/t72/late.ipynb") && !fk.includes("/t72/here.ipynb") && !fk.includes("/t72/first.txt"), "72: …the one without, and one whose history came after the question, stay here, held", { fu, fk });
    await closeTab(f);
    // (files made before this browser kept who was signed in go too: the question counts those, and none that stays)
    const e = await newTab("mf-72e");
    const n = await e.ev(`(async () => { ${START} const cells = [{ id: "w0", code: "welcome" }]; m.MADE.Welcome = { mode: "python", sha256: await m.madeDigest(cells) };
      await ws.mkdir("/t72"); await put("/t72/a.txt", "a"); await nb("/t72/b.ipynb", ["b"]); await put("/t72/since.txt", "since"); await put("/t72/older.txt", "older");
      const w = await ws.create("/Welcome.ipynb", { content: { mode: "python", cells } }), db = await m.openHistoryDb(); await change("history", (s) => { s.put({ nb: w.ref, time: "v1" }); }, db); db.close();
      const o = await ws.stat("/t72/older.txt"); await change("entries", (s) => s.put({ ...o, had: o.size, sha256: "0".repeat(64), size: 99, rev: (o.rev ?? 0) + 1, remote: true, fetchFailed: { why: "not to be had", at: Date.now(), final: true } }));
      ${ARRIVED} await arrived("/t72/c.ipynb", "nobody opened it here");
      ${ON} await boot({ device: "dev-72e" }); const all = async () => { const { early, earlyNames, older, others } = (await mf.lookOther()).other; return [early, older, others, earlyNames.join()]; }, out = [await all()];
      for (const p of ["/t72", "/t72/a.txt", "/t72/b.ipynb", "/t72/c.ipynb", "/t72/older.txt", "/Welcome.ipynb"]) { const x = await ws.stat(p); await change("entries", (s) => s.put({ ...x, created: 1 })); }
      out.push(await all()); return out; })()`);
    ok(J(n) === J([[0, 1, 0, ""], [3, 1, 0, "/t72/a.txt,/t72/b.ipynb,/t72/c.ipynb"]]), "72: files from before this browser kept who was signed in: the question counts those that go, one that sync brought and nobody opened here too, not a first visit's notebook nor an older version, which stay", n);
    // (a yes to files that stay in this browser is none to files that go to Cloud, nor the other way round)
    const yes = await e.ev(`(async () => { const out = [], me = await m.accountHash(${J(A)}), X = m.other;
      for (const [said, now] of [[false, true], [true, false], [true, true], [false, false]]) { m.TAKE_OVER.on = said; const o = await X.otherSync(ws, me); await X.sayInstead(ws, me, o, () => false); m.TAKE_OVER.on = now; out.push((await X.otherSync(ws, me)).yes, (await X.otherSync(ws, me)).yes); }
      m.TAKE_OVER.on = true; return out; })()`);
    ok(J(yes) === J([false, false, false, false, true, true, true, true]), "72: a yes given to a version that keeps these files in this browser: asked anew by one that sends them to Cloud", yes);
    // (not known whose, and another account has been signed in here since: theirs, perhaps. Those stay; a first visit's
    //  notebook is counted with them)
    const turned = await e.ev(`(async () => { await signAs(${J(B)}); await sleep(20); await signAs(${J(A)}); await sleep(20); await put("/t72/mine.txt", "since then");
      const { early, others } = (await mf.lookOther()).other; await mf.lookOther().then((o) => mf.useHere(o)); return [early, others]; })()`);
    await quiet(e.until(`!!mf.sync`, 15000)); await trySend(e); await trySend(e);
    const kept = await e.ev(`mf.heldFiles()`), up = await e.ev(`Object.keys(mf.sync?.loadBase()?.files ?? {}).filter((p) => /^t72/.test(p)).sort()`);
    ok(J(turned) === "[0,4]" && kept.includes("/t72/a.txt") && kept.includes("/t72/b.ipynb") && !up.includes("t72/a.txt") && !up.includes("t72/b.ipynb") && up.includes("t72/mine.txt"), "72: …but not where another account has been signed in since: whose they are isn't known, they stay held, and this account's own go", { turned, kept, up });
    await closeTab(e);
  }

  // ---- 73. taken over: names in a folder where Cloud has a file, contents that came after the binding, a first visit's notebook
  //      (still nobody's, or changed as another account, or right as Cloud's is written into it), and a sign-out right before it
  {
    const START = `giveKey(${J(PASS)}); const change = (store, f, db = ws.ws) => new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"), q = f(tx.objectStore(store)); tx.oncomplete = () => ok(q?.result ?? null); tx.onerror = () => no(tx.error); });
      const listOnly = async (p) => { const e = await ws.stat(p); await change("entries", (s) => s.put({ ...e, remote: true })); await change(e.kind === "file" ? "fileBytes" : "boards", (s) => s.delete(e.fid ?? e.ref)); };
      const cells = [{ id: "w0", code: "welcome" }]; m.MADE.Welcome = { mode: "python", sha256: await m.madeDigest(cells) };
      const welcome = async () => { const e = await ws.create("/Welcome.ipynb", { content: { mode: "python", cells } }), db = await m.openHistoryDb(); await change("history", (s) => { s.put({ nb: e.ref, time: "v1" }); }, db); db.close(); };
      const say = async (code) => { const r = await ws.read("/Welcome.ipynb"); await ws.write("/Welcome.ipynb", { ...r.content, cells: [{ id: "w0", code }] }, { base: r.rev }); };`;
    const ON = `const ns = (await m.accountHash(${J(A)})) + ":1:" + ws.device; await change("meta", (s) => { s.put({ ns, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(m.PROTO_UNSEALED, "sync:proto"); }); m.TAKE_OVER.on = true;`;
    const run = (P, code) => P.ev(`(async () => { ${START} ${code} })()`);
    const all = (P) => P.ev(`(async () => { const o = {}; for (const e of await ws.list("/", { recursive: true })) if (e.kind !== "folder" && /^.(t73|Welcome)/.test(e.path)) { const t = e.remote ? "(not here)" : await get(e.path); o[e.path] = typeof t === "string" ? t : (t?.cells ?? t?.nodes)?.map((n) => n?.text ?? n).join() ?? null; } return o; })()`);
    const who = (P) => P.ev(`(async () => { const b = await m.readMyFiles(ws); return { first: b?.first?.length ?? 0, held: await mf.heldFiles(), cloud: Object.keys(mf.sync?.loadBase()?.files ?? {}).filter((p) => /^(t73|Welcome)/.test(p)).sort(), state: mf.view.state, line: mf.view.line }; })()`);
    const over = async (P) => { await P.ev(`mf.lookOther().then((o) => mf.useHere(o))`); await quiet(P.until(`!!mf.sync`, 15000)); await trySend(P); await trySend(P); };

    const x = await newTab("mf-73x");
    const is = await x.ev(`m.TAKE_OVER.on`);
    ok(is === true, "73: the switch is on in this version", is);
    await run(x, `await welcome(); await ws.mkdir("/t73"); await put("/t73/e", "a file"); await put("/t73/k", "k of x"); await put("/t73/x.txt", "of x"); ${ON} await boot({ device: "dev-73x" }); return true;`);
    await over(x);
    const wx = await who(x);
    ok(wx.first === 1 && J(wx.cloud) === J(["t73/e", "t73/k", "t73/x.txt"]), "73: what a first visit made isn't the account's with the rest: not sent while nobody has changed it", wx);

    const y = await newTab("mf-73y");
    await run(y, `await ws.mkdir("/t73"); for (const p of ["/t73/e/f.txt", "/t73/e/g/h.txt", "/t73/k/l.txt"]) { await put(p, "?"); await listOnly(p); } await put("/t73/k/real.txt", "real"); await put("/t73/y.txt", "of y");
      await board("/t73/late.board.json", ["came late"]); const e = await ws.stat("/t73/late.board.json"); window.late = await change("boards", (s) => s.get(e.ref)); window.lateRef = e.ref; await listOnly("/t73/late.board.json"); ${ON} await boot({ device: "dev-73y" }); return true;`);
    await over(y); await trySend(x);
    let got = [await all(x), await all(y)];
    ok(got[1]["/t73/e"] === "a file" && got[1]["/t73/x.txt"] === "of x" && got[0]["/t73/y.txt"] === "of y" && !Object.keys(got[1]).some((p) => p.startsWith("/t73/e/")), "73: a folder of names without contents, where Cloud has a file: the file takes its place, and the sync goes on", { got, y: await who(y) });
    ok(Object.values(got[1]).includes("real") && Object.values(got[1]).includes("k of x") && Object.values(got[0]).includes("real"), "73: …one that holds a file too: that file, and Cloud's, are both there", got);
    // (contents that come after the binding: the name is a board from then on)
    await run(y, `const at = await new Promise((r) => { const q = ws.ws.transaction("boards").objectStore("boards"); r(q.keyPath); }); await change("boards", (s) => (at === null ? s.put(late, lateRef) : s.put(late))); return true;`);
    await x.ev(`board("/t73/late.board.json", ["of x"])`); await trySend(x); await trySend(y); await trySend(y);
    got = [await all(x), await all(y)];
    const texts = await run(y, `const out = []; for (const e of await ws.list("/t73", { recursive: true })) if (e.kind === "board") { const c = await ws.contents(e); const t = JSON.stringify(c ?? null); out.push(["came late", "of x"].filter((x) => t.includes(x)).join() || "(not here)"); } return out.sort();`);
    ok(J(texts) === J(["came late", "of x"]), "73: a board whose contents came after all, where Cloud has another: both are there", { texts, got });

    // (a first visit's, changed while another account was signed in)
    const z = await newTab("mf-73z");
    await run(z, `await welcome(); await boot({ device: "dev-73z" }); return true;`); await trySend(z);
    const before = await who(z);
    await run(z, `mf.stop(); await sleep(300); await signAs(${J(B)}); await sleep(20); await say("B's words"); await sleep(20); await signAs(${J(A)}); await sleep(20); await boot({ device: "dev-73z" }); return true;`);
    await trySend(z); await trySend(z); await trySend(x);
    const wz = await who(z);
    ok(before.first === 1 && wz.first === 0 && wz.held.includes("/Welcome.ipynb") && !wz.cloud.includes("Welcome.ipynb") && !(await hasText(x, "B's words")), "73: a first visit's notebook changed while another account was signed in: held, and not sent", { before, wz });

    // (…and changed here just as Cloud's is about to be written into it)
    const w = await newTab("mf-73w");
    await run(w, `await welcome(); await boot({ device: "dev-73w" }); return true;`); await trySend(w);
    await run(w, `const read = ws.read; ws.read = async function (p, o) { if (p === "/Welcome.ipynb" && o?.here && /still/.test(new Error().stack)) { ws.read = read; window.typed = true; await say("typed just then"); } return read.apply(this, arguments); }; return true;`);
    await run(x, `await say("of x"); return true;`); await trySend(x); await trySend(x); await trySend(w); await trySend(w);
    const ww = await all(w), typed = await w.ev(`window.typed === true`);
    ok(typed && Object.values(ww).includes("typed just then") && Object.values(ww).includes("of x"), "73: …changed here just as Cloud's is written into it: both are kept", { typed, ww });

    // (signed out, or another account in, after everything was looked at and right before the change that binds)
    for (const [n, next] of [["o", `""`], ["b", J(B)]]) {
      const p = await newTab("mf-73" + n);
      const r = await run(p, `await put("/t73-${n}.txt", "here"); ${ON} await boot({ device: "dev-73${n}" }); const shown = await mf.lookOther();
        const list = ws.list, locked = ws.locked; let was = 0;
        ws.list = async function (...a) { if (a[0] === "/Trash") { ws.list = list; ws.locked = async function (...f) { ws.locked = locked; was++; await signAs(${next}); return locked.apply(this, f); }; } return list.apply(this, a); };
        await mf.useHere(shown); await sleep(300); const l = await new Promise((r) => { const q = ws.ws.transaction("meta").objectStore("meta").get("sync:current"); q.onsuccess = () => r(q.result); });
        return { was, bound: await m.readMyFiles(ws), off: l?.off ?? false };`);
      ok(r.was === 1 && r.bound === null && !r.off, `73: ${n === "o" ? "signed out" : "another account signed in"} right before this browser is bound: it isn't, and the other sync is as it was`, r);
      await closeTab(p);
    }
    for (const P of [x, y, z, w]) await closeTab(P);
    { const c = await newTab("mf-73c"); await c.ev(`(async () => { giveKey(${J(PASS)}); await boot({ device: "dev-73c" }); return true; })()`); await trySend(c); await c.ev(`(async () => { for (const e of await ws.list("/")) if (/^.(Welcome|t73)/.test(e.path)) await ws.remove(e.path); return true; })()`); await trySend(c); await closeTab(c); }
  }

  // ---- 69. the notebook a first visit makes in every browser (Welcome), nobody's while nobody has changed it
  {
    const what = "60";
    // (one as a page makes it: its record, and its history's one version)
    const START = `giveKey(${J(PASS)}); const cells = [{ id: "w0", code: "welcome" }]; m.MADE.Welcome = { mode: "python", sha256: await m.madeDigest(cells) };
      const made = async () => { const e = await ws.create("/Welcome.ipynb", { content: { mode: "python", cells } }), db = await m.openHistoryDb(); await new Promise((ok, no) => { const tx = db.transaction("history", "readwrite"), s = tx.objectStore("history"); s.put({ nb: e.ref, time: "v1" }); tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); db.close(); return e.ref; };`;
    const is = `(async () => { const b = await m.readMyFiles(ws), l = (await ws.list("/")).filter((e) => /^.Welcome/.test(e.path)); return { view: view().held, first: b.first?.length ?? 0, held: b.held.length, names: l.map((e) => e.path), ref: l[0]?.ref, code: l[0]?.remote ? "(in Cloud)" : (await ws.read("/Welcome.ipynb").catch(() => null))?.content.cells.map((c) => c.code).join() ?? null, there: Object.keys(mf.sync.loadBase()?.files ?? {}).filter((p) => /^Welcome/.test(p)) }; })()`;
    const x = await newTab("mf-69x"), y = await newTab("mf-69y"), z = await newTab("mf-69z");
    const refs = {};
    for (const [n, P] of [["x", x], ["y", y]]) { refs[n] = await P.ev(`(async () => { ${START} const ref = await made(); await put("/own60${n}.txt", "own"); await boot({ device: "dev-60${n}" }); return ref; })()`); await trySend(P); }
    // (the count is read again a moment after a sync)
    for (const P of [x, y]) await quiet(P.until(`view().held === 1`, 5000));
    const a = [await x.ev(is), await y.ev(is)];
    ok(a.every((v, i) => v.first === 1 && v.view === 1 && v.code === "welcome" && v.there.length === 0 && v.ref === refs["xy"[i]]), `${what}: not counted (the file from before is), and never sent`, a);
    await x.ev(`ws.read("/Welcome.ipynb").then((r) => ws.write("/Welcome.ipynb", { ...r.content, cells: [{ id: "w0", code: "welcome, x" }] }, { base: r.rev })).then(() => true)`);
    await trySend(x); await trySend(x); await trySend(y);
    await quiet(y.until(`${is}.then((v) => v.there.length === 1 && v.view === 1)`, 10000));
    const b = [await x.ev(is), await y.ev(is)], trash = await y.ev(`ws.list("/Trash").then((l) => l.map((e) => e.path))`);
    ok(b[0].first === 0 && b[0].view === 1 && b[0].code === "welcome, x" && J(b[0].there) === J(["Welcome.ipynb"]), `${what}: changed, it is a file like others, and goes up without a word`, b[0]);
    ok(J(b[1].names) === J(["/Welcome.ipynb"]) && b[1].view === 1 && (J(b[1].there) === J(["Welcome.ipynb"]) && b[1].code === "welcome, x" && b[1].first === 0 && b[1].ref === refs.y && !trash.length), `${what}: the other browser's own gives way to it: one notebook, the same one still if its text came`, { b: b[1], trash, refs });
    // (changed before My files came here: a file from before)
    const c = await z.ev(`(async () => { ${START} await made(); const r = await ws.read("/Welcome.ipynb"); await ws.write("/Welcome.ipynb", { ...r.content, cells: [{ id: "w0", code: "mine" }] }, { base: r.rev }); await boot({ device: "dev-60z" }); return true; })()`) && (await trySend(z), await quiet(z.until(`view().held === 1`, 5000)), await z.ev(`(async () => ({ view: view().held, first: (await m.readMyFiles(ws)).first ?? null, mine: (await Promise.all((await ws.list("/")).filter((e) => /^.Welcome/.test(e.path) && !e.remote).map((e) => ws.read(e.path).then((r) => r.content.cells[0].code)))).includes("mine") }))()`));
    ok(c.view === 1 && c.first === null && c.mine, `${what}: one changed before: held and counted, as any file from before`, c);
    for (const P of [z, y, x]) await closeTab(P);
    { const w = await newTab("mf-69w"); await w.ev(`(async () => { giveKey(${J(PASS)}); await boot({ device: "dev-60w" }); return true; })()`); await trySend(w); await w.ev(`ws.remove("/Welcome.ipynb").then(() => true)`); await trySend(w); await closeTab(w); }
  }

  // ---- 45. who is signed in here, and since when (signed-in.ts), on a browser of its own
  {
    const d = await device();
    devices.push(d);
    const p = await d.tab(); await open(p, origins[1].origin + "/");
    const r = await p.ev(`(async () => {
      const s = m.signedIn, me = await m.accountHash(${J(A)}), other = await m.accountHash(${J(B)}), out = {};
      const before = Date.now(); await sleep(5);
      await s.setSignedInHere(${J(A)}); await sleep(5);
      await s.setSignedInHere(${J(B)}, before);
      out.older = s.signedInHere() === me;
      await sleep(5); s.accountAsked(); await sleep(20);
      const between = Date.now(); await sleep(20);
      await s.setSignedInHere(${J(B)}); await sleep(5);
      out.fromAsked = s.awayFrom(me, between);
      const during = Date.now(); await sleep(5);
      await s.setSignedInHere(${J(A)}); await sleep(5);
      out.keptLater = s.awayFrom(me, during, s.awayPast(me, during));
      const past = s.awayPast(me, Date.now());
      out.past = !s.awayFrom(me, during, past);
      out.stays = s.awayFrom(me, during);
      // (more turns than are kept: none of them is lost)
      for (let i = 0; i < 40; i++) { await s.setSignedInHere(${J(C)}); await s.setSignedInHere(${J(A)}); }
      out.kept = JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).length;
      out.oldest = s.awayFrom(me, during) && s.awayFrom(me, between);
      out.still = s.awayFrom(me, during, past);
      // (who has been in: another account changes it for good, also where a tab puts back what was there; the same one doesn't)
      const COUNT = "sagebrush-signed-in-count", seen = s.accountsSeen(), was = localStorage.getItem(COUNT);
      await s.setSignedInHere(null); await s.setSignedInHere(${J(A)});
      out.same = !s.othersSince(seen, me);
      await s.setSignedInHere(${J(B)}); await s.setSignedInHere(${J(A)});
      out.other = s.othersSince(seen, me);
      const then = s.accountsSeen().n;
      localStorage.setItem(COUNT, was); await sleep(200); // (80 changes in no time: the number is ahead of the clock)
      await s.setSignedInHere(${J(B)});
      out.grows = s.accountsSeen().n > then && s.othersSince(seen, me);
      localStorage.clear();
      const none = s.accountsSeen(); await s.setSignedInHere(${J(A)});
      out.first = !s.othersSince(none, me);
      await s.setSignedInHere(${J(B)}); await s.setSignedInHere(${J(A)});
      out.between = s.othersSince(none, me);
      // (60 times signed out and in again as the same one: B's time stays B's alone, and is nobody's where there was none)
      const many = async () => { await sleep(3); const own = Date.now(); await sleep(3); for (let i = 0; i < 60; i++) { await s.setSignedInHere(null); await s.setSignedInHere(${J(A)}); } return own; };
      localStorage.clear(); await s.setSignedInHere(${J(A)}); await sleep(3); await s.setSignedInHere(${J(B)}); await sleep(3);
      const theirs = Date.now(); await sleep(3); await s.setSignedInHere(${J(A)});
      const mine = await many();
      out.theirs = s.awayFrom(me, theirs) && !s.awayFrom(other, theirs) && !s.awayFrom(me, mine) && !s.awayFrom(me, Date.now());
      localStorage.clear(); await s.setSignedInHere(${J(A)}); await many();
      out.alone = !s.awayFrom(me, null);
      return out;
    })()`);
    ok(r.theirs && r.alone, "45: …signed out and in again 60 times: another account's turn before stays that one's, and this one's own stay its own", r);
    ok(r.same && r.other && r.grows, "45: whether another account has been in here since: not for the same one out and in again, for good otherwise, also if a tab puts back what was there before", r);
    ok(r.first && r.between, "45: …the first account ever is no other one, unless one came between", r);
    // (a page opens the files before it has read its account: that one is no other, whichever page reads it first)
    const u = await d.tab(), v = await d.tab();
    await p.ev(`m.signedIn.setSignedInHere(${J(B)}).then(() => true)`);
    for (const P of [u, v]) { await open(P, origins[1].origin + "/"); await P.ev(`(window.seen0 = m.signedIn.accountsSeen(), true)`); }
    const others = (P) => P.ev(`m.accountHash(${J(A)}).then((me) => m.signedIn.othersSince(seen0, me))`);
    // (what one tab writes in localStorage is there for another a few ms later: asked once it is, and red if it never is)
    const COUNT = `localStorage.getItem("sagebrush-signed-in-count")`, missing = [];
    const seen = async (n, ...tabs) => { for (const P of tabs) await P.until(`${COUNT} === ${J(n)}`, 5000).catch(async () => { missing.push([n, await P.ev(COUNT)]); }); };
    await seen(await u.ev(`m.signedIn.setSignedInHere(${J(A)}).then(() => ${COUNT})`), v, p); const early = await others(v); await v.ev(`m.signedIn.setSignedInHere(${J(A)}).then(() => true)`);
    const first = [await others(u), await others(v)];
    await seen(await p.ev(`m.signedIn.setSignedInHere(${J(B)}).then(() => m.signedIn.setSignedInHere(${J(A)})).then(() => ${COUNT})`), u, v);
    const then = [await others(u), await others(v)];
    // (one that was B's, signed out, then A's)
    await p.ev(`m.signedIn.setSignedInHere(${J(B)}).then(() => true)`); await open(u, origins[1].origin + "/");
    await u.ev(`(window.seen0 = m.signedIn.accountsSeen(), m.signedIn.setSignedInHere(${J(B)}).then(() => m.signedIn.setSignedInHere(null)).then(() => m.signedIn.setSignedInHere(${J(A)})).then(() => true))`);
    then.push(await others(u));
    ok(!missing.length && early && !first[0] && !first[1] && then.every((x) => x), "45: …a page's own account, read after it opened the files, is no other one; one that comes later is", { early, first, then, missing });
    // (its first answer is another account: what it has open of this one's isn't its to write, nor what it keeps for later)
    const as = (P, who, at = "") => P.ev(`m.signedIn.setSignedInHere(${J(who)}${at && ", " + at}).then(() => sleep(5))`);
    const fresh = async (P) => { await open(P, origins[1].origin + "/"); await P.ev(`(window.seen0 = m.signedIn.accountsSeen(), true)`); };
    await as(p, B); await as(p, A); await fresh(u);
    await as(u, B);
    const wrong = [await others(u), await u.ev(`m.accountHash(${J(A)}).then((me) => m.signedIn.othersSinceKept(m.signedIn.pageSeen(), me))`)];
    // (…also where that answer is out of date as it comes, and this account is read next)
    await fresh(v); await v.ev(`(window.at0 = m.signedIn.accountAsked(), sleep(5))`); await as(p, A); await as(v, B, "at0"); await as(v, A);
    wrong.push(await others(v));
    // (one that opens the files in this account's turn, though it was another's before: they are its to write)
    await v.ev(`(window.seen0 = m.signedIn.accountsSeen(), true)`); wrong.push(await others(v));
    ok(J(wrong) === "[true,true,true,false]", "45: …a page whose first answer is another account is another's, whoever is in after", wrong);
    // (nobody was in; the answer that comes late says what another page has read meanwhile)
    await as(p, B); await as(p, null); await fresh(v); await v.ev(`(window.at0 = m.signedIn.accountAsked(), sleep(5))`); await as(p, A);
    const lateOwn = [await others(v)]; await as(v, A, "at0"); lateOwn.push(await others(v)); await as(p, B); await as(p, A); lateOwn.push(await others(v));
    ok(J(lateOwn) === "[true,false,true]", "45: …a page's own account is its own also where its answer comes after another page's", lateOwn);
    // (its first answer comes as another page has just written the next account's number, and not yet the rest)
    await fresh(v); await v.ev(`(localStorage.setItem("sagebrush-signed-in-count", Date.now() + 1000 + " somebody-else " + seen0.n), true)`); await as(v, A);
    ok(await others(v), "45: …another account's number, there as a page reads its own first: never taken for its own");
    // (what a page kept while nobody was signed in is for whoever comes in next, also where another account was in before that)
    const next = async (...who) => { await as(p, B); await as(p, null); await fresh(u); await as(u, null); const seen = await u.ev(`m.signedIn.pageSeen()`); await p.ev(`sleep(5)`); for (const w of who) await as(p, w); return p.ev(`m.accountHash(${J(A)}).then((me) => m.signedIn.othersSinceKept(${J(seen)}, me))`); };
    const out = [await next(A), await next(null, A), await next(B, A), await next(B, null, A)];
    ok(J(out) === "[false,false,true,true]", "45: …what was kept while nobody was signed in is the next one's, whoever was in before", out);
    // (this browser's storage full from before the account changes: with room kept for it, and without)
    const full = []; for (const room of [true, false]) full.push(await p.ev(`(async () => {
      const s = m.signedIn, me = await m.accountHash(${J(A)}); localStorage.clear(); await s.setSignedInHere(${J(A)}); await sleep(5);
      const seen = s.accountsSeen(); ${room ? "" : `localStorage.removeItem("sagebrush-signed-in-room");`}
      let n = 0; for (let len = 1 << 20; len; ) try { localStorage.setItem("full-" + n, "x".repeat(len)); n++; } catch { len >>= 1; }
      await s.setSignedInHere(${J(B)}); await sleep(5); const during = Date.now(), r = [s.othersSince(seen, me)]; await sleep(5);
      await s.setSignedInHere(${J(A)}); r.push(s.othersSince(seen, me), s.awayFrom(me, during), s.signedInHere() === me);
      for (let i = 0; i < n; i++) localStorage.removeItem("full-" + i); return r; })()`));
    ok(J(full) === "[[true,true,true,true],[true,true,true,true]]", "45: …with this browser's storage full: another account is seen all the same", full);
    ok(r.older, "45: an answer to a question older than what is known here: left out", r);
    ok(r.fromAsked, "45: another account's turn counts from the first page that asked and had no answer yet", r);
    ok(r.keptLater && r.past && r.stays, "45: another account's turn: counts while it ended after this account's changes were sent, no longer once they are, and stays in the list", r);
    ok(r.kept <= 50 && r.oldest && r.still, "45: …after 80 more turns the list isn't longer than 50, and the oldest still count", r);
  }

  // ---- 91. a sign-out offline that deletes nothing, then another account signed in here: what the person had removed and renamed
  // before is still done in Cloud once they're back, also where nothing here says when (Trash emptied, a new name)
  {
    const p = await newTab("mf-91"), start = `open_("mf-91").then(() => (giveKey(${J(PASS)}), boot({ device: "dev-91" })))`;
    await p.ev(start); await p.ev(`Promise.all(["gone", "emptied", "named", "edited", "kept"].map((n) => put("/d91/" + n + ".txt", n + " one")))`); await trySend(p); await trySend(a);
    await offline(p, true); await p.until(`navigator.onLine === false`);
    await p.ev(`(async () => { const t = await ws.remove("/d91/emptied.txt"); await ws.emptyTrash([t.path]); await ws.remove("/d91/gone.txt"); await ws.rename("/d91/named.txt", "/d91/renamed.txt"); await put("/d91/edited.txt", "edited two"); })()`);
    const r91 = await p.ev(`mf.clear({ read: true, hold: true })`), all = `(async () => { const o = {}; for (const e of await ws.list("/d91")) o[e.path.slice(5)] = await get(e.path); return o; })()`, sorted = (x) => J(Object.fromEntries(Object.entries(x).sort()));
    await p.ev(`signAs(${J(B)}).then(() => sleep(50))`); await offline(p, false); await reload(p, 1); await p.ev(`sleep(50)`);
    await p.ev(`signAs(${J(A)})`); await p.ev(start); await trySend(p); await trySend(a);
    const now = [await a.ev(all), await p.ev(all)], want = sorted({ "edited.txt": "edited two", "kept.txt": "kept one", "renamed.txt": "named one" });
    ok(askedOnly(r91) && now.every((x) => sorted(x) === want), "91: signed out offline, another account signed in here, then the first again: its removals (one whose Trash was emptied too), new name and edit are in Cloud, each once", { r91, now });
    await closeTab(p);
  }

  // ---- 92. what Trash has no room for, and a deletion of this browser's copies that stops half way
  {
    const long = "n".repeat(252), p = await newTab("mf-92"), start = `(giveKey(${J(PASS)}), boot({ device: "dev-92" }))`, trash = `ws.list("/Trash").then((l) => l.length)`;
    await a.ev(`Promise.all([put("/l92/${long}/a.txt", "a"), put("/l92/${long}/${long}/b.txt", "b"), put("/m92/${long}/c.txt", "c"), put("/l92/${long.slice(4)}.txt", "d"), put("/m92/${long.slice(4)}.txt", "e")])`); await trySend(a);
    await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    const had = (await p.ev(`ls()`)).filter((x) => /^\/[lm]92\//.test(x)).length, r92 = await p.ev(`mf.clear({ read: true, hold: true }).catch((e) => String(e.message).slice(0, 60))`), left = await p.ev(`ws.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((x) => /[lm]92/.test(x)).map((x) => x.slice(0, 20)))`), t0 = await p.ev(trash);
    ok(had === 5 && r92.done && left.length === 0 && t0 === 0, "92: folders and files of one long name, so long that Trash has no room for a second: a sign-out deletes them all the same, and none is left in Trash", { had, r92, left, t0 });
    await reload(p, 1); await p.ev(`open_("mf-92")`); await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    const before = await p.ev(`ls()`), there = await a.ev(`ls()`);
    const halfway = await p.ev(`(async () => { const f = ws.remove; let n = 0; ws.remove = function (...x) { return ++n === 4 ? Promise.reject(new Error("the disk is gone")) : f.apply(this, x); }; try { return await mf.clear({ read: true }).then((r) => r, (e) => e.message); } finally { ws.remove = f; } })()`), t1 = await p.ev(trash);
    await trySend(p); await trySend(a);
    ok(halfway === "the disk is gone" && t1 === 0 && J(await p.ev(`ls()`)) === J(before) && J(await a.ev(`ls()`)) === J(there), "92: a sign-out that stops half way: no copy is left in Trash, none is removed in Cloud, and all come back here", { halfway, t1, n: before.length });
    // (one that the person put in Trash has the name, and stays there: so does the file, and it's said)
    const f92 = "/" + "q".repeat(248) + ".txt";
    await p.ev(`put(${J(f92)}, "old").then(() => ws.remove(${J(f92)})).then(() => put(${J(f92)}, "new"))`); await trySend(p); await p.ev(`mf.read.check()`);
    const said = await p.ev(`mf.clear({ read: true, hold: true })`), rest = (await p.ev(`ls()`)).filter((x) => !x.startsWith("/Cloud/")), t2 = await p.ev(trash);
    ok(said.done && J(said.long) === J([f92]) && J(said.trash) === J([f92]) && said.kept === 2 && J(rest) === J([f92 + ":file"]) && (await p.ev(`get(${J(f92)})`)) === "new" && t2 === 1, "92: …and one whose name something in the person's own Trash has: it stays, that is said, and all the others go", { said, rest, t2 });
    // (the same, and Trash can't be read just then)
    await reload(p, 1); await p.ev(`open_("mf-92")`); await p.ev(start); await trySend(p); await p.ev(`mf.read.check()`);
    const all92 = (await p.ev(`ls()`)).filter((x) => !x.startsWith("/Cloud/")).length;
    // (that look alone, after the file was refused twice: putting a file in Trash reads it too)
    const blind = await p.ev(`(async () => { const l = ws.list, r = ws.remove; let no = 0, n = 0; ws.remove = function (x, ...y) { return r.call(this, x, ...y).catch((e) => { if (x === ${J(f92)}) no++; throw e; }); }; ws.list = function (d, ...x) { return d === "/Trash" && no === 2 && !n ? (n++, Promise.reject(new Error("the disk is busy"))) : l.call(this, d, ...x); }; try { return { r: await mf.clear({ read: true, hold: true }).catch((e) => e.message), n }; } finally { ws.list = l; ws.remove = r; } })()`), last = (await p.ev(`ls()`)).filter((x) => !x.startsWith("/Cloud/"));
    ok(all92 > 1 && blind.n === 1 && blind.r.done && J(blind.r.long) === J([f92]) && J(blind.r.trash) === "[]" && J(last) === J([f92 + ":file"]), "92: …and with Trash not to be read just then: nothing is said of Trash, and all the others go", { all92, blind, last });
    await a.ev(`Promise.all(["/l92", "/m92"].map(async (d, i) => { await ws.rename(d, "/x92" + i); await ws.remove("/x92" + i); }))`); await trySend(a);
    await closeTab(p);
  }

  // ---- 90. a sign-out while Cloud hasn't got all that opens these files, or doesn't say so, and a browser that was removed: every
  // copy here stays, with the record and what is kept of Cloud's index, and can be read by the next page too.  (Last: what the
  // store has is changed)
  {
    const HEAD = `v/${vid}/HEAD`, sha = (b) => createHash("sha256").update(Buffer.from(b)).digest(), bytes = async (k) => (await bucket.get(k)).arrayBuffer();
    const packsNow = async () => { const all = []; for (let cursor; ; ) { const l = await bucket.list({ prefix: `v/${vid}/data/`, cursor }); all.push(...l.objects.map((o) => o.key)); if (!l.truncated) return all; cursor = l.cursor; } };
    const quiet = (p) => p.catch((e) => { console.log("  (" + String(e?.message ?? e).slice(0, 200) + ")"); return null; }), names = `ls().then((l) => l.filter((x) => !x.startsWith("/Cloud/")))`;
    // (what this browser keeps of Cloud's index: in the page, and in its storage)
    const caches = `(async () => { const s = mf.sync, page = [...(s.kept?.keys() ?? [])].filter((k) => k.startsWith("index/")).length; await mf.index?.done?.(); if (!mf.index) return page + "+0"; const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-my-files-index"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); try { return page + "+" + await new Promise((ok) => { const r = db.transaction("parts").objectStore("parts").count(); r.onsuccess = () => ok(r.result); }); } finally { db.close(); } })()`;
    // (scene 41's folder, four of one name so long that Trash has no room for a second: gone first, by a short name)
    await a.ev(`signAs(${J(A)})`); await a.ev(`(async () => { const long = "/" + "d".repeat(252); if (await ws.stat(long)) { await ws.rename(long, "/deep-41"); await ws.remove("/deep-41"); } })()`); await quiet(a.ev(`mf.flush()`)); await quiet(a.until(`settled()`, 20000));
    // (…by name: every index file in the page, and every one in its storage)
    const cached = `(async () => { const s = mf.sync, page = [...(s.kept?.keys() ?? [])].filter((k) => k.startsWith("index/")); await mf.index?.done?.(); if (!mf.index) return { page, stored: [] }; const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-my-files-index"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); try { return { page, stored: await new Promise((ok) => { const r = db.transaction("parts").objectStore("parts").getAllKeys(); r.onsuccess = () => ok(r.result.map((k) => JSON.stringify(k))); }) }; } finally { db.close(); } })()`;
    const was = await bytes(HEAD), had = new Set(await packsNow());
    await a.ev(`put("/ninety.txt", "ninety")`); await quiet(a.ev(`mf.flush()`)); await quiet(a.until(`settled()`, 20000)); await a.send("Page.close").catch(() => {});
    const now = await bytes(HEAD), head = JSON.parse(new TextDecoder().decode(now)), index = head.index.map((id) => `v/${vid}/index/${id}`).at(-1), snapshot = `v/${vid}/snapshots/${head.snapshot}`;
    const packs = (await packsNow()).filter((k) => !had.has(k)), were = new Map();
    for (const k of [index, snapshot, ...packs]) were.set(k, await bytes(k));
    const back = async () => { await bucket.put(HEAD, now); for (const [k, b] of were) await bucket.put(k, b, { sha256: sha(b) }); };
    ok(packs.length > 0, "90: the new file is in packs of its own", packs);
    // (`says`: what the page is told, of the requests whose address fits)
    const says = (at, answer) => `(() => { const f = window.fetch; window.fetch = async (u, o) => ${at}.test(String(u?.url ?? u))${/last/.test(answer) ? ` && new Headers(o?.headers).has("range")` : ""} ? (${answer.replace("last", "")}) : f(u, o); })()`;
    const OBJ = `/\\/objects\\/(data|packs?)\\//`, ANY = `/\\/api\\/cloud\\//`, json = (n) => `new Response(JSON.stringify({ error: { code: "x", message: "x" } }), { status: ${n}, headers: { "content-type": "application/json" } })`, html = `new Response("<!doctype html><title>x</title>", { headers: { "content-type": "text/html" } })`;
    const cases = {
      "all is there": {},
      "all is there, and a file is open in a tab": { page: `(mf.h.leave = () => ({ files: ["/ninety.txt"], left: Promise.resolve(["/ninety.txt"]) }), 1)`, some: true },
      "an index file is missing": { make: () => bucket.delete(index) },
      "an index file is missing, and nothing counts as read back": { make: () => bucket.delete(index), page: `(() => { const now = mf.read.files() instanceof Promise; mf.read.files = () => now ? Promise.resolve(new Map()) : new Map(); })()` },
      "an index file is missing, and this browser keeps none": { make: () => bucket.delete(index), page: `(async () => { await mf.index?.drop(); mf.sync.kept?.clear(); })()` },
      "an index file has other bytes": { make: () => bucket.put(index, new Uint8Array(were.get(index).byteLength).fill(7)) },
      "an index file is empty": { make: () => bucket.put(index, new Uint8Array(0)) },
      "the snapshot is missing": { make: () => bucket.delete(snapshot) },
      ...Object.fromEntries(packs.map((k, i) => [`a pack is missing (${i + 1})`, { make: () => bucket.delete(k) }])),
      "a pack is shorter": { make: () => bucket.put(packs[0], were.get(packs[0]).slice(0, -1)) },
      "a pack is empty": { make: () => bucket.put(packs[0], new Uint8Array(0)) },
      "HEAD is an older one": { make: () => bucket.put(HEAD, was) },
      "HEAD names no index file": { make: () => bucket.put(HEAD, J({ ...head, index: [] })) },
      "HEAD is missing": { make: () => bucket.delete(HEAD) },
      ...Object.fromEntries([403, 404, 405, 500, 501].map((n) => [`Cloud answers ${n} about a pack`, { page: says(OBJ, json(n) + "last"), why: n === 404 ? "missing" : "asked" }])),
      "Cloud answers with a web page": { page: says(ANY, html), why: "asked" },
      "Cloud gives a whole pack for a part of it": { page: says(OBJ, `f(u, { ...o, headers: Object.fromEntries([...new Headers(o.headers)].filter(([k]) => k !== "range")) })last`), why: "asked" },
      "a pack's length is right, but its end doesn't come": { page: says(OBJ, `f(u, o).then((r) => new Response(new ReadableStream({}), { status: r.status, headers: r.headers }))last`), why: "asked" },
      "Cloud's answer about a pack names other bytes": { page: says(OBJ, `f(u, o).then(async (r) => { const [, a, b, all] = /^bytes (\\d+)-(\\d+)\\/(\\d+)$/.exec(r.headers.get("content-range")); return new Response(await r.arrayBuffer(), { status: 206, headers: { "content-range": "bytes " + a + "-" + (Number(b) + 1) + "/" + all } }); })last`), why: "missing" },
      "Cloud says nothing about a pack": { page: says(OBJ, `new Promise(() => {})last`), why: "asked" },
      "Cloud isn't reached": { page: says(ANY, `Promise.reject(new TypeError("Failed to fetch"))`), why: "asked" },
      "this browser is offline": { offline: true, why: "asked" },
      "the core is one of before": { page: `(() => { const open = mf.read.o.open; mf.read.o.open = async () => { const r = await open(); return new Proxy(r, { get: (t, k) => k === "packs" ? async () => { throw Object.assign(new Error("Unsupported"), { kind: "Unsupported" }); } : typeof t[k] === "function" ? t[k].bind(t) : t[k] }); }; })()`, why: "page" },
    };
    let n = 0;
    const start = async (i) => { const p = await devices[1].tab(); await open(p, origins[1].origin + "/"); await p.ev(`(m.READ_BACK && (m.READ_BACK.waitMs = 1500), m.MY_FILES.aloneMs = 3000, m.MY_FILES.readMs = 1e9, open_("mf-90-${i}"))`); return p; };
    const synced = async (i) => { const p = await start(i); await p.ev(`(giveKey(${J(PASS)}), boot({ device: "dev-90" }))`); await quiet(p.ev(`mf.flush()`)); await quiet(p.until(`settled()`, 20000)); await p.ev(`mf.read.check()`); return p; };
    // (the text, as the next page of this browser has it: signed out, and signed in again, without its keys)
    const later = async (i) => { const p = await start(i), out = await p.ev(`signAs("").then(() => get("/ninety.txt"))`); await p.ev(`(dropKey(), boot({ device: "dev-90" }))`).catch(() => {}); await p.ev(`sleep(100)`); const texts = [out, await p.ev(`get("/ninety.txt")`)]; await p.send("Page.close").catch(() => {}); return texts; };
    const ONLY = process.env.ROW_90 ? new RegExp(process.env.ROW_90) : /./;
    for (const [what, { make, page, why = "missing", some, offline: off }] of Object.entries(cases)) if (ONLY.test(what)) {
      const i = ++n, p = await synced(i), before = await p.ev(names);
      if (make) await make();
      if (page) await p.ev(`Promise.resolve(${page}).then(() => 1)`);
      if (off) { await offline(p, true); await p.until(`navigator.onLine === false`); }
      const c0 = await p.ev(caches);
      const r = await p.ev(`(async () => { const sync = mf.sync, seen = sync.agreed().generation, r = await mf.clear({ read: true, hold: true }); return { r, record: sync.agreed()?.generation === seen, text: await get("/ninety.txt"), files: await ${names} }; })()`);
      const c1 = await p.ev(caches);
      if (off) await offline(p, false);
      await back();
      await p.send("Page.close").catch(() => {});
      if (!make && !page && !off) { ok(r.r.done && r.r.wiped > 0 && r.text === null, `90: a sign-out, ${what}: the copies here are deleted, as ever`, r); continue; }
      if (some) { ok(r.r.done && r.r.wiped > 0 && r.text === "ninety", `90: a sign-out, ${what}: that one stays, the others are deleted`, r); continue; }
      const next = await later(i);
      ok(r.text === "ninety" && J(r.files) === J(before) && r.record && !r.r.done && r.r.wiped === 0 && r.r.why === why && next.every((t) => t === "ninety"), `90: a sign-out, ${what}: every copy stays, now and for the next page`, { ...r, files: r.files.length, next });
      if (!/keeps none/.test(what)) ok(parseInt(c1.split("+")[1]) >= parseInt(c0.split("+")[1]), `90: …and what is kept here of the index`, { c0, c1 });
    }
    // (a sync alone, of an older HEAD: what it doesn't name is kept, and the files too)
    if (ONLY.test("a sync")) {
      const i = ++n, p = await synced(i), c0 = await p.ev(cached);
      await bucket.put(HEAD, was); await quiet(p.ev(`mf.sync.sync()`)); const c1 = await p.ev(cached), text = await p.ev(`get("/ninety.txt")`); await back();
      // (those that only the older one names may have come in beside them)
      const gone = { page: c0.page.filter((k) => !c1.page.includes(k)), stored: c0.stored.filter((k) => !c1.stored.includes(k)) };
      // (and before it, all that this volume's HEAD names were in both, at least one of them named by that HEAD alone)
      const older = JSON.parse(new TextDecoder().decode(was)).index, alone = head.index.filter((id) => !older.includes(id));
      const lacks = { page: head.index.filter((id) => !c0.page.includes(`index/${id}`)), stored: head.index.filter((id) => !c0.stored.includes(J([vid, id]))) };
      ok(alone.length > 0 && lacks.page.length === 0 && lacks.stored.length === 0, "90: …before it, every index file HEAD names is kept here, in the page and in its storage", { alone, lacks, c0 });
      ok(gone.page.length === 0 && gone.stored.length === 0 && text === "ninety", "90: a sync that finds an older HEAD: every index file kept here stays, and the files", { gone, c0, c1, text });
      await p.send("Page.close").catch(() => {});
    }
    // (removed: it can't look, so it keeps all, whatever Cloud has. Its access ends all the same, at once)
    for (const [what, make] of Object.entries({ "all is there": null, "an index file is missing": () => bucket.delete(index) })) for (const way of ["at its next look", "told by its page"]) if (ONLY.test("removed " + what)) {
      const i = ++n, p = await synced(i), before = await p.ev(names);
      if (make) await make();
      const c0 = await p.ev(caches);
      const r = await p.ev(`(async () => { const { sync, h } = mf, seen = sync.agreed().generation, need = h.keys.need; let keys = 0, closed = 0, told = null, asked = 0; const close = h.keys.close, f = window.fetch;
        h.keys.close = () => { closed++; return close?.call(h.keys); }; h.keys.forget = async () => { keys++; h.keys.need = async () => "approve"; h.keys.open = async () => { throw new m.NeedsKeys("approve"); }; }; h.removed = (r) => { told = r; }; h.keys.need = async () => "removed";
        window.fetch = (u, o) => { if (/\\/objects\\//.test(String(u?.url ?? u))) asked++; return f(u, o); };
        await ${way === "told by its page" ? "mf.recheck()" : "mf.removed()"}; await sleep(500); const v = view();
        return { told, keys, closed, asked, locked: !sync.unlocked && !mf.sync?.unlocked, state: v.state, need: v.need, record: sync.agreed()?.generation === seen, text: await get("/ninety.txt"), files: await ${names} }; })()`);
      const c1 = await p.ev(caches);
      await back(); await p.send("Page.close").catch(() => {});
      const next = await later(i);
      // (a sign-out then: it says that it can't look, and nothing goes. Another account signed in here: nothing of these is its own.
      //  Approved again, it goes on where it was: what is new comes, what was here is in Cloud as before)
      if (way === "told by its page" && !make) {
        const q = await start(i); await q.ev(`boot({ device: "dev-90" })`);
        const out = await q.ev(`mf.clear({ read: true, hold: true })`), kept = await q.ev(names);
        ok(!out.done && out.wiped === 0 && out.why === "closed" && J(kept) === J(before), "90: a sign-out of a browser that was removed: nothing is deleted, and it says why", { out, kept: kept.length });
        await q.send("Page.close").catch(() => {});
        const w = await devices[0].tab(); await open(w, origins[0].origin + "/"); await w.ev(`open_("mf-90w").then(() => (giveKey(${J(PASS)}), boot({ device: "dev-90w" })))`); await quiet(w.ev(`mf.flush()`));
        await w.ev(`put("/since.txt", "since")`); await quiet(w.ev(`mf.flush()`)); await quiet(w.until(`settled()`, 20000));
        const x = await start(i); await x.ev(`dropKey()`); await x.ev(`boot({ device: "dev-90" })`); await x.ev(`mf.flush(1500)`); const none = await x.ev(`get("/since.txt")`); await x.send("Page.close").catch(() => {});
        const c = await devices[1].tab(); await open(c, origins[1].origin + "/"); await c.ev(`signAs(${J(B)})`);
        const other = await c.ev(`open_("mf-90-${i}").then(() => ls(), (e) => String(e.message))`); await c.ev(`signAs(${J(A)})`); await c.send("Page.close").catch(() => {});
        const y = await synced(i), again = await y.ev(names), since = await y.ev(`get("/since.txt")`); await quiet(w.ev(`mf.flush()`)); const there = await w.ev(`get("/ninety.txt")`);
        ok(none === null, "90: …nothing new reaches it", none);
        ok(typeof other === "string" && /sign in as that account/.test(other), "90: …another account signed in here doesn't get to see these files", other);
        ok(since === "since" && there === "ninety" && before.every((f) => again.includes(f)) && !again.some((f) => /conflict/.test(f) && !before.includes(f)), "90: …approved again, it goes on: what is new comes, and nothing was taken for deleted", { since, there, again: again.length });
        await y.send("Page.close").catch(() => {}); await w.send("Page.close").catch(() => {});
      }
      ok(r.text === "ninety" && J(r.files) === J(before) && r.record && r.told?.wiped === 0 && r.told.kept === before.length && next.every((t) => t === "ninety"), `90: removed, ${way}, ${what}: every copy stays, and can be read without its keys`, { ...r, files: r.files.length, before: before.length, next });
      ok(r.locked && r.state === "locked" && r.keys === 1 && r.closed > 0 && r.asked === 0, `90: …it can't open Cloud's files from then on, and its keys are gone`, { ...r, files: 0, c0, c1 });
    }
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
