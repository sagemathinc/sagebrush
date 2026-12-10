import test from "node:test";
import assert from "node:assert/strict";

// Tab completion in a MATLAB notebook cell (src/interactive.ts completeIn, src/matlab-complete.ts; William, Nov 4:
// "ra<Tab>" offered Python's raise and range, not rand): MATLAB's names only, the built-ins Sagebrush implements,
// its keywords and the workspace's variables; Python's never. Asked as the notebook asks (src/notebook-session.ts),
// and the same function behind the Jupyter kernel and the CLI prompt (test/cli-stdin.test.ts pins the prompt).
// (Python's names that MATLAB doesn't have: print and import are MATLAB functions too, so they aren't here)
const PYTHON = ["raise", "range", "return_", "lambda", "None", "True", "False", "def", "len", "dict", "isinstance", "__import__", "elif", "yield"];

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  return {
    run: (code: string, mode: Record<string, boolean> = { matlab: true }) => s.handle({ id: ++id, code, ...mode }),
    async complete(line: string, mode: Record<string, boolean> = { matlab: true }): Promise<[string[], string]> {
      await s.handle({ id: ++id, complete: line, ...mode });
      const m = msgs.filter((x) => x.matches).at(-1);
      return [m.matches, m.prefix];
    },
  };
}

test("MATLAB completes MATLAB's names: ra gives rand, randi, randn, randperm and rank, never raise or range", async () => {
  const s = await session();
  const [m, prefix] = await s.complete("ra");
  assert.equal(prefix, "ra");
  for (const n of ["rand", "randi", "randn", "randperm", "rank"]) assert.ok(m.includes(n), `${n} in ${m}`);
  for (const n of PYTHON) assert.ok(!m.includes(n), `${n} offered`);
  // (the word before the caret in a longer line, and the keywords)
  assert.deepEqual((await s.complete("x = 2 * ze"))[0], ["zeros"]);
  assert.deepEqual(await s.complete("whi"), [["which", "while"], "whi"]);
  assert.ok((await s.complete("end"))[0].includes("end"));
  // (no Python name in any completion of a single letter: every one MATLAB's)
  for (const c of "abcdefghijklmnopqrstuvwxyz") for (const n of (await s.complete(c))[0]) assert.ok(!PYTHON.includes(n) && /^[A-Za-z]\w*$/.test(n), `${c}: ${n}`);
});

test("MATLAB completes the workspace's variables and functions, a Python keyword's name as MATLAB spells it", async () => {
  const s = await session();
  await s.run("radius = 3; rate_x = 2; lambda = 1; my_total = 5;");
  const [m] = await s.complete("ra");
  assert.ok(m.includes("radius") && m.includes("rate_x"), String(m));
  // (lambda is a Python keyword, kept as _k_lambda: it completes as lambda, the variable, not Python's keyword)
  assert.deepEqual((await s.complete("lamb"))[0], ["lambda"]);
  assert.deepEqual(await s.complete("y = my_"), [["my_total"], "my_"]);
});

test("MATLAB offers nothing after a non-struct's dot or inside a character vector or string, nor in the middle of a token", async () => {
  const s = await session();
  await s.run("s.radius = 1; n = 5;");
  assert.deepEqual(await s.complete("n.ra"), [[], "ra"]);
  assert.deepEqual(await s.complete("disp('ra"), [[], "ra"]);
  assert.deepEqual(await s.complete('x = "ra'), [[], "ra"]);
  assert.deepEqual(await s.complete("x = 3e"), [[], "e"]);
  // (a closed literal, or a transpose, is not a literal: the name after it completes)
  assert.deepEqual((await s.complete("disp('a'); ze"))[0], ["zeros"]);
  assert.deepEqual((await s.complete("x = y' * ze"))[0], ["zeros"]);
  // (a transpose after a closing bracket, and a doubled quote inside a literal, which stays in it: grader A9b, A10)
  assert.deepEqual((await s.complete("x = [1 2]' * ze"))[0], ["zeros"]);
  assert.deepEqual(await s.complete("disp('it''s ze"), [[], "ze"]);
  assert.deepEqual(await s.complete(""), [[], ""]);
});

test("MATLAB completes the statement built-ins, the search path's functions, a struct's fields and a file argument's files, never a Python function (#5337)", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-mcomplete-"));
  writeFileSync(join(dir, "zzAuditSearch.m"), "function y = zzAuditSearch(x)\ny = x;\nend\n");
  writeFileSync(join(dir, "my-file.m"), "x = 1;\n");
  mkdirSync(join(dir, "zzSub"));
  writeFileSync(join(dir, "zzSub", "zzData.csv"), "1\n");
  mkdirSync(join(join(dir, "zzLib")));
  writeFileSync(join(dir, "zzLib", "zzOnPath.m"), "function zzOnPath\nend\n");
  const s = await session();
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  await s.run(`cd('${dir}'); addpath('${join(dir, "zzLib")}'); zzAuditSaved = 1; save('zzAuditSaved.mat', 'zzAuditSaved');`);
  await s.run("s.rank = 3; s.sub.radius = 2; t(2).ab = 1; lambda.ra = 1;");
  await s.run("pyOnlyZq = 5\ndef pyFnZq(): return 1\nimport math", {});
  // (the statement built-ins the compiler handles itself, src/matlab.ts WORKSPACE_FNS)
  assert.deepEqual(await s.complete("loa"), [["load"], "loa"]);
  for (const [w, n] of [["clearv", "clearvars"], ["exis", "exist"], ["whos", "whos"], ["whi", "which"], ["sav", "save"]]) assert.ok((await s.complete(w))[0].includes(n), `${w}: ${n}`);
  assert.ok(!(await s.complete("isvarn"))[0].includes("isvarname_ws"));
  // (the current folder's and the path's functions; not a file whose name is no identifier)
  assert.deepEqual(await s.complete("zzAuditSe"), [["zzAuditSearch"], "zzAuditSe"]);
  assert.deepEqual(await s.complete("x = zzOn"), [["zzOnPath"], "zzOn"]);
  assert.deepEqual((await s.complete("my"))[0].filter((n) => n.includes("file")), []);
  // (a quoted argument of a function that takes a file: the current folder's files, a folder's with / after it)
  assert.deepEqual(await s.complete("disp(load('zzAuditSav"), [["zzAuditSaved.mat"], "zzAuditSav"]);
  assert.deepEqual(await s.complete("load 'zzAuditSav"), [["zzAuditSaved.mat"], "zzAuditSav"]);
  assert.deepEqual(await s.complete('x = fopen("zzS'), [["zzSub/"], "zzS"]);
  assert.deepEqual(await s.complete("x = readmatrix('zzSub/zz"), [["zzSub/zzData.csv"], "zzSub/zz"]);
  assert.deepEqual(await s.complete("disp('zzAuditSav"), [[], "zzAuditSav"]);
  // (a struct's fields after a dot, a nested struct's, a struct array's; nothing after an index or a non-struct)
  assert.deepEqual(await s.complete("s.ra"), [["rank"], "ra"]);
  assert.deepEqual(await s.complete("disp(s."), [["rank", "sub"], ""]);
  assert.deepEqual(await s.complete("s.sub.r"), [["radius"], "r"]);
  assert.deepEqual(await s.complete("t.a"), [["ab"], "a"]);
  assert.deepEqual(await s.complete("lambda.r"), [["ra"], "r"]);
  assert.deepEqual(await s.complete("t(2).a"), [[], "a"]);
  assert.deepEqual(await s.complete("s.rank.x"), [[], "x"]);
  assert.deepEqual(await s.complete("s.nope.x"), [[], "x"]);
  // (a Python value MATLAB reads is offered; a Python function or module, which MATLAB doesn't see, is not)
  assert.deepEqual((await s.complete("pyOnlyZ"))[0], ["pyOnlyZq"]);
  assert.deepEqual((await s.complete("pyFnZ"))[0], []);
  assert.ok(!(await s.complete("mat"))[0].includes("math"));
  // (the prompt's Tab in a file argument with a match is completion, a tab without one)
  const { matlabPromptTab } = require("../src/matlab-complete");
  assert.equal(matlabPromptTab("load('zzAuditSav"), null);
  assert.deepEqual(matlabPromptTab("load('qqNone"), [["qqNone\t"], "qqNone"]);
});

test("a Magma cell completes Magma's names through the same entry point: ra offers no raise or range (grader I2)", async () => {
  const s = await session();
  await s.run("x := 1;", { magma: true });
  // (Magma is case-sensitive: its intrinsics are capitalized, so "ra" may complete nothing; Python's completer
  // would offer raise and range)
  const [m, prefix] = await s.complete("ra", { magma: true });
  assert.equal(prefix, "ra");
  for (const n of [...PYTHON, "raise", "range"]) assert.ok(!m.includes(n), `${n} offered in Magma`);
  assert.ok((await s.complete("Fac", { magma: true }))[0].includes("Factorization"), "the control: Magma's own names");
});

test("Python and Sage cells still complete Python's names", async () => {
  const s = await session();
  const [m] = await s.complete("ra", {});
  assert.ok(m.includes("raise") && m.includes("range"), String(m));
});

test("at the terminal prompt, Tab inside a character vector or string is a tab (audit B1297); outside one, completion", () => {
  const { matlabPromptTab } = require("../src/matlab-complete");
  assert.deepEqual(matlabPromptTab("disp(length('x "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("disp('ra"), [["ra\t"], "ra"]);
  assert.deepEqual(matlabPromptTab('x = "it'), [["it\t"], "it"]);
  assert.deepEqual(matlabPromptTab("disp('it''s ze"), [["ze\t"], "ze"]);
  // (a transpose with spaces before it, outside [ ] and { }: the next quote opens a literal (Codex on #5339); inside
  // [ ] or { }, or after a statement's first word (command syntax), a spaced quote opens one)
  assert.deepEqual(matlabPromptTab("disp(length('ab') ' + length('x "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("x = a ' + 'c "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("x = [a 'b "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("x = {1 'ab "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("disp 'hello "), [["\t"], ""]);
  // (and in a command, every later spaced quote opens one too: fprintf '<%s>\n' 'x (Codex round 2 on #5339))
  assert.deepEqual(matlabPromptTab("fprintf '<%s>\\n' 'zer"), [["zer\t"], "zer"]);
  assert.deepEqual(matlabPromptTab("fprintf '<%s>\\n' 'x "), [["\t"], ""]);
  assert.deepEqual(matlabPromptTab("y = 1; disp 'a' 'b "), [["\t"], ""]);
  // (but a statement starting with a keyword is no command: if 'x' ' == 120 transposes (Codex at 23271674))
  assert.deepEqual(matlabPromptTab("if 'x' ' == 120 && length('zer"), [["zer\t"], "zer"]);
  // (and a quote right after a keyword opens a literal: case 'ab (the TESTS review at 0c924be7))
  for (const line of ["case 'ab", "switch x, case 'ab", "switch x\ncase 'ab", "if 'ab", "while 'x", "elseif 'q", "global 'x"]) assert.deepEqual(matlabPromptTab(line), [[(/\w+$/.exec(line)?.[0] ?? "") + "\t"], /\w+$/.exec(line)?.[0] ?? ""], line);
  // (outside a literal: a closed one, a transpose, a comment, or nothing typed)
  for (const line of ["disp('a'); ze", "x = y' * ze", "x = 1 % 'ab", "", "x = 1 ", "y = x '", "y = length('ab') ' * ze", "fprintf '%s' 'a'; y = x ' * ze", "while 'a' ' == 97, x = ze", "switch 'a' ' + ze", "elseif 'a' ' == ze", "case 'a' ' * ze", "return 'a' ' ze", "y = x(end)' * ze", "y = x(end') + ze", "y = x(end ') * ze"]) assert.equal(matlabPromptTab(line), null, line);
});
