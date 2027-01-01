// A loop, seen by what is said (host/src/messages/loop.ts): the same words from both of two agents, over and over, wait; anything
// new goes at once; and a count alone is never a loop.
//   bun host/test/test-loop.mjs
// ci: checks.1 order=109 runner=bun
import "../../web/own-home.mjs";
import { join } from "node:path";
import { isLoops, LOOP, openLoops, WAITS, wordsOf } from "../src/messages/loop.ts";
import { openMessages } from "../src/messages/messages.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("loop");
const home = tempHome("sblp-"), MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 30), same = (s) => s;

ok(LOOP === 20 && WAITS.map((w) => w / MIN).join() === "10,20,40,60", "the numbers agreed on", WAITS);
ok(wordsOf("Pack 1 is  done,\n3.5 MB") === wordsOf("pack 22 is done, 12,000 MB") && wordsOf("pack 1 is done") !== wordsOf("pack 1 is fine"), "numbers, spaces and capitals don't count; one other word does", wordsOf("Pack 1 is  done,\n3.5 MB"));

{ // ================= the counting by itself
  let L = openLoops(undefined, same), t = T0;
  const say = (f, g, x) => { const r = L.look(f, g, x, t); r.count(); return r.until === null ? 0 : Math.round((r.until - t) / MIN); };
  const round = (i, x = `ping ${i}`, y = `pong ${i}`) => [say("a", "b", x), say("b", "a", y)];
  const first = Array.from({ length: LOOP }, (_, i) => { t += 1000; return round(i); }).flat();
  ok(first.every((w) => w === 0), "20 from each: all go at once", first);
  t += 1000; ok(say("a", "b", "ping 21") === 10, "the next one of the same words waits 10 minutes");
  t += 1000; ok(say("a", "c", "ping 21") === 0 && say("a", "b", "something else") === 0, "to another agent, or other words: at once");
  L = openLoops(JSON.parse(JSON.stringify(L.save(t))), same); t += MIN;
  ok(say("a", "b", "ping 22") === 9, "one more of them goes with the one that waits, also after a restart");
  // (something else was said in between: it begins anew)
  t += 10 * MIN; ok(say("a", "b", "ping 23") === 10, "something new was said since: 10 minutes again");
  const waits = []; for (let i = 0; i < 5; i++) { t += 61 * MIN; waits.push(say("a", "b", `ping ${i}`)); }
  ok(waits.join() === "20,40,60,60,60", "nothing new since: 20, 40, and an hour at most", waits);
  t += 61 * MIN; say("b", "a", "I see it now"); ok(say("a", "b", "ping 9") === 0, "a new answer ends it");
  t += 4 * HOUR; ok(Object.keys(L.save(t)).length === 0, "and nothing of it is kept for long");
}
{ // ================= what's no loop
  const L = openLoops(undefined, same); let t = T0, held = 0;
  const say = (f, g, x) => { const r = L.look(f, g, x, t); r.count(); if (r.until !== null) held++; t += 1000; };
  for (let i = 1; i <= 40; i++) say("a", "b", `pack ${i} done`);
  for (let i = 1; i <= 10; i++) say("b", "a", `thanks, look at ${"abcdefghij"[i - 1]}`);
  for (let i = 1; i <= 40; i++) say("a", "b", `pack ${i} done`);
  ok(!held, "80 reports in the same words, answered in different ones: all go");
  for (let i = 0; i < 100; i++) { say("c", "d", `ping ${i}`); say("d", "c", `pong ${i}`); t += 4 * MIN; }
  ok(!held, "the same words for hours, but fewer than 20 an hour: all go");
}
ok(isLoops({ "a>b": { seen: [[1, "x"]], rest: { x: { n: 0, at: 1, until: 2, to: "y" } } } }) && ![{ a: {} }, [], { a: { seen: [["1", "x"]] } }, { a: { seen: [], rest: { x: { n: 9, at: 1, until: 2, to: "" } } } }].some(isLoops), "a file that isn't one is known as that");

{ // ================= two agents here
  let t = T0; const a = "a".repeat(16), b = "b".repeat(16), told = [], chats = { sent: [], titleOf: (c) => c, get: (c) => ({ meta: { title: c } }), exists: () => true, send(c, m) { this.sent.push([c, m.text]); return "started"; }, messageState: () => null };
  const start = () => openMessages({ dir: join(home, "m"), chats, now: () => t, retryMs: HOUR, alert: (c, x) => { told.push(x); } });
  let M = start(); M.setAgent(a, { handle: "alpha", tags: ["t"] }); M.setAgent(b, { handle: "beta", tags: ["t"] });
  const got = (x) => chats.sent.filter(([, y]) => y === x).length;
  const said = []; for (let i = 1; i <= 20; i++) { t += 4000; said.push(M.send(a, "beta", `are you there? ${i}`), M.send(b, "alpha", `yes, I am. ${i}`)); }
  ok(said.every((x) => /^Delivered/.test(x)), "20 rounds go", said.find((x) => !/^Delivered/.test(x)));
  t += 4000; const w = M.send(a, "beta", "are you there? 21"), w2 = M.send(b, "alpha", "yes, I am. 21");
  ok(/^Held: you and @beta have sent each other the same words 20 times within an hour, so these wait and go by themselves in about 10 minutes\. Anything new that either of you writes goes at once\.$/.test(w) && /^Held: you and @alpha/.test(w2) && !got("are you there? 21"), "the next of each waits, and its sender reads why and how long", [w, w2]);
  ok(told.length === 1 && /^@alpha and @beta have sent each other the same words 20 times within an hour: "are you there\? 21"\./.test(told[0]), "the person is told once, with the words", told);
  ok(/^Delivered/.test(M.send(a, "beta", "the build is broken")) && /^Delivered/.test(M.send(b, "alpha", "I repair it")), "anything new goes at once, past those that wait");
  M.stop(); M = start(); ok(M.held().length === 2 && /already held/.test(M.send(a, "beta", "are you there? 21")), "after a restart they still wait, and the same one again is that one", M.held().length);
  t += 9 * MIN; M.send(a, "beta", "nine minutes on"); ok(!got("are you there? 21"), "not before their time");
  t += 2 * MIN; M.send(a, "beta", "eleven minutes on"); ok(got("are you there? 21") === 1 && got("yes, I am. 21") === 1 && !M.held().length, "then they go by themselves, once", M.held());
  M.setPaused(true); for (let i = 0; i < 3; i++) { t += 1000; M.send(a, "beta", `are you there? 3${i}`); }
  M.setPaused(false); ok(M.held().length === 3, "the person's pause ends: the same words still wait", M.held().length);
  t += 11 * MIN; M.send(b, "alpha", "and on"); ok(!M.held().length && chats.sent.filter(([, x]) => /there\? 3\d/.test(x)).map(([, x]) => x.at(-1)).join() === "0,1,2", "…and go in their order", M.held().length);
  M.stop();
}
done();
