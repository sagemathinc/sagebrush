// The global records (host/src/global/records.ts) between copies whose clocks are days off, stand still, run three times
// too fast or are put back, and that get them late, twice, in parts and in any order: once each has them all, they all say
// the same; nothing is refused for a time; and what comes after something, whoever's clock said what, is what counts.
//   bun host/test/test-global-clocks.mjs [seed]
// ci: checks.1 order=62 runner=bun
import { webcrypto } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
    const l = now.filter((k) => k.rec.of === of), said = l.filter((k) => k.person && k.rec.kind === "post"), words = [...new Set(said.map((k) => k.rec.data.post))].map((p) => inOrder(said.filter((k) => k.rec.data.post === p))).map((v) => (v.at(-1).rec.data.ended ? v[0] : v.at(-1))), opens = l.filter((k) => k.person && k.rec.kind === "done" && k.rec.data.open);
    const holds = l.some((k) => k.rec.kind === "done" && !k.rec.data.open && (k.person || !isSigned(k.rec.by)) && [...words, ...opens].every((p) => before(k).has(p.id)));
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
// ---- numbers, names and what a file says
{
  const p = await browser(), q = await browser(), who = (host, conversation = "a") => ({ host, name: `the ${host}`, conversation: conversation.repeat(16) }), of = "mfqz1234-00000021", rec = (n, by, after = [], d = `n${n}`) => ({ v: 2, kind: "note", of, after, n, by, data: { kind: "fact", description: d, body: "" } });
  const dir = join(home, "nums"), open = () => openGlobal({ dir, macKey: new Uint8Array(32).fill(7), signers: () => [p.key], now: () => T0 }), G = open();
  // (what it names hasn't come: its own number says where it goes)
  const early = rec(3, who("hostA")), late = rec(9, who("hostA"), ["f".repeat(40)]);
  G.add([late, early]);
  ok(inOrder([...G.of(of)]).map((k) => k.rec.n).join() === "3,9" && G.make("note", of, { kind: "fact", description: "next", body: "" }, who("hostB")).rec.n === 10, "one that names what never came goes by its number, and the next one made is above all of them");
  // (a version by the person, among agents' and those of a browser nobody knows)
  const mine = await p.sign(rec(4, { key: p.key }, [], "mine")), theirs = await q.sign(rec(20, { key: q.key }, [], "not known"));
  G.add([mine, theirs]);
  const l = G.of(of), a = afterOf("note", { key: p.key }, l), b = afterOf("note", who("hostA"), l), kind = (id) => { const k = G.get(id); return isSigned(k.rec.by) ? (k.person ? "mine" : "unknown") : k.rec.by.host; };
  ok(a.after.map(kind).join() === "mine,unknown" && b.after.map(kind)[0] === "hostA" && b.after.every((id) => !isSigned(G.get(id).rec.by)), "what the person says of a note names their own version first, and none of an agent's; an agent's names its own first, and none that's signed", [a.after.map(kind), b.after.map(kind)]);
  G.add([{ ...rec(5, who("hostC")) }], "hostA", [-7 * D]);
  ok([...G.all()].every((k) => k.since <= T0), "one that is said to be younger than nothing has come now");
  const files = join(dir, "records"), f = readdirSync(files)[0], x = JSON.parse(readFileSync(join(files, f), "utf8")), n = G.count();
  writeFileSync(join(files, f), JSON.stringify({ ...x, since: x.since - D }));
  ok(open().count() === n - 1, "a file of the host's with another time in it isn't one it wrote: left out");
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
  await say(a, c.key, true, out); ok(who() === "101", "…until it's let in again: then what it says counts", who());
}
// ---- the words of three or four browsers that cross
{
  const [a, b, c, e] = await Promise.all([0, 1, 2, 3].map(browser)), all = [a, b, c, e];
  /** `lines`: who, on whom, yes or no, after which of the lines before it */
  const who = (lines, root = a) => { const l = []; for (const [p, of, mine, ...after] of lines) { const rec = { v: 2, kind: "browser", of: of.key, after: after.map((i) => l[i].id), n: 1 + Math.max(0, ...after.map((i) => l[i].rec.n)), by: { key: p.key }, data: { mine } }; l.push({ id: idOf(rec), rec, person: false, since: T0 }); } return [l, [...l].reverse()].map((x) => { const t = trustedKeys([root.key], x); return all.map((k) => (t.has(k.key) ? 1 : 0)).join(""); }).join(); };
  const back = [[a, b, false], [a, c, true], [c, b, true, 0]];
  ok(who(back) === "1110,1110", "a browser that a first one took out, and one that this one trusts let in again after that: in", who(back));
  ok(who([...back, [b, c, false, 1]]) === "1000,1000", "…then its no counts as any other's", who([...back, [b, c, false, 1]]));
  ok(who([...back, [b, c, false, 1], [a, c, true, 1, 3]]) === "1110,1110", "…until the first says yes after it", who([...back, [b, c, false, 1], [a, c, true, 1, 3]]));
  const past = [[a, b, true], [a, c, true], [a, e, true], [c, b, false, 0], [c, b, true, 3], [e, c, false, 1]];
  ok(who(past) === "1001,1001", "a no by a browser that was taken out stays, its own later yes doesn't count", who(past));
  ok(who([...past, [a, b, true, 4]]) === "1101,1101", "…and the first one's yes after that yes comes after the no too", who([...past, [a, b, true, 4]]));
  ok(who([...past, [a, b, true, 0]]) === "1001,1001", "…one by who had seen neither doesn't", who([...past, [a, b, true, 0]]));
}
{
  // (many, at random: against the same rule written the slow way; and nothing that one who isn't let in says lets anybody in)
  const KEYS = 6, RUNS = 1500, keys = Array.from({ length: KEYS }, (_, i) => `B${i}`), fails = { rule: [], order: [], ever: [], outside: [], copies: [] };
  let words = 0, out = 0;
  const slow = (root, l) => {
    const by = new Map(l.map((k) => [k.id, k])), before = new Map(l.map((k) => { const s = new Set(), go = (x) => { for (const a of x.rec.after) if (!s.has(a)) { s.add(a); if (by.has(a)) go(by.get(a)); } }; go(k); return [k.id, s]; }));
    const let1 = (key, some) => { const t = l.filter((k) => k.rec.of === key && some(k)), last = t.filter((k) => !t.some((x) => before.get(x.id).has(k.id))); return last.length > 0 && last.every((k) => k.rec.data.mine); };
    const until = (some) => { let now = [root]; for (;;) { const next = keys.filter((k) => k === root || let1(k, (x) => some(x, now))); if (next.length === now.length) return now; now = next; } };
    const ever = until((k, now) => (k.rec.data.mine ? now : [root]).includes(k.rec.by.key));
    return { ever, now: until((k, now) => (k.rec.data.mine ? now : ever).includes(k.rec.by.key)) };
  };
  for (let s = 0; s < RUNS; s++) {
    const r = rng(seed0 * 100_000 + s), pick = (l) => l[Math.floor(r() * l.length)], root = keys[0], copies = [new Map(), new Map(), new Map()], text = (x) => [...x].sort().join(), mix = (l) => l.map((k) => [r(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    let n = 0;
    const say = (C, by, of, mine) => { const got = trustedKeys([root], C.values()), l = [...C.values()].filter((k) => k.rec.of === of).map((k) => ({ ...k, person: got.has(k.rec.by.key) })), rec = { v: 2, kind: "browser", of, ...afterOf("browser", { key: by }, l), by: { key: by }, data: { mine } }, id = `${s}.${++n}`; C.set(id, { id, rec, person: false, since: 0 }); };
    for (let i = 0; i < 24; i++) {
      const C = pick(copies);
      if (r() < 0.6) { const by = r() < 0.4 ? root : pick(keys), of = pick(keys.filter((k) => k !== by)); say(C, by, of, r() < 0.6); } else for (const k of pick(copies).values()) if (r() < 0.7) C.set(k.id, k);
    }
    // (copies that lack some: each by the rule, with what it has)
    for (const C of copies) { const l = [...C.values()]; if (text(trustedKeys([root], l)) !== text(slow(root, l).now)) fails.rule.push(s); }
    const l = [...new Map(copies.flatMap((C) => [...C])).values()], got = trustedKeys([root], l), want = slow(root, l);
    words += l.length;
    if (text(got) !== text(want.now)) fails.rule.push(s);
    if ([1, 2, 3].some(() => text(trustedKeys([root], mix(l))) !== text(got))) fails.order.push(s);
    if (![...got].every((k) => want.ever.includes(k))) fails.ever.push(s);
    // (all those out say what they like, of whom they like, after whatever there is)
    const others = keys.filter((k) => !got.has(k)), more = new Map(l.map((k) => [k.id, k]));
    out += others.length;
    for (let i = 0; others.length && i < 12; i++) { const by = pick(others), of = pick(keys.filter((k) => k !== by)), rec = { v: 2, kind: "browser", of, after: mix([...more.values()].filter((k) => k.rec.of === of)).slice(0, 3).map((k) => k.id), n: 9, by: { key: by }, data: { mine: r() < 0.8 } }, id = `${s}.x${i}`; more.set(id, { id, rec, person: false, since: 0 }); }
    if (![...trustedKeys([root], more.values())].every((k) => got.has(k))) fails.outside.push(s);
  }
  const none = (k, name) => ok(!fails[k].length, name, `runs ${fails[k].slice(0, 8).join()}`);
  none("rule", `${RUNS} runs of three copies and ${KEYS} browsers, ${words} words on them: who is in is what the rule says, also where some are missing`);
  none("order", "…in whatever order they came");
  none("ever", "…and each that is in was let in with what the first one itself says");
  none("outside", `…${out} times one was out: none of them comes back, or brings another in, by anything it says itself`);
}
// ---- what one says comes after its own last word, however many others there are
{
  const p = await browser(), a = { host: "hostA", name: "a", conversation: "a".repeat(16) }, of = "mfqz1234-00000077", th = "t0000000077";
  const kept = (id, rec, person = false) => ({ id, rec: { v: 2, after: [], n: 1, data: {}, ...rec }, person, since: 0 }), many = (kind, by) => Array.from({ length: 40 }, (_, i) => kept(`z${i}`, { kind, of: kind === "note" ? of : th, n: 1e9, by: by(i) }));
  const names = (kind, by, mine, others) => { const l = [mine, ...others]; return [l, [...l].reverse()].every((x) => { const g = afterOf(kind, by, x); return g.after.length === 16 && g.after[0] === mine.id; }); };
  ok(names("note", a, kept("a", { kind: "note", of, by: a }), many("note", (i) => ({ ...a, conversation: `x${i}` }))), "an agent's next version of a note, among forty by others with the highest number there is: after its own last one first");
  ok(names("claim", a, kept("a", { kind: "claim", of: th, by: a }), many("post", (i) => ({ ...a, conversation: `x${i}` }))), "…its next word in a thread too");
  ok(["note", "done"].every((kind) => names(kind, { key: p.key }, kept("a", { kind, of: kind === "note" ? of : th, by: { key: p.key } }, true), many(kind === "note" ? "note" : "post", (i) => ({ key: `k${i}` })))), "…and the person's, among forty signed by who isn't known");
}
done();
