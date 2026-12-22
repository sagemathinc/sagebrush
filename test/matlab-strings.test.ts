import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Missing values and the string functions that take text apart, as their MathWorks pages describe them (issue #22261):
// most cases are the pages' own examples. An expression a line, its value shown compactly by show().
function check(cases: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-strings-"));
  try {
    const body = cases.map(([e]) => `try, disp(show(${e})), catch e, disp(['! ' e.message]), end`);
    writeFileSync(join(dir, "main.m"), body.join("\n") + `
function t = show(v)
  if isa(v, 'missing') || isdatetime(v), t = [class(v) mat2str(ismissing(v))];
  elseif isstring(v)
    p = {};
    for k = 1:numel(v)
      if ismissing(v(k)), p{k} = '-'; else, p{k} = ['"' char(v(k)) '"']; end
    end
    t = [mat2str(size(v)) strjoin(p, ' ')];
  elseif iscell(v), t = [mat2str(size(v)) '{' strjoin(cellfun(@show, v(:)', 'UniformOutput', false), ' ') '}'];
  else, t = mat2str(v); if isa(v, 'single'), t = [t 's']; end
  end
end
function r = put(x, k, v)
  x(k) = v; r = x;
end
`);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const got = r.stdout.split("\n");
    cases.forEach(([e, want], k) => assert.equal(got[k], want, e));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("text before, after and between patterns and positions", () => {
  check([
    [`extractAfter(["Edgar Allen Poe";"Louisa May Alcott"], [12;11])`, `[2 1]"Poe" "Alcott"`],
    [`extractAfter(["The quick brown fox jumps";"over the lazy dog"], ["quick ";"the "])`, `[2 1]"brown fox jumps" "lazy dog"`],
    [`extractAfter('peppers and onions', 'and ')`, `'onions'`], [`extractAfter("abcabc", "b")`, `[1 1]"cabc"`],
    [`extractAfter("abc", 3)`, `[1 1]""`], [`extractAfter("abc", 4)`, `! extractAfter: the position is outside the text of element 1.`],
    [`extractAfter(["abc" "xyz"], "b")`, `[1 2]"c" -`], [`extractAfter('abc', 'z')`, `''`],
    [`extractBefore(["Edgar Allen Poe";"Louisa May Alcott"], [6;7])`, `[2 1]"Edgar" "Louisa"`],
    [`extractBefore('peppers and onions', 8)`, `'peppers'`], [`extractBefore({'a.m', 'b.c'}, '.')`, `[1 2]{'a' 'b'}`],
    [`extractBetween(["Edgar Allen Poe";"Louisa May Alcott"], [7;8], [11;10])`, `[2 1]"Allen" "May"`],
    [`extractBetween("small|medium|large", 6, 13, 'Boundaries', 'exclusive')`, `[1 1]"medium"`],
    [`extractBetween("The quick brown fox jumps over", " brown", "jumps", 'Boundaries', 'inclusive')`, `[1 1]" brown fox jumps"`],
    [`extractBetween('mushrooms, peppers, and onions', 12, 18)`, `[1 1]{'peppers'}`],
    [`extractBetween("[a] [b]", "[", "]")`, `[2 1]"a" "b"`], [`extractBetween(["[a] [b]";"[c] [d]"], "[", "]")`, `[2 2]"a" "c" "b" "d"`],
    [`size(extractBetween("abc", "x", "y"))`, `[0 1]`],
    [`insertAfter(["James Maxwell";"Carl Gauss"], [5;4], [" Clerk";" Friedrich"])`, `[2 1]"James Clerk Maxwell" "Carl Friedrich Gauss"`],
    [`insertAfter('mushrooms and onions', 'mushrooms', ', peppers,')`, `'mushrooms, peppers, and onions'`], [`insertAfter("aba", "a", "-")`, `[1 1]"a-ba-"`],
    [`insertBefore("The quick fox", " fox", " brown")`, `[1 1]"The quick brown fox"`], [`insertBefore("abc", 1, "x")`, `[1 1]"xabc"`],
    [`replaceBetween(["Edgar Allen Poe";"Louisa May Alcott"], [7;8], [11;10], ["A.";"M."])`, `[2 1]"Edgar A. Poe" "Louisa M. Alcott"`],
    [`replaceBetween("small|medium|large", 6, 13, "regular", 'Boundaries', 'exclusive')`, `[1 1]"small|regular|large"`],
    [`replaceBetween('mushrooms, peppers, and onions', 12, 18, 'pineapple')`, `'mushrooms, pineapple, and onions'`],
    [`eraseBetween('mushrooms, peppers, and onions', 'mushrooms', ' and')`, `'mushrooms and onions'`],
    [`eraseBetween("Edgar Allen Poe", 6, 11)`, `[1 1]"Edgar Poe"`],
  ]);
});

test("count, strip, pad, erase, reverse, append, splitlines and strings", () => {
  check([
    [`count(["red green blue";"green red blue green blue"], ["red" "blue"])`, `[2;3]`], [`count('alphabetical', 'al')`, `2`],
    [`count(["Edgar Allan Poe";"Louisa May Alcott"], 'E', 'IgnoreCase', true)`, `[2;0]`], [`count("aaa", "aa")`, `1`],
    [`strip(["  a b  " missing])`, `[1 2]"a b" -`], [`strip("0095.36", 'left', '0')`, `[1 1]"95.36"`], [`strip('xxaxx', 'right', 'x')`, `'xxa'`],
    [`pad(["Mary";"Elizabeth"], 'both')`, `[2 1]"  Mary   " "Elizabeth"`], [`pad("3.44", 7, 'left', '0')`, `[1 1]"0003.44"`],
    [`pad({'abc','d'}, 2)`, `[1 2]{'abc' 'd '}`],
    [`erase(["the quick brown fox jumps";"over the lazy dog"], ["the " "quick " "lazy "])`, `[2 1]"brown fox jumps" "over dog"`],
    [`reverse(["airport" "radar"])`, `[1 2]"tropria" "radar"`],
    [`append('Hello ', 'World')`, `'Hello World'`], [`append(["A";"B"], ["1" "2"])`, `[2 2]"A1" "B1" "A2" "B2"`], [`append({'a','b'}, '.m')`, `[1 2]{'a.m' 'b.m'}`],
    [`splitlines("a" + newline + "b")`, `[2 1]"a" "b"`], [`splitlines(sprintf('a\\r\\nb'))`, `[2 1]{'a' 'b'}`],
    [`strings(1, 2)`, `[1 2]"" ""`], [`size(strings(2, -1))`, `[2 0]`], [`strings`, `[1 1]""`],
  ]);
});

test("missing becomes the missing value of the class it meets, and equals nothing", () => {
  check([
    [`missing`, `missingtrue`], [`[1 missing 3]`, `[1 NaN 3]`], [`[missing; single(1)]`, `[NaN;1]s`], [`["a" missing]`, `[1 2]"a" -`],
    [`[missing datetime(2020, 1, 1)]`, `datetime[true false]`], [`put([1 2 3], 2, missing)`, `[1 NaN 3]`], [`put(["a" "b"], 2, missing)`, `[1 2]"a" -`],
    [`put(datetime(2020, 1, 1), 2, missing)`, `datetime[false true]`], [`put(int8([1 2]), 2, missing)`, `! Conversion to int8 from missing is not possible.`],
    [`[missing == missing, missing ~= missing, "a" == missing, 1 < missing, isequal(missing, missing), isequaln(missing, missing)]`, `[false true false false false true]`],
    [`double(missing)`, `NaN`], [`string(missing)`, `[1 1]-`],
  ]);
});

test("ismissing, anymissing, standardizeMissing and rmmissing", () => {
  check([
    [`ismissing([3 NaN 5 6 7 NaN NaN 9])`, `[false true false false false true true false]`], [`ismissing(["a" missing ""])`, `[false true false]`],
    [`ismissing({'a','';'b','c'})`, `[false true;false false]`], [`ismissing({1, ''})`, `[false false]`], [`ismissing(['a';' '])`, `[false;false]`],
    [`ismissing(['a';' '], ' ')`, `[false;true]`], [`ismissing([0 -99 NaN], [0 -99])`, `[true true false]`], [`ismissing([0 -99 NaN], [-99 missing])`, `[false true true]`],
    [`ismissing(int8([1 -99]), -99)`, `[false true]`], [`ismissing(["NA" "b"], 'NA')`, `[true false]`], [`ismissing([datetime(2020, 1, 1) NaT])`, `[false true]`],
    [`ismissing([1 2], "a")`, `! ismissing: indicators of class string cannot be compared with data of class double.`],
    [`[anymissing([1 NaN]) anymissing({'a',''}) anymissing(int8(1)) anymissing("")]`, `[true true false false]`],
    [`standardizeMissing([0 1 5 -99 8 3 4 -99 16], -99)`, `[0 1 5 NaN 8 3 4 NaN 16]`], [`standardizeMissing(["NA" "b"], 'NA')`, `[1 2]- "b"`],
    [`standardizeMissing({'NA','b'}, 'NA')`, `[1 2]{'' 'b'}`], [`standardizeMissing(['ab';'NA'], 'NA')`, `['ab';'NA']`],
    [`rmmissing(["a" missing "b"])`, `[1 2]"a" "b"`], [`rmmissing(["a" "b";missing "c"])`, `[1 2]"a" "b"`], [`rmmissing({'a','','b'})`, `[1 2]{'a' 'b'}`],
    [`rmmissing([NaT datetime(2020, 1, 1)])`, `datetimefalse`],
  ]);
});

test("text functions keep a missing string missing", () => {
  check([
    [`upper(["ab" missing])`, `[1 2]"AB" -`], [`strtrim([" ab" missing])`, `[1 2]"ab" -`], [`replace(["ab" missing], "a", "b")`, `[1 2]"bb" -`],
    [`["ab" missing] + "!"`, `[1 2]"ab!" -`], [`strlength(["ab" missing])`, `[2 NaN]`], [`strlength(string(missing))`, `NaN`],
    [`contains(["ab" missing], "a")`, `[true false]`], [`double(["1.5" "x" missing])`, `[1.5 NaN NaN]`], [`strfind(["abab" "b"], "ab")`, `[1 2]{[1 3] []}`],
    [`put("a", 3, "b") == put("a", 3, "b")`, `[true false true]`],
    [`sprintf("%s", string(missing))`, `! Formatting a missing string is not supported in Sagebrush: replace it first, as in s(ismissing(s)) = "none".`],
  ]);
});
