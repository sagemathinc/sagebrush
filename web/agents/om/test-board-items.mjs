// ci: web-runner order=612 runner=bun
// An agent reads and changes a whiteboard item by item (whiteboard_read, whiteboard_edit: file-tools.ts with
// board/agent-items.ts): a page's items and edges, one a line, or only those with some words; a change by id that leaves
// everything else as it was; a new item put where nothing is; what lies on something said; refused without the revision
// read, as edit is; an item's bad id, edge or group refused with nothing written.
//   bun web/agents/om/test-board-items.mjs
import { fileTools, FILE_TOOLS, FILE_TOOLS_LEAN } from "./file-tools.ts";
import { RESULT_MAX } from "./harness.ts";

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
function place(files) {
  const f = new Map(Object.entries(files).map(([p, t]) => [p, enc.encode(t)]));
  return {
    id: "lite", label: "lite", kind: "machine", caps: { history: true }, place: { name: "lite" },
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list() { return [...f].map(([path, b]) => ({ path, kind: "file", size: b.length, mtime_ms: 0, version: "1" })); },
    async read(p) { return { bytes: f.get(p).slice(), version: "1", sha256: await sha(f.get(p)) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: "1" } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base) { const now = await sha(f.get(p)); if (now !== base) return { conflict: true, current: { version: "1", sha256: now } }; f.set(p, bytes.slice()); return { ok: true, version: "1", sha256: await sha(bytes) }; },
    async create() { throw new Error("no"); },
    now: (p) => dec.decode(f.get(p)), theirs: (p, t) => f.set(p, enc.encode(t)), raw: (p, b) => f.set(p, b), bytes: (p) => f.get(p),
  };
}
const rig = (doc, may = "write") => {
  const was = typeof doc === "string" ? doc : JSON.stringify(doc), L = place({ "/s.board.json": was, "/n.md": "x" });
  const T = fileTools({ locations: () => [L], may: () => may, author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }), boardCheck: () => import("../../board/agent-check.ts") });
  const call = (n, a) => T.call(n, { path: "lite:/s.board.json", ...a }, new AbortController().signal);
  const edit = async (a) => { const r = await call("whiteboard_read", {}); return call("whiteboard_edit", { expected_revision: /revision (sha256:\w+)/.exec(r.text)[1], ...a }); };
  return { L, was, call, edit, doc: () => JSON.parse(L.now("/s.board.json")) };
};
const base = (more = {}) => ({ format: "sagebrush-board", version: 1, title: "Sums", seed: "00ff", own: { kept: [1, 2] }, nodes: [{ id: "a", title: "Question", text: "Which primes are $a^2+b^2$?", x: 0, y: 0, w: 260 }, { id: "b", text: "Those that are 1 mod 4", x: 400, y: 0, w: 260, odd: "kept" }], edges: [{ from: "a", to: "b", label: "so" }], ...more });

// ---- the tools' cost: both under 600 characters of words, none of it for a small model
{
  const two = FILE_TOOLS.filter((t) => /^whiteboard_/.test(t.name));
  ok(two.length === 3 && two.reduce((n, t) => n + t.doc.length, 0) <= 600 && !FILE_TOOLS_LEAN.some((t) => /^whiteboard_/.test(t.name)), "the three tools' words under 600 characters, not among the small models' tools", two.map((t) => t.doc.length));
}
// ---- read
{
  const { call } = rig(base());
  let r = await call("whiteboard_read", {});
  ok(!r.isError && /^\(revision sha256:\w{16}\) lite:\/s\.board\.json: "Sums": 2 items, 1 edge\n\{"id":"a".*  box 0,0 260×\d+\n\{"id":"b".*\nedge \{"from":"a","to":"b","label":"so"\}$/.test(r.text), "read: a line an item with its box, then the edges", r.text);
  r = await call("whiteboard_read", { find: "1 MOD" });
  ok(/1 with those words\n\{"id":"b"/.test(r.text) && !/"id":"a"/.test(r.text), "find: only the items with those words, any case", r.text);
  r = await call("whiteboard_read", { page: 2 });
  ok(r.isError && /page is a number from 1 to 1/.test(r.text), "a page that isn't there: said", r.text);
  r = await call("whiteboard_read", { path: "lite:/n.md" });
  ok(r.isError && /isn't a whiteboard/.test(r.text), "another file: said", r.text);
}
// ---- a large board, a page at a time, a typo found and put right in few characters
{
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: "n" + i, title: "Note " + i, text: i === 170 ? "The Riemann hypotesis" : "Text of note " + i, x: (i % 10) * 300, y: Math.floor(i / 10) * 200 }));
  const { call, edit, doc } = rig(base({ nodes, edges: [] }));
  const got = []; let offset, calls = 0;
  for (;;) { const r = await call("whiteboard_read", offset ? { offset } : {}); calls++; ok(r.text.length <= RESULT_MAX, `answer ${calls} fits (${r.text.length})`); got.push(...r.text.matchAll(/^\{"id":"(\w+)"/gm)); offset = Number(/offset (\d+)/.exec(r.text)?.[1]); if (!offset || calls > 20) break; }
  ok(got.map((m) => m[1]).join() === nodes.map((n) => n.id).join(), "read on by offset: every item once, in order", { n: got.length, calls });
  const f = await call("whiteboard_read", { find: "hypotesis" }), e = await edit({ items: [{ id: "n170", text: "The Riemann hypothesis" }] });
  ok(!e.isError && f.text.length + e.text.length < 700 && doc().nodes[170].text === "The Riemann hypothesis" && doc().nodes[170].title === "Note 170", "a typo in one of 200: found and put right in under 700 characters", [f.text, e.text]);
}
// ---- change, add, remove; the rest as it was
{
  const { edit, doc, L, was } = rig(base());
  let r = await edit({ items: [{ id: "b", text: "Fermat's", title: "Answer", w: null }] });
  const want = base(); want.nodes[1] = { id: "b", text: "Fermat's", x: 400, y: 0, odd: "kept", title: "Answer" };
  ok(!r.isError && JSON.stringify(doc()) === JSON.stringify(want) && L.now("/s.board.json") === JSON.stringify(want), "an item changed by id, a null field taken out, all else as it was, compact as it was", r.text);
  r = await edit({ items: [{ id: "c", text: String.raw`$\frac{p-1}{2}$ squares`, below: "a" }], edges: [{ from: "a", to: "c" }, { from: "a", to: "b", label: null }] });
  const c = doc().nodes.find((n) => n.id === "c");
  ok(!r.isError && c.x === 0 && c.y > 60 && c.below === undefined && /added c, added the edge a → c, changed the edge a → b\. Drawn at: c 0,/.test(r.text) && !/lie on/.test(r.text) && doc().edges.length === 2 && doc().edges[0].label === undefined, "a new one below another, its edge, an edge's label taken out", r.text);
  r = await edit({ items: [{ id: "d", text: "last" }] });
  const d = doc().nodes.find((n) => n.id === "d");
  ok(!r.isError && d.x === 0 && d.y > c.y && !/lie on/.test(r.text), "a new one given no place: below everything", r.text);
  r = await edit({ items: [{ id: "d", x: 410, y: 5 }] });
  ok(!r.isError && /lie on each other: d and b/.test(r.text), "one put on another: written, and said", r.text);
  r = await edit({ items: [{ id: "d", text: "still there" }] });
  ok(!r.isError && !/lie on/.test(r.text), "one that lay there before: not said again", r.text);
  r = await edit({ remove: ["a"] });
  ok(!r.isError && /removed a with 2 edges/.test(r.text) && doc().edges.length === 0 && doc().nodes.map((n) => n.id).join() === "c,b,d", "removed with its edges", r.text);
  const now = L.now("/s.board.json");
  for (const [what, a, why] of [
    ["nothing to change", {}, /give items/], ["an id that isn't there, removed", { remove: ["zz"] }, /no item "zz"/], ["an edge to no item", { edges: [{ from: "b", to: "zz" }] }, /no item "zz"/],
    ["an item without an id", { items: [{ text: "x" }] }, /has an id/], ["a group that isn't one", { items: [{ id: "e", in: "b" }] }, /isn't a group/], ["one id twice", { items: [{ id: "e" }, { id: "e" }] }, /twice/],
    ["an unknown edge removed", { edges: [{ from: "c", to: "b", remove: true }] }, /no edge/], ["items not a list", { items: "x" }, /is a list/],
  ]) { r = await edit(a); ok(r.isError && why.test(r.text) && /Nothing was written/.test(r.text) && L.now("/s.board.json") === now, `${what}: refused, nothing written`, r.text); }
  ok(was !== now, "(the board had changed)");
}
// ---- groups, pages, a board that arranges itself
{
  const g = base({ nodes: [{ id: "g", kind: "group", title: "G", layout: "column", children: [{ id: "k", text: "one" }] }, { id: "z", text: "z" }], edges: [{ from: "k", to: "z" }] });
  const { call, edit, doc } = rig({ format: "sagebrush-board", version: 1, pages: [{ id: "p1", nodes: [{ id: "a", text: "x" }] }, { id: "p2", title: "Two", nodes: g.nodes, edges: g.edges }] });
  let r = await call("whiteboard_read", { page: 2 });
  ok(/"Two", page 2 of 2: 3 items, 1 edge/.test(r.text) && /"id":"k","text":"one","in":"g"\}/.test(r.text) && !/children/.test(r.text), "a page's items, those in a group naming it", r.text);
  r = await edit({ page: 2, items: [{ id: "m", text: "two", in: "g" }, { id: "n", text: "after k", below: "k" }, { id: "y", text: "free" }] });
  const p = doc().pages[1];
  ok(!r.isError && p.nodes[0].children.map((n) => n.id).join() === "k,n,m" && p.nodes[2].id === "y" && p.nodes[2].x === undefined && doc().pages[0].nodes.length === 1, "added in a group, after one in it, and free on a board that arranges itself (no place written)", r.text);
  r = await edit({ page: 2, remove: ["g"] });
  ok(!r.isError && /removed g and the 3 in it with 1 edge/.test(r.text) && doc().pages[1].nodes.map((n) => n.id).join() === "z,y", "a group removed with what's in it", r.text);
}
// ---- two edges the same way: the one meant, by its label
{
  const E = [{ from: "a", to: "b", label: "fast" }, { from: "a", to: "b", label: "slow", color: "red" }];
  const on = async (edges, change) => { const x = rig(base({ edges })), r = await x.edit({ edges: [change] }); return { r, edges: x.doc().edges, same: x.L.now("/s.board.json") === x.was }; };
  let g = await on(E, { from: "a", to: "b", label: "fast", remove: true });
  ok(!g.r.isError && JSON.stringify(g.edges) === JSON.stringify([E[1]]) && /removed the edge a → b "fast"\./.test(g.r.text), "one of two removed by its label: the other stays", [g.r.text, g.edges]);
  g = await on(E, { from: "a", to: "b", was: "fast", label: "faster" });
  ok(!g.r.isError && JSON.stringify(g.edges) === JSON.stringify([{ from: "a", to: "b", label: "faster" }, E[1]]), "one of two given another label: changed, none added", g.edges);
  g = await on(E, { from: "a", to: "b", label: "slow", color: "blue" });
  ok(!g.r.isError && g.edges.length === 2 && g.edges[1].color === "blue" && g.edges[0].color === undefined, "…or a colour, by the label it has", g.edges);
  for (const [what, edges, c, why] of [
    ["one of two removed, not said which", E, { remove: true }, /2 edges go a → b, "fast", "slow": say which with was/], ["another label, not said whose", E, { label: "faster" }, /no edge a → b "faster": there are 2, "fast", "slow"/],
    ["the only one, by another's label", [E[1]], { label: "fast", remove: true }, /no edge a → b "fast": there is one, "slow"/], ["two of one label that differ", [E[1], { ...E[1], color: "blue" }], { label: "slow", remove: true }, /change one with edit/],
  ]) { g = await on(edges, { from: "a", to: "b", ...c }); ok(g.r.isError && why.test(g.r.text) && g.same, `${what}: refused, nothing written`, g.r.text); }
  g = await on([E[0], E[0]], { from: "a", to: "b", remove: true });
  ok(!g.r.isError && g.edges.length === 1 && /one of 2/.test(g.r.text), "one of two that are the same in all: one removed", g.r.text);
}
// ---- a board whose list of pages is empty: the board itself
{
  const { edit, call, doc } = rig({ format: "sagebrush-board", version: 1, pages: [] }), r = await edit({ items: [{ id: "z", text: "Z" }] });
  ok(!r.isError && doc().nodes[0].text === "Z" && /"id":"z"/.test((await call("whiteboard_read", {})).text), "no pages in its list: the item is there", [r.text, doc()]);
}
// ---- below: in a group too; where the board places them, said
{
  const g = rig(base({ nodes: [{ id: "g", kind: "group", x: 0, y: 0, children: [{ id: "a", text: "One", x: 0, y: 0 }] }], edges: [] }));
  let r = await g.edit({ items: [{ id: "z", text: "Z", below: "a" }] });
  const z = g.doc().nodes[0].children[1], B = Object.fromEntries([...(await g.call("whiteboard_read", {})).text.matchAll(/"id":"(\w+)".*box (-?\d+),(-?\d+) (\d+)×(\d+)/g)].map((m) => [m[1], m.slice(2).map(Number)]));
  ok(!r.isError && z.x === 0 && z.y >= 60 && B.z[0] === B.a[0] && B.z[1] >= B.a[1] + B.a[3] && !/Not below|lie on/.test(r.text), "below one with a place in a group: under it", [r.text, B]);
  const auto = rig(base({ nodes: [{ id: "a", text: "One" }], edges: [] }));
  r = await auto.edit({ items: [{ id: "z", text: "Z", below: "a" }] });
  ok(!r.isError && /Drawn at: z 300,0 .*\nNot below, as the board places items without x and y itself: z \(below a\)\. Give both x and y\./.test(r.text), "below one the board places itself: said that it isn't", r.text);
}
// ---- what lies on what: in groups, a group moved, one that grew
{
  const G = (more) => ({ id: "g", kind: "group", x: 0, y: 0, children: [{ id: "a", text: "A" }], ...more });
  let x = rig(base({ nodes: [{ id: "b", text: "B", x: 0, y: 0 }], edges: [] })), r = await x.edit({ items: [G()] });
  ok(!r.isError && /lie on each other: a and b\. Move/.test(r.text), "a group added over a note: what's in it and the note, said", r.text);
  x = rig(base({ nodes: [{ id: "b", text: "B", x: 0, y: 0 }, G({ x: 1000 })], edges: [] })); r = await x.edit({ items: [{ id: "g", x: 0 }] });
  ok(!r.isError && /lie on each other: a and b\. Move/.test(r.text), "…moved over it", r.text);
  x = rig(base({ nodes: [{ id: "b", text: "B", x: 1000, y: 1000 }, G({ w: 2000, h: 1500, x: 3000 })], edges: [] })); r = await x.edit({ items: [{ id: "g", x: 0 }] });
  ok(!r.isError && /lie on each other: g and b\. Move/.test(r.text), "…only its frame", r.text);
  x = rig(base({ nodes: [G({ children: [{ id: "a", text: "A", x: 0, y: 0 }] }), { id: "b", text: "B", x: 0, y: 130 }], edges: [] })); r = await x.edit({ items: [{ id: "c", text: "C", in: "g", x: 0, y: 100 }] });
  ok(!r.isError && /lie on each other: .*\bb\b/.test(r.text), "one in a group that grew over another", r.text);
  r = await rig(base({ nodes: [G({ x: 1000 })], edges: [] })).edit({ items: [{ id: "c", text: "C", in: "g" }, { id: "s", kind: "sticker", emoji: "⭐", x: 1000, y: 0 }] });
  ok(!r.isError && !/lie on/.test(r.text), "in its group, and a sticker on it: nothing to say", r.text);
}
// ---- numbers JavaScript would write otherwise: read and kept as the file has them
{
  const N = `{"format":"sagebrush-board","version":1,"nodes":[{"id":"q","kind":"ask","text":"#n0: How many? \\"7.0\\"","type":"number","answer":9007199254740993,"tolerance":1.0,"x":0.0,"y":0},{"id":"b","text":"B","x":400,"y":0,"own":[1e400,-0,1E5]}]}`;
  for (const [how, text] of [["compact", N], ["over lines", N.replace(/,(?=\{"id")/, ",\n")]]) {
    const { L, edit, call } = rig(text), t = (await call("whiteboard_read", {})).text, r = await edit({ items: [{ id: "b", text: "B2 #n1:" }] }), now = L.now("/s.board.json");
    ok(!r.isError && /"answer":9007199254740993,"tolerance":1\.0,.*box 0,0/.test(t) && /\[1e400,-0,1E5\]/.test(t) && (how === "compact" ? now === text.replace('"B"', '"B2 #n1:"') : [/"answer": 9007199254740993,/, /"tolerance": 1\.0/, /\[1e400, -0, 1E5\]/, /"x": 0\.0/, /"#n0: How many\? \\"7\.0\\""/].every((x) => x.test(now))), `exact numbers, a file ${how}: read, and kept by a change beside them`, [t, now]);
    ok(/1 with those words/.test((await call("whiteboard_read", { find: "9007199254740993" })).text), "…and found");
  }
}
// ---- bytes that aren't text; a byte-order mark
{
  const { L, was, call } = rig(base()), bytes = enc.encode(was), at = was.indexOf("Those");
  bytes[at] = 0xe9; L.raw("/s.board.json", bytes);
  let r = await call("whiteboard_read", {});
  ok(r.isError && /isn't UTF-8 text/.test(r.text) && !/sha256/.test(r.text), "bytes that aren't UTF-8: not read, no revision", r.text);
  r = await call("whiteboard_edit", { expected_revision: "sha256:" + (await sha(bytes)).slice(0, 16), items: [{ id: "a", text: "x" }] });
  ok(r.isError && /isn't UTF-8 text/.test(r.text) && L.bytes("/s.board.json")[at] === 0xe9, "…nor changed", r.text);
  L.raw("/s.board.json", enc.encode("\ufeff" + was));
  const rev = /revision (sha256:\w+)/.exec((await call("whiteboard_read", {})).text)?.[1];
  r = await call("whiteboard_edit", { expected_revision: rev, items: [{ id: "a", text: "x" }] });
  ok(!r.isError && L.bytes("/s.board.json")[0] === 0xef && dec.decode(L.bytes("/s.board.json")) === was.replace("Which primes are $a^2+b^2$?", "x"), "a byte-order mark: read past, and kept", r.text);
}
// ---- items added at once land where they do one by one: also where the board arranges some of its own
{
  const auto = { nodes: [{ id: "a", text: "A" }, { id: "b", text: "B" }], edges: [{ from: "a", to: "b" }] };
  const items = [{ id: "p", text: "P", x: 0, y: 300 }, { id: "q", text: "Q" }];
  const { edit, doc } = rig(base(auto)), r = await edit({ items }), one = rig(base(auto));
  for (const it of items) await one.edit({ items: [it] });
  const at = (d) => d.nodes.map((n) => [n.id, n.x ?? null, n.y ?? null].join()).join(" ");
  ok(!r.isError && at(doc()) === at(one.doc()) && !/lie on/.test(r.text), "one with a place and one without, on a board that arranges a → b: as one by one, on nothing", [at(doc()), at(one.doc()), r.text]);
  // (many kinds of boards and additions, a fixed row of numbers)
  let s = 7; const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
  const bad = [];
  for (let k = 0; k < 60; k++) {
    const n = rnd(5), nodes = Array.from({ length: n }, (_, i) => ({ id: "o" + i, text: "word ".repeat(1 + rnd(20)), ...(rnd(3) ? { x: rnd(5) * 200, y: rnd(5) * 150 } : {}) })), g = { id: "g", kind: "group", title: "G", children: [{ id: "g1", text: "in it" }], ...(rnd(2) ? { x: 900, y: 0 } : {}) };
    const doc0 = base({ nodes: rnd(3) ? nodes : [...nodes, g], edges: n > 1 && rnd(2) ? [{ from: "o0", to: "o1" }] : [] });
    const more = Array.from({ length: 2 + rnd(4) }, (_, i) => ({ id: "n" + i, text: "new ".repeat(1 + rnd(30)), ...(rnd(2) ? { x: rnd(5) * 200, y: rnd(6) * 200 } : i && rnd(3) === 0 ? { below: "n" + (i - 1) } : {}) }));
    const A = rig(doc0), B = rig(doc0);
    await A.edit({ items: more }); for (const it of more) await B.edit({ items: [it] });
    if (at(A.doc()) !== at(B.doc())) bad.push([k, at(A.doc()), at(B.doc())]);
  }
  ok(!bad.length, "60 boards, some arranged by the board, some with groups: at once as one by one", bad.slice(0, 2));
}
// ---- numbers found by value, however written; a text that looks like the mark numbers are kept with; an empty pages list
{
  const raw = (n) => `{"format":"sagebrush-board","version":1,"title":"T","nodes":[${n}],"edges":[]}`;
  const found = async (n, find) => /^\{"id":"m"/m.test((await rig(raw(`{"id":"m","text":"M","x":0,"y":0,"v":${n}}`)).call("whiteboard_read", { find })).text);
  const yes = [["1.25E-3", "1.25E-3"], ["1.25E-3", "1.25e-3"], ["1.25E-3", "0.00125"], ["0.00125", "1.25E-3"], ["1.0", "1"], ["1", "1.0"], ["9007199254740993", "9007199254740993"], ["1e400", "1E400"], ["1e21", "1000000000000000000000"], ["-2.50", "-2.5"]];
  const no = [["9007199254740993", "9007199254740992"], ["1e400", "1e401"], ["12", "1"], ["-2.5", "2.5"], ["1e400", "Infinity"], ["1.5", "one"]];
  const wrong = []; for (const [n, f] of yes) if (!(await found(n, f))) wrong.push([n, f, "missed"]); for (const [n, f] of no) if (await found(n, f)) wrong.push([n, f, "found"]);
  ok(!wrong.length, "a number is found by its exact value, whichever way it or the search writes it", wrong);
  const m = rig(raw(String.raw`{"id":"m","text":"\u0023n0:25","x":0,"y":0,"v":1.0},{"id":"k","text":"\u0023n\u0031:7","x":400,"y":0}`)), r = await m.edit({ items: [{ id: "k", x: 500 }] });
  ok(!r.isError && m.doc().nodes[0].text === "#n0:25" && m.doc().nodes[1].text === "#n1:7" && m.L.now("/s.board.json").includes('"v":1.0'), "texts like the mark, written with escapes: still texts, the number as it was", m.L.now("/s.board.json"));
  const e = rig(base({ pages: [] })), r2 = await e.edit({ items: [{ id: "c", text: "C" }] });
  ok(!r2.isError && !("pages" in e.doc()) && e.doc().nodes.length === 3 && !/Problems/.test(r2.text), "an empty list of pages beside the items: gone with the first change, nothing wrong", r2.text);
}
// ---- many at once: every place that fits
{
  const add = (n) => Array.from({ length: n }, (_, i) => ({ id: "n" + i, text: "N" + i, x: 300 * i, y: 0 }));
  let r = await rig(base({ nodes: [], edges: [] })).edit({ items: add(13) });
  ok(!r.isError && /n12 3600,0 260×60\./.test(r.text), "thirteen added: each one's place said", r.text);
  r = await rig(base({ nodes: [], edges: [] })).edit({ items: add(1000) });
  ok(!r.isError && /; and \d+ more, which whiteboard_read gives\./.test(r.text) && r.text.length < RESULT_MAX, "a thousand: as many as an answer holds", r.text.length);
}
// ---- its code run where the person has it open (page/run-board.ts, a stand-in here)
{
  const L = place({ "/s.board.json": JSON.stringify(base({ nodes: [{ id: "k", code: "1/0" }, { id: "m", code: "2" }] })) }), got = [];
  let may = "write", meanwhile = null, answer = { items: [{ id: "k", page: 1, state: "failed", output: "x".repeat(20000) + "ZeroDivisionError" }, { id: "m", page: 1, state: "", output: "" }] };
  const T = (o = {}) => fileTools({ locations: () => [L], may: () => may, chat: "c1", author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }), boardCheck: () => import("../../board/agent-check.ts"), runBoard: async (chat, loc, path, text, ids, ok) => { got.push([chat, path, ids]); if (meanwhile) { meanwhile(); const why = ok(); if (why) return { why }; } return answer; }, ...o });
  const run = (a = {}, o) => T(o).call("whiteboard_run", { path: "lite:/s.board.json", ...a }, new AbortController().signal);
  let r = await run();
  ok(!r.isError && /"k": failed\nx+\n…\[\d+ characters left out\]…\nx+ZeroDivisionError\n"m": ran, no text output$/.test(r.text) && r.text.length <= RESULT_MAX && got[0].join() === "c1,/s.board.json,", "run: each item's state and output, a long one cut in its middle", r.text.slice(-300));
  await run({ ids: ["m"] });
  ok(got[1][2].join() === "m", "only the items asked", got);
  answer = { why: "it isn't open" };
  r = await run(); ok(r.isError && /it isn't open\.$/.test(r.text), "why it wasn't run: said", r.text);
  answer = { items: [] }; meanwhile = () => { may = "read"; };
  r = await run(); ok(r.isError && /Its code wasn't run\.$/.test(r.text), "allowed to read only by the time it would run: not run", r.text);
  meanwhile = null; const n = got.length;
  r = await run(); ok(r.isError && got.length === n, "a place it may only read: not run", r.text);
  may = "write";
  const C = Object.assign(place({ "/Cloud/V/s.board.json": JSON.stringify(base({ nodes: [{ id: "k", code: "1" }] })) }), { id: "browser", label: "This browser", kind: "browser", place: { name: "browser" } });
  r = await T({ locations: () => [C] }).call("whiteboard_run", { path: "browser:/Cloud/V/s.board.json" }, new AbortController().signal);
  ok(r.isError && /holds Cloud volumes/.test(r.text) && got.length === n, "a Cloud volume's folder, which agents don't change: not run", r.text);
  r = await run({}, { chat: undefined }); ok(r.isError && got.length === n, "no chat known: not run", r.text);
}
// ---- the guards: the revision read, what this chat may change, a file laid out by hand
{
  const { L, call } = rig(base());
  let r = await call("whiteboard_edit", { items: [{ id: "a", text: "x" }] });
  ok(r.isError && /expected_revision/.test(r.text), "no revision: refused", r.text);
  const rev = /revision (sha256:\w+)/.exec((await call("whiteboard_read", {})).text)[1];
  L.theirs("/s.board.json", JSON.stringify(base({ title: "Theirs" })));
  r = await call("whiteboard_edit", { expected_revision: rev, items: [{ id: "a", text: "x" }] });
  ok(r.isError && /changed since you read it/.test(r.text) && /Theirs/.test(L.now("/s.board.json")), "changed since: refused, the person's change kept", r.text);
  const ro = rig(base(), "read");
  r = await ro.edit({ items: [{ id: "a", text: "x" }] });
  ok(r.isError && ro.L.now("/s.board.json") === ro.was, "a place it may only read: refused", r.text);
  const own = rig(JSON.stringify(base(), null, 2) + "\n");
  r = await own.edit({ items: [{ id: "a", text: "x" }] });
  ok(!r.isError && own.doc().nodes[0].text === "x" && own.L.now("/s.board.json").split("\n").length > 3 && own.L.now("/s.board.json").endsWith("\n"), "a file laid out over lines stays so, in the page's own form", own.L.now("/s.board.json").slice(0, 200));
}
console.log(`${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
