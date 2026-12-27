// ci: web-browser/board-unit.1 order=90 runner=bun
// Three documents merged by records (cached.ts merge3): what one side
// changed is taken; what both changed, ours, and listed; records added or
// removed on one side are; an item whose page or group the other side
// removed goes to the first page or the top level; pictures merge by name.
//   bun web/board/test-merge.mjs
import { fromRecords, toRecords } from "./history.ts";
import { merge3, records } from "./cached.ts";
import { canonical, formatError } from "./doc.ts";

const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const copy = (x) => JSON.parse(JSON.stringify(x));
const node = (d, id) => {
  const all = (ns) => ns.flatMap((n) => [n, ...(n.children ? all(n.children) : [])]);
  return all(d.pages ? d.pages.flatMap((p) => p.nodes ?? []) : d.nodes ?? []).find((n) => n.id === id);
};

const BASE = {
  title: "Base",
  images: { a: { w: 10, h: 10 } },
  nodes: [
    { id: "a", title: "A", text: "alpha", x: 0, y: 0 },
    { id: "b", title: "B", x: 300, y: 0 },
    { id: "c", title: "C", x: 600, y: 0 },
    { id: "g", kind: "group", title: "G", children: [{ id: "m", title: "M" }], x: 0, y: 400 },
  ],
  edges: [{ from: "a", to: "b" }],
};

// Insertions stay in the gap selected by each tab, however many precede the next old page.
{
  const pages = s => ({ pages: s.split(",").map(id => ({ id, nodes: [] })) });
  for (const [base, a, b, want] of [["p,z", "p,t1,z", "p,z,t2", "p,t1,z,t2"], ["p,q", "p,t1,t2,q", "p,t3,q", "p,t1,t2,t3,q"]]) {
    for (const [x, y] of [[a, b], [b, a]]) {
      const { doc, conflicts } = merge3(pages(base), pages(x), pages(y));
      check(!conflicts.length && doc.pages.map(p => p.id).join() === want, "pages added to " + base + " stay in their gaps in order: " + doc.pages.map(p => p.id));
    }
  }
}
{
  const canvas = { nodes: [{ id: "n", text: "base" }] };
  const add = (id, nodes) => ({ pages: [{ id: "page-1", title: "Page 1", nodes }, { id, nodes: [] }] });
  for (const nodes of [[], [{ id: "n", text: "edited" }]]) {
    const a = add("t1", canvas.nodes), b = add("t2", nodes);
    for (const [x, y] of [[a, b], [b, a]]) {
      const { doc, conflicts } = merge3(canvas, x, y);
      check(!conflicts.length && doc.pages.length === 3 && doc.pages[0].nodes.length === nodes.length && doc.pages[0].nodes[0]?.text === nodes[0]?.text, "the promoted canvas keeps a concurrent " + (nodes.length ? "edit" : "deletion"));
    }
  }
}
// Concurrent additions at the same place. Reverse the arguments so an insertion-order tie cannot pass.
{
  const page = id => ({ id, nodes: [] }), note = id => ({ id }), group = id => ({ id, kind: "group", children: [note("n" + id)] });
  const arrow = (from, label) => ({ from, to: "c", label });
  const added = (id, named) => named ? page(id) : { title: id, nodes: [note(id)] };
  const side = (id, named) => ({ pages: [
    { id: "p", nodes: [note("a"), group(id), note("b"), { id: "g", kind: "group", children: [note(id + "1"), note("c")] }],
      edges: [arrow(id === "L" ? "a" : "b", id), arrow("a", "old")] },
    added(id, named), page("q"),
  ] });
  const base = { pages: [{ id: "p", nodes: [note("a"), note("b"), { id: "g", kind: "group", children: [note("c")] }], edges: [arrow("a", "old")] }, page("q")] };
  for (const [a, b] of [["R", "L"], ["L", "R"]]) {
    for (const named of [true, false]) {
      const { doc, conflicts } = merge3(base, side(a, named), side(b, named)), p = doc.pages[0];
      check(!conflicts.length && doc.pages.map(r => r.id ?? r.title).join() === "p,L,R,q" &&
        p.nodes.map(n => n.id).join() === "a,L,R,b,g" && node(p, "g").children.map(n => n.id).join() === "L1,R1,c" &&
        p.edges.map(e => e.label).join() === "L,R,old", "same gap, " + a + " first, page ids " + named + ": " + JSON.stringify(doc));
    }
    for (const old of [[], [arrow("a", "old")]]) {
      const board = edges => ({ nodes: [note("a"), note("c")], edges });
      const more = label => board([arrow("a", label), ...old]);
      const { doc, conflicts } = merge3(board(old), more(a), more(b));
      check(!conflicts.length && doc.edges.map(e => e.label).join() === (old.length ? "L,R,old" : "L,R"),
        "different arrows inserted between the same ends: " + JSON.stringify(doc.edges));
    }
  }
}

// Each group can move under any other group or to the root. Keep all 125 acyclic assignments.
// Compare all ordered pairs, with Add page in neither, either or both tabs, against a parent map.
{
  const ids = ["D", "C", "B", "A"], choices = ["", ...ids], trees = [];
  for (let i = 0; i < choices.length ** ids.length; i++) {
    let n = i, count = 0;
    const parents = Object.fromEntries(ids.map(id => {
      const p = choices[n % choices.length];
      n = Math.floor(n / choices.length);
      return [id, p];
    }));
    const build = p => ids.filter(id => parents[id] === p).map(id => {
      count++;
      return { id, kind: "group", children: [{ id: "n" + id, text: id }, ...build(id)] };
    });
    const nodes = build("");
    if (count === ids.length) trees.push({ parents, nodes });
  }
  // A new group in the first slot of each tab must precede the old groups in id order.
  const tab = (tree, id, add) => {
    const nodes = [{ id, kind: "group", children: [] }, ...tree.nodes];
    return add ? { pages: [{ id: "page-1", title: "Page 1", nodes }, { id: "page-" + id, nodes: [] }] } : { nodes };
  };
  let pairs = 0;
  for (const a of trees) for (const b of trees) {
    // On a direct conflict ours wins. For each loop, the least id on the loop becomes a root.
    const parent = Object.fromEntries(ids.map(id => [id, a.parents[id] || b.parents[id]])), cuts = new Set();
    for (const start of ids) {
      let least = start, p = parent[start];
      for (let i = 0; p && i < ids.length; i++) {
        if (p === start) { cuts.add(least); break; }
        if (p < least) least = p;
        p = parent[p];
      }
    }
    for (const left of [false, true]) for (const right of [false, true]) {
      const { doc, conflicts } = merge3({ nodes: trees[0].nodes }, tab(a, "R", left), tab(b, "L", right));
      const rows = toRecords(doc).filter(r => r.type === "item");
      if ((doc.pages?.length ?? 1) !== 1 + Number(left) + Number(right) || rows.length !== 10 ||
          (doc.pages?.[0] ?? doc).nodes.slice(0, 2).map(n => n.id).join() !== "L,R" ||
          conflicts.filter(c => c.cycle).map(c => c.id).sort().join() !== [...cuts].sort().join() ||
          ids.some(id => rows.find(r => r.id === id)?.parent !== (cuts.has(id) ? "" : parent[id]) ||
            rows.find(r => r.id === "n" + id && r.text === id)?.parent !== id)) {
        throw Error(JSON.stringify({ a: a.parents, b: b.parents, left, right, doc, conflicts }));
      }
      pairs++;
    }
  }
  check(pairs === 62500, "all pairs of four-group moves and Add page choices: " + pairs);
}

// Both tabs add a page after moving one group into the other. The smallest
// key in the cycle becomes a root, whichever tab receives the change.
{
  const group = (id, ...children) => ({ kind: "group", id, children: [{ id: "note" + id, text: id }, ...children] });
  const base = { nodes: [group("B"), group("A")] };
  const add = (id, g) => ({ pages: [{ id: "page-1", title: "Page 1", nodes: [g] }, { id, nodes: [] }] });
  const left = add("t1", group("B", group("A"))), right = add("t2", group("A", group("B")));
  for (const [a, b] of [[left, right], [right, left]]) {
    const { doc, conflicts } = merge3(base, a, b);
    check(doc.pages.length === 3 && doc.pages[0].nodes[0]?.id === "A" && node(doc, "A")?.children.some(n => n.id === "B") &&
      node(doc, "noteA")?.text === "A" && node(doc, "noteB")?.text === "B", "opposite group moves before Add page keep both groups and their notes");
    check(conflicts.length === 1 && conflicts[0].page === "page-1" && conflicts[0].id === "A" && conflicts[0].field === "parent", "one parent conflict at A");
  }

  // A path into a cycle isn't part of it. Two pages can reuse the same ids.
  const pages = (...nodes) => ({ pages: nodes.map((n, i) => ({ id: "p" + i, nodes: n })) });
  const flat = [group("A"), group("B"), group("C"), group("D")];
  const x = [group("D", group("C")), group("B", group("A"))], y = [group("C", group("B", group("D"))), group("A")];
  for (const [a, b] of [[x, y], [y, x]]) {
    const { doc, conflicts } = merge3(pages(flat, flat), pages(a, a), pages(b, b));
    check(doc.pages.every(p => p.nodes.length === 1 && p.nodes[0].id === "B" && node(p, "noteA") && node(p, "noteD")) &&
      conflicts.filter(c => c.field === "parent").map(c => c.page + c.id).sort().join() === "p0B,p1B", "cut only within each page's three-group cycle");
  }
}

// A deleted page's surviving items normally move to the first page. A
// repeated group id would join two trees, possibly closing a cycle.
{
  const g = (id, ...children) => ({ id, kind: "group", children });
  const p = (id, ...nodes) => ({ id, nodes });
  const base = { pages: [p("p", g("A", g("B"))), p("q"), p("r")] };
  const left = { pages: [base.pages[0], p("q", g("B", g("A", { id: "n" }))), p("r")] };
  const right = { pages: [base.pages[0], p("r")] };
  for (const [a, b] of [[left, right], [right, left]]) {
    const { doc } = merge3(base, a, b);
    check(doc.pages.find(page => page.id === "q")?.nodes[0]?.id === "B" && node(doc, "n") && node(doc.pages[0], "B"), "keep groups with the same ids on separate pages when one page was removed");
  }
}

// The original canvas can get a page id in just one tab. It is still
// the same A and B, even when their two moves create a longer cycle.
const itemIds = d => {
  const found = [];
  const walk = ns => { for (const n of ns) { found.push(n.id); if (n.kind === "group") walk(n.children); } };
  for (const p of d.pages ?? [d]) walk(p.nodes);
  return found.sort();
};
{
  const group = (id, ...children) => ({ id, kind: "group", children });
  const A = (...more) => group("A", { id: "a", text: "alpha" }, ...more);
  const B = (...more) => group("B", { id: "b", text: "beta" }, ...more);
  const base = { nodes: [A(), B()] };
  const left = { pages: [{ id: "page-1", title: "Page 1", nodes: [B(A())] }, { id: "new", nodes: [] }] };
  const right = { nodes: [A(group("G", B()))] };
  for (const [a, b] of [[left, right], [right, left]]) {
    const { doc, conflicts } = merge3(base, a, b);
    check(doc.pages?.length === 2 && itemIds(doc).join() === "A,B,G,a,b" && node(doc, "a").text === "alpha" && node(doc, "b").text === "beta" &&
      doc.pages[0].nodes[0]?.id === "A" && conflicts.some(c => c.cycle && c.id === "A"), "only one Add page, opposite moves through a new group");
  }
}

// Removing the next-to-last page turns the survivor back into a canvas.
// Another tab's added page must stay distinct from that canvas.
{
  const first = { id: "p", nodes: [{ id: "a" }] }, second = { id: "q", nodes: [] };
  const base = { pages: [first, second] }, left = { nodes: first.nodes };
  const right = { pages: [first, second, { id: "r", nodes: [{ id: "b" }] }] };
  for (const [a, b] of [[left, right], [right, left]]) {
    const { doc } = merge3(base, a, b);
    check(doc.pages?.length === 2 && doc.pages[0].nodes[0]?.id === "a" && doc.pages[1].id === "r" &&
      doc.pages[1].nodes[0]?.id === "b", "a new page and its note beside the surviving canvas");
  }
}

// Page positions shift on insertion and deletion. Only a change in the
// relative order of surviving old pages is a reorder.
{
  const page = id => ({ id, title: "Page " + id, nodes: [{ id: "n" + id, text: id }] });
  const board = ids => ({ pages: Array.from(ids, page) });
  const order = d => d.pages?.map(p => p.id).join("") ?? "";
  const both = (base, left, right, name, ok) => {
    for (const [a, b] of [[left, right], [right, left]]) {
      const { doc, conflicts } = merge3(base, a, b);
      check(ok(doc, conflicts) && !formatError(doc), name + ": " + order(doc) + " with " + itemIds(doc));
    }
  };
  const base = board("abc"), remove = board("ac"), canvas = { nodes: page("a").nodes };
  both(base, board("bc"), board("caxb"), "reorder and insert across a deletion", d => order(d) === "caxb" && itemIds(d).join() === "nb,nc,nx");
  both(base, remove, board("abxc"), "insert and delete beside it", d => order(d) === "axc" && itemIds(d).join() === "na,nc,nx");
  both(base, remove, board("bc"), "different deletions", d => order(d) === "c" && itemIds(d).join() === "nc");
  both(board("ab"), canvas, { nodes: page("b").nodes }, "different deletions down to the canvas", d => !order(d) && !itemIds(d).length);
  both(board("ab"), canvas, board("axb"), "remove the last page and add one", d => order(d) === "ax" && itemIds(d).join() === "na,nx");
  const added = board("ab");
  added.pages[1].nodes.unshift({ id: "z", text: "new" });
  both(board("ab"), canvas, added, "added on the deleted page", d => order(d) === "a" && node(d, "z")?.text === "new" && !node(d, "nb"));
  const moved = board("ab");
  moved.pages[1].nodes.unshift(moved.pages[0].nodes.pop());
  both(board("ab"), canvas, moved, "cut to the deleted page", d => order(d) === "a" && itemIds(d).join() === "na");
  const edited = board("ab");
  edited.pages[1].nodes.unshift({ id: "first" });
  edited.pages[1].nodes[1].text = "changed";
  both(board("ab"), canvas, edited, "shift and edit on the deleted page", d => order(d) === "a" && node(d, "nb")?.text === "changed" && !!node(d, "first"));
  const renamed = board("ab");
  renamed.pages[1].title = "Revised";
  both(board("ab"), canvas, renamed, "rename against deletion", (d, c) => order(d) === "ab" && d.pages[1].title === "Revised" && c.some(x => x.page === "b"));
  both(board("ab"), canvas, board("ba"), "reorder against deletion", (d, c) => order(d) === "ba" && c.some(x => x.page === "b"));

  // Every round drops a page on one side. Mix in insertions, a second
  // deletion, a new or moved note, a rename or an actual reorder.
  let seed = 109;
  const pick = n => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  for (let i = 0; i < Number(process.argv[2] ?? 300); i++) {
    const ids = "abcdef".slice(0, 3 + pick(4)), gone = ids[pick(ids.length)];
    const old = board(ids), a = board(ids.replace(gone, "")), b = board(ids);
    const p = b.pages.find(p => p.id === gone), others = b.pages.filter(q => q !== p);
    const op = i % 6;
    if (op === 0) b.pages.splice(b.pages.indexOf(others[pick(others.length)]), 1);
    if (op === 1) p.nodes.splice(pick(2), 0, { id: "added", text: "added" });
    if (op === 2) p.nodes.splice(pick(2), 0, others[pick(others.length)].nodes.pop());
    if (op === 3) p.title = "Renamed";
    if (op === 4 && i % 12 === 4) b.pages.reverse();
    else if (op === 4) {
      const k = b.pages.indexOf(p);
      b.pages.splice(k, 1);
      b.pages.splice(k ? k - 1 : 1, 0, p);
    }
    b.pages.splice(pick(b.pages.length + 1), 0, page("x"));
    const wanted = b.pages.filter(q => q !== p || op === 3 || op === 4).map(q => q.id).join("");
    const notes = itemIds(b).filter(id => id !== "n" + gone).join();
    both(old, a, b, "random page edit " + i + " wants " + wanted, d => order(d) === wanted && itemIds(d).join() === notes &&
      (op !== 3 || d.pages.find(q => q.id === gone)?.title === "Renamed"));
  }
}

// A decoder can also receive raw history records without going through
// the cached merge. Repeated group ids must never expand the same subtree twice.
{
  const item = (id, parent, kind = "group") => ({ type: "item", page: "", id, parent, kind, pos: 0 });
  const decode = items => {
    const reports = [];
    const doc = fromRecords(records(items), r => reports.push(r));
    return { doc, reports };
  };
  const { doc, reports } = decode([item("B", ""), item("A", "B"), item("G", "A"), item("B", "G"), item("n", "B", "note")]);
  check(!formatError(doc) && itemIds(doc).length === 5 && itemIds(doc).filter(id => id === "n").length === 1 &&
    reports.some(r => r.field === "id"), "a repeated group id is separated and reported before linking children");
  const cycle = decode([item("X", "Y"), item("Y", "X"), item("z", "Y", "note")]);
  check(cycle.doc.nodes[0]?.id === "X" && itemIds(cycle.doc).join() === "X,Y,z" && cycle.reports.some(r => r.cycle), "the decoder roots and reports a disconnected cycle");
}

// Seeded three-tab edits. Place groups in random order under groups already
// placed, move items between pages, add and drop pages, groups and notes.
// These ids are unique across the board, so a cut to another page is a move.
// Run the longer form with bun web/board/test-merge.mjs 5000.
{
  let seed = 4781;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = xs => xs[Math.floor(random() * xs.length)];
  const groups = ["A", "B", "C", "D", "E"], notes = ["a", "b", "c", "d", "e"];
  const baseNodes = groups.map((id, i) => ({ kind: "group", id, children: [{ id: notes[i] }] }));
  const edit = (base, side) => {
    const pages = (base.pages ?? [{ id: "page-1" }]).map(({ id }) => ({ id, nodes: [] }));
    if (pages.length > 1 && random() < .5) pages.splice(Math.floor(random() * pages.length), 1);
    if (random() < .5) pages.splice(1, 0, { id: "new" + side, nodes: [] });
    if (random() < .5) pages.reverse();
    const places = pages.map(p => p.nodes), todo = [...groups, "g" + side];
    while (todo.length) {
      const id = todo.splice(Math.floor(random() * todo.length), 1)[0];
      if (random() < .1) continue;
      const children = [];
      pick(places).push({ id, kind: "group", children });
      places.push(children);
    }
    for (const id of [...notes, "n" + side]) if (random() >= .1) pick(places).push({ id, text: side });
    return pages.length === 1 ? { nodes: pages[0].nodes } : { pages };
  };
  const rounds = Number(process.argv[2] ?? 300);
  for (let i = 0; i < rounds; i++) {
    const base = i % 2 ? { nodes: baseNodes } : { pages: [{ id: "p", nodes: baseNodes.slice(0, 3) }, { id: "q", nodes: baseNodes.slice(3) }] };
    const tabs = ["l", "r", "s"].map(side => edit(base, side)), old = new Set(itemIds(base));
    const lists = tabs.map(d => new Set(itemIds(d)));
    for (const order of [[0,1,2], [1,0,2], [0,2,1], [2,0,1], [1,2,0], [2,1,0]]) {
      let doc = tabs[order[0]];
      for (let j = 1; j < order.length; j++) {
        doc = merge3(base, doc, tabs[order[j]]).doc;
        const sides = order.slice(0, j + 1).map(n => lists[n]);
        const got = itemIds(doc), kept = new Set(got);
        const missing = [...new Set(sides.flatMap(s => [...s]))].filter(id => (!old.has(id) || sides.every(s => s.has(id))) && !kept.has(id));
        check(!missing.length && kept.size === got.length && got.every(id => sides.some(s => s.has(id))) && !formatError(doc), "random " + i + " order " + order + " step " + j + ", missing " + missing + ", got " + got);
      }
    }
  }
}

// nothing changed: the same document
{
  const { doc, conflicts } = merge3(BASE, copy(BASE), copy(BASE));
  check(canonical(doc) === canonical(BASE) && !conflicts.length, "nothing changed: the same document");
}
// different items: both changes
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[0].title = "A ours";
  t.nodes[1].title = "B theirs";
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "a").title === "A ours" && node(doc, "b").title === "B theirs" && !conflicts.length, "changes to different items: both kept");
}
// the same item, different fields: both
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[0].x = 50;
  t.nodes[0].title = "A theirs";
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "a").x === 50 && node(doc, "a").title === "A theirs" && !conflicts.length, "the same item, different fields: both kept");
}
// the same field: ours, listed
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[0].text = "ours";
  t.nodes[0].text = "theirs";
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "a").text === "ours" && conflicts.length === 1 && conflicts[0].id === "a" && conflicts[0].field === "text", "the same field changed on both sides: ours, listed: " + JSON.stringify(conflicts));
}
// the same change on both sides: no conflict
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[2].title = t.nodes[2].title = "C both";
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "c").title === "C both" && !conflicts.length, "the same change on both sides: no conflict");
}
// added on one side, removed on the other
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes.push({ id: "n", title: "New ours", x: 900, y: 0 });
  t.nodes = t.nodes.filter((n) => n.id !== "c");
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "n")?.title === "New ours" && !node(doc, "c") && !conflicts.length, "an item added here and another removed there: both");
}
// removed here, changed there: kept, changed, listed
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes = o.nodes.filter((n) => n.id !== "b");
  o.edges = [];
  t.nodes[1].title = "B changed";
  const { doc, conflicts } = merge3(BASE, o, t);
  check(node(doc, "b")?.title === "B changed" && conflicts.some((c) => c.id === "b"), "removed here, changed there: kept as changed, listed");
}
// a group removed there, a member added to it here: at the top level
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[3].children.push({ id: "m2", title: "M2" });
  t.nodes = t.nodes.filter((n) => n.id !== "g");
  const { doc } = merge3(BASE, o, t);
  check(!node(doc, "g") && doc.nodes.some((n) => n.id === "m2"), "a group removed there, a member added to it here: the member at the top level: " + JSON.stringify(doc.nodes.map((n) => n.id)));
}
// pictures: by name
{
  const o = copy(BASE), t = copy(BASE);
  o.images.o = { w: 1, h: 2 };
  t.images.t = { w: 3, h: 4 };
  const { doc, conflicts } = merge3(BASE, o, t);
  check(doc.images?.a && doc.images?.o && doc.images?.t && !conflicts.length, "pictures added on both sides: all kept: " + JSON.stringify(doc.images));
}
// An arrow's number between its ends changes on a reorder or when the preceding arrow goes away.
for (const remove of [false, true]) {
  const base = { nodes: [{ id: "a" }, { id: "b" }], edges: ["first", "second"].map(label => ({ from: "a", to: "b", label })) };
  const moved = structuredClone(base), edited = structuredClone(base);
  if (remove) moved.edges.shift(); else moved.edges.reverse();
  edited.edges[1].line = "thick";
  for (const [a, b] of [[moved, edited], [edited, moved]]) {
    const { doc, conflicts } = merge3(base, a, b);
    check(!conflicts.length && doc.edges[0].line === "thick" && doc.edges[0].label === "second" &&
      (remove ? doc.edges.length === 1 : doc.edges.length === 2 && !doc.edges[1].line), "the second arrow keeps its edit after " + (remove ? "deletion" : "reordering") + ": " + JSON.stringify(doc.edges));
  }
  if (remove) {
    delete edited.edges[1].line;
    edited.edges[0].line = "dotted";
    const { doc, conflicts } = merge3(base, edited, moved);
    check(conflicts.length && doc.edges.length === 2 && doc.edges[0].label === "second" && !doc.edges[0].line &&
      doc.edges[1].label === "first" && doc.edges[1].line === "dotted", "deleting the edited arrow keeps the edit with a conflict, not on its neighbour");
  }
}
// edges: added on both sides
{
  const o = copy(BASE), t = copy(BASE);
  o.edges.push({ from: "b", to: "c" });
  t.edges.push({ from: "a", to: "c" });
  const { doc } = merge3(BASE, o, t);
  check(doc.edges.length === 3, "edges added on both sides: all: " + JSON.stringify(doc.edges));
}
// pages: an item added here to a page removed there goes to the first page
{
  const P = { title: "Paged", pages: [{ id: "p1", title: "One", nodes: [{ id: "x", title: "X" }] }, { id: "p2", title: "Two", nodes: [{ id: "y", title: "Y" }] }] };
  const o = copy(P), t = copy(P);
  o.pages[1].nodes.push({ id: "z", title: "Z" });
  t.pages = t.pages.slice(0, 1);
  const { doc } = merge3(P, o, t);
  check(doc.pages.length === 1 && doc.pages[0].nodes.some((n) => n.id === "z"), "an item added to a page removed there: on the first page: " + JSON.stringify(doc.pages.map((p) => p.nodes.map((n) => n.id))));
}
// the result is a clean document
{
  const o = copy(BASE), t = copy(BASE);
  o.nodes[0].title = "x";
  t.title = "Theirs";
  const { doc } = merge3(BASE, o, t);
  check(doc.title === "Theirs" && canonical(doc).startsWith('{\n  "format": "sagebrush-board"'), "the result is a document in canonical form");
}

console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f);
process.exit(fails.length ? 1 : 0);
