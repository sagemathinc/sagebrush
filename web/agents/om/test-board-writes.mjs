// ci: web-runner order=612 runner=bun
// The look at a whiteboard an agent wrote (board/agent-check.ts), by write and edit and by the whiteboard tools: what the
// page couldn't open is refused with why, nothing written; anything else wrong (an arrow to no item, an unknown field, a
// formula whose backslash JSON took) is told in the answer, the write done; of a tool's step, only what the step brought,
// by the item's id. And an edit takes a JSON file's text as read showed it, laid out, the file kept as compact as it was.
//   bun web/agents/om/test-board-writes.mjs
import katexLib from "katex";
import { fileTools } from "./file-tools.ts";
import { compact, laidOut, reindent } from "./read-format.ts";

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
/** A machine's place, its files kept as the bytes written (nothing there says what a board is). */
function place(files) {
  const f = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: enc.encode(t), v: 1 }]));
  return {
    id: "lite", label: "lite", kind: "machine", caps: { history: true }, place: { name: "lite" }, writes: 0,
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list() { return [...f].map(([path, x]) => ({ path, kind: "file", size: x.bytes.length, mtime_ms: 0, version: String(x.v) })); },
    async read(p) { const x = f.get(p); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await sha(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base) { const x = f.get(p), now = await sha(x.bytes); if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } }; x.bytes = bytes.slice(); x.v++; this.writes++; return { ok: true, version: String(x.v), sha256: await sha(bytes) }; },
    async create(p, bytes) { f.set(p, { bytes: bytes.slice(), v: 1 }); this.writes++; return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: "1" }; },
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null), bytes: (p) => f.get(p).bytes,
  };
}
const board = (nodes, more = {}) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "Sums", nodes, edges: [], ...more });
const two = [{ id: "a", text: "Which primes are $a^2+b^2$?", x: 0, y: 0, w: 260 }, { id: "b", text: "Those that are 1 mod 4", x: 400, y: 0, w: 260 }];
let loads = 0;
const rig = (files, o = {}) => {
  const L = place(files);
  const T = fileTools({ locations: () => [L], may: () => "write", author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }), katex: async () => katexLib, whiteboards: () => { loads++; return import("./whiteboard-tools.ts"); }, ...o });
  const call = (n, a) => T.call(n, a, new AbortController().signal);
  const edit = async (p, from, to, more = {}) => { const r = await call("read", { path: `lite:${p}` }); return call("edit", { path: `lite:${p}`, expected_revision: /revision (sha256:\w+)/.exec(r.text)[1], old_string: from, new_string: to, ...more }); };
  return { L, call, edit };
};

const B = "lite:/s.board.json";
// ---- a board with nothing wrong: nothing said
{
  const { L, call } = rig({ "/s.board.json": board(two) });
  let r = await call("write", { path: "lite:/new.board.json", content: board(two) });
  ok(!r.isError && /^Made .*\)\.$/.test(r.text), "a good new board: made, nothing more said", r.text);
  r = await call("whiteboard_add", { path: B, kind: "arrow", from: "a", to: "b" });
  ok(!r.isError && /^Added arrow \[a->b\]\.$/.test(r.text), "a good step: made, nothing more said", r.text);
  const n = loads;
  r = await call("write", { path: "lite:/x.json", content: "{not" });
  ok(!r.isError && loads === n, "another JSON file isn't looked at, the check not fetched", r.text);
  ok(L.now("/x.json") === "{not", "and is written as given");
}
// ---- what the page couldn't open: refused, nothing written
{
  const { L, call } = rig({}), was = board(two);
  for (const [what, from, to, why] of [
    ["broken JSON", `"nodes":[`, `"nodes":[,`, /not JSON.*line 1, column/],
    ["two items of one id", `"id":"b"`, `"id":"a"`, /two items have the id "a"/],
    ["no nodes", `"nodes"`, `"items"`, /needs nodes/],
    ["a later version", `"version":1`, `"version":99`, /version 99/],
    ["another format", `sagebrush-board`, `miro`, /its format is/],
  ]) {
    const r = await call("write", { path: "lite:/new.board.json", content: was.replace(from, to) });
    ok(r.isError && why.test(r.text) && /Nothing was written/.test(r.text) && L.now("/new.board.json") === null, `${what}: refused, not made`, r.text);
  }
  const r = await call("write", { path: "lite:/new.board.json", content: "# My board" });
  ok(r.isError && L.now("/new.board.json") === null, "a new board that isn't one: not made", r.text);
}
// ---- one that didn't open, put right by an edit: what's still wrong is told
{
  const { L, edit } = rig({ "/s.board.json": board([two[0], { ...two[1], id: "a", colour: "red" }]) });
  let r = await edit("/s.board.json", `"title":"Sums"`, `"title":"Sum"`);
  ok(r.isError && /two items have the id "a"/.test(r.text) && L.writes === 0, "still two items of one id: refused", r.text);
  r = await edit("/s.board.json", `{"id":"a","text":"Those`, `{"id":"b","text":"Those`);
  ok(!r.isError && /nodes\[1\].*\(item "b"\).*colou?r/.test(r.text), "it opens now: written, its unknown field told", r.text);
}
// ---- anything else wrong: written, and told with the item's id
{
  const { L, call } = rig({});
  const r = await call("write", { path: "lite:/n.board.json", content: board([two[0], { ...two[1], colour: "red" }], { edges: [{ from: "a", to: "answer" }] }) });
  ok(!r.isError && /edges\[0\]\.to: .*no item .*"answer"/.test(r.text) && /nodes\[1\].*\(item "b"\).*colou?r/.test(r.text) && L.now("/n.board.json").includes("answer"), "an arrow to no item, an unknown field: written, and told", r.text);
}
// ---- a step of the whiteboard tools: what it brought is told, by the item's id; what was there isn't
{
  const was = [{ ...two[0], colour: "red" }, { ...two[1], text: "$\\frac{a}$" }], { L, call } = rig({ "/s.board.json": board(was, { edges: [{ from: "a", to: "gone" }] }) });
  await call("whiteboard_read", { path: B });
  let r = await call("whiteboard_add", { path: B, kind: "note", text: "A sum" });
  ok(!r.isError && !/right/.test(r.text), "a note added to a board with three problems: none of them said", r.text);
  r = await call("whiteboard_add", { path: B, kind: "note", text: "so $\\frac{b}$", title: "Half" });
  const id = /\[(n\w+)\]/.exec(r.text)?.[1];
  ok(!r.isError && new RegExp(`\nProblems now, to put right:\n- \\[${id}\\], text: math error`).test(r.text) && !/\[b\]/.test(r.text) && L.now("/s.board.json").includes("so $"), "a formula that can't be typeset, in a new note: written, and told by its id", r.text);
  r = await call("whiteboard_change", { path: B, id, text: "so $\\frac{b}{2}$" });
  ok(!r.isError && !/right/.test(r.text), "put right: nothing more said", r.text);
  r = await call("whiteboard_change", { path: B, id: "b", text: "again $\\frac{a}$" });
  ok(/- \[b\], text: math error/.test(r.text), "a new text with the fault the old one had: said, as it's the agent's own", r.text);
  r = await call("whiteboard_change", { path: B, id: "b", x: 900 });
  ok(!r.isError && !/right/.test(r.text), "that item moved: not said again", r.text);
  r = await call("whiteboard_change", { path: B, id: "a", title: "$x^{2$" });
  ok(/- \[a\], title: math error/.test(r.text) && !/colour/.test(r.text), "a title's formula too; the field unknown before isn't the step's", r.text);
  r = await call("whiteboard_add", { path: B, kind: "arrow", from: "a", to: "b", text: "$\\sqrt{x$" });
  ok(/- \[a->b\], label: math error/.test(r.text), "an arrow's label, by its ends", r.text);
  r = await call("whiteboard_add", { path: B, kind: "code", text: "s = '$\\\\frac{a}$'" });
  ok(!r.isError && !/right/.test(r.text), "code isn't read for formulas", r.text);
}
{
  // (two pages with an item of one id: its page is said)
  const pages = [{ id: "p", nodes: [{ id: "q", text: "one" }] }, { id: "r", nodes: [{ id: "q", text: "$\\frac{a}$" }] }];
  const { call } = rig({ "/s.board.json": JSON.stringify({ format: "sagebrush-board", version: 1, pages }) });
  await call("whiteboard_read", { path: B });
  const r = await call("whiteboard_change", { path: B, id: "q", page: 1, text: "$\\frac{b}$" });
  ok(/- \[q\] on page 1, text: math error/.test(r.text) && !/page 2, text/.test(r.text), "the same fault in an item of that id on another page: the step's own, with its page", r.text);
}
{
  // (a step of several items: each one's own fault, by its id)
  const { call } = rig({ "/s.board.json": board(two) }), r = await call("whiteboard_add", { path: B, items: [{ kind: "note", text: "$\\frac{a}$" }, { kind: "note", text: "fine" }, { kind: "arrow", from: "a", to: "b", text: "$x^{2$" }] });
  ok(!r.isError && (r.text.match(/\n- \[/g) ?? []).length === 2 && /- \[a->b\], label: math error/.test(r.text), "several added in one call: each fault by its item", r.text);
}
{
  // (a byte that isn't UTF-8 would be written back as another)
  const { L, call } = rig({ "/s.board.json": board(two) }), b = L.bytes("/s.board.json");
  b[b.indexOf("W".charCodeAt(0))] = 0xff;
  const r = await call("whiteboard_add", { path: B, kind: "note", text: "x" });
  ok(r.isError && /isn't UTF-8/.test(r.text) && L.writes === 0, "a board with a byte that isn't UTF-8: not changed", r.text);
}
// ---- formulas whose backslash JSON took
{
  const { call } = rig({});
  let r = await call("write", { path: "lite:/q.board.json", content: board(two).replace("Those that are 1 mod 4", String.raw`Then $\frac{p-1}{2}$ squares`) });
  ok(!r.isError && /item "b".*form feed/.test(r.text) && /written twice/.test(r.text), String.raw`\frac with one backslash: told, and how it's written`, r.text);
  r = await call("write", { path: "lite:/n.board.json", content: String.raw`{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"so $a \neq b$ and $\nu$"}]}` });
  ok(!r.isError && /line break in a formula before "eq"/.test(r.text), String.raw`\neq with one backslash (a line break): told`, r.text);
  r = await call("write", { path: "lite:/m.board.json", content: String.raw`{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"costs\nu and $x$\neq is a word"},{"id":"o","text":"$$\\nabla f$$\nexists"}]}` });
  ok(!r.isError && !/to put right/.test(r.text), "line breaks outside formulas, and right ones: nothing said", r.text);
  r = await call("write", { path: "lite:/k.board.json", content: board([{ id: "n", text: "$\\frac{a}$" }]) });
  ok(!r.isError && /math error/.test(r.text), "math KaTeX can't typeset: told", r.text);
}
// ---- an edit of what read showed, laid out
{
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: "n" + i, text: `Note ${i}`, x: i * 300, y: 0 }));
  const was = board(nodes, { seed: 0 }).replace(`"seed":0`, `"seed":9007199254740993`) + "\n", { L, call, edit } = rig({ "/m.json": was, "/two.json": `{ "a": 1, "b": "${"x".repeat(3000)}" }` });
  const shown = (await call("read", { path: "lite:/m.json" })).text;
  ok(/pretty-printed/.test(shown) && /\n\s+\d+\t\s+"text": "Note 0"/.test(shown), "read shows it laid out", shown.slice(0, 400));
  let r = await edit("/m.json", `"id": "n7",\n   "text": "Note 7"`, `"id": "n7",\n   "text": "Note  seven, \\"7\\""`);
  ok(!r.isError && L.now("/m.json") === was.replace(`"Note 7"`, `"Note  seven, \\"7\\""`), "an edit of the text as read showed it: made, every other character of the file as it was", r.text);
  r = await edit("/m.json", `"y": 0`, `"y": 1`);
  ok(r.isError && /200 times/.test(r.text), "not unique in the view: refused as ever", r.text);
  r = await edit("/m.json", `"id": "n8",`, `"id": "n8"`);
  ok(r.isError && /not JSON/.test(r.text) && /Nothing was written/.test(r.text), "an edit of the view that breaks the JSON: refused", r.text);
  r = await edit("/two.json", `"a": 9`, `"a": 2`);
  ok(r.isError && /isn't in/.test(r.text), "a file with spaces of its own: matched only as it is", r.text);
  ok(laidOut("/two.json", L.now("/two.json")) === null && compact(reindent(`{"a":[1, 2,{}],"b c":"x \\" y"}`)) === `{"a":[1,2,{}],"b c":"x \\" y"}`, "compact is reindent's other way round, strings untouched");
}
// ---- a file with a byte order mark: read past it, as the page does
{
  const { L, edit } = rig({ "/s.board.json": "\ufeff" + board([two[0], { ...two[1], id: "a" }]) });
  let r = await edit("/s.board.json", `"title":"Sums"`, `"title":"Sum"`);
  ok(r.isError && /two items have the id "a"/.test(r.text) && L.writes === 0, "a board after a byte order mark, two items of one id: still refused", r.text);
  r = await edit("/s.board.json", `{"id":"a","text":"Those`, `{"id":"b","text":"Those`);
  ok(!r.isError && L.writes === 1, "…and put right: written", r.text);
}
// ---- a round item's text cut: said whatever formulas other items have
{
  const round = { id: "r", shape: "stadium", w: 220, h: 70, x: 0, y: 0, text: "word ".repeat(40) }, { lookAtBoard } = await import("../../board/agent-check.ts");
  const told = (nodes, more) => lookAtBoard(board(nodes, more), katexLib).told;
  ok([[[round]], [[round, { id: "m", text: "$x$", x: 400, y: 0 }]], [[round], { title: "Budget $10" }]].every((a) => /item "r".*lines are cut/.test(told(...a))), "a stadium's text cut: told, with a formula in another item or a price in the title too");
  ok(/lines are cut/.test(told([{ ...round, text: "Pay $10 or $20 today: " + round.text }])), "two prices are no formula: told");
  ok(!/lines are cut/.test(told([{ ...round, text: "$x$ " + round.text }])), "its own formula, whose size isn't known here: not said");
}
// ---- formulas: a lost \n at the start, a line break inside, a question's option and hint
{
  const { lookAtBoard } = await import("../../board/agent-check.ts");
  const told = (n) => lookAtBoard(typeof n === "string" ? n : board([n]), katexLib).told, raw = (t) => `{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"${t}"}]}`;
  ok(["u$", "abla f$", "eq 0$"].every((t) => /a lost \\n/.test(told(raw("so $\\n" + t)))), String.raw`$\nu$, $\nabla f$ with one backslash, first in the formula: told`, told(raw("$\\nu$")));
  ok(["it costs 5$\\nu and 6$", "$x$\\nu and $y$", "$\\n$", "price: $5\\nup to $6"].every((t) => told(raw(t)) === ""), "prices and line breaks beside formulas: nothing said", ["it costs 5$\\nu and 6$", "$x$\\nu and $y$", "$\\n$", "price: $5\\nup to $6"].map((t) => told(raw(t))));
  ok(/math error/.test(told(raw("$x+\\n\\\\frac{a}$"))) && told(raw("$x+\\n\\\\frac{a}{b}$")) === "" && told(raw("a $5\\n\\nthen $\\\\frac{a}$")).match(/math error/g)?.length === 1, "a formula over a line break is one formula; an empty line ends it", told(raw("$x+\\n\\\\frac{a}$")));
  ok(/math error/.test(told(raw("- Cost: $10\\n- Tax ($\\\\frac{a}$)"))) && /math error/.test(told(raw("| a | b |\\n|---|---|\\n| $10 | x |\\n| y | ($\\\\frac{a}$) |"))), "a price in one item of a list or row of a table, a formula in the next: the formula is looked at", told(raw("- Cost: $10\\n- Tax ($\\\\frac{a}$)")));
  ok(/a lost \\n/.test(told(raw("- Cost: $10\\n- Tax $\\nu$"))) && told(raw("$$\\nu = 1\\n$$")) === "" && told(raw("- a $10\\n\\nu is ($x$)")) === "", "a lost \\n after a price in another item: told; a u first on a displayed formula's own line: not", [told(raw("- Cost: $10\\n- Tax $\\nu$")), told(raw("$$\\nu = 1\\n$$"))]);
  ok(["abla f", "eq 0"].every((t) => /a lost \\n/.test(told(raw(`$$\\n${t}\\n$$`)))), "a displayed formula on its own line that starts with what's left of \\nabla: told", told(raw("$$\\nabla f\\n$$")));
  const ask = (more) => ({ id: "q", kind: "ask", input: "radio", text: "Which?", options: [{ value: "$\\frac{a}$" }, "B"], check: "answer == 'B'", ...more });
  const both = told(ask({ hints: ["$\\frac{a}$"] }));
  ok(/options\[0\]\.value.*math error/.test(both) && /hints\[0\].*math error/.test(both), "a question's option with no label, and its hint: their formulas are looked at", both);
  ok(told(ask({ options: [{ value: "$\\frac{a}$", label: "half" }, "B"], hints: [{ code: "'$\\frac{a}$'" }] })) === "", "an option's value under a label, a hint's code: not shown as text, nothing said");
}
// ---- the tools not loaded: nothing is written unlooked at
{
  const { L, call } = rig({}, { whiteboards: () => Promise.reject(new Error("offline")) });
  const r = await call("write", { path: "lite:/a.board.json", content: board(two) });
  ok(r.isError && L.now("/a.board.json") === null, "the tools not loaded: not made, and said", r.text);
}
{
  const { call } = rig({}, { katex: () => Promise.reject(new Error("offline")) });
  const r = await call("write", { path: "lite:/f.board.json", content: board([{ id: "n", text: "$\\frac{a}$" }]) });
  ok(!r.isError && /formulas weren't typeset/.test(r.text), "KaTeX not loaded: written, and said that the formulas weren't checked", r.text);
}
// ---- the laid-out view of a compact file that ends in CRLF; an edit of the view's spaces alone
{
  const was = board([{ id: "a", text: "A" }, { id: "b", text: "x".repeat(2500) }]) + "\r\n", { L, edit } = rig({ "/c.json": was });
  let r = await edit("/c.json", `"text": "A"`, `"text": "Z"`);
  ok(!r.isError && L.now("/c.json") === was.replace(`"A"`, `"Z"`), "a compact file with a CRLF at its end: edited as read showed it, its end kept", r.text);
  r = await edit("/c.json", `"text": "Z"`, `"text":  "Z"`);
  ok(r.isError && /nothing to change/.test(r.text), "spaces of the view alone: said that nothing changes", r.text);
}
{
  const was = "\ufeff" + board([{ id: "a", text: "A" }, { id: "b", text: "x".repeat(2500) }]) + "\r\n", { L, edit } = rig({ "/bom.json": was });
  const r = await edit("/bom.json", `"text": "A"`, `"text": "Z"`);
  ok(!r.isError && new TextDecoder("utf-8", { ignoreBOM: true }).decode(L.bytes("/bom.json")) === was.replace(`"A"`, `"Z"`), "…with a byte order mark at its start: kept too", r.text);
}
// ---- a file opened as a board in the browser: a number it can't hold is named
{
  const { boardFromText } = await import("../../board/mermaid.ts"), said = (x) => { let n = ""; boardFromText(board(two, { extra: 0 }).replace(`"extra":0`, `"extra":${x}`), "s", (m) => { n = m; }); return n; };
  ok(/number 9007199254740993 can't be kept exactly in this browser, where it is 9007199254740992\./.test(said("9007199254740993")) && /number 1e400 is too large for this browser and isn't kept here\./.test(said("[1,1e400]")) && !/Infinity/.test(said("[-1e400]")) && said("[1.50,-0,1E2,0.1]") === "", "opened as a board: the first number that is another one here is named, another spelling isn't", said("9007199254740993"));
}
// ---- quick on a large board
{
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: "n" + i, text: `Note ${i}: $\\frac{${i}}{2}$`, x: i * 300, y: 0 }));
  const { lookAtBoard, lookAtStep } = await import("../../board/agent-check.ts"), t = board(nodes);
  let t0 = performance.now();
  const l = lookAtBoard(t, katexLib), ms = performance.now() - t0;
  t0 = performance.now();
  const step = lookAtStep(t.replace("Note 7:", "Seven: $x^{2$"), t, katexLib, [{ page: 0, id: "n7" }]), ms2 = performance.now() - t0;
  console.log(`5,000 items with a formula each: whole ${Math.round(ms)} ms, a step ${Math.round(ms2)} ms`);
  // (on a slow or busy machine the time for formulas may end first: that is said, and nothing else)
  ok(!l.refused && /^(\nThe formulas of \d+ more texts? weren't checked: that took too long\.)?$/.test(l.told) && ms < 10000 && /^\nProblems now, to put right:\n- \[n7\], text: math error[^\n]*$/.test(step) && ms2 < 5000, "5,000 items looked at", { ...l, ms, step, ms2 });
}
// ---- a note of very many lines: its formulas aren't looked for (Marked's patterns give up there in Bun, and the look took minutes), and that is said
{
  const { lookAtBoard, lookAtStep } = await import("../../board/agent-check.ts"), { markdownLines } = await import("./nb-check.ts");
  for (const [what, line] of [["a paragraph", "2026-12-29 12:00:01 cost $5 ok\n"], ["a quote", "> cost $5 ok\n"]]) {
    // (a circle of a given size with it: whether its text is cut is found by laying out the page, the note too)
    const small = board([{ id: "o", shape: "circle", text: "round", x: 0, y: 0, w: 90, h: 90 }, { id: "f", text: "$\\frac{a}$", x: 0, y: 200 }]), was = JSON.parse(small);
    was.nodes.push({ id: "log", text: line.repeat(60_000), x: 300, y: 0 });
    const long = JSON.stringify(was);
    let t0 = performance.now();
    const l = lookAtBoard(long, katexLib), ms = performance.now() - t0;
    t0 = performance.now();
    const step = lookAtStep(long, small, katexLib, [{ page: 0, id: "log" }]), ms2 = performance.now() - t0;
    ok(!l.refused && /\(item "f"\): math error/.test(l.told) && /\nnodes\[2\]\.text \(item "log"\) has more than 10,000 lines, so its formulas weren't checked\.$/.test(l.told) && ms < 5000, `${what} of 60,000 lines: said that its formulas weren't checked, the other items' were`, { ...l, ms });
    ok(step === "\n[log], text has more than 10,000 lines, so its formulas weren't checked." && ms2 < 5000, "…and at a step", { step, ms2 });
    t0 = performance.now();
    const nb = markdownLines([{ index: 0, code: line.repeat(60_000) }, { index: 1, code: "$x$" }], katexLib), ms3 = performance.now() - t0;
    ok(nb.lines.join("|") === "cell 1 (Markdown): ok; its formulas NOT checked (more than 10,000 lines)|cell 2 (Markdown): ok" && ms3 < 5000, "…and a notebook's cell", { nb, ms3 });
  }
  // (few lines, but very many characters: too long as well, and one of 100,000 isn't)
  {
    const log = (n) => board([{ id: "f", text: "$\\frac{a}$" }, { id: "log", text: "word ".repeat(n) }]), long = log(20_001);
    const l = lookAtBoard(long, katexLib), step = lookAtStep(long, log(1), katexLib, [{ page: 0, id: "log" }]), nb = markdownLines([{ index: 0, code: "word ".repeat(20_001) }], katexLib);
    ok(!l.refused && /\(item "f"\): math error/.test(l.told) && /\(item "log"\) has more than 100,000 characters, so its formulas weren't checked\.$/.test(l.told), "a text of more than 100,000 characters: said that its formulas weren't checked, the other items' were", l);
    ok(step === "\n[log], text has more than 100,000 characters, so its formulas weren't checked." && nb.lines[0] === "cell 1 (Markdown): ok; its formulas NOT checked (more than 100,000 characters)", "…and at a step, and a notebook's cell", { step, nb });
    ok(!/weren't checked/.test(lookAtBoard(log(20_000), katexLib).told), "…one of 100,000 is checked");
  }
  // (texts that Marked reads in the square of their length: beside a circle of a given size, whose own words alone say
  // whether they're cut; and in circles, one or many)
  const circle = (id, text, w = 40) => ({ id, shape: "circle", text, x: 0, y: 0, w, h: w }), cut = "many words that do not fit in here at all", odd = (n) => "*a _b ".repeat(n);
  const beside = (...l) => board([circle("o", cut), ...l.map((text, i) => ({ id: "l" + i, text, x: 300, y: i * 100 }))]);
  for (const [what, text, says] of [["one odd text of 60,000 characters beside it", beside(odd(10_000)), 1], ["ten of 9,900 beside it", beside(...Array(10).fill(odd(1650))), 1], ["an ordinary note of 120,000 characters beside it", beside("words ".repeat(20_000)), 1],
    ["in a group", board([{ id: "g", kind: "group", children: [circle("o", cut), { id: "l", text: odd(10_000) }] }]), 1], ["ten circles of 9,900", board(Array.from({ length: 10 }, (_, i) => circle("c" + i, odd(1650)))), 0], ["a circle of 9,900 before one", board([circle("c", odd(1650)), circle("o", cut)]), 1], ["one whose text is a list, before one", board([circle("c", [odd(4000)]), circle("o", cut)]), 1], ["two hundred ordinary circles", board(Array.from({ length: 200 }, (_, i) => circle("c" + i, cut))), 200]]) {
    let t = performance.now(); const { told } = lookAtBoard(text, null), a = performance.now() - t; t = performance.now(); const step = lookAtStep(text.replace('"title":"Sums"', '"title":"Other"'), text, null, [{ page: 0, id: "zz" }]), b = performance.now() - t;
    const n = (told.match(/circle's text doesn't fit/g) ?? []).length + Number(/and (\d+) more/.exec(told)?.[1] ?? 0);
    ok(n === says && step === "" && a < 1500 && b < 3000, `a circle of a given size: ${what}`, { n, step, a, b, told: told.slice(0, 200) });
  }
  ok(/math error/.test(lookAtBoard(board([{ id: "l", text: "a $5\n".repeat(9990) + "\n$\\frac{a}$" }]), katexLib).told), "a note of nearly 10,000 lines is looked at whole");
}
// ---- very many arrows to no item: the nearest name is looked for a few times, not at each
{
  const { lookAtBoard, lookAtStep } = await import("../../board/agent-check.ts");
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: "item" + i, text: "t", x: i * 300, y: 0 })), edges = Array.from({ length: 20_000 }, (_, i) => ({ from: "item1", to: "itm" + i }));
  const t = JSON.stringify({ ...JSON.parse(board(nodes)), edges }), t0 = performance.now(), l = lookAtBoard(t, katexLib), ms = performance.now() - t0;
  ok(/did you mean "item0"/.test(l.told) && /and 19994 more/.test(l.told) && ms < 5000, "20,000 arrows to no item", { told: l.told.slice(0, 200), ms });
  // (a problem of before isn't told as new because its nearest name is now said, or no longer)
  const some = (n) => JSON.stringify({ ...JSON.parse(board(nodes.slice(0, 40))), edges: edges.slice(25 - n, 25) });
  ok(lookAtStep(some(19), some(25), katexLib) === "", "fewer wrong arrows than before: nothing new", lookAtStep(some(19), some(25), katexLib));
}
// ---- …and on one made so that a counted mark for its numbers would be looked for again and again
{
  const { parseBoard, textOf } = await import("../../board/agent-ops.ts");
  let text = ""; for (let i = 0; text.length < 2e6; i++) text += `#n${i}:`;
  const was = board([{ id: "a", text, x: 10, y: 0 }]).replace(/"x":\s*10\b/, `"x":1.0`);
  const t0 = performance.now(), back = textOf(parseBoard(was)), ms = performance.now() - t0;
  console.log(`2 MB of "#n0:#n1:…" read and written: ${Math.round(ms)} ms`);
  ok(/"x":\s*1\.0\b/.test(was) && /"x":\s*1\.0\b/.test(back) && back.includes(text) && ms < 1000, "a board full of marks: read and written in under a second", { ms, was: was.slice(0, 80) });
}
// ---- the look is advice, quick, and of the step alone
{
  // a board with a byte order mark is a board that's there: changed item by item, never by edit or write
  const was = "\ufeff" + board([{ id: "a", text: "one" }]);
  for (const o of [{}, { whiteboardLean: "none" }]) {
    const { L, call, edit } = rig({ "/s.board.json": was }, o);
    const r = await edit("/s.board.json", `"text":"one"`, `"text":"X"`);
    ok(r.isError && /is a whiteboard, and it's there already/.test(r.text) && L.writes === 0, "a board with a byte order mark: not changed by edit", r.text);
    if (o.whiteboardLean) continue;
    await call("whiteboard_read", { path: B });
    const c = await call("whiteboard_change", { path: B, id: "a", text: "X" });
    ok(!c.isError && JSON.parse(L.now("/s.board.json")).nodes[0].text === "X", "…but by whiteboard_change", c.text);
  }
}
{
  // the look is advice: a board that opens is written, however deep its frames
  let deep = { id: "n", text: "in" };
  for (let i = 0; i < 100; i++) deep = { id: "g" + i, kind: "group", children: [deep] };
  const { L, call } = rig({}), r = await call("write", { path: "lite:/deep.board.json", content: board([deep]) });
  ok(!r.isError && L.now("/deep.board.json") !== null && /It wasn't checked: its frames nest/.test(r.text), "100 frames in one another: written, said that it wasn't checked", r.text);
  const { lookAtStep } = await import("../../board/agent-check.ts"), t = board([deep]);
  ok(lookAtStep(t.replace("Sums", "S"), t, katexLib) === "", "…and a step on it says nothing of it again");
}
{
  const { lookAtBoard, lookAtStep } = await import("../../board/agent-check.ts");
  const quick = (what, text, max, test) => { const t0 = performance.now(), l = lookAtBoard(text, katexLib), ms = performance.now() - t0; ok(ms < max && test(l), `${what}: quick`, { ms, ...l, told: l.told.slice(0, 300) }); };
  quick("a circle's long detail", board([{ id: "o", shape: "circle", text: "t", w: 100, h: 100, detail: "*a _b ".repeat(10_000) }]), 1500, (l) => !l.refused);
  quick("5,000 pictures that aren't there", board(Array.from({ length: 5000 }, (_, i) => ({ id: "n" + i, text: "t", image: "itm" + i })), { images: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ["item" + i, { src: "https://x.test/a.png", w: 1, h: 1 }])) }), 2500, (l) => /no picture named "itm0"/.test(l.told));
  quick("5,000 questions that lead to no item", board(Array.from({ length: 5000 }, (_, i) => ({ id: "answer" + i, kind: "ask", input: "text", text: "Q", check: { accept: ["a"] }, next: { right: "answe" + i } }))), 4000, (l) => !l.refused);
  // (a formula in the detail: its size isn't known, so nothing is said of its lines)
  ok(!/cut/.test(lookAtBoard(board([{ id: "o", shape: "circle", w: 60, h: 60, detail: "$\\frac{1}{2}$" }]), katexLib).told), "a circle's detail with a formula: not said to be cut");
  ok(/decide\[0\]\.about \(item "a"\): math error/.test(lookAtBoard(board([{ id: "a", kind: "ask", input: "text", text: "Pick", decide: [{ name: "a-red-ball", about: "$\\frac{a}$" }, { name: "b", about: "b" }] }]), katexLib).told), "what a question's decision says of an answer is looked at");
  // what a step left as it was isn't told again
  const n = (o) => board([{ id: "a", title: "A", text: "$\\frac{a}$", ...o }]);
  ok(lookAtStep(n({ title: "$x$" }), n({}), katexLib, [{ page: 0, id: "a", fields: ["title"] }]) === "", "a title changed: its text's old error isn't told");
  ok(/\[a\], text: math error/.test(lookAtStep(n({ title: "$x$" }), n({}), katexLib, [{ page: 0, id: "a", fields: ["title", "text"] }])), "…but is when the text was given too");
  const red = { id: "r", text: "r", colour: "red" };
  ok(lookAtStep(board([{ id: "g", kind: "group", children: [red] }]), board([red, { id: "g", kind: "group", children: [] }]), katexLib) === "", "moved into a frame: its old unknown field isn't told");
  const many = Array.from({ length: 201 }, (_, i) => ({ id: "n" + i, text: "t", colour: "red" }));
  ok(lookAtStep(board(many.slice(1)), board(many), katexLib) === "", "one of 201 wrong items deleted: nothing new");
  // arrows between the same two items
  const arrows = (...l) => board([{ id: "a", text: "a" }, { id: "b", text: "b" }], { edges: l.map((label) => ({ from: "a", to: "b", label })) }), own = [{ page: 0, id: "a->b#2", arrow: true }];
  ok(/\n- \[a->b#2\], label: math error/.test(lookAtStep(arrows("ok", "$\\frac{a}$"), arrows("ok"), katexLib, own)), "a second arrow's error: by the name whiteboard_read gives it");
  ok(lookAtStep(arrows("$\\frac{a}$", "ok"), arrows("$\\frac{a}$"), katexLib, own) === "", "a good second arrow: the first one's old error isn't told");
  ok(lookAtStep(arrows("$\\frac{a}$"), arrows("ok", "$\\frac{a}$"), katexLib) === "", "the first arrow deleted: the second's old error isn't new");
}
{
  // a formula given bare is typeset as the board shows it
  const { call } = rig({ "/s.board.json": board([{ id: "f", text: "$$x$$" }]) });
  let r = await call("whiteboard_add", { path: B, kind: "formula", text: "x^" });
  ok(!r.isError && /text: math error in "x\^"/.test(r.text), "a formula added without dollars: its error is told", r.text);
  await call("whiteboard_read", { path: B });
  r = await call("whiteboard_change", { path: B, id: "f", text: "y^" });
  ok(!r.isError && /\[f\], text: math error in "y\^"/.test(r.text), "…and one changed", r.text);
  const none = rig({ "/s.board.json": board(two) }, { katex: async () => { throw new Error("no"); } });
  r = await none.call("whiteboard_add", { path: B, kind: "note", text: "$x^$" });
  ok(!r.isError && /weren't typeset to check them/.test(r.text), "KaTeX not to be had: said", r.text);
}
{
  const { markdownProblems, markdownLines } = await import("./nb-check.ts"), { lookAtBoard } = await import("../../board/agent-check.ts");
  for (const [what, md, bad] of [
    ["a brace not closed, no command", "$x+{y$", true], ["…after ^", "so $x^{2$ is", true],
    ["…in a table without outer bars, after a price", "A | B\n---|---\n$10 | ($x^{2$)", true], ["…with them", "| A | B |\n|---|---|\n| $10 | ($x^{2$) |", true],
    ["…over two lines", "$x+\ny^{2$", true], ["…in a list's item after a price", "- $10\n- ($x^{2$)", true], ["…in $$", "$$\\frac{1}{2$$", true],
    ["…in an indented block of code", "Text\n\n    $x^{2$\n", false], ["…in a fence", "```\n$x^{2$\n```", false], ["…in a span of code", "see `$x^{2$` here", false],
    ["prices and closed braces", "$5 {a} and $6 {b}, $7", false], ["a shell's names", "use ${HOME} or $PATH", false], ["good ones", "$x^{2}$ and $\\{a$", false],
  ]) { const p = markdownProblems(md, katexLib); ok(p.some((x) => /math error/.test(x)) === bad, `a formula's brace: ${what}`, p); }
  ok(markdownLines([{ index: 0, code: "$x+{y$" }], katexLib).bad === 1, "…told by notebook_check");
  ok(lookAtBoard(board([{ id: "a", text: "Code:\n\n```\n$\nabla f$\n```" }]), katexLib).told === "", "a line break after a $ in a fence isn't a lost backslash");
  ok(/a lost \\n/.test(lookAtBoard(board([{ id: "a", text: "So $\nabla f$ is" }]), katexLib).told), "…in the text it is");
}
{
  // a long string in a compact file: only the digit changes
  const was = JSON.stringify({ a: 1, b: "a".repeat(2_000_000), c: "x".repeat(3000) });
  ok(compact(reindent(was)) === was, "a string of two million characters: laid out and back, the same");
}
console.log(`${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
