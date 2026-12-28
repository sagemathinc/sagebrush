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
    now: (p) => dec.decode(f.get(p)), theirs: (p, t) => f.set(p, enc.encode(t)),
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
// ---- its code run where the person has it open (page/run-board.ts, a stand-in here)
{
  const L = place({ "/s.board.json": JSON.stringify(base({ nodes: [{ id: "k", code: "1/0" }, { id: "m", code: "2" }] })) }), got = [];
  let may = "write", answer = { items: [{ id: "k", page: 1, state: "failed", output: "x".repeat(20000) + "ZeroDivisionError" }, { id: "m", page: 1, state: "", output: "" }] };
  const T = (o = {}) => fileTools({ locations: () => [L], may: () => may, chat: "c1", author: () => null, boardCheck: () => import("../../board/agent-check.ts"), runBoard: async (chat, loc, path, text, ids) => { got.push([chat, path, ids]); return answer; }, ...o });
  const run = (a = {}, o) => T(o).call("whiteboard_run", { path: "lite:/s.board.json", ...a }, new AbortController().signal);
  let r = await run();
  ok(!r.isError && /"k": failed\nx+\n…\[\d+ characters left out\]…\nx+ZeroDivisionError\n"m": ran, no text output$/.test(r.text) && r.text.length <= RESULT_MAX && got[0].join() === "c1,/s.board.json,", "run: each item's state and output, a long one cut in its middle", r.text.slice(-300));
  await run({ ids: ["m"] });
  ok(got[1][2].join() === "m", "only the items asked", got);
  answer = { why: "it isn't open" };
  r = await run(); ok(r.isError && /it isn't open\.$/.test(r.text), "why it wasn't run: said", r.text);
  may = "read"; const n = got.length;
  r = await run(); ok(r.isError && got.length === n, "a place it may only read: not run", r.text);
  may = "write"; r = await run({}, { chat: undefined }); ok(r.isError && got.length === n, "no chat known: not run", r.text);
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
