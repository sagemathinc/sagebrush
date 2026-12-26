// What isn't kept any more of the global records (host/src/global/records.ts: oldVersions, threadOver): a note's older
// versions and threads in which nobody has said anything for weeks. Copies that clear out as they go say the same as one
// that keeps all there ever was; what goes doesn't come back; and nothing goes that the person said and that still holds.
//   bun host/test/test-global-clear.mjs [seed]
// ci: checks.1 order=63 runner=bun
import { cpSync, mkdirSync, readdirSync, rmdirSync, writeFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { openBoard } from "../src/board/store.ts";
import { bridgeBoard } from "../src/global/board.ts";
import { idOf, openGlobal } from "../src/global/store.ts";
import { afterOf, boardOf, COPY_MAX, Gone, isSigned, notesOf, QUIET_KEEP_MS, textOf } from "../src/global/records.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("global-clear");
const home = tempHome(), seed0 = Number(process.argv[2] ?? 0), H = 3_600_000, T0 = Date.UTC(2026, 11, 20, 12);
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const browser = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (r) => ({ ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }) };
};
const open = (name, signers, now) => openGlobal({ dir: join(home, name), macKey: new Uint8Array(32).fill(7), signers: () => signers, now });
const agent = (host, c = "a") => ({ host, name: host, conversation: c.repeat(16) });
const signed = async (G, p, kind, of, data) => { const rec = await p.sign({ v: 2, kind, of, ...afterOf(kind, { key: p.key }, G.of(of)), by: { key: p.key }, data }); return G.add([rec]).took.length === 1 && rec; };
const give = (A, B, only = () => true) => { const ids = new Set(A.ids()), l = [...A.all()].filter((k) => ids.has(k.id) && only(k)); return B.add(l.map((k) => k.rec), "other", l.map(A.age)); };
/** the notes, but for their counts and when they were */
const words = (m) => JSON.stringify([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)), (k, v) => (["version", "at", "created", "updated"].includes(k) ? undefined : v));

// ---- notes: four copies that clear out as they go, against all there ever was (each browser, and each host's agents, write
//      in a copy of their own, as they do)
{
  const ROUNDS = 40, bad = [], came = [], grew = [];
  let made = 0, kept = 0;
  const round = async (seed) => {
    const r = rng(seed), pick = (l) => l[Math.floor(r() * l.length)], people = [await browser(), await browser(), await browser()], keys = people.map((p) => p.key), ever = new Map(), t = { now: T0 };
    const G = [0, 1, 2, 3].map((i) => open(`n${seed}-${i}`, keys, () => t.now)), ofs = [1, 2, 3].map((i) => `mfqz1234-0000000${i}`), shown = new Map();
    for (const g of G) g.onChange((l) => { for (const k of l) ever.set(k.id, k); });
    for (let i = 0; i < 160; i++) {
      t.now += Math.floor(r() * H);
      const g = pick(G), of = pick(ofs), x = r(), data = { kind: "fact", description: `d${i}`, body: "" };
      if (x < 0.25) g.make("note", of, { ...data, ...(r() < 0.2 ? { archived: true } : {}) }, agent(`host${G.indexOf(g)}`, pick(["a", "a", "a", "b"])));
      else if (x < 0.55 && G.indexOf(g) < 3) await signed(g, people[G.indexOf(g)], "note", of, { ...data, ...pick([{ confirmed: true }, { confirmed: true, author: agent("host1") }, { waits: true }, { confirmed: true, archived: true }]) });
      else { const a = pick(G), some = r(); if (a !== g) give(a, g, () => r() < some); }
      // (a note's number grows with what is shown of it)
      for (const [id, n] of notesOf(g.all())) { const at = `${G.indexOf(g)} ${id}`, w = words([[id, n]]), was = shown.get(at); if (was && (was.w !== w ? n.version <= was.v : n.version < was.v)) grew.push([seed, was.v, n.version]); shown.set(at, { w, v: n.version }); }
    }
    for (let i = 0; i < 2; i++) for (const a of G) for (const b of G) if (a !== b) give(a, b);
    const all = words(notesOf(ever.values()));
    if (!G.every((g) => words(notesOf(g.all())) === all)) bad.push(seed);
    if (new Set(G.map((g) => g.digest())).size !== 1) bad.push(`digest ${seed}`);
    // (all that went is given again, one after another: had, and none stays)
    const n = G[0].count(), gone = [...ever.values()].filter((k) => !G[0].get(k.id));
    const again = gone.map((k) => G[0].add([k.rec])); if (again.some((g) => g.took.length || g.refused.length) || G[0].count() !== n) came.push(seed);
    made += ever.size; kept += n;
  };
  for (let s = 0; s < ROUNDS; s += 8) await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((i) => round(seed0 + s + i)));
  ok(!bad.length, `${ROUNDS} runs of four copies: of ${made} versions ${kept} are kept, and the notes say what all of them would`, bad);
  ok(kept < 0.75 * made, "…which are far fewer", [kept, made]);
  ok(!came.length, "a version that went is had, if it comes again", came);
  ok(!grew.length, "a note's number grows with each change that shows", grew.slice(0, 3));
}
{
  // (one that comes late, between those there are)
  const p = await browser(), A = open("late-a", [p.key], () => T0), B = open("late-b", [p.key], () => T0), of = "mfqz1234-00000002", l = [];
  for (const [i, more] of [{}, {}, {}, { waits: true }, { waits: true }].entries()) l.push(await signed(A, p, "note", of, { kind: "fact", description: `d${i}`, body: "", ...(more.waits ? more : { confirmed: true, author: agent(`host${i}`) }) }));
  B.add([l[0], l[1], l[3], l[4]]); const was = notesOf(B.all()).get(of);
  B.add([l[2]]); const now = notesOf(B.all()).get(of);
  ok(was.author.host === "host1" && now.author.host === "host2" && now.version > was.version, "a version that comes late, and changes whose words they are: the number grows", [was, now]);
}
{
  // (who wrote it is only what an unsigned record says: what an agent wrote here stays here, whatever comes under its name)
  const A = open("own-a", [], () => T0), B = open("own-b", [], () => T0), of = "mfqz1234-00000003", a = agent("host1"), say = (d) => A.make("note", of, { kind: "fact", description: d, body: "" }, a);
  const mine = [say("one"), say("two"), say("three")]; give(A, B);
  const like = (n, d) => ({ v: 2, kind: "note", of, after: [], n, by: a, data: { kind: "fact", description: d, body: "" } });
  for (const g of [A, B]) g.add([like(100, "not theirs"), like(101, "nor this")], "other");
  const here = (g) => mine.map((k) => (g.get(k.id) ? 1 : 0)).join("");
  ok(here(A) === "011" && here(B) === "000" && A.of(of).length === 4, "two versions that came under an agent's name: its own last two stay where it wrote them", [here(A), here(B), A.of(of).length]);
  const again = open("own-a", [], () => T0); again.clear();
  ok(here(again) === "011" && again.digest() === B.digest() && A.digest() === B.digest(), "…after a restart too, and all have the same for others", [here(again), again.ids(), B.ids()]);
  const next = say("four"); ok(here(A) === "001" && A.get(next.id) && notesOf(A.all()).get(of).description === "four", "…and the next it writes is the note", [here(A), notesOf(A.all()).get(of)]);
}
{
  // (one that was removed goes on signing: what the person said before stays)
  const p = await browser(), signers = [p.key], G = open("removed", signers, () => T0), of = "mfqz1234-00000001";
  await signed(G, p, "note", of, { kind: "fact", description: "said", body: "", confirmed: true });
  signers.length = 0; for (const i of [1, 2, 3]) await signed(G, p, "note", of, { kind: "fact", description: `said since ${i}`, body: "", confirmed: true });
  ok(notesOf(G.all()).get(of).description === "said" && G.of(of).length === 4, "what a removed browser signs clears nothing of the person's", [...notesOf(G.all()).values()]);
  // (and a copy that has never heard of that browser has the same to give as one that knows it)
  const K = open("knows", [p.key], () => T0), U = open("never", [], () => T0), l = [...G.all()].map((k) => k.rec);
  K.add(l); U.add(l);
  ok(K.digest() === U.digest() && K.ids().length === 2, "…and copies that know different browsers have the same for others", [K.ids(), U.ids()]);
}

// ---- a note's version in force, and what is stored before anything goes
{
  const p = await browser(), of = "mfqz1234-00000004", rule = "mfqz1234-00000005", G = open("force", [p.key], () => T0);
  await signed(G, p, "note", of, { kind: "fact", description: "pinned", body: "", confirmed: true, pinned: true });
  await signed(G, p, "note", rule, { kind: "decision", description: "decided", body: "", confirmed: true });
  for (let i = 0; i < 30; i++) for (const id of [of, rule]) { G.make("note", id, { kind: "decision", description: `later ${i}`, body: "" }, agent("hostA")); if (i % 3 === 0) await signed(G, p, "note", id, { ...G.of(id).filter((k) => k.person)[0].rec.data, waits: true, confirmed: undefined }); }
  G.clear(); const m = notesOf(G.all());
  ok(m.get(of).description === "pinned" && m.get(of).pinned && m.get(rule).description === "decided" && G.of(of).length <= 6, "a pinned note's version in force and a decision's stay, however many come after", [m.get(of), m.get(rule), G.of(of).length]);
}
{
  const p = await browser(), of = "mfqz1234-00000006", dir = join(home, "safe", "records"), G = open("safe", [p.key], () => T0), next = (d) => p.sign({ v: 2, kind: "note", of, ...afterOf("note", { key: p.key }, G.of(of)), by: { key: p.key }, data: { kind: "fact", description: d, body: "", confirmed: true } });
  G.add([await next("one")]); G.add([await next("two")]);
  const was = readdirSync(dir).sort().join(), rec = await next("three"), at = join(dir, `${idOf(rec)}.json`);
  cpSync(dir, join(home, "safe-was"), { recursive: true });
  mkdirSync(at); const no = G.add([rec]), left = readdirSync(dir).filter((f) => f !== `${idOf(rec)}.json`).sort().join(); rmdirSync(at);
  ok(no.refused.length === 1 && left === was && G.of(of).length === 2 && notesOf(G.all()).get(of).description === "two", "a new version that can't be stored: the older ones are all still there", [no, left, was]);
  // (killed once the new one was stored and before the older one went)
  G.add([rec]); cpSync(join(home, "safe-was"), dir, { recursive: true }); const three = readdirSync(dir).length, again = open("safe", [p.key], () => T0);
  ok(three === 3 && again.of(of).length === 2 && notesOf(again.all()).get(of).description === "three", "…and ended between the two: the new one is there, and the oldest goes at the next start", [three, again.of(of).length]);
}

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
  S.stop(); writeFileSync(join(home, "seldom", "ages.json"), "{"); const L = open("seldom", [], now); pass(t, 13, L); const kept = has(L); pass(t, 1, L);
  ok(kept === "1,2,3" && has(L) === "1,2", "how long it has been here can't be read: counted from then", [kept, has(L)]);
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
done();
