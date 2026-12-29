// ci: web-runner order=612 runner=bun
// An agent's write and edit of a whiteboard (file-tools.ts with board/agent-check.ts): what the page couldn't open is
// refused with why, nothing written; anything else wrong with it (an arrow to no item, an unknown field, a formula whose
// backslash JSON took) is told in the answer, the write done, only what the change brought; a board already broken can be
// put right step by step; and an edit takes the text as read showed it, laid out, the file kept as compact as it was.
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
  const T = fileTools({ locations: () => [L], may: () => "write", author: () => ({ kind: "agent", actor: "agent:test", label: "Test", place: "this browser", person: null }), katex: async () => katexLib, boardCheck: () => { loads++; return import("../../board/agent-check.ts"); }, ...o });
  const call = (n, a) => T.call(n, a, new AbortController().signal);
  const edit = async (p, from, to, more = {}) => { const r = await call("read", { path: `lite:${p}` }); return call("edit", { path: `lite:${p}`, expected_revision: /revision (sha256:\w+)/.exec(r.text)[1], old_string: from, new_string: to, ...more }); };
  return { L, call, edit };
};

// ---- a board with nothing wrong: nothing said
{
  const { L, call, edit } = rig({ "/s.board.json": board(two), "/n.json": "{}" });
  let r = await call("write", { path: "lite:/new.board.json", content: board(two) });
  ok(!r.isError && /^Made .*\)\.$/.test(r.text), "a good new board: made, nothing more said", r.text);
  r = await edit("/s.board.json", `"edges":[]`, `"edges":[{"from":"a","to":"b"}]`);
  ok(!r.isError && /revision sha256:\w+\)\.$/.test(r.text), "a good edit: made, nothing more said", r.text);
  const n = loads;
  r = await call("write", { path: "lite:/x.json", content: "{not" });
  ok(!r.isError && loads === n, "another JSON file isn't looked at, the check not fetched", r.text);
  ok(L.now("/x.json") === "{not", "and is written as given");
}
// ---- what the page couldn't open: refused, nothing written
{
  const was = board(two), { L, call, edit } = rig({ "/s.board.json": was });
  for (const [what, from, to, why] of [
    ["broken JSON", `"nodes":[`, `"nodes":[,`, /not JSON.*line 1, column/],
    ["two items of one id", `"id":"b"`, `"id":"a"`, /two items have the id "a"/],
    ["no nodes", `"nodes"`, `"items"`, /needs nodes/],
    ["a later version", `"version":1`, `"version":99`, /version 99/],
    ["another format", `sagebrush-board`, `miro`, /its format is/],
  ]) {
    const r = await edit("/s.board.json", from, to);
    ok(r.isError && why.test(r.text) && /Nothing was written/.test(r.text) && L.now("/s.board.json") === was, `${what}: refused, the board as it was`, r.text);
  }
  const r = await call("write", { path: "lite:/new.board.json", content: "# My board" });
  ok(r.isError && L.now("/new.board.json") === null, "a new board that isn't one: not made", r.text);
}
// ---- anything else wrong: written, and told with the item's id
{
  const { L, edit } = rig({ "/s.board.json": board(two) });
  let r = await edit("/s.board.json", `"edges":[]`, `"edges":[{"from":"a","to":"answer"}]`);
  ok(!r.isError && /edges\[0\]\.to: .*no item .*"answer"/.test(r.text) && L.now("/s.board.json").includes("answer"), "an arrow to no item: written, and told", r.text);
  r = await edit("/s.board.json", `"w":260}]`, `"w":260,"colour":"red"}]`);
  ok(!r.isError && /nodes\[1\].*\(item "b"\).*colou?r/.test(r.text) && !/answer/.test(r.text) && /1 problem was there before/.test(r.text), "an unknown field: told with its item; the arrow from before only counted", r.text);
  r = await edit("/s.board.json", `{"id":"a"`, `{"id":"z","text":"new","x":0,"y":300},{"id":"a"`);
  ok(!r.isError && !/to put right/.test(r.text) && /2 problems were there before/.test(r.text), "an item added before them: the same problems, at other places, aren't new", r.text);
}
// ---- formulas whose backslash JSON took
{
  const { L, call, edit } = rig({ "/s.board.json": board(two) });
  let r = await edit("/s.board.json", `Those that are 1 mod 4`, String.raw`Then $\frac{p-1}{2}$ squares`);
  ok(!r.isError && /item "b".*form feed/.test(r.text) && /written twice/.test(r.text), String.raw`\frac with one backslash: told, and how it's written`, r.text);
  r = await edit("/s.board.json", String.raw`$\frac{p-1}{2}$`, String.raw`$\\frac{p-1}{2}$`);
  ok(!r.isError && !/to put right/.test(r.text) && JSON.parse(L.now("/s.board.json")).nodes[1].text === String.raw`Then $\frac{p-1}{2}$ squares`, "put right: nothing more said", r.text);
  r = await call("write", { path: "lite:/n.board.json", content: String.raw`{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"so $a \neq b$ and $\nu$"}]}` });
  ok(!r.isError && /line break in a formula before "eq"/.test(r.text), String.raw`\neq with one backslash (a line break): told`, r.text);
  r = await call("write", { path: "lite:/m.board.json", content: String.raw`{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"costs\nu and $x$\neq is a word"},{"id":"o","text":"$$\\nabla f$$\nexists"}]}` });
  ok(!r.isError && !/to put right/.test(r.text), "line breaks outside formulas, and right ones: nothing said", r.text);
  r = await call("write", { path: "lite:/k.board.json", content: board([{ id: "n", text: "$\\frac{a}$" }]) });
  ok(!r.isError && /math error/.test(r.text), "math KaTeX can't typeset: told", r.text);
}
// ---- a board that's broken already: put right step by step
{
  const { L, edit } = rig({ "/s.board.json": board([{ id: "a", text: "1" }, { id: "a", text: "2" }, { id: "b", text: "3" }, { id: "b", text: "4" }]) });
  let r = await edit("/s.board.json", `"id":"a","text":"2"`, `"id":"c","text":"2"`);
  ok(!r.isError && /still can't be opened as a board: .*"b"/.test(r.text), "one of two faults put right: written, the other said", r.text);
  r = await edit("/s.board.json", `"id":"b","text":"4"`, `"id":"d","text":"4"`);
  ok(!r.isError && !/still/.test(r.text) && JSON.parse(L.now("/s.board.json")).nodes.map((n) => n.id).join("") === "acbd", "and the other: a board again", r.text);
}
// ---- an edit of what read showed, laid out
{
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: "n" + i, text: `Note ${i}`, x: i * 300, y: 0 }));
  const was = board(nodes, { seed: 0 }).replace(`"seed":0`, `"seed":9007199254740993`) + "\n", { L, call, edit } = rig({ "/m.board.json": was, "/two.json": `{ "a": 1, "b": "${"x".repeat(3000)}" }` });
  const shown = (await call("read", { path: "lite:/m.board.json" })).text;
  ok(/pretty-printed/.test(shown) && /\n\s+\d+\t\s+"text": "Note 0"/.test(shown), "read shows it laid out", shown.slice(0, 400));
  let r = await edit("/m.board.json", `"id": "n7",\n   "text": "Note 7"`, `"id": "n7",\n   "text": "Note  seven, \\"7\\""`);
  ok(!r.isError && L.now("/m.board.json") === was.replace(`"Note 7"`, `"Note  seven, \\"7\\""`), "an edit of the text as read showed it: made, every other character of the file as it was", r.text);
  r = await edit("/m.board.json", `"y": 0`, `"y": 1`);
  ok(r.isError && /200 times/.test(r.text), "not unique in the view: refused as ever", r.text);
  r = await edit("/m.board.json", `"id": "n8",`, `"id": "n8"`);
  ok(r.isError && /not JSON/.test(r.text) && /Nothing was written/.test(r.text), "an edit of the view that breaks the JSON: refused", r.text);
  r = await edit("/two.json", `"a": 9`, `"a": 2`);
  ok(r.isError && /isn't in/.test(r.text), "a file with spaces of its own: matched only as it is", r.text);
  ok(laidOut("/two.json", L.now("/two.json")) === null && compact(reindent(`{"a":[1, 2,{}],"b c":"x \\" y"}`)) === `{"a":[1,2,{}],"b c":"x \\" y"}`, "compact is reindent's other way round, strings untouched");
}
// ---- a file with a byte order mark: read past it, as the page does
{
  const was = "\ufeff" + board(two), { L, edit } = rig({ "/s.board.json": was });
  const r = await edit("/s.board.json", `"id":"b"`, `"id":"a"`);
  ok(r.isError && /two items have the id "a"/.test(r.text) && L.writes === 0, "a board after a byte order mark, two items of one id: refused, the board as it was", r.text);
}
// ---- a problem is its item's: the same one on another item is new
{
  const red = [{ ...two[0] }, { ...two[1], colour: "red" }], frac = [{ ...two[0], text: "one" }, { ...two[1], text: "$\\frac{a}$" }];
  let { edit } = rig({ "/s.board.json": board(red) });
  let r = await edit("/s.board.json", `{"id":"a",`, `{"id":"a","colour":"red",`);
  ok(!r.isError && /nodes\[0\].*\(item "a"\)/.test(r.text) && !/item "b"/.test(r.text) && /1 problem was there before/.test(r.text), "a field unknown on b, put on a too: a's is told", r.text);
  ({ edit } = rig({ "/s.board.json": board(red) }));
  r = await edit("/s.board.json", `{"id":"a"`, `{"id":"a","colour":"red"`);
  r = await edit("/s.board.json", `"w":260,"colour":"red"}]`, `"w":260}]`);
  ok(!r.isError && !/to put right/.test(r.text), "taken off b: nothing new", r.text);
  ({ edit } = rig({ "/s.board.json": board(red) }));
  const { lookAtBoard } = await import("../../board/agent-check.ts");
  let l = lookAtBoard(board([{ ...two[0], colour: "red" }, two[1]]), board(red), katexLib);
  ok(/item "a"/.test(l.told) && !/before this change/.test(l.told), "moved from b to a: told, on a", l);
  l = lookAtBoard(board([{ ...two[0], text: "$\\frac{a}$" }, frac[1]]), board(frac), katexLib);
  ok(/item "a".*math error/.test(l.told) && !/item "b"/.test(l.told), "a formula wrong on both: a's is the new one", l);
  l = lookAtBoard(board(two, { edges: [{ from: "a", to: "x" }, { from: "b", to: "x" }] }), board(two, { edges: [{ from: "b", to: "x" }] }), null);
  ok(/edges\[0\]\.to/.test(l.told) && !/edges\[1\]/.test(l.told), "two arrows to no item, one there before: the new one is told", l);
}
// ---- pages with no id, or the same title: a problem is its page's
{
  const { lookAtBoard } = await import("../../board/agent-check.ts"), bad = "$\\frac{a}$", q = (text) => ({ nodes: [{ id: "q", text }] });
  const pages = (...ps) => JSON.stringify({ format: "sagebrush-board", version: 1, pages: ps }), told = (now, was) => lookAtBoard(now, was, katexLib).told;
  const first = (t) => ({ title: "First", ...q(t) }), second = (t) => ({ title: "Second", ...q(t) });
  let t = told(pages(first(bad), second(bad)), pages(first("fine"), second(bad)));
  ok(/pages\[0\]/.test(t) && !/pages\[1\]/.test(t) && /1 problem was there before/.test(t), "two pages without ids, each with an item q: the new error is the first page's, the second's was there", t);
  t = told(pages(first("fine"), second(bad)), pages(first(bad), second("fine")));
  ok(/pages\[1\]/.test(t) && !/there before/.test(t), "one page's error put right, the same made in the other: new", t);
  t = told(pages(q(bad), q(bad)), pages(q("fine"), q(bad)));
  ok(/pages\[0\]/.test(t) && !/pages\[1\]/.test(t), "…pages without a title", t);
  t = told(pages(q("new"), first(bad), q(bad)), pages(first(bad), q(bad)));
  ok(!/pages\[/.test(t) && /2 problems were there before/.test(t), "a page put before them: theirs were there", t);
  t = told(pages(q(bad), q(bad)), pages(q(bad)));
  ok(/pages\[1\]/.test(t) && /1 problem was there/.test(t), "a copy of a page with an error: the copy's is new", t);
  t = told(pages(second(bad), first(bad)), pages(first("fine"), second(bad)));
  ok(/pages\[1\]/.test(t) && !/pages\[0\]/.test(t), "the pages changed round, an error made in one: its", t);
}
// ---- a round item's text cut: said whatever formulas other items have
{
  const round = { id: "r", shape: "stadium", w: 220, h: 70, x: 0, y: 0, text: "word ".repeat(40) }, { lookAtBoard } = await import("../../board/agent-check.ts");
  const told = (nodes, more) => lookAtBoard(board(nodes, more), null, katexLib).told;
  ok([[[round]], [[round, { id: "m", text: "$x$", x: 400, y: 0 }]], [[round], { title: "Budget $10" }]].every((a) => /item "r".*lines are cut/.test(told(...a))), "a stadium's text cut: told, with a formula in another item or a price in the title too");
  ok(/lines are cut/.test(told([{ ...round, text: "Pay $10 or $20 today: " + round.text }])), "two prices are no formula: told");
  ok(!/lines are cut/.test(told([{ ...round, text: "$x$ " + round.text }])), "its own formula, whose size isn't known here: not said");
}
// ---- formulas: a lost \n at the start, a line break inside, a question's option and hint
{
  const { lookAtBoard } = await import("../../board/agent-check.ts");
  const told = (n) => lookAtBoard(typeof n === "string" ? n : board([n]), null, katexLib).told, raw = (t) => `{"format":"sagebrush-board","version":1,"nodes":[{"id":"n","text":"${t}"}]}`;
  ok(["u$", "abla f$", "eq 0$"].every((t) => /a lost \\n/.test(told(raw("so $\\n" + t)))), String.raw`$\nu$, $\nabla f$ with one backslash, first in the formula: told`, told(raw("$\\nu$")));
  ok(["it costs 5$\\nu and 6$", "$x$\\nu and $y$", "$\\n$", "price: $5\\nup to $6"].every((t) => told(raw(t)) === ""), "prices and line breaks beside formulas: nothing said", ["it costs 5$\\nu and 6$", "$x$\\nu and $y$", "$\\n$", "price: $5\\nup to $6"].map((t) => told(raw(t))));
  ok(/math error/.test(told(raw("$x+\\n\\\\frac{a}$"))) && told(raw("$x+\\n\\\\frac{a}{b}$")) === "" && told(raw("a $5\\n\\nthen $\\\\frac{a}$")).match(/math error/g)?.length === 1, "a formula over a line break is one formula; an empty line ends it", told(raw("$x+\\n\\\\frac{a}$")));
  ok(/math error/.test(told(raw("- Cost: $10\\n- Tax ($\\\\frac{a}$)"))) && /math error/.test(told(raw("| a | b |\\n|---|---|\\n| $10 | x |\\n| y | ($\\\\frac{a}$) |"))), "a price in one item of a list or row of a table, a formula in the next: the formula is looked at", told(raw("- Cost: $10\\n- Tax ($\\\\frac{a}$)")));
  ok(/a lost \\n/.test(told(raw("- Cost: $10\\n- Tax $\\nu$"))) && told(raw("$$\\nu = 1\\n$$")) === "" && told(raw("- a $10\\n\\nu is ($x$)")) === "", "a lost \\n after a price in another item: told; a u first on a displayed formula's own line: not", [told(raw("- Cost: $10\\n- Tax $\\nu$")), told(raw("$$\\nu = 1\\n$$"))]);
  const ask = (more) => ({ id: "q", kind: "ask", input: "radio", text: "Which?", options: [{ value: "$\\frac{a}$" }, "B"], check: "answer == 'B'", ...more });
  const both = told(ask({ hints: ["$\\frac{a}$"] }));
  ok(/options\[0\]\.value.*math error/.test(both) && /hints\[0\].*math error/.test(both), "a question's option with no label, and its hint: their formulas are looked at", both);
  ok(told(ask({ options: [{ value: "$\\frac{a}$", label: "half" }, "B"], hints: [{ code: "'$\\frac{a}$'" }] })) === "", "an option's value under a label, a hint's code: not shown as text, nothing said");
}
// ---- the check not loaded: the write goes on, said; what isn't a board's JSON still refused
{
  const { L, call } = rig({}, { boardCheck: () => Promise.reject(new Error("offline")) });
  let r = await call("write", { path: "lite:/a.board.json", content: board(two) });
  ok(!r.isError && /weren't checked/.test(r.text), "the check not loaded: written, and said", r.text);
  r = await call("write", { path: "lite:/b.board.json", content: "{" });
  ok(r.isError && L.now("/b.board.json") === null, "broken JSON: refused all the same", r.text);
}
{
  // (an empty file on a machine is an empty board: broken JSON over it would lose it)
  const { L, call } = rig({ "/e.board.json": "" }, { boardCheck: () => Promise.reject(new Error("offline")) });
  const rev = /revision (sha256:\w+)/.exec((await call("read", { path: "lite:/e.board.json" })).text)?.[1] ?? "sha256:" + (await sha(enc.encode("")));
  const r = await call("write", { path: "lite:/e.board.json", content: "{", expected_revision: rev });
  ok(r.isError && /Nothing was written/.test(r.text) && L.now("/e.board.json") === "", "the check not loaded, broken JSON over an empty board: refused", r.text);
}
{
  const { call } = rig({}, { katex: () => Promise.reject(new Error("offline")) });
  const r = await call("write", { path: "lite:/f.board.json", content: board([{ id: "n", text: "$\\frac{a}$" }]) });
  ok(!r.isError && /formulas weren't typeset/.test(r.text), "KaTeX not loaded: written, and said that the formulas weren't checked", r.text);
}
// ---- the laid-out view of a compact file that ends in CRLF; an edit of the view's spaces alone
{
  const was = board([{ id: "a", text: "A" }, { id: "b", text: "x".repeat(2500) }]) + "\r\n", { L, edit } = rig({ "/c.board.json": was });
  let r = await edit("/c.board.json", `"text": "A"`, `"text": "Z"`);
  ok(!r.isError && L.now("/c.board.json") === was.replace(`"A"`, `"Z"`), "a compact file with a CRLF at its end: edited as read showed it, its end kept", r.text);
  r = await edit("/c.board.json", `"text": "Z"`, `"text":  "Z"`);
  ok(r.isError && /nothing to change/.test(r.text), "spaces of the view alone: said that nothing changes", r.text);
}
{
  const was = "\ufeff" + board([{ id: "a", text: "A" }, { id: "b", text: "x".repeat(2500) }]) + "\r\n", { L, edit } = rig({ "/bom.board.json": was });
  const r = await edit("/bom.board.json", `"text": "A"`, `"text": "Z"`);
  ok(!r.isError && new TextDecoder("utf-8", { ignoreBOM: true }).decode(L.bytes("/bom.board.json")) === was.replace(`"A"`, `"Z"`), "…with a byte order mark at its start: kept too", r.text);
}
// ---- quick on a large board
{
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: "n" + i, text: `Note ${i}: $\\frac{${i}}{2}$`, x: i * 300, y: 0 }));
  const { lookAtBoard } = await import("../../board/agent-check.ts"), t = board(nodes), t0 = performance.now();
  const l = lookAtBoard(t.replace("Note 7:", "Seven:"), t, katexLib), ms = performance.now() - t0;
  console.log(`5,000 items with a formula each: ${Math.round(ms)} ms`);
  ok(!l.refused && l.told === "" && ms < 10000, "5,000 items looked at, nothing said", { ...l, ms });
}
console.log(`${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
