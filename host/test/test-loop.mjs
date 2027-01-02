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
  // (something else was said in between: in doubt it goes, until it has gone round so often again)
  t += 10 * MIN; const anew = Array.from({ length: LOOP }, (_, i) => { t += 1000; return round(i); }).flat();
  ok(anew.every((w) => w === 0) && say("a", "b", "ping 23") === 10, "something new was said since: they go, and 20 rounds later it's 10 minutes again", anew);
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
{ // ================= round three and more
  const A = "a", B = "b", C = "c", D = "d";
  const ring = (who, { words = (x, i) => `over to you from ${x}, round ${i}`, rounds = 30, placeOf, unseen = () => false, between } = {}) => {
    const L = openLoops(undefined, same, placeOf); let t = T0, first = null;
    for (let i = 0; i < rounds && !first; i++) for (let k = 0; k < who.length && !first; k++) {
      const f = who[k], g = who[(k + 1) % who.length]; t += 1000; between?.(L, t, i); if (unseen(f, g)) continue;
      const r = L.look(f, g, words(f, i), t); r.count(); if (r.until !== null) first = { round: i, at: [f, g], n: r.round, first: r.first, min: (r.until - t) / MIN };
    }
    return { L, t, first };
  };
  let { L, t, first } = ring([A, B, C]); ok(first?.round === LOOP && first.at.join("") === "ab" && first.n.sort().join("") === "abc" && first.first && first.min === 10, "three that pass the same words round: 20 rounds go, the next waits 10 minutes", first);
  ok(ring([A, B, C, D]).first?.n.length === 4, "four as well"); ok(ring(Array.from({ length: 12 }, (_, i) => `n${i}`)).first?.n.length === 12, "and twelve");
  ok(!ring([A, B, C], { words: (x, i) => (x === "b" ? `from b: ${"abcdefghijklmnopqrstuvwxyzabcdefghij".slice(i % 9, 3 + i)}` : `from ${x} ${i}`) }).first, "one of them says something else each time: no loop");
  ok(!ring([A, B, C], { unseen: (f) => f === "c" }).first, "not back to where it began: no loop, however often");
  // ---- what only looks like one: nothing waits
  { const batches = (l, placeOf) => { const L = openLoops(undefined, same, placeOf); let t = T0, held = 0, doubt = 0; for (const [f, g, x, n] of l) for (let i = 1; i <= n; i++) { t += 1000; const r = L.look(f, g, `${x} ${i}`, t); r.count(); if (r.until !== null) held++; if (r.doubt) doubt++; } return [held, doubt]; };
    const a3 = batches([["a", "b", "build batch", 20], ["b", "c", "review batch", 19], ["c", "a", "approved batch", 19], ["a", "b", "build batch", 1]]), a2 = batches([["a", "b", "build batch", 20], ["b", "a", "approved batch", 19], ["a", "b", "build batch", 1]]);
    ok(!a3[0] && !a3[1] && !a2[0] && !a2[1], "all of one, then all of the next, and then one more: nothing went round, between three and between two", [a3, a2]);
    const many = []; for (let k = 0; k < 6; k++) many.push(["a", "b", "build batch", 10], ["b", "c", "review batch", 10], ["c", "a", "approved batch", 10]); ok(!batches(many)[0], "\u2026in six batches of ten as well: six rounds", batches(many));
    ok(!batches([["a", "p@other", "build", 20], ["q@other", "a", "approved", 19], ["a", "p@other", "build", 1]], (x) => x.split("@")[1] ?? null)[0], "\u2026over another computer too"); }
  for (const who of [[A, B], [A, B, C]]) for (const other of [false, true]) { const L = openLoops(undefined, same); let t = T0; const say = (k, x) => { t += 1000; const r = L.look(who[k], who[(k + 1) % who.length], x, t); r.count(); return r.until !== null || (!other && !!r.doubt); }, round = (i) => who.map((f, k) => say(k, `from ${f}, batch ${i}`)).some(Boolean);
    let held = false; if (other) { held = round(0); held = say(0, "please change the compiler") || held; } for (let i = 1; i <= 19; i++) held = round(i) || held;
    const two = [say(0, `from a, batch 20`), ...(other ? [] : [say(0, `from a, batch 21`)])]; ok(!held && !two.includes(true), `19 rounds of ${who.length}${other ? " since something else was said" : ", and two more that nobody answered"}: nothing waits yet`, [held, two]); }
  for (const who of [[A, B], [A, B, C]]) { const L = openLoops(undefined, same); let t = T0, held = 0, doubt = null, sure = 0; for (let i = 0; i < 40; i++) for (let k = 0; k < who.length; k++) { const f = who[k], g = who[(k + 1) % who.length]; for (const x of [`over from ${f} ${i}`, ...(k === 0 && i % 7 === 3 ? [`result ${"abcdefghij"[i % 10]}${"abcdefghij"[i / 10 | 0]}`] : [])]) { t += 1000; const r = L.look(f, g, x, t); r.count(); if (r.until !== null) held++; if (r.doubt) doubt ??= r.round ?? []; } }
    ok(!held && doubt && doubt.length === (who.length > 2 ? 3 : 0), `the same words round ${who.length}, with something else in between: in doubt they go, and it's known for the person`, [held, doubt]); }
  // (the waits grow while nothing else is said, and something new from any of the three ends that)
  L = openLoops(JSON.parse(JSON.stringify(L.save(t))), same); ok(isLoops(L.save(t)), "what is kept of it is in order");
  const say = (f, g, x) => { const r = L.look(f, g, x, t); r.count(); return r.until === null ? 0 : Math.round((r.until - t) / MIN); };
  t += 61 * MIN; ok(say("a", "b", "over to you from a, round 99") === 20, "nothing new since, also after a restart: 20 minutes");
  t += 21 * MIN; say("c", "a", "I have found it"); ok(say("a", "b", "over to you from a, round 99") === 0, "the third says something new: it goes");
  // (a coordinator with many that report: no ring)
  L = openLoops(undefined, same); let held = 0; for (let i = 0; i < 40; i++) for (let k = 0; k < 8; k++) { t += 500; for (const [f, g, x] of [[`w${k}`, "boss", `pack ${i} done`], ["boss", "queue", `pack ${i} of ${k} is ready`]]) { const r = L.look(f, g, x, t); r.count(); if (r.until !== null) held++; } }
  ok(!held, "many who report to one, who passes it on: all go");
  // (two of the three on another computer, which say a thing to each other that isn't seen here)
  const placeOf = (x) => (x.includes("@") ? x.split("@")[1] : null), far = ["a", "p@other", "q@other"];
  first = ring(far, { placeOf, unseen: (f, g) => f.includes("@") && g.includes("@") }).first; ok(first?.round === LOOP && first.n.length === 3, "a step on another computer, that isn't seen here: found as well", first);
  ok(!ring(["a", "p@other", "q@third"], { placeOf, unseen: (f, g) => f.includes("@") && g.includes("@") }).first, "…not one between two other computers' agents that are on different ones");
  L = openLoops(undefined, same, placeOf); held = 0; t = T0; for (let b = 0; b < 4; b++) { for (let i = 0; i < 12; i++) { t += 1000; const r = L.look("a", "p@other", `pack ${i} done`, t); r.count(); if (r.until !== null) held++; } for (let i = 0; i < 12; i++) { t += 1000; const r = L.look("q@other", "a", `run ${i} green`, t); r.count(); if (r.until !== null) held++; } }
  ok(!held, "two streams that don't answer each other: no loop");
  // (what it costs: a busy computer)
  L = openLoops(undefined, same); t = T0; for (let i = 0; i < 20; i++) for (let k = 0; k < 400; k++) L.look(`x${k}`, `y${(k * 7) % 400}`, `note ${i}`, t += 10).count(); const c0 = performance.now(); for (let k = 0; k < 20; k++) L.look(`x${k}`, `y${(k * 7) % 400}`, "note 9", t); ok((performance.now() - c0) / 20 < 20, "looked for among 400 pairs: well under 20 ms each", (performance.now() - c0) / 20);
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
  M.setPaused(false); ok(M.held().length === 0, "the person's pause ends: other words were said since, so these go", M.held().length);
  t += 11 * MIN; M.send(b, "alpha", "and on"); ok(!M.held().length && chats.sent.filter(([, x]) => /there\? 3\d/.test(x)).map(([, x]) => x.at(-1)).join() === "0,1,2", "…and go in their order", M.held().length);
  M.stop();
}
{ // ================= three agents here
  let t = T0; const ids = ["a", "b", "c"].map((x) => x.repeat(16)), names = ["alpha", "beta", "gamma"], told = [], chats = { sent: [], titleOf: (c) => c, get: (c) => ({ meta: { title: c } }), exists: () => true, send(c, m) { this.sent.push([c, m.text]); return "started"; }, messageState: () => null };
  const M = openMessages({ dir: join(home, "m3"), chats, now: () => t, retryMs: HOUR, alert: (c, x) => { told.push(x); } }); ids.forEach((id, i) => M.setAgent(id, { handle: names[i], tags: ["t"] }));
  const said = []; for (let i = 1; i <= 21; i++) for (let k = 0; k < 3; k++) { t += 4000; said.push(M.send(ids[k], names[(k + 1) % 3], `${names[k]} passes it on, ${i}`)); if (/^Held/.test(said.at(-1))) break; }
  ok(said.slice(0, 60).every((x) => /^Delivered/.test(x)) && /^Held: the same words have gone round between 3 agents, you and @beta among them, 20 times within an hour, so these wait and go by themselves in about 10 minutes\. Anything new that any of you writes goes at once\.$/.test(said[60]), "20 rounds go; the next waits, and its sender reads why", said[60]);
  ok(told.length === 1 && /^The same words have gone round between @alpha, @beta, @gamma 20 times within an hour; @alpha writes "alpha passes it on, 21"\./.test(told[0]), "the person is told once, with all three names", told);
  ok(/^Delivered/.test(M.send(ids[0], "beta", "the build is broken")), "anything new goes at once"); t += 11 * MIN; M.send(ids[0], "beta", "and on"); ok(!M.held().length && chats.sent.some(([, x]) => /passes it on, 21/.test(x)), "and it goes by itself", M.held().length);
  M.stop();
}
done();
