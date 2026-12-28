// Three browsers of the person's, one of them with two tabs that seldom hear each other, and two hosts that carry between them, each often away: they open things, take them out of
// the history, clear it, bookmark, take off, rename and sort, in a random order. In the end all have the same, nothing more is
// written, what is shown is what should be, and nothing that was cleared or taken off is left anywhere.
//   bun web/agents/test-global-rest.mjs [runs] [first seed]
// ci: checks.1 order=99 runner=bun
import { join } from "node:path";
import { check, tempHome } from "../../host/test/kit.mjs";
import { openGlobal } from "../../host/src/global/store.ts";
import { openHistory } from "./global/history.ts";
import { openMarks } from "./global/marks.ts";
import { openOrders } from "./global/orders.ts";
import { browser, clock } from "./test-global-kit.mjs";

const { ok, done } = check("global-rest"), home = tempHome(), RUNS = Number(process.argv[2] ?? 20), FIRST = Number(process.argv[3] ?? 1), PJ = `pj-${"a".repeat(16)}`;
/** a random number below n, the same for one seed */
const dice = (s) => (n) => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
const now = () => Date.now() + clock.ahead, at = (i) => `lite:~/thing-${i}.md`, THINGS = 6;

/** `parting`: browsers are taken out and let in again meanwhile. (What each knew of is then more than this keeps count of: what's
 *  asked is that the last thing opened is at the top, and that all is the same and at rest in the end.) */
async function run(seed, parting) {
  const d = dice(seed), said = [], P = await Promise.all([0, 1, 2].map(() => browser()));
  P.push(await browser({ db: P[0].db, key: P[0].key }));
  const G = [0, 1].map((i) => openGlobal({ dir: join(home, `${seed}-${i}${parting ? "p" : ""}`), macKey: new Uint8Array(32).fill(7), signers: () => [P[0].key.key], now }));
  for (const a of P) for (const b of P) if (a.copy.key !== b.copy.key) await a.copy.vouch(b.copy.key, true);
  const H = P.map((p, i) => openHistory(p.copy, { name: `Device ${i % 3}`, now })), M = P.map((p) => openMarks(p.copy, now)), O = P.map((p) => openOrders(p.copy));
  // what should be shown: which removals each copy has heard of, and which each visit's browser had
  const heard = [...P, ...G].map(() => new Set()), visits = [], removals = [];
  const recs = (c) => [...c.all()].map((k) => k.rec), join1 = (a, b) => { for (const x of heard[a]) heard[b].add(x); };
  const meet = async (p, g) => { await P[p].copy.add(recs(G[g]), `host${g}`); G[g].add(recs(P[p].copy), "page"); join1(4 + g, p); join1(p, 4 + g); };
  // (one tab hears what the other wrote: all that is stored)
  const hear = async (p) => { await P[p].copy.heard([], true); for (const x of stored) heard[p].add(x); }, stored = new Set(), wrote = (p) => { if (p % 3 === 0) for (const x of heard[p]) stored.add(x); };
  const wrong = [];
  // (by both of the others: whom one of them still trusts is trusted)
  const part = async (p, q, yes) => { if (P[q].copy.key === P[p].copy.key) return; const o = [0, 1, 2].find((i) => i !== q && P[i].copy.key !== P[p].copy.key); await P[o].copy.vouch(P[q].copy.key, yes); wrote(o); await meet(o, 0);
    await meet(p, 0); const lists = () => JSON.stringify([H[p].all().map((x) => [x.to, x.at, x.device.id]), M[p].all().map((x) => [x.to, x.title, x.lines, x.at]), [...O[p].all()]]), had = lists();
    // (where taking one out ends its own no to the third, that one counts again, and the lists are others)
    const third = () => P[p].copy.theirs(P[o].copy.key), was = third();
    await P[p].copy.vouch(P[q].copy.key, yes); wrote(p);
    if (!yes && third() === was) { if (lists() !== had) wrong.push("the lists aren't as they were, once one is taken out"); await H[p].flush(); if (lists() !== had) wrong.push("the lists aren't as they were, once one is taken out and it's written"); }
  };
  const steps = 40 + d(40);
  const last = [], first = (p, x, t, how) => { const top = H[p].all()[0]; if (top?.to !== at(x) || top.at < t) wrong.push(`the last thing opened isn't first, as of then${how}`); };
  const open = async (p, x) => { const t = now(); last[p] = x; H[p].saw({ kind: "file", to: at(x), title: `thing-${x}.md` }); visits.push({ x, knew: new Set(heard[p]) }); if (parting) { first(p, x, t, ""); if (d(2)) { await H[p].flush(); first(p, x, t, " once it's written"); } } };
  for (let i = 0; i < steps; i++) {
    const p = d(4), x = d(THINGS), what = d(parting ? 19 : 17); clock.ahead += parting ? 1000 : d(3) * 1000; said.push([p, x, what]);
    if (what < 4) await open(p, x);
    else if (what < 6) await H[p].flush();
    else if (what === 6 || what === 7) { const n = removals.length; removals.push({ x: what === 6 && d(2) ? undefined : x }); const r = removals[n].x === undefined ? H[p].clear() : H[p].remove(at(x)); heard[p].add(n); await r; wrote(p); }
    else if (what < 10) await M[p].set({ kind: "file", to: at(x), title: `thing-${x}.md`, lines: `words ${i}` });
    else if (what === 10) await M[p].remove(at(x));
    else if (what === 11) { const m = M[p].all().find((m) => m.to === at(x)); if (m) await M[p].move(m.to, { ...m, to: at(d(THINGS)) }); }
    else if (what === 12) await O[p].set(PJ, ["a", "b", "c"].slice(d(3)));
    else if (what < 16) { await meet(p, d(2)); wrote(p); }
    else if (what === 16) { if (p % 3 === 0) await hear(p); }
    else { await part(p, d(3), what === 18); if (last[p] !== undefined) await open(p, last[p]); }
  }
  const ids = (l) => l.map((c) => c.ids().join()), all = [...P.map((p) => p.copy), ...G], round = async () => { for (const h of H) if (h.waits()) await h.flush(); for (const g of [0, 1]) for (const p of [0, 1, 2, 3]) { await meet(p, g); await P[0].copy.heard([], true); await P[3].copy.heard([], true); } };
  if (parting) for (let i = 0; i < 2; i++) { await round(); await round(); for (const a of P) for (const b of P) if (a.copy.key !== b.copy.key) await a.copy.vouch(b.copy.key, true); }
  let rounds = 0; for (let was; rounds < 15 && was !== ids(all).join("|"); rounds++) { was = ids(all).join("|"); await round(); }
  const should = [...new Set(visits.filter((v) => removals.every((r, n) => (r.x !== undefined && r.x !== v.x) || v.knew.has(n))).map((v) => v.x))].sort().join();
  const list = (h) => JSON.stringify(h.all().map((x) => [x.to, x.device, x.at])), shown = (h) => [...new Set(h.all().map((x) => Number(/-(\d)/.exec(x.to)[1])))].sort().join();
  if (rounds >= 15 || H.some((h) => h.waits())) wrong.push("not at rest");
  if (new Set(ids(all)).size !== 1) wrong.push("not the same records");
  if (new Set(H.map(list)).size !== 1 || new Set(M.map((m) => JSON.stringify(m.all()))).size !== 1 || new Set(O.map((o) => JSON.stringify([...o.all()]))).size !== 1) wrong.push("not the same lists");
  if (!parting && shown(H[0]) !== should) wrong.push(`the history shows ${shown(H[0])}, and should ${should}`);
  // (and nothing that isn't shown is in a record of any copy)
  const kept = (c, kind) => JSON.stringify([...c.all()].filter((k) => k.rec.kind === kind).map((k) => k.rec.data)), there = (s) => new Set([...s.matchAll(/thing-(\d)/g)].map((m) => Number(m[1])));
  for (const c of all) { if (!parting && [...there(kept(c, "seen"))].sort().join() !== should) wrong.push("a visit that was taken out is in a record"); if ([...there(kept(c, "mark"))].some((x) => !M[0].all().some((m) => m.to.includes(`thing-${x}`) || m.title === `thing-${x}.md`))) wrong.push("a bookmark that was taken off is in a record"); }
  await H[d(3)].clear(); for (const m of M[1].all()) await M[1].remove(m.to);
  for (let i = 0; i < 3; i++) await round();
  if (all.some((c) => /thing-|words/.test(JSON.stringify(recs(c)))) || P.some((p) => /thing-|words/.test(JSON.stringify([...p.db.rows.values()])))) wrong.push("something is left once all was cleared");
  for (const h of H) h.stop(); for (const p of P) p.copy.stop(); for (const g of G) g.stop();
  return wrong.length ? { seed, wrong: [...new Set(wrong)], ...(process.argv[3] ? { said } : {}) } : null;
}
/** One of three browsers is taken out by the first, and the third hears of it late: the one that is out goes on writing, and gives
 *  the third what it writes, till that hears. Each opens and bookmarks things of its own, sorts lists, and moves others' bookmarks.
 *  `all`: with all that it added. */
async function out(seed, all) {
  const recs = (c) => [...c.all()].map((k) => k.rec);
  const d = dice(seed), P = await Promise.all([0, 1, 2].map(() => browser())), H = P.map((p, i) => openHistory(p.copy, { name: "ABC"[i], now })), M = P.map((p) => openMarks(p.copy, now)), O = P.map((p) => openOrders(p.copy)), wrong = [];
  for (const a of P) for (const b of P) if (a !== b) await a.copy.vouch(b.copy.key, true);
  const give = async (a, b) => void (await P[b].copy.add(recs(P[a].copy), "elsewhere")), file = (n) => ({ kind: "file", to: `lite:~/${n}.md`, title: n }), pj = (n) => `pj-${n.padEnd(16, "a")}`; let n = 0;
  const marks = [[], [], []], seen = [[], [], []], step = async (i) => {
    const what = d(6), name = `${"abc"[i]}${++n}`; clock.ahead += d(50) * 1000;
    if (what < 2) { await M[i].set(file(name)); marks[i].push(name); }
    else if (what < 4) { H[i].saw(file(name)); await H[i].flush(); seen[i].push(name); }
    else if (what === 4) { const l = M[i].all(); if (l.length) { const m = l[d(l.length)]; await M[i].move(m.to, { ...m, to: `lite:~/${m.title}-${n}.md` }); } }
    else await O[i].set(pj("abc"[i] + "bcd"[d(3)]), [name, "x"]);
  };
  for (let k = 0; k < 12; k++) { await step(d(3)); if (d(2)) { const a = d(3), b = (a + 1 + d(2)) % 3; await give(a, b); } }
  const titles = (l) => [...new Set(l.map((x) => x.title))].sort().join(), lists = (x) => JSON.stringify([titles(x.M.all()), x.H.all().map((v) => v.title).sort(), [...x.O.all()].sort().map(([k, o]) => [k, o.ids])]), at = (i) => ({ M: M[i], H: H[i], O: O[i] });
  const known = [marks[1].filter((t) => titles(M[0].all()).split(",").includes(t)), seen[1].filter((t) => H[0].all().some((v) => v.title === t))], was = lists(at(0));
  await P[0].copy.vouch(P[1].copy.key, false, all);
  if (!all && lists(at(0)) !== was) wrong.push("a list isn't as it was");
  for (let k = 0; k < 10; k++) { const i = d(2) ? 1 : d(3); await step(i); if (d(2)) await (d(2) ? give(1, 2) : give(1, 0)); }
  for (let k = 0; k < 4; k++) { await give(0, 2); await give(2, 0); await give(1, 2); await give(1, 0); for (const i of [0, 2]) if (H[i].waits()) await H[i].flush(); }
  const D = await browser(), L = { M: openMarks(D.copy, now), H: openHistory(D.copy, { name: "D", now }), O: openOrders(D.copy) }; await D.copy.vouch(P[2].copy.key, true); await D.copy.add([...recs(P[1].copy), ...recs(P[2].copy)], "elsewhere"); for (let k = 0; L.H.waits() && k < 3; k++) await L.H.flush();
  if (new Set([at(0), at(2), L].map(lists)).size !== 1) wrong.push("not the same lists");
  const m = titles(M[0].all()).split(","), h = H[0].all().map((v) => v.title);
  if ([0, 2].some((i) => marks[i].some((t) => !m.includes(t)) || seen[i].some((t) => !h.includes(t)))) wrong.push("what another browser added is missing");
  if (!all && (known[0].some((t) => !m.includes(t)) || known[1].some((t) => !h.includes(t)))) wrong.push("what it had added is missing");
  if (all && (m.some((t) => t.startsWith("b")) || h.some((t) => t.startsWith("b")) || [P[0], P[2], D].some((p) => /"b\d+"/.test(JSON.stringify([...p.copy.all()].filter((k) => k.person && ["mark", "seen"].includes(k.rec.kind)).map((k) => k.rec.data)))))) wrong.push("what it added is there still");
  const ids = () => [P[0], P[2]].map((p) => p.copy.ids().join()).join("|"), rest = ids(); for (let k = 0; k < 2; k++) { await give(0, 2); await give(2, 0); } if (ids() !== rest || H[0].waits() || H[2].waits()) wrong.push("not at rest");
  for (const x of [...H, L.H]) x.stop(); for (const p of [...P, D]) p.copy.stop();
  return wrong.length ? { seed, all, wrong } : null;
}
const taken = [];
for (let i = 0; i < RUNS; i++) for (const all of [false, true]) { const r = await out(FIRST + i, all); if (r) taken.push(r); }
ok(!taken.length, `…and ${RUNS} in which one is taken out, with what it added and without, writes on, and another hears of it late: the same lists everywhere, and nothing missing that another one added`, [taken.length, taken.slice(0, 8)]);
const bad = [], parted = [];
for (let i = 0; i < RUNS; i++) { const r = await run(FIRST + i), q = await run(FIRST + i, true); if (r) bad.push(r); if (q) parted.push(q); }
ok(!bad.length, `${RUNS} random runs of three browsers, one with two tabs, and two hosts: at rest, all the same, what's shown is right, and nothing is left of what was cleared or taken off`, [bad.length, bad.slice(0, 6)]);
ok(!parted.length, `…and as many in which browsers are taken out and let in again: the last thing opened is first, as of then, and in the end all the same, at rest, and nothing left of what was cleared`, [parted.length, parted.slice(0, 6)]);
done();
