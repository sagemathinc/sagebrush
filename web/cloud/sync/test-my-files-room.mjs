// ci: web-sync.10 order=54 chrome
// What of My files a browser holds (web/workspace/my-files-room.ts): real Chromes (cloud-devices.mjs) with the real
// workspace, My files and storage of the page, against the REAL /api/cloud/v1 in Miniflare (test-harness.mjs startCloud).
//   0. how much room there is;
//   1. over it, the files used longest ago are let go of, once read back from Cloud; never a notebook, nor what is kept;
//   2. nor what is open in this tab, another, or on a page of its own; nor anything while a tab doesn't say;
//   3. an editor that read a file before it went saves as ever; a change made elsewhere is a conflict as ever;
//   4. "Keep on this device": a file, a folder, what comes into it; no room for it;
//   5. a file that isn't here, deleted from Trash too: it is gone from the account, and isn't listed again;
//   6. everything kept;
//   7. this browser's copies deleted (a sign-out), with their history: none of them is taken for deleted by the person;
//   8. nothing of this where every file is held.
//
//   [PLANT=<n>] CHROME=chromium node web/cloud/sync/test-my-files-room.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
import { WASM_NAME } from "./cloud-core-pick.mjs";
import { device, deviceOrigin, offline, open } from "../../workspace/cloud-devices.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "../../workspace");
const WASM_FILE = join(here, "../../wasm", WASM_NAME);
const WASM = existsSync(WASM_FILE) ? readFileSync(WASM_FILE) : null;
const A = "f2f2f2f2-0012-4f2f-8f2f-f2f2f2f2f212", PASS = "correct horse battery staple, room";
const J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 1500) : ""));
  if (!c) failures++;
};

const dir = mkdtempSync(join(tmpdir(), "sb-room-"));
writeFileSync(join(dir, "entry.ts"), [
  `export { Workspace, LIMITS } from ${J(join(here, "api.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { MyFiles, MY_FILES, NeedsKeys } from ${J(join(here, "my-files.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export { VolumeSync } from ${J(join(here, "cloud-volume.ts"))};`,
  `export { ROOM, roomOf, oldest, isPhone } from ${J(join(here, "my-files-room.ts"))};`,
  `export { browserLocation } from ${J(join(here, "location-browser.ts"))};`,
  `export { BRING } from ${J(join(here, "bring.ts"))};`,
  `export { bringFrom } from ${J(join(here, "bring-from.ts"))};`,
  `export * as signedIn from ${J(join(here, "signed-in.ts"))};`,
  `export { ${WASM ? "wasmCore" : "mockCore"} as core } from ${J(join(here, WASM ? "cloud-core-wasm.ts" : "cloud-core-mock.ts"))};`,
].join("\n"));
let js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

// (PLANT=<n>: that fault planted, which some check must find)
const PLANTS = [
  ["what a tab has open is let go of all the same", /!open\w*\.has\(f\.path\)/, "true"],
  ["a tab that says nothing isn't heeded", "if ([...said.values()].includes(null))\n      return null;", ""],
  ["contents that come back as they were are another revision", "had === sha ? 0 : 1", "1"],
  ["Trash is emptied without a word", "if (e.cloud && e.ident)", "if (false)"],
  // (looked at twice: as it's counted, and once more as it goes)
  ["what is kept goes like any other", "if (stays(e) || !ours(e))", "if (!ours(e))", /!\(?await kept\(path\)\)?/, "true"],
  ["a file that wasn't read back goes", "sure.get(rel(f.path)) === f.sha", "true"],
  ["a read counts for nothing", /Math\.max\(e\.updated, used\w*\.get\(identOf\w*\(e\)\) \?\? 0\)/, "e.updated"],
];
if (process.env.PLANT) {
  const [what, ...at] = PLANTS[Number(process.env.PLANT) - 1];
  for (let i = 0; i < at.length; i += 2) {
    if (js.split(at[i]).length !== 2) { console.log(`FAIL not one place to plant: ${what}`); process.exit(2); }
    js = js.replace(at[i], () => at[i + 1]);
  }
  console.log(`planted: ${what}`);
}

const PAGE = `<!doctype html><title>room</title><script type="module">
import * as m from "/m.js";
const enc = new TextEncoder(), dec = new TextDecoder(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
m.MY_FILES.pullMs = 1000; m.MY_FILES.settleMs = 100; m.MY_FILES.countMs = 50; m.MY_FILES.requestMs = 8000; m.MY_FILES.retryMs = 300; m.MY_FILES.readMs = 200; m.MY_FILES.askMs = 500; m.MY_FILES.pagesMs = 100; window.rest = m.ROOM.restMs; m.ROOM.restMs = 0;
${TEST_KEYS}
// (what came down of the packs, the files' and the folders')
window.down = 0;
{ const f = window.fetch; window.fetch = async (...x) => { const r = await f(...x); if (/\\/data\\//.test(String(x[0]?.url ?? x[0]))) down += Number(r.headers.get("content-length")) || (await r.clone().arrayBuffer()).byteLength; return r; }; }
window.fetches = []; window.gate = null;
let source = null;
m.BRING.chunk = async () => ({ bringFile: (ws, e, progress) => (fetches.push(e.path), m.bringFrom(ws, e, async (_ws, vid) => {
  const client = new m.CloudClient("");
  client.account = await m.accountHash(${J(A)});
  source ??= testKeys(${J(A)}, m.core).open(vid).then(({ repo }) => ({ client, repo: Object.assign(Object.create(repo), { async read(...x) { const b = await repo.read.apply(this, x), g = gate; if (g) await g(); return b; } }), index: null }));
  return source.catch((x) => { source = null; throw x; });
}, progress)) });
window.opened = []; window.pages = [];
window.boot = async (name, { listOnly = true, silent = false, room = null, open = [] } = {}) => {
  m.MY_FILES.listOnly = listOnly;
  opened = open;
  if (room !== null) localStorage.setItem("sagebrush-myfiles-room", String(room));
  await m.signedIn.setSignedInHere(${J(A)});
  window.ws = await m.Workspace.open({ name: "room-ws", mainName: "room-main" });
  window.mf = new m.MyFiles({ ws, account: ${J(A)}, device: "dev-" + name, keys: testKeys(${J(A)}, m.core), ...(silent ? {} : { open: () => { const f = window.asked; window.asked = null; f?.(); return opened; } }), bring: (e) => m.BRING.chunk().then((c) => c.bringFile(ws, e, () => {})) });
  await mf.start();
  return view();
};
window.M = m;
window.stays = async () => { const C = await ws.cloudFiles(), l = (await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder"); return l.filter((e) => !e.remote).map((e) => e.path).sort(); };
window.keep = async (p, on) => (await ws.cloudFiles()).keep(ws, p, on);
window.big = (p, n = 1000) => ws.putFile(p, crypto.getRandomValues(new Uint8Array(n))).then(() => true);
window.view = () => { const v = mf.view; return { state: v.state, pending: v.pending, conflicts: v.conflicts, line: v.line, over: v.over, coming: v.coming, vid: v.vid, holder: v.holder }; };
window.text = (p) => ws.read(p).then((r) => (r.content instanceof Uint8Array ? dec.decode(r.content) : r.content));
window.put = (p, t) => ws.putFile(p, enc.encode(t)).then(() => true);
window.at = async (p) => { const e = await ws.stat(p); return e ? { remote: !!e.remote, cloud: !!e.cloud, size: e.size, kind: e.kind, updated: e.updated } : null; };
// (what the workspace's stores have: of a file's old versions, and of when files were used)
const inStore = (name, f) => new Promise((y, n) => { const q = indexedDB.open("room-ws"); q.onerror = () => n(q.error); q.onsuccess = () => { const db = q.result, r = f(db.transaction(name).objectStore(name)); r.onsuccess = () => { db.close(); y(r.result); }; r.onerror = () => { db.close(); n(r.error); }; }; });
window.versions = (fid) => inStore("versions", (st) => st.index("byFile").count(IDBKeyRange.bound([fid, -Infinity], [fid, Infinity])));
window.uses = () => inStore("meta", (st) => st.count(IDBKeyRange.bound("myfiles:used:", "myfiles:used:\uffff")));
window.told = (f) => f.then(() => "done", (e) => [e.code, e.message]);
window.names = async () => (await ws.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => e.path).sort();
window.generation = async () => (await new m.CloudClient("").head(mf.view.vid)).generation;
// (the account's files as any other tool sees them: their bytes; \`more\`: written there, as such a tool may)
window.account = async (more) => {
  const files = new Map(), store = new Map(), client = new m.CloudClient(""), vid = mf.view.vid, hex = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const f = { list: async () => new Map(await Promise.all([...files].map(async ([p, b]) => [p, await hex(b)]))), sha: async (p) => (files.has(p) ? hex(files.get(p)) : null), read: async (p) => files.get(p), write: async (p, b) => (files.set(p, new Uint8Array(b)), true), remove: async (p) => files.delete(p), rename: async () => "changed" };
  const sync = new m.VolumeSync(f, { vid, client, device: "tool", repo: await m.VolumeSync.open(client, m.core, vid, ${J(PASS)}), store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } });
  let s = await sync.sync();
  if (more) { for (const [p, t] of Object.entries(more)) files.set(p, enc.encode(t)); s = await sync.sync(); }
  if (s.state !== "idle") throw new Error(JSON.stringify(s));
  return Object.fromEntries([...files].map(([p, b]) => [p, b.length > 10000 ? b.length : dec.decode(b)]).sort(([x], [y]) => (x < y ? -1 : 1)));
};
window.card = () => { const b = document.querySelector(".sb-bring"); return b && { text: b.children[0].textContent, bar: b.children[1].style.display !== "none", again: b.children[2].style.display !== "none" }; };
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [], tabs = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: WASM };
  for (let i = 0; i < 2; i++) { origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(A), pages })); devices.push(await device()); }
  const tab = async (i, o) => {
    const P = await devices[i].tab();
    await open(P, origins[i].origin + "/");
    await P.ev(`giveKey(${J(PASS)})`);
    await P.ev(`boot(${J("ab"[i])}, ${J(o ?? {})})`);
    tabs.push(P);
    return P;
  };
  const settled = `view().state === "saved" && view().pending === 0`;
  const flush = async (P) => { await P.ev(`mf.flush(20000)`); await P.until(settled, 30000); };
  const until = (P, e, ms = 15000) => P.until(e, ms).then(() => true, () => false);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const stays = (P) => P.ev(`stays()`);
  // (a few looks of the tab that syncs, each of which might let go of something)
  const looks = async (P) => { for (let i = 0; i < 3; i++) { await flush(P); await sleep(900); } };

  // ---- 0. how much, by what the browser says
  const a = await tab(0, { room: 1e9 });
  const n = await a.ev(`(() => { const { roomOf, oldest, isPhone } = M, G = 2 ** 30, f = (path, size, used) => ({ path, size, used });
    return [roomOf(null, 100 * G, false) / G, roomOf(null, 5 * G, false) / G, roomOf(null, 100 * G, true) / 2 ** 20, roomOf(null, undefined, false) / 2 ** 20, roomOf("all", 5, true), roomOf(7, 5, true),
      oldest([f("x", 5, 1), f("y", 5, 3), f("z", 5, 2)], 0, 12, 1e9), oldest([f("x", 5, 1), f("y", 5, 3)], 0, 10, 1e9), oldest([f("x", 5, 1), f("y", 5, 2)], 100, 10, 1e9), isPhone({ userAgentData: { mobile: true } }), isPhone({ userAgent: "X11; Linux x86_64" })]; })()`);
  ok(J(n) === J([2, 0.5, 200, 200, null, 7, ["x"], [], ["x", "y"], true, false]), "0: a tenth of what the browser offers, at most 2 GB; 200 MB on a phone or where it isn't said; or what was chosen; what was used longest ago goes first", n);

  const rests = await a.ev(`(() => { const { oldest, ROOM } = M, was = ROOM.restMs, now = Date.now(), f = (path, min) => ({ path, size: 5, used: now - min * 60000 }); ROOM.restMs = rest; try { return [oldest([f("x", 32), f("y", 41)], 0, 1, now), oldest([f("x", 1), f("y", 39)], 0, 1, now)]; } finally { ROOM.restMs = was; } })()`);
  ok(J(rests) === J([["y"], []]), "0: …but none used in the last half hour (a use is written down every ten minutes at most, so that one noted 32 minutes ago may have been used since)", rests);

  // ---- 1. the oldest go, once they are read back from Cloud
  await a.ev(`(async () => { for (let i = 0; i < 8; i++) { await big("/f" + i + ".bin"); await new Promise((r) => setTimeout(r, 5)); } await ws.create("/n.ipynb", { content: { mode: "python", cells: [{ code: "x".repeat(5000) }] } }); await big("/kept/k.bin", 3000); })()`);
  await flush(a);
  const all = await a.ev(`account()`), g0 = await a.ev(`generation()`);
  const [bytes, oldest] = await a.ev(`(async () => {
    const bytes = await Promise.all([0, 1, 2, 3].map((i) => text("/f" + i + ".bin")));
    const { here } = await mf.room.look();
    return [bytes, M.oldest(here.filter((f) => f.path.startsWith("/f")), 0, 5000, Date.now())];
  })()`);
  ok(J(oldest) === J(["/f4.bin", "/f5.bin", "/f6.bin", "/f7.bin"]), "1: a look just after the reads counts them already", oldest);
  ok((await a.ev(`mf.space()`)).taken === 11000, "1: what is here is said", await a.ev(`mf.space()`));
  // (f0 to f3 were read again just now; a file made while no tab could read it back stays)
  await a.ev(`keep("/kept", true)`);
  await sleep(300);
  await a.ev(`mf.setSpace(5000)`);
  ok(await until(a, `stays().then((l) => l.length === 6)`), "1: with room for five, what was used longest ago goes, until there is a little room again", await stays(a));
  ok(J(await stays(a)) === J(["/f0.bin", "/f1.bin", "/f2.bin", "/f3.bin", "/kept/k.bin", "/n.ipynb"]), "1: …what was read since stays, so do what is kept on this device, whatever it takes, and a notebook", await stays(a));
  await looks(a);
  ok((await stays(a)).length === 6 && (await a.ev(`names()`)).length === 10, "1: …no more than that goes, and all are listed", await a.ev(`names()`));
  ok((await a.ev(`generation()`)) === g0 && J(await a.ev(`account()`)) === J(all), "1: …and nothing was sent for it");

  // ---- 2. what is open somewhere stays
  await a.ev(`opened = ["/f0.bin"]`);
  const a2 = await tab(0, { open: ["/f1.bin"] });
  // (a page that shows one document answers for itself)
  await a2.ev(`(() => { const ch = new BroadcastChannel("sagebrush-ps"); ch.onmessage = (e) => { if (e.data?.q) ch.postMessage({ a: e.data.q, from: "page", procs: [{ kind: "other", name: "f2", path: "/f2.bin" }] }); }; window.ps = ch; })()`);
  await a.ev(`mf.setSpace(100)`);
  ok(await until(a, `stays().then((l) => !l.includes("/f3.bin"))`), "2: with room for next to nothing, what no page has open goes", await stays(a));
  await looks(a);
  ok(J(await stays(a)) === J(["/f0.bin", "/f1.bin", "/f2.bin", "/kept/k.bin", "/n.ipynb"]), "2: …what is open here, in another tab or on a page of its own stays", await stays(a));
  const a3 = await tab(0, { silent: true });
  await a.ev(`opened = []`), await a2.ev(`opened = []`);
  await looks(a);
  ok((await stays(a)).includes("/f0.bin"), "2: while a tab doesn't say what it has open, nothing goes", await stays(a));
  await a3.send("Page.close");
  await a2.ev(`ps.close()`);
  await looks(a);
  ok(J(await stays(a)) === J(["/kept/k.bin", "/n.ipynb"]), "2: …and once it is closed, all that isn't kept", await stays(a));

  // (sent, and Cloud's answer to that isn't enough)
  await a.ev(`(() => { const { check } = mf.read; mf.read.check = async () => {}; window.readBack = () => { mf.read.check = check; }; return big("/unread.bin"); })()`);
  await looks(a);
  ok((await stays(a)).includes("/unread.bin") && "unread.bin" in (await a.ev(`account()`)), "2: what was sent and not read back from Cloud yet stays", await stays(a));
  await a.ev(`readBack()`);
  await flush(a);
  ok(await until(a, `stays().then((l) => l.length === 2)`), "2: …until it is", await stays(a));

  // (chosen to go, and while the other tabs are asked what they have open one is kept, a folder too, and one is opened)
  await a.ev(`mf.setSpace(1e9)`);
  // The other tab opens a file after saying which it has open, before the chosen files go.
  await a.ev(`big("/late/other.bin").then(() => big("/late/old.bin"))`);
  await flush(a);
  await a.until(`mf.read.files().then((l) => l.has("late/other.bin") && l.has("late/old.bin"))`, 30000);
  await a.ev(`(window.since = Date.now(), mf.openNow())`);
  await a2.ev(`ws.readUpTo("/late/other.bin", 1000).then(() => opened = ["/late/other.bin"])`);
  const letGo = await a.ev(`mf.read.files().then((l) => mf.sync.letGo(new Map([...l].filter(([p]) => p.startsWith("late/"))), since))`);
  ok(J(letGo) === J(["late/old.bin"]) && (await stays(a)).includes("/late/other.bin"), "2: opened in the other tab after it answered, the file stays", letGo);
  await a2.ev(`opened = []`);
  // (…and one that goes between that tab's look at it and its read is fetched, whether that tab has read it lately or not)
  await a.ev(`big("/late/never.bin")`);
  await flush(a);
  await a.until(`mf.read.files().then((l) => l.has("late/never.bin"))`, 30000);
  for (const name of ["other", "never"]) {
    const p = "/late/" + name + ".bin", rel = J(p.slice(1));
    await a2.ev(`(() => { const { stat } = ws; window.seen = window.go = null; const held = new Promise((r) => { go = r; }); ws.stat = async (...x) => { const e = await stat.apply(ws, x); if (x[0] === ${J(p)} && !seen) { seen = e.remote ? "not here" : "here"; await held; } return e; }; window.reads = ws.read(${J(p)}).then((r) => r.content.length, String).finally(() => { ws.stat = stat; }); return true; })()`);
    await a2.until(`seen`, 10000);
    const seen = await a2.ev(`seen`), went = await a.ev(`mf.read.files().then((l) => mf.sync.letGo(new Map([[${rel}, l.get(${rel})]])))`);
    await a2.ev(`(go(), true)`);
    const n = await a2.ev(`reads`), size = (await a.ev(`at(${J(p)})`)).size;
    ok(seen === "here" && J(went) === J([p.slice(1)]) && n === size, `2: let go of just as the other tab, which had ${name === "never" ? "not " : ""}read it lately, begins to read it: fetched`, { seen, went, n, size });
  }
  await a.ev(`ws.remove("/late/never.bin").then((t) => ws.emptyTrash([t.path]))`);
  await flush(a);
  await a.ev(`big("/late/keep.bin").then(() => big("/late/in/k.bin")).then(() => big("/late/open.bin")).then(() => big("/late/go.bin"))`);
  await flush(a);
  await sleep(600);
  await a.ev(`(fetches.length = 0, window.asked = () => { opened = ["/late/open.bin"]; void keep("/late/keep.bin", true); void keep("/late/in", true); void ws.read("/late/open.bin"); }, mf.setSpace(1), true)`);
  ok(await until(a, `stays().then((l) => !asked && !l.includes("/late/go.bin"))`), "2: chosen to go, one does", await stays(a));
  await looks(a);
  const lates = (await stays(a)).filter((p) => p.startsWith("/late/")), back = await a.ev(`fetches`);
  ok(J(lates) === J(["/late/in/k.bin", "/late/keep.bin", "/late/open.bin"]) && !back.length, "2: …but not those kept, or opened, just then: they never went", { lates, back });
  await a.ev(`(opened = [], keep("/late/keep.bin", false).then(() => keep("/late/in", false)).then(() => ws.remove("/late")).then((t) => ws.emptyTrash([t.path])))`);
  await flush(a);

  // ---- 3. an editor that has read a file before it went
  await a.ev(`mf.setSpace(1e9)`);
  await a.ev(`put("/e.txt", "one").then(() => put("/c.txt", "one"))`);
  await flush(a);
  await a.ev(`Promise.all(["/e.txt", "/c.txt"].map((p) => ws.read(p))).then((l) => { window.revs = l.map((r) => r.rev); })`);
  await a.ev(`mf.setSpace(1)`);
  ok(await until(a, `stays().then((l) => l.length === 2)`), "3: read, and gone from here since", await stays(a));
  const b = await tab(1, { room: 1e9 });
  await b.until(`names().then((l) => l.includes("/c.txt"))`, 30000);
  await b.ev(`text("/c.txt").then(() => put("/c.txt", "elsewhere"))`);
  await flush(b);
  await a.until(`at("/c.txt").then((x) => x.size === 9)`, 30000);
  const w = await a.ev(`(async () => [await told(ws.write("/e.txt", new TextEncoder().encode("two"), { base: revs[0] })), (await told(ws.write("/c.txt", new TextEncoder().encode("two"), { base: revs[1] })))[0]])()`);
  ok(J(w) === J(["done", "conflict"]), "3: saved again, it is fetched and written over as ever, but where it was changed elsewhere, which is a conflict as ever", w);
  await flush(a);
  ok((await a.ev(`account()`))["e.txt"] === "two" && (await a.ev(`account()`))["c.txt"] === "elsewhere", "3: …so the account has both");

  // (an earlier version brought back of a file only listed here, and that undone)
  await a.ev(`mf.setSpace(1e9)`);
  await a.ev(`put("/v.txt", "first")`);
  await flush(a);
  await a.ev(`put("/v.txt", "second")`);
  await flush(a);
  await a.ev(`mf.setSpace(1)`);
  const listed = await until(a, `at("/v.txt").then((x) => x.remote)`);
  const earlier = await a.ev(`(async () => { const h = await mf.history(), l = []; for await (const v of h.versions("v.txt")) if (v) l.push(v); return told(mf.bringBack("/v.txt", l[1]).then((u) => { window.undo = u; })); })()`);
  await flush(a);
  const v1 = (await a.ev(`account()`))["v.txt"];
  const undone = await a.ev(`told(window.undo?.() ?? Promise.reject(new Error("nothing to undo")))`);
  await flush(a);
  ok(listed && earlier === "done" && v1 === "first" && undone === "done" && (await a.ev(`account()`))["v.txt"] === "second", "3: an earlier version of a file only listed here is brought back, and undone", { listed, earlier, v1, undone });
  await a.ev(`ws.remove("/v.txt").then((t) => ws.emptyTrash([t.path]))`);
  await flush(a);

  // ---- 4. kept on this device
  await a.ev(`mf.setSpace(1)`);
  await until(a, `stays().then((l) => l.length === 2)`);
  await a.ev(`ws.rename("/kept", "/mine").then(() => keep("/f1.bin", true))`);
  // (what a list says of a folder that is kept: whether all of it is here)
  const saysOf = () => a.ev(`M.browserLocation(ws, "", () => true).list("/").then((l) => l.filter((x) => x.pinned).map((x) => x.path.slice(1) + " " + x.cached).sort())`);
  await a.ev(`(window.gate = () => new Promise((r) => { window.pass = () => { gate = null; r(); }; }), true)`);
  await sleep(300);
  const some = await saysOf();
  await a.ev(`(window.pass ? pass() : (gate = null), true)`);
  ok(await until(a, `stays().then((l) => l.includes("/f1.bin"))`), "4: a file to be kept on this device comes to it by itself", await stays(a));
  await flush(a);
  ok(J(await saysOf()) === J(["f1.bin all", "mine all"]) && some.includes("f1.bin partial") , "4: …which the list says of it, and of a folder", [some, await saysOf()]);
  await b.until(`names().then((l) => l.includes("/mine/k.bin"))`, 30000);
  await b.ev(`big("/mine/sub/new.bin", 2000)`);
  await flush(b);
  ok(await until(a, `stays().then((l) => l.includes("/mine/sub/new.bin"))`, 30000), "4: …so does what is made elsewhere in a folder that is kept, under its name by now", await stays(a));
  await looks(a);
  ok(J(await stays(a)) === J(["/f1.bin", "/mine/k.bin", "/mine/sub/new.bin", "/n.ipynb"]) && !(await a.ev(`view().coming`)), "4: …and all of it stays", await stays(a));
  ok((await a.ev(`told(keep("/mine/k.bin", false))`))[0] === "invalid", "4: a file in it can't be the exception: said");
  await a.ev(`keep("/mine/k.bin", true).then(() => keep("/mine/k.bin", false))`);
  await a.ev(`keep("/mine", false)`);
  ok(await until(a, `stays().then((l) => l.length === 2)`), "4: no more kept, it goes like any other", await stays(a));
  await a.ev(`(() => { const e = navigator.storage.estimate; navigator.storage.estimate = async () => ({ usage: 95, quota: 100 }); window.real = () => { navigator.storage.estimate = e; }; })()`);
  await a.ev(`keep("/mine", true)`);
  ok(await until(a, `/no room on this device for 2 files you keep here/.test(view().line)`), "4: no room for what is kept: said, with how many", await a.ev(`view()`));
  await a.ev(`navigator.storage.estimate = async () => ({ usage: 0, quota: 1e10 })`);
  await flush(a);
  ok(await until(a, `stays().then((l) => l.includes("/mine/k.bin") && l.includes("/mine/sub/new.bin") && !view().coming)`), "4: …and with room again they come", await a.ev(`view()`));

  // ---- 5. deleted for good while it isn't here
  await flush(a);
  const had = Object.keys(await a.ev(`account()`)).length;
  await a.ev(`ws.remove("/f2.bin").then((t) => ws.emptyTrash([t.path]))`);
  await flush(a);
  await looks(a);
  ok(!(await a.ev(`names()`)).includes("/f2.bin") && !("f2.bin" in (await a.ev(`account()`))) && Object.keys(await a.ev(`account()`)).length === had - 1, "5: a file that isn't here, deleted from Trash too before that was sent: the account has it no more either");
  await offline(a, true);
  await a.ev(`ws.remove("/f3.bin").then(() => ws.emptyTrash())`);
  await sleep(500);
  await offline(a, false);
  await flush(a);
  await looks(a);
  ok(!(await a.ev(`names()`)).includes("/f3.bin") && !("f3.bin" in (await a.ev(`account()`))), "5: …offline too");
  ok(await until(b, `names().then((l) => !l.includes("/f2.bin") && !l.includes("/f3.bin"))`, 30000), "5: …and so the other browser");

  // ---- 6. everything
  await a.ev(`mf.setSpace("all")`);
  ok(await until(a, `Promise.all([stays(), names()]).then(([s, n]) => s.length === n.length)`, 30000), "6: Everything: every file comes", await stays(a));
  ok(J(await a.ev(`Promise.all([0, 1].map((i) => text("/f" + i + ".bin")))`)) === J(bytes.slice(0, 2)), "6: …with the very bytes it had");
  await looks(a);
  ok((await stays(a)).length === (await a.ev(`names()`)).length && (await a.ev(`mf.space()`)).chosen === "all", "6: …and stays");

  // ---- 7. this browser's copies deleted, one of them just fetched
  await a.ev(`mf.setSpace(1)`);
  await until(a, `stays().then((l) => l.length < 6)`);
  await flush(a);
  await a2.send("Page.close");
  // (one that isn't here, with an old version of it that is)
  await a.ev(`mf.setSpace(1e9)`);
  for (const n of ["h", "g"]) await a.ev(`put("/${n}.txt", "before").then(() => ws.write("/${n}.txt", new TextEncoder().encode("after")))`);
  await flush(a);
  const gfid = await a.ev(`ws.stat("/g.txt").then((e) => e.fid)`), ghist = await a.ev(`versions(${J(gfid)})`);
  const hfid = await a.ev(`ws.stat("/h.txt").then((e) => e.fid)`), hist = await a.ev(`versions(${J(hfid)})`);
  await a.ev(`mf.setSpace(1)`);
  const gone = await until(a, `at("/h.txt").then((x) => x.remote)`), kept = await a.ev(`versions(${J(hfid)})`);
  // (and another such, which another browser deletes: its old versions here are nobody's then)
  const away = await until(a, `at("/g.txt").then((x) => x.remote)`), still = await a.ev(`versions(${J(gfid)})`);
  await flush(b); await b.ev(`ws.remove("/g.txt")`); await flush(b); await flush(a);
  const none = await a.ev(`ws.stat("/g.txt").then((e) => !e)`);
  ok(ghist > 0 && away && still === ghist && none && (await a.ev(`versions(${J(gfid)})`)) === 0, "7: a file that isn't here is deleted in another browser: its old versions here go with it", { ghist, away, still, none, now: await a.ev(`versions(${J(gfid)})`) });
  const before = await a.ev(`account()`);
  // (the marks of what was fetched stay, as where a page is closed just before they go)
  await a.ev(`(async () => { mf.setSpace(1e9); const C = await ws.cloudFiles(); await flush0(); await text("/f4.bin"); mf.sync.files.mark = async (l) => l.map(() => false); await mf.flush(20000); })()`.replace("await flush0(); ", ""));
  const marked = await a.ev(`at("/f4.bin")`);
  // (and one deleted for good that the account isn't told of yet)
  await offline(a, true);
  await a.ev(`ws.remove("/f5.bin").then((t) => ws.emptyTrash([t.path]))`);
  delete before["f5.bin"];
  await offline(a, false);
  const cleared = await a.ev(`mf.clear({ hold: true })`);
  const left = await a.ev(`stays()`);
  ok(marked.cloud && !marked.remote && cleared.done && !left.includes("/f4.bin"), "7: the copies here deleted, with one whose mark still says that it was fetched", { marked, cleared, left });
  ok(hist > 0 && gone && kept === hist && (await a.ev(`versions(${J(hfid)})`)) === 0, "7: …and the old versions of one that wasn't here", { hist, gone, kept, now: await a.ev(`versions(${J(hfid)})`) });
  // (no tab goes on until that one is gone)
  await a.send("Page.close");
  const again = await tab(0);
  await again.until(`view().holder`, 30000);
  await again.until(settled, 30000);
  await looks(again);
  ok(J(Object.keys(await again.ev(`account()`))) === J(Object.keys(before)), "7: …the account has every one of them, but for what the person had deleted", { now: Object.keys(await again.ev(`account()`)), before: Object.keys(before) });

  // ---- 8. a browser that holds every file: when each is used isn't written down
  await b.send("Page.close");
  const c = await tab(1, { listOnly: false });
  await c.until(settled, 30000);
  const u0 = await c.ev(`uses()`);
  await c.ev(`put("/u.txt", "used").then(() => text("/u.txt")).then(() => text("/e.txt"))`);
  await sleep(800);
  ok((await c.ev(`uses()`)) === u0 && (await again.ev(`text("/e.txt").then(() => new Promise((r) => setTimeout(r, 800))).then(uses)`)) > 0, "8: in a browser that holds every file, when one is used isn't written down; where some go, it is", { u0, now: await c.ev(`uses()`) });

  const errors = tabs.flatMap((P) => P.errors).filter((e) => !/Failed to fetch|NetworkError|net::/.test(e));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 600));
  for (const P of tabs) console.log(await Promise.race([P.ev(`stays().then((n) => JSON.stringify([view(), n]))`).catch(() => "a tab doesn't answer"), new Promise((r) => setTimeout(r, 2000))]));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
