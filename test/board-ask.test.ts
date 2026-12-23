import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askMarkdown, cleanDoc, layout, type DocAsk } from "../web/board/doc";
import { answered, answerProblem, askProblems, asksOf, answerText, checkSubmission, decideRequest, stepProblem } from "../web/board/ask";
import { checkText } from "../src/board-check";
import { submissionProblem } from "../src/board-answers";

// A board's questions (`kind: "ask"`): kept by the loader, shown as a note
// by a reader without controls, their answers checked, and read and written
// by `sagebrush board answers` (web/board/ask.ts, src/board-answers.ts).
const cli = join(__dirname, "..", "src", "cli.js");
const dir = mkdtempSync(join(tmpdir(), "sb-board-ask-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const run = (args: string[], input?: string) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd: dir, input });
const file = (name: string, d: unknown) => { const f = join(dir, name); writeFileSync(f, typeof d === "string" ? d : JSON.stringify(d, null, 1)); return f; };
const ask = (o: Partial<DocAsk> & { input: DocAsk["input"] }): DocAsk => ({ id: "q", kind: "ask", text: "Q?", ...o });

const BOARD = {
  format: "sagebrush-board", version: 1, title: "Decisions",
  pages: [
    { id: "intro", title: "What happened", nodes: [{ id: "n", text: "We did things." }] },
    {
      id: "decide", title: "Decisions", layout: "column",
      nodes: [
        { id: "plan", kind: "ask", text: "Which plan?", input: "radio", required: true, options: [{ value: "a", label: "Plan A" }, { value: "b", label: "Plan **B**" }] },
        { id: "g", kind: "group", title: "More", children: [{ id: "areas", kind: "ask", text: "Which modes?", input: "check", options: ["Python", "Sage", "MATLAB"] }] },
        { id: "sure", kind: "ask", text: "How sure?", input: "scale", low: "not at all", high: "very" },
        { id: "why", kind: "ask", title: "Anything else", input: "text", lines: 3, answer: "old answer" },
      ],
    },
  ],
};

test("the loader keeps a question as one; with an input it doesn't know, a note with its title and text (as an older reader shows it)", () => {
  const d = cleanDoc({ nodes: [
    { id: "a", kind: "ask", title: "T", text: "Q", input: "check", options: ["x", { value: "y", label: "Y" }, { value: 3 }, { value: "z", label: 4 }, 5], required: true, min: 1, max: Infinity, low: "l", answer: ["x"], color: "red", w: 300, extra: 1 },
    { id: "b", kind: "ask", title: "T2", text: "Q2", input: "slider", options: ["x"] },
    { id: "c", kind: "ask", input: "number", answer: NaN },
    { id: "e", kind: "ask", input: "check", answer: ["x", 1] },
    { id: "f", kind: "ask", input: "check", answer: false, required: "yes" },
  ] });
  assert.deepEqual(d.nodes, [
    { id: "a", kind: "ask", title: "T", text: "Q", input: "check", options: ["x", { value: "y", label: "Y" }, { value: "z" }], required: true, min: 1, low: "l", answer: ["x"], color: "red", w: 300 },
    { id: "b", title: "T2", text: "Q2" },
    { id: "c", kind: "ask", input: "number" },
    { id: "e", kind: "ask", input: "check" },
    { id: "f", kind: "ask", input: "check", answer: false },
  ]);
});

test("a question as a reader without controls shows it: its text, its options marked, its answer", () => {
  const radio = ask({ input: "radio", options: [{ value: "a", label: "Plan A" }, "b"], answer: "b", required: true });
  assert.equal(askMarkdown(radio), "Q?\n\n- ○ Plan A\n- ◉ b\n\n_required_");
  assert.equal(askMarkdown(ask({ input: "check", options: ["x", "y"], answer: ["y", "zz"] })), "Q?\n\n- ☐ x\n- ☑ y\n- ☑ `zz` (not one of the options)");
  assert.equal(askMarkdown(ask({ input: "check" })), "Q?\n\n☐ _(not answered yet)_");
  // (answered with nothing, and not answered: not the same, the correctness review's 7383b15c note)
  assert.equal(askMarkdown(ask({ input: "check", options: ["x"], answer: [] })), "Q?\n\n- ☐ x\n\n_(answered: none chosen)_");
  assert.equal(askMarkdown(ask({ input: "check", options: ["x"] })), "Q?\n\n- ☐ x\n\n_(not answered yet)_");
  assert.equal(askMarkdown(ask({ input: "text", answer: " " })), "Q?\n\n_(answered: left empty)_");
  assert.equal(askMarkdown(ask({ input: "text" })), "Q?\n\n_(not answered yet)_");
  assert.equal(askMarkdown(ask({ input: "check", answer: true })), "Q?\n\n☑ yes");
  assert.equal(askMarkdown(ask({ input: "text", answer: "two\nlines" })), "Q?\n\n> two\n> lines");
  assert.equal(askMarkdown(ask({ input: "number", min: 0 })), "Q?\n\n_(not answered yet)_ · at least 0");
  assert.equal(askMarkdown(ask({ input: "scale", low: "no", answer: 4 })), "Q?\n\n**4** · from 1 (no) to 5");
  // (laid out as a note, its id kept: edges and tour steps name it)
  const { items } = layout(cleanDoc(BOARD.pages[1] as any));
  const plan = items.find((it) => it.id === "plan")!, areas = items.find((it) => it.id === "areas")!;
  assert.equal(plan.kind, "note");
  assert.match(plan.text!, /^Which plan\?\n\n- ○ Plan A\n- ○ Plan \*\*B\*\*/);
  assert.equal(areas.parent, "g");
  assert.equal(plan.w, 320);
});

test("an answer each input takes, and why not", () => {
  const opts = ["x", { value: "y", label: "Y" }];
  const cases: [Partial<DocAsk> & { input: DocAsk["input"] }, unknown, string | null][] = [
    [{ input: "check", options: opts }, ["y", "x"], null],
    [{ input: "check", options: opts }, [], null],
    [{ input: "check", options: opts }, ["x", "x"], '"x" is in its answer twice'],
    [{ input: "check", options: opts }, ["w"], `"w" is not one of its options' values ("x", "y")`],
    [{ input: "check", options: opts }, "x", "its answer is a list of its options' values (a check question takes any of them)"],
    [{ input: "check" }, true, null],
    [{ input: "check" }, ["x"], "a yes/no box's answer is true or false"],
    [{ input: "radio", options: opts }, "y", null],
    [{ input: "choice", options: opts }, "Y", `"Y" is not one of its options' values ("x", "y")`],
    [{ input: "radio", options: opts }, ["x"], "its answer is one of its options' values (a string)"],
    [{ input: "text" }, "", null],
    [{ input: "text" }, "a".repeat(10_001), "its answer is longer than 10000 characters"],
    [{ input: "number", min: 0, max: 1, step: 0.1 }, 0.3, null],
    [{ input: "number", min: 0, max: 1, step: 0.1 }, 0.35, "its answer 0.35 is not on its step, 0.1"],
    [{ input: "number", min: 0 }, -1, "its answer -1 is less than its min, 0"],
    [{ input: "number" }, Infinity, "its answer is a finite number"],
    [{ input: "scale" }, 5, null],
    [{ input: "scale" }, 6, "its answer 6 is not from 1 to 5"],
    [{ input: "scale", min: 0, max: 10 }, 2.5, "its answer is a whole number"],
  ];
  for (const [q, ans, want] of cases) assert.equal(answerProblem(ask(q), ans), want, JSON.stringify([q, ans]));
  // (off its step however many steps away; decimal steps still taken; steps that can't be counted refused: the correctness review's CORR-738-1)
  assert.equal(answerProblem(ask({ input: "number", min: 0, step: 1 }), 1000000000.5), "its answer 1000000000.5 is not on its step, 1");
  assert.equal(answerProblem(ask({ input: "number", min: 0, step: 1 }), 100000000.1), "its answer 100000000.1 is not on its step, 1");
  // (exactly, each number the decimal it is written as, at any size: the correctness review's bd46e6df and 5d768676)
  const ok = (v: number, from: number, step: number) => stepProblem(v, from, step);
  for (const [v, from, step] of [[1e9, 0, 1], [2 ** 53 - 1, 0, 1], [2 ** 53 - 2, 0, 2], [-(2 ** 53 - 1), 2 ** 53 - 1, 1], [9007199254740990, 10, 5], [0.3, 0, 0.1], [12345.7, 0, 0.1], [0.75, 0, 0.25],
    [-0.2, -1, 0.1], [0, 0, 0.1], [1.5, 0.5, 1], [2 ** 53 + 2, 0, 1], [2 ** 50 + 0.5, 0, 0.5], [1e308, -1e308, 1e300], [5, 0, 1e-320], [0, -1.2e18, 3e17]] as [number, number, number][])
    assert.equal(ok(v, from, step), null, JSON.stringify([v, from, step]));
  for (const [v, from, step] of [[2 ** 50 + 0.5, 0, 1], [1000000000000000.5, 0, 1], [0.35, 0, 0.1], [8, 1, 2], [0, -(2 ** 60), 0.75], [1e308, -1e308, 3e-300], [5, 0, 3e-320]] as [number, number, number][])
    assert.match(ok(v, from, step) ?? "", /is not on its step/, JSON.stringify([v, from, step]));
  // (2^60 is the decimal it is written as, 1152921504606847000, which 2^58's, 288230376151711740, doesn't divide: as a reader reads them)
  assert.match(ok(0, -(2 ** 60), 2 ** 58) ?? "", /is not on its step/);
  // (random starts, steps and counts at many sizes, against exact decimal arithmetic done apart: on the step accepted, half a step off refused)
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  const dec = (digits: number, exp: number) => { const n = BigInt(Math.floor(rnd() * 10 ** digits)) + 1n; return { n: rnd() < 0.5 ? -n : n, e: exp }; };
  const text = (d: { n: bigint; e: number }) => { const neg = d.n < 0n, s = (neg ? -d.n : d.n).toString(); return (neg ? "-" : "") + (d.e >= 0 ? s + "0".repeat(d.e) : (s.length > -d.e ? s.slice(0, d.e) + "." + s.slice(d.e) : "0." + "0".repeat(-d.e - s.length) + s)); };
  for (let i = 0; i < 2000; i++) {
    const e = Math.floor(rnd() * 40) - 20, f = dec(6, e + Math.floor(rnd() * 6)), st = { n: BigInt(Math.floor(rnd() * 999) + 1), e }, k = BigInt(Math.floor(rnd() * 10 ** 6)) - 500000n;
    const lo = Math.min(f.e, st.e), scale = (d: { n: bigint; e: number }) => d.n * 10n ** BigInt(d.e - lo);
    const on = { n: scale(f) + k * scale(st), e: lo }, half = { n: (scale(f) + k * scale(st)) * 2n + scale(st), e: lo };
    const [F, S, V] = [text(f), text(st), text(on)].map(Number);
    // (only numbers whose shortest form is that decimal: at most 15 significant digits)
    if ((on.n < 0n ? -on.n : on.n).toString().length > 15) continue;
    assert.equal(ok(V, F, S), null, JSON.stringify([text(on), text(f), text(st)]));
    const H = Number(text({ n: half.n * 5n, e: lo - 1 }));
    if ((half.n * 5n < 0n ? -half.n * 5n : half.n * 5n).toString().replace(/0+$/, "").length <= 15) assert.match(ok(H, F, S) ?? "", /not on its step/, JSON.stringify([H, F, S]));
  }
  assert.equal(answerProblem(ask({ input: "check", options: Array.from({ length: 101 }, (_, i) => String(i)) }), Array.from({ length: 101 }, (_, i) => String(i))), "its answer lists more than 100 values");
  assert.equal(answerText(ask({ input: "radio", options: opts, answer: "y" })), '"y" (Y)');
  assert.equal(answerText(ask({ input: "check", options: opts, answer: [] })), "(none chosen)");
});

test("a question's problems as written, past the schema", () => {
  const p = (q: Partial<DocAsk> & { input: DocAsk["input"] }) => askProblems(ask(q)).map((x) => `${x.level} ${x.field}: ${x.message}`);
  assert.deepEqual(p({ input: "radio", options: ["a", "b"] }), []);
  assert.deepEqual(p({ input: "radio", text: undefined }), ["error : a question with no `text` (nor `title`): the reader sees nothing to answer", "error options: a radio question needs `options`: the values the reader chooses one of"]);
  assert.deepEqual(p({ input: "check", options: ["a", { value: "a", label: "A" }] }), ['error options: the value "a" is in its options twice: an answer names one option']);
  assert.deepEqual(p({ input: "text", options: ["a"], lines: 0, step: 1 }), ["warning options: `options` are for check, radio and choice questions: a text question leaves them aside", "warning step: `step` is for a number question: a text question leaves it aside", "error lines: a text field's lines are a whole number from 1 to 50"]);
  assert.deepEqual(p({ input: "number", min: 2, max: 1, step: 0 }), ["error min: its min (2) is more than its max (1)", "error step: its step is more than 0"]);
  assert.deepEqual(p({ input: "scale", min: 1, max: 1000 }), ["error max: a scale of more than 100 values (from 1 to 1000): a number question takes a range"]);
  assert.deepEqual(p({ input: "scale", min: 3, max: 3 }), ["error min: its min (3) is not less than its max (3)"]);
  // (ends past 2^53: refused, before any control is made of them, CORR-448-4)
  assert.deepEqual(p({ input: "scale", min: 9007199254740992, max: 9007199254740994 }), ["error min: a scale's min and max are whole numbers, at most 2^53 - 1 from 0"]);
  assert.deepEqual(p({ input: "radio", options: ["a"], answer: "b" }), [`error answer: "b" is not one of its options' values ("a")`]);
  assert.deepEqual(p({ input: "radio", options: Array.from({ length: 13 }, (_, i) => String(i)) }), ["warning input: 13 options: `choice` shows them as a list to choose from, which fits many"]);
});

test("a question's check, hints and next as written: lint", () => {
  const p = (q: Partial<DocAsk> & { input: DocAsk["input"] }, mode?: string) => askProblems(ask(q), mode).map((x) => `${x.level} ${x.field}: ${x.message}`);
  assert.deepEqual(p({ input: "number", check: "answer == 2", hints: ["one", { code: "str(answer)" }], next: { right: "a" }, checkMs: 500, example: 2 }), []);
  assert.deepEqual(p({ input: "number", check: "answer == 2" }, "magma"), ["error check: checks and computed hints run in Python and Sage boards (for now): this board's language is magma"]);
  assert.deepEqual(p({ input: "number", hints: [{ code: "1" }] }, "matlab").slice(0, 1), ["error hints: checks and computed hints run in Python and Sage boards (for now): this board's language is matlab"]);
  assert.deepEqual(p({ input: "number", check: "  ", hints: [{ code: "" }] }), ["error check: an empty check: it is code whose last line is true (right), false (wrong) or a message (wrong, saying why)", "error hints[0]: an empty computed hint: its code's last line is the hint's text"]);
  assert.deepEqual(p({ input: "number", hints: ["h"], next: { wrong: "a" }, checkMs: 100, example: 1 }).map((s) => s.split(":")[0]), ["warning hints", "warning next", "warning checkMs", "warning example"]);
  assert.deepEqual(p({ input: "radio", options: ["a"], check: "True", example: "b" }), [`error example: "b" is not one of its options' values ("a")`]);
  assert.deepEqual(p({ input: "text", result: "right" }), ["error result: a verdict with no answer: the verdict is the answer's"]);
  // (at most 10 hints: one Check computes no more, HARD-A19-1)
  assert.deepEqual(p({ input: "text", check: "True", hints: Array.from({ length: 11 }, (_, i) => `hint ${i}`) }), ["error hints: more than 10 hints: the board shows the first 10"]);
  assert.deepEqual(p({ input: "text", check: "True", hints: Array.from({ length: 10 }, (_, i) => `hint ${i}`) }), []);
});

test("a question's decide as written: lint", () => {
  const p = (q: Partial<DocAsk> & { input: DocAsk["input"] }) => askProblems(ask(q)).map((x) => `${x.level} ${x.field}: ${x.message}`);
  assert.deepEqual(p({ input: "text", decide: [{ name: "confuses-transitive-with-two-transitive", about: "pairs" }, { name: "thinks-it-means-abelian" }] }), []);
  assert.deepEqual(p({ input: "text", decide: [{ name: "wrong" }, { name: "Two-Words-Only" }, { name: "has_underscore-in-it" }] }).map((s) => s.split(":")[0]), ["error decide[0].name", "error decide[1].name", "error decide[2].name"]);
  assert.match(p({ input: "text", decide: [{ name: "wrong" }] })[0], /words of lowercase letters and digits joined by hyphens, at least three/);
  assert.deepEqual(p({ input: "text", decide: [{ name: "a-b-c" }, { name: "a-b-c" }] }), ['error decide[1].name: "a-b-c" is in its decide twice: the host\'s decision names one']);
  assert.deepEqual(p({ input: "text", decide: Array.from({ length: 33 }, (_, i) => ({ name: `option-number-${i}` })) }), ["error decide: more than 32 things to decide among"]);
  assert.deepEqual(p({ input: "text", decide: [{ name: "a-b-" + "c".repeat(80) }] }).length, 1);
  assert.deepEqual(p({ input: "text", decide: [{ name: "a-b-c", about: "x".repeat(2001) }] }).map((s) => s.split(":")[0]), ["error decide[0].about"]);
});

test("decideRequest: a decide written badly is refused, never cleaned into another; as board check refuses it (astra's CORR-F10-1)", () => {
  const id = "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10";
  const board = (decide: unknown) => JSON.stringify({ format: "sagebrush-board", version: 1, pages: [
    { id: "p1", nodes: [{ id: "far", title: "On page 1" }] },
    { id: "p2", nodes: [{ id: "t", kind: "ask", title: "T", text: "Why?", input: "text", decide }, { id: "n", title: "Here" }] }] });
  const ask = (decide: unknown) => decideRequest({ text: board(decide), name: null, revision: null }, { sagebrush: "decide", version: 1, id, name: null, revision: null, page: { number: 2 }, item: "t", note: "because" });
  const ok = [{ name: "valid-option-name", about: "fine", next: "n" }];
  assert.equal(ask(ok).ok, true);
  const cases: [unknown, RegExp][] = [
    [[{ name: "valid-option-name" }, { name: 7 }], /decide\[1\]\.name/],
    [[{ name: "valid-option-name", about: 7 }], /decide\[0\]\.about/],
    [[{ name: "valid-option-name", next: "missing" }], /decide\[0\]\.next names no item/],
    [[{ name: "valid-option-name", next: "far" }], /decide\[0\]\.next names no item/],
    [[{ name: "valid-option-name", extra: 1 }], /doesn't know/],
    [[{ name: "valid-option-name" }, { name: "valid-option-name" }], /twice/],
    [["valid-option-name"], /decide\[0\] is not an object/],
    [{ name: "valid-option-name" }, /not a list/],
  ];
  for (const [decide, why] of cases) {
    const r = ask(decide);
    assert.equal(r.ok, false, JSON.stringify(decide));
    assert.match((r as any).message, why, JSON.stringify(decide));
    assert.equal((r as any).id, id);
    // (and board check refuses it too: the two agree)
    assert.ok(checkText(board(decide)).problems.some((x) => x.level === "error"), "board check refuses " + JSON.stringify(decide));
  }
  assert.ok(!checkText(board(ok)).problems.some((x) => x.level === "error"));
});

test("board check: a decision's `next` names an item of the question's page", () => {
  const b = { format: "sagebrush-board", version: 1, nodes: [
    { id: "q", kind: "ask", text: "Q", input: "text", decide: [{ name: "a-b-c", next: "pairs" }, { name: "d-e-f", next: "nowhere" }] },
    { id: "pairs", title: "Pairs" },
  ] };
  const got = checkText(JSON.stringify(b)).problems;
  assert.deepEqual(got.map((x) => `${x.level} ${x.path}`), ["error nodes[0].decide[1].next"]);
});

test("decideRequest: the question and options are the posted board's; only the reader's words are the frame's", () => {
  const text = JSON.stringify({ format: "sagebrush-board", version: 1, pages: [
    { title: "One", nodes: [{ id: "x", title: "Other" }] },
    { id: "p2", title: "Two", nodes: [
      { id: "t", kind: "ask", title: "Transitive", text: "What does it mean?", input: "text", decide: [{ name: "confuses-transitive-with-two-transitive", about: "pairs", next: "n" }, { name: "thinks-it-means-abelian" }] },
      { id: "plain", kind: "ask", text: "No decide", input: "text" },
      { id: "badly", kind: "ask", text: "Bad", input: "text", decide: [{ name: "bad" }] },
      { id: "n", title: "Pairs" }] }] });
  const posted = { text, name: "t.board.json", revision: "r1" }, id = "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10";
  const m = { sagebrush: "decide", version: 1, id, name: "t.board.json", revision: "r1", page: { number: 2, id: "p2" }, item: "t", note: "every pair to every pair",
    prompt: "the frame's own question", options: [{ name: "the-frame-s-option" }], extra: 1 };
  const ok = decideRequest(posted, m);
  assert.deepEqual(ok, { ok: true, request: { id, name: "t.board.json", revision: "r1", page: { number: 2, id: "p2" }, item: "t", prompt: "Transitive\n\nWhat does it mean?",
    options: [{ name: "confuses-transitive-with-two-transitive", about: "pairs" }, { name: "thinks-it-means-abelian" }], answer: "every pair to every pair" } });
  const no = (x: any, re: RegExp) => { const r = decideRequest(posted, x); assert.equal(r.ok, false); assert.match((r as any).message, re); return r; };
  assert.equal((no({ ...m, note: " \n " }, /says nothing/) as any).id, id);
  no({ ...m, note: "x".repeat(10001) }, /at most 10000 characters/);
  no({ ...m, item: "plain" }, /nothing to decide among/);
  no({ ...m, item: "badly" }, /can't be decided as written/);
  no({ ...m, item: "x" }, /no question on page 2/);
  no({ ...m, page: { number: 3 } }, /not a page of the board/);
  no({ ...m, page: { number: 2, id: "other" } }, /page id/);
  no({ ...m, revision: "r0" }, /name and revision/);
  no({ ...m, sagebrush: "answers" }, /not a request to decide/);
  assert.equal(no({ ...m, id: "nope" }, /UUID/).hasOwnProperty("id"), false);
  const deep: any = { ...m, note: "x", more: { a: { b: { c: { d: 1 } } } } };
  no(deep, /nests at most 4 deep/);
  const cyc: any = { ...m }; cyc.self = cyc;
  no(cyc, /more than 10000 values|nests at most/);
  no({ ...m, when: new Date() }, /plain JSON data/);
});

test("board check: `next` names an item of the question's page", () => {
  const b = { format: "sagebrush-board", version: 1, nodes: [
    { id: "q", kind: "ask", text: "Q", input: "text", check: "True", next: { right: "done", wrong: "hepl" } },
    { id: "done", title: "Done" }, { id: "help", title: "Help" },
  ] };
  const got = checkText(JSON.stringify(b)).problems;
  assert.deepEqual(got.map((x) => `${x.level} ${x.path}`), ["error nodes[0].next.wrong"]);
  assert.match(got[0].message, /no item "hepl" on this page.*help/);
});

test("the questions of a board, page by page, those in groups too", () => {
  assert.deepEqual(asksOf(cleanDoc(BOARD)).map((q) => [q.page, q.pageId, q.pageTitle, q.ask.id]), [[2, "decide", "Decisions", "plan"], [2, "decide", "Decisions", "areas"], [2, "decide", "Decisions", "sure"], [2, "decide", "Decisions", "why"]]);
  assert.deepEqual(asksOf(cleanDoc(BOARD.pages[1] as any)).map((q) => [q.page, q.pageId, q.ask.id]), [[1, undefined, "plan"], [1, undefined, "areas"], [1, undefined, "sure"], [1, undefined, "why"]]);
});

test("board check: a board's questions are checked, at their places in the file", () => {
  const bad = { format: "sagebrush-board", version: 1, nodes: [
    { id: "a", kind: "ask", text: "Q", input: "radio", options: ["x"], answer: "y" },
    { id: "g", kind: "group", children: [{ id: "b", kind: "ask", text: "Q", input: "scale", min: 5, max: 1 }] },
    { id: "c", kind: "ask", text: "Q", input: "slider" },
  ] };
  const got = checkText(JSON.stringify(bad)).problems;
  assert.deepEqual(got.map((p) => `${p.level} ${p.path}`), ["error nodes[2].input", "error nodes[0].answer", "error nodes[1].children[0].min"]);
  assert.match(got[0].message, /slider/);
  assert.equal(got[1].message, `"y" is not one of its options' values ("x")`);
  assert.equal(got[2].message, "its min (5) is not less than its max (1)");
  assert.deepEqual(checkText(JSON.stringify(BOARD)).problems, []);
});

test("board answers: the questions and their answers; --json for a program", () => {
  const f = file("d.board.json", BOARD);
  let r = run(["board", "answers", f]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    "d.board.json: 4 questions, 1 answered; required, not answered: \"plan\"",
    "page 2 (Decisions):",
    "  plan [radio, required] Which plan?", "    (not answered)",
    "  areas [check] Which modes?", "    (not answered)",
    "  sure [scale] How sure?", "    (not answered)",
    "  why [text] Anything else", '    "old answer"', "",
  ].join("\n"));
  r = run(["board", "answers", "--json", f]);
  const j = JSON.parse(r.stdout);
  assert.deepEqual([j.answered, j.complete, j.missing], [1, false, [{ page: 2, id: "plan" }]]);
  assert.deepEqual(j.questions[0], { page: 2, pageId: "decide", pageTitle: "Decisions", id: "plan", input: "radio", text: "Which plan?", required: true, options: [{ value: "a", label: "Plan A" }, { value: "b", label: "Plan **B**" }], answer: null, note: null });
  assert.equal(run(["board", "answers", join(dir, "none.json")]).status, 1);
  assert.equal(run(["board", "answers"]).status, 2);
});

test("board answers --apply: a host's submission written into the board, checked; refused, nothing written", () => {
  const f = file("apply.board.json", BOARD), before = readFileSync(f, "utf8");
  let k = 0;
  const sub = (answers: unknown, extra: object = {}) => file(`sub-${++k}.json`, { sagebrush: "answers", version: 1, id: "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10", name: "d.board.json", revision: "r7", page: { number: 2, id: "decide" }, answers, comment: "thanks", ...extra });
  const refused: [string, string][] = [
    [sub({ areas: ["Python"] }), 'the required question "plan" is not answered'],
    [sub({ plan: "c" }), `the answer to "plan": "c" is not one of its options' values ("a", "b")`],
    [sub({ plan: "a", nope: 1 }), 'an answer to "nope", which is no question on page 2'],
    [sub({ plan: "a" }, { page: { number: 3 } }), "its page.number is not a page of the board (from 1 to 2)"],
    [sub({ n: "x" }, { page: { number: 1 } }), 'an answer to "n", which is no question on page 1'],
    [file("sub-x.json", { answers: {} }), "not a submission"],
    [sub({ plan: "a" }, { comment: 5 }), "its comment is not a string of at most 10000 characters"],
  ];
  for (const [s, why] of refused) {
    const r = run(["board", "answers", f, "--apply", s]);
    assert.equal(r.status, 1, why);
    assert.ok(r.stderr.includes(why), r.stderr);
    assert.match(r.stderr, /refused, nothing written/);
    assert.equal(readFileSync(f, "utf8"), before);
  }
  // (a good one: the page's answers replaced, a question left out unanswered; the rest of the file as it was)
  let r = run(["board", "answers", f, "--apply", sub({ plan: "b", areas: ["Sage", "Python"], sure: 4 })]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^apply\.board\.json: wrote the answers to page 2, with the comment "thanks"\napply\.board\.json: 4 questions, 3 answered\n/);
  assert.match(r.stdout, /plan \[radio, required\] Which plan\?\n    "b" \(Plan \*\*B\*\*\)\n/);
  const after = JSON.parse(readFileSync(f, "utf8"));
  const nodes = after.pages[1].nodes;
  assert.deepEqual([nodes[0].answer, nodes[1].children[0].answer, nodes[2].answer, "answer" in nodes[3]], ["b", ["Sage", "Python"], 4, false]);
  const expected = JSON.parse(before);
  expected.pages[1].nodes[0].answer = "b"; expected.pages[1].nodes[1].children[0].answer = ["Sage", "Python"]; expected.pages[1].nodes[2].answer = 4; delete expected.pages[1].nodes[3].answer;
  assert.deepEqual(after, expected);
  assert.deepEqual(readdirSync(dir).filter((x) => x.endsWith(".tmp")), []);
  // (-o: written there, the board as it was; --json says what was applied)
  const g = file("o.board.json", BOARD), o = join(dir, "out.board.json");
  r = run(["board", "answers", g, "--apply", sub({ plan: "a" }), "-o", o, "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).applied, { page: 2, id: "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10", name: "d.board.json", revision: "r7", comment: "thanks" });
  assert.equal(JSON.parse(readFileSync(o, "utf8")).pages[1].nodes[0].answer, "a");
  assert.equal(readFileSync(g, "utf8"), JSON.stringify(BOARD, null, 1));
  // (a submission on standard input)
  r = run(["board", "answers", g, "--apply", "-", "-o", o], readFileSync(sub({ plan: "b" }), "utf8"));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(o, "utf8")).pages[1].nodes[0].answer, "b");
  // (a submission past 64 KiB: not read)
  r = run(["board", "answers", g, "--apply", sub({ plan: "a", why: "x".repeat(70_000) }), "-o", o]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /too large for a submission \(at most 64 KiB\)/);
  assert.equal(run(["board", "answers", g, "-o", o]).status, 2);
});

test("board answers --apply: a page whose questions are ambiguous or can't be answered is refused before anything is written (daybreak2's CORR-02C-1)", () => {
  const SUB = { sagebrush: "answers", version: 1, page: { number: 1 }, answers: { q: "a" } };
  // (two questions with one id: the board refuses such a document, and so does --apply; the check itself too)
  const twice = { format: "sagebrush-board", version: 1, nodes: [{ id: "q", kind: "ask", text: "Q", input: "radio", options: ["a"] }, { id: "g", kind: "group", children: [{ id: "q", kind: "ask", text: "Q", input: "number", required: true }] }] };
  const f = file("twice.board.json", twice), before = readFileSync(f, "utf8");
  let r = run(["board", "answers", f, "--apply", file("s1.json", SUB)]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /two items have the id "q"/);
  assert.equal(readFileSync(f, "utf8"), before);
  assert.equal(submissionProblem(cleanDoc(twice), SUB), 'two questions on page 1 have the id "q"');
  // (a question that can't be answered as written: a radio question without options)
  const bad = { format: "sagebrush-board", version: 1, nodes: [{ id: "q", kind: "ask", text: "Q", input: "radio", options: ["a"] }, { id: "r", kind: "ask", text: "R", input: "radio" }] };
  const g = file("bad.board.json", bad), was = readFileSync(g, "utf8");
  r = run(["board", "answers", g, "--apply", file("s2.json", SUB)]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the question "r" can't be answered as written \(options: a radio question needs `options`/);
  assert.equal(readFileSync(g, "utf8"), was);
});

test("board answers --apply writes the board whole: a new file of a random name, its mode kept, nothing left when it fails (daybreak2's SEC-02C-2)", () => {
  const sub = file("s3.json", { sagebrush: "answers", version: 1, page: { number: 2 }, answers: { plan: "a" } });
  const sub2 = join(dir, "w");
  mkdirSync(sub2);
  const f = join(sub2, "m.board.json");
  writeFileSync(f, JSON.stringify(BOARD));
  chmodSync(f, 0o600);
  let r = run(["board", "answers", f, "--apply", sub]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(sub2), ["m.board.json"]);
  // (-o a directory: the rename fails; the new file is removed)
  const d = join(sub2, "adir");
  mkdirSync(d);
  r = run(["board", "answers", f, "--apply", sub, "-o", d]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /adir: /);
  assert.deepEqual(readdirSync(sub2).sort(), ["adir", "m.board.json"]);
});

test("every question can be answered in words: a note, kept, shown, counted as an answer, applied and reported (William's rule)", () => {
  // (kept by the loader; a note only of spaces is no answer)
  const d = cleanDoc({ nodes: [{ id: "q", kind: "ask", text: "Q?", input: "radio", options: ["a"], note: "neither" }, { id: "r", kind: "ask", input: "text", note: 5 }] });
  assert.deepEqual(d.nodes, [{ id: "q", kind: "ask", text: "Q?", input: "radio", options: ["a"], note: "neither" }, { id: "r", kind: "ask", input: "text" }]);
  assert.equal(answered(ask({ input: "radio", note: "neither" })), true);
  assert.equal(answered(ask({ input: "radio", note: "  " })), false);
  // (shown: in place of "not answered yet", or beside the answer)
  assert.equal(askMarkdown(ask({ input: "radio", options: ["a"], note: "neither\nreally" })), "Q?\n\n- ○ a\n\n_In the reader's words:_\n\n> neither\n> really");
  assert.equal(askMarkdown(ask({ input: "number", min: 0, answer: 3, note: "about" })), "Q?\n\n**3** · at least 0\n\n_In the reader's words:_\n\n> about");
  assert.equal(askMarkdown(ask({ input: "text", note: "x" })), "Q?\n\n_In the reader's words:_\n\n> x");
  assert.deepEqual(askProblems(ask({ input: "text", note: "x".repeat(10_001) })).map((x) => x.field), ["note"]);
  // (applied: a required question answered in words; notes checked as answers are; reported)
  const f = file("notes.board.json", BOARD), before = readFileSync(f, "utf8");
  const sub = (answers: unknown, notes: unknown) => file(`n-${Math.random().toString(36).slice(2)}.json`, { sagebrush: "answers", version: 1, page: { number: 2 }, answers, notes });
  for (const [s, why] of [[sub({}, { plan: "  " }), 'the required question "plan" is not answered'], [sub({}, { plan: 5 }), 'the note to "plan" is not a string of at most 10000 characters'],
    [sub({}, { nope: "x" }), 'a note to "nope", which is no question on page 2'], [sub({}, ["x"]), "its notes are not an object"]] as [string, string][]) {
    const r = run(["board", "answers", f, "--apply", s]);
    assert.equal(r.status, 1, why);
    assert.ok(r.stderr.includes(why), r.stderr);
    assert.equal(readFileSync(f, "utf8"), before);
  }
  let r = run(["board", "answers", f, "--apply", sub({ sure: 4 }, { plan: "Neither: do C", sure: "fairly" })]);
  assert.equal(r.status, 0, r.stderr);
  const nodes = JSON.parse(readFileSync(f, "utf8")).pages[1].nodes;
  assert.deepEqual([nodes[0].answer, nodes[0].note, nodes[2].answer, nodes[2].note, "note" in nodes[3]], [undefined, "Neither: do C", 4, "fairly", false]);
  assert.match(r.stdout, /4 questions, 2 answered\n/);
  assert.match(r.stdout, /  plan \[radio, required\] Which plan\?\n    in words: "Neither: do C"\n/);
  assert.match(r.stdout, /  sure \[scale\] How sure\?\n    4\n    in words: "fairly"\n/);
  const j = JSON.parse(run(["board", "answers", "--json", f]).stdout);
  assert.deepEqual([j.questions[0].note, j.questions[0].answer, j.complete], ["Neither: do C", null, true]);
});

test("checkSubmission: a host's check, against the board posted on the channel; only the known fields back", () => {
  const text = JSON.stringify(BOARD), posted = { text, name: "d.board.json", revision: "r7" }, id = "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10";
  const m = { sagebrush: "answers", version: 1, id, name: "d.board.json", revision: "r7", page: { number: 2, id: "decide", title: "Decisions", x: 1 }, answers: { plan: "a" }, notes: { why: "more" }, comment: "c", extra: { y: 1 } };
  assert.deepEqual(checkSubmission(posted, m), { ok: true, submission: { id, name: "d.board.json", revision: "r7", page: { number: 2, id: "decide", title: "Decisions" }, answers: { plan: "a" }, notes: { why: "more" }, comment: "c" } });
  const no = (x: unknown) => { const r = checkSubmission(posted, x); assert.equal(r.ok, false); return r as { ok: false; id?: string; message: string }; };
  assert.deepEqual(no({ ...m, answers: { plan: "z" } }), { ok: false, id, message: `the answer to "plan": "z" is not one of its options' values ("a", "b")` });
  assert.equal(no({ ...m, id: "nope" }).id, undefined);
  assert.match(no({ ...m, revision: "r6" }).message, /name and revision/);
  assert.match(no({ ...m, page: { number: 2, id: "intro" } }).message, /page id/);
  assert.match(no({ ...m, page: { number: 2, title: "Other" } }).message, /page title/);
  assert.match(no({ ...m, comment: "x".repeat(70_000) }).message, /at most 64 KiB/);
  assert.match(no({ ...m, answers: { plan: new Date() } }).message, /plain JSON/);
  assert.match(no({ ...m, answers: new Map() }).message, /plain JSON/);
  assert.match(no({ ...m, answers: { plan: NaN } }).message, /finite/);
  assert.match(no({ ...m, page: { number: 2, a: { b: { c: { d: 1 } } } } }).message, /4 deep/);
  const cyc: any = { ...m }; cyc.self = cyc;
  assert.match(no(cyc).message, /more than 10000 values|4 deep/);
  // (wide or long: refused as found, before its values are taken: the hardening review's HARD-A6E-1)
  const wide = new Proxy(new Array(20_000).fill("a"), { get: (t, k) => { if (typeof k === "string" && /^\d+$/.test(k) && Number(k) > 10) throw new Error("read past the budget"); return (t as any)[k]; } });
  assert.match(no({ ...m, answers: { plan: wide } }).message, /more than 10000 values/);
  const many: Record<string, string> = {};
  for (let i = 0; i < 12_000; i++) many["k" + i] = "x";
  assert.match(no({ ...m, notes: many }).message, /more than 10000 values/);
  assert.match(no({ ...m, comment: "x".repeat(70_000) }).message, /at most 64 KiB/);
  assert.match(no({ ...m, notes: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["n" + i, "y".repeat(2000)])) }).message, /at most 64 KiB/);
  // (the posted object's text changed: its board read again, HARD-A6E-2)
  const p2 = { text: JSON.stringify({ nodes: [{ id: "plan", kind: "ask", text: "Q", input: "radio", options: ["a"] }] }), name: "d.board.json", revision: "r7" };
  const m1 = { ...m, page: { number: 1 }, answers: { plan: "a" }, notes: {} };
  assert.equal(checkSubmission(p2, m1).ok, true);
  p2.text = JSON.stringify({ nodes: [{ id: "plan", kind: "ask", text: "Q", input: "radio", options: ["b"] }] });
  assert.match((checkSubmission(p2, m1) as any).message, /not one of its options/);
  // (a board that isn't JSON, or two items with one id: no answers to it)
  assert.match((checkSubmission({ text: "graph TD; a-->b", name: "d.board.json", revision: "r7" }, m) as any).message, /has no questions/);
});

test("questions named as a plain object's inherited names (constructor, toString, __proto__): their notes and answers are their own (astra's CORR-299-1)", () => {
  const text = '{"format": "sagebrush-board", "version": 1, "nodes": [' + ["constructor", "toString", "__proto__"].map((id) => `{"id": "${id}", "kind": "ask", "text": "Q", "input": "text", "required": true}`).join(", ") + "]}";
  const d = cleanDoc(JSON.parse(text)), id = "8c6f0a5e-4d43-4b8e-9b0e-2f3c1a7d9e10";
  const sub = (answers: string, notes: string) => JSON.parse(`{"sagebrush": "answers", "version": 1, "id": "${id}", "page": {"number": 1}, "answers": ${answers}, "notes": ${notes}}`);
  // (none answered: refused, not a crash)
  assert.equal(submissionProblem(d, sub("{}", "{}")), 'the required question "constructor" is not answered');
  assert.equal((checkSubmission({ text }, sub("{}", "{}")) as any).message, 'the required question "constructor" is not answered');
  // (each answered, in words or with an answer: taken)
  const all = sub('{"toString": "a"}', '{"constructor": "in words", "__proto__": "also in words"}');
  assert.equal(submissionProblem(d, all), null);
  const r = checkSubmission({ text }, all) as any;
  assert.equal(r.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(r.submission.notes, "__proto__"), true);
  // (the command line: refused with the same words, and applied)
  const f = file("inherited.board.json", text), before = readFileSync(f, "utf8");
  let c = run(["board", "answers", f, "--apply", file("inh-1.json", sub("{}", '{"constructor": "  "}'))]);
  assert.equal(c.status, 1, c.stderr);
  assert.match(c.stderr, /the required question "constructor" is not answered/);
  assert.equal(readFileSync(f, "utf8"), before);
  c = run(["board", "answers", f, "--apply", file("inh-2.json", all)]);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /3 questions, 3 answered\n/);
});
