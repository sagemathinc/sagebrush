// The global records (host/src/global/records.ts) between copies whose clocks are days off, stand still, run three times
// too fast or are put back, and that get them late, twice, in parts and in any order: once each has them all, they all say
// the same; nothing is refused for a time; and what comes after something, whoever's clock said what, is what counts.
//   bun host/test/test-global-clocks.mjs [seed]
// ci: checks.1 order=62 runner=bun
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { idOf, openGlobal } from "../src/global/store.ts";
import { afterOf, boardOf, CLAIM_MS, currentOf, inOrder, isSigned, notesOf, textOf, tips, trustedKeys } from "../src/global/records.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("global-clocks");
const home = tempHome(), seed0 = Number(process.argv[2] ?? 0);
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const browser = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (r) => ({ ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }) };
};
const D = 86_400_000, T0 = Date.UTC(2026, 11, 20, 12);
/** What two copies must agree on: all but when. */
const same = (x) => JSON.stringify(x, (k, v) => (["at", "since", "created", "updated", "until"].includes(k) ? undefined : k === "changed" ? true : v));
const notes = (G) => same([...notesOf(G.all())].sort((a, b) => (a[0] < b[0] ? -1 : 1))), board = (G, now) => same([...boardOf(G.all(), now)].sort((a, b) => (a[0] < b[0] ? -1 : 1)));

let made = 0;
async function round(seed) {
  const r = rng(seed), pick = (l) => l[Math.floor(r() * l.length)], real = { t: T0 };
  // (each copy's clock: how far off, how fast)
  const COPIES = 4, clocks = [{ off: 0, by: 1 }, { off: -9 * D, by: 1 }, { off: 400 * D, by: 0 }, { off: 3 * D, by: 3 }];
  const clock = (c) => () => Math.floor(real.t + c.off + (real.t - T0) * (c.by - 1));
  const people = [await browser(), await browser(), await browser()], root = people[0].key;
  const copies = clocks.slice(0, COPIES).map((c, i) => ({ i, c, now: clock(c), who: { host: `host${i}`, name: `copy ${i}` }, G: openGlobal({ dir: join(home, `r${seed}-${i}`), macKey: new Uint8Array(32).fill(7), signers: () => [root], now: clock(c) }) }));
  const why = new Set(), ofs = { note: ["mfqz1234-00000001", "mfqz1234-00000002", "mfqz1234-00000003"], th: ["t0000000001", "t0000000002"] };
  let n = 0;
  const sign = async (C, p, kind, of, data) => { const rec = { v: 2, kind, of, ...afterOf(kind, { key: p.key }, C.G.of(of)), by: { key: p.key }, data }; const g = C.G.add([await p.sign(rec)]); for (const x of g.refused) why.add(x.why); };
  const act = async (C) => {
    const p = pick(people), agent = { ...C.who, conversation: pick(["a", "b"]).repeat(16) }, id = pick(ofs.note), th = pick(ofs.th), post = `p${String(++n).padStart(10, "0")}`, x = r();
    const mk = (kind, of, data) => C.G.make(kind, of, data, agent, undefined, (w) => why.add(w)), old = [...boardOf(C.G.of(th), C.now()).values()][0], own = old?.posts.find((q) => q.by === "person");
    if (x < 0.15) return mk("note", id, { kind: "fact", description: `agent ${n}`, body: "" });
    if (x < 0.35) return sign(C, p, "note", id, { kind: "fact", description: `person ${n}`, body: "", confirmed: true, ...(r() < 0.2 ? { archived: true } : {}) });
    if (x < 0.5) return mk("post", th, { post, kind: "note", text: `agent ${n}`, title: `T ${n}` });
    if (x < 0.6) return sign(C, p, "post", th, { post, kind: "note", text: `person ${n}`, title: `T ${n}` });
    if (x < 0.66 && own) return sign(C, p, "post", th, { post: own.id, kind: "note", text: `changed ${n}`, title: "x", ...(r() < 0.3 ? { ended: "withdrawn" } : {}) });
    if (x < 0.78) return mk("claim", th, r() < 0.2 ? { release: true } : {});
    if (x < 0.84) return mk("done", th, {});
    if (x < 0.9) return sign(C, p, "done", th, r() < 0.5 ? { open: true } : {});
    const about = pick(people);
    if (about !== p) return sign(C, p, "browser", about.key, { mine: r() < 0.7 });
  };
  /** some of what one has goes to another, in any order, with how long it has had each */
  const give = (from, to, part) => { let l = [...from.G.all()].filter(() => r() < part); l = l.map((k) => [r(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); for (const x of to.G.add(l.map((k) => k.rec), `host${from.i}`, l.map(from.G.age)).refused) why.add(x.why); };
  for (let i = 0; i < 130; i++) {
    real.t += Math.floor(r() * 3_600_000);
    // (one is put right, or wrong)
    if (r() < 0.04) pick(copies).c.off = Math.floor((r() - 0.5) * 20 * D);
    if (r() < 0.7) await act(pick(copies)); else { const a = pick(copies), b = pick(copies); if (a !== b) give(a, b, r()); }
  }
  for (const a of copies) for (const b of copies) if (a !== b) give(a, b, 1);
  for (const a of copies) for (const b of copies) if (a !== b) give(a, b, 1);
  made += copies[0].G.count();
  const G = copies[0].G, out = { why: [...why].filter((w) => !/too many versions/.test(w)) };
  out.digest = new Set(copies.map((c) => c.G.digest())).size === 1;
  // (what was once found to be the person's stays so in a copy: each is asked with what the records say now)
  const all = [...G.all()], keys = trustedKeys([root], all), view = (c) => ({ all: () => [...c.G.all()].map((k) => ({ ...k, person: isSigned(k.rec.by) && keys.has(k.rec.by.key) })) });
  out.keys = copies.every((c) => same([...trustedKeys([root], c.G.all())].sort()) === same([...keys].sort()));
  out.notes = new Set(copies.map((c) => notes(view(c)))).size === 1;
  out.board = new Set(copies.map((c) => board(view(c), -Infinity))).size === 1;
  // (said another way: all that a record comes after, followed one by one)
  const by = new Map(all.map((k) => [k.id, k])), before = (k) => { const s = new Set(), todo = [...k.rec.after]; while (todo.length) { const x = todo.pop(); if (!s.has(x) && by.has(x)) { s.add(x); todo.push(...by.get(x).rec.after); } } return s; };
  const now = view(copies[1]).all();
  out.order = [...ofs.note, ...ofs.th].every((of) => { const l = inOrder(now.filter((k) => k.rec.of === of)); return l.every((k, i) => l.slice(i + 1).every((x) => !before(k).has(x.id))); });
  out.last = ofs.note.every((of) => { const l = now.filter((k) => k.rec.of === of), c = currentOf(l), mine = l.filter((k) => k.person); return !mine.length || (c.person && mine.every((k) => !before(k).has(c.id))); });
  out.ends = [...boardOf(now, -Infinity)].every(([of, t]) => {
    const l = now.filter((k) => k.rec.of === of), said = l.filter((k) => k.person && k.rec.kind === "post"), firsts = [...new Set(said.map((k) => k.rec.data.post))].map((p) => inOrder(said.filter((k) => k.rec.data.post === p))[0]), opens = l.filter((k) => k.person && k.rec.kind === "done" && k.rec.data.open);
    const holds = l.some((k) => k.rec.kind === "done" && !k.rec.data.open && (k.person || !isSigned(k.rec.by)) && [...firsts, ...opens].every((p) => before(k).has(p.id)));
    return holds === !!t.done && (!t.done || !t.claim);
  });
  return out;
}
const ROUNDS = 30, got = [];
for (let s = 0; s < ROUNDS; s += 5) got.push(...await Promise.all([0, 1, 2, 3, 4].map((i) => round(seed0 + s + i))));
const bad = (f) => got.flatMap((x, i) => (f(x) ? [] : [seed0 + i])), all = (f, name) => ok(!bad(f).length, name, `seeds ${bad(f).join()}`);
all((x) => !x.why.length, `${ROUNDS} runs of four copies, ${made} records: none refused for when it was made (${[...new Set(got.flatMap((x) => x.why))].join()})`);
all((x) => x.digest, "each has them all in the end");
all((x) => x.keys, "…and the same browsers for the person's");
all((x) => x.notes, "…the same notes");
all((x) => x.board, "…the same threads, with who has them");
all((x) => x.order, "each record is after all it names, in the one order");
all((x) => x.last, "a note is the person's version that none of theirs comes after");
all((x) => x.ends, "a thread is done where an end comes after all the person said there, and then nobody has it");

// ---- one's own clock counts what runs out
{
  let t = T0;
  const open = (name, now) => openGlobal({ dir: join(home, name), macKey: new Uint8Array(32).fill(7), signers: () => [], now }), of = "t0000000009", a = { host: "hostA", name: "a", conversation: "a".repeat(16) };
  const A = open("own-a", () => t), B = open("own-b", () => t - 40 * D), has = (G, now) => boardOf(G.of(of), now, of).get(of).claim?.by.host;
  A.make("post", of, { post: "p0000000009", kind: "note", text: "x", title: "y" }, a); A.make("claim", of, {}, a);
  t += CLAIM_MS / 2;
  const l = [...A.all()]; B.add(l.map((k) => k.rec), "hostA", l.map(A.age));
  ok(has(A, t) && has(B, t - 40 * D), "a claim made two hours ago holds in a copy 40 days behind");
  t += CLAIM_MS / 2 + 1000;
  ok(!has(A, t) && !has(B, t - 40 * D), "…and lapses there as it does where it was made");
  // put back by a month
  let c = T0 + 30 * D;
  const C = open("own-c", () => c); C.make("post", of, { post: "p0000000009", kind: "note", text: "x", title: "y" }, a); C.make("claim", of, {}, a);
  c = T0; ok(has(C, c), "a claim, and then the clock is put back by a month: it holds");
  c += CLAIM_MS + 1000; ok(!has(C, c), "…for its four hours, not for the month");
  const n = C.make("note", "mfqz1234-00000009", { kind: "fact", description: "d", body: "" }, a); c -= D; ok(C.age(C.get(n.id)) === 0, "nothing is older than it can be, or from later");
}
// ---- one a copy never gets
{
  const p = await browser(), of = "t0000000008", a = { host: "hostA", name: "a", conversation: "a".repeat(16) }, G = openGlobal({ dir: join(home, "gap-1"), macKey: new Uint8Array(32), signers: () => [p.key], now: () => T0 }), H = openGlobal({ dir: join(home, "gap-2"), macKey: new Uint8Array(32), signers: () => [p.key], now: () => T0 });
  const put = async (kind, data) => { const rec = await p.sign({ v: 2, kind, of, ...afterOf(kind, { key: p.key }, G.of(of)), by: { key: p.key }, data }); G.add([rec]); return idOf(rec); };
  await put("post", { post: "p0000000001", kind: "note", text: "x", title: "y" });
  const lost = G.make("post", of, { post: "p0000000002", kind: "note", text: "one that is refused elsewhere" }, a);
  await put("done", {});
  H.add([...G.all()].filter((k) => k.id !== lost.id).map((k) => k.rec));
  ok(boardOf(G.all(), T0).get(of).done && boardOf(H.all(), T0).get(of).done, "the person's end comes after what they said there, also where an agent's post between them is missing");
  const claim = G.make("claim", of, {}, a);
  for (let i = 0; i < 60; i++) G.add([{ v: 2, kind: "post", of, after: [], n: 1e9, by: { host: "hostX", name: "x", conversation: "x" }, data: { post: `p1${String(i).padStart(9, "0")}`, kind: "note", text: "z" } }]);
  const b = { ...a, conversation: "b".repeat(16) }, later = G.make("claim", of, {}, b);
  await put("done", { open: true });
  ok(claim && later && later.rec.after.length === 16 && boardOf(G.all(), T0).get(of) && !boardOf(G.all(), T0).get(of).done, "sixty posts that say they're the last don't keep the person from opening it again");
  G.make("claim", of, {}, b); ok(boardOf(G.all(), T0).get(of).claim?.by.conversation === b.conversation, "…nor an agent from claiming it then", tips(G.of(of)).length);
}
// ---- a browser taken back
{
  const [a, b, c] = [await browser(), await browser(), await browser()], l = [], say = async (p, of, mine, ...after) => { const rec = await p.sign({ v: 2, kind: "browser", of, after: after.map((r) => r.id), n: 1 + after.length, by: { key: p.key }, data: { mine } }), k = { id: idOf(rec), rec, person: false, since: T0 }; l.push(k); return k; }, who = (roots = [a]) => { const t = trustedKeys(roots.map((x) => x.key), l); return [a, b, c].map((x) => (t.has(x.key) ? 1 : 0)).join(""); };
  const y1 = await say(a, b.key, true), y2 = await say(b, c.key, true);
  ok(who() === "111", "vouched for, one by the other");
  const no = await say(c, b.key, false);
  ok(who() === "100", "the last says the one that let it in isn't the person's: neither counts, in every copy the same", who());
  ok(who([b]) === "011", "…where that one is itself what the copy goes by, it stays");
  await say(a, b.key, true, y1, no); ok(who() === "111", "a yes that comes after the no: again", who());
  const out = await say(a, c.key, false, y2); await say(b, c.key, true, y2);
  ok(who() === "110", "a no, and a yes that hadn't seen it: no", who());
  await say(c, b.key, false, no); ok(who() === "110", "one that the first said isn't theirs can't take another out", who());
  await say(a, c.key, true, out); ok(who() === "100" || who() === "101", "…until it's let in again: then what it says counts", who());
}
done();
