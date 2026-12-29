// The person's bookmarks in the page's copy (web/agents/global/marks.ts), without a browser: one set
// and taken off, its words short and with no key in them, the newest first, the same thing from two of their browsers one
// bookmark, one put back where it was, and none that a host or a browser they don't know says is theirs.
//   bun web/agents/test-marks.mjs
// ci: checks.1 order=97 runner=bun
import { join } from "node:path";
import { check, tempHome } from "../../host/test/kit.mjs";
import { marksIn } from "../../host/src/global/marks.ts";
import { openGlobal } from "../../host/src/global/store.ts";
import { openHistory } from "./global/history.ts";
import { openMarks } from "./global/marks.ts";
import { openOrders } from "./global/orders.ts";
import { openProjects } from "./global/projects.ts";
import { browser, clock, host, pair, settle, signer, tabsOf } from "./test-global-kit.mjs";

const { ok, done } = check("marks");
const TO = "message:aaaaaaaaaaaaaaaa/m1", thing = (o = {}) => ({ kind: "message", to: TO, title: "Partial sums", lines: "It only gets narrower.", where: "Claude · lite", ...o });
const A = await browser(), M = openMarks(A.copy, () => Date.now() + clock.ahead);

{
  ok(!M.has(TO) && M.all().length === 0, "none at first");
  const r = await M.set(thing());
  const [m] = M.all();
  ok("id" in r && M.has(TO) && m.to === TO && m.lines === "It only gets narrower." && Math.abs(m.at - Date.now()) < 5000, "one set is there, with its words and when", [r, m]);
  clock.ahead += 60_000;
  await M.set({ kind: "chat", to: "bbbbbbbbbbbbbbbb", title: "Relay tests" });
  ok(M.all().map((x) => x.kind).join() === "chat,message", "the newest first", M.all());
  await M.set(thing());
  ok(M.all().map((x) => x.kind).join() === "chat,message" && A.copy.of(M.idOf(TO)).length === 1, "set twice is set once, where it was", M.all());
}
{
  const was = M.all().find((x) => x.to === TO);
  await M.remove(TO);
  const rec = A.copy.of(M.idOf(TO))[0].rec.data;
  ok(!M.has(TO) && M.all().length === 1 && rec.gone === true && !JSON.stringify(rec).includes("narrower"), "taken off, its words go too", rec);
  clock.ahead += 60_000;
  await M.set(was);
  ok(M.all().map((x) => x.kind).join() === "chat,message" && M.has(TO), "put back, it's where it was", M.all());
  ok("id" in (await M.remove("message:never/there")) && A.copy.of(M.idOf("message:never/there")).length === 0, "taking off what isn't one writes nothing");
}
{
  const was = M.all().find((x) => x.to === TO), to = "lite:~/new.md";
  await M.set({ kind: "file", to: "lite:~/old.md", title: "old.md", lines: "one" }); const old = M.all()[0];
  clock.ahead += 60_000;
  await M.move("lite:~/old.md", { ...old, to, title: "new.md" });
  const n = M.all().find((x) => x.to === to);
  ok(!M.has("lite:~/old.md") && n.title === "new.md" && n.lines === "one" && n.at === old.at && !!was, "a file renamed: its bookmark is the new name's, as old as it was", n);
  await M.remove(to); await M.move("lite:~/old.md", { ...old, to });
  ok(!M.has(to), "one that isn't bookmarked any more is moved nowhere");
}
{
  const key = "ghp_" + "a1B2c3D4e5".repeat(4), long = `the token is ${key}\u0000 and\r\n\r\n\r\n\r\nmore ${"word ".repeat(500)}`;
  const r = await M.set(thing({ to: "message:aaaaaaaaaaaaaaaa/m2", title: `A ${key}\nB ${"t".repeat(300)}`, lines: long, where: "w".repeat(400) })), m = M.all()[0];
  ok("id" in r && !JSON.stringify(m).includes("ghp_") && m.lines.includes("[key]") && m.lines.length <= 600 && m.title.length <= 200 && !m.title.includes("\n") && m.where.length <= 300, "a key in its words is masked, and they're cut", [r, m]);
  ok(m.lines.includes("\n\nmore") && !m.lines.includes("\n\n\n"), "its lines stay lines, without the empty ones", m.lines.slice(0, 80));
  const e = await M.set(thing({ to: "message:aaaaaaaaaaaaaaaa/m3", lines: `${"x ".repeat(295)}😀😀😀😀😀😀😀😀😀😀😀` })), w = M.all()[0].lines;
  ok("id" in e && w.isWellFormed(), "cut between two characters, never in one", w.slice(-8));
  ok("why" in (await M.set(thing({ to: "x".repeat(9001) }))), "what can't be kept says why");
}
{
  const H = host(tempHome(), "one"), L = await pair(H), B = await browser(), N = openMarks(B.copy), L2 = await pair(H);
  A.carry.met(L); await settle(A, L); B.carry.met(L2); await settle(B, L2);
  ok(N.all().length === 0, "a browser that isn't known to be theirs: its bookmarks aren't shown as theirs", N.all());
  await B.copy.vouch(A.copy.key, true); await A.copy.vouch(B.copy.key, true);
  ok(N.has(TO) && N.all().length === M.all().length, "known to be: they're here", N.all().length);
  await N.remove(TO); await settle(B, L2); await settle(A, L);
  ok(!M.has(TO), "taken off in one browser, it's off in the other");
  ok(![...A.copy.all(), ...B.copy.all(), ...H.global.all()].some((k) => k.rec.of === M.idOf(TO) && JSON.stringify(k.rec.data).includes("narrower")), "…and its words are in neither, nor on the host");
  await Promise.all([M.set(thing()), N.set(thing())]);
  await settle(B, L2); await settle(A, L);
  ok(M.all().filter((x) => x.to === TO).length === 1 && N.all().filter((x) => x.to === TO).length === 1, "set in both at once, it's one");
  await M.remove(TO); await settle(A, L); await settle(B, L2);
  ok(!M.has(TO) && !N.has(TO), "…and taken off once, it's off in both");
  // (a cell's, bookmarked while its notebook couldn't be read, taken off in one while the other, apart, finds out that it
  //  keeps ids: off in both, whichever came last and however much else was written)
  for (const last of ["found out", "taken off"]) {
    const cell = (of) => `cell:c1 lite:~/${of} ${last}.ipynb`, there = (X, to) => X.all().find((x) => x.to === to);
    for (const of of ["off", "kept"]) await M.set({ kind: "cell", to: cell(of), title: "nb", lines: "a = 1", nth: 0, unsure: true });
    await settle(A, L); await settle(B, L2);
    const both = N.has(cell("off")) && there(N, cell("kept"))?.unsure === true, take = async () => { await M.remove(cell("off")); };
    if (last === "found out") await take();
    for (let i = 0; i < 3; i++) await N.set({ kind: "file", to: `lite:~/other ${last} ${i}.md`, title: "other" });
    for (const of of ["off", "kept"]) await N.sure(cell(of), true);
    const known = there(N, cell("kept"));
    if (last === "taken off") await take();
    await settle(B, L2); await settle(A, L); await settle(B, L2);
    ok(both && known.unsure === undefined && known.nth === undefined && known.lines === "a = 1" && [M, N].every((X) => !X.has(cell("off")) && there(X, cell("kept"))?.unsure === undefined && there(X, cell("kept")).nth === undefined), `a cell's taken off in one browser while another finds out about its notebook (${last} last): off in both, and one that wasn't is known in both`, [known, M.all().filter((x) => x.kind === "cell"), N.all().filter((x) => x.kind === "cell")]);
  }
  A.copy.stop(); B.copy.stop(); await H.stop();
}

// ---- a file renamed to where another's bookmark still is
{
  const P = await browser(), M = openMarks(P.copy);
  await M.set({ kind: "file", to: "lite:~/backups.md", title: "backups.md", lines: "the old text", where: "lite:~" });
  await M.set({ kind: "file", to: "lite:~/current.md", title: "current.md", lines: "the current text", where: "lite:~" });
  const cur = M.all().find((x) => x.title === "current.md"); await M.move(cur.to, { ...cur, to: "lite:~/backups.md", title: "backups.md" });
  const at = M.all().find((x) => x.to === "lite:~/backups.md"), old = M.all().find((x) => x.lines === "the old text");
  ok(at?.lines === "the current text" && old && old.to !== at.to && old.to.endsWith("lite:~/backups.md") && M.all().length === 2, "renamed to where a deleted file's bookmark is: each keeps its own words, and the address is the renamed one's", M.all());
  P.copy.stop();
}
// ---- taken off, put back and taken off while another browser was away: none of its words are left there
{
  const S = await signer(), db1 = (await browser()).db, P = await browser({ db: db1, key: S }), M = openMarks(P.copy), Q = await browser(), N = openMarks(Q.copy);
  await P.copy.vouch(Q.copy.key, true); await Q.copy.vouch(P.copy.key, true);
  await M.set(thing()); const give = (a, b) => b.copy.add([...a.copy.all()].map((k) => k.rec), "elsewhere");
  await give(P, Q); const m = N.all()[0]; await N.remove(TO); await N.set(m); await N.remove(TO);
  await give(Q, P); await P.copy.clear(); await give(P, Q);
  const left = [P, Q].map((b) => [...b.copy.all()].filter((k) => JSON.stringify(k.rec.data).includes("narrower")).length);
  ok(!M.has(TO) && !N.has(TO) && left.join() === "0,0" && P.copy.of(M.idOf(TO)).length === 1, "removed, undone and removed while it was away: its words are on neither", left);
  P.copy.stop(); Q.copy.stop();
}
{
  const P = await browser(), M = openMarks(P.copy), r = await M.set({ kind: "file", to: "lite:/Annual  Report.txt", title: "Annual  Report.txt" }), k = await M.set({ kind: "file", to: `lite:/ghp_${"a1B2c3D4e5".repeat(4)}.md`, title: "k" });
  ok("id" in r && M.has("lite:/Annual  Report.txt") && "why" in k, "a name with two spaces is kept; an address with a key in it isn't, and says why", [r, k]);
  P.copy.stop();
}
// ---- taken off: its address goes too
{
  const P = await browser(), M = openMarks(P.copy), to = "lite:~/a private name.md";
  await M.set({ kind: "file", to, title: "x" }); await M.remove(to);
  await M.set({ kind: "file", to, title: "x" }); await M.move(to, { ...M.all()[0], to: "lite:~/new.md" });
  ok(!M.has(to) && !JSON.stringify([...P.copy.all()]).includes("private") && P.copy.of(M.idOf(to)).length === 1, "taken off, or moved: where it was is in no record", [...P.copy.all()].map((k) => k.rec.data));
  P.copy.stop();
}
// ---- renamed to a very long address that is bookmarked
{
  const P = await browser(), M = openMarks(P.copy);
  for (const [i, end] of ["a.md", "\u{1F600}.md"].entries()) {
    const to = `lite:/${"\u{1F600}/d".repeat(1100)}`.slice(0, 4194 - end.length) + end, from = `lite:~/now${i}.md`;
    await M.set({ kind: "file", to, title: "there", lines: `the old text ${i}` }); await M.set({ kind: "file", to: from, title: "now", lines: `the new text ${i}` });
    const r = await M.move(from, { ...M.all().find((x) => x.to === from), to }), l = M.all();
    ok("id" in r && l.find((x) => x.to === to)?.lines === `the new text ${i}` && l.find((x) => x.lines === `the old text ${i}`)?.to.isWellFormed(), "renamed to an address of 4,194 characters that has a bookmark: both keep their words", [r, l.map((x) => [x.to.length, x.lines])]);
  }
  P.copy.stop();
}
// ---- one that says nothing any more is kept nowhere
{
  const T = tabsOf(), A = await T.open(), B = await T.open(), X = openMarks(A.copy), Y = openMarks(B.copy), stored = () => [...A.db.rows.values()].filter((r) => r.rec.kind === "mark").length;
  await Promise.all([X.set(thing({ lines: "words one" })), Y.set(thing({ lines: "words two" }))]); await T.heard();
  ok(A.copy.of(X.idOf(TO)).length === 1 && B.copy.of(X.idOf(TO)).length === 1 && stored() === 1 && X.all()[0].lines === Y.all()[0].lines, "bookmarked in two tabs at once: one is kept, in both and in what is stored", [A.copy.of(X.idOf(TO)).length, B.copy.of(X.idOf(TO)).length, stored()]);
  T.shut(B); T.shut(A);
  const P = await browser(), M = openMarks(P.copy), Q = await browser(), N = openMarks(Q.copy);
  await M.set(thing()); await Q.copy.vouch(P.copy.key, true); const give = (a, b) => b.copy.add([...a.copy.all()].filter((k) => k.rec.kind === "mark").map((k) => k.rec), "elsewhere");
  await give(P, Q); await N.remove(TO); await give(Q, P); const before = M.has(TO);
  await P.copy.vouch(Q.copy.key, true); const words = JSON.stringify([...P.copy.all(), ...P.db.rows.values()]).includes("narrower"), after = M.has(TO); await P.copy.vouch(Q.copy.key, false);
  ok(before && !after && !words && !M.has(TO), "taken off in a browser that is known to be theirs only later: its words go then, and don't come back", { before, after, words, back: M.has(TO) });
  P.copy.stop(); Q.copy.stop();
}
// ---- a browser is taken out: what it wrote while it was the person's stays, as it was, and says so. What it writes after that
//      counts for nothing, also where that comes along with the word that it's out, before anything is written anew
for (const kind of ["bookmarks", "orders", "projects", "history"]) {
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, PJ = `pj-${"a".repeat(16)}`, P2 = `pj-${"b".repeat(16)}`, now = () => Date.now() + clock.ahead;
  const at = (n) => `lite:~/${n}.md`, file = (n) => ({ kind: "file", to: at(n), title: n }), W = l.map((b, i) => ({ M: openMarks(b.copy, now), O: openOrders(b.copy), P: openProjects(b.copy), H: openHistory(b.copy, { name: "ABC"[i], now }) }));
  for (const x of l) for (const y of l) if (x !== y) await x.copy.vouch(y.copy.key, true);
  const recs = (x) => [...x.copy.all()].map((k) => k.rec), give = (x, y) => y.copy.add(recs(x), "elsewhere"), all = async () => { for (const x of l) for (const y of l) if (x !== y) await give(x, y); clock.ahead += 1000; };
  const does = {
    bookmarks: { a: async () => { await W[0].M.set(file("a1")); await W[0].M.set(file("a2")); }, b: async () => { await W[1].M.set(file("b1")); await W[1].M.move(at("a2"), { ...W[1].M.all().find((x) => x.title === "a2"), to: at("a9") }); }, late: async () => { await W[1].M.remove(at("b1")); await W[1].M.remove(at("a9")); await W[1].M.set(file("b2")); }, list: (w) => w.M.all().map((x) => `${x.title}${x.out ? " out" : ""}`).sort().join(), was: "a1,a2,b1", want: "a1,a2 out,b1 out" },
    orders: { a: () => W[0].O.set(PJ, ["x", "y"]), b: async () => { await W[1].O.set(PJ, ["y", "x"]); await W[1].O.set(P2, ["z"]); }, late: async () => { await W[1].O.set(PJ, []); await W[1].O.set(P2, ["q"]); }, list: (w) => [...w.O.all()].map(([k, o]) => `${k[3]} ${o.ids.join("")}`).sort().join(), was: "a yx,b z", want: "a yx,b z" },
    projects: { a: () => W[0].P.create("Relay"), b: async () => { await W[1].P.create("Docs"); await W[1].P.rename([...W[1].P.all().values()].find((p) => p.name === "Relay").id, "Relay 2"); }, late: async () => { for (const p of W[1].P.all().values()) await W[1].P.remove(p.id); }, list: (w) => [...w.P.all().values()].filter((p) => !p.gone).map((p) => p.name).sort().join(), was: "Docs,Relay 2", want: "Docs,Relay 2" },
    history: { a: async () => { for (const n of ["a1", "a2", "a3"]) W[0].H.saw(file(n)); await W[0].H.flush(); }, b: async () => { W[1].H.saw(file("b1")); await W[1].H.remove(at("a2")); }, late: async () => { W[1].H.saw(file("b2")); await W[1].H.remove(at("a3")); await W[1].H.clear(); }, list: (w) => w.H.all().map((x) => `${x.title}${x.out ? " out" : ""}`).sort().join(), was: "a1,a3,b1", want: "a1,a3,b1 out" },
  }[kind];
  await does.a(); await all(); await does.b(); await all(); const was = W.map(does.list);
  // (C hears the word and what came after it in one call; A had it first; and D is a browser that never knew B)
  await A.copy.vouch(B.copy.key, false); const one = does.list(W[0]); await does.late(); const late = recs(B);
  await A.copy.add(late, "elsewhere"); await C.copy.add([...late, ...recs(A).filter((r) => r.kind === "browser")], "elsewhere"); const two = [does.list(W[0]), does.list(W[2])];
  const D = await browser(), V = { M: openMarks(D.copy, now), O: openOrders(D.copy), P: openProjects(D.copy), H: openHistory(D.copy, { name: "D", now }) }; await D.copy.vouch(C.copy.key, true); await D.copy.vouch(A.copy.key, true); await D.copy.add([...late, ...recs(C)], "elsewhere");
  const said = [one, ...two, does.list(V)];
  // (…and let in again, nothing is there twice)
  await A.copy.vouch(B.copy.key, true); const twice = does.list(W[0]).replaceAll(" out", "").split(",");
  ok(was.every((x) => x === does.was) && said.every((x) => x === does.want) && new Set(twice).size === twice.length, `a browser is taken out: ${kind} stay as they are, here, where it's heard late, and in a browser that comes later; and what it writes after that counts for nothing`, [was, said, twice]);
  for (const w of [...W, V]) w.H.stop(); for (const x of [...l, D]) x.copy.stop();
}
// ---- a host has the same: what counted there isn't replaced by what a browser that was taken out writes after that
{
  const [A, B] = [await browser(), await browser()], G = openGlobal({ dir: join(tempHome(), "global"), macKey: new Uint8Array(32).fill(7), signers: () => [A.key.key], now: () => Date.now() }), M = openMarks(B.copy), O = openOrders(B.copy), PJ = `pj-${"a".repeat(16)}`;
  const recs = (x) => [...x.copy.all()].map((k) => k.rec), its = () => marksIn(G.all(), Date.now()).map((m) => m.title).join() + " " + [...G.all()].filter((k) => k.rec.kind === "order" && k.person).map((k) => k.rec.data.ids.join("")).join();
  await A.copy.vouch(B.copy.key, true); await M.set(thing()); await O.set(PJ, ["x", "y"]); G.add(recs(A), "page"); G.add(recs(B), "page"); const was = its();
  await A.copy.vouch(B.copy.key, false); G.add(recs(A), "page"); await M.remove(TO); await O.set(PJ, ["y"]); G.add(recs(B), "page");
  ok(was === "Partial sums xy" && its() === was, "a browser is taken out: a host keeps its bookmarks and orders as they were then", [was, its()]);
  G.stop(); A.copy.stop(); B.copy.stop();
}
// ---- taken out with all it added: that goes everywhere, also what a browser added that only this one let in. What others added stays,
//      also where the one that is out changed it last; and what was removed in it stays removed
{
  const l = [await browser(), await browser(), await browser(), await browser()], [A, B, C, E] = l, now = () => Date.now() + clock.ahead, M = l.map((b) => openMarks(b.copy, now)), H = l.map((b, i) => openHistory(b.copy, { name: "ABCE"[i], now }));
  const at = (n) => `lite:~/${n}.md`, file = (n) => ({ kind: "file", to: at(n), title: n }), recs = (x) => [...x.copy.all()].map((k) => k.rec), all = async (who) => { for (let k = 0; k < 3; k++) { for (const x of who) for (const y of who) if (x !== y) await y.copy.add(recs(x), "elsewhere"); for (const h of H) if (h.waits()) await h.flush(); clock.ahead += 1000; } };
  for (const x of [A, B, C]) for (const y of [A, B, C]) if (x !== y) await x.copy.vouch(y.copy.key, true);
  await B.copy.vouch(E.copy.key, true); await E.copy.vouch(B.copy.key, true);
  for (const [i, n] of ["a", "b", "c", "e"].entries()) { await M[i].set(file(`${n}1`)); await M[i].set(file(`${n}2`)); H[i].saw(file(`${n}1`)); H[i].saw(file(`${n}2`)); await H[i].flush(); }
  await all(l); await M[1].move(at("a2"), { ...M[1].all().find((x) => x.title === "a2"), to: at("a9") }); await H[1].remove(at("c2")); await all(l);
  const list = (i) => `${M[i].all().map((x) => x.title + (x.out ? " out" : "")).sort().join()} | ${H[i].all().map((x) => x.title).sort().join()}`, was = [0, 2].map(list);
  await A.copy.vouch(B.copy.key, false, true); const one = list(0); await all([A, C]); const two = [0, 2].map(list);
  await C.copy.add([...recs(B), ...recs(E)], "elsewhere"); await all([A, C]); const three = [0, 2].map(list), all1 = "a1,a2,b1,b2,c1,c2,e1,e2 | a1,a2,b1,b2,c1,e1,e2", want = "a1,a2 out,c1,c2 | a1,a2,c1";
  ok(was.every((x) => x === all1) && [one, ...two, ...three].every((x) => x === want), "a browser is taken out with all it added: that's gone here and where it's heard late, with what one added that only it had let in; what others added stays", [was, one, two, three]);
  for (const h of H) h.stop(); for (const x of l) x.copy.stop();
}
// ---- a browser's key that looks like a credential by chance (one in some thousands does) is no reason to refuse what it added
{
  const K = "BL2xRdLq-kanuA_uOmZtIYNFnlZTNZDHqYC3dXA8_sk-ZcpXevg1lqr_HAx6OLtS1jafOiw2UuF0DV0uh3z2YpY", [A, B] = [await browser(), await browser()], M = openMarks(B.copy), at = Date.now(); await B.copy.vouch(A.copy.key, true);
  const words = "sk-ant-api03-" + "aB3dE6gH9k".repeat(9), it = (x) => ({ kind: "file", to: `lite:~/${x}.md`, title: x, at });
  const l = [["mark", M.idOf("lite:~/a.md"), { ...it("a"), added: K, last: K }], ["order", `or-pj-${"a".repeat(16)}`, { ids: ["x"], added: K, last: K }], ["seen", `sn-${"a".repeat(16)}-2026w53-1`, { device: { id: "a".repeat(16), name: "A", key: K }, items: [it("s")] }], ["mark", M.idOf("lite:~/k.md"), { ...it("k"), title: words }]];
  for (const [kind, of, data] of l) await A.copy.make(kind, of, data, "person");
  const r = await B.copy.add([...A.copy.all()].map((k) => k.rec), "elsewhere");
  ok(r.took.length === 3 && r.refused.length === 1 && /credential/.test(r.refused[0].why) && M.all().map((m) => m.title).join() === "a", "a browser's key that looks like a credential by chance: what it added is taken all the same, and one in the words isn't", r);
  A.copy.stop(); B.copy.stop();
}
// ---- a browser is taken out while another one is away that has only an older word of it, and has written much since: that one
//      says the older word again as it hears of it, and the newer one counts all the same, in every order they come
for (const how of ["words first", "all at once", "one by one"]) {
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, PJ = `pj-${"a".repeat(16)}`, W = l.map((b) => ({ M: openMarks(b.copy), O: openOrders(b.copy), P: openProjects(b.copy) })), it = (n) => ({ kind: "file", to: `lite:~/${n}.md`, title: n });
  const recs = (x) => [...x.copy.all()].map((k) => k.rec), give = async (x, y, is = () => true) => void (await y.copy.add(recs(x).filter(is), "elsewhere")), list = (w) => `${w.M.all().map((m) => m.title + (m.lines ?? "")).filter((t) => t[0] !== "n").sort()} ${w.O.all().get(PJ)?.ids} ${[...w.P.all().values()].map((p) => p.name)}`;
  for (const x of l) for (const y of l) if (x !== y) await x.copy.vouch(y.copy.key, true); for (const x of l) for (const y of l) if (x !== y) await give(x, y);
  await W[1].M.set(it("off")); await W[1].M.set(it("back")); await W[1].M.remove(it("back").to); await W[1].O.set(PJ, ["x", "y"]); const p = await W[1].P.create("Old"); await give(B, A); await give(B, C);
  await W[1].M.remove(it("off").to); await W[1].M.set({ ...it("back"), lines: "new" }); await W[1].O.set(PJ, ["y", "x"]); await W[1].P.rename(p.id, "New"); await give(B, A);
  for (let i = 0; i < 10; i++) await W[2].M.set(it(`n${i}`)); const was = list(W[0]); await A.copy.vouch(B.copy.key, false);
  if (how === "one by one") for (const r of recs(A).sort((a, b) => Number(b.kind === "browser") - Number(a.kind === "browser"))) await C.copy.add([r], "elsewhere"); else { if (how === "words first") await give(A, C, (r) => r.kind === "browser"); await give(A, C); }
  for (let i = 0; i < 3; i++) { await give(C, A); await give(A, C); } const D = await browser(), V = { M: openMarks(D.copy), O: openOrders(D.copy), P: openProjects(D.copy) }; await D.copy.vouch(C.copy.key, true); await D.copy.vouch(A.copy.key, true); await give(C, D);
  const said = [W[0], W[2], V].map(list); await W[2].M.set(it("off")); await W[2].O.set(PJ, ["z"]); await W[2].P.rename(p.id, "Newer"); await give(C, A); const then = list(W[0]), ids = A.copy.ids().join(); await give(A, C); await give(C, A);
  ok(was === "backnew y,x New" && said.every((x) => x === was) && then === "backnew,off z Newer" && list(W[2]) === then && A.copy.ids().join() === ids, `a browser is taken out while another is away with older words of it (${how}): the newest counts everywhere, and what's changed after that too`, [was, said, then, list(W[2])]);
  for (const x of [...l, D]) x.copy.stop();
}
// ---- …and those that only it let in go also where they let in one another; one that a browser of the person's let in too stays, and
//      whom that one let in
for (const other of [false, true]) {
  const l = [await browser(), await browser(), await browser(), await browser(), await browser()], [A, B, C, D, E] = l, M = l.map((b) => openMarks(b.copy)), recs = (x) => [...x.copy.all()].map((k) => k.rec), all = async (who = l) => { for (let k = 0; k < 3; k++) for (const x of who) for (const y of who) if (x !== y) await y.copy.add(recs(x), "elsewhere"); };
  for (const [x, y] of [[A, B], [A, C], [B, D], [B, E], [D, E], ...(other ? [[C, D]] : [])]) { await x.copy.vouch(y.copy.key, true); await y.copy.vouch(x.copy.key, true); }
  await all(); for (const [i, n] of ["a", "b", "c", "d", "e"].entries()) await M[i].set({ kind: "file", to: `lite:~/${n}.md`, title: n }); await all();
  const list = (m) => m.all().map((x) => x.title).sort().join(), was = list(M[0]); await A.copy.vouch(B.copy.key, false, true); await all([A, C]); const F = await browser(), N = openMarks(F.copy); await F.copy.vouch(A.copy.key, true); await F.copy.add(recs(C), "elsewhere");
  const said = [M[0], M[2], N].map(list), want = other ? "a,c,d,e" : "a,c";
  ok(was === "a,b,c,d,e" && said.every((x) => x === want), `a browser is taken out with all it added: ${other ? "two it let in, one of which another browser let in too, stay" : "two that only it let in, and that let in one another, go with it"}`, [was, said]);
  for (const x of [...l, F]) x.copy.stop();
}
// ---- a browser's word that another one is out, and this one's storage fails as it comes, or is said here: it isn't taken half.
//      Once it's there, what the one that's out writes counts for nothing, also when the page is opened again
for (const how of ["said here", "said in another browser"]) for (const what of ["mark", "put"]) {
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, M = l.map((b) => openMarks(b.copy)), it = (n) => ({ kind: "file", to: `lite:~/${n}.md`, title: n }), recs = (x) => [...x.copy.all()].map((k) => k.rec);
  for (const x of l) for (const y of l) if (x !== y) await x.copy.vouch(y.copy.key, true);
  const was1 = A.db[what], full = async () => { throw new Error("full"); };
  // (what it wrote couldn't be marked as it came: that's done before the word)
  if (what === "mark") A.db.mark = full;
  await M[1].set(it("b1")); await A.copy.add([...recs(C), ...recs(B)], "elsewhere");
  if (how !== "said here") await C.copy.vouch(B.copy.key, false);
  const word = () => (how === "said here" ? A.copy.vouch(B.copy.key, false) : A.copy.add(recs(C), "elsewhere")).then(() => "", (e) => e.message);
  A.db[what] = full; const no = await word(), half = A.copy.theirs(B.copy.key); A.db[what] = was1; const yes = await word();
  await M[1].set(it("b2")); await A.copy.add(recs(B), "elsewhere"); A.copy.stop(); const Z = await browser({ db: A.db, key: A.key }), N = openMarks(Z.copy);
  const was = Z.copy.theirs(B.copy.key); await word().catch(() => {}); if (was) await Z.copy.vouch(B.copy.key, false);
  ok(no === "full" && half && !yes && !was && N.all().map((m) => m.title).join() === "b1", `a browser is out, ${how}, and the storage (${what}) fails at that moment: not taken half, and once it's there it's kept`, [no, half, yes, was, N.all().map((m) => m.title)]);
  for (const x of [...l, Z]) x.copy.stop();
}
// ---- …and the word that one is theirs: where it can't be stored, nothing of that browser's is here; where only the marks on
//      what it had written can't be, the word holds, and all of it stays as the page is opened again
for (const what of ["put", "mark"]) {
  const [A, B] = [await browser(), await browser()], M = openMarks(A.copy), titles = (m) => m.all().map((x) => x.title).join();
  await openMarks(B.copy).set({ kind: "file", to: "lite:~/b1.md", title: "b1" }); await A.copy.add([...B.copy.all()].map((k) => k.rec), "elsewhere");
  const was = A.db[what]; A.db[what] = async () => { throw new Error("full"); }; const no = await A.copy.vouch(B.copy.key, true).then(() => "", (e) => e.message), here = titles(M); A.db[what] = was; A.copy.stop();
  const Z = await browser({ db: A.db, key: A.key }), then = titles(openMarks(Z.copy)); await Z.copy.vouch(B.copy.key, true); await Z.copy.vouch(B.copy.key, false); const last = titles(openMarks(Z.copy));
  ok((what === "put" ? no === "full" && !here && !then : !no && here === "b1" && then === "b1") && last === "b1", `a browser is let in, and ${what === "put" ? "that word can't be stored: nothing of its counts, now or later" : "what it had written can't be marked at that moment: it counts, now and later"}`, [no, here, then, last]);
  for (const x of [A, B, Z]) x.copy.stop();
}
// ---- what came to count only as another browser said so is kept as that before any other word comes
{
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, M = openMarks(B.copy), recs = (x) => [...x.copy.all()].map((k) => k.rec);
  await A.copy.vouch(C.copy.key, true); await M.set({ kind: "file", to: "lite:~/b1.md", title: "b1" }); await A.copy.add(recs(B), "elsewhere");
  await C.copy.vouch(B.copy.key, true); await A.copy.add(recs(C), "elsewhere"); await C.copy.vouch(B.copy.key, false);
  // (the word is stored, and nothing after it)
  const { put } = A.db; let n = 0; A.db.put = (...x) => { if (n++) throw new Error("full"); return put(...x); }; await A.copy.add(recs(C), "elsewhere").catch(() => {}); A.db.put = put; A.copy.stop();
  const Z = await browser({ db: A.db, key: A.key });
  ok(!Z.copy.theirs(B.copy.key) && openMarks(Z.copy).all().map((m) => m.title).join() === "b1", "let in by another browser, and taken out: what it had added stays, also in a page that was closed at once", [Z.copy.theirs(B.copy.key), openMarks(Z.copy).all()]);
  for (const x of [...l, Z]) x.copy.stop();
}
// ---- the words themselves: "with all" goes with a no only; a yes after it ends it; and whom one that is out for itself let in stays
{
  const l = [await browser(), await browser(), await browser(), await browser()], [A, B, C, D] = l, M = l.map((b) => openMarks(b.copy)), recs = (x) => [...x.copy.all()].map((k) => k.rec), list = () => M[0].all().map((m) => m.title).sort().join();
  const all = async () => { for (let k = 0; k < 2; k++) for (const x of l) for (const y of l) if (x !== y) await y.copy.add(recs(x), "elsewhere"); };
  for (const [x, y] of [[A, B], [A, C], [B, D], [C, D]]) { await x.copy.vouch(y.copy.key, true); await y.copy.vouch(x.copy.key, true); }
  await all(); for (const [i, n] of ["a", "b", "c", "d"].entries()) await M[i].set({ kind: "file", to: `lite:~/${n}.md`, title: n }); await all();
  const bad = await A.copy.make("browser", B.copy.key, { mine: true, all: true }, "person").then(() => "", (e) => e.message), said = [list()];
  await A.copy.vouch(C.copy.key, false); said.push(list()); await A.copy.vouch(B.copy.key, false, true); said.push(list());
  await A.copy.vouch(B.copy.key, true); await all(); await M[1].set({ kind: "file", to: "lite:~/new.md", title: "new" }); await all(); said.push(list()); await A.copy.vouch(B.copy.key, false); said.push(list());
  // (what it had added before that is back or not, by which of two equal words wins)
  ok(bad && said.map((x, i) => (i > 2 ? x.replace(",b", "") : x)).join(" ") === "a,b,c,d a,b,c,d a,c,d a,c,d,new a,c,d,new", "taken out with all it added: whom another one that is out let in too stays; let in again and taken out without it, what it added since stays", [bad, said]);
  for (const x of l) x.copy.stop();
}
// ---- a project whose newest name is said again for a browser that is out, while another one that hadn't heard takes it away: it's away
{
  const l = [await browser(), await browser(), await browser()], [A, B, C] = l, P = l.map((b) => openProjects(b.copy)), give = async (x, y) => void (await y.copy.add([...x.copy.all()].map((k) => k.rec), "elsewhere"));
  for (const x of l) for (const y of l) if (x !== y) await x.copy.vouch(y.copy.key, true);
  const p = await P[1].create("Relay"); await P[1].rename(p.id, "Docs"); await give(B, A); await give(B, C);
  await P[2].remove(p.id); await A.copy.vouch(B.copy.key, false); await give(A, C); await give(C, A); await give(A, C);
  const said = [P[0], P[2]].map((x) => [...x.all().values()].filter((q) => !q.gone).map((q) => q.name).join());
  ok(said.join("|") === "|", "a project of a browser that is taken out, removed in another one meanwhile: it stays removed", said);
  for (const x of l) x.copy.stop();
}
done();
