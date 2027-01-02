// The count of the turns that agents begin without the person (host/src/chats/turn-rate.ts): when the next may begin.
//   bun host/test/test-turn-rate.mjs
// ci: checks.1 order=107 runner=bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALL, EACH, EVERY_MAX, EVERY_MS, openTurnRate, TURNS_STATE, URGENT_FROM, URGENT_HOUR } from "../src/chats/turn-rate.ts";
import { writeState } from "../src/state-file.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("turn-rate");
const home = tempHome("sbtr-"), MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 30);
let n = 0;
const open = (more = {}) => { const file = more.file ?? join(home, `t${n++}.json`), clock = more.clock ?? { t: T0 }, said = [], logs = []; return { file, clock, said, logs, r: openTurnRate({ file, now: () => clock.t, past: (p) => said.push(p), log: (s) => logs.push(s), limits: more.limits, ...(more.paid ? { paid: more.paid } : {}) }) }; };

ok(EACH === 2000 && ALL === 20_000 && EVERY_MS === 10 * MIN && URGENT_HOUR === 20 && URGENT_FROM === 10, "the default numbers", [EACH, ALL, EVERY_MS]);

{ // ================= one agent
  const x = open({ limits: { each: 5 } });
  for (let i = 0; i < 5; i++) { ok(x.r.wait("a") === 0, `turn ${i + 1} of 5 begins at once`); x.r.begun("a"); x.clock.t += 1000; }
  ok(x.r.wait("a") === T0 + 4000 + EVERY_MS, "past its number the next waits, ten minutes from the last one", x.r.wait("a") - T0);
  ok(x.r.wait("b") === 0, "…and no other agent does");
  x.clock.t = T0 + 4000 + EVERY_MS - 1; ok(x.r.wait("a") > 0, "a moment before it still waits");
  x.clock.t++; ok(x.r.wait("a") === 0, "then it begins");
  x.r.begun("a"); ok(x.r.wait("a") === x.clock.t + EVERY_MS, "and the next ten minutes later");
  ok(x.said.length === 1 && x.said[0].chat === "a" && x.said[0].limit === 5, "that it's past its number is said once", x.said);
  // (a day of that: at most 144 more)
  let more = 0; for (const end = x.clock.t + 23 * HOUR; x.clock.t < end; x.clock.t += MIN) if (!x.r.wait("a")) { x.r.begun("a"); more++; }
  ok(more <= 23 * 6 && more >= 23 * 6 - 6, "a day at the limit: six an hour", more);
}
{ // ================= the person's own numbers, and "go on"
  const x = open({ limits: { each: 3, all: 6 } }), past3 = (c) => { for (let i = 0; i < 3; i++) x.r.begun(c); };
  past3("a"); ok(x.r.wait("a") > 0 && JSON.stringify(x.r.shown()) === '{"each":3,"all":6,"usual":{"each":3,"all":6},"goesOn":[]}', "without a choice: the default numbers", x.r.shown());
  x.r.set({ each: 4 }); ok(x.r.wait("a") === 0 && x.r.limits.all === 6, "a larger one holds at once, the other stays"); x.r.begun("a"); ok(x.r.wait("a") > 0 && x.said.length === 2 && x.said[1].limit === 4, "and reached, it's said with the new number", x.said);
  x.r.set({ each: null }); ok(x.r.wait("a") === 0 && x.r.shown().each === null, "none: nobody waits for it");
  const again = open({ file: x.file, clock: x.clock, limits: { each: 3, all: 6 } }); ok(again.r.shown().each === null && again.r.wait("a") === 0, "kept over a restart", again.r.shown());
  x.r.begun("b"); x.r.begun("b"); ok(x.r.wait("b") > 0 && x.said.length === 3 && x.said[2].chat === undefined, "the computer's number still holds", x.said);
  const bad = [0, -1, 1.5, 1_000_001, NaN, "5"].filter((n) => { try { x.r.set({ all: n }); return true; } catch { return false; } }); ok(!bad.length && x.r.limits.all === 6, "no number there isn't", bad);
  const until = x.r.goOn(""); ok(until === x.clock.t + 24 * HOUR && x.r.wait("b") === 0 && x.r.shown().goesOn[0].until === until && !("conversation" in x.r.shown().goesOn[0]), "the computer goes on", x.r.shown());
  x.r.set({ each: 2 }); ok(x.r.wait("b") > 0, "that doesn't lift one agent's own number"); x.r.goOn("b"); ok(x.r.wait("b") === 0 && x.r.wait("a") > 0, "…which is lifted for that agent alone");
  const n = x.said.length; x.r.begun("b"); ok(x.said.length === n, "while it goes on, nothing is said of it");
  const kept = open({ file: x.file, clock: x.clock, limits: { each: 3, all: 6 } }); ok(kept.r.wait("b") === 0 && kept.r.wait("a") > 0, "that too over a restart");
  const back = x.clock.t; x.clock.t -= 48 * HOUR; ok(!x.r.shown().goesOn.length, "a clock that was set back: never for longer than a day"); x.clock.t = back;
  x.clock.t += 23 * HOUR; for (let i = 0; i < 3; i++) x.r.begun("b"); x.clock.t += HOUR - 1; ok(x.r.past("b") === false, "for 24 hours"); x.clock.t++; ok(x.r.past("b") === true && !x.r.shown().goesOn.length, "then the number holds again"); x.r.begun("b"); ok(x.said.at(-1).limit === 2 || x.said.at(-1).limit === 6, "and it's said again", x.said.at(-1));
  x.r.goOn("b"); x.r.forget("b"); ok(!x.r.shown().goesOn.length, "a removed conversation leaves nothing");
  // (what can't be kept doesn't hold)
  const f = join(home, "newer.json"); writeFileSync(f, JSON.stringify({ v: 99 })); const y = open({ file: f, limits: { each: 3 } }); let no = ""; try { y.r.set({ each: null }); } catch (e) { no = e.message; } try { y.r.goOn("a"); no += "|went"; } catch {}
  ok(/can't be read/.test(no) && !/went/.test(no) && y.r.limits.each === 3, "a file of a newer version: nothing is changed, and it says so", no);
}
{ // ================= only what is known to be paid by the piece has a number
  const pays = new Set(["paid", "b"]), paid = (c) => { if (c === "odd") throw new Error("no"); return pays.has(c); }, limits = { each: 3, all: 5 }, x = open({ limits, paid });
  for (let i = 0; i < 50; i++) { x.r.begun("s"); x.r.begun("s2"); x.r.begun("odd"); }
  ok(["s", "s2", "odd", "b"].every((c) => x.r.wait(c) === 0 && !x.r.past(c)) && !x.said.length && x.r.count("s") === 50 && x.r.all() === 0, "on a subscription, or not known: 50 turns each and none waits, nobody is told, and they count for nothing", [x.said, x.r.all()]);
  for (let i = 0; i < 3; i++) x.r.begun("paid"); ok(x.r.wait("paid") > 0 && x.r.wait("b") === 0 && x.said.length === 1 && x.said[0].top.every((y) => y.chat === "paid"), "one that pays by the piece has its number", x.said);
  // (a turn stays what it was, whatever the agent runs on later, and over a restart)
  pays.add("s"); ok(x.r.wait("s") === 0 && x.r.wait("b") === 0 && x.r.all() === 3, "an agent that pays from now on: its turns from before don't count against it, nor against others", x.r.all());
  pays.delete("paid"); const again = open({ file: x.file, clock: x.clock, limits: { each: 3, all: 3 }, paid });
  ok(x.r.all() === 3 && again.r.all() === 3 && (again.r.begun("b"), again.r.wait("b")) > 0 && again.r.wait("paid") === 0, "\u2026and one that's on a subscription since: what it paid for still counts, after a restart too", [x.r.all(), again.r.all()]);
  // (what it runs on is known for good only once its sign-in is chosen)
  const y = open({ limits: { each: 2, all: 9 }, paid: (c) => pays.has(c) }); y.r.begun("m"); pays.add("m"); y.r.runsOn("m"); y.r.runsOn("m"); ok(y.r.all() === 1, "counted as what it really ran on: paid", y.r.all());
  y.r.begun("m"); const two = [y.r.all(), y.said.length]; pays.delete("m"); y.r.runsOn("m"); ok(two.join() === "2,1" && y.r.all() === 1 && open({ file: y.file, clock: y.clock, paid: () => true }).r.all() === 1, "\u2026and the other way round; kept so", [two, y.r.all()]);
  // (20 agents with 1,000 turns each, one that pays; then the host starts anew and doesn't know yet which is which)
  const slice = Math.floor(T0 / 360_000), f = join(home, "many.json"), chats = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`c${i}`, { slices: [[slice, 1000]], last: T0 }])); writeState(f, TURNS_STATE, { chats: { ...chats, p: { slices: [[slice, 1]], last: T0, paid: [[slice, 1]], pays: true } } });
  const z = open({ file: f, paid: (c) => c === "p" }); ok(z.r.wait("p") === 0 && z.r.wait("c1") === 0 && z.r.all() === 1, "20,000 turns from before, of which nobody knows who paid: nobody waits for them", z.r.all());
}
{ // ================= the 24 hours roll, and a restart doesn't begin them anew
  const x = open({ limits: { each: 3 } });
  for (let i = 0; i < 3; i++) x.r.begun("a");
  const y = open({ file: x.file, clock: x.clock, limits: { each: 3 } });
  ok(y.r.count("a") === 3 && y.r.wait("a") === T0 + EVERY_MS, "the same after a restart", y.r.count("a"));
  x.clock.t = T0 + 24 * HOUR - 1; ok(y.r.count("a") === 3, "each counts for a whole day");
  x.clock.t = T0 + 24 * HOUR + 7 * MIN; ok(y.r.count("a") === 0 && y.r.wait("a") === 0, "and not much longer", y.r.count("a"));
}
{ // ================= a time of the agent's own, a year at most
  const x = open(), no = (ms) => { try { x.r.setEvery("a", ms); return ""; } catch (e) { return e.message; } };
  ok(no(EVERY_MAX) === "" && [EVERY_MAX + MIN, Number.MAX_SAFE_INTEGER * MIN].every((ms) => /at most 525,600/.test(no(ms))) && x.r.every("a") === EVERY_MAX, "a year is taken, more is refused, and it stays as it was", x.r.every("a"));
  const file = join(home, "far.json"); writeFileSync(file, JSON.stringify({ v: 1, data: { chats: { a: { slices: [[Math.floor(T0 / 360_000), 2]], last: T0, every: 2e11 * MIN } } } }));
  const y = open({ file }); ok(y.r.count("a") === 2 && y.r.every("a") === EVERY_MAX && new Date(y.r.wait("a")).getTime() === T0 + EVERY_MAX && !y.logs.length, "a longer one in the file counts as a year, and the counts stay", [y.r.every("a"), y.logs]);
  y.r.forget("a"); ok(!readFileSync(file, "utf8").includes("every") && y.r.every("a") === 0, "it goes with its chat", readFileSync(file, "utf8"));
}
{ // ================= the whole computer
  const x = open({ limits: { each: 100, all: 6 } });
  for (const c of ["a", "a", "a", "b", "b", "c"]) x.r.begun(c);
  ok(["a", "b", "c"].every((c) => x.r.wait(c) === T0 + EVERY_MS), "past the computer's number each agent's come together");
  ok(x.r.wait("new") === 0, "one that had none yet begins one", x.r.wait("new"));
  ok(x.said.length === 1 && x.said[0].chat === undefined && x.said[0].top.map((t) => t.chat).join() === "a,b,c", "said once, with the three that take most", x.said);
}
{ // ================= urgent ones
  const x = open({ limits: { each: 1 } });
  x.r.begun("a");
  ok(x.r.wait("a") > 0 && x.r.wait("a", ["s1"]) === 0, "an urgent message begins a turn past the number");
  let went = 0; for (let i = 0; i < 30; i++) { x.clock.t += 1000; if (!x.r.wait("a", ["s1"])) { x.r.begun("a", ["s1"]); went++; } }
  ok(went === 10, "ten of one sender's in an hour", went);
  ok(x.r.wait("a", ["s1", "s2"]) === 0, "…and another's still go");
  for (let i = 0; i < 30; i++) { x.clock.t += 1000; const f = `s${2 + (i % 5)}`; if (!x.r.wait("a", [f])) { x.r.begun("a", [f]); went++; } }
  ok(went === 20, "twenty in an hour for the agent that is woken, whoever sends", went);
  const at = x.r.wait("a", ["s9"]); ok(at > x.clock.t && at <= x.clock.t + EVERY_MS, "the 21st goes with the next turn, ten minutes later at most", at - x.clock.t);
  const y = open({ file: x.file, clock: x.clock, limits: { each: 1 } });
  ok(y.r.wait("a", ["s9"]) === at, "the same after a restart");
  x.clock.t = at; ok(y.r.wait("a", ["s9"]) === 0, "then it does"); y.r.begun("a", ["s9"]);
  ok(y.r.wait("a", ["s9"]) > 0, "…as the turn of those ten minutes, not as an urgent one");
  x.clock.t = T0 + HOUR + 2 * MIN; ok(y.r.wait("a", ["s1"]) === 0, "an hour later urgent ones go again");
  const z = open(); z.r.begun("a", ["s1"]);
  ok(!readFileSync(z.file, "utf8").includes("s1"), "under the number an urgent one is a turn like any other");
}
{ // ================= a made-up day: three agents in a ring, each message begins the next one's turn
  for (const urgent of [false, true]) {
    // (a file it leaves as it is: it counts in memory alone, or this would be thousands of writes to the disk)
    const file = join(home, "ring.json"); writeFileSync(file, JSON.stringify({ v: 9, data: {} }));
    const x = open({ file }), day = 24 * HOUR, w = [0, 0, 0]; let turns = 0, i = 0;
    for (const end = T0 + day; ;) {
      const me = "abc"[i % 3], from = urgent ? ["abc"[(i + 2) % 3]] : [], at = x.r.wait(me, from);
      if (at) x.clock.t = Math.max(x.clock.t, at);
      if (x.clock.t >= end) break;
      x.r.begun(me, from); w[i % 3]++; turns++; i++; x.clock.t += 5000;
    }
    const most = 3 * (EACH + (urgent ? 26 : 6) * 24);
    ok(turns < most, `three agents in a ring${urgent ? ", all urgent" : ""}: slowed, never without end`, [turns, most]);
  }
}
{ // ================= files that can't be read or written, and a clock that's set back
  const bad = join(home, "bad.json"); writeFileSync(bad, JSON.stringify({ v: 9, data: {} }));
  const x = open({ file: bad }); x.r.begun("a");
  ok(x.r.count("a") === 1 && readFileSync(bad, "utf8") === JSON.stringify({ v: 9, data: {} }) && x.logs.length === 1, "a newer version's file is left as it is, and it counts afresh", x.logs);
  const y = open({ file: join(home, "no", "t.json") }); y.r.begun("a"); y.r.begun("a");
  ok(y.r.count("a") === 2 && y.logs.length === 1, "one that can't be written: it counts on in memory, said once", y.logs);
  const z = open({ limits: { each: 1 } }); z.r.begun("a"); z.clock.t -= 5 * HOUR;
  ok(z.r.wait("a") === 0, "a clock set back holds nothing for hours");
  z.r.forget("a"); ok(z.r.count("a") === 0 && !readFileSync(z.file, "utf8").includes('"a"'), "a removed conversation isn't counted any more");
}
done();
