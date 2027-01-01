// The count of the turns that agents begin without the person (host/src/chats/turn-rate.ts): when the next may begin.
//   bun host/test/test-turn-rate.mjs
// ci: checks.1 order=107 runner=bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALL, EACH, EVERY_MS, openTurnRate, URGENT_FROM, URGENT_HOUR } from "../src/chats/turn-rate.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("turn-rate");
const home = tempHome("sbtr-"), MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 30);
let n = 0;
const open = (more = {}) => { const file = more.file ?? join(home, `t${n++}.json`), clock = more.clock ?? { t: T0 }, said = [], logs = []; return { file, clock, said, logs, r: openTurnRate({ file, now: () => clock.t, past: (p) => said.push(p), log: (s) => logs.push(s), limits: more.limits }) }; };

ok(EACH === 2000 && ALL === 20_000 && EVERY_MS === 10 * MIN && URGENT_HOUR === 20 && URGENT_FROM === 10, "the numbers agreed on", [EACH, ALL, EVERY_MS]);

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
{ // ================= the 24 hours roll, and a restart doesn't begin them anew
  const x = open({ limits: { each: 3 } });
  for (let i = 0; i < 3; i++) x.r.begun("a");
  const y = open({ file: x.file, clock: x.clock, limits: { each: 3 } });
  ok(y.r.count("a") === 3 && y.r.wait("a") === T0 + EVERY_MS, "the same after a restart", y.r.count("a"));
  x.clock.t = T0 + 24 * HOUR - 1; ok(y.r.count("a") === 3, "each counts for a whole day");
  x.clock.t = T0 + 24 * HOUR + 7 * MIN; ok(y.r.count("a") === 0 && y.r.wait("a") === 0, "and not much longer", y.r.count("a"));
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
