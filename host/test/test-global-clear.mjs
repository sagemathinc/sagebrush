// What isn't kept any more of the global records (host/src/global/records.ts: oldVersions, threadOver): a note's older
// versions and threads in which nobody has said anything for weeks. Copies that clear out as they go say the same as one
// that keeps all there ever was; what goes doesn't come back; and nothing goes that the person said and that still holds.
//   bun host/test/test-global-clear.mjs [seed]
// ci: checks.1 order=63 runner=bun
import { readdirSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { openBoard } from "../src/board/store.ts";
import { bridgeBoard } from "../src/global/board.ts";
import { idOf, openGlobal } from "../src/global/store.ts";
import { afterOf, boardOf, DONE_KEEP_MS, GIVE_LESS_MS, isSigned, notesOf, QUIET_KEEP_MS, textOf } from "../src/global/records.ts";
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

// ---- threads
{
  const p = await browser(), q = await browser(), t = { now: T0 }, now = () => t.now, a = agent("hostA"), of = (i) => `t${String(i).padStart(10, "0")}`, post = (i) => `p${String(i).padStart(10, "0")}`;
  let n = 0;
  const G = open("t-1", [p.key], now), K = open("t-2", [p.key], () => t.now + 20 * 60_000);
  const say = (i, title = `T ${i}`) => { const id = post(++n); return G.make("post", of(i), { post: id, kind: "note", text: `x${n}`, ...(title ? { title } : {}) }, a) && id; };
  const person = async (i, data, who = p) => { const id = data.post ?? post(++n); await signed(G, who, "post", of(i), { post: id, kind: "note", text: "do it", title: `T ${i}`, ...data }); return id; };
  say(1); G.make("done", of(1), {}, a);                                        // ended
  say(2);                                                                      // left open
  say(3); G.make("done", of(3), {}, a); say(3, "");                            // …said more after the end
  say(4); await person(4, {}); G.make("done", of(4), {}, a);                   // ended by an agent; the person's word holds
  await person(5, {}); await signed(G, p, "done", of(5), {});                  // ended by the person
  await person(6, { until: T0 + 20 * 24 * H });                                // holds for twenty days
  const w = await person(7, {}); await person(7, { post: w, ended: "withdrawn" }); // withdrawn
  await person(8, {}, q); G.make("done", of(8), {}, a);                        // by a browser this copy doesn't know
  say(9); G.make("done", of(9), {}, a); await signed(G, p, "done", of(9), { open: true }); // opened again
  say(10); G.make("done", of(10), {}, a);
  give(G, K);
  const has = (g) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((i) => g.of(of(i)).length).join(), at = (ms) => { t.now = T0 + ms; };
  const offered = (g) => { const ids = new Set(g.ids()); return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((i) => g.of(of(i)).some((k) => ids.has(k.id))).join(); };
  const every = "1,2,3,4,5,6,7,8,9,10";
  ok(has(G) === every && has(K) === every, "ten threads", [has(G), has(K)]);
  at(DONE_KEEP_MS - GIVE_LESS_MS - 2 * H); G.clear();
  ok(has(G) === every && offered(G) === every, "two weeks less a day: all there, and given", [has(G), offered(G)]);
  at(DONE_KEEP_MS - 2 * H); say(10, ""); G.make("done", of(10), {}, a); G.clear();
  ok(has(G) === every && offered(G) === "2,3,4,6,7,8,9,10" && G.digest() !== K.digest(), "the last day: those that were ended aren't given any more", [has(G), offered(G)]);
  ok(give(G, open("t-new", [p.key], now)).took.length > 0, "(the others are)");
  at(DONE_KEEP_MS + H); const cleared = G.clear();
  ok(has(G) === "2,3,4,6,7,8,9,10" && cleared === 4 && !readdirSync(join(home, "t-1", "records")).some((f) => !G.get(f.replace(".json", ""))), "two weeks: they're gone, their files too; one with a word since stays", [has(G), cleared]);
  give(K, G); K.clear();
  ok(has(G) === "2,3,4,6,7,8,9,10" && has(K) === "2,3,4,6,7,8,9", "a copy whose clock is twenty minutes on doesn't bring them back (it hadn't heard the last word in the tenth)", [has(G), has(K)]);
  at(QUIET_KEEP_MS + H); G.clear();
  ok(has(G) === "4,8", "two months: those that were left open too, but for what the person said and still holds, also where this copy doesn't know who signed it", has(G));
  // (a copy where somebody answered in time has it all)
  const L = open("t-late", [p.key], now); at(0); const M = open("t-far", [p.key], now); M.make("post", of(1), { post: post(900), kind: "note", text: "first", title: "T 1" }, a); M.make("done", of(1), {}, a);
  give(M, L); at(DONE_KEEP_MS - H); M.make("post", of(1), { post: post(901), kind: "note", text: "answered" }, a);
  at(DONE_KEEP_MS + H); L.clear(); const none = L.of(of(1)).length; give(M, L);
  ok(none === 0 && boardOf(L.all(), t.now).get(of(1))?.posts.length === 2, "answered elsewhere just before it went here: all of it comes again", [none, L.of(of(1)).length]);
  // (words on browsers never go)
  await signed(G, p, "browser", q.key, { mine: true }); at(400 * 24 * H); G.clear(); ok(G.of(q.key).length === 1, "what the person said of a browser stays for good");
  ok([...G.all()].every((k) => k.rec.kind !== "post" || isSigned(k.rec.by) || k.rec.of === of(4) || k.rec.of === of(8)), "(nothing else does)");
}
// ---- an agent that answers in a thread only this host still has
{
  const t = { now: T0 }, now = () => t.now, G = open("answer", [], now), me = { host: "hostA", name: "a" }, who = { conversation: "a".repeat(16) }, scopes = new Set(["global", "host"]);
  let board; const B = bridgeBoard({ global: G, board: () => board, me: () => me, now });
  board = openBoard({ dir: join(home, "answer-board"), macKey: new Uint8Array(32), global: B.write, claims: B.claims, over: B.over, now }); B.start();
  const id = board.post({ title: "What broke", text: "x", kind: "question", scope: "global" }, who, scopes).thread.id;
  ok(board.reply(id, { text: "y" }, who, scopes).ok, "(a thread for every host, answered)");
  t.now += QUIET_KEEP_MS + H; G.clear();
  const l = [board.reply(id, { text: "z" }, who, scopes), board.claim(id, who, scopes), board.done(id, "z", who, scopes)];
  ok(l.every((x) => !x.ok && /only this host still has it: start a new one/.test(x.why)) && !G.of(id).length, "a reply, a claim or an end there is refused, with what to do instead", l.map((x) => x.why ?? x.ok));
  ok(JSON.stringify(board.search("What broke", scopes)).includes(id), "…and the thread is still found on this host");
}
done();
