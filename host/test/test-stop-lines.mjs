// "Stop everything", between the site's line and what runs here (host/src/link/stopping.ts): what is said on the line, when,
// and in what order; and what a dropped line, a late answer and a slow stop change.
//   bun host/test/test-stop-lines.mjs
// ci: checks.1 order=63 runner=bun
import { join } from "node:path";
import { Stopping } from "../src/link/stopping.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("stop-lines"), home = tempHome(), M = 60_000, nap = (ms) => new Promise((r) => setTimeout(r, ms));
let c = 0;
const T0 = 1_800_000_000_000;
/** A computer with one browser, A. `slow`: how its freezing is let end */
const make = (more = {}) => {
  const lines = [], runs = [], h = { t: T0, up: true, said: 0, cut: 0, slow: null, left: 0 };
  h.o = { path: join(home, `${++c}.json`), host: "H", now: () => h.t, browsers: () => [{ key: "A", identity: "iA", answered: T0 - 1e9 }, { key: "C", answered: T0 - 1e9, line: true }], tell: (m) => h.up && (lines.push(m), true), cut: () => { h.cut++; }, said: () => { h.said++; }, answerMs: 300, ...more };
  h.halts = { freeze: async () => { runs.push("freeze"); await h.slow; runs.push("frozen"); return h.left; }, go: () => { runs.push("go"); }, counts: () => ({ agents: 2, terminals: 1, notebooks: 0, jobs: 0 }) };
  h.start = () => { h.s = new Stopping(h.o); h.s.runs(h.halts); return h.s; };
  return Object.assign(h, { lines, runs, all: () => lines.splice(0).map((m) => (m.t === "signedin" ? "asks" : `${m.t} ${m.n}${m.paused === undefined ? "" : ` ${m.paused}`}${m.left ? ` left ${m.left}` : ""}`)).join(", ") });
};
const ok1 = (stop, more = {}) => ({ t: "ok", stops: 1, account: "acc", ...(stop ? { stop } : {}), ...more });
const answer = (h, q, more = {}) => h.s.told({ t: "signedin", once: q.once, s: { id: `s${++c}`, once: q.once, account: "acc", host: "H", n: q.n, identity: q.identity, after: 5, left: M, ...more } });

{ // ---- a stop that comes on the line
  const h = make(); h.start(); let free; h.slow = new Promise((r) => { free = r; });
  h.s.linked(ok1()); ok(h.all() === "" && !h.s.paused, "linked, never stopped: nothing is said");
  h.s.told({ t: "stop", n: 3, state: "stopped", ago: 10 });
  ok(h.s.paused && h.cut === 1 && !h.s.stops.mayCall("A", "chat.list"), "a stop: at once nobody may call, and calls under way are cut");
  await nap(30);
  ok(h.all() === "" && h.said === 0, "…but nobody is told that it's stopped while something is still being stopped");
  h.left = 2; free(); await h.s.settled();
  ok(h.all() === "stopped 3 true left 2" && h.said === 1 && h.s.view("A").paused && h.s.view("A").goesOn === undefined, "then the site hears so, and what couldn't be, and each browser how it is with it");
  h.s.told({ t: "stop", n: 3, state: "stopped", ago: 20 }); await h.s.settled();
  ok(h.all() === "stopped 3 true left 2" && h.runs.filter((x) => x === "freeze").length === 1, "the same stop again: answered, and stopped once");
  // ---- the browser signs in afresh
  let r = h.s.stops.resume({ key: "A", identity: "iA" }, 3); const q = h.lines.splice(0)[0];
  ok(q.t === "signedin" && q.n === 3 && q.identity === "iA" && /^[A-Za-z0-9_-]{22,64}$/.test(q.once), "it asks the site for that sign-in, by a word used once", q);
  answer(h, q); ok((await r).in === true && h.s.view("A").me === "in" && h.s.view("A").goesOn.agents === 2, "let in: it sees what would go on");
  h.s.startAgain("A"); await h.s.settled();
  ok(!h.s.paused && h.runs.at(-1) === "go" && h.all() === "stopped 3 false, going 3" && h.s.stops.mayCall("A", "x") && h.s.stops.mayCall("C", "x"), "Start again: all goes on, and the site hears that it did", h.runs);
  // ---- the site hadn't heard that: it links again, and restarts
  h.s.unlinked(); h.s.linked(ok1({ n: 3, state: "stopped", ago: 9e4 })); ok(h.all() === "stopped 3 false, going 3" && !h.s.paused, "the site still has it as stopped: told again, and nothing stops");
  h.start(); h.s.linked(ok1({ n: 3, state: "stopped", ago: 9e4 })); ok(h.all() === "stopped 3 false, going 3" && !h.s.paused, "…after a restart too");
  h.s.linked(ok1({ n: 3, state: "going" })); ok(h.all() === "stopped 3 false" && !h.s.paused, "it knows now: only the number is answered");
}
{ // ---- a line that drops, and answers that come too late or for nobody
  const h = make(); h.start(); h.s.linked(ok1({ n: 1, state: "stopped", ago: 5 })); await h.s.settled(); h.all();
  let r = h.s.stops.resume({ key: "A", identity: "iA" }, 1); let q = h.lines.splice(0)[0]; h.s.unlinked();
  ok((await r).no !== undefined && h.s.view("A").me === "owes", "the line drops while it asks: not let in");
  h.s.linked(ok1({ n: 1, state: "stopped", ago: 6 })); answer(h, q); await nap(5);
  ok(h.s.view("A").me === "owes", "…nor by the old question's answer on the new line"); h.all();
  r = h.s.stops.resume({ key: "A", identity: "iA" }, 1); q = h.lines.splice(0)[0];
  ok((await r).no === "site", "no answer: said after a while, as the site's");
  h.s.unlinked(); ok((await h.s.stops.resume({ key: "A", identity: "iA" }, 1)).no === "site", "no line: the same, at once");
  h.s.linked({ t: "ok", stop: { n: 9, state: "stopped" } }); await h.s.settled();
  ok(h.s.view("A").n === 1 && h.lines.length === 0 && (await h.s.stops.resume({ key: "A", identity: "iA" }, 1)).no === "site", "a site from before stops: what it says of one counts for nothing, and it's asked nothing");
}
{ // ---- stopped and gone on while the first stop isn't done yet
  const h = make(); h.start(); let free; h.slow = new Promise((r) => { free = r; }); h.s.linked(ok1({ n: 1, state: "stopped", ago: 5 })); await nap(5);
  const p = h.s.resume(20); free(); await p; await h.s.settled();
  ok(!h.s.paused && h.runs.join() === "freeze,frozen,go" && !/ true/.test(h.all()), "gone on by the command while it was still stopping: first the one is done, then the other, and never said to be stopped", h.runs);
  h.halts.freeze = async () => { throw new Error("no list"); }; await h.s.pause();
  ok(h.s.paused && h.s.view("A").paused, "what couldn't be looked up: paused all the same");
  const l = h.all(); ok(l === "stopped 1 true left 1", "…and the site hears of it by the number it has", l);
  h.s.told({ t: "stop", n: 2, state: "stopped", ago: 1 }); await h.s.settled();
  const m = h.all(); ok(m === "stopped 2 true left 1", "…and said that not everything was", m);
}
{ // ---- a restart in a stop, and the command where nobody knows
  const h = make(); h.start(); await h.s.pause(); h.runs.length = 0;
  h.start(); await h.s.settled(); ok(h.s.paused && h.runs.join() === "freeze,frozen", "restarted while stopped: what it runs is stopped again");
  await h.s.resume(20); h.s.linked(ok1());
  ok("nothing" in await h.s.resume(20), "resume where nothing is stopped, and the site says so");
  h.s.unlinked(); const t = Date.now(), r = await h.s.resume(60);
  ok("no" in r && Date.now() - t < 2000, "…and where the site can't be reached: that is said", r);
  const w = h.s.resume(5000); await nap(10); h.s.linked(ok1({ n: 4, state: "stopped", ago: 3 }));
  ok("on" in await w && !h.s.paused && h.s.stops.stop === 4, "a stop that comes as the command waits for it: that one is meant");
  const l = h.all(); ok(/going 4$/.test(l) && !/true/.test(l), "…and the site hears that it went on", l);
}
done();
