// ci: web-runner order=613 runner=bun
// An agent's whiteboard tools (web/agents/om/whiteboard-tools.ts, web/board/agent-ops.ts) on stand-in files: a board read as
// text with its items' ids; an item added, changed, moved, deleted by its id, a code item run on a copy; a field this
// doesn't know stays as it is; a text changed since it was read is never written over; the same leave as for a notebook; and
// at random, a person with the board open and an agent with all its tools: nothing goes that the agent hadn't been shown,
// and the board always opens.   bun web/agents/om/test-om-whiteboard.mjs   (SEEDS=n, SEED=one)
import { fileTools, FILE_TOOLS, FILE_TOOLS_LEAN, missedNotice } from "./file-tools.ts";
import * as whiteboards from "./whiteboard-tools.ts";
import { deleteFrom, parseBoard, readBoard, textOf } from "../../board/agent-ops.ts";
import { cleanDoc, layout, pageView } from "../../board/doc.ts";
import { takeIn } from "../../board/take.ts";
import { RESULT_MAX } from "./harness.ts";

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; if (fails < 30) console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); } };
const enc = new TextEncoder(), dec = new TextDecoder(), copy = (x) => JSON.parse(JSON.stringify(x));
const sha = (b) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
const f = new Map();
let between = null, asBy = [];
const L = {
  id: "browser", label: "This browser", kind: "browser", caps: { history: true }, place: { name: "browser" }, writable: () => true, status: () => "online", onChange: () => () => {},
  async list(dir) { const pre = dir === "/" ? "/" : dir + "/"; return [...f].filter(([p]) => p.startsWith(pre)).map(([p, b]) => ({ path: p, kind: "file", size: b.length })); },
  async read(p) { return { bytes: f.get(p).slice(), version: "1", sha256: sha(f.get(p)) }; },
  async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: "1" } : { path: p, missing: true })); },
  async writeIfUnchanged(p, bytes, base, by) { if (between) { const b = between; between = null; b(); } if (sha(f.get(p)) !== base) return { conflict: true, current: {} }; asBy.push(by); f.set(p, bytes.slice()); return { ok: true, version: "2", sha256: sha(bytes) }; },
  async create(p, bytes) { if (f.has(p)) throw new Error("exists"); f.set(p, bytes.slice()); return { path: p }; },
};
const P = "browser:/plan.board.json", FILE = "/plan.board.json";
const put = (d) => f.set(FILE, enc.encode(typeof d === "string" ? d : JSON.stringify(d))), get = () => JSON.parse(dec.decode(f.get(FILE)));
let may = "write", ran = [], answer = (cells) => cells.map(() => ({ ok: true, text: "42\n" }));
const author = { kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null };
const agent = (more = {}) => { const T = fileTools({ author: () => author, locations: () => [L], may: () => may, whiteboards: async () => whiteboards, runCells: async (cells, signal, mode) => { ran.push({ cells, mode, stopped: signal?.aborted }); return answer(cells); }, ...more }); return async (name, a = {}, signal = new AbortController().signal) => T.call(`whiteboard_${name}`, { path: P, ...a }, signal); };
const canon = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const node = (d, id) => { let out; const walk = (l) => { for (const n of l ?? []) { if (n.id === id) out = n; walk(n.children); } }; for (const p of d.pages ?? [d]) walk(p.nodes); return out; };
const PLAN = { format: "sagebrush-board", version: 1, title: "Week 3", mode: "sage", zoo: { later: [1, 2] }, nodes: [
  { id: "n1", title: "Plan", text: "Compute the rank first.\nThen the torsion.", x: 40, y: 60, w: 260, glow: "soft" },
  { id: "f1", kind: "group", title: "Steps", layout: "row", children: [{ id: "c1", code: "E = EllipticCurve([0,-1])" }, { id: "c2", code: "E.rank()", preview: { at: "2026-01-01T00:00:00Z", ms: 1, total: 1, outputs: [] } }] },
  { id: "s1", kind: "ink", points: [0, 0, 0.5, 9, 9, 0.5], x: 500, y: 20 }, { id: "p1", code: "1 + 1", mode: "python" },
], edges: [{ from: "n1", to: "f1", label: "then", curve: 3 }, { from: "c1", to: "c2" }], steps: [{ focus: ["n1", "c1"], say: "Look" }, { focus: "n1" }] };

// ---- the tools
{
  const notice = missedNotice(P);
  ok(notice.includes(P) && notice.includes("TimeTravel") && !/notebook/i.test(notice), "a missed board version says nothing about opening a notebook", notice);
  const own = FILE_TOOLS.filter((t) => t.name.startsWith("whiteboard_")), size = (l) => JSON.stringify(l.map((t) => ({ name: t.name, description: t.doc, parameters: { type: "object", properties: t.args, required: t.required } }))).length;
  ok(own.map((t) => t.name).join() === "whiteboard_read,whiteboard_add,whiteboard_change,whiteboard_delete,whiteboard_run", "the five tools", own.map((t) => t.name));
  ok(own.filter((t) => t.changes).length === 3, "add, change and delete are changes: asked for as a notebook's are");
  ok(own.reduce((n, t) => n + t.doc.length, 0) < 1200, "their descriptions are short", own.reduce((n, t) => n + t.doc.length, 0));
  ok(FILE_TOOLS_LEAN.filter((t) => t.name.startsWith("whiteboard_")).length === 3, "a small model has three of them");
  console.log(`descriptions: ${own.reduce((n, t) => n + t.doc.length, 0)} characters; with their fields as JSON ${size(own)}; lean ${size(FILE_TOOLS_LEAN.filter((t) => t.name.startsWith("whiteboard_")))}`);
}
// A read belongs to a file, page and item, with all its fields as they were then.
{
  const T = agent();
  put({ nodes: [{ id: "m", text: "Caption", code: "print(1)" }] });
  await T("read");
  put({ nodes: [{ id: "m", code: "print(1)" }] });
  const c = await T("change", { id: "m", text: "New caption" });
  ok(c.isError && node(get(), "m").code === "print(1)", "removing a caption cannot turn its edit into a code edit", c.text);
  put({ pages: [{ id: "one", nodes: [{ id: "a", text: "new" }] }, { id: "two", nodes: [{ id: "a", text: "old" }] }] });
  await T("read");
  const d = get(); d.pages[1].nodes[0].text = "new"; put(d);
  const p = await T("delete", { ids: ["a"], page: 2 });
  ok(p.isError && get().pages[1].nodes.length, "reading the same words on another page is not enough", p.text);
  put({ nodes: [{ kind: "ask", id: "q", input: "text", text: "Why?", answer: "old" }] });
  await T("read");
  const q = get(); q.nodes[0].answer = "a new answer"; put(q);
  const a = await T("delete", { ids: ["q"] });
  ok(a.isError && a.text.includes("a new answer") && get().nodes.length, "the new answer is shown before deletion", a.text);
  put({ nodes: [{ id: "a", text: "one" }, { id: "[a]", text: "two" }] });
  await T("read"); await T("change", { id: "[a]", text: "second" });
  ok(get().nodes.map((n) => n.text).join() === "one,second", "an id with brackets names exactly that item", get());
  const label = "x".repeat(2 * RESULT_MAX) + "tail";
  put({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b", label }] });
  const id = "a->b", start = await T("read", { id }), change = await T("change", { id, text: "new" }), drop = await T("delete", { ids: [id] });
  ok(!start.text.includes("tail") && change.isError && drop.isError && get().edges[0].label === label, "a cut arrow is neither replaced nor deleted", change.text.slice(0, 120));
  let part = start;
  for (let i = 0; i < 10; i++) { const at = /read on with offset (\d+)/.exec(part.text); if (!at) break; part = await T("read", { id, offset: Number(at[1]) }); }
  ok(part.text.includes("tail") && !(await T("change", { id, text: "new" })).isError, "once the rest is read the label can be changed", part.text.slice(-120));
  for (const value of ["9007199254740993", "1e400"]) {
    const raw = '{"nodes":[{"id":"n"}],"extra":' + value + '}';
    put(raw); const r = await T("change", { id: "n", x: 1, y: 2 });
    ok(r.isError && dec.decode(f.get(FILE)) === raw, "leaves a number it cannot keep exactly: " + value, r.text);
  }
  for (const [i, content] of ['{"version":2,"nodes":[]}', '{"nodes":[{"id":"n"},{"id":"n"}]}'].entries()) {
    const path = "/invalid" + i + ".board.json", result = await fileTools({ author: () => author, locations: () => [L], may: () => may, whiteboards: async () => whiteboards }).call("write", { path: "browser:" + path, content });
    ok(!f.has(path) && result.isError && /would|version|two items/.test(result.text), "refuses a board the editor would reject: " + i, result.text);
  }
}
{
  const T = agent(), id = "longer";
  put({ nodes: [{ id, text: "x".repeat(1006000) + "last word" }] });
  let offset = 0, result;
  for (let i = 0; i < 250; i++) {
    result = await T("read", { id, offset });
    const next = Number(/read on with offset (\d+)/.exec(result.text)?.[1]);
    if (!(next > offset)) break;
    offset = next;
  }
  ok(!result.isError && result.text.endsWith("last word") && !(await T("change", { id, text: "shorter" })).isError, "a note can be read to the end beyond a million characters", result.text.slice(-100));
  const pair = { from: "a", to: "b", label: "link" };
  put({ nodes: [{ id: "a" }, { id: "b" }], edges: [pair, pair] });
  await T("read");
  between = () => put({ ...get(), edges: [pair] });
  const r = await T("delete", { ids: ["a->b"] });
  ok(r.isError && get().edges.length === 1, "a retry cannot take the next identical arrow", r.text);
}
{
  const T = agent();
  put({ nodes: [{ id: "q", kind: "ask", input: "check", text: "Agree?", answer: true, note: "yes" }] });
  await T("read");
  const d = get(); d.nodes[0].note = "Only on weekdays."; put(d);
  const r = await T("delete", { ids: ["q"] });
  ok(r.isError && r.text.includes("Only on weekdays.") && get().nodes.length, "the person's note beside an answer must be shown too", r.text);
  put({ nodes: [], extra: "x".repeat(7999950) });
  const add = await T("add", { kind: "note", text: "just enough to go over" });
  ok(add.isError && !get().nodes.length, "a browser addition cannot leave an unreadable board", add.text);
}
// ---- read
{
  put(PLAN);
  const T = agent(), r = await T("read");
  ok(!r.isError && /Whiteboard "Week 3"; its code is Sage/.test(r.text) && /\[n1\] note, at 40,60, 260 wide "Plan"\n  \| Compute the rank first\.\n  \| Then the torsion\./.test(r.text), "a board as text: its items, with ids, places and texts", r.text);
  ok(/\[f1\] frame, placed by the board; a row "Steps"\n  \[c1\] code \(Sage\)/.test(r.text) && /\[s1\] pen stroke, at 500,20/.test(r.text) && /\[p1\] code \(Python\)/.test(r.text), "…a frame with what's in it, a stroke, a cell's own language", r.text);
  ok(/Arrows:\n  \[n1->f1\] "then"\n  \[c1->c2\]/.test(r.text), "…and its arrows, by ids of their own", r.text);
  const long = "word ".repeat(3000).trim();
  put({ ...PLAN, nodes: [...PLAN.nodes, { id: "long", text: long }] });
  const cut = await T("read"); let one = await T("read", { id: "long" }), all = "", n = 0;
  ok(/cut: 14999 characters in all; whole with id "long"/.test(cut.text) && cut.text.length <= RESULT_MAX, "a long text is cut, and it says so", cut.text.slice(-300));
  let c = await T("change", { id: "long", text: "short" });
  ok(c.isError && /haven't read the text of \[long\]/.test(c.text) && node(get(), "long").text === long, "…and isn't written over before it's read whole", c.text);
  for (;;) { ok(one.text.length <= RESULT_MAX, "one item fits an answer"); all += one.text.split("\n").slice(3).join("\n").replace(/\n\(more: .*$/, ""); const at = /read on with offset (\d+)/.exec(one.text)?.[1]; if (!at || ++n > 9) break; one = await T("read", { id: "long", offset: Number(at) }); }
  ok(all === long, "one item whole, part after part", [all.length, long.length]);
  c = await T("change", { id: "long", text: "short" });
  ok(!c.isError && node(get(), "long").text === "short", "…then it can be", c.text);
  put({ title: "Many", nodes: Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, text: `item number ${i} with some words` })), edges: [{ from: "m0", to: "m1", label: "last" }] });
  let got = "", o = 0; for (let i = 0; i < 20; i++) { const p = await T("read", { offset: o }); ok(p.text.length <= RESULT_MAX, "a part of a large board fits an answer"); got += p.text; const at = /read on with offset (\d+)/.exec(p.text)?.[1]; if (!at) break; o = Number(at); }
  ok(Array.from({ length: 300 }, (_, i) => got.split(`[m${i}] `).length === 2).every(Boolean) && /\[m0->m1\] "last"/.test(got), "a large board, part after part: every item once, the arrows last");
  put({ title: "Pages", pages: [{ title: "One", nodes: [{ id: "a", text: "first" }] }, { title: "Two", nodes: [{ id: "a", text: "second" }, { id: "b", text: "bee" }] }] });
  const pages = await T("read"), two = await T("read", { page: 2 });
  ok(/2 pages.*\n\nPage 1 "One":\n\[a\][^]*first\n\nPage 2 "Two":\n\[a\]/.test(pages.text) && !/first/.test(two.text) && /second/.test(two.text), "a board's pages, all or one", pages.text);
  c = await T("change", { id: "a", text: "x" });
  ok(c.isError && /on pages 1 and 2: give page/.test(c.text), "an id on two pages: asked which", c.text);
  c = await T("change", { id: "b", text: "wasp" });
  ok(!c.isError && get().pages[1].nodes[1].text === "wasp", "an id on one page is found there", c.text);
}
{
  put({ nodes: [{ id: "a", text: "Caption", image: "figure" }], images: { figure: { w: 240, h: 160 } } });
  const T = agent(), all = await T("read"), one = await T("read", { id: "a" });
  ok([all, one].every((r) => !r.isError && r.text.includes("Caption") && r.text.includes("picture") && r.text.includes("figure")),
    "a captioned picture is named both on the board and when read separately", [all.text, one.text]);
}
// ---- large boards
{
  const text = 'a "quote" ' + "9".repeat(10 * 1024 * 1024) + "\\", source = JSON.stringify({ nodes: [{ id: "n", text }] });
  const d = parseBoard(source.slice(0, -1) + ',"extra":123456789012345678901}'), back = textOf(d);
  ok(d.nodes[0].text === text && d.extra === 123456789012345680000 && JSON.parse(back).nodes[0].text === text && back.includes('"extra": 123456789012345678901'), "a 10 MiB string stays intact, and a number just after it is written back digit for digit");
}
{
  // Count visits, independent of the speed of the machine.
  let visits = 0;
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ get id() { visits++; return String(i); }, x: i, y: 0 }));
  const ids = Array.from({ length: 2500 }, (_, i) => String(2 * i)), d = { nodes, edges: [{ from: "0", to: "1" }, { from: "1", to: "3" }] };
  const seen = new Map(); readBoard(d, {}, seen, 1_000_000);
  visits = 0;
  deleteFrom(d, { ids }, seen, 6000);
  ok(d.nodes.length === 2500 && d.nodes.every((n, i) => n.id === String(2 * i + 1)) && d.edges.length === 1 && d.edges[0].from === "1" &&
    visits < 20 * 5000, "deleting 2500 of 5000 items looks up their ids in a few passes", { visits });
}
// ---- add, change, move, delete
{
  put(PLAN); asBy = [];
  const T = agent(); await T("read");
  let r = await T("add", { kind: "formula", text: "y^2 = x^3 - 1", x: 60, y: 80 }), d = get();
  ok(!r.isError && d.nodes.at(-1).text === "$$y^2 = x^3 - 1$$" && new RegExp(`Added formula \\[${d.nodes.at(-1).id}\\]`).test(r.text) && /It covers \[n1\]/.test(r.text), "a formula added; it's said that it covers a note", r.text);
  ok(JSON.stringify(asBy) === JSON.stringify([{ author }]), "…as this agent's change", asBy);
  const formula = d.nodes.at(-1).id;
  const changed = await T("change", { id: formula, text: "x^2" }), read = await T("read");
  ok(!changed.isError && read.text.includes(`[${formula}] formula,`) && read.text.includes("$$x^2$$"), "a formula edited in bare LaTeX still reads back as a formula", read.text);
  const rest = copy(d); rest.nodes.pop();
  ok(canon(rest) === canon(PLAN), "…and nothing else of the board is different, a field this doesn't know neither", rest);
  r = await T("add", { kind: "code", text: "E.torsion_order()", in: "f1" }); d = get();
  const c3 = node(d, "f1").children[2];
  ok(!r.isError && c3?.code === "E.torsion_order()" && c3.mode === undefined && /in frame \[f1\]/.test(r.text), "code added in a frame", r.text);
  r = await T("add", { kind: "arrow", from: "c2", to: c3.id, text: "next" });
  ok(!r.isError && r.text.includes(`[c2->${c3.id}]`) && get().edges.at(-1).label === "next", "an arrow added", r.text);
  r = await T("add", { kind: "arrow", from: "c2", to: c3.id });
  ok(r.text.includes(`[c2->${c3.id}#2]`), "a second one between the same two has an id of its own", r.text);
  r = await T("change", { id: `c2->${c3.id}`, text: "and then" });
  ok(get().edges.at(-2).label === "and then" && get().edges.at(-1).label === undefined, "an arrow's words changed", r.text);
  r = await T("change", { id: "c2", text: "E.rank(); E.gens()" });
  ok(node(get(), "c2").code === "E.rank(); E.gens()" && node(get(), "c2").text === undefined && !("preview" in node(get(), "c2")), "a code item's text is its code; the output kept of the old code goes", node(get(), "c2"));
  r = await T("change", { id: "n1", x: 300, y: 10, color: "#ffeeaa" });
  ok(node(get(), "n1").x === 300 && node(get(), "n1").text === PLAN.nodes[0].text && node(get(), "n1").glow === "soft", "a note moved: its text and what this doesn't know stay", r.text);
  r = await T("change", { id: "n1", in: "f1" });
  ok(node(get(), "f1").children.some((n) => n.id === "n1") && node(get(), "n1").x === undefined && get().edges.length === 4, "a note put in a frame, its arrows with it", get());
  r = await T("change", { id: "n1", in: "" });
  ok(get().nodes.some((n) => n.id === "n1"), "…and out of it", r.text);
  r = await T("change", { title: "Week 4" });
  ok(get().title === "Week 4" && get().mode === "sage", "the whiteboard's own title", r.text);
  for (const [name, a, why] of [["change", { id: "zz", text: "x" }, /no item \[zz\].*\[n1\]/], ["change", { id: "f1", in: "f1" }, /isn't a frame|into itself/], ["add", { kind: "note" }, /give text/], ["add", { kind: "note", text: "x", x: 3 }, /x and y together/], ["add", { kind: "arrow", from: "n1", to: "n1" }, /two different items/],
    ["add", { kind: "note", text: "x", color: "red;}" }, /CSS color/], ["change", { id: "s1", text: "x" }, /pen stroke has no text/], ["delete", { ids: ["f1"] }, /has 3 items in it/], ["change", { id: "n1", w: -4 }, /from 20/], ["add", { kind: "sheep", text: "x" }, /note, formula, code, arrow or frame/]]) {
    const was = dec.decode(f.get(FILE)); r = await T(name, a);
    ok(r.isError && why.test(r.text) && /Nothing was changed/.test(r.text) && dec.decode(f.get(FILE)) === was, `refused, with why, nothing changed: ${name} ${JSON.stringify(a)}`, r.text);
  }
  await T("read"); r = await T("delete", { ids: ["n1", "s1"] }); d = get();
  ok(!node(d, "n1") && !node(d, "s1") && !d.edges.some((e) => e.from === "n1") && JSON.stringify(d.steps) === '[{"focus":["c1"],"say":"Look"}]' && /arrow n1->f1/.test(r.text) && /TimeTravel has the version before/.test(r.text), "deleted: with its arrow, off the tour, and it's said", [r.text, d.steps]);
  r = await T("delete", { ids: ["f1"], with_contents: true });
  ok(!r.isError && !node(get(), "c1") && get().edges.length === 0 && /and the 3 items in it/.test(r.text), "a frame deleted with what's in it, when asked so", r.text);
  ok(JSON.stringify(get().zoo) === '{"later":[1,2]}', "…what this doesn't know is there to the end");
}
// ---- the person's texts
{
  put(PLAN);
  const T = agent(); await T("read");
  const d = copy(PLAN); d.nodes[0].text = "The person's new words."; put(d);
  let r = await T("change", { id: "n1", text: "the agent's" });
  ok(r.isError && /It is:\nThe person's new words\./.test(r.text) && node(get(), "n1").text === "The person's new words.", "a text the person changed since: not written over, and the agent gets it as it is", r.text);
  r = await T("change", { id: "n1", text: "The person's new words. And mine." });
  ok(!r.isError && /And mine/.test(node(get(), "n1").text), "…with it in view, it may", r.text);
  const e = get(); node(e, "c1").code = "E = EllipticCurve([1,2])"; put(e);
  r = await T("delete", { ids: ["c1"] });
  ok(r.isError && /haven't read \[c1\] as it is now/.test(r.text) && node(get(), "c1"), "nor is one deleted that they changed since", r.text);
  const e2 = get(); e2.edges.push({ from: "n1", to: "c2", label: "the person's arrow" }); put(e2);
  r = await T("delete", { ids: ["n1"] });
  ok(r.isError && /The person's arrow|the person's arrow/.test(r.text) && node(get(), "n1"), "…nor one with an arrow of theirs the agent hasn't seen", r.text);
  // (saved by the person between the agent's look and its write: the step is made again in what's there)
  between = () => { const x = get(); node(x, "c2").code = "by the person"; x.nodes.push({ id: "new", text: "theirs" }); put(x); };
  r = await T("add", { kind: "note", text: "mine" });
  ok(!r.isError && node(get(), "c2").code === "by the person" && node(get(), "new") && get().nodes.at(-1).text === "mine", "a person's save in the same moment: both are there", get().nodes);
  between = () => { const x = get(); node(x, "n1").text = "again theirs"; put(x); };
  r = await T("change", { id: "n1", text: "over it" });
  ok(r.isError && node(get(), "n1").text === "again theirs", "…and of the same text: theirs, and the agent is told", r.text);
  const other = agent(); await other("change", { id: "n1", x: 1, y: 1 }); r = await other("change", { id: "n1", text: "unread" });
  ok(r.isError && node(get(), "n1").text === "again theirs", "an agent that only moved it, and never read it, doesn't change its text", r.text);
}
// A run of saves while someone types. Each retry sees a different revision.
{
  put(PLAN);
  let saves = 0;
  between = function type() {
    const d = get();
    node(d, "n1").text += "x";
    put(d);
    if (++saves < 6) between = type;
  };
  const r = await agent()("add", { kind: "note", text: "beside it" });
  const d = get();
  ok(!r.isError && node(d, "n1").text === node(PLAN, "n1").text + "xxxxxx" && d.nodes.filter((n) => n.text === "beside it").length === 1,
    "an addition during a burst of typing appears once alongside every keystroke", r.text);
}
// ---- numbers: digit for digit, all but the ones a step gives
{
  const T = agent(), raw = (t) => put(t), file = () => dec.decode(f.get(FILE));
  const N = ["9007199254740993", "1e400", "-1.5E-3", "12.50", "0.1234567890123456789", "-0", "1.0"], nums = () => file().match(/(?<=[\s,:[])-?\d[\d.eE+-]*(?=[,\s\]}])/g).sort().join();
  raw(`{"format":"sagebrush-board","version":1.0,"zoo":[${N.join()}],"nodes":[{"id":"a","text":"one 1.0, \\"2.50\\" #n0:7.0","x":12.50,"y":-0,"big":9007199254740993},{"id":"b","text":"two","x":300.0,"y":1e2},{"id":"c","text":"\\u0023n1:8.0"}],"edges":[{"from":"a","to":"b","curve":3.0}],"steps":[{"focus":["a","b"],"pause":2.50}]}`);
  const first = nums();
  let r = await T("read");
  ok(!r.isError && /\[a\] note, at 13,0/.test(r.text) && /"2\.50" #n0:7\.0/.test(r.text), "a board with numbers JavaScript would write otherwise: read", r.text);
  r = await T("add", { kind: "note", text: "new" });
  ok(!r.isError && nums() === first && node(get(), "a").text === 'one 1.0, "2.50" #n0:7.0' && node(get(), "c").text === "#n1:8.0", "a note added: every number as it was, digit for digit, and texts that look like one", [first, nums()]);
  r = await T("change", { id: "a", x: 7 });
  ok(!r.isError && nums() === first.split(",").map((x, i, l) => (x === "12.50" && l.indexOf(x) === i ? "7" : x)).sort().join() && /"big": 9007199254740993/.test(file()), "an item moved: its place is the new one, all others as they were", [r.text, nums()]);
  await T("read"); r = await T("delete", { ids: ["b"] });
  ok(!r.isError && /"pause": 2\.50/.test(file()) && /"curve"/.test(file()) === false && /-1\.5E-3/.test(file()), "an item deleted: the tour's step it was in keeps its numbers", [r.text, file()]);
  raw('{"nodes":[{"id":"a","x":1e400,"y":0,"text":"far"}]}'); r = await T("add", { kind: "note", text: "n" });
  ok(r.isError ? file() === '{"nodes":[{"id":"a","x":1e400,"y":0,"text":"far"}]}' : /"x": 1e400/.test(file()), "a place past all numbers: kept, or the step refused", r.text);
}
// ---- find: the items and arrows with the words
{
  const T = agent();
  put({ nodes: [{ id: "a", text: "The rank of E" }, { id: "g", kind: "group", title: "Sums", children: [{ id: "c", code: "E.RANK()" }] }, { id: "d", text: "no such" }], edges: [{ from: "a", to: "c", label: "rank" }, { from: "a", to: "d" }] });
  let r = await T("read", { find: " Rank " });
  ok(/ 3 of its 6 items and arrows have the words "Rank":/.test(r.text) && /\[a\]/.test(r.text) && /\[c\] code.*, in frame \[g\]\n/.test(r.text) && /Arrows:\n  \[a->c\] "rank"/.test(r.text) && !/\[d\]|\[a->d\]/.test(r.text), "items by their words, in any case, a frame's child with its frame, and an arrow by its label", r.text);
  ok(!(await T("change", { id: "a", text: "x" })).isError && (await T("change", { id: "d", text: "x" })).isError, "what it showed may be changed, what it didn't may not");
  r = await T("read", { find: "zebra" });
  ok(/None of its 6 items and arrows have the words "zebra"\.$/.test(r.text), "nothing: said", r.text);
  put({ pages: Array.from({ length: 3 }, (_, i) => ({ title: `P${i}`, nodes: Array.from({ length: 60 }, (_, k) => ({ id: `i${i}_${k}`, text: `${k % 2 ? "odd" : "even"} ${"w ".repeat(60)}` })) })) });
  let got = "", more = {}, n = 0;
  for (; n < 40; n++) { const t = (await T("read", { find: "odd", ...more })).text; got += t; const m = /read on with the same find, page (\d+)(?:, offset (\d+))?\)$/.exec(t); const at = more.page ?? 3; if (!m && at === 3) break; more = m ? { page: Number(m[1]), offset: Number(m[2] ?? 0) } : { page: at + 1 }; }
  const ids = new Set(got.match(/\[i\d_\d+\]/g));
  ok(n > 1 && [...ids].every((x) => Number(/_(\d+)/.exec(x)[1]) % 2) && ids.size === 90, "a long answer goes on with the same find", { n, size: ids.size });
}
// ---- several items in one call: all or none
{
  const T = agent();
  put(PLAN); await T("read");
  let r = await T("add", { items: [{ kind: "frame", title: "New", as: "f" }, { kind: "note", text: "in it", in: "f", as: "x" }, { kind: "code", text: "2+2", as: "y", x: 40, y: 60 }, { kind: "arrow", from: "x", to: "y", text: "so" }, { kind: "arrow", from: "n1", to: "x" }] });
  let d = get(); const g = d.nodes.at(-2), y = d.nodes.at(-1);
  ok(!r.isError && r.text.split("\n").length === 5 && /^f: Added frame/.test(r.text) && g.children[0].text === "in it" && y.code === "2+2" && d.edges.at(-2).from === g.children[0].id && d.edges.at(-2).to === y.id && d.edges.at(-1).from === "n1" && /It covers \[n1\]/.test(r.text) && !/"as"/.test(JSON.stringify(d)), "a frame, what's in it and arrows between them, by names of the call's own", [r.text, d]);
  let was = dec.decode(f.get(FILE));
  r = await T("add", { items: [{ kind: "note", text: "one" }, { kind: "arrow", from: "n1", to: "nowhere" }] });
  ok(r.isError && /items\[1\]: there's no item \[nowhere\]/.test(r.text) && dec.decode(f.get(FILE)) === was, "one that can't be: none is added, and which it was is said", r.text);
  ok(/The items there now: /.test(r.text) && [...r.text.split("The items there now: ")[1].matchAll(/\[([^\]]+)\]/g)].every((m) => JSON.stringify(get()).includes(`"id":"${m[1]}"`)), "…and names only items that are saved", r.text);
  for (const [name, more] of [["add", { kind: "note", text: "OUTER" }], ["change", { id: "n1", text: "OUTER" }], ["add", { page: 1, x: 5, y: 5 }]]) {
    const was = dec.decode(f.get(FILE)), q = await T(name, { ...more, items: [name === "add" ? { kind: "note", text: "inner" } : { id: "c1", x: 1, y: 1 }] });
    ok(q.isError && / beside items: put them in the list/.test(q.text) && !/page/.test(q.text.split(" beside")[0].split(": ").at(-1)) && dec.decode(f.get(FILE)) === was, `fields beside items (${name}): refused, named, nothing changed`, q.text);
  }
  r = await T("add", { items: [{ kind: "note", text: "one", as: "n1" }] });
  ok(r.isError && /"n1" is taken/.test(r.text), "a name that is an item's id: refused", r.text);
  r = await T("change", { items: [{ id: "n1", x: 10, y: 700 }, { id: "c1", text: "E = 11" }, { id: "n1->f1", text: "next" }, { title: "Week 4" }] });
  d = get();
  ok(!r.isError && d.title === "Week 4" && node(d, "n1").x === 10 && node(d, "c1").code === "E = 11" && d.edges[0].label === "next", "several changed, an arrow and the title among them", [r.text, d.title]);
  r = await T("change", { items: [{ id: "n1", color: "red" }, { id: "c1", text: "E = 12" }] });
  ok(!r.isError && node(get(), "c1").code === "E = 12", "…and again without another read: the agent knows them", r.text);
  d = get(); node(d, "c1").code = "theirs"; put(d); was = dec.decode(f.get(FILE));
  r = await T("change", { items: [{ id: "n1", color: "blue" }, { id: "c1", text: "mine" }] });
  ok(r.isError && /items\[1\]: .*It is:\ntheirs/.test(r.text) && dec.decode(f.get(FILE)) === was, "one the person changed since: none is changed", r.text);
  r = await T("change", { items: [{ id: "n1", color: "blue" }, { id: "n1", x: 1, y: 1 }] });
  ok(r.isError && /\[n1\] is there twice/.test(r.text) && dec.decode(f.get(FILE)) === was, "one item twice: refused", r.text);
  for (const items of [[], "x", [3]]) { r = await T("add", { items }); ok(r.isError && dec.decode(f.get(FILE)) === was, `items ${JSON.stringify(items)}: refused`, r.text); }
  put({ nodes: Array.from({ length: 3000 }, (_, i) => ({ id: "o" + i, text: "t" + i, x: (i % 50) * 300, y: Math.floor(i / 50) * 200 })) });
  const t0 = performance.now(); r = await T("add", { items: Array.from({ length: 300 }, (_, i) => ({ kind: "note", text: "m" + i, x: i * 300, y: -300 })) }); const ms = performance.now() - t0;
  console.log(`300 notes added to 3,000 in one call: ${Math.round(ms)} ms`);
  ok(!r.isError && get().nodes.length === 3300 && /and \d+ more, done too/.test(r.text) && ms < 10000, "300 at once on a large board", { ms, text: r.text.slice(-200) });
}
// ---- leave, stop, files that aren't boards
{
  put(PLAN); const was = dec.decode(f.get(FILE));
  may = "read"; let r = await agent()("add", { kind: "note", text: "x" });
  ok(r.isError && /may read files there, not change them/.test(r.text) && !(await agent()("read")).isError, "a chat that may only read: read, not changed", r.text);
  may = "off"; r = await agent()("read");
  ok(r.isError && /off for this chat/.test(r.text) && !/Week 3/.test(r.text), "…one that may not: not read either", r.text);
  may = "write"; const stop = new AbortController(); stop.abort();
  r = await agent()("add", { kind: "note", text: "x" }, stop.signal);
  ok(r.isError && /stopped before it was changed/.test(r.text), "stopped: nothing changed", r.text);
  r = await agent({ author: () => null })("add", { kind: "note", text: "x" });
  ok(r.isError && dec.decode(f.get(FILE)) === was, "no change without who it's by", r.text);
  for (const [text, why] of [["{nope", /JSON doesn't parse/], ['{"a":1}', /isn't a whiteboard as it is now/]]) { put(text); r = await agent()("add", { kind: "note", text: "x" }); ok(r.isError && why.test(r.text) && dec.decode(f.get(FILE)) === text, `a file it can't give back: left as it is (${text.slice(0, 20)})`, r.text); }
  f.set("/x.md", enc.encode("hi")); r = await agent()("read", { path: "browser:/x.md" }); ok(r.isError && /isn't a whiteboard/.test(r.text), "another file isn't a whiteboard");
  r = await agent()("read", { path: "browser:/none.board.json" }); ok(r.isError && /isn't there.*write/.test(r.text), "one that isn't there: said, with what makes it", r.text);
}
// ---- run
{
  put(PLAN); ran = []; const T = agent(), was = dec.decode(f.get(FILE));
  let r = await T("run", { id: "c2" });
  ok(ran[0].cells.join("|") === "E = EllipticCurve([0,-1])|E.rank()" && ran[0].mode === "sage" && /\[c2\] \(Sage\) was run on a copy, after the 1 before it; the whiteboard isn't changed\. Its output:\n42/.test(r.text) && dec.decode(f.get(FILE)) === was, "a code item run after those before it of its language, on a copy", [ran, r.text]);
  answer = (cells) => cells.map((_, i) => (i ? { ok: false, error: "NameError: name 'E' is not defined", text: "Traceback\nNameError: name 'E' is not defined" } : { ok: false, error: "SyntaxError: no" }));
  r = await T("run", { id: "c2" });
  ok(/It failed: \nTraceback\nNameError/.test(r.text) && /1 of the 1 before it failed; the first: SyntaxError: no/.test(r.text), "one that fails: its error, and that one before it did", r.text);
  const stop = new AbortController(); stop.abort(); await T("run", { id: "c1" }, stop.signal); ok(ran.at(-1).stopped, "the person's Stop reaches the run");
  r = await T("run", { id: "n1" }); ok(r.isError && /isn't code/.test(r.text), "a note isn't run", r.text);
}

// ---- numbers JavaScript can't hold, names two things share, a call named twice, a long find
{
  const T = agent(), raw = (nodes, more = "") => put(`{"format":"sagebrush-board","version":1,"title":"T","nodes":[${nodes}]${more}}`), text = () => dec.decode(f.get(FILE));
  const q = (answer, words = "Count?") => `{"id":"q","kind":"ask","input":"number","text":"${words}","answer":${answer}}`;
  // an answer saved after the agent's read, the same number to JavaScript
  raw(q("9007199254740992")); await T("read", {});
  let r = await T("change", { id: "q", text: "How many?" }); ok(!r.isError, "a question's words changed", r.text);
  raw(q("9007199254740993", "How many?"));
  r = await T("delete", { ids: ["q"] });
  ok(r.isError && /9007199254740993/.test(r.text) && text().includes("9007199254740993"), "a newly saved answer, another number only by its digits: not deleted unread", r.text);
  r = await T("read", { id: "q" }); ok(/9007199254740993/.test(r.text) && !/9007199254740992/.test(r.text), "read digit for digit", r.text);
  r = await T("read", { find: "9007199254740993" }); ok(/\[q\]/.test(r.text) && / 1 of its/.test(r.text), "and found by its digits", r.text);
  r = await T("read", { find: "9007199254740992" }); ok(/None of its/.test(r.text), "not by another number's", r.text);
  // (another spelling of the same number is no change)
  raw(q("1.50")); await T("read", {}); raw(q("1.5")); r = await T("change", { id: "q", text: "So?" }); ok(!r.isError, "1.50 saved as 1.5: the same", r.text);
  raw(`{"id":"a","text":"A","x":1.0000000000000001,"y":3}`); await T("read", {});
  r = await T("change", { id: "a", x: 1 }); ok(!r.isError && /"x":\s*1[,\s]/.test(text()), "a place given is the place written", text());

  // a note named as an arrow is
  const NAMED = `{"id":"a","text":"A"},{"id":"b","text":"B"},{"id":"a->b","text":"never read"}`;
  for (const a of [{ kind: "arrow", from: "a", to: "b" }, { items: [{ kind: "arrow", from: "a", to: "b", text: "x" }] }]) {
    const T = agent(); raw(NAMED); r = await T("add", a); ok(!r.isError && get().edges.length === 1, "an arrow added beside a note of its name", r.text);
    r = await T("delete", { ids: ["a->b"] }); ok(r.isError && /never read/.test(r.text) && node(get(), "a->b"), "…that note isn't deleted unread", r.text);
  }

  // `items`: a field beside it, one item twice, one that isn't there
  raw(`{"id":"g","kind":"group","children":[{"id":"a","text":"original"}]}`); await T("read", {}); let was = text();
  r = await T("change", { in: "", items: [{ id: "a", text: "two" }] }); ok(r.isError && /in beside items/.test(r.text) && text() === was, "an empty field beside items: refused, not left out", r.text);
  r = await T("change", { items: [{ id: "a", text: "first" }, { id: "a", page: 1, text: "second" }] }); ok(r.isError && /\[a\] is there twice/.test(r.text) && !/first/.test(r.text) && text() === was, "an item named twice, once with its page: refused", r.text);
  r = await T("change", { id: "a", color: "red" }); ok(!r.isError, "…and what was read stays read", r.text);
  r = await T("change", { items: [{ title: "One" }, { page: 1, title: "Two" }] }); ok(r.isError && /the title is there twice/.test(r.text), "the board's title twice, once by its only page", r.text);
  put({ title: "T", nodes: Array.from({ length: 39 }, (_, i) => ({ id: "s" + i, text: "t" })) });
  r = await T("add", { items: [{ text: "one" }, { text: "two" }, { kind: "arrow", from: "s0", to: "none" }] });
  ok(r.isError && /\[s38\]\./.test(r.text) && !/more/.test(r.text) && get().nodes.length === 39, "a refused call names the 39 items there, none it would have added", r.text);

  // a find whose first item has no room beside the long title
  const L200 = "A".repeat(200), long = { title: L200, nodes: [{ id: "a", title: L200, text: "1\n".repeat(400), detail: "2\n".repeat(400), code: "3\n".repeat(10) }, { id: "b", title: L200, text: "b" }] };
  for (const max of [5676, 5000, 2000]) {
    let at = 0, n = 0, all = "";
    for (; n < 10; n++) { const out = readBoard(parseBoard(JSON.stringify({ format: "sagebrush-board", version: 1, ...long })), { find: L200.slice(0, 100), offset: at }, new Map(), max); all += out; const m = /offset (\d+)\)$/.exec(out); if (!m) break; ok(Number(m[1]) > at, `max ${max}: each answer gets further`, out.slice(-200)); at = Number(m[1]); }
    ok(n < 5 && /\[a\]/.test(all) && /\[b\]/.test(all), `max ${max}: a long find ends, with both items`, { n, all: all.slice(0, 300) });
  }

  // many at once: what's wrong is within the answer; names that differ by "#2" are two
  const M = agent({ katex: async () => (await import("katex")).default });
  put({ title: "T", nodes: [] });
  r = await M("add", { items: Array.from({ length: 180 }, (_, i) => ({ text: i ? "fine" : "$x^{2$" })) });
  ok(!r.isError && r.text.length <= RESULT_MAX && /text: math error in "x\^\{2"/.test(r.text) && get().nodes.length === 180, "180 notes in one call: the first one's error is told", { n: r.text.length, end: r.text.slice(-300) });
  await M("read", {}); const ids = get().nodes.map((n) => n.id); for (let at = 0; ;) { const m = /offset (\d+)\)$/.exec((await M("read", { offset: at })).text); if (!m) break; at = Number(m[1]); }
  r = await M("delete", { ids }); ok(!r.isError && r.text.length < 4000 && / and \d+ more\. /.test(r.text) && get().nodes.length === 0, "180 deleted: said in short", { n: r.text.length, t: r.text.slice(-200) });
  put({ title: "T", nodes: [{ id: "p", text: "$x^{2$" }, { id: "p#2", text: "two" }] }); await M("read", {});
  r = await M("change", { id: "p#2", text: "$x$" }); ok(!r.isError && !/math error/.test(r.text), "a note p's old error isn't told for p#2", r.text);
}

// ---- at random: a person with the board open (web/board/take.ts brings each other's changes in), an agent with all its tools
const seeds = Number(process.env.SEEDS ?? 250), only = process.env.SEED ? Number(process.env.SEED) : null;
const rng = (s) => () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0), ((s ^ (s >>> 14)) >>> 0) / 4294967296);
let calls = 0, done = 0, told = 0;
for (let seed = only ?? 1; seed <= (only ?? seeds); seed++) {
  const r = rng(seed * 6007), int = (n) => Math.floor(r() * n), pick = (l) => l[int(l.length)];
  let k = 0; const word = (who) => `${who}${seed}w${k++}.`;
  const wordsOf = (x) => new Set([...(typeof x === "string" ? x : JSON.stringify(x)).matchAll(new RegExp(`[pa]${seed}w\\d+\\.`, "g"))].map((m) => m[0]));
  put({ title: "T", nodes: [{ id: "a", text: word("p") }, { id: "b", code: word("p") }, { id: "g", kind: "group", title: word("p"), children: [{ id: "c", text: word("p"), detail: word("p") }] }], edges: [{ from: "a", to: "b", label: word("p") }] });
  const T = agent(), shown = new Set();
  let page = cleanDoc(get()), base = page;
  const listOf = (d) => { const out = []; const walk = (l) => { for (const n of l ?? []) { out.push({ n, l }); walk(n.children); } }; walk(d.nodes); return out; };
  const person = () => {
    const d = copy(page), all = listOf(d), x = all.length ? pick(all) : null, what = int(7);
    if (what <= 1 || !x) d.nodes.push({ id: `p${k}`, text: word("p") });
    else if (what <= 3) { const field = x.n.code !== undefined ? "code" : "text"; x.n[field] = `${x.n[field] ?? ""}\n${word("p")}`.trim(); }
    else if (what === 4) { x.n.x = int(900); x.n.y = int(900); }
    else if (what === 5) { x.l.splice(x.l.indexOf(x.n), 1); const left = new Set(listOf(d).map((y) => y.n.id)); d.edges = d.edges.filter((e) => left.has(e.from) && left.has(e.to)); }
    else { const y = pick(all); if (y.n !== x.n) d.edges.push({ from: x.n.id, to: y.n.id, label: word("p") }); }
    page = cleanDoc(d);
  };
  const sync = () => {
    const theirs = cleanDoc(get()), m = takeIn(base, page, theirs);
    ok(m, `seed ${seed}: they can be brought together`);
    const b = wordsOf(base), mine = wordsOf(page), file = wordsOf(theirs), out = wordsOf(m.doc);
    const lost = [...mine, ...file].filter((w) => !out.has(w) && !(b.has(w) && (!mine.has(w) || !file.has(w))));
    ok(!lost.length, `seed ${seed}: nothing is lost as they come together`, { lost });
    page = base = cleanDoc(m.doc); put(page);
  };
  for (let i = 0; i < 24; i++) {
    if (r() < 0.45) { person(); if (r() < 0.6) sync(); continue; }
    // (the person's words in the file as the agent's step is made: one saved in between, after it)
    let was = wordsOf(get()); const text = dec.decode(f.get(FILE)), all = listOf(get()).map((x) => x.n.id), id = all.length ? pick(all) : "none", what = int(9);
    if (r() < 0.2) between = () => { person(); const b = between; between = null; sync(); between = b; was = wordsOf(get()); };
    const [name, a] = what <= 1 ? ["read", {}] : what === 2 ? ["add", { kind: pick(["note", "formula", "code", "frame"]), text: word("a"), ...(r() < 0.3 ? { in: "g" } : {}), ...(r() < 0.4 ? { x: int(900), y: int(900) } : {}) }]
      : what === 3 && all.length > 1 ? ["add", { kind: "arrow", from: id, to: pick(all), text: word("a") }] : what <= 5 ? ["change", { id, text: word("a") }] : what === 6 ? ["change", { id, x: int(900), y: int(900), ...(r() < 0.4 ? { in: r() < 0.5 ? "g" : "" } : {}) }]
        : what === 7 ? ["delete", { ids: [id, ...(r() < 0.2 ? [pick(all)] : [])], with_contents: r() < 0.5 }] : ["read", { id }];
    const out = await T(name, a), now = wordsOf(get()); between = null; calls++;
    const went = [...was].filter((w) => !now.has(w) && !shown.has(w));
    ok(!went.length, `seed ${seed} step ${i}: ${name} took away words the agent was never shown`, { went, out: out.text, a });
    ok(!out.isError || [...was].every((w) => now.has(w)), `seed ${seed} step ${i}: a refused ${name} changes nothing`, out.text);
    if (out.isError) told++; else done++;
    if (name === "read") ok(dec.decode(f.get(FILE)) === text, "a read changes nothing");
    for (const w of [...wordsOf(out.text), ...wordsOf(a)]) shown.add(w);
    if (only) console.log(i, name, JSON.stringify(a), "\n   ", out.text.slice(0, 700));
    try { layout(pageView(cleanDoc(get()), 0), undefined, { deferRoutes: true }); ok(true); } catch (e) { ok(false, `seed ${seed} step ${i}: the board opens after ${name}`, String(e)); }
  }
  sync();
}
console.log(`at random: ${calls} calls, ${done} done, ${told} refused`);
console.log(fails ? `om-whiteboard: ${fails} of ${checks} FAILED` : `om-whiteboard: all ${checks} passed`);
process.exit(fails ? 1 : 0);
