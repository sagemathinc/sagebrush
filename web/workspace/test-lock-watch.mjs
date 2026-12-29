// ci: web-runner order=151 runner=bun
// A lock the browser doesn't pass on (lock-watch.ts): with locks of the test's own that stop passing it on when their holder
// goes away, as Chrome's sometimes do, till a request is given up. A request waiting then gets it; one that waits for a holder
// that is there is left alone; and nothing is looked at once it's over.
//   bun web/workspace/test-lock-watch.mjs
import { watchLock } from "./lock-watch.ts";

let fails = 0, checks = 0;
const ok = (c, what, d) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${what}${c ? "" : "  " + JSON.stringify(d)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Exclusive locks, one name: `lose()` ends the holder with nobody told. */
function locks() {
  let held = null, queue = [], stuck = false;
  const n = { queries: 0, asked: 0 };
  const next = () => {
    if (held || stuck || !queue.length) return;
    const r = queue.shift(); held = r;
    Promise.resolve().then(r.f).then((v) => { if (held === r) { held = null; next(); } r.yes(v); }, r.no);
  };
  return {
    n, lose() { held = null; stuck = true; }, waiting: () => queue.length,
    async query() { n.queries++; await sleep(1); return { held: held ? [{ name: "L" }] : [], pending: queue.map(() => ({ name: "L" })) }; },
    request(name, o, f) {
      n.asked++;
      return new Promise((yes, no) => {
        const r = { f, yes, no };
        o.signal?.addEventListener("abort", () => { const i = queue.indexOf(r); if (i >= 0) { queue.splice(i, 1); no(new Error("aborted")); stuck = false; next(); } });
        queue.push(r); next();
      });
    },
  };
}
const ask = (L, watch, f) => { const end = watch ? watchLock(L, "L", 20) : () => {}; return L.request("L", {}, () => { end(); return f(); }).finally(end); };

for (const watch of [false, true]) {
  const L = locks(), ran = [];
  void L.request("L", {}, () => new Promise(() => {}));
  const all = [1, 2, 3].map((i) => ask(L, watch, () => { ran.push(i); }));
  await sleep(5); L.lose();
  await Promise.race([Promise.all(all), sleep(400)]);
  ok(watch ? ran.join() === "1,2,3" : !ran.length, watch ? "its holder gone and the lock not passed on: each waiting request gets it, in turn" : "(unwatched, these locks stay stuck)", { ran, n: L.n });
  if (watch) { const { queries } = L.n; await sleep(80); ok(L.n.queries === queries && !L.waiting(), "…and once they're over nothing is looked at any more", { queries, n: L.n }); }
}
{
  const L = locks(); let free, ran = false;
  void L.request("L", {}, () => new Promise((r) => (free = r)));
  await sleep(1);
  const p = ask(L, true, () => { ran = true; });
  await sleep(120);
  ok(!ran && L.n.asked === 2 && L.waiting() === 1, "held by a page that is there: waited for, with no request more", { ran, n: L.n });
  free(); await p;
  ok(ran, "…and had once that lets go");
}
{
  // (every second query refused: the request made is given up all the same)
  const L = locks(), q = L.query; let i = 0, ran = false;
  L.query = () => (++i % 2 ? q() : Promise.reject(new Error("not now")));
  void L.request("L", {}, () => new Promise(() => {}));
  const p = ask(L, true, () => { ran = true; });
  await sleep(5); L.lose();
  await Promise.race([p, sleep(300)]);
  ok(ran && !L.waiting(), "a query refused after the request more was made: that one doesn't stay", { ran, left: L.waiting(), n: L.n });
}
console.log(fails ? `FAIL: ${fails} of ${checks}` : `ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
