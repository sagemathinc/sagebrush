// ci: web-hosts.1 order=62 runner=bun
// A whiteboard changed on both sides (page/place-board.ts, mergeBoards), without a page: what each did is on the joined
// board, or the person is asked (null); never one side's words, picture, edge or page gone without a word. First by
// example, then two writers with random edits of notes, edges, pictures, groups and pages, with and without ids.
//   bun web/agents/test-agents-board-merge.mjs            (SEED=<n>: that one alone; RUNS=<n>: how many)
import { BoardFile, mergeBoards } from "./page/place-board.ts";

let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 900) : ""}`); };
const copy = (x) => JSON.parse(JSON.stringify(x)), text = (d) => JSON.stringify(d, null, 1) + "\n";
const canon = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
const board = (more) => ({ format: "sagebrush-board", version: 1, title: "Plan", ...more });
const note = (id, t, x = 0) => ({ id, text: t, x, y: 0 });
/** The two changes of `b` joined, either side the person's; null: asked. */
const both = (b, one, two) => {
  const x = copy(b), y = copy(b); one(x); two(y);
  const [p, q] = [[x, y], [y, x]].map(([m, t]) => { const r = mergeBoards(text(b), text(m), text(t)); return r && JSON.parse(r); });
  return { p, q, asked: p === null && q === null };
};
const words = (p) => p.nodes.map((n) => n.text).join();

// ---- pictures
{
  const src = (s) => ({ w: 8, h: 6, src: `data:image/png;base64,${s}` }), b = board({ nodes: [note("a", "one"), note("b", "two")], edges: [], images: { logo: src("OLD0"), old: src("AAAA") } });
  let r = both(b, (d) => { d.nodes[0].text = "mine"; }, (d) => { d.images.logo = src("NEW0"); });
  ok("BM-picture-new", [r.p, r.q].every((d) => d?.nodes[0].text === "mine" && d.images.logo.src.endsWith("NEW0")), "a note edited, and a picture replaced by the other: both are there", r);
  r = both(b, (d) => { d.images.logo = src("ONE0"); }, (d) => { d.images.logo = src("TWO0"); });
  ok("BM-picture-both", r.asked, "one picture replaced by each: asked", r);
  r = both(b, (d) => { d.nodes[0].text = "mine"; }, (d) => { delete d.images.old; });
  ok("BM-picture-gone", [r.p, r.q].every((d) => d?.nodes[0].text === "mine" && !("old" in d.images) && d.images.logo), "one taken out: it's out", r);
  r = both(b, (d) => { delete d.images.logo; }, (d) => { d.images.logo = src("NEW0"); });
  ok("BM-picture-gone-new", r.asked, "…taken out by one and replaced by the other: asked", r);
  r = both(b, (d) => { d.nodes[0].image = "old"; }, (d) => { delete d.images.old; });
  ok("BM-picture-used", [r.p, r.q].every((d) => d?.nodes[0].image === "old" && d.images.old), "…taken out by one, on a note of the other's by now: it stays", r);
  const near = board({ nodes: [note("a", "a logo by hand")], edges: [], images: { logo: src("AAAA"), a: src("BBBB") } });
  r = both(near, (d) => { d.nodes[0].x = 5; }, (d) => { delete d.images.logo; delete d.images.a; });
  ok("BM-picture-unused", [r.p, r.q].every((d) => d && !Object.keys(d.images ?? {}).length), "…taken out by one, and only its name is a word of a note: it's out", r);
}
// ---- edges
{
  const b = board({ nodes: [note("A", "a"), note("B", "b"), note("C", "c")], edges: [{ from: "A", to: "C", label: "first" }] });
  let r = both(b, (d) => { d.edges.push({ from: "A", to: "B", label: "approved" }); }, (d) => { d.nodes.splice(1, 1); });
  ok("BM-edge-end-gone", r.asked, "an edge drawn to a note the other deleted: asked, its words not lost", r);
  r = both(b, (d) => { d.edges[0].label = "said"; }, (d) => { d.nodes.pop(); d.edges = []; });
  ok("BM-edge-label-gone", r.asked, "an edge's words changed, its note deleted by the other: asked", r);
  r = both(b, (d) => { d.edges.push({ from: "A", to: "B", label: "one" }); }, (d) => { d.edges.push({ from: "A", to: "B", label: "two" }); });
  ok("BM-edge-two", [r.p, r.q].every((d) => d?.edges.map((e) => e.label).sort().join() === "first,one,two"), "an edge drawn by each between the same two notes: both", r);
  const two = board({ nodes: b.nodes, edges: [{ from: "A", to: "B", label: "x" }, { from: "A", to: "B", label: "y" }] });
  r = both(two, (d) => { d.edges.shift(); }, (d) => { d.edges.pop(); });
  ok("BM-edge-same-ends", r.asked, "of two between the same notes, one deleted by each: asked, not one of them back", r);
  // (of two between the same notes, only their order says which is which)
  r = both(two, (d) => { d.edges[0].color = "red"; }, (d) => { d.edges.reverse(); d.edges.forEach((e) => { e.dashed = true; }); });
  ok("BM-edge-swapped", r.asked, "…their order and looks changed by one, one of them by the other: asked, never one's looks on the other", r);
  r = both(two, (d) => { d.edges[0].color = "red"; }, (d) => { d.edges[1].label = "z"; });
  ok("BM-edge-each", [r.p, r.q].every((d) => d?.edges.map((e) => `${e.label}${e.color ?? ""}`).join() === "xred,z"), "…each changed by one: both", r);
  r = both(board({ nodes: b.nodes, edges: [two.edges[0]] }), (d) => { d.edges[0].color = "red"; }, (d) => { d.edges.unshift({ from: "A", to: "B", label: "new" }); });
  ok("BM-edge-before", r.asked, "…one put before the one the other changed: asked", r);
  const lost = board({ nodes: [note("A", "a"), note("B", "b")], edges: [{ from: "A", to: "nowhere", label: "kept" }] });
  r = both(lost, (d) => { d.nodes[0].text = "mine"; }, (d) => { d.nodes[1].text = "theirs"; });
  ok("BM-edge-nowhere", [r.p, r.q].every((d) => d && words(d) === "mine,theirs" && d.edges?.[0]?.label === "kept"), "an edge that led nowhere before is no question, and stays in the file", r);
}
// ---- a note deleted, and changed; made twice
{
  const b = board({ nodes: [note("a", "one"), note("b", "two")], edges: [] });
  let r = both(b, (d) => { d.nodes[1].text = "two, and more"; }, (d) => { d.nodes.pop(); });
  ok("BM-note-gone", r.asked, "a note written in, deleted by the other: asked", r);
  r = both(b, (d) => { d.nodes.push(note("c", "mine")); }, (d) => { d.nodes.push(note("c", "theirs")); });
  ok("BM-note-same-id", r.asked, "a note made by each under one id: asked, never one of the two", r);
  r = both(b, (d) => { d.nodes[0].color = "red"; }, (d) => { d.nodes[0].color = "blue"; });
  ok("BM-field-both", r.asked, "one note's colour changed by each: asked", r);
  r = both(b, (d) => { d.nodes.unshift(note("c", "new")); }, (d) => { d.nodes[1].text = "theirs"; d.nodes.push(note("d", "last")); });
  ok("BM-note-first", [r.p, r.q].every((d) => d && words(d) === "new,one,theirs,last"), "a note put first by one: only that note is new, in its place", r);
}
// ---- pages without ids
{
  const b = board({ pages: [{ title: "First", nodes: [note("a", "one")], edges: [] }, { title: "Second", nodes: [note("a", "two")], edges: [] }] });
  const on = (d, title) => { const p = d?.pages.filter((x) => (x.title ?? "") === title); return p?.length === 1 ? words(p[0]) : null; }, titles = (d) => d?.pages.map((p) => p.title ?? "").join();
  const cover = (d) => { d.pages.unshift({ title: "Cover", nodes: [], edges: [] }); };
  let r = both(b, (d) => { d.pages[0].nodes[0].text = "one, changed"; }, cover);
  ok("BM-page-cover", [r.p, r.q].every((d) => titles(d) === "Cover,First,Second" && on(d, "First") === "one, changed" && on(d, "Cover") === "" && on(d, "Second") === "two"), "a page put first by one: the other's edit is on the page it was made on", r);
  // (the person's as the board's own frame has it: with ids given to the pages)
  const f = new BoardFile(text(b)), pid = JSON.parse(f.shown()).pages[0].id, set = (id, t, was) => ({ sagebrush: "edit", version: 1, id: crypto.randomUUID(), base: "r1", changes: [{ op: "set", key: { type: "item", page: id, id: "a" }, fields: { text: t }, was: { text: was } }] });
  const t = copy(b); cover(t); f.edit(set(pid, "one, changed", "one"));
  const j = JSON.parse(mergeBoards(text(b), f.text, text(t)));
  ok("BM-page-cover-frame", titles(j) === "Cover,First,Second" && on(j, "First") === "one, changed", "…as edited on the board", j);
  const g = new BoardFile(text(b)); g.now(text(t)); const e = g.edit(set(pid, "one, later", "one")), after = JSON.parse(g.text);
  ok("BM-page-now", e.ok && titles(after) === "Cover,First,Second" && on(after, "First") === "one, later", "…and one made after the page came is on the page it was made on too", [e, after.pages]);
  const plain = board({ pages: [{ nodes: [note("a", "one")] }, { nodes: [note("a", "two")] }] });
  r = both(plain, (d) => { d.pages[0].nodes[0].text = "changed"; }, (d) => { d.pages.unshift({ nodes: [] }); });
  ok("BM-page-untitled", [r.p, r.q].every((d) => d === null || d.pages.map(words).join("|") === "|changed|two"), "…pages with no title: there, or asked", r);
  r = both(b, (d) => { d.pages.reverse(); }, (d) => { d.pages[1].nodes[0].text = "two, changed"; });
  ok("BM-page-moved", [r.p, r.q].every((d) => titles(d) === "Second,First" && on(d, "Second") === "two, changed"), "pages put in another order, one of them edited: both", r);
  r = both(b, (d) => { d.pages.shift(); }, (d) => { d.pages[0].nodes[0].text = "one, changed"; });
  ok("BM-page-gone", r.asked, "a page deleted, edited by the other: asked", r);
  const three = board({ pages: ["x", "y", "z"].map((x) => ({ title: x, nodes: [note("a", x)] })) });
  r = both(three, (d) => { d.pages.reverse(); }, (d) => { d.pages.push(d.pages.shift()); });
  ok("BM-page-order-both", r.asked, "each put the pages in an order of their own: asked", r);
  r = both(b, (d) => { d.pages[0].id = "intro"; }, (d) => { d.pages[0].nodes[0].text = "changed"; });
  ok("BM-page-id-given", [r.p, r.q].every((d) => d?.pages.length === 2 && d.pages[0].id === "intro" && on(d, "First") === "changed"), "an id given to a page by one: the same page, with the other's edit", r);
}

// ---- pages with neither ids nor titles, where nothing else says for sure which is which: asked, and never on another's page
{
  const p = (...t) => ({ nodes: t.map((x, i) => note("abc"[i], x)) }), two = board({ pages: [p("Plans", "p"), p("Costs", "c")] });
  const add = (i, t) => (d) => { d.pages[i].nodes.push(note("mine", t)); }, asked = (id, b, one, other, what) => { const r = both(b, one, other); ok(id, r.asked, what, r); };
  asked("BM-pages-reversed", board({ pages: [p("Plans"), p("Costs")] }), add(0, "for the plans"), (d) => { d.pages.reverse(); d.pages[0].nodes[0].text = "What it costs"; d.pages[1].nodes[0].text = "What we plan"; }, "reversed, their headings changed: asked");
  asked("BM-pages-replaced", two, add(1, "for the costs"), (d) => { d.pages[1] = p("Another page", "q"); }, "one deleted and another put in its place, the first written on: asked");
  asked("BM-pages-twice", two, add(0, "for the plans"), (d) => { d.pages.splice(1, 0, copy(d.pages[0])); d.pages[0].nodes[0].text = "Plans, of May"; }, "one copied, and the first of the two changed: asked");
  asked("BM-pages-alike", board({ pages: [p("Same"), p("Same")] }), add(0, "on the first"), (d) => { d.pages[1].nodes[0].text = "Changed"; }, "two alike, each changed one: asked");
  asked("BM-pages-blank", board({ pages: [p(), p("x")] }), add(0, "mine"), add(0, "theirs"), "an empty page, each put a note on it: asked");
  let r = both(two, add(1, "for the costs"), (d) => { d.pages.reverse(); d.pages[1].nodes[0].text = "Plans, of May"; });
  ok("BM-pages-sure", [r.p, r.q].every((d) => d?.pages.map(words).join("|") === "Costs,c,for the costs|Plans, of May,p"), "reversed, a note on each as it was: both sides' changes, each on its page", r);
  r = both(two, (d) => { d.pages[1].nodes[0].text = "Costs, of May"; }, (d) => { d.pages.unshift(p("Cover", "by all")); d.pages.pop(); d.pages.push(copy(d.pages[1])); });
  ok("BM-pages-other", r.asked, "one deleted that the other changed: asked", r);
  // (alike but for one note: put in another order, or that note's words changed? The file says neither)
  const alike = board({ pages: [p("April", "$20"), p("May", "$20")] }), months = board({ pages: [p("April", "TBD"), p("May", "yes", "$20"), p("June", "TBD")] });
  asked("BM-pages-one-note", alike, add(1, "for May"), (d) => { d.pages[0].nodes[0].text = "May"; d.pages[1].nodes[0].text = "April"; }, "each has the other's heading now, and the first was written on: asked");
  asked("BM-pages-one-left", board({ pages: [p("April", "$500"), p("May", "$20")] }), (d) => { d.pages[1].nodes[0].text = "June"; }, (d) => { d.pages[0].nodes = [note("a", "May")]; d.pages[1].nodes = [note("a", "July")]; }, "a heading as the other page's was, and nothing else left: asked");
  asked("BM-pages-one-moved", months, (d) => { d.pages[2].nodes.pop(); }, (d) => { d.pages.push(d.pages.shift()); ["April 2027", "June", "May 2027"].forEach((x, i) => { d.pages[i].nodes[0].text = x; }); }, "the first put last, with new headings, one of them another page's: asked");
  // (…and what people do every day is joined, with no word of it asked)
  const word = (i, k, t) => (d) => { d.pages[i].nodes[k].text = t; }, page = (i) => (d) => { d.pages.splice(i, 0, p("Notes", "none")); }, on = (d) => d?.pages.map(words).join("|"), joins = (id, one, other, want, what, b = alike) => { const r = both(b, one, other); ok(id, on(r.p) === want && on(r.q) === want, what, r); };
  for (const [i, want] of ["Notes,none|April,$30|May,$20", "April,$30|Notes,none|May,$20", "April,$30|May,$20|Notes,none"].entries()) joins(`BM-pages-added-${i}`, word(0, 1, "$30"), page(i), want, `a note edited, and a page put ${["first", "between", "last"][i]} by the other: both`);
  joins("BM-pages-each", word(0, 1, "$30"), word(1, 0, "June"), "April,$30|June,$20", "each edited a note on another page: both");
  joins("BM-pages-same", word(0, 1, "q"), word(0, 0, "Plans, of May"), "Plans, of May,q|Costs,c", "each edited another note of one page: both", two);
  joins("BM-pages-note", word(1, 0, "June"), add(0, "more"), "April,$20,more|June,$20", "a heading edited, and a note put on another page: both");
}

// ---- two writers, at random: a model that knows which page and note is which says what the joined board has
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function run(seed, more = false) {
  const r = rng(seed), n = (k) => Math.floor(r() * k), some = (p) => r() < p, of = (l) => l[n(l.length)];
  let made = 0; const word = (w) => `${w}${++made}`;
  const paged = some(0.75), ids = of(more ? ["none", "none", "some"] : ["all", "none", "none", "some"]), sameIds = some(0.5), titles = of(["all", "none", "same"]);
  // (`k`: which page, note or edge it is, in the model only)
  const newNote = (k, id) => ({ k, id, text: [0, 1, 2, 3, 4].map(() => word("w")).join("\n"), x: n(500), y: n(500) });
  const newPage = (k, id) => {
    const p = { k, ...(id ? { id } : {}), ...(titles === "all" ? { title: `Page ${k}` } : titles === "same" ? { title: "Page" } : {}), nodes: [], edges: [] };
    for (let i = n(4); i >= 0; i--) { const c = word("n"); p.nodes.push(newNote(c, sameIds ? "abcd"[p.nodes.length] : c)); }
    if (some(0.4)) p.nodes.push({ k: word("g"), id: "g", kind: "group", title: word("t"), x: 0, y: 0, children: [newNote(word("n"), "in")] });
    for (let i = n(3); i > 0; i--) { const a = of(p.nodes), b = of(p.nodes); p.edges.push({ k: word("e"), from: a.id, to: b.id, label: word("l"), ...(some(0.3) ? { id: word("own") } : {}) }); }
    return p;
  };
  const M = { pages: Array.from({ length: paged ? 1 + n(4) : 1 }, (_, i) => newPage(word("p"), paged && (ids === "all" || (ids === "some" && some(0.5))) ? `page${i}` : null)), images: Object.fromEntries(["one", "two"].slice(n(3)).map((x) => [x, { w: 1, h: 1, src: `data:image/png;base64,${word("AAAA")}` }])) };

  const every = (p, f, list = p.nodes) => { for (const x of [...list]) { f(x, list); if (x.children) every(p, f, x.children); } };
  const find = (d, pk, k) => { const p = d.pages.find((x) => x.k === pk); let got = null; if (p) every(p, (x, l) => { if (x.k === k) got = { x, l }; }); return { p, ...(got ?? {}) }; };
  const edgesOf = (p, id) => p.edges.filter((e) => e.from === id || e.to === id);
  // (an edit as something done to a board of the model: false where what it's done to isn't there)
  const edit = () => {
    const p = of(M.pages), pk = p.k, notes = []; every(p, (x) => { if (!x.kind) notes.push(x); });
    const x = notes.length ? of(notes) : null, w = word("new"), e = p.edges.length ? of(p.edges) : null, pic = of(["one", "two", "three"]);
    const kinds = {
      line: () => { const i = n(5); return (d) => { const { x: y } = find(d, pk, x.k); if (!y) return false; const l = y.text.split("\n"); l[i] = w; y.text = l.join("\n"); }; },
      place: () => { const at = [n(500), n(500)]; return (d) => { const { x: y } = find(d, pk, x.k); if (!y) return false; [y.x, y.y] = at; }; },
      colour: () => (d) => { const { x: y } = find(d, pk, x.k); if (!y) return false; y.color = w; },
      note: () => { const y = { k: w, id: w, text: w, x: 1, y: 1 }, first = some(0.5); return (d) => { const q = find(d, pk).p; if (!q) return false; q.nodes[first ? "unshift" : "push"](copy(y)); }; },
      gone: () => (d) => { const { p: q, x: y, l } = find(d, pk, x.k); if (!y) return; l.splice(l.indexOf(y), 1); q.edges = q.edges.filter((a) => !edgesOf(q, y.id).includes(a)); },
      // (only put after the others, where it's in no group: nothing lost with it)
      out: () => { const inGroup = !p.nodes.includes(x); return (d) => { const { p: q, x: y, l } = find(d, pk, x.k); if (!y) return !inGroup; l.splice(l.indexOf(y), 1); q.nodes.push(y); }; },
      edge: () => { const a = of(notes).id, b = of(notes).id; return (d) => { const q = find(d, pk).p; if (!q) return false; let has = 0; every(q, (y) => { if (y.id === a) has |= 1; if (y.id === b) has |= 2; }); if (has !== 3) return false; q.edges.push({ k: w, from: a, to: b, label: w }); }; },
      label: () => (d) => { const y = find(d, pk).p?.edges.find((a) => a.k === e.k); if (!y) return false; y.label = w; },
      unedge: () => (d) => { const q = find(d, pk).p; if (q) q.edges = q.edges.filter((a) => a.k !== e.k); },
      picture: () => (d) => { d.images[pic] = { w: 1, h: 1, src: `data:image/png;base64,AAAA${w}` }; },
      unpicture: () => (d) => { delete d.images[pic]; },
      page: () => { const q = some(0.4) ? { k: w, nodes: [], edges: [] } : { k: w, title: w, nodes: some(0.5) ? [{ k: w, id: "a", text: w, x: 0, y: 0 }] : [], edges: [] }, i = n(M.pages.length + 1); return (d) => { d.pages.splice(i, 0, copy(q)); }; },
      unpage: () => (d) => { d.pages = d.pages.filter((q) => q.k !== pk); },
      title: () => (d) => { const q = find(d, pk).p; if (!q) return false; q.title = w; },
      ...(more ? {
        reverse: () => (d) => { d.pages.reverse(); },
        // (a copy, of what the writer has as they make it: put anywhere, and changed or not by what they do next)
        twice: () => { const i = n(M.pages.length + 1); let made = null; return (d) => { if (made) return void d.pages.splice(i, 0, copy(made)); const q = find(d, pk).p; if (!q) return false; const c = copy(q), again = (l) => l.forEach((y) => { y.k = `${y.k}${w}`; if (y.children) again(y.children); }); delete c.id; c.k = w; again(c.nodes); again(c.edges); made = copy(c); d.pages.splice(i, 0, c); }; },
        replace: () => (d) => { const i = d.pages.findIndex((q) => q.k === pk); d.pages.splice(i < 0 ? d.pages.length : i, i < 0 ? 0 : 1, { k: w, nodes: [{ k: w, id: "a", text: w, x: 0, y: 0 }], edges: [] }); },
        rewrite: () => (d) => { const q = find(d, pk).p; if (!q) return false; every(q, (y) => { if (notes.some((z) => z.k === y.k)) y.text = `${w}.${y.id}`; }); },
      } : {}),
      order: () => (d) => { const q = find(d, pk).p; if (!q) return; d.pages = [q, ...d.pages.filter((y) => y !== q)]; },
    };
    const can = Object.keys(kinds).filter((k) => (x || !["line", "place", "colour", "gone", "out", "edge"].includes(k)) && (e || !["label", "unedge"].includes(k)) && (paged || !["page", "unpage", "title", "order", "reverse", "twice", "replace"].includes(k)) && (M.pages.length > 3 || k !== "unpage"));
    const kind = of(can);
    return { kind, on: x?.k, does: kinds[kind]() };
  };
  const writer = () => { const l = [edit()]; while (l.length < 3 && some(0.45)) { const e = edit(); if (e.kind !== "unpage" || !l.some((y) => y.kind === "unpage")) l.push(e); } return l; };
  const done = (d, ...ls) => { let whole = true; for (const l of ls) for (const e of l) if (e.does(d) === false) whole = false; return whole; };
  const file = (d) => { const strip = (l) => l.map(({ k, ...x }) => (x.children ? { ...x, children: strip(x.children) } : x)), ps = d.pages.map(({ k, ...p }) => ({ ...p, nodes: strip(p.nodes), edges: strip(p.edges) })); return board({ ...(paged ? { pages: ps } : { nodes: ps[0].nodes, edges: ps[0].edges }), images: d.images }); };
  // (a board as what's on it: ids given here aside, as sets; `places`: with where things are)
  const seen = (d, places) => {
    const f = d.format ? d : file(d), of = (l) => l.map((x) => { const { x: a, y: b, children, ...y } = x; return canon({ ...y, ...(places ? { a, b } : {}), ...(children ? { children: of(children) } : {}) }); }).sort();
    return canon([Object.keys(f.images ?? {}).length ? f.images : {}, (f.pages ?? [{ nodes: f.nodes, edges: f.edges }]).map(({ id, ...p }) => canon({ ...p, ...(id && !/^p-/.test(id) ? { id } : {}), nodes: of(p.nodes), edges: (p.edges ?? []).map(canon).sort() })).sort()]);
  };
  // (an edit that comes to nothing, as words written on an edge deleted after, isn't one)
  const real = (l) => { for (let i = 0; i < l.length; i++) { const rest = l.filter((_, j) => j !== i), x = copy(M), y = copy(M); done(x, l); if (done(y, rest) && seen(x, true) === seen(y, true) && canon(x) === canon(y)) return real(rest); } return l; };
  let mine, theirs;
  // (each writer's own edits are of what it has itself)
  do mine = writer(); while (!done(copy(M), mine) || !(mine = real(mine)).length);
  do theirs = writer(); while (!done(copy(M), theirs) || !(theirs = real(theirs)).length);

  // (a page gone or changed by one who had made a copy of it, which is there as the page was: nothing says which of the
  //  two is the copy, so the one that's as it was is the page)
  if (more) for (const l of [mine, theirs]) { const d = copy(M); done(d, l); const as = (q) => canon(file({ pages: [{ ...q, id: undefined }], images: {} })); for (const q of M.pages) if (!d.pages.some((x) => x.k === q.k && as(x) === as(q)) && d.pages.some((x) => x.k !== q.k && as(x) === as(q))) return { asked: true, apart: false, say: () => ({}) }; }
  const base = text(file(M)), m = copy(M), t = copy(M);
  // (the person's, half of the time, as the board's frame writes it: with ids for its pages)
  if (paged && some(0.5)) JSON.parse(new BoardFile(base).shown()).pages.forEach((p, i) => { m.pages[i].id = p.id; });
  done(m, mine); done(t, theirs);
  // (a page made by each with the same on it, an empty one or a copy of the same: the same one)
  const plain = (q) => canon(file({ pages: [q], images: {} })), blanks = (d, c) => d.pages.filter((q) => !M.pages.some((x) => x.k === q.k) && plain(q) === c);
  const once = (d) => { for (const c of new Set(t.pages.map(plain))) for (const q of blanks(d, c).slice(Math.max(blanks(m, c).length, blanks(t, c).length))) d.pages.splice(d.pages.indexOf(q), 1); };
  const got = mergeBoards(base, text(file(m)), text(file(t)));

  const a = copy(M), b = copy(M), whole = done(a, theirs, mine) & done(b, mine, theirs), _ = [a, b].map(once), apart = !!whole && seen(a) === seen(b);
  const say = () => ({ seed, paged, ids, titles, mine: mine.map((e) => [e.kind, e.on]), theirs: theirs.map((e) => [e.kind, e.on]) });
  if (got === null) return { asked: true, apart, say };
  const d = JSON.parse(got);
  return { asked: false, apart, say, bad: !apart ? "both changed one thing, and nobody was asked" : seen(d, true) !== seen(a, true) ? "not what the two did" : null, got: d, want: file(a), of: [base, file(m), file(t)] };
}
{
  // (…and with pages reversed, copied, put in another's place and rewritten, most without ids: more often asked, never wrong)
  const more = (s) => { const x = run(s, true); return x.bad ? { why: x.bad, ...x.say(), ...(process.env.MORE ? { got: x.got, want: x.want, of: x.of } : {}) } : x.asked ? null : true; };
  if (process.env.MORE) console.log(JSON.stringify(more(Number(process.env.MORE)), null, 1));
  const l = Array.from({ length: process.env.SEED || process.env.MORE ? 0 : Number(process.env.RUNS ?? 6000) }, (_, i) => more(i + Number(process.env.FROM ?? 1))), wrong = l.filter((x) => x?.why), joined = l.filter((x) => x === true).length;
  if (l.length) ok("BM-random-pages", !wrong.length && joined > l.length * 0.2, "two writers of pages without ids, reversed, copied, replaced and rewritten: each change on its page, or asked", { joined, wrong: wrong.length, of: l.length, some: wrong.slice(0, 4) });
}
{
  const one = process.env.SEED, from = one ? Number(one) : Number(process.env.FROM ?? 1), runs = one ? 1 : Number(process.env.RUNS ?? 6000), bad = [], idle = [];
  let asked = 0, apart = 0;
  const t = performance.now();
  for (let s = from; s < from + runs; s++) {
    const x = run(s);
    if (x.apart) apart++;
    if (x.asked && x.apart) { asked++; idle.push(x.say()); }
    if (x.bad) bad.push({ why: x.bad, ...x.say(), ...(one ? { got: x.got, want: x.want, of: x.of } : {}) });
  }
  if (one) console.log(JSON.stringify([bad, idle], null, 1));
  if (process.env.IDLE) for (const x of idle.slice(0, 25)) console.log(JSON.stringify(x));
  console.log(`seeds ${from} to ${from + runs - 1}: ${apart} with nothing in common, of them ${asked} asked about; ${Math.round(performance.now() - t)} ms${bad.length ? `; wrong: ${bad.slice(0, 40).map((x) => x.seed).join(" ")}` : ""}`);
  ok("BM-random", !bad.length, "two writers at random: what each did is on the board, or the person is asked", bad.slice(0, 4));
  if (!one) ok("BM-random-joined", asked < apart * 0.1, "…and seldom asked where the two did nothing to the same thing", { asked, apart });
}
console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
