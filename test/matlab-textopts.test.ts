import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_textopts.py and the options it serves.  Expected values follow from the rules on MathWorks' pages of the
// functions; the bytes of the encodings are JIS X 0208's, KS X 1001's and the code pages' (CPython's codecs agree).
const CLI = __dirname + "/../src/cli.js";
function run(lines: string[], files: Record<string, string | Buffer> = {}): { out: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "textopts-"));
  try {
    for (const [k, v] of Object.entries(files)) writeFileSync(join(dir, k), v);
    writeFileSync(join(dir, "main_t.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main_t.m"], { cwd: dir, encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout.split("\n").map((s) => s.trim()).filter((s) => s !== "") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const refused = (e: string) => `try, ${e}; disp('ran'), catch e, disp(['no: ' e.message(1:min(end, 40))]), end`;
const show = (e: string) => `disp(strjoin(${e}, '|'))`;

test("search flags: (?-i) at the start, for a group, and one in the middle to the end of its group", () => {
  assert.deepEqual(run([
    show("regexpi('Tree tREE', '(?-i)t\\w', 'match')"), show("regexp('Tree tree', '(?-i)t\\w', 'match', 'ignorecase')"),
    show("regexp('Tree tREE', 't(?i)re', 'match')"), show("regexpi('Tree tREE', '(?-i:t)re', 'match')"),
    show("regexp('abC ABC abc', '(a(?i)b)c', 'match')"), "disp(regexprep('Tree', '(?-i)t', 'x', 'ignorecase'))",
    "disp(numel(regexp(sprintf('a\\nb'), '(?-s)a.b')))", show("regexp('a(?i)b', '\\(\\?i\\)b', 'match')"),
    refused("regexp('a', 'x(?i)a|b')"), refused("regexp('a', 'x(?-q)a')"),
  ]).out, ["tR", "tr", "tRE", "tRE", "abc", "Tree", "0", "(?i)b",
    "no: Regular expressions: a search flag befor", "no: Regular expressions: (?-q) is no search"]);
});

test("strsplit with regular expressions: runs collapsed or apart, the first listed delimiter, string output", () => {
  assert.deepEqual(run([
    "[c, m] = strsplit('k1mm20nn3', '\\d+', 'DelimiterType', 'RegularExpression');", "disp(strjoin(c, '|')), disp(strjoin(m, '|')), disp(numel(c) - numel(m))",
    show("strsplit('p7x8xq', {'\\d', 'x'}, 'DelimiterType', 'RegularExpression')"),
    show("strsplit('p7x8xq', {'\\d', 'x'}, 'DelimiterType', 'RegularExpression', 'CollapseDelimiters', false)"),
    "[c, m] = strsplit('uabv', {'a', 'ab'}, 'DelimiterType', 'RegularExpression'); disp([c{2} ' ' m{1}])",
    // (a delimiter that can match nothing splits only where it matches something; a token adds no piece)
    show("strsplit('ab  c', '\\s*', 'DelimiterType', 'RegularExpression')"), show("strsplit('a--b', '(-)\\1', 'DelimiterType', 'RegularExpression')"),
    show("strsplit('aXbxc', {'(?i)x', 'C'}, 'DelimiterType', 'RegularExpression')"),
    "c = strsplit(\"a1b\", '\\d', 'DelimiterType', 'RegularExpression'); disp(class(c)), disp(size(c))",
    "c = strsplit('', '\\d', 'DelimiterType', 'RegularExpression'); disp(size(c)), disp(isempty(c{1}))",
    refused("strsplit('aab', {'(a)\\1', 'b'}, 'DelimiterType', 'RegularExpression')"),
  ]).out, ["k|mm|nn|", "1|20|3", "1", "p|q", "p||||q", "bv a", "ab|c", "a|b", "a|b|c", "string", "1     2", "1     1", "1",
    "no: strsplit: named tokens and references to"]);
});

test("strfind's ForceCellOutput", () => {
  assert.deepEqual(run([
    "k = strfind('banana', 'an', 'ForceCellOutput', true); disp(class(k)), disp(size(k)), disp(k{1})",
    "k = strfind('banana', 'z', ForceCellOutput=true); disp(class(k)), disp(size(k{1}))",
    "disp(strfind('banana', 'an', 'ForceCellOutput', 0))",
    "k = strfind({'ab'; 'b'}, 'b', 'ForceCellOutput', true); disp(size(k)), disp([k{:}])",
    refused("strfind('a', 'a', 'Force', true)"), refused("strfind('a', 'a', 'ForceCellOutput')"), refused("strfind('a', 'a', 'ForceCellOutput', 'yes')"),
  ]).out, ["cell", "1     1", "2     4", "cell", "0     0", "2     4", "2     1", "2     1",
    "no: strfind: the only option is 'ForceCellOu", "no: strfind: the only option is 'ForceCellOu", "no: The value of 'ForceCellOutput' must be a"]);
});

test("str2num's Evaluation: arithmetic evaluated, what is no math gives [] without running, the rest refused", () => {
  const r = (t: string) => `[x, tf] = str2num(${t}, Evaluation="restricted"); disp([mat2str(x) ' ' num2str(tf)])`;
  assert.deepEqual(run([
    r("'3*(4 - 1)'"), r("\"2^3, 5; 6 -7\""), r("'3 + 4i'"), r("'exp(0)'"), r("'[1 2]'''"), r("'true false'"),
    r("'datetime'"), r("'delete(''main_t.m'')'"), r("'x = 3'"), r("'@(x) x'"), r("'no_such_name'"), r("'3 +'"), "disp(isfile('main_t.m'))",
    "[x, tf] = str2num('max(3, 8)', 'Evaluation', 'all'); disp([x tf])",
    refused("str2num('sqrt(4)', 'Evaluation', 'restricted')"), refused("str2num('1:3', 'Evaluation', 'restricted')"),
    refused("str2num('1', 'Evaluation', 'some')"), refused("str2num('1', 'Eval', 'all')"),
  ]).out, ["9 1", "[8 5;6 -7] 1", "3+4i 1", "1 1", "[1;2] 1", "[true false] 1", "[] 0", "[] 0", "[] 0", "[] 0", "[] 0", "[] 0", "1",
    "8     1", "no: str2num: the documentation does not say", "no: str2num: the documentation does not say",
    "no: str2num: the only option is Evaluation,", "no: str2num: the only option is Evaluation,"]);
});

test("regexprep's preservecase: the page's formats, lowercase for any other, and a refusal where words could be read in two ways", () => {
  const r = (s: string, by: string) => `disp(regexprep('${s}', '^.*$', '${by}', 'preservecase'))`;
  assert.deepEqual(run([
    r("cat", "DOG"), r("CAT", "dog"), r("Cat", "dog"), r("cAt", "DOG"), r("Big Cat", "small dog"), r("Big cat", "small dog"), r("big Cat", "small Dog"), r("42", "Dog"),
    "disp(regexprep('a cat, a CAT, a Cat', 'cat', 'dog', 'preservecase'))", "disp(regexprep('CAT toy', '(cat) (toy)', '$2 of $1', 'preservecase'))",
    refused("regexprep('Cat', 'cat', 'small dog', 'preservecase')"),
  ]).out, ["dog", "DOG", "Dog", "dog", "Small Dog", "Small dog", "small dog", "dog", "a dog, a DOG, a Dog", "toy of cat",
    "no: regexprep: with 'preservecase', the docu"]);
});

test("regexprep's ${...}: tokens, workspace variables, functions in files; refused where a name can't be known", () => {
  assert.deepEqual(run([
    "disp(regexprep('width 12, height 5', '(\\w)(\\w*) (\\d+)', '${upper($1)}$2=${num2str(2*str2double($3))}'))",
    "k = 10; disp(regexprep('a1b2', '\\d', '<${num2str(k + str2num($0))}>'))",
    "disp(regexprep('ab', '(?<f>a)', '${upper($<f>)}[$1]'))", "disp(regexprep('xyz', 'y', '${[$` ''}'' $'']}'))",
    "disp(strjoin(regexprep({'ab', 'cb'}, 'b', '${[$& $&]}'), '|'))", "disp(regexprep('aaa', 'a', '${upper($0)}', 2))",
    "disp(regexprep('a', 'a', '\\${upper($0)}'))", "disp(regexprep('ab', '.', '${twice_t($0)}'))", "disp(in_fun('ab'))",
    refused("regexprep('ab', 'b', '${upper($1)}')"), refused("regexprep('ab', 'b', '${3}')"), refused("regexprep('ab', 'b', '${upper($0)')"),
    refused("regexprep('ab', 'b', '${upper(}')"), refused("regexprep(\"ab\", 'b', '${upper($0)}')"),
    refused("regexprep('ab', 'b', '${loc_t($0)}')"), refused("in_fun2('ab')"), refused("regexprep('ab', '(a)(??@upper($1))', 'x')"),
    "function r = in_fun(s)", "r = regexprep(s, 'a', '${upper($0)}');", "end",
    "function r = in_fun2(s)", "i = 5; r = regexprep(s, 'a', '${num2str(i)}');", "end",
    "function r = loc_t(s)", "r = [s s];", "end",
  ], { "twice_t.m": "function r = twice_t(s)\nr = [s s];\nend\n" }).out, ["Width=24, Height=10", "a<11>b<12>", "A[a]b", "xx}zz", "abb|cbb", "aAa", "${upper(a)}", "aabb", "Ab",
    "no: regexprep: the replacement refers to the", "no: regexprep: the command ${3} gives a doub", "no: regexprep: a ${ of the replacement has n",
    "no: regexprep: the command ${upper(}: the te", "no: regexprep: the documentation does not sa", "no: regexprep: the command ${loc_t($0)} call",
    "no: regexprep: the command ${num2str(i)} use", "no: regexprep: dynamic expressions in the ma"]);
});

test("str2func of an anonymous function's text: no variables, no local functions", () => {
  assert.deepEqual(run([
    "f = str2func('@(u, v) 3*u - v.^2'); disp(f(5, [1 2])), disp(func2str(f)), disp(class(f))",
    "g = str2func(\"@(varargin) numel(varargin)\"); disp(g(1, 2, 3))", "h = str2func('@() deal(4, 5)'); [p, q] = h(); disp([p q])",
    "c = 7; f = str2func('@(u) u + c');", refused("f(1)"), "f = str2func('@(u) loc_t(u)');", refused("f(1)"),
    refused("str2func('@(u) u +')"), refused("str2func('@(u) u; disp(1)')"), refused("str2func('@sin')"),
    "function r = loc_t(s)", "r = s;", "end",
  ]).out, ["14    11", "@(u,v)3*u-v.^2", "function_handle", "3", "4     5", "no: Unrecognized function or variable 'c'.", "no: Unrecognized function or variable 'loc_t'"
    .slice(0, 44), "no: str2func of '@(u) u +': the text is not", "no: str2func of '@(u) u; disp(1)' is not sup", "no: str2func of '@sin': the text is not one"]);
});

test("fopen's encodings: Shift_JIS, EUC-JP, EUC-KR and code pages written, read back and named", () => {
  const io = (enc: string, codes: string) => [
    `f = fopen('x.txt', 'w', 'n', '${enc}'); fprintf(f, '%s\\n', char([${codes}])); fclose(f);`,
    "f = fopen('x.txt'); disp(sprintf('%02X', fread(f))); fclose(f);",
    `f = fopen('x.txt', 'r', 'n', '${enc}'); s = fgetl(f); [~, ~, ~, e] = fopen(f); disp(isequal(double(s), [${codes}])), disp(e)`,
    "frewind(f); c = fread(f, 1, '*char'); t = fgets(f, 1); disp(isequal(double([c t]), double(s(1:2)))); fclose(f);",
  ];
  assert.deepEqual(run([
    // (U+3042 is JIS X 0208's 0x2422, U+4E9C 0x3021; U+FF71 the half-width katakana B1; U+AC00 KS X 1001's 0x3021)
    ...io("Shift_JIS", "12354 20124 65393 65"), ...io("euc-jp", "12354 20124 65393 65"), ...io("EUC-KR", "44032 65"),
    // (U+0416 is C6 in windows-1251, F6 in KOI8-R; the euro sign 80 in windows-1252, A4 in ISO-8859-15)
    ...io("windows-1251", "1046 65"), ...io("KOI8-R", "1046 65"), ...io("windows-1252", "8364 65"), ...io("ISO-8859-15", "8364 65"),
    "f = fopen('x.txt', 'w', 'n', 'ISO-8859-7'); fprintf(f, '%s 12', char(945)); fclose(f);",
    "f = fopen('x.txt', 'r', 'n', 'ISO-8859-7'); c = textscan(f, '%s %f'); fclose(f); disp([double(c{1}{1}) c{2}])",
    "f = fopen('x.txt', 'w', 'n', 'Shift_JIS');", refused("fprintf(f, '%s', char(233))"), refused("fprintf(f, '%s', char(65374))"), "fclose(f);",
    "f = fopen('x.txt', 'r', 'n', 'Shift_JIS');", refused("fscanf(f, '%s')"), "fclose(f);",
    refused("fopen('x.txt', 'r', 'n', 'GB2312')"),
  ]).out, ["82A0889FB1410A", "1", "Shift_JIS", "1", "A4A2B0A18EB1410A", "1", "EUC-JP", "1", "B0A1410A", "1", "EUC-KR", "1",
    "C6410A", "1", "windows-1251", "1", "F6410A", "1", "KOI8-R", "1", "80410A", "1", "windows-1252", "1", "A4410A", "1", "ISO-8859-15", "1",
    "945    12", "no: Writing the character U+00E9 in the enco", "no: Writing the character U+FF5E in the enco", "no: fscanf: a file in the encoding Shift_JIS",
    "no: fopen: the encoding 'GB2312' is not supp"]);
});
