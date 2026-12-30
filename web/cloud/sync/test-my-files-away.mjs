// ci: web-sync.10 order=52 chrome
// A browser that lists what the account's My files has and fetches a file when it is opened (VolumeOptions.listOnly,
// web/workspace/bring.ts, bring-from.ts, contents.ts install). Real Chromes (cloud-devices.mjs) with the real workspace, My
// files and storage of the page, against the REAL /api/cloud/v1 in Miniflare (test-harness.mjs startCloud): `a` has every
// file, `b` is new, `c` holds only some files in a folder.
//   1. what comes down when `b` opens My files: the list, and next to nothing of the contents;
//   2. each kind of file as it is read, written or copied, by any tab: its contents, the very same, nothing sent for it,
//      and an edit after it goes up; asked for many times at once, fetched once;
//   3. what happens to a file while it is being fetched: changed elsewhere, renamed, deleted;
//   4. offline, or not to be read: said so, with a way to try again; nothing is lost by it;
//   5. a folder with more files than are listed here: said, and all of them stay in the account;
//   6. a file made elsewhere in an empty folder's place: both kept, with the folder's new name shown.
//
//   CHROME=chromium node web/cloud/sync/test-my-files-away.mjs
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
const A = "f1f1f1f1-0011-4f1f-8f1f-f1f1f1f1f111", PASS = "correct horse battery staple, away";
const J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 1500) : ""));
  if (!c) failures++;
};

const dir = mkdtempSync(join(tmpdir(), "sb-away-"));
writeFileSync(join(dir, "entry.ts"), [
  `export { Workspace, LIMITS } from ${J(join(here, "api.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { MyFiles, MY_FILES, NeedsKeys } from ${J(join(here, "my-files.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export { VolumeSync } from ${J(join(here, "cloud-volume.ts"))};`,
  `export { BRING } from ${J(join(here, "bring.ts"))};`,
  `export { bringFrom } from ${J(join(here, "bring-from.ts"))};`,
  `export * as signedIn from ${J(join(here, "signed-in.ts"))};`,
  `export { ${WASM ? "wasmCore" : "mockCore"} as core } from ${J(join(here, WASM ? "cloud-core-wasm.ts" : "cloud-core-mock.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

const PAGE = `<!doctype html><title>away</title><script type="module">
import * as m from "/m.js";
const enc = new TextEncoder(), dec = new TextDecoder(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
m.MY_FILES.pullMs = 1000; m.MY_FILES.settleMs = 100; m.MY_FILES.countMs = 50; m.MY_FILES.requestMs = 8000; m.MY_FILES.retryMs = 300;
${TEST_KEYS}
// (what came down of the packs, the files' and the folders')
window.down = 0;
{ const f = window.fetch; window.fetch = async (...x) => { const r = await f(...x); if (/\\/data\\//.test(String(x[0]?.url ?? x[0]))) down += Number(r.headers.get("content-length")) || (await r.clone().arrayBuffer()).byteLength; return r; }; }
window.fetches = []; window.gate = null;
let source = null;
m.BRING.chunk = async () => ({ bringFile: (ws, e, progress) => (fetches.push(e.path), m.bringFrom(ws, e, async (_ws, vid) => {
  const client = new m.CloudClient("");
  client.account = await m.accountHash(${J(A)});
  source ??= testKeys(${J(A)}, m.core).open(vid).then(({ repo }) => ({ client, repo: { loadIndex: repo.loadIndex.bind(repo), snapshot: repo.snapshot.bind(repo), read: async (...x) => { const b = await repo.read(...x); const g = gate; if (g) await g(); return b; } }, index: null }));
  return source.catch((x) => { source = null; throw x; });
}, progress)) });
window.boot = async (name, { listOnly = false, max = 0 } = {}) => {
  m.MY_FILES.listOnly = listOnly;
  await m.signedIn.setSignedInHere(${J(A)});
  window.ws = await m.Workspace.open({ name: "away-ws", mainName: "away-main", ...(max ? { limits: { ...m.LIMITS, maxFolderEntries: max } } : {}) });
  window.mf = new m.MyFiles({ ws, account: ${J(A)}, core: m.core, device: "dev-" + name, keys: testKeys(${J(A)}, m.core) });
  await mf.start();
  return view();
};
window.view = () => { const v = mf.view; return { state: v.state, pending: v.pending, conflicts: v.conflicts, line: v.line, over: v.over, vid: v.vid, holder: v.holder }; };
window.text = (p) => ws.read(p).then((r) => (r.content instanceof Uint8Array ? dec.decode(r.content) : r.content));
window.put = (p, t) => ws.putFile(p, enc.encode(t)).then(() => true);
window.at = async (p) => { const e = await ws.stat(p); return e ? { remote: !!e.remote, cloud: !!e.cloud, size: e.size, kind: e.kind, updated: e.updated } : null; };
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

const BIG = 5 << 20;
// (as another tool writes it: other spaces, and fields a notebook here has no place for)
const FOREIGN = J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, theirs: { x: 1 } }, cells: [{ cell_type: "code", id: "one", metadata: { tags: ["t"] }, execution_count: null, outputs: [], source: ["1 + 1"] }] }, null, 4);

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [], tabs = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: WASM };
  for (let i = 0; i < 3; i++) { origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(A), pages })); devices.push(await device()); }
  const tab = async (i, o) => {
    const P = await devices[i].tab();
    await open(P, origins[i].origin + "/");
    await P.ev(`giveKey(${J(PASS)})`);
    await P.ev(`boot(${J("abc"[i])}, ${J(o ?? {})})`);
    tabs.push(P);
    return P;
  };
  const settled = `view().state === "saved" && view().pending === 0`;
  const flush = async (P) => { await P.ev(`mf.flush(20000)`); await P.until(settled, 30000); };

  const a = await tab(0);
  await a.until(settled, 30000);
  await a.ev(`(async () => {
    for (const [p, t] of Object.entries({ "/data/a.csv": "1,2,3\\n", "/data/b.csv": "4,5,6\\n", "/data/c.csv": "7\\n", "/data/d.csv": "8\\n", "/data/e.csv": "9\\n", "/data/gone.csv": "to go\\n" })) await put(p, t);
    const big = new Uint8Array(${BIG}); for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
    await ws.putFile("/big.bin", big);
    await ws.create("/note.ipynb", { content: { mode: "sage", cells: [{ code: "factor(12)" }, { type: "markdown", code: "# Two" }] } });
    await ws.create("/plan.board.json", { content: { title: "Plan", nodes: [{ id: "n1", type: "text", x: 0, y: 0, text: "hello" }] } });
    for (let i = 0; i < 12; i++) await put("/many/" + String(i).padStart(2, "0") + ".txt", "of many " + i);
  })()`);
  await flush(a);
  await a.ev(`account({ "foreign.ipynb": ${J(FOREIGN)}, "broken.ipynb": "this is no notebook" }).then(() => true)`);
  await a.until(`names().then((n) => n.includes("/foreign.ipynb"))`, 30000);
  await flush(a);
  const all = await a.ev(`account()`);

  // ---- 1. a new browser
  const b = await tab(1, { listOnly: true });
  await b.until(`names().then((n) => n.length >= ${Object.keys(all).length})`, 30000);
  await b.until(settled, 30000);
  const listed = await b.ev(`names().then((l) => Promise.all(l.map(at)).then((s) => [l, s]))`), down = await b.ev(`down`);
  ok(J(listed[0]) === J(Object.keys(all).map((p) => "/" + p).sort()) && listed[1].every((s) => s.remote && s.cloud), "1: a new browser lists every file of the account, none of them with its contents", listed);
  ok(down < BIG / 10, `1: …and fetched next to none of the ${BIG} bytes for it (${down})`);
  const csv = await b.ev(`at("/data/a.csv")`), csvA = await a.ev(`at("/data/a.csv")`);
  ok(csv.size === 6 && Math.abs(csv.updated - csvA.updated) < 60000, "1: …with its size and when it was changed", { csv, csvA });
  const g0 = await b.ev(`generation()`);

  // ---- 2. each kind, as it is read
  ok((await b.ev(`text("/data/a.csv")`)) === "1,2,3\n", "2: a file read: its contents");
  ok(!(await b.ev(`at("/data/a.csv")`)).remote, "2: …which this browser has from then on");
  const same = await b.ev(`(async () => { const n = fetches.length; const r = await Promise.all([1, 2, 3, 4, 5].map(() => ws.readUpTo("/big.bin", 1e8))); return [fetches.length - n, r.map((x) => x.content.length)]; })()`);
  ok(J(same) === J([1, [BIG, BIG, BIG, BIG, BIG]]), "2: a large one asked for five times at once: fetched once", same);
  const [na, nb] = [await a.ev(`text("/note.ipynb")`), await b.ev(`text("/note.ipynb")`)], code = (d) => d.cells.map((c) => [c.type ?? "code", c.code]);
  ok(J(code(na)) === J(code(nb)) && na.mode === nb.mode, "2: a notebook: its cells and its language", { na, nb });
  const f = await b.ev(`text("/foreign.ipynb")`), board = await b.ev(`text("/plan.board.json")`);
  ok(f.cells[0].code === "1 + 1" && board.title === "Plan" && board.nodes.length === 1, "2: a notebook of another tool's, and a board", { f, board });
  await flush(b);
  await b.ev(`put("/made-in-b.txt", "b")`);
  await flush(b);
  const after = await b.ev(`account()`), { "made-in-b.txt": _, ...rest } = after;
  ok(J(rest) === J(all) && (await b.ev(`generation()`)) === g0 + 1, "2: …and nothing was sent for any of them: the account has every file byte for byte as it was, the other tool's too", { rest, all, g: await b.ev(`generation()`), g0 });
  const marks = await b.ev(`Promise.all(["/data/a.csv", "/big.bin", "/note.ipynb", "/foreign.ipynb", "/plan.board.json"].map(at))`);
  ok(marks.every((x) => x && !x.cloud && !x.remote), "2: …and each is a file like any other here by now", marks);
  await b.ev(`ws.read("/foreign.ipynb").then((r) => ws.write("/foreign.ipynb", { ...r.content, cells: [...r.content.cells, { code: "2 + 2" }] }, { base: r.rev }))`);
  await flush(b);
  await a.until(`text("/foreign.ipynb").then((d) => d.cells.length === 2)`, 30000);
  ok(true, "2: an edit after that goes up, and to the other browser");
  // (written over without being read first: what it said is fetched, and kept as its version)
  await b.ev(`put("/data/b.csv", "over\\n")`);
  const kept = await b.ev(`ws.history("/data/b.csv").then((l) => Promise.all(l.map((_, i) => ws.version("/data/b.csv", i)))).then((l) => l.map((x) => new TextDecoder().decode(x)))`);
  ok(kept.includes("4,5,6\n"), "2: written over without being read: what it said is a version of it", kept);
  const dup = await b.ev(`ws.duplicate("/data/c.csv").then((e) => text(e.path))`);
  ok(dup === "7\n", "2: copied: the copy has its contents", dup);
  const b2 = await tab(1, { listOnly: true });
  ok((await b2.ev(`text("/data/d.csv")`)) === "8\n" && !(await b2.ev(`view().holder`)), "2: read in a tab that isn't the one that syncs");
  await flush(b);
  await b.until(`at("/data/d.csv").then((x) => !x.cloud && !x.remote)`, 30000);
  ok(true, "2: …and the one that syncs has it in its record");

  // ---- 3. something happens to a file while it is fetched
  const hold = (P) => P.ev(`(() => { window.open_ = null; const p = new Promise((r) => (window.open_ = r)); window.gate = () => (window.waiting = true, p); window.waiting = false; })()`);
  const let_ = (P) => P.ev(`(window.gate = null, open_())`);
  await hold(b2);
  await b2.ev(`void (window.r = text("/data/e.csv").catch((e) => e.code))`);
  await b2.until(`waiting`, 15000);
  await a.ev(`put("/data/e.csv", "newer\\n")`);
  await flush(a);
  await b.until(`at("/data/e.csv").then((x) => x.size === 6)`, 30000);
  await let_(b2);
  ok((await b2.ev(`r`)) === "newer\n", "3: changed elsewhere while it was fetched: what it is now", await b2.ev(`r`));
  await hold(b2);
  await b2.ev(`void (window.r = text("/many/00.txt").catch((e) => e.code))`);
  await b2.until(`waiting`, 15000);
  await b.ev(`ws.rename("/many/00.txt", "/moved.txt").then(() => true)`);
  await let_(b2);
  await b2.ev(`r`);
  ok((await b.ev(`text("/moved.txt")`)) === "of many 0", "3: renamed meanwhile: it is there under its new name");
  await hold(b2);
  await b2.ev(`void (window.r = text("/data/gone.csv").catch((e) => e.code))`);
  await b2.until(`waiting`, 15000);
  await b.ev(`ws.remove("/data/gone.csv").then(() => true)`);
  await let_(b2);
  ok((await b2.ev(`r`)) === "missing" && !(await b.ev(`at("/data/gone.csv")`)), "3: deleted meanwhile: it stays deleted, and the reader is told");
  await flush(b);
  ok(!("data/gone.csv" in (await b.ev(`account()`))), "3: …in the account too");

  // ---- 4. offline; a notebook that is none
  for (const P of [b, b2]) await offline(P, true);
  const off = await b2.ev(`told(ws.read("/many/01.txt"))`);
  ok(off[0] === "missing" && /only in Cloud, and this device is offline/.test(off[1]), "4: offline: said so", off);
  await b2.until(`!!card()`, 5000);
  const card = await b2.ev(`card()`);
  ok(/offline/.test(card.text) && card.again && !card.bar, "4: …on the page too, with a way to try again", card);
  ok((await b2.ev(`at("/many/01.txt")`)).remote && (await b2.ev(`text("/data/a.csv")`)) === "1,2,3\n", "4: …it stays listed, and what is here is read as always");
  for (const P of [b, b2]) await offline(P, false);
  await b2.ev(`document.querySelector(".sb-bring button").click()`);
  await b2.until(`at("/many/01.txt").then((x) => !x.remote)`, 15000);
  await b2.until(`!card()`, 5000);
  ok(true, "4: tried again once online: it is here, and the note is gone");
  const broken = await b.ev(`told(ws.read("/broken.ipynb"))`);
  ok(broken[0] === "invalid" && /in Cloud as it was/.test(broken[1]) && (await b.ev(`at("/broken.ipynb")`)).remote, "4: a file with a notebook's name that is none: said so, and left as it is", broken);

  // ---- 5. a folder with more than is listed here
  await flush(a);
  const before = await a.ev(`account()`), inMany = Object.keys(before).filter((p) => p.startsWith("many/")).length;
  const c = await tab(2, { listOnly: true, max: 9 });
  await c.until(`names().then((n) => n.filter((p) => p.startsWith("/many/")).length === 8)`, 30000);
  await c.until(settled, 30000).catch(() => {});
  const line = await c.ev(`view()`);
  ok(inMany > 8 && /too many files to list them all here/.test(line.line) && line.over.includes("many") && line.state === "saved", `5: a folder of ${inMany} files where 8 are listed: said so`, line);
  await c.ev(`(async () => { const l = (await names()).filter((p) => p.startsWith("/many/")); await ws.remove(l[0]); await put("/data/of-c.txt", "c"); return l[0]; })()`).then((p) => { delete before[p.slice(1)]; });
  await flush(c);
  const now = await c.ev(`account()`);
  ok(now["data/of-c.txt"] === "c" && Object.keys(before).every((p) => now[p] === before[p]), "5: what is done here goes up, and what isn't listed stays in the account", { missing: Object.keys(before).filter((p) => now[p] !== before[p]) });

  // An empty folder isn't in the volume. A file made elsewhere now has its name.
  const folder = await b.ev(`ws.mkdir("/local").then((e) => e.fid)`);
  await b.ev(`ws.mkdir("/local (conflict, dev-b)")`);
  await a.ev(`put("/local", "from a")`);
  await flush(a);
  await b.until(`at("/local").then((e) => e?.remote)`, 30000);
  await flush(b);
  const copy = "local (conflict, dev-b 2)";
  await b.until(`view().conflicts.includes(${J(copy)})`, 5000).catch(() => {});
  const moved = await b.ev(`ws.stat("/" + ${J(copy)}).then((e) => e?.fid)`), state = await b.ev(`view()`);
  ok(folder && moved === folder && state.conflicts.includes(copy) && (await b.ev(`text("/local")`)) === "from a", "6: an empty folder whose name Cloud took is kept beside the file and named", { folder, moved, state });
  // (…so is one with nothing in it but folders)
  const inner = await b.ev(`ws.mkdir("/plans").then(() => ws.mkdir("/plans/next")).then((e) => e.fid)`);
  await a.ev(`put("/plans", "of a")`);
  await flush(a);
  await b.until(`at("/plans").then((e) => e?.remote)`, 30000);
  await flush(b);
  await b.until(`view().conflicts.includes("plans (conflict, dev-b)")`, 5000).catch(() => {});
  const nested = { inner: await b.ev(`ws.stat("/plans (conflict, dev-b)/next").then((e) => e?.fid)`), text: await b.ev(`text("/plans")`), conflicts: await b.ev(`view().conflicts`) };
  ok(inner && nested.inner === inner && nested.text === "of a" && nested.conflicts.includes("plans (conflict, dev-b)"), "6: …so is one with nothing in it but folders", nested);

  const errors = tabs.flatMap((P) => P.errors).filter((e) => !/Failed to fetch|NetworkError|net::/.test(e));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 600));
  for (const P of tabs) console.log(await P.ev(`names().then((n) => JSON.stringify([view(), n]))`).catch(() => "a tab doesn't answer"));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
