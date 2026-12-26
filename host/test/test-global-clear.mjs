// Threads in which nobody has said anything for weeks go from a host's copy of the global records (host/src/global/
// records.ts, threadOver; store.ts, clear): what goes, when, and what never does; it doesn't come back; the host's own board
// keeps what was said there; nothing goes that isn't noted first; and notes stay, every version.
//   bun host/test/test-global-clear.mjs
// ci: checks.1 order=63 runner=bun
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { openBoard } from "../src/board/store.ts";
import { bridgeBoard, withSigned } from "../src/global/board.ts";
import { openPerson } from "../src/board/person.ts";
import { startHost } from "../src/main.ts";
import { openGlobal } from "../src/global/store.ts";
import { afterOf, boardOf, COPY_MAX, Gone, notesOf, QUIET_KEEP_MS, textOf } from "../src/global/records.ts";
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
  const N = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], has = (g) => N.filter((i) => g.of(of(i)).length).join(), every = N.join();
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
// ---- a clock that is wrong
{
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), YEAR = 365 * DAY, has = (g) => [1, 2, 3].filter((i) => g.of(of(i)).length).join();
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
  pass(t, 100, A); const none = A.count();
  B = open("off-b", [], now); const there = B.count(), back = give(B, A);
  ok(none === 0 && there === 5 && back.had === 5 && A.count() === 0 && !A.ids().length, "a host that was off for months has what went elsewhere: it doesn't come back", [none, there, back]);
  const again = open("on-a", [], now); give(B, again); ok(again.count() === 0, "…nor after a restart", again.count());
  // (somebody wrote there while it was away)
  C = open("off-c", [], now); C.make("post", of(1), bare(post(4), "I know it"), b);
  const got = give(C, A), g = boardOf(A.all(), now()).get(of(1));
  ok(got.took.length === 4 && g?.posts.map((p) => p.text).join() === "first,second,I know it" && g.title === "What broke" && !A.of(of(2)).length, "…somebody wrote in one of them there: that thread comes whole, its start too, and the other doesn't", [got, g]);
  A.clear(); give(A, B); pass(t, 13, A, B, C); give(B, A); give(C, B); const last = [A, B, C].map((x) => x.of(of(1)).length); pass(t, 1, A, B, C);
  ok(last.join() === "4,4,4" && [A, B, C].every((x) => x.of(of(1)).length === 4), "…and it's there for as long as any other", last);
  pass(t, 60, A, B, C); ok([A, B, C].every((x) => !x.count()), "…then gone from all", [A, B, C].map((x) => x.count()));
}
{
  // (three that count at different paces, and give each other all they have every day)
  const t = { now: T0 }, now = () => t.now, a = agent("hostA"), l = [0, 1, 2].map((i) => open(`pace-${i}`, [], now)), gone = [0, 0, 0], back = [];
  for (let i = 1; i <= 5; i++) { l[0].make("post", of(i), bare(post(i), "x", `T ${i}`), a); l[0].make("done", of(i), {}, a); }
  for (let d = 1; d <= 120; d++) {
    t.now += DAY; for (const [i, g] of l.entries()) if (d % (i + 1) === 0) g.clear();
    for (const x of l) for (const y of l) if (x !== y) give(x, y);
    for (const [i, g] of l.entries()) { if (gone[i] && g.count()) back.push([d, i]); if (!g.count()) gone[i] ||= d; }
  }
  ok(gone.every(Boolean) && gone[2] > gone[0] && !back.length, "three copies that count at different paces: it goes from each once, and doesn't come back", [gone, back]);
  const G = new Gone(); for (let i = 0; i < COPY_MAX + 10; i++) G.add(`t${i}`, [i.toString(16).padStart(40, "0")]);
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
  ok(l.every((x) => !x.ok && /only this host still has it: start a new one/.test(x.why)) && !G.of(id).length, "a reply, a claim or an end there is refused, with what to do instead", l.map((x) => x.why ?? x.ok));
  ok(JSON.stringify(board.search("What broke", scopes)).includes(id), "…and the thread is still found on this host");
}
// ---- whose end it is, and a part that isn't here
{
  const p = await browser(), q = await browser(), t = { now: T0 }, now = () => t.now, a = agent("hostA"), G = open("whose", [p.key], now), A = open("whole-a", [], now), B = open("whole-b", [], now), has = (g) => [1, 2, 3].filter((i) => g.of(of(i)).length).join();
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
  G = open("noted", [], now); const again = G.count(); pass(t, 1, G); const n = G.count(), back = G.add(l, "hostB");
  ok(kept === 2 && again <= 2 && n === 0 && back.had === 2 && !G.count(), "what went can't be noted: nothing goes until it can, and then it doesn't come back", [kept, again, n, back]);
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
  ok(!G.of(of(1)).length && before[0].includes(post(1)) && [after, opened].every((x) => x[0] === before[0] && says.test(x[1])), "what the person said in a thread that went: still found and read on the host's own board, also when it's opened again", [before, after, opened]);
  // (another copy still has all of it, and the person writes there: a word, then that it's open again)
  const turn = (c) => { const x = board.forTurn(c.repeat(16), scopes); board.startedTurn(c.repeat(16), true); return x; }, old = turn("a");
  await signed(A, p, "post", of(1), { post: post(4), kind: "note", text: "And a leek" }); give(A, G);
  const come = turn("b"), again = board.render(board.get(of(1))).text; give(A, G); start(); const twice = turn("b"), other = turn("c");
  ok(!/artichoke|turnip/.test(old + come + other) && /And a leek/.test(come) && /And a leek/.test(other) && !/And a leek/.test(twice) && says.test(again) && !board.get(of(1)).done, "a word of theirs that comes after the thread went: given to each agent once, in the thread as it was; nothing that no longer held is given again, nor after a restart", { old, come, twice, other, again });
  await signed(G, p, "done", of(1), {}); give(G, A); pass(t, 14, G); const gone = !G.of(of(1)).length;
  await signed(A, p, "done", of(1), { open: true }); give(A, G); const o1 = board.get(of(1)), t1 = turn("d");
  ok(gone && !o1.done && o1.posts.length === 4 && !/artichoke|turnip|leek/.test(t1), "…and opened again there once it went: open here too, whole, and what they had ended doesn't hold again", { gone, done: o1.done, n: o1.posts.length, t1 });
  pass(t, 400, G); ok(notes() === was, "notes stay, all their versions and what they say", [was, notes()]);
}
// ---- a host that stops leaves nothing running
{
  const real = [globalThis.setInterval, globalThis.clearInterval], on = new Set(); globalThis.setInterval = (f, ms, ...a) => { const x = real[0](f, ms, ...a); if (ms === 6 * H) on.add(x); return x; }; globalThis.clearInterval = (x) => { on.delete(x); real[1](x); };
  const h = startHost({ dir: join(home, "stops"), name: "stops", work: join(home, "stops-w"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: () => {} }), one = on.size; h.stop(); [globalThis.setInterval, globalThis.clearInterval] = real;
  ok(one === 1 && !on.size, "a host that stops: nothing goes on looking for what's over", [one, on.size]);
}
done();
