// ci: web-artifacts.4 order=9 runner=bun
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
const { HostKernelWorker, ranMark, sameSent, sameText, stopThere, takeBack } = await import("./page/host-kernel.ts");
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
const worker = (h, o = {}) => { const w = new HostKernelWorker({ place: h.place, path: PATH, status() {}, say: (t) => said.push(t), ended() {}, cannot: (t) => said.push(t), ...o }), got = []; w.onmessage = (e) => got.push(e.data); w.onerror = (e) => got.push({ failed: e.whole }); return { w, got }; };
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
  let freed = false;
  const h2 = fakeHost({ "kernel.attach": () => refused("this kernel isn't running on the host any more: stopped", { reason: "not_running" }) }), g = worker(h2, { took: { id: "nby", next: 0, release() { freed = true; } } });
  await until(() => g.got.some((m) => m.failed), 2000);
  ok(/ended while this page was away \(stopped\)/.test(g.got.find((m) => m.failed)?.failed ?? "") && freed && !h2.called("kernel.start").length, "one that ended meanwhile: said, and none started", g.got);
}

// a page loaded again while a run goes on there: it knows, till the run ends, and Stop reaches it
{
  const took = () => ({ id: "nbr", next: 7, release() {} });
  let runs = [6, 7]; const h = fakeHost({ "kernel.attach": (p) => ({ result: { id: p.id, n: 40, seq: 9, runs } }) });
  let told = 0;
  const a = worker(h, { took: took(), before: () => told++ });
  ok(a.w.unsure === false && a.w.earlier.size === 0, "(not begun yet)");
  await until(() => a.got.some((m) => m.ready), 2000);
  ok([...a.w.earlier].join() === "6,7" && !a.w.unsure && told === 1, "taken back while two runs go on: known", [...a.w.earlier]);
  a.w.interruptEarlier(); await sleep(10);
  ok(h.called("kernel.interrupt")[0]?.upTo === 7, "Stop reaches them", h.called("kernel.interrupt"));
  h.tell("kernel.msg", { id: "nbr", n: 41, m: { id: 6, done: true, error: true } });
  ok([...a.w.earlier].join() === "7" && told === 1, "one ended: the other goes on");
  h.tell("kernel.msg", { id: "nbr", n: 42, m: { id: 7, skipped: true } });
  ok(a.w.earlier.size === 0 && told === 2 && !a.got.some((m) => m.id !== undefined), "both ended: known, and nothing of them shown here", a.got);
  // (one that ends as the host answers: its answer is from before)
  runs = [7]; const h2 = fakeHost({ "kernel.attach": (p) => { h2.tell("kernel.msg", { id: "nbr", n: 41, m: { id: 7, done: true } }); return { result: { id: p.id, n: 40, seq: 9, runs } }; } }), b = worker(h2, { took: took() });
  await until(() => b.got.some((m) => m.ready), 2000);
  ok(b.w.earlier.size === 0 && !b.w.unsure, "one that ended meanwhile isn't taken for running");
  // (an older host doesn't say: not known, till a run of this page's has ended)
  const h3 = fakeHost(), c = worker(h3, { took: took() });
  await until(() => c.got.some((m) => m.ready), 2000);
  ok(c.w.unsure && c.w.earlier.size === 0, "a host that doesn't say: it isn't known");
  c.w.postMessage({ id: 1, code: "1" }); await sleep(10);
  h3.tell("kernel.msg", { id: "nbr", n: 1, m: { id: 8, done: true } });
  ok(!c.w.unsure && c.got.some((m) => m.id === 1 && m.done), "…till a run of this page's ended: those before it had too", c.got);
}

// with the notebook's kernel: questions never wait for ever, and never start a kernel
{
  const h = fakeHost(); let made = 0;
  const k = new WorkerKernel({ createWorker: () => (made++, new HostKernelWorker({ place: h.place, path: PATH, status() {}, say() {}, ended() {}, cannot() {} })) });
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
done();
