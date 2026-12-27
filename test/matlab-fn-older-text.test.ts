import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// lib/_matlab_fn/text_older.py.  The expected values follow from the rules of the functions' documentation pages, the
// bytes from the encodings' definitions.
const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-older-text-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** the conditions that do not hold, and the calls that must be errors and are not, by their text */
function check(conditions: string[], refused: string[] = [], setup: string[] = []) {
  const out = run([...setup,
    ...conditions.map((c, i) => `try, if ~(${c}), fprintf('F%d\\n', ${i}); end, catch e, fprintf('F%d\\n', ${i}); disp(e.message), end`),
    ...refused.map((c, i) => `try, x = ${c}; fprintf('A%d\\n', ${i}); catch, end`)]);
  assert.deepEqual(out.trim().split("\n").filter(Boolean).map((l) =>
    /^F\d+$/.test(l) ? conditions[Number(l.slice(1))] : /^A\d+$/.test(l) ? refused[Number(l.slice(1))] : l), []);
}

test("strmatch: elements that begin with a text or are it, trailing spaces left out", () => {
  check([
    "isequal(strmatch('ab', {'abc'; 'b'; 'ab'; 'cab'}), [1; 3])", "isequal(strmatch('ab', {'abc', 'b', 'ab  '}, 'exact'), 3)",
    "isequal(strmatch('ab ', char('abcd', 'ab', 'b')), [1; 2])", "isequal(strmatch('ab', char('abcd', 'ab', 'b'), 'exact'), 2)",
    "isequal(size(strmatch('z', {'a', 'b'})), [0 0])", "isequal(size(strmatch('z', {})), [0 0])", "isequal(strmatch(\"b\", [\"a\" \"b\"; \"bc\" \"c\"]), [2; 3])",
    "isequal(strmatch({'a'}, \"abc\"), 1)", "isequal(strmatch('', {'a', '', '  '}, 'exact'), [2; 3])", "isempty(strmatch('Ab', {'abc'}))",
    "isequal(strmatch('a b', {'a b c', 'ab'}), 1)", "isequal(strmatch(\"a\", [string(missing) \"a\"]), 2)", "isa(strmatch('a', 'a'), 'double')",
  ], ["strmatch('a')", "strmatch('', {'a'})", "strmatch('a', 5)", "strmatch(5, {'a'})", "strmatch('a', {'a', 5})", "strmatch('a', {'a'}, 'other')",
    "strmatch({'a', 'b'}, {'a'})", "strmatch(['a'; 'b'], {'a'})", "strmatch('a', {['a' 9]}, 'exact')", "strmatch('a', {'a'}, 'exact', 1)"]);
});

test("str2mat: rows padded with spaces, empty texts kept", () => {
  check([
    "isequal(str2mat('ab', '', 'c'), ['ab'; '  '; 'c '])", "isequal(str2mat(['ab'; 'cd'], 'xyz'), ['ab '; 'cd '; 'xyz'])", "isequal(str2mat('q'), 'q')",
    "isequal(str2mat(\"ab\", 'c'), ['ab'; 'c '])", "ischar(str2mat(\"ab\"))",
  ], ["str2mat()", "str2mat(5)", "str2mat('a', {'b'})"]);
});

test("regexptranslate: escape, wildcard, flexible", () => {
  check([
    "isequal(regexptranslate('escape', 'a.b+c'), 'a\\.b\\+c')", "isequal(regexptranslate('escape', '\\t (x)|[y]^2*$?'), '\\\\t \\(x\\)\\|\\[y\\]\\^2\\*\\$\\?')",
    "isequal(regexptranslate('escape', 'plain_text-1'), 'plain_text-1')", "isequal(regexptranslate('wildcard', 'a?.t*'), 'a.\\.t.*')",
    "isequal(regexptranslate('wildcard', 'a+b'), 'a+b')", "isequal(regexptranslate('flexible', 'a1b22', '\\d+'), 'a\\d+b\\d+')",
    "isequal(regexptranslate('escape', [\"a.\" \"b\"; \"c*\" \"\"]), [\"a\\.\" \"b\"; \"c\\*\" \"\"])", "isequal(regexptranslate('escape', {'a.'; '$'}), {'a\\.'; '\\$'})",
    "isstring(regexptranslate(\"escape\", \"a.\"))", "ischar(regexptranslate(\"escape\", 'a.'))", "isempty(regexptranslate('escape', ''))",
    "isequal(regexptranslate('flexible', {'a 1', 'b'}, '\\s'), {'a\\s1', 'b'})",
    "isequal(regexp(s, regexptranslate('escape', s), 'match', 'once'), s)", "isequal(regexprep('m', 'm', regexptranslate('escape', s)), s)",
  ], ["regexptranslate('escape')", "regexptranslate('flexible', 'a')", "regexptranslate('escape', 'a', 'b')", "regexptranslate('other', 'a')", "regexptranslate('escape', 5)",
    "regexptranslate('escape', ['a'; 'b'])", "regexptranslate('escape', string(missing))"], ["s = '^a.b|c?*+(d)[e]{2}\\n$1$';"]);
});

test("unicode2native and native2unicode: the encodings' bytes, both ways", () => {
  const e = "char([233 8364 65])"; // é € A
  check([
    `isequal(unicode2native(${e}), uint8([195 169 226 130 172 65]))`, `isequal(unicode2native(${e}, ''), unicode2native(${e}, 'utf-8'))`,
    `isequal(unicode2native(${e}, 'UTF-16'), uint8([255 254 233 0 172 32 65 0]))`, `isequal(unicode2native(${e}, 'UTF-16LE'), uint8([233 0 172 32 65 0]))`,
    `isequal(unicode2native(${e}, 'UTF-16BE'), uint8([0 233 32 172 0 65]))`, `isequal(unicode2native(${e}, 'windows-1252'), uint8([233 128 65]))`,
    "isequal(unicode2native(char(255), 'latin1'), uint8(255))", "isequal(unicode2native('AZ', 'US-ASCII'), uint8([65 90]))", "isa(unicode2native(\"A\"), 'uint8')",
    "isequal(size(unicode2native(char([65; 233]))), [3 1])", "isequal(size(unicode2native('')), [0 0])", "isequal(unicode2native(char([55357 56832])), uint8([240 159 152 128]))",
    "isequal(double(native2unicode([195 169 226 130 172 65])), [233 8364 65])", "isequal(double(native2unicode(uint8([195; 169; 65]))), [233; 65])",
    "isequal(native2unicode([254 255 0 65 0 66], 'UTF-16'), 'AB')", "isequal(native2unicode([255 254 65 0], 'utf-16'), 'A')", "isequal(native2unicode(int16([65 0 66 0]), 'UTF-16LE'), 'AB')",
    "isequal(double(native2unicode(128, 'windows-1252')), 8364)", "isequal(double(native2unicode(single(233), 'ISO-8859-1')), 233)", "isequal(native2unicode('as is', 'UTF-8'), 'as is')",
    "isstring(native2unicode(\"as is\"))", "ischar(native2unicode([]))", "isempty(native2unicode([]))",
    `all(arrayfun(@(k) isequal(native2unicode(unicode2native(char([k 65 k])), 'UTF-8'), char([k 65 k])), [1 127 128 2047 2048 65533]))`,
    "isequal(native2unicode(unicode2native(big)), big)",
  ], ["native2unicode()", "native2unicode(256)", "native2unicode(-1)", "native2unicode(1.5)", "native2unicode(NaN)", "native2unicode(Inf)", "native2unicode(1i)", "native2unicode({65})",
    "native2unicode([65 66; 67 68])", "native2unicode(true)", "native2unicode(255)", "native2unicode(200, 'US-ASCII')", "native2unicode([65 0], 'UTF-16')", "native2unicode(65, 'no-such')", "native2unicode(65, 5)",
    "unicode2native()", "unicode2native(65)", "unicode2native(char(233), 'US-ASCII')", "unicode2native(char(55357))", "unicode2native(['ab'; 'cd'])", "unicode2native([\"a\" \"b\"])",
    "unicode2native('a', 'no-such')"], ["big = repmat(char([97 233 8364]), 1, 100000);"]);
});

test("namedargs2cell and convertContainedStringsToChars", () => {
  check([
    "isequal(namedargs2cell(s), {'a', 1:3, 'b', {\"t\"}})", "isequal(size(namedargs2cell(struct())), [1 0])", "isequal(size(namedargs2cell(s)), [1 4])",
    "isequal(class(convertContainedStringsToChars(\"q\")), 'char')", "isequal(convertContainedStringsToChars([\"q\"; \"r\"]), {'q'; 'r'})",
    "isequal(convertContainedStringsToChars(5), 5)", "isequal(class(c{1}), 'char')", "iscellstr(c{2})", "isequal(size(c{2}), [2 1])", "isequal(class(c{3}.p{2}), 'char')",
    "isequal(class(c{3}.q), 'int8')", "isequal(class(c{4}(2).z), 'char')", "isequal(size(c), [2 2])", "isequal(x, 1) && ischar(y)",
  ], ["namedargs2cell(5)", "namedargs2cell(struct('a', {1, 2}))", "namedargs2cell()", "convertContainedStringsToChars()"], [
    "s.a = 1:3; s.b = {\"t\"};", "t.p = {1, \"in\"}; t.q = int8(3);",
    "c = convertContainedStringsToChars({\"a\", t; [\"b\"; \"c\"], struct('z', {1, \"w\"})});", "[x, y] = convertContainedStringsToChars(1, \"k\");",
  ]);
});

test("symvar: names but not the constants and functions, sorted", () => {
  check([
    "isequal(symvar('exp(-k*t)*A + pi'), {'A'; 'k'; 't'})", "isequal(size(symvar('2*pi + 3e4 + 1i')), [0 0])", "iscell(symvar('1'))", "isequal(symvar(\"b2.^2 - 4.*a./c'\"), {'a'; 'b2'; 'c'})",
    "isequal(symvar('sin (u) + u + Inf - NaN*eps'), {'u'})", "isequal(symvar('[p, q; 1.5e-3 r]'), {'p'; 'q'; 'r'})", "isequal(symvar('i + j + x_1.'''), {'x_1'})",
  ], ["symvar()", "symvar(5)", "symvar('x(1) + 2')", "symvar('a.b')", "symvar('f(''abc'')')", "symvar('@(x) x')", "symvar('2x')", "symvar('[a ''b'']')"]);
});

test("inline: inputs, calls, and the functions that show what it holds", () => {
  check([
    "isequal(argnames(inline('b*u^2 + c')), {'b'; 'c'; 'u'})", "isequal(argnames(inline('7')), {'x'})", "isequal(argnames(inline('x + P1', 2)), {'x'; 'P1'; 'P2'})", "isequal(argnames(inline('x', 0)), {'x'})",
    "isequal(argnames(g), {'u'; 'b'})", "isequal(formula(g), 'b*u^2')", "isequal(char(g), 'b*u^2')", "isequal(class(g), 'inline')", "isequal(g(3, 2), 18)", "isequal(feval(g, 3, 2), 18)",
    "isequal(formula(vectorize(g)), 'b.*u.^2')", "isequal(vectorize('a.*b*c/d^e'), 'a.*b.*c./d.^e')", "isequal(vectorize('a\\b'), 'a\\b')", "isempty(vectorize(''))", "isequal(char('ab', 'c'), ['ab'; 'c '])",
    "isequal(feval(vectorize(inline('u^2')), [1 2; 3 4]), [1 4; 9 16])", "isequal(arrayfun(inline('u^2'), 1:3), [1 4 9])", "isequal(cellfun(inline('u + 1'), {1, 2}), [2 3])",
    "abs(fzero(inline('u^2 - 2'), [1 2]) - sqrt(2)) < 1e-12", "abs(integral(inline('3*u.^2'), 0, 2) - 8) < 1e-9", "isequal(g, inline('b*u^2', 'u', 'b')) && ~isequal(g, inline('b*u^2'))",
    "isequal(feval(@(f) 2*f(3, 2), g), 36)", "isequal(class(feval(inline('u + 1'), single(2))), 'single')", "isequal(size(g), [1 1])", "isequal(func2str(@sin), 'sin')",
  ], ["inline()", "inline('')", "inline('x', -1)", "inline('x', 1.5)", "inline('x', '1a')", "inline('x', 'x', 'x')", "inline(5)", "g(1)", "g(1, 2, 3)", "g(:, 1)", "g + 1", "[g g]", "g{1}", "g.expr",
    // (a formula sees no variable of the workspace)
    "feval(inline('b*s', 'b'), 2)", "feval(inline('u; v = 2', 'u'), 1)", "feval(inline('u +', 'u'), 1)", "argnames(5)", "formula('x')", "vectorize(5)", "vectorize(@sin)"],
  ["g = inline('b*u^2', 'u', 'b'); s = 4;"]);
});

test("inline: the display", () => {
  assert.equal(run(["f = inline('k*exp(-t)')", "c = {f}", "format compact", "g = vectorize(f)"]),
    "\nf =\n\n     Inline function:\n     f(k,t) = k*exp(-t)\n\n\nc =\n\n  1×1 cell array\n\n    {1×1 inline}\n\ng =\n     Inline function:\n     g(k,t) = k.*exp(-t)\n");
});

test("inline: a value that is passed on stays inline; symvar takes comparisons", () => {
  check(["isequal(f(g), 'inline')", "isequal(feval(f, g), 'inline')", "isequal(cellfun(f, {g}, 'UniformOutput', false), {'inline'})", "feval(g, 2) == 3",
    "isequal(symvar('x >= y'), {'x'; 'y'})", "isequal(symvar('a==b & c~=d'), {'a'; 'b'; 'c'; 'd'})"], ["symvar('x = y')"], ["g = inline('x+1'); f = @(x) class(x);"]);
});

test("inline: after 'ErrorHandler' only cellfun, arrayfun and structfun take a function", () => {
  check(["isequal(feval(h, 'ErrorHandler', g), 'inline')", "isequal(h('ErrorHandler', g), 'inline')",
    "isequal(cellfun(@(x) error('no'), {1}, 'ErrorHandler', inline('7 + isempty(x)', 'x', 'y')), 7)"], [], ["g = inline('x+1'); h = @(name, val) class(val);"]);
});
