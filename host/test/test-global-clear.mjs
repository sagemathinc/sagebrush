// Threads in which nobody has said anything for weeks go from a host's copy of the global records (host/src/global/
// records.ts, threadOver; store.ts, clear): what goes, when, and what never does; it doesn't come back; the host's own board
// keeps what was said there; nothing goes that isn't noted first; and notes stay, every version.
//   bun host/test/test-global-clear.mjs
// ci: checks.1 order=63 runner=bun
import { cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { openBoard } from "../src/board/store.ts";
import { bridgeBoard, withSigned } from "../src/global/board.ts";
import { openPerson } from "../src/board/person.ts";
import { startHost } from "../src/main.ts";
import { openCarry } from "../src/global/carry.ts";
import { idOf, openGlobal } from "../src/global/store.ts";
import { registerGlobalVerbs } from "../src/verbs/global.ts";
import { afterOf, boardOf, COPY_MAX, ENDS_MAX, goesNow, Gone, inThread, notesOf, QUIET_KEEP_MS, textOf } from "../src/global/records.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("global-clear");
const home = tempHome(), H = 3_600_000, T0 = Date.UTC(2026, 11, 20, 12);
const browser = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (r) => ({ ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }) };
};
/** as a host starts it */
const open = (name, signers, now) => { const G = openGlobal({ dir: join(home, name), macKey: new Uint8Array(32).fill(7), signers: () => signers, now }); G.begin(); return G; };
const agent = (host, c = "a") => ({ host, name: host, conversation: c.repeat(16) });
const signed = async (G, p, kind, of, data) => { const rec = await p.sign({ v: 2, kind, of, ...afterOf(kind, { key: p.key }, G.of(of)), by: { key: p.key }, data }); return G.add([rec]).took.length === 1 && rec; };
const give = (A, B) => { const l = [...A.all()]; return B.add(l.map((k) => k.rec), "other", l.map(A.age)); };

// ---- threads: what goes is by how long a copy has lived with it, a day at most from one look to the next
const DAY = 24 * H, of = (i) => `t${String(i).padStart(10, "0")}`, post = (i) => `p${String(i).padStart(10, "0")}`, bare = (id, text, title) => ({ post: id, kind: "note", text, ...(title ? { title } : {}) });
/** so many days, each copy looking once in each */
/** whether that thread is there, and how many are: of one that went only what says that it ended stays */
const is = (g, i) => g.of(of(i)).length > 0 && !g.over(of(i)), live = (g) => new Set([...g.all()].filter((k) => inThread(k.rec) && !g.over(k.rec.of)).map((k) => k.rec.of)).size;
const pass = (t, n, ...copies) => { for (let i = 0; i < n; i++) { t.now += DAY; for (const g of copies) g.clear(); } };
{
  const p = await browser(), q = await browser(), t = { now: T0 }, now = () => t.now, a = agent("hostA"), b = agent("hostB", "b");
  let n = 0;
  const G = open("t-1", [p.key], now), K = open("t-2", [p.key], now);
  const say = (i, title = `T ${i}`, kind = "note", by = a) => { const id = post(++n); return G.make("post", of(i), { post: id, kind, text: `x${n}`, ...(title ? { title } : {}) }, by) && id; };
  const person = async (i, data, who = p) => { const id = data.post ?? post(++n); await signed(G, who, "post", of(i), { post: id, kind: "note", text: "do it", title: `T ${i}`, ...data }); return id; };
  say(1); G.make("done", of(1), {}, a);                                        // ended
  say(2);                                                                      // left open
  say(3); G.make("done", of(3), {}, a); say(3, "");                            // …said more after the end
  say(4); await person(4, {}); G.make("done", of(4), {}, a);                   // ended by an agent; the person's word holds
  await person(5, {}); await signed(G, p, "done", of(5), {});                  // ended by the person
  await person(6, { until: T0 + 20 * DAY });                                   // was to hold for twenty days
  const w = await person(7, {}); await person(7, { post: w, ended: "withdrawn" }); // withdrawn
  await person(8, {}, q); G.make("done", of(8), {}, a);                        // by a browser this copy doesn't know
  say(9); G.make("done", of(9), {}, a); await signed(G, p, "done", of(9), { open: true }); // opened again
  say(10); G.make("done", of(10), {}, a);
  say(11, "T 11", "question"); say(11, "");                                    // a question nobody answered
  say(12, "T 12", "question"); say(12, "", "note", b);                         // …and one that was
  say(13, "T 13", "proposal"); G.make("done", of(13), {}, a);                  // a rule the person hasn't kept or dropped
  const rule = say(14, "T 14", "proposal"); await signed(G, p, "decide", of(14), { post: rule, how: "dropped" }); G.make("done", of(14), {}, a); // …and one they dropped
  give(G, K);
  const N = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], has = (g) => N.filter((i) => is(g, i)).join(), every = N.join();
  ok(has(G) === every && has(K) === every, "fourteen threads", [has(G), has(K)]);
  pass(t, 13, G);
  ok(has(G) === every, "thirteen days: all there", has(G));
  say(10, ""); G.make("done", of(10), {}, a); pass(t, 1, G);
  ok(has(G) === "2,3,4,6,7,8,9,10,11,12,13" && !readdirSync(join(home, "t-1", "records")).some((f) => !G.get(f.replace(".json", ""))), "two weeks: those that were ended are gone, their files too; one with a word since stays", has(G));
  const back = give(K, G);
  ok(!back.took.length && back.had > 0 && has(G) === "2,3,4,6,7,8,9,10,11,12,13", "a copy that still has them doesn't bring them back", [back, has(G)]);
  pass(t, 45, G); ok(has(G) === "2,3,4,6,7,8,9,11,12,13", "59 days: those that were left open are there", has(G));
  pass(t, 1, G);
  ok(has(G) === "4,6,8,11,13", "two months: they go too. What the person said and didn't end stays, also with its day past, and where this copy doesn't know who signed it; and so does what still asks something", has(G));
  // (an answer, and it goes as any other)
  say(11, "", "note", b); pass(t, 59, G); const till = has(G); pass(t, 1, G);
  ok(till === "4,6,8,11,13" && has(G) === "4,6,8,13", "a question that was answered: two months after that", [till, has(G)]);
  // (words on browsers never go)
  await signed(G, p, "browser", q.key, { mine: true }); pass(t, 400, G); ok(G.of(q.key).length === 1 && has(G) === "4,6,8,13", "what the person said of a browser stays for good");
}
// ---- hosts that work together take from each other what they lack (carry.ts), each with a list of its own of what went
{
  const p = await browser(), t = { now: T0 }, now = () => t.now, a = agent("hostA"), A = open("l-1", [p.key], now), B = open("l-2", [p.key], now), verbs = new Map(), peer = { peer: { kind: "host", id: "k" }, conn: { paired: true, key: "k" } };
  registerGlobalVerbs({ register: (v) => verbs.set(v.name, v) }, { global: A, sessions: () => ({}), host: () => ({ id: "hostA", name: "A" }) });
  let asked = 0;
  const Y = openCarry({ digest: B.digest, get: B.get, gone: B.gone, add: (l, id, ages) => B.addAll(l, id, ages), onChange: () => () => {} }, 60_000, () => {}), met = () => Y.met({ id: "hostA", call: async (m, x) => { asked += Number(m === "global.take"); return { result: await verbs.get(m).handler(verbs.get(m).params(x), peer) }; } });
  let n = 500;
  const say = (i, title) => A.make("post", of(i), { post: post(++n), kind: "note", text: `x${n}`, ...(title ? { title } : {}) }, a), host = "h".repeat(43);
  // (many answers, so that what comes with the new one isn't in one part with the rest: addAll)
  for (const i of [1, 2]) { say(i, `T ${i}`); for (let k = 0; k < 25; k++) say(i); A.make("done", of(i), {}, a); }
  await signed(A, p, "host", host, { id: "h".repeat(26), name: "big", linked: true });
  await met(); const all = B.count();
  pass(t, 15, B); const left = B.count(); asked = 0; await met();
  ok(all === A.count() && left === 3 && B.count() === 3 && !asked && !is(B, 1), "a thread went from one of two linked hosts: it doesn't come back from the other, and isn't asked for", [all, A.count(), left, B.count(), asked]);
  // (told of the new one alone, as a host tells another)
  Y.news("hostA", [say(1).id]); await Y.settled(); await Y.settled();
  ok(is(B, 1) && B.of(of(1)).length === A.of(of(1)).length && !is(B, 2), "something new in it there: all of it comes, its start too, and nothing of the other", [B.of(of(1)).length, A.of(of(1)).length]);
  pass(t, 100, A, B); await met();
  ok(!is(A, 1) && !is(B, 1) && [A, B].every((g) => g.of(host).length === 1 && !g.over(host)), "what the person said of a host is no thread: it stays for good", [A.of(host).length, B.of(host).length]);
  Y.stop();
}
{
  // (a share full of the ends of threads that went: what is new still has room, and nothing of those comes back)
  const t = { now: T0 }, by = agent("hostA"), G = openGlobal({ dir: join(home, "l-3"), macKey: new Uint8Array(32).fill(7), signers: () => [], now: () => t.now, share: 100 }), rec = (kind, of, data, after = []) => ({ v: 2, kind, of, after: after.map(idOf), n: 1 + after.length, by, data });
  const l = Array.from({ length: 50 }, (_, i) => { const s = rec("post", of(600 + i), bare(post(600 + i), "x", `T ${i}`)); return [s, rec("done", of(600 + i), {}, [s])]; }), notes = Array.from({ length: 52 }, (_, i) => rec("note", `fullends-${i.toString(16).padStart(8, "0")}`, { kind: "fact", description: `f${i}`, body: "" }));
  const first = G.add(l.flat(), "hostA").took.length; pass(t, 15, G); const ends = G.count(), took = G.add(notes, "hostA").took.length, back = G.add(l.flat(), "hostA");
  ok(first === 100 && ends === 50 && took === 52 && !back.took.length && ![...G.all()].some((k) => k.rec.kind === "post"), "the ends of threads that went leave a host room for what is new, and none of those threads comes back", [first, ends, took, back.took.length]);
}
// ---- a clock that is wrong
{
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), YEAR = 365 * DAY, has = (g) => [1, 2, 3].filter((i) => is(g, i)).join();
  const fill = (g) => { g.make("post", of(1), { ...bare(post(1), "What broke?", "Asks"), kind: "question" }, a); g.make("post", of(2), bare(post(2), "x", "Open"), a); g.make("post", of(3), bare(post(3), "x", "Ended"), a); g.make("done", of(3), {}, a); };
  let G = open("wrong", [], now); fill(G);
  t.now += YEAR; for (let i = 0; i < 5; i++) G.clear(); const ahead = has(G);
  G.stop(); G = open("wrong", [], now); const started = has(G);
  t.now = T0 + H; G.clear(); const right = has(G), ids = G.ids().length;
  ok([ahead, started, right].every((x) => x === "1,2,3") && ids === 4, "a clock a year ahead, also as the host starts, and right again: nothing went", [ahead, started, right, ids]);
  t.now = T0 - YEAR; G.clear(); G.make("post", of(4), bare(post(4), "x", "Made then"), a); G.make("done", of(4), {}, a);
  t.now = T0 + 2 * H; G.clear();
  ok(has(G) === "1,2,3" && G.of(of(4)).length === 2, "…a year behind, and right again: nor did what was made then", [has(G), G.of(of(4)).length]);
  pass(t, 10, G); const ten = has(G); pass(t, 4, G);
  ok(ten === "1,2,3" && has(G) === "1,2", "…and what was ended goes in its time", [ten, has(G)]);
  // (looked at once in three months; and one whose count was lost)
  const S = open("seldom", [], now); fill(S); for (let i = 0; i < 10; i++) { t.now += 90 * DAY; S.clear(); }
  ok(has(S) === "1,2,3", "a computer that is on for a moment every three months: ten times aren't two weeks", has(S));
  S.stop();
  for (const [i, x] of ["{", JSON.stringify({ v: 2, data: { test: true } })].entries()) {
    const at = join(home, "seldom", "ages.json"); writeFileSync(at, x);
    const L = open("seldom", [], now); pass(t, 100, L); L.stop();
    ok(has(L) === "1,2,3" && readFileSync(at, "utf8") === x, ["how long it has been here can't be read", "it's a newer host's"][i] + ": nothing goes, and that file stays as it is", [has(L), readFileSync(at, "utf8")]);
  }
  // (what somebody else says of how old it is makes nothing go)
  const O = open("said-old", [], now), l = [...open("said-by", [], now).all()]; const M = open("said-by", [], now); fill(M); O.add([...M.all()].map((k) => k.rec), "hostB", [...M.all()].map(() => 50 * YEAR / 5)); O.clear();
  ok(!l.length && has(O) === "1,2,3", "whoever gives a thread says that it's ten years old: it's here for as long as any other", has(O));
}
// ---- copies that were away
{
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), b = agent("hostB", "b"), A = open("on-a", [], now);
  A.make("post", of(1), bare(post(1), "first", "What broke"), a); A.make("post", of(1), bare(post(2), "second"), a); A.make("done", of(1), {}, a);
  A.make("post", of(2), bare(post(3), "first", "Quiet"), a); A.make("done", of(2), {}, a);
  let B = open("off-b", [], now), C = open("off-c", [], now); give(A, B); give(A, C); B.stop(); C.stop();
  pass(t, 100, A); const none = live(A);
  B = open("off-b", [], now); const there = B.count(), back = give(B, A);
  ok(none === 0 && there === 5 && back.had === 5 && !live(A), "a host that was off for months has what went elsewhere: it doesn't come back", [none, there, back]);
  const again = open("on-a", [], now); give(B, again); ok(!live(again), "…nor after a restart", again.count());
  // (somebody wrote there while it was away)
  C = open("off-c", [], now); C.make("post", of(1), bare(post(4), "I know it"), b);
  const got = give(C, A), g = boardOf(A.all(), now()).get(of(1));
  ok(is(A, 1) && A.of(of(1)).length === 4 && g?.posts.map((p) => p.text).join() === "first,second,I know it" && g.title === "What broke" && !is(A, 2), "…somebody wrote in one of them there: that thread comes whole, its start too, and the other doesn't", [got, g]);
  A.clear(); give(A, B); pass(t, 13, A, B, C); give(B, A); give(C, B); const last = [A, B, C].map((x) => x.of(of(1)).length); pass(t, 1, A, B, C);
  ok(last.join() === "4,4,4" && [A, B, C].every((x) => x.of(of(1)).length === 4), "…and it's there for as long as any other", last);
  pass(t, 60, A, B, C); ok([A, B, C].every((x) => !live(x)), "…then gone from all", [A, B, C].map(live));
}
{
  // (three that count at different paces, and give each other all they have every day)
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), l = [0, 1, 2].map((i) => open(`pace-${i}`, [], now)), gone = [0, 0, 0], back = [];
  for (let i = 1; i <= 5; i++) { l[0].make("post", of(i), bare(post(i), "x", `T ${i}`), a); l[0].make("done", of(i), {}, a); }
  for (let d = 1; d <= 120; d++) {
    t.now += DAY; for (const [i, g] of l.entries()) if (d % (i + 1) === 0) g.clear();
    for (const x of l) for (const y of l) if (x !== y) give(x, y);
    for (const [i, g] of l.entries()) { if (gone[i] && live(g)) back.push([d, i]); if (!live(g)) gone[i] ||= d; }
  }
  ok(gone.every(Boolean) && gone[2] > gone[0] && !back.length, "three copies that count at different paces: it goes from each once, and doesn't come back", [gone, back]);
  const G = new Gone(); for (let i = 0; i < COPY_MAX + 10; i++) G.add(`t${i}`, [i.toString(16).padStart(40, "0")], []);
  ok(G.list().length === COPY_MAX && !G.has("0".repeat(40)) && G.has((COPY_MAX + 9).toString(16).padStart(40, "0")), "of what went, as many are known as a copy holds: the latest", G.list().length);
}
// ---- an agent that answers in a thread only this host still has
{
  const t = { now: T0 }, now = () => t.now, G = open("answer", [], now), me = { host: "hostA", name: "a" }, who = { conversation: "a".repeat(16) }, scopes = new Set(["global", "host"]);
  let board; const B = bridgeBoard({ global: G, board: () => board, me: () => me, now });
  board = openBoard({ dir: join(home, "answer-board"), macKey: new Uint8Array(32), global: B.write, claims: B.claims, over: B.over, now }); B.start();
  const id = board.post({ title: "What broke", text: "x", scope: "global" }, who, scopes).thread.id;
  ok(board.reply(id, { text: "y" }, who, scopes).ok, "(a thread for every host, answered)");
  pass(t, QUIET_KEEP_MS / DAY, G);
  const l = [board.reply(id, { text: "z" }, who, scopes), board.claim(id, who, scopes), board.done(id, "z", who, scopes)];
  ok(l.every((x) => !x.ok && /only one computer still has it: start a new one/.test(x.why)) && G.over(id), "a reply, a claim or an end there is refused, with what to do instead", l.map((x) => x.why ?? x.ok));
  ok(JSON.stringify(board.search("What broke", scopes)).includes(id), "…and the thread is still found on this host");
}
// ---- whose end it is, and a part that isn't here
{
  const p = await browser(), q = await browser(), t = { now: T0 }, now = () => t.now, a = agent("hostA"), G = open("whose", [p.key], now), A = open("whole-a", [], now), B = open("whole-b", [], now), has = (g) => [1, 2, 3].filter((i) => is(g, i)).join();
  G.make("post", of(1), bare(post(1), "x", "Open"), a); await signed(G, q, "done", of(1), {});
  pass(t, 59, G); const till = has(G); pass(t, 1, G);
  ok(till === "1" && has(G) === "", "ended by a browser nobody here knows: a thread that wasn't ended", [till, has(G)]);
  // (its start, or what another record of it answers, hasn't come)
  for (const i of [2, 3]) { A.make("post", of(i), bare(post(10 * i), "first", `T ${i}`), a); A.make("post", of(i), bare(post(10 * i + 1), "second"), agent("hostB", "b")); A.make("done", of(i), {}, a); }
  const l = [...A.all()].filter((k) => k.rec.data.post !== post(20) && k.rec.data.post !== post(31)); pass(t, 1, A, B); B.add(l.map((k) => k.rec), "other");
  pass(t, 59, A, B); const both = [has(A), has(B)]; pass(t, 1, B);
  ok(both.join(" ") === " 2,3" && has(B) === "", "one that lacks its start here, or a post its end answers: as one that wasn't ended", [both, has(B)]);
}
// ---- noted before it goes
{
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), at = join(home, "noted", "ages.json"); let G = open("noted", [], now);
  G.make("post", of(1), bare(post(1), "x", "Ended"), a); G.make("done", of(1), {}, a); const l = [...G.all()].map((k) => k.rec);
  pass(t, 13, G); renameSync(at, `${at}.was`); mkdirSync(at); pass(t, 3, G); const kept = G.count(); rmdirSync(at); renameSync(`${at}.was`, at); G.stop();
  G = open("noted", [], now); const again = G.count(); pass(t, 1, G); const n = live(G), back = G.add(l, "hostB");
  ok(kept === 2 && again <= 2 && n === 0 && back.had === 2 && !live(G), "what went can't be noted: nothing goes until it can, and then it doesn't come back", [kept, again, n, back]);
}
// ---- the person's words stay on the host's own board; and notes stay, all their versions
{
  const p = await browser(), t = { now: T0 }, now = () => t.now, G = open("words", [p.key], now), me = { host: "hostA", name: "a" }, scopes = new Set(["global", "host"]), mac = new Uint8Array(32);
  let board; const B = bridgeBoard({ global: G, board: () => board, me: () => me, now }), own = () => openPerson({ dir: join(home, "words-board"), seqFile: join(home, "words-seq.json"), macKey: mac, host: "hostA", now });
  const start = () => (board = openBoard({ dir: join(home, "words-board"), macKey: mac, person: withSigned(own(), G, now), global: B.write, claims: B.claims, over: B.over, now })); start(); B.start();
  await signed(G, p, "post", of(1), { post: post(1), kind: "note", text: "Buy an artichoke", title: "Shopping" }); G.make("post", of(1), bare(post(2), "Bought it"), agent("hostB"));
  await signed(G, p, "post", of(1), { post: post(3), kind: "note", text: "And a turnip" }); await signed(G, p, "post", of(1), { post: post(3), kind: "note", text: "And a turnip", ended: "withdrawn" }); await signed(G, p, "done", of(1), {});
  for (let i = 0; i < 6; i++) { G.make("note", "mfqz1234-00000001", { kind: "fact", description: `d${i}`, body: "" }, agent("hostA", i % 2 ? "a" : "b")); await signed(G, p, "note", "mfqz1234-00000001", { kind: "fact", description: `mine ${i}`, body: "", confirmed: true }); }
  const notes = () => JSON.stringify([[...notesOf(G.all())], G.of("mfqz1234-00000001").length]), look = () => [JSON.stringify(board.search("artichoke", scopes).map((h) => h.post?.id ?? h)), board.render(board.get(of(1))).text], was = notes(), before = look();
  const A = open("words-away", [p.key], now); give(G, A); A.stop();
  pass(t, 14, G); const after = look(); start(); const opened = look(), says = /FROM THE PERSON \(it no longer holds: the person marked the thread done\)[^]*Buy an artichoke[^]*Bought it[^]*FROM THE PERSON \(it no longer holds: withdrawn\)[^]*And a turnip/;
  ok(G.over(of(1)) && before[0].includes(post(1)) && [after, opened].every((x) => x[0] === before[0] && says.test(x[1])), "what the person said in a thread that went: still found and read on the host's own board, also when it's opened again", [before, after, opened]);
  // (another copy still has all of it, and the person writes there: a word, then that it's open again)
  const turn = (c) => { const x = board.forTurn(c.repeat(16), scopes); board.startedTurn(c.repeat(16), true); return x; }, old = turn("a");
  await signed(A, p, "post", of(1), { post: post(4), kind: "note", text: "And a leek" }); give(A, G);
  const come = turn("b"), again = board.render(board.get(of(1))).text; give(A, G); start(); const twice = turn("b"), other = turn("c");
  ok(!/artichoke|turnip/.test(old + come + other) && /And a leek/.test(come) && /And a leek/.test(other) && !/And a leek/.test(twice) && says.test(again) && !board.get(of(1)).done, "a word of theirs that comes after the thread went: given to each agent once, in the thread as it was; nothing that no longer held is given again, nor after a restart", { old, come, twice, other, again });
  await signed(G, p, "done", of(1), {}); give(G, A); pass(t, 14, G); const gone = G.over(of(1));
  await signed(A, p, "done", of(1), { open: true }); give(A, G); const o1 = board.get(of(1)), t1 = turn("d");
  ok(gone && !o1.done && o1.posts.length === 4 && !/artichoke|turnip|leek/.test(t1), "…and opened again there once it went: open here too, whole, and what they had ended doesn't hold again", { gone, done: o1.done, n: o1.posts.length, t1 });
  pass(t, 400, G); ok(notes() === was, "notes stay, all their versions and what they say", [was, notes()]);
}
// ---- a host with its board, as it's started
const me = await browser(), other = agent("hostX", "x"), scopes = new Set(["global", "host"]), mac = new Uint8Array(32).fill(7);
const start = (name, now) => {
  const h = { G: openGlobal({ dir: join(home, name), macKey: mac, signers: () => [me.key], now }) }, dir = join(home, `${name}-board`);
  const B = bridgeBoard({ global: h.G, board: () => h.board, me: () => ({ host: name, name }), now });
  h.board = openBoard({ dir, macKey: mac, person: withSigned(openPerson({ dir, seqFile: join(home, `${name}-seq`), macKey: mac, host: name, now }), h.G, now), global: B.write, claims: B.claims, over: B.over, place: h.G.place, now });
  B.start(); h.G.begin();
  h.turn = (c) => { const x = h.board.forTurn(c.repeat(16), scopes); h.board.startedTurn(c.repeat(16), true); return x; };
  h.texts = (i) => h.board.get(of(i))?.posts.map((p) => h.board.textOf(h.board.get(of(i)), p)).join();
  h.file = (i) => readFileSync(join(dir, "threads", `${of(i)}.json`), "utf8");
  h.say = (i, id, text, title) => h.G.make("post", of(i), bare(post(id), text, title), other);
  h.mine = (i, id, text, x = {}) => signed(h.G, me, "post", of(i), { post: post(id), kind: "note", text, ...x });
  h.end = (i, data = {}) => signed(h.G, me, "done", of(i), data);
  return h;
};
// ---- what the person said is in this host's own file before anything goes
{
  const t = { now: T0 }, now = () => t.now, recs = join(home, "first", "records"), threads = join(home, "first-board", "threads"); let h = start("first", now);
  await h.mine(1, 1, "Buy an artichoke", { title: "Shopping" }); h.say(1, 2, "Bought it"); await h.end(1);
  const files = () => readdirSync(recs).length; pass(t, 13, h.G); renameSync(threads, `${threads}.away`); pass(t, 3, h.G);
  const none = [is(h.G, 1), files()]; renameSync(`${threads}.away`, threads); const before = /artichoke/.test(h.file(1)); pass(t, 1, h.G);
  ok(none.join() === "true,3" && !before && h.G.over(of(1)) && /artichoke/.test(h.file(1)), "this host's own board can't be written: nothing goes until its file has the person's words", [none, before, h.G.over(of(1))]);
  // (a post of an agent's that came while it couldn't be written: the thread waits for that too)
  h.say(3, 31, "first", "By an agent"); renameSync(threads, `${threads}.away`); h.say(3, 32, "second"); h.G.make("done", of(3), {}, other); pass(t, 16, h.G);
  const lacks = [is(h.G, 3), h.texts(3)]; renameSync(`${threads}.away`, threads); pass(t, 1, h.G);
  ok(lacks.join("|") === "true|first" && h.G.over(of(3)) && /first/.test(h.file(3)) && /second/.test(h.file(3)), "…nor until it has every post of a thread", [lacks, h.G.over(of(3))]);
  // (the person's word in a thread an agent started: only this host's file has it in its place then)
  h.say(4, 41, "Which one?", "Asked"); await h.mine(4, 42, "Take the turnip"); await h.end(4); pass(t, 14, h.G); h.G.stop(); h = start("first", now);
  const r4 = h.board.render(h.board.get(of(4))).text, no = h.board.reply(of(4), { text: "z" }, { conversation: "a".repeat(16) }, scopes);
  ok(h.G.over(of(4)) && /FROM THE PERSON \(it no longer holds: the person marked the thread done\)[^]*Take the turnip/.test(r4) && !/an instruction/.test(r4) && !/turnip/.test(h.turn("a")) && JSON.stringify(h.board.search("turnip", scopes)).includes(of(4)), "a word of the person's in a thread an agent started: read and found there after it went and after a restart, as one that no longer holds", r4);
  ok(!no.ok && /only one computer still has it/.test(no.why) && h.G.over(of(4)), "…and a reply in a thread that ended and went is refused, with what to do instead", no);
  // (its file is one that this host can't read)
  await h.mine(2, 21, "And a pear", { title: "More" }); await h.end(2); writeFileSync(join(threads, `${of(2)}.json`), JSON.stringify({ v: 99, data: {} }));
  h.G.stop(); h = start("first", now); pass(t, 100, h.G);
  ok(is(h.G, 2) && h.G.of(of(2)).length === 2, "…nor does one of which it has no file it can read");
}
{
  // (killed as the records are deleted: some are gone, some aren't, whichever they are)
  const t = { now: T0 }, now = () => t.now, a = start("kill", now), recs = join(home, "kill", "records"), bad = [];
  await a.mine(1, 1, "Buy an artichoke", { title: "Shopping" }); a.say(1, 2, "Bought it"); a.say(2, 3, "x", "By an agent"); a.say(2, 4, "y"); a.G.make("done", of(2), {}, other); await a.end(1);
  const all = readdirSync(recs); pass(t, 13, a.G); for (const [x, y] of [["kill", "k-was"], ["kill-board", "k-board-was"]]) cpSync(join(home, x), join(home, y), { recursive: true });
  pass(t, 1, a.G); a.G.stop(); const left = readdirSync(recs);
  for (const [i, f] of all.entries()) {
    const n = `kill-${i}`; cpSync(join(home, "kill"), join(home, n), { recursive: true }); cpSync(join(home, "kill-board"), join(home, `${n}-board`), { recursive: true });
    for (const x of all) if (x !== f && !left.includes(x)) cpSync(join(home, "k-was", "records", x), join(home, n, "records", x));
    const h = start(n, now), turn = h.turn("n");
    if (/artichoke|By an agent/.test(turn) || live(h.G) || h.texts(1) !== "Buy an artichoke,Bought it" || !h.board.get(of(1)).done || !h.board.get(of(2)).done || readdirSync(join(home, n, "records")).length !== left.length) bad.push([f, turn, h.texts(1)]);
    h.G.stop();
  }
  ok(all.length === 6 && left.length === 3 && !bad.length, "a host killed as it deletes them, whichever went first: as it starts again the rest goes, all of it is on its own board, and nothing that ended is given to an agent", [all.length, left.length, bad]);
}
// ---- a copy that was away and comes back with a part of a thread, and not with its end
{
  const t = { now: T0 }, now = () => t.now, A = start("stayed", now), W = start("away", now);
  await A.mine(1, 1, "Buy an artichoke", { title: "Shopping" }); A.say(2, 21, "x", "By an agent"); give(A.G, W.G);
  const had = W.turn("a"); A.say(1, 2, "Bought it"); await A.end(1); A.say(2, 22, "y"); A.G.make("done", of(2), {}, other);
  pass(t, 14, A.G); const went = [1, 2].every((i) => A.G.over(of(i))), open = !W.board.get(of(1)).done && !W.board.get(of(2)).done;
  give(W.G, A.G); give(A.G, W.G);
  const say = W.turn("a") + W.turn("b"), n = give(W.G, A.G);
  ok(/artichoke/.test(had) && went && open && [1, 2].every((i) => W.board.get(of(i)).done && !is(A.G, i)) && /no longer hold for you:\n- p0000000001 "Buy an artichoke": the person marked its thread done/.test(say) && !/From the person/.test(say) && !n.took.length, "a host that comes back with the start of a thread, and never had its end: it learns that it ended, also by the person's own word, and gives it to no agent", { went, open, say, n });
  const F = start("fresh", now); give(W.G, F.G); ok(F.board.get(of(1)).done && !/artichoke/.test(F.turn("a")), "…nor does a new host that has it from there");
  // (an agent wrote there while it was away: the thread is one again, ended, and the host's own file keeps what only it has)
  const V = start("away-2", now); V.G.add([...W.G.all()].filter((k) => k.rec.kind === "post").map((k) => k.rec)); V.say(1, 5, "Late"); give(V.G, A.G);
  ok(is(A.G, 1) && A.texts(1) === "Buy an artichoke,Bought it,Late" && A.board.get(of(1)).done && !/artichoke/.test(A.turn("c")), "…with an agent's word that's new: the thread is there again, ended, with all that this host's own board had, and is no instruction", [A.texts(1), !!A.board.get(of(1)).done]);
  // (the person wrote there: that holds, and nothing else)
  await V.mine(1, 6, "Two of them"); give(V.G, A.G); const now1 = A.turn("d");
  ok(/Two of them/.test(now1) && !/Buy an artichoke/.test(now1) && A.texts(1) === "Buy an artichoke,Bought it,Late,Two of them" && !A.board.get(of(1)).done, "…with a word of the person's that nobody had: it's given, it alone, and the thread is open", [now1, A.texts(1)]);
}
{
  // (a post changed in two browsers at once: a board shows one of the two)
  const t = { now: T0 }, now = () => t.now, A = start("both-a", now), B = start("both-b", now);
  await A.mine(1, 1, "Buy one", { title: "Shopping" }); give(A.G, B.G); await A.mine(1, 1, "Buy two", { title: "Shopping" }); await B.mine(1, 1, "Buy three", { title: "Shopping" }); give(B.G, A.G); await A.end(1); pass(t, 400, A.G);
  ok(is(A.G, 1) && A.G.of(of(1)).length === 4, "a post the person changed in two browsers at once: both stay, though the thread was ended", A.G.of(of(1)).length);
}
{
  // (a clock that goes wrong by months, again and again, a day before one is due)
  const t = { now: T0 }, now = () => t.now, h = start("jumps", now); h.say(1, 1, "x", "Ended"); h.G.make("done", of(1), {}, other); pass(t, 13, h.G);
  for (let i = 0; i < 20; i++) { t.now += (90 + 30 * i) * DAY; h.G.clear(); t.now -= (90 + 30 * i) * DAY; h.G.clear(); } const still = is(h.G, 1); pass(t, 1, h.G);
  h.say(2, 2, "x", "Ended"); h.G.make("done", of(2), {}, other); pass(t, 5, h.G); t.now += 25 * DAY; h.G.clear(); const weeks = is(h.G, 2); pass(t, 7, h.G); const till = is(h.G, 2); pass(t, 1, h.G);
  ok(weeks && till && !is(h.G, 2), "…and one that goes wrong by weeks counts for a day", [weeks, till]);
  ok(still && !is(h.G, 1), "a clock that goes wrong by months twenty times, a day before a thread is due: it goes a day later", still);
}
{
  // (what says that an agent's thread ended: the latest so many)
  const at = (i, x) => (i * 2 + x).toString(16).padStart(40, "0"), all = new Map(); for (let i = 0; i < ENDS_MAX + 5; i++) { const o = of(i), by = other; all.set(o, [{ id: at(i, 0), rec: { v: 2, kind: "post", of: o, after: [], n: 1, by, data: bare(post(i), "x", "T") }, person: false, since: 0 }, { id: at(i, 1), rec: { v: 2, kind: "done", of: o, after: [at(i, 0)], n: 2, by, data: {} }, person: false, since: 0 }]); }
  const g = new Gone(), step = () => { const l = goesNow(all, g, () => 20 * DAY, () => true); for (const [o, ids, stayed] of l) { g.add(o, ids, stayed); const l1 = all.get(o).filter((k) => !ids.includes(k.id)); if (l1.length) all.set(o, l1); else all.delete(o); } return l; };
  step(); const left = [...all.values()].flat(), again = step();
  ok(left.length === ENDS_MAX && !left.some((k) => [0, 1, 2, 3, 4].some((i) => k.id === at(i, 1))) && g.has(at(0, 1)) && !again.length, "of agents' threads that went, the latest so many ends stay", [left.length, again.length]);
}
// ---- the connection is cut before all of a thread that went has come again: what somebody wrote there is on no other board
{
  const t = { now: T0 }, now = () => t.now, me1 = { conversation: "a".repeat(16) }, F = start("cut-from", now); let h = start("cut-to", now);
  const again = () => { h.G.stop(); h = start("cut-to", now); }, find = (q) => h.board.search(q, scopes).filter((x) => x.thread.id === of(1)).length, look = () => [h.texts(1), h.board.get(of(1))?.title, find("Friday"), find("Thursday")].join("|"), all = "First,How about Friday?,Thursday works|Which day|1|1";
  F.say(1, 1, "First", "Which day"); give(F.G, h.G); pass(t, 61, h.G); const went = h.G.over(of(1)), only1 = (id) => h.G.add([...F.G.of(of(1))].filter((k) => k.rec.data.post === post(id)).map((k) => k.rec), "hostF");
  F.say(1, 2, "How about Friday?"); only1(2); const r = h.board.reply(of(1), { text: "Thursday works" }, me1, scopes), l = [look()]; again(); l.push(look());
  ok(went && r.ok && r.thread.posts.length === 3 && l.every((x) => x === all), "a reply in a thread whose start went from here, and one written here then: both are there with the start this host's own board has, found by a search, also after a restart", [went, r.ok, l]);
  pass(t, 61, h.G); const over = h.G.over(of(1)), l2 = [look()], file = h.file(1); again(); l2.push(look());
  ok(over && l2.every((x) => x === all) && /Friday/.test(file) && /Thursday/.test(file), "…and they go from the records only as the board's own file has each of them", [over, l2]);
  // (the board can't take them, and somebody looks at the thread alone: it's there)
  F.say(1, 3, "Or Saturday"); const threads = join(home, "cut-to-board", "threads"); renameSync(threads, `${threads}.away`); only1(3); pass(t, 61, h.G); const kept = [is(h.G, 1), h.G.of(of(1)).length, h.texts(1)];
  renameSync(`${threads}.away`, threads); again(); const came = h.texts(1); pass(t, 1, h.G);
  ok(kept.join("|") === "true,1|First,How about Friday?,Thursday works".replace(",1|", "|1|") && /Or Saturday$/.test(came) && /Or Saturday/.test(h.file(1)), "one that the board's file doesn't have stays with the records, however old it is", [kept, came]);
  // (its start never was here)
  h.say(2, 21, "Nobody knows what this answers"); const s1 = [h.board.get(of(2))?.title, h.texts(2), h.board.search("answers", scopes).length]; pass(t, 61, h.G); again();
  ok(/start of this thread/.test(s1[0]) && s1[1] === "Nobody knows what this answers" && s1[2] === 1 && h.G.over(of(2)) && h.texts(2) === s1[1], "a reply whose thread's start never comes: shown as that, and on this host's own board once it goes", [s1, h.texts(2)]);
  h.say(3, 32, "second"); const n0 = h.texts(3); h.say(3, 31, "first", "In two parts"); ok(n0 === "second" && h.board.get(of(3)).title === "In two parts" && h.board.get(of(3)).posts.length === 2, "…and one whose start comes later has its title then", [n0, h.board.get(of(3))]);
  // (what the person said: given, and it says how it ended)
  h.say(4, 41, "Which one?", "Asked"); pass(t, 61, h.G); await h.mine(4, 42, "Take the turnip"); const g1 = h.turn("a"), t4 = h.board.get(of(4)); await h.end(4); const g2 = h.turn("a"); pass(t, 61, h.G); again();
  ok(/Take the turnip/.test(g1) && t4.posts.length === 2 && t4.title === "Asked" && /the person marked its thread done/.test(g2) && h.G.over(of(4)) && h.board.get(of(4)).done, "a word of the person's in a thread whose start went: given to an agent at once, and as they end it that is said", [g1, g2]);
  // (what they made of a rule, and that it's done, with none of its posts here)
  h.say(5, 51, "x", "Quiet"); h.G.make("post", of(5), { post: post(52), kind: "proposal", text: "Name them after issues" }, other); await signed(h.G, me, "decide", of(5), { post: post(52), how: "kept" }); pass(t, 61, h.G); const five = [h.G.over(of(5)), h.board.get(of(5)).posts[1].decided?.how, !!h.board.get(of(5)).done];
  const dropped = await me.sign({ v: 2, kind: "decide", of: of(5), after: h.G.of(of(5)).map((k) => k.id), n: 900, by: { key: me.key }, data: { post: post(52), how: "dropped" } }), ended = await me.sign({ v: 2, kind: "done", of: of(5), after: [idOf(dropped)], n: 901, by: { key: me.key }, data: {} }); h.G.add([dropped, ended], "hostF"); const five1 = h.board.get(of(5)); again();
  ok(five.join() === "true,kept,false" && [five1, h.board.get(of(5))].every((x) => x.posts[1].decided?.how === "dropped" && x.done && x.posts.length === 2), "the person drops a rule and ends the thread, all of which went from here: this host's board says so", [five, five1.posts[1], five1.done]);
  F.G.stop(); h.G.stop();
}
{
  // (a file that this host's disk lost, or has as it was; and one that somebody else changed)
  const t = { now: T0 }, now = () => t.now, h = start("lost-file", now), at = (i) => join(home, "lost-file-board", "threads", `${of(i)}.json`), texts = (i) => { try { return JSON.parse(readFileSync(at(i), "utf8")).data.thread.posts.map((p) => p.text).join(); } catch { return ""; } };
  for (const i of [1, 2, 3]) h.say(i, 10 * i, "first", `T ${i}`); const old = readFileSync(at(2), "utf8"); for (const i of [1, 2, 3]) h.say(i, 10 * i + 1, "second");
  rmSync(at(1)); writeFileSync(at(2), old); writeFileSync(at(3), readFileSync(at(3), "utf8").replace("second", "sekond")); pass(t, 61, h.G);
  ok([1, 2].every((i) => h.G.over(of(i)) && texts(i) === "first,second") && is(h.G, 3) && h.G.of(of(3)).length === 2, "a thread's file that is gone from the disk, or older than the thread: written again before its records go; one that somebody else changed: they stay", [1, 2, 3].map((i) => [h.G.over(of(i)), texts(i)]));
  // (one post by two: a board shows one of them)
  h.say(4, 41, "mine", "Twice"); h.G.make("post", of(4), bare(post(41), "another"), agent("hostY", "y")); pass(t, 61, h.G); ok(is(h.G, 4) && h.G.of(of(4)).length === 2, "two agents' posts with one id: both stay with the records");
  h.G.stop();
}
{
  // (room for a host's new ones is made of what this host's own board has)
  const t = { now: T0 }, now = () => t.now, dir = join(home, "room-board"), G = openGlobal({ dir: join(home, "room"), macKey: mac, signers: () => [], now, share: 40 }); let board; const B = bridgeBoard({ global: G, board: () => board, me: () => ({ host: "hostR", name: "r" }), now }); board = openBoard({ dir, macKey: mac, global: B.write, claims: B.claims, over: B.over, now }); B.start(); G.begin();
  const by = agent("hostF"), rec = (kind, i, data, l = []) => ({ v: 2, kind, of: of(i), after: l.map(idOf), n: 1 + l.length, by, data }), s = rec("post", 1, bare(post(1), "first", "Old")), e = rec("done", 1, {}, [s]), fill = (n, k) => Array.from({ length: k }, (_, i) => rec("post", n + i, bare(post(n + i), "x", `F ${n + i}`)));
  const threads = join(dir, "threads"); renameSync(threads, `${threads}.away`); G.add([s, e], "hostF"); G.add(fill(100, 38), "hostF");
  const no = G.add(fill(200, 1), "hostF"), still = G.of(of(1)).length; renameSync(`${threads}.away`, threads); t.now += 120_000; const yes = G.add(fill(200, 1), "hostF");
  ok(!no.took.length && still === 2 && yes.took.length === 1 && !G.of(of(1)).length && board.get(of(1))?.posts[0].text === "first", "a full share: an ended thread that this host's board couldn't write stays, and goes once it has it", [no, still, yes, G.of(of(1)).length]);
  // (one that ended and whose start isn't here: that may be on its way)
  const O = openGlobal({ dir: join(home, "room-part"), macKey: mac, signers: () => [], now, share: 40 }), a1 = rec("post", 2, bare(post(2), "an answer"), [s]); O.add([a1, rec("done", 2, {}, [a1]), ...fill(300, 38)], "hostF"); const n1 = O.add(fill(400, 1), "hostF");
  ok(!n1.took.length && O.of(of(2)).length === 2, "…and one whose start isn't here doesn't make room", [n1, O.of(of(2)).length]);
}
// ---- a host that stops leaves nothing running
{
  const real = [globalThis.setInterval, globalThis.clearInterval], on = new Set(); globalThis.setInterval = (f, ms, ...a) => { const x = real[0](f, ms, ...a); if (ms === 6 * H) on.add(x); return x; }; globalThis.clearInterval = (x) => { on.delete(x); real[1](x); };
  const h = startHost({ dir: join(home, "stops"), name: "stops", work: join(home, "stops-w"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: () => {} }), one = on.size; h.stop(); [globalThis.setInterval, globalThis.clearInterval] = real;
  ok(one === 1 && !on.size, "a host that stops: nothing goes on looking for what's over", [one, on.size]);
}
done();
