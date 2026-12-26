// ci: web-sync.10 order=50 chrome
// My files told of changes made elsewhere (web/workspace/my-files-feed.ts, my-files.ts; the server's end, feed.ts), in
// headless Chromiums, each its own profile and session, against the real /api/cloud/v1 in Miniflare:
//   1. with the timed look off, a file made in one browser is in the other's list within a second of its push; the one that
//      pushed doesn't look again for its own; the other looks once;
//      a kind of news this page doesn't know is passed over;
//   2. two tabs of a browser: one socket;
//   3. nothing changing: looks at Cloud go on, the view is never given out again and the files are never listed as changed;
//   4. the socket cut, and WebSockets refused: the timed look finds the change, and the line says nothing of it;
//   5. WebSockets again: connected by itself; what was missed meanwhile is found by the hello, with the timed look off;
//   6. the browser asleep, its socket dead without a word: awake, one look, and a new socket;
//   7. the feed up, the timed look is rare; what failed is still tried again soon, and what was wrong stays said till then;
//      a notebook's own save, which the workspace's list doesn't tell of, goes up at once all the same, the timed look off;
//   8. signed out: the feed ends, and isn't asked for again.
//
//   CHROME=chromium node web/cloud/sync/test-my-files-feed.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
import { WASM_NAME } from "./cloud-core-pick.mjs";
import { device, deviceOrigin, open } from "../../workspace/cloud-devices.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "../../workspace");
const WASM_FILE = join(here, "../../wasm", WASM_NAME), WASM = existsSync(WASM_FILE);
const A = "f1f1f1f1-0011-4f1f-8f1f-f1f1f1f1f111";
const PASS = "correct horse battery staple, the feed";
const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""));
  if (!c) failures++;
};

const dir = mkdtempSync(join(tmpdir(), "sb-my-files-feed-"));
writeFileSync(join(dir, "entry.ts"), [
  `export { Workspace } from ${J(join(here, "api.ts"))};`,
  `export { MyFiles, MY_FILES, NeedsKeys } from ${J(join(here, "my-files.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { VolumeSync } from ${J(join(here, "cloud-volume.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export { IdbStore } from ${J(join(here, "..", "notebook", "stores.js"))};`,
  `export { FEED } from ${J(join(here, "my-files-feed.ts"))};`,
  `export * as signedIn from ${J(join(here, "signed-in.ts"))};`,
  `export * as coreModule from ${J(join(here, WASM ? "cloud-core-wasm.ts" : "cloud-core-mock.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });

// (?pull=, ?up=: the timed look's two intervals, off unless said)
const PAGE = `<!doctype html><title>my files feed</title><script type="module">
import * as m from "/m.js";
const q = new URLSearchParams(location.search), OFF = 2 ** 30;
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
Object.assign(m.MY_FILES, { pullMs: Number(q.get("pull") ?? OFF), pullUpMs: Number(q.get("up") ?? OFF), settleMs: 150, docMs: 150, docsMs: Number(q.get("docs") ?? 150), countMs: 50, retryMs: 300 });
Object.assign(m.FEED, { firstMs: 400, maxMs: 1500, blockedMs: 1500, checkMs: 1000 });
window.clock = Date.now.bind(Date); // (the real one, whatever a case does to the page's)
window.heads = 0; window.tokens = 0; window.fails = false;
const fetch0 = window.fetch;
window.fetch = (u, i) => { const head = /\\/head$/.test(String(u)); if (head) heads++; if (/\\/token$/.test(String(u))) tokens++; return head && fails ? Promise.resolve(new Response('{"error":{"code":"busy","message":"Cloud is busy"}}', { status: 503 })) : fetch0(u, i); };
window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
${TEST_KEYS}
if (q.has("deaf")) { const B = window.BroadcastChannel; window.BroadcastChannel = class extends B { set onmessage(f) { if (this.name !== "sagebrush-notebooks") super.onmessage = f; } }; }
window.boot = async (pass) => {
  giveKey(pass);
  window.ws = await m.Workspace.open({ name: "mf-ws", mainName: "mf-main" });
  await m.signedIn.setSignedInHere(${J(A)});
  window.changes = 0; ws.watch(() => changes++);
  window.mf = new m.MyFiles({ ws, account: ${J(A)}, core, device: "dev", keys: testKeys(${J(A)}, core) });
  window.views = []; mf.onChange((v) => views.push(v));
  await mf.start();
  // (a tab that doesn't sync opens the volume when it needs it)
  if (!mf.sync.unlocked) await mf.unlock();
  return true;
};
window.put = async (p, t) => { await ws.putFile(p, new TextEncoder().encode(t)); return true; };
// (a notebook's page's own save: its record alone, its entry as it was, told only on the notebooks' channel)
window.nbSave = async (p, code) => { const e = await ws.stat(p), s = new m.IdbStore(ws.main, e.ref), r = await s.loadRecord(), n = changes; const no = await s.save({ ...r, cells: [{ id: "c0", code }], baseRev: r.rev ?? 0 }); return { no: typeof no === "string" ? no : null, told: changes - n, same: (await ws.stat(p)).updated === e.updated }; };
window.nbCode = async (p) => (await ws.read(p).catch(() => null))?.content.cells.map((c) => c.code).join() ?? null;
window.has = async (p) => !!(await ws.stat(p));
window.saved = () => mf.view.holder && mf.view.state === "saved" && mf.view.pending === 0 && !mf.sync.busy;
window.up = () => !!mf.feed?.up;
// (when a file is in this browser's list, by the clock both browsers read)
window.when = (p, ms = 20000) => new Promise((done) => { const t = setTimeout(() => done(null), ms); const see = async () => { if (await has(p)) { clearTimeout(t); off(); done(clock()); } }; const off = ws.watch(see); void see(); });
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [], tabs = [];
try {
  const pages = { "/": { type: "text/html", body: PAGE }, "/m.js": { type: "text/javascript", body: js } };
  if (WASM) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: readFileSync(WASM_FILE) };
  const cookies = [await h.signIn(A), await h.signIn(A)];
  for (const cookie of cookies) { origins.push(await deviceOrigin({ target: h.url, cookie, pages })); devices.push(await device()); }
  const load = async (P, i, search = "") => { await open(P, `${origins[i].origin}/?r=${Date.now()}${search}`); await P.ev(`boot(${J(PASS)})`); };
  const a = await devices[0].tab(), b = await devices[1].tab();
  tabs.push(a, b);
  await load(a, 0); await load(b, 1);
  for (const P of [a, b]) await P.until(`saved() && up()`);
  const put = (P, p) => P.ev(`put(${J(p)}, "text of " + ${J(p)})`);
  /** `p` made in `from`: how long after its push ended there it was in `to`'s list (null: not there) */
  const reaches = async (from, to, p, ms) => {
    const seen = to.ev(`when(${J(p)}, ${ms ?? 20000})`);
    const pushed = await from.ev(`(async () => { await put(${J(p)}, "x"); while (!saved()) await sleep(5); return clock(); })()`);
    const at = await seen;
    return at === null ? null : at - pushed;
  };

  /** …told (with the timed look off it's there only if it was); the second itself is case 1's */
  const soon = async (from, to, p, msg) => { const late = await reaches(from, to, p); ok(late !== null && late < 5000, msg, late); };

  // ---- 1. told, at once; one look
  {
    await sleep(1500);
    const [ha, hb] = [await a.ev(`heads`), await b.ev(`heads`)];
    ok((await reaches(a, b, "/one.txt")) !== null, "1: the timed look off, a file made in one browser is in the other's list");
    await b.until(`saved()`);
    await sleep(1500);
    const [na, nb] = [(await a.ev(`heads`)) - ha, (await b.ev(`heads`)) - hb];
    // (the other's second: the file it just wrote here is a change here too, and is checked as any other)
    ok(na === 1 && nb <= 2, "1: …the browser that made it asked Cloud once, to push it, and not again for its own; the other once or twice", { na, nb });
    await soon(b, a, "/two.txt", "1: …and the other way");
    // (the best of three: a busy machine is late at times)
    const late = [];
    for (let i = 0; i < 3; i++) late.push((await reaches(a, b, `/second-${i}.txt`)) ?? Infinity);
    ok(Math.min(...late) < 1000, "1: …within a second of its push", late);
    console.log(`     (${late.join(", ")} ms after the push ended)`);
    // (a server newer than this page may tell of more than volumes)
    await b.until(`saved()`);
    await sleep(500);
    const heard = await b.ev(`(async () => { const n = heads; for (const x of [{ t: "something-new", vid: mf.sync.vid, generation: 1e6 }, { t: "volume", of: "a shape not known" }, ["x"]]) mf.feed.ws.onmessage({ data: JSON.stringify(x) }); await sleep(800); return { looks: heads - n, up: up(), state: mf.view.state }; })()`);
    ok(J(heard) === J({ looks: 0, up: true, state: "saved" }), "1: news of a kind this page doesn't know: passed over, the connection kept", heard);
    await soon(a, b, "/after-news.txt", "1: …and the next change is told as before");
  }

  // ---- 2. two tabs, one socket
  {
    const n = origins[1].upgrades(), c = await devices[1].tab();
    tabs.push(c);
    await load(c, 1);
    await c.until(`mf.view.state === "saved"`);
    await sleep(1000);
    ok(origins[1].upgrades() === n && !(await c.ev(`mf.view.holder || up()`)), "2: a second tab opens no socket of its own");
    await soon(a, c, "/tabs.txt", "2: …and shows what the first was told of");
    // (the first gone, the second takes over; said to be saved all along)
    await sleep(500);
    const v = await c.ev(`views.length`);
    await load(b, 1); // (b lets go of the sync, and waits behind c)
    await c.until(`mf.view.holder && saved() && up()`);
    const said = await c.ev(`views.slice(${v}).map((x) => x.line)`);
    ok(said.every((l) => l === "saved"), "2: …the first gone, it takes over without a word", said);
    await c.send("Page.close").catch(() => {});
    await b.until(`mf.view.holder && saved() && up()`);
  }

  // ---- 3. nothing changing: nothing given out
  {
    await load(b, 1, "&pull=300&up=300");
    await b.until(`saved() && up()`);
    await sleep(1000);
    const r = await b.ev(`(async () => { const v = views.length, c = changes, n = heads; await sleep(4000); return { views: views.slice(v), changes: changes - c, looks: heads - n }; })()`);
    ok(r.looks > 5 && r.views.length === 0 && r.changes === 0, "3: looks that find nothing: the view never given out again, no file said to have changed", r);
  }

  // ---- 4. cut, and WebSockets refused: the timed look finds it
  {
    await load(b, 1, "&pull=1500");
    await b.until(`saved() && up()`);
    await sleep(500);
    const v = await b.ev(`views.length`);
    origins[1].sockets("cut");
    await b.until(`!up()`);
    const late = await reaches(a, b, "/cut.txt");
    ok(late !== null && late < 6000 && !(await b.ev(`up()`)), "4: the socket cut and new ones refused: the timed look finds the change", late);
    const said = await b.ev(`views.slice(${v}).map((x) => x.line)`);
    ok(said.every((l) => l === "saved"), "4: …and the line says nothing of it", said);
    await load(b, 1, "&pull=1500");
    await b.until(`saved()`);
    ok(((await reaches(a, b, "/refused.txt")) ?? 1e9) < 6000 && !(await b.ev(`up()`)), "4: a page opened where WebSockets are refused: the same");
  }

  // ---- 5. back by itself; what was missed is found by the hello
  {
    origins[1].sockets("open");
    await load(b, 1);
    await b.until(`saved() && up()`);
    origins[1].sockets("cut");
    await b.until(`!up()`);
    ok((await reaches(a, b, "/missed.txt", 2500)) === null, "5: (cut, with the timed look off: a change isn't seen)");
    const n = await b.ev(`heads`);
    origins[1].sockets("open");
    await b.until(`up()`);
    ok((await b.ev(`when("/missed.txt")`)) !== null, "5: connected again by itself: the change missed meanwhile is there");
    await b.until(`saved()`);
    ok((await b.ev(`heads`)) - n === 1, "5: …with one look");
    await sleep(1000); // (what it wrote here is checked as any change is)
    const m = await b.ev(`heads`), u = origins[1].upgrades();
    origins[1].sockets("cut");
    await b.until(`!up()`);
    origins[1].sockets("open");
    await b.until(`up()`);
    await sleep(500);
    ok((await b.ev(`heads`)) === m && origins[1].upgrades() > u, "5: …and with nothing missed, none");
  }

  // ---- 6. asleep: the socket dead without a word
  {
    origins[1].sockets("silent");
    ok((await reaches(a, b, "/asleep.txt", 2500)) === null && (await b.ev(`up()`)), "6: (the socket dead, and nothing here knows)");
    const n = await b.ev(`heads`), u = origins[1].upgrades();
    // (ten minutes gone by, as on waking; then the page is shown)
    const still = await b.ev(`(() => { const now = Date.now; Date.now = () => now() + 600_000; document.dispatchEvent(new Event("visibilitychange")); return up(); })()`);
    ok(!still, "6: awake after a long sleep: the old socket isn't waited for");
    ok((await b.ev(`when("/asleep.txt")`)) !== null, "6: awake: the change is there");
    await b.until(`up() && saved()`);
    await sleep(500);
    ok(origins[1].upgrades() === u + 1 && (await b.ev(`heads`)) - n <= 2, "6: …one look (and what it wrote here checked, as any change), and one new socket", { heads: (await b.ev(`heads`)) - n, sockets: origins[1].upgrades() - u });
    await soon(a, b, "/awake.txt", "6: …which tells of the next");
    // (awake sooner than that, or on another network: a socket that doesn't answer is replaced)
    origins[1].sockets("silent");
    await b.ev(`(() => { const now = Date.now; Date.now = () => now() + 20_000; dispatchEvent(new Event("online")); return true; })()`);
    await b.until(`!up()`, 8000);
    await b.until(`up()`, 15000);
    await soon(a, b, "/network.txt", "6: the network back: a socket that doesn't answer is replaced");
  }

  // ---- 7. the timed look is rare with the feed up; a failure is tried again soon, and stays said
  {
    await load(b, 1, "&pull=500");
    await b.until(`saved() && up()`);
    await sleep(800);
    const n = await b.ev(`heads`);
    await sleep(2500);
    ok((await b.ev(`heads`)) === n, "7: the feed up, nothing changing: Cloud isn't asked");
    await b.ev(`(fails = true)`);
    const v = await b.ev(`views.length`);
    await put(a, "/busy.txt");
    await b.until(`mf.view.state === "error"`);
    await sleep(2500);
    const r = await b.ev(`({ tries: heads - ${n}, lines: views.slice(${v}).map((x) => x.line) })`);
    ok(r.tries >= 4 && J(r.lines) === J(["couldn't sync: Cloud is busy"]), "7: told of a change, and Cloud failing: tried again and again, said once", r);
    await b.ev(`(fails = false)`);
    await b.until(`saved()`);
    ok(await b.ev(`has("/busy.txt")`), "7: …until it's there");
    // (a file of this browser's own, Cloud failing: the same)
    await b.ev(`(fails = true, views.length = 0, put("/mine.txt", "mine"))`);
    await b.until(`mf.view.state === "error" && mf.view.pending === 1`);
    await sleep(500);
    await b.ev(`(views.length = 0)`);
    await sleep(2500);
    const said = await b.ev(`views.map((x) => x.line)`);
    ok(said.length === 0, "7: a change waiting, and Cloud failing: said once, not again at each try", said);
    await b.ev(`(fails = false)`);
    await b.until(`saved()`);
  }

  // ---- 7, too: a notebook saved by its page
  {
    await load(a, 0); await load(b, 1);
    for (const P of [a, b]) await P.until(`saved() && up()`);
    await a.ev(`ws.create("/page.ipynb", { content: { name: "page", mode: "python", cells: [{ id: "c0", code: "1" }] } }).then(() => true)`);
    const until = async (code, ms = 10000) => b.until(`nbCode("/page.ipynb").then((c) => c === ${J(code)})`, ms).then(() => true, () => false);
    ok(await until("1"), "7: a notebook made in one browser is in the other");
    await a.until(`saved()`);
    for (const code of ["2", "3"]) {
      const how = await a.ev(`nbSave("/page.ipynb", ${J(code)})`);
      ok(how.no === null && how.told === 0 && how.same && (await until(code)), "7: …saved by its page, its entry as it was: in the other browser a moment later, the timed looks off", { how, b: await b.ev(`nbCode("/page.ipynb")`), a: await a.ev(`mf.view`) });
    }
    // (one of its reads slow, the count's say: the sync's own, meanwhile, doesn't take what was known before the save)
    const reads = await a.ev(`(async () => {
      const f = mf.sync.files, c = ws.contents, sha = () => f.sha("page.ipynb"), before = await sha();
      let held = false; ws.contents = async function (e, ...x) { const r = await c.call(this, e, ...x); if (e.path === "/page.ipynb" && !held) { held = true; await new Promise((g) => (window.goOn = g)); } return r; };
      await nbSave("/page.ipynb", "33"); await new Promise((r) => setTimeout(r, 50));
      const one = sha(), two = await Promise.race([sha(), new Promise((r) => setTimeout(r, 1000, "waits"))]);
      goOn(); delete ws.contents;
      return { new: (await one) !== before, same: two === (await one) };
    })()`);
    ok(J(reads) === J({ new: true, same: true }) && (await until("33")), "7: …saved while it's being read for the count: the sync sends what was saved", reads);
    // (saved again and again, as it is typed: the first goes up at once, then one in a while with all that came since, and
    //  what isn't up is said to wait)
    await load(a, 0, "&docs=4000");
    await a.until(`saved() && up()`);
    const run = await a.ev(`(async () => {
      const f = mf.sync.sync.bind(mf.sync), at = [], t0 = performance.now(), wrong = [];
      mf.sync.sync = (...x) => { at.push(Math.round(performance.now() - t0)); return f(...x); };
      for (let i = 0; i < 20; i++) { await nbSave("/page.ipynb", "t" + i); await sleep(300); if (i > 3 && i < 12 && mf.view.state === "saved" && (await mf.sync.pending()).count) wrong.push(i); }
      const during = at.length; while (!saved()) await sleep(20);
      return { during, wrong, last: Math.round(performance.now() - t0) };
    })()`);
    ok(run.during >= 1 && run.during <= 3 && !run.wrong.length && (await until("t19")), "7: …saved twenty times in six seconds: sent two or three times, the last of it too, and never said to be saved while it waits", run);
    // (…and at once as its page goes out of sight)
    const left = await a.ev(`(async () => {
      await nbSave("/page.ipynb", "u1"); while (!saved()) await sleep(20);
      await nbSave("/page.ipynb", "u2"); await sleep(400);
      const waits = mf.view.state, t0 = performance.now();
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange"));
      await sleep(100); while (!saved()) await sleep(20);
      const ms = Math.round(performance.now() - t0); delete document.visibilityState;
      return { waits, ms };
    })()`);
    ok(left.waits === "waiting" && left.ms < 2500 && (await until("u2")), "7: …its page left: what waited goes at once", left);
    // (that channel not there: found by the timed look, the feed up)
    await load(a, 0, "&pull=500&deaf");
    await a.until(`saved() && up()`);
    await a.ev(`nbSave("/page.ipynb", "4")`);
    ok(await until("4", 30000), "7: …and by the timed look alone", { b: await b.ev(`nbCode("/page.ipynb")`), a: await a.ev(`mf.view`) });
  }

  // ---- 8. signed out
  {
    await load(b, 1);
    await b.until(`saved() && up()`);
    const out = await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: cookies[1], origin: h.url } });
    await b.until(`!up()`, 8000);
    const u = origins[1].upgrades(), t = await b.ev(`tokens`);
    await sleep(4000);
    ok(out.status === 200 && origins[1].upgrades() === u && (await b.ev(`tokens`)) === t, "8: signed out: its feed ends, and isn't asked for again");
    ok(await a.ev(`saved() && up()`), "8: …the other browser's goes on");
  }
} catch (e) {
  failures++;
  for (const P of tabs) console.log("     ", J(await P.ev(`({ view: mf.view, up: up(), busy: mf.sync?.busy, heads, on: mf.feed?.on, tries: mf.feed?.tries })`).catch(String)));
  console.log("FAIL", String(e?.stack ?? e).slice(0, 1500));
} finally {
  for (const d of devices) await d.close?.();
  for (const o of origins) await o.close();
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: My files is told of changes, ${count} checks`);
process.exit(failures ? 1 : 0);
