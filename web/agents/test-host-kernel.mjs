// ci: web-artifacts-hosts.1 order=9 runner=bun
// The page's side of a kernel on a host (page/host-kernel.ts) against a host made of answers, with the notebook's own
// kernel (web/notebook/worker-kernel.js) where it matters: what a dropped connection, a closed page, a second tab, an
// older host or a kernel that ended leaves behind.
//   bun web/agents/test-host-kernel.mjs
import { check, until } from "../../host/test/kit.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
// (this process is every tab: a lock held is held for all of them)
const locks = new Set();
Object.defineProperty(globalThis.navigator, "locks", { configurable: true, value: { async request(name, _o, f) { if (locks.has(name)) return f(null); locks.add(name); try { return await f({ name }); } finally { locks.delete(name); } } } });
globalThis.document ??= { body: { classList: { toggle() {} } } };
globalThis.location ??= new URL("http://127.0.0.1/agents/"); // (what the page's modules touch as they load)
const { HostKernelWorker, movedKernels, ranMark, sameSent, sameText, STOPPED, stopsThere, stopThere, takeBack } = await import("./page/host-kernel.ts");
const { WorkerKernel } = await import("../notebook/worker-kernel.js");
const { ok, done } = check("host-kernel");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PATH = "/proj/a.ipynb";

/** A host: `on` answers a verb ({result} | {error}); undefined: the default here. */
let hosts = 0;
function fakeHost(on = {}) {
  const calls = [], notify = new Set(), state = new Set();
  let up = true, seq = 0;
  const conn = {
    online: () => up, ensure: async () => up,
    onNotify: (f) => (notify.add(f), () => notify.delete(f)), onState: (f) => (state.add(f), () => state.delete(f)),
    async call(m, p) {
      if (!up) return { closed: { code: 1006 } };
      calls.push([m, p]);
      const a = await on[m]?.(p);
      if (a) return a;
      if (m === "fs.home") return { result: { home: "/home/me" } };
      if (m === "kernel.send") seq = p.seq;
      if (m === "kernel.attach") return { result: { id: p.id, n: 0, seq } };
      return { result: {} };
    },
  };
  return { on, calls, place: { id: `machine:h${++hosts}`, label: "box", conn }, called: (m) => calls.filter((c) => c[0] === m).map((c) => c[1]), tell: (m, p) => { for (const f of [...notify]) f(m, p); }, set: (x) => { up = x; for (const f of [...state]) f(); } };
}
const said = [];
const worker = (h, o = {}) => { const w = new HostKernelWorker({ place: h.place, path: PATH, status() {}, say: (t) => said.push(t), ended() {}, cannot: async (t) => (said.push(t), false), install: async () => false, cellOf: () => undefined, ...o }), got = []; w.onmessage = (e) => got.push(e.data); w.onerror = (e) => got.push({ failed: e.whole }); return { w, got }; };
const started = (h, n = 1) => until(() => h.called("kernel.start").length >= n, 3000);
const refused = (message, data, code = -32004) => ({ error: { code, message, data } });

// closed while it starts
{
  let go; const h = fakeHost({ "fs.home": () => new Promise((r) => (go = r)) }), { w } = worker(h);
  await until(() => go);
  w.terminate(); go({ result: { home: "/home/me" } });
  await sleep(50);
  ok(!h.called("kernel.start").length, "closed before the host answered: nothing is started there", h.calls);
  const h2 = fakeHost({ "kernel.start": () => sleep(60).then(() => ({ result: {} })) }), k2 = worker(h2);
  await started(h2); k2.w.terminate(); await sleep(120);
  ok(h2.called("kernel.stop")[0]?.id === h2.called("kernel.start")[0].id && !(await takeBack(h2.place, PATH)), "closed while it was starting: stopped, and no record of it stays", h2.calls);
}

// ended while the host can't be reached: stopped once it can, by this page or the next
{
  const h = fakeHost(), { w } = worker(h);
  await started(h); await sleep(10);
  h.set(false); w.terminate(); await sleep(30);
  ok(!h.called("kernel.stop").length, "(the host can't be reached: nothing is sent)");
  h.set(true);
  ok(!!(await until(() => h.called("kernel.stop")[0]?.id === w.id, 2000)), "ended while the host was away: stopped there when it's back");
  await sleep(20); await stopThere(h.place);
  ok(h.called("kernel.stop").length === 1, "…once");
  store.set("sb-host-kernels-v1", JSON.stringify({ [`${h.place.id}\0`]: { stop: ["nbleft"] } }));
  await stopThere(h.place);
  ok(h.called("kernel.stop")[1]?.id === "nbleft" && !JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0`], "one a closed page left: stopped by the next page that opens a notebook there");
}

// Two pages with their own connections to the same host, sharing only the browser's storage.
{
  const { stopThere: stopInOther } = await import("./page/host-kernel.ts?other");
  for (const first of [true, false]) {
    const a = fakeHost(), b = fakeHost();
    b.place.id = a.place.id;
    a.set(false); b.set(false);
    await stopThere(a.place, "one");
    await stopInOther(b.place, "two");
    // Only one tab reconnects. The other either stays closed or comes back later.
    (first ? a : b).set(true);
    await sleep(20);
    const sent = (h) => h.called("kernel.stop").map((x) => x.id).join();
    const left = JSON.parse(store.get("sb-host-kernels-v1"))[`${a.place.id}\0`]?.stop;
    if (first) ok(sent(a) === "one,two" && !left?.length, "offline Stops in two tabs, the second closed: the first sends both on reconnect", [sent(a), left]);
    else {
      a.set(true); await sleep(20);
      ok(sent(b) === "one,two" && !sent(a), "…the second reconnected first: neither Stop is sent again by the first", [sent(b), sent(a)]);
    }
  }
}

// The host is still reachable when storage is full. An offline Stop waits in this page too.
{
  const h = fakeHost(), save = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("full"); };
  try {
    await stopThere(h.place, "now");
    ok(h.called("kernel.stop")[0]?.id === "now", "an online Stop gets through when storage is full");
    h.set(false);
    await stopThere(h.place, "later");
    h.set(true);
    await sleep(20);
    ok(h.called("kernel.stop")[1]?.id === "later", "an offline Stop is remembered here when storage is full");
  } finally { localStorage.setItem = save; }
}

// Removing an answered Stop can fail too. The next look at the stored list mustn't send it again.
{
  const h = fakeHost(), save = localStorage.setItem;
  h.set(false);
  await stopThere(h.place, "kept");
  localStorage.setItem = () => { throw new Error("full"); };
  try {
    await stopThere(h.place, "memory");
    h.set(true); await sleep(20);
  } finally { localStorage.setItem = save; }
  await stopThere(h.place);
  const left = JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0`]?.stop;
  ok(h.called("kernel.stop").map((x) => x.id).join() === "kept,memory" && !left?.length, "after a failed write the next page check removes the answered Stops without sending them twice", h.calls);
}

// two tabs: each its own kernel and its own record
{
  const h = fakeHost(), a = worker(h);
  await started(h); await sleep(10);
  ok((await takeBack(h.place, PATH)) === null, "a kernel another tab has isn't taken");
  const b = worker(h);
  await started(h, 2); await sleep(10);
  a.w.setRan(new Map([["c", "a-mark"]])); b.w.setRan(new Map([["c", "b-mark"]]));
  a.w.postMessage({ id: 1, code: "x" }); b.w.postMessage({ id: 4, code: "x" }); await sleep(20);
  const rec = JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0${PATH}`].kernels;
  ok(rec.length === 2 && rec.find((k) => k.id === a.w.id)?.ran.c === "a-mark" && rec.find((k) => k.id === a.w.id).next === 1 && rec.find((k) => k.id === b.w.id)?.ran.c === "b-mark" && rec.find((k) => k.id === b.w.id).next === 4, "two tabs: neither writes over the other's record", rec);
  b.w.terminate(); await sleep(20);
  ok(JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0${PATH}`].kernels.length === 1, "…and one closed takes out its own only");
  locks.clear(); // (the page reloaded)
  const t = await takeBack(h.place, PATH);
  ok(t?.id === a.w.id && t.next === 1 && t.ran.c === "a-mark", "a page loaded again takes its kernel back", t);
  // its messages follow on from the last page's
  const c = worker(h, { took: t });
  await until(() => c.got.some((m) => m.ready), 2000);
  c.w.postMessage({ id: 1, code: "y", stopGroup: "all1" }); await sleep(20);
  const sent = h.called("kernel.send").at(-1);
  ok(sent.m.id === 2 && /^\w+\.all1$/.test(sent.m.stopGroup) && h.called("kernel.start").length === 2, "…its runs numbered after the ones before, and nothing started", sent);
  c.w.terminate(); a.w.dead = true;
  const d = worker(h); await started(h, 3); d.w.postMessage({ id: 1, code: "y", stopGroup: "all1" }); await sleep(20);
  ok(h.called("kernel.send").at(-1).m.stopGroup !== sent.m.stopGroup, "a Run all's name is another one at each load: one that failed before skips nothing now");
  d.w.terminate();
}

// a cell that still runs there as the page is loaded again: what it writes comes to the cell's run here
{
  const h = fakeHost(), a = worker(h, { cellOf: (id) => `cell${id}` });
  await started(h); h.tell("kernel.msg", { id: a.w.id, n: 1, m: { ready: true, version: "1" } });
  a.w.postMessage({ id: 1, code: "x" }); a.w.postMessage({ id: 2, code: "y" }); await sleep(20);
  h.tell("kernel.msg", { id: a.w.id, n: 2, m: { id: 1, done: true } });
  locks.clear(); // (the page reloaded)
  const t = await takeBack(h.place, PATH);
  ok(t?.runs?.length === 1 && t.runs[0].cell === "cell2" && t.runs[0].from === 1, "the runs that haven't ended are kept, each with the last message before it", t);
  const n = h.called("kernel.send").length, b = worker(h, { took: t, cellOf: () => "cell2" });
  await until(() => b.got.some((m) => m.ready), 2000);
  b.w.postMessage({ id: 1, code: "y" });
  await until(() => h.called("kernel.attach").length, 2000);
  h.tell("kernel.msg", { id: t.id, n: 3, m: { id: 2, out: "still" } }); h.tell("kernel.msg", { id: t.id, n: 4, m: { id: 2, done: true } });
  ok(h.called("kernel.send").length === n && h.called("kernel.attach")[0].have === 1 && b.got.some((m) => m.id === 1 && m.out === "still") && b.got.some((m) => m.id === 1 && m.done), "a page loaded again: the cell isn't sent a second time, and what it writes comes to it", [h.calls.slice(-3), b.got]);
  ok(!JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0${PATH}`].kernels[0].runs.length, "…over, it's no longer kept as one that runs");
  b.w.terminate(); a.w.dead = true;
}

// …however late the notebook runs the cell again: it's never sent as a new run, and what came of it meanwhile isn't lost
{
  const runs = [{ id: 3, cell: "slow", from: 10 }, { id: 4, cell: "over", from: 11 }, { id: 5, cell: "never", from: 12 }, { id: 6, cell: "deleted", from: 12 }];
  let changed = 0, h;
  h = fakeHost({ "kernel.attach": (p) => { for (const [n, m] of [[13, { id: 3, start: true }], [14, { id: 3, out: "one" }], [15, { id: 4, start: true }], [16, { id: 4, done: true, ms: 1 }]]) if (n > p.have) h.tell("kernel.msg", { id: "nbs", n, m }); return { result: { id: p.id, n: 16, seq: 5, runs: [3, 6] } }; } });
  const cells = { 1: "slow", 2: "over", 3: "never", 4: "slow" };
  store.set("sb-host-kernels-v1", JSON.stringify({ [`${h.place.id}\0${PATH}`]: { kernels: [{ id: "nbs", next: 6, runs }] } }));
  const t = await takeBack(h.place, PATH), { w, got } = worker(h, { took: t, cellOf: (id) => cells[id], leftChanged: () => changed++ });
  w.only(new Set(["slow", "over", "never"]));
  await until(() => h.called("kernel.attach").length, 2000);
  await sleep(3500); // (past what a page used to wait)
  ok(h.called("kernel.attach")[0].have === 10 && !got.some((m) => m.id !== undefined) && w.goesOn("slow") && w.goesOn("never") && [...w.left].join() === "6" && changed === 1, "taken back, its cells not run again yet: nothing of theirs is lost or shown elsewhere, and the one with no cell here is known", [got, [...w.left]]);
  h.tell("kernel.msg", { id: "nbs", n: 17, m: { id: 3, out: "two" } });
  w.postMessage({ id: 1, code: "another text by now" }); await sleep(10);
  h.tell("kernel.msg", { id: "nbs", n: 18, m: { id: 3, out: "three" } }); h.tell("kernel.msg", { id: "nbs", n: 19, m: { id: 3, done: true } });
  ok(JSON.stringify(got.filter((m) => m.id === 1).map((m) => m.out ?? Object.keys(m).at(-1) )) === '["start","one","two","three","done"]' && !h.called("kernel.send").length, "a cell that still runs there, run again here late: not sent, and all it wrote comes to it, in order", [got, h.called("kernel.send")]);
  w.postMessage({ id: 2, code: "y" }); await sleep(10);
  ok(got.some((m) => m.id === 2 && m.done) && !h.called("kernel.send").length, "…one that ended before its cell was run again: its end comes, and it isn't sent", got);
  w.postMessage({ id: 3, code: "z" }); await sleep(10);
  ok(/Not run: it never reached box/.test(got.find((m) => m.id === 3 && m.text)?.text) && got.some((m) => m.id === 3 && m.done && m.error) && !h.called("kernel.send").length, "…one the host never got: said so, it ends, and it isn't sent", got);
  ok(!JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0${PATH}`].kernels[0].runs.some((r) => r.id < 6), "…and none of them is kept as one that runs");
  w.postMessage({ id: 4, code: "x" }); await sleep(10);
  ok(h.called("kernel.send").length === 1 && h.called("kernel.send")[0].m.id === 10 && h.called("kernel.send")[0].seq === 6, "a Run after that is a run of its own", h.called("kernel.send"));
  w.terminate();
}

// …what's kept of them, and what's known to go on, while their cells aren't back: a page loaded again before they are finds
// them still
{
  const runs = [{ id: 3, cell: "slow", from: 10 }, { id: 4, cell: "over", from: 10 }, { id: 5, cell: "gone", from: 10 }];
  let changed = 0;
  const h = fakeHost({ "kernel.attach": (p) => ({ result: { id: p.id, n: 10, seq: 5, runs: [3, 4, 5] } }) }), cells = { 1: "slow", 2: "over" };
  store.set("sb-host-kernels-v1", JSON.stringify({ [`${h.place.id}\0${PATH}`]: { kernels: [{ id: "nbk", next: 5, runs }] } }));
  const { w } = worker(h, { took: await takeBack(h.place, PATH), cellOf: (id) => cells[id], leftChanged: () => changed++ });
  const kept = () => JSON.parse(store.get("sb-host-kernels-v1"))[`${h.place.id}\0${PATH}`].kernels[0].runs.map((r) => r.id).join();
  await until(() => h.called("kernel.attach").length, 2000); await sleep(10);
  ok(w.unshown === 3 && changed === 1, "runs that go on there count as such before their cells are back", [w.unshown, changed]);
  w.postMessage({ id: 1, code: "x" }); await sleep(10);
  ok(w.unshown === 2 && changed === 2, "…and one whose cell is back doesn't", [w.unshown, changed]);
  h.tell("kernel.msg", { id: "nbk", n: 11, m: { id: 4, done: true } }); h.tell("kernel.msg", { id: "nbk", n: 12, m: { id: 5, done: true } });
  ok(kept() === "3,4,5" && w.unshown === 0, "one that ended before its cell is back is still kept: its cell hasn't what came of it", [kept(), w.unshown]);
  w.only(new Set(["slow", "over"]));
  ok(kept() === "3,4", "…and no longer once it's known that no cell is to come for it", kept());
  w.postMessage({ id: 2, code: "y" }); await sleep(10);
  ok(kept() === "3", "…or its cell has it", kept());
  w.terminate();
}

// …and a kernel that's gone is said once such a cell is there to be told, or none is to come
for (const comes of [true, false]) {
  const h = fakeHost({ "kernel.attach": () => refused("this kernel isn't running on the host any more: stopped", { reason: "not_running" }) }), errors = [], answers = [];
  const { w, got } = worker(h, { took: { id: "nbg", next: 3, runs: [{ id: 3, cell: "slow", from: 1 }, { id: 2, cell: "next", from: 1 }], release() {} }, cellOf: () => "slow", answered: (there) => answers.push(there) });
  w.onerror = (e) => errors.push(e.whole);
  await until(() => h.called("kernel.attach").length, 2000); await sleep(20);
  const early = [errors.length, answers.length, w.dead];
  if (comes) w.postMessage({ id: 1, code: "x" }); else w.only(new Set());
  await sleep(10);
  ok(early.join() === "0,0,false" && errors.length === 1 && /ended while this page was away/.test(errors[0]) && answers.join() === "false" && w.dead && !h.called("kernel.send").length, `a kernel that's gone, ${comes ? "its cell run again here late: told then, and not run in another" : "and no cell comes: told all the same"}`, [early, errors, answers, got]);
}

// a Stop that got no answer, the connection gone: said again once it's back, and no other run's
{
  const h = fakeHost(), { w } = worker(h);
  await started(h); await sleep(10);
  w.postMessage({ id: 1, code: "x" }); await sleep(10);
  h.on["kernel.interrupt"] = () => ({ closed: { code: 1006 } });
  w.interrupt(1); await sleep(10);
  h.set(false); w.postMessage({ id: 2, code: "y" }); delete h.on["kernel.interrupt"]; await sleep(10);
  h.set(true); await sleep(30);
  ok(JSON.stringify(h.called("kernel.interrupt").map((p) => p.upTo)) === "[1,1]", "a Stop no answer came to is said again once it's connected, for the same runs", h.called("kernel.interrupt"));
  h.set(false); await sleep(10); h.set(true); await sleep(30);
  ok(h.called("kernel.interrupt").length === 2, "…once");
  w.terminate();
}

// (one whose cell isn't in the notebook any more, or that this browser kept nothing of: the host says that it goes on)
{
  let changed = 0, h;
  h = fakeHost({ "kernel.attach": (p) => { h.tell("kernel.msg", { id: "nbl", n: 41, m: { id: 6, done: true } }); return { result: { id: p.id, n: 41, seq: 9, runs: [5, 6, 7] } }; } });
  const { w, got } = worker(h, { took: { id: "nbl", next: 7, release() {} }, leftChanged: () => changed++ });
  await until(() => got.some((m) => m.ready), 2000);
  ok([...w.left].join() === "5,7" && changed === 1, "taken back while runs no cell here is for go on: known, without one that ended as the host answered", [...w.left]);
  w.interrupt(0); await sleep(10);
  ok(h.called("kernel.interrupt")[0]?.upTo === 7, "…Stop reaches them", h.called("kernel.interrupt"));
  h.tell("kernel.msg", { id: "nbl", n: 42, m: { id: 5, done: true } }); h.tell("kernel.msg", { id: "nbl", n: 43, m: { id: 7, skipped: true } });
  ok(!w.left.size && changed === 2 && !got.some((m) => m.id !== undefined), "…and their end is known", [[...w.left], changed, got]);
  w.terminate();
}

// one in the place of a kernel that ended: nothing of it is on the host before the next run
{
  const h = fakeHost(), { w } = worker(h, { asleep: true });
  await sleep(50);
  ok(w.asleep && !h.calls.length, "after a kernel ended, nothing is started before the next run", h.calls);
  w.wake();
  ok(!!(await started(h)) && !w.asleep, "…and then it is");
  w.terminate();
}

// no program there: asked, while what was run waits
{
  let there = false; const asked = [], no = () => (there ? undefined : refused("no program", { reason: "no_program", offer: { version: "1.2.3", size: 37e6 } }));
  const h = fakeHost({ "kernel.start": no }), a = worker(h, { install: async (t, offer) => { asked.push([t, offer.version]); there = true; return true; } });
  a.w.postMessage({ id: 1, code: "x" });
  ok(!!(await until(() => h.called("kernel.send").length === 1, 2000)) && asked.length === 1 && asked[0][1] === "1.2.3" && !a.got.some((m) => m.failed), "a host without the program: asked once, and after a yes what waited runs", [asked, a.got]);
  a.w.terminate(); there = false;
  const h2 = fakeHost({ "kernel.start": no }), b = worker(h2);
  b.w.postMessage({ id: 1, code: "x" });
  ok(!!(await until(() => b.got.some((m) => m.failed === "Not run."), 2000)) && !h2.called("kernel.send").length, "…after a no it isn't run, and says so", b.got);
  b.w.terminate();
  // (one there that isn't it: it took what was run, and ended without a word)
  const right = [], h3 = fakeHost({ "kernel.install": () => ({ result: { state: "none", version: "1.2.3", size: 37e6 } }) }), c = worker(h3, { install: async (t) => (right.push(t), true) });
  c.w.postMessage({ id: 1, code: "x" }); c.w.postMessage({ id: 2, code: "y" });
  await until(() => h3.called("kernel.send").length === 2, 2000);
  h3.tell("kernel.exit", { id: h3.called("kernel.start")[0].id, why: "it didn't start: /usr/bin/sagebrush ended with status 2" });
  await until(() => h3.called("kernel.send").length === 4, 2000);
  const sent = h3.called("kernel.send").map((x) => x.m?.code);
  ok(right.length === 1 && /can't run notebooks/.test(right[0]) && sent.join() === "x,y,x,y" && h3.called("kernel.start").length === 2 && !c.got.some((m) => m.failed), "a program there that can't run notebooks: asked once, and after a yes the right one is given what that one was", [right, sent, c.got]);
  c.w.terminate();
}

// what a cell ran
ok(!sameText(ranMark("python", "2^3", "2^3"), "sage", "2^3") && sameText(ranMark("python", "2^3", "2^3"), "python", "2^3"), "a cell's code in another language isn't what it ran");
ok(sameSent(ranMark("python", "print(x)", "print(x)"), "python", "print(x)") && !sameSent(ranMark("python", "print(x)", "print(x)"), "python", "print(xʹ2)") && !sameSent(undefined, "python", ""), "nor is the same text that would be sent with other names (the cells in another order)");

// a kernel taken back on a host without notebooks, and one that's gone
{
  const h = fakeHost({ "kernel.attach": () => refused("unknown method", undefined, -32601) });
  said.length = 0;
  const { got } = worker(h, { took: { id: "nbx", next: 0, release() {} } });
  await until(() => got.some((m) => m.failed), 2000);
  ok(/older Sagebrush host.*update it/.test(said[0] ?? ""), "taken back from a host that has no notebooks: said as at a first Run, with Run in this browser", [said, got]);
  let freed = false; const answers = [];
  const h2 = fakeHost({ "kernel.attach": () => refused("this kernel isn't running on the host any more: stopped", { reason: "not_running" }) }), g = worker(h2, { took: { id: "nby", next: 0, release() { freed = true; } }, answered: (there) => answers.push([there, g.w.dead]) });
  await until(() => g.got.some((m) => m.failed), 2000);
  ok(/ended while this page was away \(stopped\)/.test(g.got.find((m) => m.failed)?.failed ?? "") && freed && !h2.called("kernel.start").length, "one that ended meanwhile: said, and none started", g.got);
  const h3 = fakeHost({ "kernel.attach": () => ({ result: { n: 0, seq: 0 } }) }), back = worker(h3, { took: { id: "nbz", next: 0, release() {} }, answered: (there) => answers.push([there, back.w.dead]) });
  await until(() => answers.length > 1, 2000); h3.set(false); h3.set(true); await until(() => h3.called("kernel.attach").length > 1, 2000); await sleep(20);
  ok(JSON.stringify(answers) === "[[false,true],[true,false]]", "whether the kernel taken back is there: told once, one that's gone after it has ended here", answers);
  back.w.terminate();
}

// its file renamed as it runs, then the folder: its record goes with it, and is still written; no longer a notebook: gone
{
  const h = fakeHost(), a = worker(h);
  await started(h);
  const id = h.called("kernel.start")[0].id, moved = (from, to) => movedKernels(h.place.id, from, to);
  await until(() => [...store.values()].some((v) => v.includes(id)));
  moved("/proj/a.ipynb", "/proj/b.ipynb"); a.w.moved("/proj/b.ipynb");
  moved("/proj", "/two"); moved("/tw", "/three"); a.w.moved("/two/b.ipynb");
  a.w.setRan(new Map([["c1", "x y"]]));
  const kept = [...store.values()].join(" ");
  ok(kept.includes("/two/b.ipynb") && !kept.includes("/proj/a.ipynb") && !kept.includes("/three") && /"c1":"x y"/.test(kept), "a notebook renamed, then its folder: its kernel's record is under where it is, and goes on there", kept);
  moved("/two/b.ipynb", "/two/b.txt"); a.w.terminate();
  ok(!!(await until(() => h.called("kernel.stop").length === 1 && ![...store.values()].some((v) => v.includes(id)), 3000)), "renamed to what isn't a notebook: its kernel ends, and no record stays", [...store.values()]);
}

// one that no page shows, its record alone here: named as no notebook, or moved to another place, its kernel ends, and the
// next notebook of that name has none
for (const [what, to] of [["named .txt", "/proj/b.txt"], ["moved to another place", null]]) {
  const h = fakeHost(), record = (path, id) => ({ [`${h.place.id}\0${path}`]: { kernels: [{ id, next: 1 }] } }), has = (id) => [...store.values()].some((v) => v.includes(id));
  store.set("sb-host-kernels-v1", JSON.stringify({ ...record("/proj/a.ipynb", "nbunseen"), ...record("/proj/other.ipynb", "nbother") }));
  movedKernels(h.place.id, "/proj/a.ipynb", "/proj/b.ipynb", h.place);
  const same = (await sleep(20), !h.called("kernel.stop").length && has("nbunseen"));
  movedKernels(h.place.id, "/proj/b.ipynb", to, h.place);
  const none = (await takeBack(h.place, "/proj/b.ipynb")) === null;
  ok(same && none && !!(await until(() => h.called("kernel.stop").length && !has("nbunseen"), 3000)) && h.called("kernel.stop").map((m) => m.id).join() === "nbunseen" && has("nbother"), `a notebook that no page shows, ${what}: its kernel ends, and the next one of that name has none`, [same, none, h.called("kernel.stop"), [...store.values()]]);
  // (one that a page has is its own to end)
  const h2 = fakeHost(), a = worker(h2);
  await started(h2); await sleep(10);
  movedKernels(h2.place.id, "/proj/a.ipynb", to, h2.place); await sleep(30);
  const asked = h2.called("kernel.stop").length; a.w.terminate();
  ok(!asked && !!(await until(() => h2.called("kernel.stop").length === 1, 2000)), `…${what} while a page has it: that page ends it, once`, h2.called("kernel.stop"));
}

// the notebook open in two tabs, each with a kernel, renamed in the first: the second's ends, and only its record goes
{
  const h = fakeHost(), first = worker(h); await started(h);
  const second = worker(h); await until(() => h.called("kernel.start").length === 2);
  const [one, two] = h.called("kernel.start").map((m) => m.id), all = () => [...store.values()].join(" ");
  await until(() => all().includes(one) && all().includes(two));
  movedKernels(h.place.id, "/proj/a.ipynb", "/proj/b.ipynb"); first.w.moved("/proj/b.ipynb");
  second.w.setRan(new Map([["c2", "x y"]]));
  const written = /"c2":"x y"/.test(all());
  second.w.terminate();
  ok(written && !!(await until(() => !all().includes(two), 2000)) && all().includes(one) && all().includes("/proj/b.ipynb"), "a notebook open in two tabs, renamed in one: the other's kernel ends, and the first's is the one kept", all());
  first.w.terminate();
}

// with the notebook's kernel: questions never wait for ever, and never start a kernel
{
  const h = fakeHost(); let made = 0;
  const k = new WorkerKernel({ createWorker: () => (made++, new HostKernelWorker({ place: h.place, path: PATH, status() {}, say() {}, ended() {}, cannot: async () => false, install: async () => false, cellOf: () => undefined })) });
  k.start(); await started(h);
  const id = h.called("kernel.start")[0].id;
  h.tell("kernel.msg", { id, n: 1, m: { ready: true, version: "1" } });
  const ask = () => k.ask({ complete: { code: "x.", pos: 2 } }, "python", "none"), ends = (p) => Promise.race([p, sleep(1500).then(() => "WAITING")]);
  const q1 = ask(); await sleep(20);
  const runs = []; k.execute("print(1)", { mode: "python" }, { start() {}, out() {}, display() {}, interact() {}, clear() {}, done: () => runs.push("done"), stopped: () => runs.push("stopped") });
  await sleep(20);
  h.set(false);
  h.on["kernel.attach"] = (p) => { const run = h.called("kernel.send").at(-1).m.id; h.tell("kernel.msg", { id, n: 90, m: { id: run, start: true } }); h.tell("kernel.msg", { id, n: 95, m: { id: run, done: true, ms: 1 } }); return { result: { id: p.id, n: 95, seq: 99, lost: true } }; };
  await sleep(20); h.set(true);
  ok((await ends(q1)) === "none", "a completion whose answer the host no longer has ends");
  ok(!!(await until(() => runs[0] === "done", 1500)), "…and a run that ended meanwhile is over", runs);
  const q2 = ask(); await sleep(20);
  h.tell("kernel.exit", { id, why: "stopped" });
  ok((await ends(q2)) === "none" && made === 1, "the kernel ends with only a completion waiting: it ends too, and no new kernel is started", made);
  ok((await ends(ask())) === "none" && made === 1 && k.pending.size === 0, "a completion asked of an ended kernel is answered at once", [made, k.pending.size]);
  k.worker?.terminate();
}

// Stop, as the notebook has it: two seconds from the host's answer, however late or cut off that is
{
  const sink = (over) => ({ start() {}, out() {}, display() {}, interact() {}, clear() {}, done: () => over.push("done"), stopped: () => over.push("restarted") });
  /** A cell that runs on a host whose answers to a Stop are `answers`, one after another (the last for all after it). */
  const running = async (...answers) => {
    let stops = 0; const h = fakeHost({ "kernel.interrupt": () => answers[Math.min(stops++, answers.length - 1)]() }), over = [], said = [];
    const k = new WorkerKernel({ createWorker: () => new HostKernelWorker({ place: h.place, path: PATH, status() {}, say() {}, ended() {}, cannot: async () => false, install: async () => false, cellOf: () => undefined }) });
    stopsThere(k, () => (k.worker && !k.worker.dead ? k.worker : null), () => false, "box", (t) => said.push(t));
    k.start(); await started(h);
    const id = h.called("kernel.start")[0].id;
    let n = 1; const tell = (m) => h.tell("kernel.msg", { id, n: n++, m });
    tell({ ready: true, version: "1" });
    k.execute("loop()", { mode: "python" }, sink(over)); await sleep(20);
    const run = h.called("kernel.send").at(-1).m.id, t0 = performance.now(), at = (t) => sleep(Math.max(0, t0 + t - performance.now()));
    k.interrupt();
    return { h, k, over, said, at, stops: () => stops, ends: (which = run) => tell({ id: which, done: true, ms: 1 }), next: (over2) => { k.execute("after()", { mode: "python" }, sink(over2)); return run + 1; }, last: () => n - 1, since: () => Math.round(performance.now() - t0), close: () => k.worker?.terminate() };
  };
  const yes = (ms) => () => sleep(ms).then(() => ({ result: {} })), late = (ms) => () => sleep(ms).then(() => ({ timeout: true }));

  await Promise.all([
    (async () => {
      const r = await running(yes(1600));
      await r.at(2600); r.ends(); await r.at(4200);
      ok(r.over.join() === "done" && r.h.called("kernel.start").length === 1 && !r.said.length, "Stop answered after 1.6 s, the cell over one second later: its interpreter stays", [r.over, r.said]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(1600));
      await until(() => r.over.length, 6000);
      ok(r.over.join() === "restarted" && r.since() >= 3500 && r.since() < 4600, "…one that goes on is ended two seconds after the answer", [r.over, r.since()]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(3000));
      await r.at(2500);
      ok(!r.over.length && /hasn't answered yet/.test(r.said.join()), "Stop not answered yet: nothing is ended, and that's said", [r.over, r.said]);
      await until(() => r.over.length, 6000);
      ok(r.over.join() === "restarted" && r.since() >= 4900, "…two seconds after the answer it is", [r.over, r.since()]);
      r.close();
    })(),
    (async () => {
      const r = await running(late(1000), yes(0));
      await until(() => r.over.length, 8000);
      ok(r.over.join() === "restarted" && r.stops() === 2 && r.since() >= 3400, "a Stop whose answer doesn't come is said again, and counts from the answer to that", [r.over, r.stops(), r.since()]);
      r.close();
    })(),
    (async () => {
      const r = await running(late(1000));
      await until(() => r.over.length, 8000);
      ok(r.over.join() === "restarted" && r.stops() === 2 && r.since() >= 4400, "…answered neither time, by a host that's connected: the cell is ended all the same", [r.over, r.stops(), r.since()]);
      r.close();
    })(),
    (async () => {
      const r = await running(() => ({ error: { code: -32005, message: "it came too late, and wasn't done" } }), yes(0));
      await r.at(1500); r.ends(); await r.at(3000);
      ok(r.over.join() === "done" && r.stops() === 2, "a Stop the host refused as too late is said again", [r.over, r.stops()]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(400));
      await r.at(500); r.h.set(false);
      await r.at(3500);
      ok(!r.over.length && /can't be reached now/.test(r.said.join()), "the connection gone after the answer: nothing is ended meanwhile, and that's said", [r.over, r.said]);
      r.h.set(true);
      await until(() => r.over.length, 1500);
      ok(r.over.join() === "restarted" && r.stops() === 1, "…back, the cell still going on: ended then", [r.over, r.stops()]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(400));
      await r.at(500); r.h.set(false);
      await r.at(3000);
      r.h.on["kernel.attach"] = (p) => { r.ends(); return { result: { id: p.id, n: r.last(), seq: 99 } }; };
      r.h.set(true); await sleep(300);
      ok(r.over.join() === "done" && r.h.called("kernel.start").length === 1, "…back, and the cell had stopped meanwhile: its interpreter stays", r.over);
      r.close();
    })(),
    (async () => {
      let go; const r = await running(() => new Promise((f) => (go = f)), yes(0));
      await r.at(300); r.h.set(false); go({ closed: { code: 1006 } });
      await r.at(2500); r.h.set(true);
      await until(() => r.stops() === 2, 2000); const back = r.since();
      await until(() => r.over.length, 4000);
      ok(r.over.join() === "restarted" && r.stops() === 2 && r.since() - back >= 1900, "the connection gone before the answer: said again once it's back, and the two seconds are from there", [r.over, r.stops(), back, r.since()]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(1300)), over2 = [];
      await r.at(600); const b = r.next(over2);
      await r.at(1700); r.h.set(false);
      await r.at(3600);
      r.h.on["kernel.attach"] = (p) => { r.ends(); return { result: { id: p.id, n: r.last(), seq: 99 } }; };
      r.h.set(true); await r.at(6300);
      ok(r.over.join() === "done" && !over2.length && r.h.called("kernel.start").length === 1, "a cell queued after Stop, going on as the connection is back: its interpreter stays, the stopped one over", [r.over, over2]);
      r.ends(b); await sleep(20);
      ok(over2.join() === "done", "…and it ends by itself", over2);
      r.close();
    })(),
    (async () => {
      const r = await running(() => ({ error: { code: -32005, message: "it came too late, and wasn't done" } }), yes(0)), over2 = [];
      await r.at(200); r.ends(); const b = r.next(over2);
      await r.at(3000);
      ok(r.over.join() === "done" && r.stops() === 1 && !over2.length, "a refused Stop whose cell ended before it's said again: not said, the next cell goes on", [r.over, r.stops(), over2]);
      r.ends(b); r.close();
    })(),
    (async () => {
      const r = await running(() => ({ error: { code: -32005, message: "it came too late, and wasn't done" } }), yes(1100));
      await r.at(100); r.h.set(false); await r.at(300); r.h.set(true);
      await r.at(1300);
      ok(r.stops() === 2, "a refused Stop, the connection gone and back at once: said once more, not twice", r.stops());
      r.ends(); await r.at(3500);
      ok(r.over.join() === "done" && r.stops() === 2, "…and the cell that stopped then keeps its interpreter", [r.over, r.stops()]);
      r.close();
    })(),
    (async () => {
      const r = await running(yes(1400), yes(5200)), over2 = [];
      await r.at(600); r.next(over2);
      await r.at(1000); r.k.interrupt();
      await until(() => r.over.length, 8000);
      ok(r.over.join() === "restarted" && over2.join() === "restarted" && r.since() >= 3300 && r.since() < 4400, "Stop pressed twice: the first one's answer counts for the first", [r.over, over2, r.since()]);
      r.close();
    })(),
    // (Stop as the notebook is taken back, before the cell is there again that the run is of)
    (async () => {
      const h = fakeHost({ "kernel.attach": (p) => ({ result: { id: p.id, n: 5, seq: 9, runs: [3] } }) }), over = [];
      store.set("sb-host-kernels-v1", JSON.stringify({ [`${h.place.id}\0${PATH}`]: { kernels: [{ id: "nbback", next: 3, runs: [{ id: 3, cell: "c", from: 1 }] }] } }));
      const took = await takeBack(h.place, PATH); let first = took;
      const k = new WorkerKernel({ createWorker: () => { const w = new HostKernelWorker({ place: h.place, path: PATH, ...(first ? { took: first } : {}), status() {}, say() {}, ended() {}, cannot: async () => false, install: async () => false, cellOf: () => "c" }); first = null; return w; } });
      stopsThere(k, () => (k.worker && !k.worker.dead ? k.worker : null), () => !k.pending.size, "box", () => {});
      k.start(); await until(() => k.worker.reachable, 3000);
      const t0 = performance.now();
      k.interrupt(); await sleep(800);
      k.execute("loop()", { mode: "python", cell: "c" }, sink(over));
      await until(() => over.length, 6000);
      const ms = performance.now() - t0;
      ok(over.join() === "restarted" && h.called("kernel.interrupt").length === 1 && h.called("kernel.interrupt")[0].upTo === 3 && ms >= 1900 && ms < 3200, "Stop before the page before's cell is back: one that goes on is ended two seconds after the answer too", [over, h.called("kernel.interrupt"), ms]);
      k.worker?.terminate();
    })(),
  ]);
}
{
  const { readFileSync } = await import("node:fs");
  ok(readFileSync(new URL("../notebook/worker-kernel.js", import.meta.url), "utf8").includes(`const STOPPED = ${JSON.stringify(STOPPED)};`), "what a run that didn't stop is told: the kernel's own words");
}
// the program there can't run notebooks, and another page has installed the right one meanwhile: started again with that,
// once, and what waited is sent when the page has the notebook as its file has it now
{
  const NOT_IT = "it didn't start: /x/old ended with status 2: The sagebrush command.", failed = [];
  const answers = [null, false], order = [];
  const h = fakeHost({ "kernel.install": () => ({ result: { version: "1.0.0", size: 1, state: "installed" } }) });
  const { w } = worker(h, { again: async () => { order.push(h.called("kernel.send").length); return answers.shift(); } });
  w.onerror = (e) => failed.push(e.whole);
  w.postMessage({ id: 1, code: "x" });
  await until(() => h.called("kernel.send").length === 1, 3000);
  h.tell("kernel.exit", { id: w.id, why: NOT_IT });
  await started(h, 2);
  await until(() => order.length === 1, 3000);
  await sleep(100);
  ok(h.called("kernel.send").length === 1 && !failed.length, "installed from another page meanwhile: started again; the notebook's file can't be read now, so nothing is sent", [order, failed]);
  await until(() => h.called("kernel.send").length === 2, 6000);
  const [a, b] = h.called("kernel.send");
  ok(order.join() === "1,1" && a.id !== b.id && b.id === w.id && b.seq === 1 && b.m.code === "x", "…till it can: what waited goes then, once", h.called("kernel.send"));
  h.tell("kernel.exit", { id: w.id, why: NOT_IT });
  await until(() => failed.length, 3000);
  ok(h.called("kernel.start").length === 2 && /ended with status 2/.test(failed[0]), "…and if that one can't either, it's said: no third is started", failed);
  // (the page says why nothing is run)
  const h2 = fakeHost({ "kernel.install": () => ({ result: { version: "1.0.0", size: 1, state: "installed" } }) }), two = worker(h2, { again: async () => "Not run: because." }), said2 = [];
  two.w.onerror = (e) => said2.push(e.whole);
  await started(h2); await sleep(10);
  h2.tell("kernel.exit", { id: two.w.id, why: NOT_IT });
  await until(() => said2.length, 3000); await sleep(50);
  ok(said2[0] === "Not run: because." && h2.called("kernel.stop").length === 1 && !h2.called("kernel.send").length, "a page that says why it isn't run: said, and the kernel stopped", [said2, h2.calls]);
}
// (Stop while the page reads the file again: what waits isn't sent, whatever the file says after that)
{
  let answer; const h = fakeHost({ "kernel.install": () => ({ result: { version: "1.0.0", size: 1, state: "installed" } }) });
  const { w } = worker(h, { again: () => new Promise((r) => { answer = r; }) }), said = [];
  w.onerror = (e) => said.push(e.whole);
  w.postMessage({ id: 1, code: "x" });
  await until(() => h.called("kernel.send").length === 1, 3000);
  h.tell("kernel.exit", { id: w.id, why: "it didn't start: /x/old ended with status 2: The sagebrush command." });
  await until(() => !!answer, 3000);
  const k = { interrupt() { said.push("asked the host"); }, restart() { said.push("restarted"); }, pending: new Map([[1, {}]]) };
  stopsThere(k, () => w, () => false, "lab", (t) => said.push(t));
  const waited = w.unsent;
  k.interrupt();
  answer(false);
  await until(() => h.called("kernel.stop").length > 0, 3000); await sleep(50);
  ok(waited && said.join("|") === "Not run." && h.called("kernel.send").length === 1 && h.called("kernel.stop").length === 1 && !w.unsent, "Stop while the notebook's file is read again: nothing is sent, that's said, and the kernel is stopped", [waited, said, h.calls]);
}

done();
