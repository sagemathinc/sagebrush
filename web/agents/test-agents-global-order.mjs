// ci: checks.1 order=63 runner=bun
// What the person's agents are given of the shared memory and the board (the standing notes, the index, a brief, their
// instructions, the threads), word for word the same in every copy that has the same records, whatever its clock says and
// in whatever order they came: two hosts and two browsers that read, with two hosts and the browsers that write, each
// clock days off and put forward and back.
//   bun web/agents/test-agents-global-order.mjs [first seed] [seeds]
import { join } from "node:path";
import { registerGlobalVerbs } from "../../host/src/verbs/global.ts";
import { openGlobal } from "../../host/src/global/store.ts";
import { bridgeBoard, withSigned } from "../../host/src/global/board.ts";
import { bridgeMemory } from "../../host/src/global/memory.ts";
import { fingerprint, openMemory } from "../../host/src/memory/store.ts";
import { openFolder } from "../../host/src/state-file.ts";
import { openBoard } from "../../host/src/board/store.ts";
import { openPerson } from "../../host/src/board/person.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { browser, said, signer } from "./test-global-kit.mjs";
import { openCarry } from "../../host/src/global/carry.ts";
import { openCopy } from "./global/copy.ts";
import { openNotes } from "./global/notes.ts";
import { openBoard as openPageBoard } from "./global/board.ts";
import { openServe } from "./global/serve.ts";
import { openTools } from "./global/tools.ts";
import { CLAIM_MS } from "../../host/src/global/records.ts";
import { replaced } from "./memory/data.ts";

const { ok, done } = check("global-order");
const home = tempHome(), first = Number(process.argv[2] ?? 0), SEEDS = Number(process.argv[3] ?? 24), H = 3_600_000, D = 24 * H;
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** A host's memory and board as it has them (main.ts), with a clock of its own. */
function openHost(dir, id, now, signers) {
  openFolder(join(dir, "board"));
  const macKey = new Uint8Array(32).fill(7), global = openGlobal({ dir: join(dir, "global"), macKey, signers: () => signers, now }), me = () => ({ host: id, name: `the ${id}` });
  const memory = openMemory({ dir: join(dir, "memory"), host: id, macKey, now, place: global.place }), person = withSigned(openPerson({ dir: join(dir, "board"), seqFile: join(dir, "seq.json"), macKey, host: id, now }), global, now);
  const bridge = bridgeBoard({ global, board: () => board, me, now }), board = openBoard({ dir: join(dir, "board"), macKey, now, person, global: bridge.write, claims: bridge.claims, place: global.place, reaches: () => false });
  bridge.start();
  bridgeMemory({ global, memory, me });
  return { global, memory, board };
}
async function openPage(n, now) {
  const rows = new Map(), key = await signer();
  const db = { rows, told: async () => undefined, setBack: async () => {}, load: async () => ({ id: `page-order-${n}`.padEnd(17, "0"), rows: [...rows.values()], gone: { list: [], rev: 0 } }), put: async (l) => { for (const x of l) rows.set(x.id, structuredClone(x)); return {}; } };
  const copy = await openCopy({ db, signer: async () => key, now }), notes = openNotes(copy, now), board = await openPageBoard(copy, notes, { peers: () => [], flush: async () => {}, now });
  return { key, copy, notes, board, call: openServe(notes, board), tools: openTools(notes, board) };
}
/** What one host lacks of another's, taken over the link between them (peers/peers.ts, verbs/global.ts). */
async function link(to, from) {
  const t = new Map(), ctx = { peer: { kind: "host", id: "k" }, conn: { paired: true, key: "k" } }, g = to.global;
  registerGlobalVerbs({ register: (v) => t.set(v.name, v) }, { global: from.global, sessions: () => ({}), host: () => ({ id: "other", name: "other" }) });
  const carry = openCarry({ digest: g.digest, get: g.get, gone: g.gone, add: (l, id, ages) => g.addAll(l, id, ages), onChange: () => () => {} });
  await carry.met({ id: "other", call: async (m, p) => ({ result: await t.get(m).handler(t.get(m).params(p), ctx) }) });
  carry.stop();
}
/** …but for how long ago something was, which is each copy's own to say, and a mark made anew each time. */
const words = (s) => s.replace(/\d+ (min|h|days?)( ago)?|\btoday\b|\bnow\b|just now|1 day ago/g, "~").replace(/\bm[0-9a-f]{12}\b/g, "m");
/** …and, in a copy whose clock was put forward or back, but for the threads that are quiet, which is said by their age. */
const jumped = (s) => words(s.split(/\n+\[The message board now/)[0]).replace(/, (open|quiet), /g, ", ~, ").replace(/, (open|quiet)\b/g, ", ~");
/** from where they differ */
const apart = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return [a, b].map((s) => s.slice(Math.max(0, i - 150), i + 250)); };
const ids = (s, re) => [...s.matchAll(re)].map((x) => x[1]).join();
/** The one order as docs/global.md has it, said here once more: each record's number, or one more than any it comes after,
 *  then its id. Every reader in one copy is asked against it, and so against each other. */
function placed(recs) {
  const by = new Map(recs.map((k) => [k.id, k])), at = new Map(), num = (k) => { if (!at.has(k.id)) { at.set(k.id, 0); at.set(k.id, Math.max(k.rec.n, ...k.rec.after.flatMap((a) => (by.get(a)?.rec.of === k.rec.of ? 1 + num(by.get(a)) : [])))); } return at.get(k.id); };
  const later = (a, b) => num(a) - num(b) || (a.id < b.id ? -1 : 1);
  /** the ids of what those are of, by the record that began each, the person's own first of all */
  return { later, begun: (keep, name) => { const first = new Map(); for (const k of recs.filter(keep)) { const id = name(k), was = first.get(id); if (!was || (k.person && !was.person) || (k.person === was.person && later(k, was) < 0)) first.set(id, k); } return [...first].sort((a, b) => later(a[1], b[1])).map(([id]) => id); } };
}

const approved = (n) => !!n.approved && n.approved.fingerprint === fingerprint(n), reads = {};
async function round(seed) {
  const jumps = seed % 2 === 1, plain = jumps ? jumped : words;
  const r = rng(seed * 6271 + 5), pick = (l) => l[Math.floor(r() * l.length)], real = { t: Date.UTC(2026, 11, 26) };
  const clock = () => { const c = { off: Math.floor((r() - 0.5) * 60 * D) }; return Object.assign(() => real.t + c.off, { c }); }, clocks = Array.from({ length: 6 }, clock);
  const pages = [await openPage(2 * seed, clocks[0]), await openPage(2 * seed + 1, clocks[1])], keys = pages.map((p) => p.key.key);
  const hosts = [2, 3, 4, 5].map((k) => openHost(join(home, `${seed}-${k}`), `host${k}`, clocks[k], keys)), writers = hosts.slice(2);
  await pages[0].copy.vouch(keys[1], true); await pages[1].copy.vouch(keys[0], true);
  const all = [...pages.map((p) => ({ me: p.copy.me, recs: () => [...p.copy.rows()].map((x) => x.rec), take: (l) => p.copy.add(l, "hostx") })), ...hosts.map((h, i) => ({ me: `host${i + 2}`, recs: () => [...h.global.all()].map((k) => k.rec), take: (l) => h.global.add(l, "x") }))];
  /** part of what one has goes to another, in any order */
  const give = async (a, b, part) => { const l = a.recs().filter(() => r() < part).map((x) => [r(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]); for (let i = 0; i < l.length;) { const k = 1 + Math.floor(r() * 9); await b.take(l.slice(i, i + k)); i += k; } };
  let n = 0;
  for (let i = 0; i < 70; i++) {
    real.t += Math.floor(r() * 3 * H);
    if (jumps && r() < 0.12) pick(clocks).c.off = Math.floor((r() - 0.5) * 60 * D);
    const p = pick(pages), h = pick(writers), who = { by: "agent", conversation: pick(["a", "b"]).repeat(16) }, x = r(), w = `word ${++n}`, note = pick([...p.notes.all().values()].filter((y) => !y.archived)), thread = pick([...p.board.list()]), hostNote = pick(h.memory.all().filter((y) => !y.archived && !y.superseded_by)), hostThread = pick(h.board.list(h.board.scopesFor([])).filter((t) => !t.done));
    if (x < 0.1) await p.call("memory.write", { kind: pick(["decision", "profile"]), description: w });
    else if (x < 0.17) await p.call("memory.write", { kind: "brief", name: "deploy", description: w, body: `steps ${w}` });
    else if (x < 0.24 && note) await p.call("memory.change", { id: note.id, version: note.version, ...(note.kind === "brief" ? { approve: true } : r() < 0.5 ? { confirm: true } : { pinned: !note.pinned }) });
    else if (x < 0.3 && note) await p.call("memory.edit", { id: note.id, version: note.version, description: `${w} changed` });
    else if (x < 0.36) h.memory.write({ kind: "lesson", scope: "global", description: w, body: "", triggers: ["word"] }, who);
    else if (x < 0.42) h.memory.write({ kind: "brief", name: "deploy", scope: "global", description: w, body: `steps ${w}` }, who);
    else if (x < 0.48 && hostNote) h.memory.write({ kind: hostNote.kind, ...(hostNote.name ? { name: hostNote.name } : {}), scope: "global", description: `${w} instead`, body: "", replaces: hostNote.id }, who);
    else if (x < 0.58) await p.call("board.post", { title: `T ${w}`, text: w });
    else if (x < 0.68 && thread) await p.call("board.post", { thread: thread.id, text: w });
    // (both at once, neither having the other's: at equal numbers, once each has what the other had)
    else if (x < 0.7 && thread) { await give(all[0], all[1], 1); await give(all[1], all[0], 1); for (const q of pages) await q.call("board.post", { thread: thread.id, text: `${w} at once` }); }
    else if (x < 0.71) { await give(all[0], all[1], 1); await give(all[1], all[0], 1); const l = []; for (const q of pages) l.push([q, (await q.call("memory.write", { kind: "brief", name: "deploy", description: `${w} at once`, body: `${w} by ${q.copy.me}` })).result?.note]); for (const [q, m] of l) if (m && !m.approved) await q.call("memory.change", { id: m.id, version: m.version, approve: true }); }
    else if (x < 0.74 && thread) await p.call("board.done", { thread: thread.id, done: !thread.done });
    else if (x < 0.78) h.board.post({ title: `T ${w}`, text: w, scope: "global" }, { conversation: who.conversation }, h.board.scopesFor([]));
    else if (x < 0.84 && hostThread) h.board.reply(hostThread.id, { text: w }, { conversation: who.conversation }, h.board.scopesFor([]));
    else { const a = pick(all), b = pick(all); if (a !== b) await give(a, b, r()); }
  }
  // (one of the hosts that read has the rest over a link with the other)
  for (let k = 0; k < 2; k++) for (const a of all) for (const b of all) if (a !== b && b !== all[3]) await give(a, b, 1);
  await link(hosts[1], hosts[0]);
  // (so no claim is held, in whichever copy)
  real.t += 5 * H;
  const ofHost = (h) => { const s = new Set(["global", "host"]), b = h.memory.brief("deploy", s), sb = h.board.scopesFor([]), l = h.board.latest(h.board.list(sb, ["open", "claimed", "quiet", "done"])); return { standing: h.memory.standing(s), index: h.memory.index(s, { conversation: "reader" }), turn: h.memory.forTurn("reader", "which word is it", s, { index: true }), brief: b.text ?? b.why, instructions: h.board.forTurn("reader", sb), threads: l.map((t) => `- ${h.board.head(t)}`).join("\n"), posts: l.map((t) => h.board.render(t).text).join("\n") }; };
  const ofPage = async (p) => { const s = new Set(["global"]), b = p.notes.brief("deploy", s), l = await p.board.tool("reader", "board_read", { show: "all" }); return { standing: p.notes.standing(s), index: p.notes.index(s, { conversation: "reader" }), turn: p.tools.forMessage("reader", "which word is it"), brief: b.text ?? b.why, instructions: p.board.forMessage("other"), threads: l.text, posts: (await Promise.all([...p.board.list(["open", "claimed", "quiet", "done"])].map((t) => t.id).sort().map(async (id) => (await p.board.tool("reader", "board_read", { thread: id })).text))).join("\n") }; };
  /** In one copy: what its readers say in some order, which is the one order or it isn't; and the brief that counts. */
  const inside = (name, recs, notes, posts, given, brief, bad) => {
    const o = placed(recs), order = (what, got, all) => { const want = all.filter((x) => got.includes(x)); if (got.join() !== want.join()) bad.push(`${name}: ${what}`, got.join(), want.join()); if (got.length > 1) reads[what] = (reads[what] ?? 0) + 1; };
    const noteIds = o.begun((k) => k.rec.kind === "note", (k) => k.rec.of), postIds = o.begun((k) => k.rec.kind === "post", (k) => k.rec.data.post);
    order("instructions", [...given.instructions.matchAll(/^- (p\w+), in thread/gm)].map((x) => x[1]), postIds);
    for (const l of posts) order("a thread", l.slice(1), postIds);
    // (the standing notes: those the person pinned, then the others, each the newest first)
    const pinned = new Set(notes.filter((n) => n.pinned).map((n) => n.id)), newest = [...noteIds].reverse();
    order("standing", [...given.standing.matchAll(/^(?:- )?\[(\w+-\w+)\]/gm)].map((x) => x[1]), [...newest.filter((x) => pinned.has(x)), ...newest.filter((x) => !pinned.has(x))]);
    const ok1 = notes.filter((n) => n.kind === "brief" && n.name === "deploy" && !n.archived && approved(n)).map((n) => n.id), want = noteIds.filter((x) => ok1.includes(x)).at(-1);
    if (ok1.length > 1) reads.brief = (reads.brief ?? 0) + 1;
    if (brief !== want) bad.push(`${name}: brief`, brief, want);
    // (…and the one Memory's window shows as current)
    const h = { notes: new Map(notes.map((n) => [n.id, { ...n, asApproved: approved(n) }])) }, cur = ok1.filter((x) => !replaced(h, h.notes.get(x)));
    if (cur.join() !== (want ?? "")) bad.push(`${name}: the window's brief`, cur.join(), want);
  };
  const hs = hosts.slice(0, 2).map(ofHost), ps = await Promise.all(pages.map(ofPage)), out = { size: all.map((a) => a.recs().length), bad: [], long: 0 };
  for (const k of Object.keys(hs[0])) {
    if (plain(hs[0][k]) !== plain(hs[1][k])) out.bad.push(`hosts: ${k}`, ...apart(plain(hs[0][k]), plain(hs[1][k])));
    if (plain(ps[0][k]) !== plain(ps[1][k])) out.bad.push(`pages: ${k}`, ...apart(plain(ps[0][k]), plain(ps[1][k])));
  }
  for (const [i, h] of hosts.slice(0, 2).entries()) { const b = h.memory.brief("deploy", new Set(["global", "host"])); inside(`host ${i}`, [...h.global.all()], h.memory.all().map((n) => ({ ...n, place: h.global.place(n.id)?.[0] })), h.board.list(h.board.scopesFor([]), ["open", "claimed", "quiet", "done"]).map((t) => t.posts.map((p) => p.id)), hs[i], b.note?.id, out.bad); }
  for (const [i, p] of pages.entries()) { const b = p.notes.brief("deploy", new Set(["global"])); inside(`page ${i}`, [...p.copy.all()], (await p.call("memory.list", { archived: true, max: 5000 })).result.notes, p.board.list(["open", "claimed", "quiet", "done"]).map((t) => t.posts.map((x) => x.id)), ps[i], b.note?.id, out.bad); }
  // (a page and a host word some of it their own way: the same notes, posts and threads in the same order)
  const NOTE = /^(?:- )?\[(\w+-\w+)\]/gm, POST = /^- (p\w+), in thread/gm;
  for (const [k, f] of [["standing", (s) => ids(s, NOTE)], ["index", (s) => ids(s, NOTE)], ["instructions", (s) => ids(s, POST)], ["brief", words], ["threads", (s) => ids(s, /^- \[?(t\w{10})\b/gm)]]) if (f(hs[0][k]) !== f(ps[0][k])) out.bad.push(`a host and a page: ${k}`, f(hs[0][k]).slice(0, 900), f(ps[0][k]).slice(0, 900));
  if (new Set(out.size).size > 1) out.bad.push("not the same records", out.size);
  out.long = ids(hs[0].instructions, POST).split(",").length + ids(hs[0].standing, NOTE).split(",").length;
  for (const p of pages) p.copy.stop();
  return out;
}

const got = [];
for (let s = first; s < first + SEEDS; s++) got.push([s, await round(s)]);
if (process.env.SHOW) for (const [s, x] of got) if (x.bad.length) console.log(s, x.bad.map(String).join("\n   >> "));
const bad = got.filter(([, x]) => x.bad.length);
ok(!bad.length, `the same records, the same words: ${SEEDS} runs of two hosts and two browsers whose clocks are weeks apart`, bad.slice(0, 2).map(([s, x]) => [s, ...x.bad.slice(0, 3)]));
ok(got.reduce((a, [, x]) => a + x.long, 0) > 6 * SEEDS && got.every(([, x]) => x.size[0] > 25), "(and there was much to say)", got.map(([, x]) => [x.size[0], x.long]).join(" "));

ok(["instructions", "a thread", "standing", "brief"].every((k) => reads[k] >= SEEDS), "(…and in each copy more than one of each, which its own readers have in the one order: instructions, posts, standing notes, briefs)", reads);

// ================= two of the person's browsers, by turns
const give = async (from, to) => { const l = [...from.copy.rows()]; return to.copy.add(l.map((r) => r.rec), from.copy.me, l.map(from.copy.age)); }, both = async (x, y) => { await give(x, y); await give(y, x); };
const M = 60_000;
let t = Date.UTC(2026, 11, 26);
const now = () => t, two = async () => { const l = [await browser({ now }), await browser({ now })]; await l[0].copy.vouch(l[1].key.key, true); await l[1].copy.vouch(l[0].key.key, true); await both(...l); return l; };
const thread = async (P, text = "x") => (await P.call("board.post", { title: "T", text })).result.thread.id;

{
  // (said by turns in two browsers whose clocks are three weeks apart, each having what the other said before)
  const l = [await browser({ now }), await browser({ now: () => t - 21 * 24 * 60 * M })], want = Array.from({ length: 8 }, (_, i) => `Word ${i}`);
  await l[0].copy.vouch(l[1].key.key, true); await l[1].copy.vouch(l[0].key.key, true); await both(...l);
  for (const [i, w] of want.entries()) { const P = l[i % 2]; t += 30 * M; await P.call("board.post", { title: w, text: w }); await P.call("memory.write", { kind: "decision", description: `Rule ${i}` }); await both(...l); }
  const h = openHost(join(home, "turns"), "hostT", () => t + 9 * D, l.map((P) => P.key.key)); h.global.add(l[0].copy.ids().map((id) => l[0].copy.get(id).rec), "x");
  const posts = [...l.map((P) => P.board.forMessage("new")), h.board.forTurn("new", h.board.scopesFor([]))].map((x) => ids(x, /^\s*> ?(Word \d)/gm)), rules = [...l.map((P) => P.notes.standing(new Set(["global"]))), h.memory.standing(new Set(["global"]))].map((x) => ids(x, /(Rule \d)/g));
  ok(posts.every((x) => x === want.join()) && new Set(rules).size === 1 && [rules[0], rules[0].split(",").reverse().join()].includes(want.map((_, i) => `Rule ${i}`).join()), "what the person said by turns in two browsers, their clocks three weeks apart: each agent has it in the order it was said", [posts, rules]);
}
{
  // (which of the two has it is the records' own order: here whoever comes first in it)
  const [A, B] = await two(), id = await thread(A);
  await both(A, B);
  await A.board.tool("a", "board_claim", { thread: id }); await B.board.tool("b", "board_claim", { thread: id });
  await both(A, B);
  const has = A.board.get(id).claim.by.host, [win, w, lose, l] = has === A.copy.me ? [A, "a", B, "b"] : [B, "b", A, "a"], told = () => { lose.board.started(l, false); return /You claimed these/.test(lose.board.forMessage(l)); }, was = told(), after = [];
  for (const [name, args] of [["board_claim", {}], ["board_reply", { text: "On it" }], ["board_claim", {}]]) { t += 30 * M; const r = await win.board.tool(w, name, { thread: id, ...args }); await both(A, B); after.push(!r.isError && told() && lose.board.get(id).claim.by.host === has); }
  ok(was && after.every(Boolean), "two agents claimed a thread at once: the one that lost is told so, also once the other has claimed it again, or replied, since", [was, after]);
  t += CLAIM_MS - 29 * M;
  ok(A.board.get(id).claim?.by.host === has && B.board.get(id).claim?.by.host === has, "…and a claim lasts its hours from that agent's last claim or word in the thread");
  t += 30 * M;
  ok(!A.board.get(id).claim && !B.board.get(id).claim, "…and no longer");
}
{
  const [A, B] = [await browser({ now }), await browser({ now })], id = (await A.call("memory.write", { kind: "fact", description: "v1" })).result.note.id;
  for (let i = 2; i <= 40; i++) { t += M; await A.call("memory.edit", { id, version: A.notes.get(id).version, description: `v${i}` }); }
  const no = (await give(A, B)).refused.length;
  await B.copy.vouch(A.key.key, true);
  ok(!no && B.notes.get(id).description === "v40" && B.notes.get(id).provenance !== "relayed", "forty versions by a browser that isn't known yet are all kept, so once it's the person's, their last one counts", [no, B.notes.get(id).description]);
}
{
  const [A, B] = await two(), id = (await A.call("memory.write", { kind: "lesson", description: "L", body: "b", triggers: ["x"] })).result.note.id;
  await both(A, B);
  for (const [P, w] of [[A, "summer"], [B, "winter"]]) await P.call("memory.edit", { id, version: P.notes.get(id).version, triggers: [w] });
  await both(A, B);
  const [n, m] = [A, B].map((P) => P.notes.get(id));
  ok(JSON.stringify([n.triggers, n.beside]) === JSON.stringify([m.triggers, m.beside]) && [n.triggers[0], n.beside?.[0].triggers?.[0]].sort().join() === "summer,winter", "the person's two versions that differ in their triggers alone: both are shown", [n.triggers, n.beside]);
}
{
  const [A, B] = await two(), id = await thread(A, "Paint it blue");
  await both(A, B);
  const post = B.board.get(id).posts[0].id;
  await A.board.tool("a", "board_claim", { thread: id });
  await B.call("board.edit", { thread: id, post, text: "Paint it green" });
  const r = await A.board.tool("a", "board_done", { thread: id, result: "It's blue" });
  await both(A, B);
  ok(!r.isError && [A, B].every((P) => !P.board.get(id).done && !P.board.get(id).posts[0].ended && P.board.forMessage("new").includes("Paint it green")), "an agent ends a thread as the person changes what they asked there: it isn't done, and what they ask now holds", [A, B].map((P) => P.board.get(id).done));
}
{
  const A = await browser({ now }), id = await thread(A), l = await Promise.all(Array.from({ length: 19 }, () => browser({ now })));
  for (const P of l) { await A.copy.vouch(P.key.key, true); await P.copy.vouch(A.key.key, true); await give(A, P); }
  for (const [i, P] of l.entries()) await P.call("board.post", { thread: id, text: `reply ${i}` });
  for (const P of l) await give(P, A);
  const r = await A.call("board.done", { thread: id, done: true });
  ok(A.board.get(id).posts.length === 20 && r.result?.thread.state === "done" && A.board.get(id).done && A.board.get(id).posts.every((p) => p.ended), "nineteen replies that none of the others had seen: marked done, it's done, each of them", [r.error, !!A.board.get(id).done]);
}
{
  // (this browser's clock is a month ahead, and is put right)
  t += 30 * 24 * 60 * M;
  const A = await browser({ now }), id = await thread(A);
  await A.board.tool("a", "board_claim", { thread: id });
  t -= 30 * 24 * 60 * M; t += 2 * 60 * M;
  const open = A.board.get(id).claim, B = await browser({ now, db: A.db, key: A.key }), again = B.board.get(id).claim;
  t += CLAIM_MS + M;
  ok(open && again && !A.board.get(id).claim && !B.board.get(id).claim && !(await browser({ now, db: A.db, key: A.key })).board.get(id).claim, "a claim, and then the clock is put back by a month: it holds for four hours more at most, not for the month, in the page as it is and loaded again", [open, again]);
  // (put back while no page is open)
  const id2 = await thread(B); await B.board.tool("b", "board_claim", { thread: id2 });
  t -= 40 * 24 * 60 * M;
  const C = await browser({ now, db: A.db, key: A.key }), held = !!C.board.get(id2).claim;
  t += CLAIM_MS + M;
  ok(held && !C.board.get(id2).claim, "…and so when it's put back before the page is opened", held);
}
{
  // (what the page tells a host with each record)
  const A = await browser({ now }), given = [];
  await thread(A); t += 90 * M;
  const carry = openCarry(A.copy); await carry.met({ id: "hostA", call: async (m, p) => { if (m === "global.give") given.push(...p.ages.slice(0, p.records.length)); return { result: m === "global.give" ? { took: p.records.length, refused: [] } : { ids: [], records: [], ages: [], want: A.copy.ids(), have: [] } }; } }); await carry.settled(); carry.left("hostA");
  ok(given.length && given.every((x) => x === 90 * M), "a host is told how long the page has had each record it's given", given);
  const B = await browser({ now }), rec = said("post", "t0000000001", { post: "p0000000001", kind: "note", text: "x", title: "T" });
  await B.copy.add([rec], "hostA", [-5 * 60 * M]);
  t += 60 * M;
  ok(B.copy.age([...B.copy.rows()][0]) === 60 * M, "one that says it's younger than nothing is as old as it's been here", B.copy.age([...B.copy.rows()][0]));
}
done();
