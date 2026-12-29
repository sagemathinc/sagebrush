// ci: web-runner order=531 runner=bun solo
// What was changed elsewhere, put into an open board (web/board/take.ts), as data: nothing either side wrote is lost,
// the person's Undo takes back only their own steps, and the board always opens.  Run with Bun:
//   bun web/board/test-take.mjs
import { carry, takeIn, typedOver } from "./take.ts";
import { carryFields, cleanDoc, formatError, paged, unpaged } from "./doc.ts";
import { canon } from "./merge.ts";
import { editRecords } from "./lossless.ts";
import { recordProblems } from "./edit-state.ts";

const fails = [];
let checks = 0;
const ok = (yes, what, got) => { checks++; if (!yes) fails.push(what + (got === undefined ? "" : "  " + JSON.stringify(got))); };
const copy = (x) => JSON.parse(JSON.stringify(x));
const B = (nodes, edges = [], more = {}) => cleanDoc({ title: "T", nodes, edges, ...more });
const N = (id, text, more = {}) => ({ id, text, ...more });
const all = (d) => { const out = []; const walk = (ns, parent) => { for (const n of ns ?? []) { out.push({ ...n, parent }); walk(n.children, n.id); } }; for (const p of d.pages ?? [d]) walk(p.nodes, ""); return out; };
const at = (d, id) => all(d).find((n) => n.id === id);
const ids = (d) => all(d).map((n) => n.id).sort().join();

// ---- fields of an arrow that this page doesn't know: kept on that arrow, or dropped, never on another
{
  const nodes = [N("a", "one"), N("b", "two")], arrow = (label, more = {}) => ({ from: "a", to: "b", ...(label ? { label } : {}), ...more });
  const waves = (was, now) => carryFields({ title: "T", nodes, edges: was }, B(nodes, now)).edges.map((e) => e.wave ?? "").join();
  ok(waves([arrow("then", { wave: 1 })], [arrow("again")]) === "1", "the one arrow between two items keeps them under another label");
  const two = [arrow("then", { wave: 1 }), arrow("again", { wave: 2, hidden: false })];
  ok(waves(two, [arrow("then"), arrow("again")]) === "1,2", "two arrows as they were keep theirs, hidden: false or not");
  ok(waves(two, [arrow("again"), arrow("again")]) === ",2", "one of two renamed as the other: the other keeps its own, the renamed one hasn't it too");
  ok(waves(two, [arrow("again")]) === "2" && waves(two, [arrow("again"), arrow("then")]) === "2,1", "one deleted, or their order changed: each that looks as it did keeps its own");
  ok(waves(two, [arrow("new")]) === "" && waves(two, [arrow("then"), arrow("new"), arrow("new")]) === "1,,", "an arrow that may be either of them, or a new one, has none");
}

// ---- one item each
const base = B([N("a", "one\ntwo\nthree", { x: 0, y: 0 }), N("b", "bee"), N("c", "sea")], [{ from: "a", to: "b", label: "then" }]);
{
  const mine = copy(base), theirs = copy(base);
  mine.nodes[0].text = "ONE\ntwo\nthree"; mine.nodes[1].x = 50; mine.nodes[1].y = 60; mine.nodes.push(N("m", "mine"));
  theirs.nodes[0].text = "one\ntwo\nTHREE"; theirs.nodes[2].text = "ocean"; theirs.nodes.push(N("t", "theirs"));
  const r = takeIn(base, mine, theirs).doc;
  ok(at(r, "a").text === "ONE\ntwo\nTHREE" && at(r, "b").x === 50 && at(r, "c").text === "ocean" && at(r, "m") && at(r, "t"), "each side's changes are there, one text's lines too", r.nodes);
  ok(takeIn(base, base, theirs).same && !takeIn(base, mine, theirs).same, "whether the page has something of its own");
}
{
  const mine = copy(base), theirs = copy(base);
  mine.nodes[1].text = "wasp"; mine.nodes[1].title = "W"; mine.nodes[1].x = 1; mine.nodes[1].y = 1; theirs.nodes[1].text = "ant"; theirs.nodes[1].title = "A"; theirs.nodes[1].x = 9; theirs.nodes[1].y = 9; theirs.nodes[1].color = "red";
  const b = at(takeIn(base, mine, theirs).doc, "b");
  ok(b.text === "wasp\n\nant" && b.title === "W / A" && b.x === 1 && b.color === "red", "one text changed on both sides: both; its place: the person's", b);
}
{
  const mine = copy(base), theirs = copy(base);
  delete mine.nodes[1].text; mine.nodes[1].title = "x"; theirs.nodes[1].text = "bee and more";
  ok(at(takeIn(base, mine, theirs).doc, "b").text === "bee and more" && at(takeIn(base, theirs, mine).doc, "b").text === "bee and more", "a text taken off on one side, written in on the other: it stays");
}
{
  const mine = copy(base), theirs = copy(base);
  theirs.nodes.splice(1, 1); theirs.edges = []; mine.nodes[1].text = "bee, kept";
  ok(at(takeIn(base, mine, theirs).doc, "b")?.text === "bee, kept", "deleted elsewhere, changed here: it stays");
  ok(at(takeIn(base, theirs, mine).doc, "b")?.text === "bee, kept", "deleted here, changed elsewhere: it stays");
  const first = copy(base); first.nodes.shift(); first.edges = [];
  const second = copy(base); second.nodes.splice(1, 1); second.edges = [];
  ok(ids(takeIn(base, first, second).doc) === "c", "one deleted on each side: both are gone (a place in the list is no change)", ids(takeIn(base, first, second).doc));
}
{
  const mine = copy(base), theirs = copy(base);
  mine.edges.push({ from: "b", to: "c", label: "a new word" }); theirs.nodes.pop();
  const r = takeIn(base, mine, theirs).doc;
  ok(at(r, "c") && r.edges.some((e) => e.label === "a new word"), "an arrow made here to a note deleted elsewhere: both stay", r);
  mine.edges = copy(base.edges);
  ok(!at(takeIn(base, mine, theirs).doc, "c"), "…and without the arrow it is deleted");
}
{
  const mine = B(base.nodes, base.edges, { images: { p1: { w: 1, h: 1 } } }), theirs = B(base.nodes, base.edges, { images: { p2: { w: 2, h: 2 } } });
  mine.nodes[0].image = "p1"; theirs.nodes[1].image = "p2";
  ok(Object.keys(takeIn(base, mine, theirs).doc.images).sort().join() === "p1,p2", "a picture added on each side: both");
  // (name by name, as merge.ts has them: one taken away stays away; not one that is still shown, nor one changed since)
  const pic = { w: 1, h: 1 }, big = { w: 9, h: 9 }, P = (images, image, more = []) => B([N("a", "x", image ? { image } : {}), ...more], [], images ? { images } : {}), names = (d) => Object.keys(d.images ?? {}).sort().join();
  const was = P({ p1: pic, p2: pic }), del = P({ p2: pic }), add = P({ p1: pic, p2: pic, p3: pic }, "p3");
  ok(names(takeIn(was, del, add).doc) === "p2,p3" && names(takeIn(was, add, del).doc) === "p2,p3", "a picture taken away on one side stays away as another is added");
  ok(names(takeIn(was, del, P({ p1: pic, p2: pic }, "p1")).doc) === "p1,p2" && names(takeIn(was, P({ p1: pic, p2: pic }, "p1"), del).doc) === "p1,p2", "…but not one the other side shows in a note now");
  ok(takeIn(was, del, P({ p1: big, p2: pic })).doc.images.p1.w === 9 && takeIn(was, P({ p1: { w: 3, h: 3 }, p2: pic }), P({ p1: big, p2: pic })).doc.images.p1.w === 3, "one changed since it was taken away is there; one changed on both sides is the person's");
  ok(names(carry(P({ p1: pic }), P({ p1: pic, m: pic }, "m"), P({ p1: pic, m: pic, t: pic }, "m", [N("t", "", { image: "t" })]))) === "p1,t", "an undo takes back the person's picture, not the agent's");
}
{
  // (two arrows between the same two: each keeps its own words and line as the other goes or moves)
  const two = B([N("a", "a"), N("b", "b")], [{ from: "a", to: "b", label: "first" }, { from: "a", to: "b", label: "second" }]), gone = copy(two), edited = copy(two), swapped = copy(two);
  gone.edges.shift(); swapped.edges.reverse(); edited.edges[1].label = "second, and more"; edited.edges[1].line = "thick";
  for (const [x, y] of [[gone, edited], [edited, gone]]) { const e = takeIn(two, x, y).doc.edges; ok(e.length === 1 && e[0].label === "second, and more" && e[0].line === "thick", "the first of two arrows deleted on one side, the second changed on the other", e); }
  for (const [x, y] of [[swapped, edited], [edited, swapped]]) { const e = takeIn(two, x, y).doc.edges; ok(e.length === 2 && e.find((z) => z.line)?.label === "second, and more" && e.some((z) => z.label === "first" && !z.line), "…or the two put in another order", e); }
  const u = carry(two, edited, B(two.nodes, [edited.edges[1]])).edges; ok(u.length === 1 && u[0].label === "second" && !u[0].line, "…and an undo of the person's words on the second, after the first was deleted elsewhere", u);
}
{
  const g = B([{ id: "g", kind: "group", title: "G", children: [N("in", "inside")] }, N("o", "out")]);
  const mine = copy(g), theirs = copy(g);
  mine.nodes[0].children.push(N("new", "new inside")); theirs.nodes.shift();
  const r = takeIn(g, mine, theirs).doc;
  ok(at(r, "new")?.text === "new inside" && !at(r, "g") && !at(r, "in"), "a note added to a frame deleted elsewhere: at the top of the page", ids(r));
}
{
  const r = takeIn(base, cleanDoc({ title: "T", pages: [{ id: "p", nodes: base.nodes }, { id: "q", nodes: [] }] }), B([...base.nodes, N("z", "z")])).doc;
  ok(at(r, "z")?.text === "z" && at(r, "a") && r.pages.some((p) => p.id === "q"), "pages made here, the first of them thrown away, and a note there: all of it on one board", r);
}
{
  // (a page added on one side, by the page's own rule: the notes stay the same notes)
  const add = (d, id, more = {}) => { const c = copy(d); paged(c).splice(1, 0, { id, title: id, nodes: [], ...more }); return cleanDoc(c); };
  const mine = add(base, "t1", { nodes: [N("m", "on my new page")] }), theirs = copy(base); theirs.nodes[1].text = "wasp"; theirs.nodes.push(N("t", "theirs"));
  for (const [x, y] of [[mine, theirs], [theirs, mine]]) { const r = takeIn(base, x, y).doc; ok(r.pages?.length === 2 && r.pages[0].nodes.map((n) => n.id).join() === "a,b,c,t" && at(r, "b").text === "wasp" && r.pages[0].edges.length === 1 && r.pages[1].nodes[0].id === "m", "a page added on one side, a note on the other: one board with both", r); }
  const both = takeIn(base, mine, add(base, "t2")).doc; ok(both.pages.map((p) => p.id).join() === "page-1,t1,t2" && at(both, "m") && both.pages[0].nodes.length === 3, "a page added on each side: both, the canvas once", both.pages);
  const pq = cleanDoc({ title: "T", pages: [{ id: "p", nodes: [] }, { id: "z", nodes: [] }] }), x = copy(pq), y = copy(pq); x.pages.splice(1, 0, { id: "t1", nodes: [] }); y.pages.push({ id: "t2", nodes: [] });
  ok(takeIn(pq, x, y).doc.pages.map((p) => p.id).join() === "p,t1,z,t2" && takeIn(pq, y, x).doc.pages.map((p) => p.id).join() === "p,t1,z,t2", "pages added at two places: each where it was put");
  const no = (i) => { const c = copy(pq); c.pages.splice(i, 1); return c; }; ok(takeIn(pq, no(0), no(1)).doc.pages.map((p) => p.id).join() === "z", "each threw away the page the other left: the person's is there");
  // (…and the person's was the board's own, so it has no page any more: doc.ts unpaged)
  const two = add(cleanDoc({ title: "T", nodes: [N("k", "kept")] }), "t1"), left = copy(two); left.pages.pop(); unpaged(left);
  const other = copy(two); other.pages.shift();
  ok(!left.pages && at(takeIn(two, left, other).doc, "k"), "…when it is the board without pages too", takeIn(two, left, other).doc);
  const wrote = copy(two); wrote.pages[0].nodes.push(N("w", "elsewhere")); wrote.pages[1].nodes.push(N("v", "on the page deleted here"));
  const kept = takeIn(two, left, wrote).doc; ok(at(kept, "k") && at(kept, "w") && at(kept, "v"), "a page added and deleted here, notes written on both elsewhere: all there", kept);
  const to = copy(mine); to.pages[0].nodes.push(N("t", "theirs")); const u = carry(base, mine, to);
  ok(u && at(u, "t") && !at(u, "m") && u.pages.length === 1, "an undo of the person's new page: gone, what came from elsewhere stays", u);
  to.pages[1].nodes.push(N("s", "theirs too")); ok(at(carry(base, mine, to), "s"), "…also what was put on that very page", carry(base, mine, to));
  const back = takeIn(mine, (() => { const c = copy(mine); c.pages[1].nodes[0].text = "more on it"; return c; })(), base).doc; ok(at(back, "m")?.text === "more on it", "the page taken away elsewhere, by an undo there: with something new on it, it stays", back);
}

// Undo and merges of changes made at the same time.
{
  const image = (w) => B([N("a", "a", { image: "logo" })], [], { images: { logo: { w, h: 10 } } });
  const kept = carry(image(10), image(20), image(30));
  ok(kept?.images?.logo.w === 30, "Undo keeps another writer's later picture size", kept);
  const arrows = (...styles) => B([N("a", "a"), N("b", "b")], styles.map((s) => ({ from: "a", to: "b", ...(typeof s === "string" ? { label: s } : s) })));
  const mine = arrows({ line: "dotted" }), theirs = arrows({ line: "thick" });
  const both = takeIn(arrows(), mine, theirs)?.doc;
  const undo = both && carry(arrows(), mine, both);
  ok(both?.edges.map(e => e.line).sort().join() === "dotted,thick" && undo?.edges.length === 1 && undo.edges[0].line === "thick", "Undo removes only the dotted arrow when two arrows are added independently", { both, undo });
  const deleted = takeIn(arrows("then", "second"), arrows("second"), arrows("then"))?.doc;
  ok(deleted?.edges.length === 0, "each writer deleted a different parallel arrow", deleted);
  const old = arrows("then", "end"), left = arrows("end");
  const changed = takeIn(old, left, arrows("changed", "end"))?.doc;
  const back = changed && carry(old, left, changed);
  ok(back?.edges.map(e => e.label).sort().join() === "changed,end", "Undo of a deletion leaves the renamed arrow in place exactly once", back);
  const before = cleanDoc({ pages: [{ title: "Old", nodes: [N("b", "old")] }] });
  const here = copy(before), other = copy(before);
  here.pages[0].nodes[0].text = "mine";
  other.pages.unshift({ title: "New", nodes: [] });
  ok(takeIn(before, here, other) === null, "a page without an id is never identified by its position");
}

// ---- undo
{
  const step = base, from = copy(base), to = copy(base);
  from.nodes[0].x = 300; from.nodes.push(N("m", "mine"));
  Object.assign(to, copy(from)); to.nodes[1].text = "bee, by the agent"; to.nodes.push(N("t", "theirs"));
  const u = carry(step, from, to);
  ok(at(u, "a").x === 0 && !at(u, "m") && at(u, "b").text === "bee, by the agent" && at(u, "t"), "an undo takes back the person's steps, and only those", u.nodes);
}
{
  const from = copy(base), to = copy(base);
  from.nodes[1].text = "typed"; to.nodes[1].text = "typed\nand the agent's";
  ok(at(carry(base, from, to), "b").text === "typed\nand the agent's" || /and the agent's/.test(at(carry(base, from, to), "b").text), "what the agent wrote in the same note stays");
  const gone = copy(from); gone.nodes.splice(1, 1); gone.edges = [];
  ok(!at(carry(base, from, gone), "b"), "a note deleted elsewhere isn't brought back by an undo of something else");
  const del = copy(base); del.nodes.splice(1, 1); del.edges = [];
  const and = copy(del); and.nodes.push(N("t", "theirs"));
  const back = carry(base, del, and);
  ok(at(back, "b")?.text === "bee" && at(back, "t") && back.edges.length === 1, "an undo of the person's delete brings the note back, its arrow too", back);
}
// Undo over insertions and deletions: positions can change without a reorder. The
// ids deliberately sort in a different order than the items belong in.
{
  const notes = (ids) => [...ids].map((id) => N(id, id));
  const board = (ids) => B(notes(ids));
  const order = (items) => items.map((n) => n.id).join("");
  for (const [step, from, to, want] of [
    ["abcz", "bcz", "bczd", "abczd"], // added at the end
    ["abcz", "bcz", "dbcz", "dabcz"], // added at the start
    ["abcz", "bcz", "zcb", "azcb"], // an outside reorder stays
    ["abc", "cab", "zcab", "zabc"], // undo a move after an outside insertion
  ]) {
    const back = carry(board(step), board(from), board(to));
    ok(order(back.nodes) === want, `Undo from ${from} to ${step} after the board became ${to} gives ${want}`, order(back.nodes));
  }
  const grouped = (ids) => B([{ id: "g", kind: "group", children: notes(ids) }, N("outside", "outside")]);
  const group = carry(grouped("abcz"), grouped("bcz"), grouped("bczd"));
  ok(order(group.nodes[0].children) === "abczd" && order(group.nodes) === "goutside", "Undo preserves order inside a group independently of its parent");
  const pages = (ids) => cleanDoc({ title: "T", pages: [...ids].map((id) => ({ id, nodes: notes("n") })) });
  const book = carry(pages("abcz"), pages("bcz"), pages("bczd"));
  ok(order(book.pages) === "abczd", "Undo restores pages before a newly appended page");
  const arrows = (ids) => B(notes("abcdzx"), [...ids].map((id) => ({ from: id, to: "x" })));
  const edges = carry(arrows("abcz"), arrows("bcz"), arrows("bczd"));
  ok(edges.edges.map((e) => e.from).join("") === "abczd", "Undo restores arrows before a newly appended arrow");
}
ok(typedOver("text", "a\nb\nc", "A\nb\nc", "a\nb\nC") === "A\nb\nC" && typedOver("text", "a", "typed", "agent") === "typed\n\nagent" && typedOver("text", "a", "a typed", "a typed too") === "a typed\n\na typed too", "what was typed, over a text changed meanwhile");

// ---- at random: a person (with undo and redo) and an agent on one board
const seeds = Number(process.env.SEEDS ?? 400), only = process.env.SEED ? Number(process.env.SEED) : null;
const rng = (s) => () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0), ((s ^ (s >>> 14)) >>> 0) / 4294967296);
let words = 0, undone = 0;
// A one-page board can keep its page or put the items back on the board itself. Exercise both representations.
for (const collapse of [false, true]) for (let seed = only ?? 1; seed <= (only ?? seeds); seed++) {
  const r = rng(seed * 7919), int = (n) => Math.floor(r() * n), pick = (xs) => xs[int(xs.length)];
  let k = 0;
  const word = (who) => `${who}${seed}w${k++}`;
  const pages = seed % 3 === 0;
  const start = () => ({ nodes: [N("a", "line1\nline2\nline3"), N("b", "code", { code: "x = 1\ny = 2" }), { id: "g", kind: "group", title: "G", children: [N("c", "in g")] }], edges: [{ from: "a", to: "b", label: "e" }] });
  let page = cleanDoc(pages ? { title: "T", pages: [{ id: "p1", ...start() }, { id: "p2", nodes: [], edges: [] }] } : { title: "T", ...start() });
  // (each word: who wrote it, and whether that side took it away again itself)
  const live = { p: new Set(), t: new Set() };
  const wordsOf = (d, who) => new Set([...JSON.stringify(d).matchAll(new RegExp(`${who}${seed}w\\d+`, "g"))].map((m) => m[0]));
  const act = (d0, who) => {
    const d = copy(d0), pg = d.pages ? pick(d.pages) : d, before = { p: wordsOf(d0, "p"), t: wordsOf(d0, "t") };
    const items = []; const walk = (ns, list) => { for (const n of ns) { items.push({ n, list }); if (n.children) walk(n.children, n.children); } };
    pg.nodes ??= []; pg.edges ??= []; walk(pg.nodes, pg.nodes);
    const it = items.length ? pick(items) : null, what = int(13), w = word(who);
    let wrote = true;
    if (what <= 1 || !it) (r() < 0.3 && items.some((x) => x.n.children) ? pick(items.filter((x) => x.n.children)).n.children : pg.nodes).push(N(`n${w}`, w));
    else if (what <= 4) { const f = it.n.code !== undefined && r() < 0.5 ? "code" : "text", ls = (it.n[f] ?? "").split("\n"), i = int(ls.length + 1); if (r() < 0.5) ls.splice(i, 0, w); else ls[Math.min(i, ls.length - 1)] += " " + w; it.n[f] = ls.join("\n"); }
    else if (what === 5) { it.n.x = int(500); it.n.y = int(500); wrote = false; }
    else if (what === 6) { it.list.splice(it.list.indexOf(it.n), 1); const left = new Set(); const w2 = (ns) => { for (const n of ns) { left.add(n.id); w2(n.children ?? []); } }; w2(pg.nodes); pg.edges = pg.edges.filter((e) => left.has(e.from) && left.has(e.to)); wrote = false; }
    else if (what === 7) { const o = pick(items); if (o.n !== it.n) pg.edges.push({ from: it.n.id, to: o.n.id, label: w }); else wrote = false; }
    // (a picture shown in a note; one that nothing shows any more taken away)
    else if (what === 9) { d.images = { ...d.images, [`i${w}`]: { w: 1, h: 1 } }; it.n.image = `i${w}`; if (it.n.kind) { delete it.n.image; delete d.images[`i${w}`]; } wrote = false; }
    else if (what === 10) { const used = JSON.stringify([d.pages ?? d.nodes]); for (const n of Object.keys(d.images ?? {})) if (!used.includes(`"image":"${n}"`)) delete d.images[n]; wrote = false; }
    // (a page added, as the page does it; one taken away)
    else if (what === 11) paged(d).splice(int((d.pages?.length ?? 0) + 1), 0, { id: `t${w}`, title: w, nodes: [] });
    else if (what === 12) { if (d.pages?.length > 1 && r() < 0.5) { d.pages.splice(d.pages.indexOf(pg), 1); if (collapse) unpaged(d); } wrote = false; }
    else { const e = pg.edges.length ? pick(pg.edges) : null; if (e) e.label = (e.label ?? "") + " " + w; else wrote = false; }
    const out = cleanDoc(d);
    if (wrote) live[who].add(w);
    // (deleted with its item by whoever did this: gone rightly)
    for (const o of ["p", "t"]) { const now = wordsOf(out, o); for (const x of before[o]) if (!now.has(x)) live[o].delete(x); }
    return out;
  };
  const valid = (d, what) => {
    const bad = formatError(copy(d)) ?? recordProblems(editRecords(cleanDoc(copy(d))));
    ok(!(Array.isArray(bad) ? bad.length : bad), `seed ${seed}: ${what}: the board is whole`, bad);
    const lack = [...JSON.stringify(d.pages ?? d.nodes).matchAll(/"image":"(\w+)"/g)].map((m) => m[1]).filter((n) => !d.images?.[n]);
    ok(!lack.length, `seed ${seed}: ${what}: each picture shown is there`, lack);
    ok(canon(cleanDoc(copy(d))) === canon(d), `seed ${seed}: ${what}: nothing of it is dropped as it is shown`);
  };
  // the page: its board, what it was made from, the undo steps; and the file, which the agent writes
  // (`cut`: words of the person's the agent took away since: an undo and a redo here don't make them the person's again)
  const cut = new Set();
  let file = page, was = page, undos = [], redos = [], outside = [];
  const carried = (s) => { let d = s.d; for (const o of outside.slice(s.at)) d = d && carry(d, o.from, o.to); return d; };
  for (let i = 0; i < 25; i++) {
    const c = r();
    if (c < 0.45) { undos.push({ d: page, at: outside.length }); redos = []; page = act(page, "p"); }
    else if (c < 0.8) { const had = wordsOf(file, "p"); file = act(file, "t"); for (const x of wordsOf(file, "p")) had.delete(x); for (const x of had) cut.add(x); }
    else if (c < 0.9 && undos.length) {
      const s = undos.pop(), d = carried(s);
      ok(d, `seed ${seed}: a step can always be undone`);
      if (d) {
        const next = cleanDoc(d), theirs = wordsOf(page, "t"), mine = wordsOf(page, "p");
        redos.push({ d: page, at: outside.length });
        // (an undo may take back a delete, or a note of the person's the agent has not touched; never a word of the agent's)
        const kept = wordsOf(next, "t"), lost = [...theirs].filter((x) => !kept.has(x) && live.t.has(x));
        // (…but one in an item the person had put there again themselves)
        ok(!lost.length, `seed ${seed}, step ${i}: an undo took a word of the agent's`, lost);
        page = next; undone++;
        for (const x of [...live.p]) if (!wordsOf(page, "p").has(x)) live.p.delete(x);
        for (const x of wordsOf(page, "p")) if (!mine.has(x) && !cut.has(x)) live.p.add(x);
        valid(page, `undo at ${i}`);
      }
    } else if (redos.length) {
      const d = carried(redos.pop());
      if (d) { undos.push({ d: page, at: outside.length }); const n = cleanDoc(d); for (const x of [...live.p]) if (!wordsOf(n, "p").has(x)) live.p.delete(x); for (const x of [...live.t]) if (wordsOf(page, "t").has(x) && !wordsOf(n, "t").has(x)) live.t.delete(x); for (const x of wordsOf(n, "p")) if (!wordsOf(page, "p").has(x) && !cut.has(x)) live.p.add(x); page = n; }
    }
    if (r() < 0.35 || i === 24) {
      // the page takes the file in, and saves
      const m = takeIn(was, page, file);
      if (only !== null) console.log(i, "\n was ", JSON.stringify(was.pages ?? was.nodes), JSON.stringify(was.edges), "\n mine", JSON.stringify(page.pages ?? page.nodes), JSON.stringify(page.edges), "\n file", JSON.stringify(file.pages ?? file.nodes), JSON.stringify(file.edges), "\n =   ", JSON.stringify(m?.doc.pages ?? m?.doc.nodes), JSON.stringify(m?.doc.edges));
      if (!m) {
        // Seed 863: a lone arrow was renamed on both sides, with a new
        // parallel arrow on one. No label identifies the original on that side.
        const ambiguous = (was.edges ?? []).some(e => {
          const pair = a => a.from === e.from && a.to === e.to;
          const sides = [page, file].map(d => (d.edges ?? []).filter(pair));
          return was.edges.filter(pair).length === 1 && sides.every(a => a.length && a.every(r => r.label !== e.label)) && sides.some(a => a.length > 1);
        });
        ok(ambiguous, `seed ${seed}: only indistinguishable parallel edits need separate boards`);
        break;
      }
      ok(m, `seed ${seed}: merged`);
      const doc = cleanDoc(m.doc);
      valid(doc, `taken in at ${i}`);
      if (canon(page) !== canon(doc)) outside.push({ from: page, to: doc });
      page = file = was = doc;
      cut.clear();
      for (const who of ["p", "t"]) { const have = wordsOf(doc, who), lost = [...live[who]].filter((x) => !have.has(x)); ok(!lost.length, `seed ${seed}, step ${i}: lost what ${who === "p" ? "the person" : "the agent"} wrote`, lost); words += have.size; for (const x of lost) live[who].delete(x); for (const x of have) live[who].add(x); }
    }
  }
}
ok(only !== null || (words > seeds && undone > seeds / 2), "(the random boards had words and undos)", { words, undone });

if (fails.length) { console.log(fails.slice(0, 20).map((f) => "FAIL " + f.slice(0, 600)).join("\n")); console.log(`take: ${fails.length} of ${checks} FAILED`); process.exit(1); }
console.log(`take: all ${checks} passed (${2 * (only === null ? seeds : 1)} random boards, ${undone} undos)`);
