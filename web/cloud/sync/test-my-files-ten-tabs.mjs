// ci: web-sync.12 order=144 chrome
// Ten tabs of one browser, an agent at work in each, all on My files, and a second browser of the same account: nothing
// an agent was told is saved may be lost. Real Chromes (cloud-devices.mjs) with the real workspace, My files, Web Lock,
// BroadcastChannel and storage of the page, against the REAL /api/cloud/v1 in Miniflare (test-harness.mjs startCloud).
// The agents call what an in-page agent's file tools call (Workspace.forAgent): read, write at the revision read, write
// whole, create, rename, remove.
//   1. an agent's edit is of the very file it read: another at that path since (made again, or brought by a sync), at the
//      same revision, is never written over: refused, and both texts are there;
//   1b. a tab that sees late what the one that syncs agreed with Cloud doesn't go on saying that changes wait;
//   2. ten tabs, set up in the first: the others open by themselves; the tab that syncs killed, another goes on by itself;
//   3. ten agents and two in the second browser, at random, while tabs are closed, the tab that syncs is killed (twice),
//      and the first browser loses the network and gets it back: at the end every line an agent was told is saved is in
//      the account's files (or, from a file agents also delete and write over, in Trash or its versions), none that was
//      refused is, every tab says saved, both browsers have what the account has, and every conflict copy is named.
// (The same at random over many seeds, in memory: test-cloud-volume.mjs.)
//
//   [SEED=n] [SECONDS_=n] CHROME=chromium node web/cloud/sync/test-my-files-ten-tabs.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
import { WASM_NAME } from "./cloud-core-pick.mjs";
import { crash, device, deviceOrigin, offline, open } from "../../workspace/cloud-devices.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "../../workspace");
const WASM_FILE = join(here, "../../wasm", WASM_NAME);
const WASM = existsSync(WASM_FILE) ? readFileSync(WASM_FILE) : null;
const A = "f1f1f1f1-0010-4f1f-8f1f-f1f1f1f1f110", PASS = "correct horse battery staple, ten tabs";
const TABS = 10, SECONDS = Number(process.env.SECONDS_ ?? 24);
let seed = Number(process.env.SEED ?? Date.now() % 1e6) >>> 0;
console.log(`SEED=${seed}`);
const random = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const pick = (l) => l[Math.floor(random() * l.length)], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 1500) : ""));
  if (!c) failures++;
};

const dir = mkdtempSync(join(tmpdir(), "sb-ten-tabs-"));
writeFileSync(join(dir, "entry.ts"), [
  `export { LIMITS, Workspace } from ${J(join(here, "api.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { MyFiles, MY_FILES, NeedsKeys } from ${J(join(here, "my-files.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export { VolumeSync } from ${J(join(here, "cloud-volume.ts"))};`,
  `export * as signedIn from ${J(join(here, "signed-in.ts"))};`,
  `export { ${WASM ? "wasmCore" : "mockCore"} as core } from ${J(join(here, WASM ? "cloud-core-wasm.ts" : "cloud-core-mock.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

const PAGE = `<!doctype html><title>ten tabs</title><script type="module">
import * as m from "/m.js";
const enc = new TextEncoder(), dec = new TextDecoder(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
m.MY_FILES.pullMs = 1500; m.MY_FILES.settleMs = 200; m.MY_FILES.countMs = 50; m.MY_FILES.requestMs = 8000; m.MY_FILES.retryMs = 300;
${TEST_KEYS}
window.boot = async (name, device, late = 0) => {
  await m.signedIn.setSignedInHere(${J(A)});
  // (one file is written far more than the 20 times whose versions a workspace keeps: here all of them are, for the last check)
  window.ws = await m.Workspace.open({ name: "ten-ws", mainName: "ten-main", limits: { ...m.LIMITS, maxVersions: 1000 } });
  window.agent = ws.forAgent("agent:" + name);
  window.mf = new m.MyFiles({ ws, account: ${J(A)}, core: m.core, device, keys: testKeys(${J(A)}, m.core),
    ...(late ? { locks: { request: (n, f) => sleep(late).then(() => navigator.locks.request(n, f)) } } : {}) });
  window.lines = [];
  mf.onChange((v) => lines.push((v.holder ? "" : "not yet the one that syncs: ") + v.state));
  await mf.start();
  return view();
};
window.view = () => { const v = mf.view; return { state: v.state, pending: v.pending, holder: v.holder, conflicts: v.conflicts, line: v.line }; };
// (a file's lines: a notebook's are its cells')
const linesOf = (kind, c) => kind === "notebook" ? c.cells.map((x) => x.code).filter(Boolean) : dec.decode(c).split("\\n").filter(Boolean);
const withLines = (p, lines) => p.endsWith(".ipynb") ? { mode: "python", cells: lines.map((code) => ({ code })) } : enc.encode(lines.join("\\n") + "\\n");
const told = async (f) => { try { await f(); return "saved"; } catch (e) { if (!e?.code) throw e; return e.code; } };
window.do_ = {
  // (its thinking between the read and the write: ms)
  edit: (p, line, ms) => told(async () => { const r = await agent.read(p); if (ms) await sleep(ms); await agent.write(p, r.entry.kind === "notebook" ? { ...r.content, cells: [...r.content.cells, { code: line }] } : withLines(p, [...linesOf("file", r.content), line]), { base: r.rev }); }),
  create: (p, line) => told(() => agent.create(p, { content: withLines(p, [line]) })),
  whole: (p, line) => told(() => agent.write(p, withLines(p, [line]))),
  rename: (p, q) => told(() => agent.rename(p, q)),
  remove: (p) => told(() => agent.remove(p)),
};
window.slowly = (ms) => { const list = m.Workspace.prototype.list; ws.list = async (...x) => { const r = await list.apply(ws, x); if (ms) await sleep(ms); return r; }; };
window.paths = async () => (await agent.list("/", { recursive: true })).filter((e) => e.kind !== "folder").map((e) => e.path);
window.files = async () => { const out = {}; for (const e of await ws.list("/", { recursive: true })) if (e.kind !== "folder") { const r = await ws.read(e.path); out[e.path] = linesOf(e.kind, r.content); } return out; };
// (what is kept of files deleted or written over: Trash, and every version of a file)
window.keptToo = async () => {
  const out = [], all = [...(await ws.list("/", { recursive: true })), ...(await ws.list("/Trash", { recursive: true }).catch(() => []))];
  for (const e of all) if (e.kind === "file") {
    if (e.path.startsWith("/Trash")) out.push(...linesOf("file", await ws.contents(e)));
    const vs = await ws.history(e.path).catch(() => []);
    for (let i = 0; i < vs.length; i++) out.push(...linesOf("file", await ws.version(e.path, i)));
  }
  return [...new Set(out)];
};
// (what the account has, by a device that has nothing yet)
window.account = async () => {
  const files = new Map(), store = new Map(), client = new m.CloudClient(""), vid = mf.view.vid;
  const f = { list: async () => new Map(), sha: async () => null, read: async (p) => files.get(p), write: async (p, b) => (files.set(p, new Uint8Array(b)), true), remove: async () => true, rename: async () => "changed" };
  const s = await new m.VolumeSync(f, { vid, client, device: "reader", repo: await m.VolumeSync.open(client, m.core, vid, ${J(PASS)}), store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } }).sync();
  if (s.state !== "idle") throw new Error(JSON.stringify(s));
  return Object.fromEntries([...files].map(([p, b]) => ["/" + p, p.endsWith(".ipynb") ? JSON.parse(dec.decode(b)).cells.map((c) => [c.source].flat().join("")).filter(Boolean) : linesOf("file", b)]));
};
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [], errors = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: WASM };
  for (const cookie of [await h.signIn(A), await h.signIn(A)]) origins.push(await deviceOrigin({ target: h.url, cookie, pages }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  const open_ = [new Set(), new Set()], down = [false, false];
  let opened = 0;
  const tab = async (i, pass, late = 0) => {
    const P = await devices[i].tab(), name = `${"ab"[i]}${++opened}`;
    let gone;
    Object.assign(P, { i, name, busy: null, gone: new Promise((r) => (gone = r)), go: () => { open_[i].delete(P); errors.push(...P.errors); gone("gone"); } });
    await open(P, origins[i].origin + "/");
    if (pass) await P.ev(`giveKey(${J(PASS)})`);
    await P.ev(`boot(${J(name)}, "dev-${"ab"[i]}", ${late})`);
    if (down[i]) await offline(P, true);
    open_[i].add(P);
    return P;
  };
  const settled = `view().state === "saved" && view().pending === 0`;
  const holder = async () => { for (const P of open_[0]) if (await P.ev(`mf.view.holder`)) return P; return null; };
  const net = async (i, on) => { down[i] = !on; for (const P of open_[i]) await offline(P, !on).catch(() => {}); };

  // (b's turn to sync is slow to come, as on a busy machine)
  const a = await tab(0, true), b = await tab(1, true, 800);
  await a.until(settled, 30000);
  await b.until(settled, 30000);
  const said1 = await b.ev(`lines`);
  ok(said1.includes("saved") && !said1.some((l) => l.endsWith(": saved")), "1: opened, and its turn to sync slow to come: \"saved\" isn't said before Cloud was asked", said1);

  // ---- 1. an agent's edit is of the very file it read
  {
    const a2 = await tab(0);
    await a.ev(`do_.create("/again.txt", "the first")`);
    await a.ev(`agent.read("/again.txt").then((r) => { window.was = r; })`);
    await a2.ev(`do_.remove("/again.txt").then(() => do_.create("/again.txt", "made again"))`);
    const r = await a.ev(`agent.write("/again.txt", new TextEncoder().encode("the first, edited\\n"), { base: was.rev }).then(() => "saved", (e) => e.code)`);
    ok(r === "conflict" && J((await a.ev(`files()`))["/again.txt"]) === J(["made again"]), "1: a file read by an agent, deleted and made again in another tab: the agent's edit is refused, the new one stands", { r, files: await a.ev(`files()`) });
    ok((await a.ev(`do_.edit("/again.txt", "and edited")`)) === "saved", "1: …read again, it can be edited");

    await b.until(`files().then((f) => (f["/again.txt"] ?? []).length === 2)`, 30000);
    await net(0, false);
    await a.ev(`do_.create("/both.txt", "made in the first browser")`);
    await a.ev(`agent.read("/both.txt").then((r) => { window.was = r; })`);
    await b.ev(`do_.create("/both.txt", "made in the second")`);
    await b.ev(`mf.flush(20000)`);
    await b.until(settled, 30000);
    // (listing the files is slow in this one: the copy is made while they are listed for the count)
    for (const P of [a, a2]) await P.ev(`slowly(700)`);
    await net(0, true);
    await a.until(`files().then((f) => (f["/both.txt"] ?? [])[0] === "made in the second")`, 30000);
    const late = await a.ev(`agent.write("/both.txt", new TextEncoder().encode("made in the first browser\\nedited\\n"), { base: was.rev }).then(() => "saved", (e) => e.code)`);
    const both = await a.ev(`files()`);
    ok(late === "conflict" && J(both["/both.txt"]) === J(["made in the second"]) && J(both["/both (conflict, dev-a).txt"]) === J(["made in the first browser"]), "1: a file read by an agent, moved aside by a sync for the account's own: the agent's edit is refused, and nothing written over", { late, both });
    await a.until(settled, 30000);
    await sleep(2500);
    const named = await a.ev(`view().conflicts`);
    ok(J(named) === J(["both (conflict, dev-a).txt"]), "1: …and the copy is named to the person, made while the files were being listed", named);
    for (const P of [a, a2]) await P.ev(`slowly(0)`);
    // (the other tab's copy of the store a moment old, as a browser's processes may have it: it has the copy just dealt with,
    //  and not the next one)
    await a2.ev(`{ const get = Storage.prototype.getItem, old = ${J(J(["both (conflict, dev-a).txt"]))}; Storage.prototype.getItem = function (k) { return k.startsWith("sagebrush-myfiles-conflicts:") ? old : get.call(this, k); }; }`);
    await a.ev(`do_.remove("/both (conflict, dev-a).txt")`);
    await net(0, false);
    await a.ev(`do_.edit("/again.txt", "on one side")`);
    await b.ev(`do_.edit("/again.txt", "on the other").then(() => mf.flush(20000))`);
    await net(0, true);
    await a.until(`ws.stat("/again (conflict, dev-a).txt").then((e) => !!e)`, 30000);
    await a.until(settled, 30000);
    await a2.ev(`do_.create("/counted.txt", "counted again")`);
    // (the one dealt with leaves the line once no sync runs)
    await a.until(`JSON.stringify(view().conflicts) === ${J(J(["again (conflict, dev-a).txt"]))}`, 15000).catch(() => {});
    await sleep(1500);
    const kept = await a.ev(`view().conflicts`);
    ok(J(kept) === J(["again (conflict, dev-a).txt"]), "1: …and the next one too, though another tab counts with an older list", kept);
    // (that copy itself changed in both browsers: moved aside, and Cloud's written at its name, slowly, so the files are
    //  counted while nothing is there)
    const COPY = "/again (conflict, dev-a).txt";
    await b.until(`ws.stat(${J(COPY)}).then((e) => !!e)`, 30000);
    await net(0, false);
    await a.ev(`do_.edit(${J(COPY)}, "in the first")`);
    await b.ev(`do_.edit(${J(COPY)}, "in the second").then(() => mf.flush(20000))`);
    await a.ev(`{ const create = ws.create; ws.create = async (p, o) => { if (p === ${J(COPY)}) await new Promise((r) => setTimeout(r, 1200)); return create.call(ws, p, o); }; }`);
    await net(0, true);
    await a.until(`files().then((f) => (f[${J(COPY)}] ?? []).at(-1) === "in the second")`, 30000);
    await a.until(settled, 30000);
    await sleep(1500);
    const two = await a.ev(`view().conflicts`);
    ok(J([...two].sort()) === J(["again (conflict, dev-a) (conflict, dev-a).txt", "again (conflict, dev-a).txt"]), "1: …and a copy changed on both sides: it and the copy of it, both named", two);
    // (the list written over by a tab with an older one, as after a kill: the files say it themselves)
    await a.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-myfiles-conflicts:")).forEach((k) => localStorage.setItem(k, "[]"))`);
    await a.ev(`do_.create("/counted too.txt", "counted once more")`);
    await sleep(1500);
    await a.until(settled, 30000);
    const again = await a.ev(`view().conflicts`), theirs = await b.ev(`view().conflicts`);
    ok(J([...again].sort()) === J([...two].sort()) && !theirs.some((c) => c.includes("dev-a")), "1: …and still, with the kept list of them lost; never in the other browser", { again, theirs });
    a2.go();
    await a2.send("Page.close").catch(() => {});
  }

  // ---- 1b. the tab that syncs writes down what it agreed with Cloud, which another tab sees 300 ms late
  {
    const a3 = await tab(0), h1 = await holder(), other = h1 === a3 ? a : a3;
    await other.until(settled, 30000);
    // (from the first file that comes on, this tab reads the record as it was before, until 300 ms after the last word of it)
    await other.ev(`(() => { const r = mf.sync.record, load = r.load, ch = new BroadcastChannel("sagebrush-my-files-record"); let until = 0; window.waited = false; window.stale = 0;
      r.load = async () => { if (performance.now() < until) stale++; else await load.call(r); };
      const unwatch = ws.watch(() => { until ||= Infinity; });
      ch.onmessage = () => { until = performance.now() + 300; };
      window.late = () => { r.load = load; unwatch(); ch.close(); };
      mf.onChange((v) => { if (v.pending > 0) waited = true; }); })()`);
    await b.ev(`Promise.all([1, 2, 3, 4, 5].map((i) => do_.create("/late-" + i + ".txt", "late " + i))).then(() => mf.flush(20000))`);
    await other.until(`files().then((f) => [1, 2, 3, 4, 5].every((i) => f["/late-" + i + ".txt"]))`, 30000);
    const waited = await other.until(`waited`, 10000).then(() => true, () => false), right = await other.until(settled, 10000).then(() => true, () => false);
    ok(waited && right, "1b: what was agreed with Cloud seen late by another tab: the changes it takes for waiting are counted again, and it says saved", { waited, stale: await other.ev(`stale`), view: await other.ev(`view()`) });
    await other.ev(`late()`);
    // (what the tab that syncs says comes just as this one has counted, before it shows it)
    await other.until(settled, 30000);
    const said = await other.ev(`(async () => { const f = mf.unowned; let came = 0;
      mf.unowned = async (x) => { const r = await f.call(mf, x); delete mf.unowned; void (async () => { for (let i = 0; i < 50; i++) await null; came++; mf.set({ state: "saved" }); })(); return r; };
      mf.set({ state: "syncing" }); mf.recount();
      for (let i = 0; i < 200 && (mf.counting || !came); i++) await new Promise((r) => setTimeout(r, 20));
      return [came, view().state]; })()`);
    ok(J(said) === J([1, "saved"]), "1b: …told that all is saved while it counts, it says so", said);
    a3.go();
    await a3.send("Page.close").catch(() => {});
  }

  // ---- 2. ten tabs, set up in the first; the one that syncs killed
  while (open_[0].size < TABS) await tab(0);
  {
    for (const P of open_[0]) await P.until(`view().state !== "locked"`, 15000).catch(() => {});
    const views = await Promise.all([...open_[0]].map((P) => P.ev(`view()`)));
    ok(views.filter((v) => v.holder).length === 1 && views.every((v) => v.state !== "locked"), "2: ten tabs: one syncs, and all are open", views.map((v) => [v.state, v.holder, v.message]));
    const first = await holder();
    first.go();
    await crash(first);
    let next = null;
    for (let i = 0; i < 100 && !(next = await holder()); i++) await sleep(100);
    const rest = [...open_[0]].find((P) => P !== next);
    await rest.ev(`do_.create("/after-the-kill.txt", "still goes up")`);
    const up = await b.until(`files().then((f) => !!f["/after-the-kill.txt"])`, 30000).then(() => true, () => false);
    ok(!!next && up, "2: the tab that syncs killed: another goes on by itself, and a change goes up", { next: next && (await next.ev(`view()`)) });
    await tab(0);
  }

  // ---- 3. all of them at once
  const said = new Map(), log = [], KEPT = ["/plan.txt", "/plan-2.txt", "/src/main.py", "/src/util.py", "/work.ipynb"], LOOSE = ["/tmp/out.log", "/tmp/scratch.txt"];
  const tally = {};
  let running = true, n = 0;
  const step = async (P) => {
    const line = `line ${++n} by ${P.name}`, all = await P.ev(`paths()`), kept = all.filter((p) => !LOOSE.includes(p) && !p.startsWith("/again") && !p.startsWith("/both") && !p.startsWith("/after") && p !== "/counted.txt");
    const loose = all.filter((p) => LOOSE.includes(p)), what = random();
    const [op, args, told] = what < 0.6 && kept.length ? ["edit", [pick(kept), line, Math.floor(random() * 60)], true]
      : what < 0.72 ? ["create", [random() < 0.4 ? `/own/${P.name}-${n}.txt` : pick(KEPT), line], true]
      : what < 0.78 && kept.some((p) => KEPT.includes(p) && p.endsWith("txt")) ? ["rename", [pick(kept.filter((p) => KEPT.includes(p) && p.endsWith("txt"))), pick(["/plan.txt", "/plan-2.txt"])], false]
      : what < 0.86 ? ["create", [pick(LOOSE), line], true]
      : what < 0.92 && loose.length ? ["edit", [pick(loose), line, 0], true]
      : what < 0.96 && loose.length ? ["whole", [pick(loose), line], true]
      : loose.length ? ["remove", [pick(loose)], false] : [null];
    if (!op) return;
    const r = await P.ev(`do_.${op}(${args.map((x) => J(x)).join(", ")})`);
    log.push(`${P.name}: ${op} ${args.join(" ")}: ${r}`);
    tally[`${op} ${r}`] = (tally[`${op} ${r}`] ?? 0) + 1;
    if (told) said.set(line, { r, path: args[0], loose: LOOSE.includes(args[0]) });
  };
  const work = async (P) => {
    while (running && open_[P.i].has(P)) {
      // (killed in the middle: its agent was told nothing)
      const r = await Promise.race([step(P).then(() => null, (e) => e), P.gone]);
      if (r === "gone") return;
      if (r) throw r;
      await sleep(random() * 150);
    }
  };
  const workers = [], hire = (P) => workers.push(work(P));
  await tab(1);
  for (const P of [...open_[0], ...open_[1]]) hire(P);
  const at = async (share, f) => { await sleep(Math.max(0, start + share * SECONDS * 1000 - Date.now())); log.push(`-- ${f.name}`); await f(); };
  const start = Date.now();
  const leave = async (P, how) => { P.go(); if (how === "kill") await crash(P); else await P.send("Page.close").catch(() => {}); hire(await tab(0)); };
  await at(0.1, async function twoTabsClosed() { const h0 = await holder(); for (const P of [...open_[0]].filter((x) => x !== h0).slice(0, 2)) await leave(P, "close"); });
  await at(0.25, async function theHolderKilled() { const P = await holder(); if (P) await leave(P, "kill"); });
  await at(0.4, async function theNetworkLost() { await net(0, false); });
  await at(0.55, async function aTabKilledOffline() { const h0 = await holder(); await leave([...open_[0]].find((x) => x !== h0), "kill"); });
  await at(0.65, async function theNetworkBack() { await net(0, true); });
  await at(0.7, async function theHolderKilledAgain() { let P = null; for (let i = 0; i < 100 && !P; i++) P = await holder(); if (P) await leave(P, "kill"); });
  await at(0.85, async function theHolderClosed() { const P = await holder(); if (P) await leave(P, "close"); });
  await at(1, async function theEnd() { running = false; });
  await Promise.all(workers);

  // (everything said to be in Cloud, in every tab; then once more, for what the other browser sent last)
  for (let round = 0; round < 3; round++) for (const i of [0, 1]) for (const P of open_[i]) {
    await P.ev(`mf.flush(20000)`);
    await P.until(settled, 60000).catch(async (e) => { throw new Error(`${P.name} not settled: ${J(await P.ev(`view()`))}: ${e.message}`); });
  }
  await sleep(500);
  const tabs = [...open_[0], ...open_[1]], views = await Promise.all(tabs.map((P) => P.ev(`view()`)));
  const [fa, fb, account] = [await tabs[0].ev(`files()`), await b.ev(`files()`), await b.ev(`account()`)];
  const sorted = (f) => J(Object.entries(f).sort(([x], [y]) => (x < y ? -1 : 1)));
  const saved = [...said].filter(([, s]) => s.r === "saved"), live = new Set(Object.values(account).flat()), kept = new Set([...(await tabs[0].ev(`keptToo()`)), ...(await b.ev(`keptToo()`))]);
  console.log(`  ${log.length} steps, ${saved.length} lines told saved: ${J(tally)}`);
  ok(saved.length > 50 && Object.keys(tally).some((k) => k === "edit conflict"), "3: (many edits saved, some refused)", tally);
  const lost = saved.filter(([l, s]) => !live.has(l) && !(s.loose && kept.has(l)));
  ok(lost.length === 0, `3: every line an agent was told is saved is in the account's files, or, deleted or written over by another, in Trash or a version (${lost.length} lost)`, lost.slice(0, 10));
  const wrongly = [...said].filter(([l, s]) => s.r !== "saved" && live.has(l));
  ok(wrongly.length === 0, "3: …and none that was refused", wrongly.slice(0, 10));
  ok(views.every((v) => v.state === "saved" && v.pending === 0) && views.filter((v, i) => tabs[i].i === 0 && v.holder).length === 1, "3: every tab says saved, one of them syncs", views);
  ok(sorted(fa) === sorted(account) && sorted(fb) === sorted(account), "3: both browsers have what the account has", { a: Object.keys(fa).filter((p) => J(fa[p]) !== J(account[p])), b: Object.keys(fb).filter((p) => J(fb[p]) !== J(account[p])), account: Object.keys(account) });
  const copies = Object.keys(account).filter((p) => p.includes("(conflict, dev-")), byWhom = (p) => [...p.matchAll(/\(conflict, dev-(\w)/g)].at(-1)[1];
  const unnamed = copies.filter((p) => !views.some((v, i) => "ab"[tabs[i].i] === byWhom(p) && v.conflicts.includes(p.slice(1))));
  ok(unnamed.length === 0, `3: each of the ${copies.length} conflict copies is named in the browser that made it`, { unnamed, named: views.map((v) => v.conflicts) });
  if (failures) console.log(log.join("\n"));
  for (const P of tabs) errors.push(...P.errors);
  const bad = errors.filter((e) => !/Failed to fetch|NetworkError|net::/.test(e));
  ok(bad.length === 0, "no page exceptions", bad.slice(0, 3));
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 600));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
