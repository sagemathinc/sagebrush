import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/text_pattern.py: MATLAB's patterns, and the text functions given one. Each expected text follows from the
// rule of the function's documentation page, by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** each line of MATLAB code with what it prints: all of them in one run */
const check = (cases: [string, string][], tail = "") => {
  const out = run(cases.map(([code], k) => `disp("#${k}")\ntry\n${code}\ncatch e, disp(e.message), end\n`).join("") + tail).split(/^#\d+\n/m).slice(1);
  assert.equal(out.length, cases.length);
  cases.forEach(([code, want], k) => assert.equal(out[k], want, code));
};
/** the texts of a string array, joined by commas */
const j = (e: string) => `disp(join(string(${e}(:))', ","))`;
const ex = (text: string, pat: string) => `x = extract(${text}, ${pat}); ${j("x")}`;

test("matlab patterns: characters, repetitions, alternatives and boundaries", () => {
  check([
    [ex('"flat 12b, door 7"', "digitsPattern"), "12,7\n"],
    [ex('"flat 12b, door 7"', "lettersPattern"), "flat,b,door\n"],
    [ex('"20261226"', "digitsPattern(3)"), "202,612\n"],
    [ex('"1234567"', "digitsPattern(2,3)"), "123,456\n"],
    [ex('"a1-b22"', "alphanumericsPattern"), "a1,b22\n"],
    [ex('"\u00e9t\u00e9 \u0663x"', "lettersPattern"), "\u00e9t\u00e9,x\n"],
    [ex('"\u00e9t\u00e9 \u0663x"', "digitsPattern"), "\u0663\n"],
    [ex('"(a) (bc)"', '"(" + wildcardPattern + ")"'), "(a),(bc)\n"],
    ["disp(size(extract(\"abc\", wildcardPattern)))", "     4     1\n"],
    [ex('"p1.x p.x pq.x"', '"p" + wildcardPattern(Except=digitsPattern(1)) + ".x"'), "p.x,pq.x\n"],
    [ex('"b]a^-"', 'characterListPattern("^-]")'), "],^,-\n"],
    [ex('"adgz"', 'characterListPattern("b", "g")'), "d,g\n"],
    ['disp(replace("a" + char(8195) + char(160) + "b", whitespacePattern, "_"))', "a_b\n"],
    [ex('"xyxyx xy"', 'asManyOfPattern("xy", 1)'), "xyxy,xy\n"],
    [ex('"x11x1x"', '"x" + asFewOfPattern("1") + "x"'), "x11x\n"],
    ['disp(contains(["x111x" "x11x"], "x" + asFewOfPattern("1", 1, 2) + "x"))', "   0   1\n"],
    [ex('"-4+5"', 'optionalPattern("-") + digitsPattern'), "-4,5\n"],
    ['disp(contains("aab", [possessivePattern(lettersPattern) + "b", "z"])); disp(contains("aab", lettersPattern + "b"))', "   0\n   1\n"],
    ['disp(replace("ab12 c", digitBoundary, "|")); disp(replace("ab12 c", ~digitBoundary, "|"))', "ab|12| c\n|a|b1|2 |c|\n"],
    ['disp(replace("ab12 c", letterBoundary("start"), "|")); disp(replace("ab12 c", letterBoundary("end"), "|"))', "|ab12 |c\nab|12 c|\n"],
    ['disp(replace("ab1 c", alphanumericBoundary, "|")); disp(replace("a  c", whitespaceBoundary("end"), "|"))', "|ab1| |c|\na  |c\n"],
    ['disp(count("a" + newline + "b", lineBoundary("start"))); disp(count("a" + newline + "b", textBoundary("start")))', "     2\n     1\n"],
    [ex('"7 a 8"', '~textBoundary("start") + digitsPattern'), "8\n"],
    ['disp(replace("banana", lookAheadBoundary("na"), "|")); disp(replace("banana", lookBehindBoundary("na" | "b"), "|"))', "ba|na|na\nb|ana|na|\n"],
    ['disp(replace("ab", ~lookAheadBoundary("b"), "|"))', "|ab|\n"],
    [ex('"ab12 c3 4"', "lookBehindBoundary(lettersPattern) + digitsPattern"), "12,3\n"],
    [ex('"ab12 c3 4"', 'lookBehindBoundary("a" + lettersPattern) + digitsPattern'), "lookBehindBoundary of a pattern with a repetition of any length after its beginning is not supported in Sagebrush.\n"],
    ["~lettersPattern;", "The operator ~ negates boundary patterns only, such as digitBoundary and lookAheadBoundary.\n"],
    ["lettersPattern(4, 2);", "lettersPattern: the smallest number must not be larger than the largest.\n"],
    ["digitsPattern(NaN);", "digitsPattern: the numbers of matches must be nonnegative integers.\n"],
  ]);
});

test("matlab patterns: upper and lower case, and regular expressions", () => {
  check([
    [ex('"no NO nO"', 'caseInsensitivePattern("No")'), "no,NO,nO\n"],
    ['disp(contains(["NO" "no"], caseSensitivePattern("no"), IgnoreCase=true)); disp(contains(["NO" "no"], "no" + textBoundary, IgnoreCase=true))', "   0   1\n   1   1\n"],
    ['disp(contains(["Ab" "AB"], caseInsensitivePattern("a" + caseSensitivePattern("b"))))', "   1   0\n"],
    [ex('"aa1 bb2 ab3"', "regexpPattern('(\\w)\\1') + digitsPattern"), "aa1,bb2\n"],
    [ex('"xxyy"', "regexpPattern('(?<c>\\w)\\k<c>') + regexpPattern('(\\w)\\1')"), "xxyy\n"],
    [ex('"Tab TUB"', "regexpPattern('t.b', IgnoreCase=true)"), "Tab,TUB\n"],
    [ex('"a b"', "regexpPattern('a \\s b', FreeSpacing=true)"), "a b\n"],
    [ex('"m1" + newline + "m2"', "regexpPattern('^m.$', Anchors=\"line\")"), "m1,m2\n"],
    [ex('"up 12"', "regexpPattern('.*')"), "up 12\n"],
    ["disp(count(\"m1\" + newline + \"m2\", regexpPattern('.+'))); disp(count(\"m1\" + newline + \"m2\", regexpPattern('.+', DotExceptNewline=true)))", "     1\n     2\n"],
  ]);
});

test("matlab patterns: the text functions, for strings, character vectors, cell arrays and arrays", () => {
  check([
    ['s = ["a1" "22"; "" "c"]; disp(contains(s, digitsPattern)); disp(startsWith(s, digitsPattern)); disp(endsWith(s, digitsPattern)); disp(matches(s, digitsPattern)); disp(count(s, digitsPattern(1)))',
      "   1   1\n   0   0\n   0   1\n   0   0\n   1   1\n   0   0\n   0   1\n   0   0\n     1     2\n     0     0\n"],
    ['disp(contains({\'a1\', \'b\'}, [digitsPattern whitespacePattern])); disp(contains([missing "a"], lettersPattern))', "   1   0\n   0   1\n"],
    ['disp(extract(["a1b2"; "c3d4"], digitsPattern)); disp(size(extract(["a1" "b2"], digitsPattern))); disp(size(extract(["a1b2" "c3d4"], digitsPattern)))',
      '    "1"    "2"\n    "3"    "4"\n     1     2\n     1     2     2\n'],
    ["c = extract('k7m', lettersPattern); disp(class(c)); disp(size(c)); disp(c{2}); disp(extract(\"chart\", 2)); disp(class(extract('chart', 2)))", "cell\n     2     1\nm\nh\ncell\n"],
    ['extract("ab", 3);', "extract: the position is outside the text of element 1.\n"],
    ['extract(["a1" "b"], digitsPattern);', "extract: every element of str must have the same number of matches; extract from them one at a time.\n"],
    ['disp(replace("a1b22", digitsPattern, "#")); disp(class(replace(\'a1\', digitsPattern, "#"))); disp(replace("a1", [lettersPattern digitsPattern], ["L" "D"])); disp(erase("a1b22", digitsPattern))', "a#b#\nchar\nLD\nab\n"],
    [`[p, m] = split("a1b22c", digitsPattern); ${j("p")}; ${j("m")}; ${j('split("ab12", digitBoundary)')}`, "a,b,c\n1,22\nab,12,\n"],
    [j('split("ab", ["a" + optionalPattern("b"), "b"])'), ",\n"],
    ['disp(extractBefore("ab12cd3", digitsPattern)); disp(extractAfter("ab12cd3", digitsPattern)); disp(ismissing(extractAfter("ab", digitsPattern)))', "ab\ncd3\n   1\n"],
    ['disp(insertAfter("a1b2", digitsPattern, ".")); disp(insertBefore(\'a1b2\', digitsPattern, "."))', "a1.b2.\na.1b.2\n"],
    [`${j('extractBetween("[ab] {cd}", "[" | "{", "]" | "}")')}; disp(replaceBetween("x1y2z", digitsPattern, digitsPattern, "-")); disp(eraseBetween("x1y2z", "x", digitsPattern + textBoundary | "z"))`, "ab,cd\nx1-2z\nxz\n"],
    ["disp(strfind('ab c1', lettersPattern)); disp(size(strfind(\"12\", lettersPattern))); c = strfind([\"1a\" \"b\"], lettersPattern); disp(c{1})", "     1     2     4\n     0     0\n     2\n"],
  ]);
});

test("matlab patterns: what the documentation leaves open is refused", () => {
  const order = "Two alternatives of the pattern match different text at character 1, and MATLAB's documentation does not say which of them | takes: not supported in Sagebrush.\n";
  check([
    ['extract("onetwo", "one" | "onetwo");', order],
    ['disp(contains("onetwo", "one" | "onetwo")); disp(matches("onetwo", "one" | "onetwo"))', "   1\n   1\n"],
    ['extract("a1b", asManyOfPattern(digitsPattern(1)));', "The pattern matches empty text directly after another match, at character 3, and MATLAB's documentation does not say whether that is a match: not supported in Sagebrush.\n"],
    ["isequal(lettersPattern, lettersPattern);", "Comparing patterns is not supported in Sagebrush.\n"],
    ["p = [lettersPattern digitsPattern]", "Displaying an array of patterns is not supported in Sagebrush.\n"],
    ["maskedPattern(lettersPattern);", "maskedPattern: the pattern is not a variable, whose name it would get; give the name as the second input.\n"],
    ["lettersPattern + 1;", "Operator '+' is not supported for operands of type 'pattern' and 'double'.\n"],
    ["{1} | true;", "Undefined function 'or' for input arguments of type 'cell'.\n"],
    ["regexpPattern('a(b');", "This pattern is not supported in Sagebrush: its regular expression is not valid (missing ), unterminated subpattern at position 0).\n"],
  ]);
});

test("matlab patterns: display, names, arrays, and patterns as values", () => {
  const shown = (name: string, matching: string, ...more: string[]) => ["", name + " = ", "", "  pattern", "", ...[matching, ...more].flatMap((s) => [s, ""]), ""].join("\n");
  check([
    ['p = ("a" | "say ""b""") + digitsPattern(2)', shown("p", "  Matching:", '    ("a" | "say ""b""") + digitsPattern(2)')],
    ["q = ~digitBoundary + characterListPattern('a','f') + asManyOfPattern(\".\" | lettersPattern, 1)", shown("q", "  Matching:", '    ~digitBoundary + characterListPattern("a","f") + asManyOfPattern("." | lettersPattern,1)')],
    ['w = lettersPattern; w = maskedPattern(w); r = w + "!"', shown("r", "  Matching:", '    w + "!"', "  Show all details")],
    ['hour = digitsPattern(2); mins = digitsPattern(2); clockTime = namedPattern(hour) + ":" + namedPattern(mins, "minute"); t = namedPattern(clockTime)',
      shown("t", "  Matching clockTime:", '    hour + ":" + minute', "  Using named patterns:", '    clockTime: hour + ":" + minute\n      hour   : digitsPattern(2)\n      minute : digitsPattern(2)')],
    ['t.clockTime.hour = "07"; disp(contains(["07:15" "08:15"], t)); disp(extract("at 07:15", t.minute))', '   1   0\n    "07"\n    "15"\n'],
    ['d = namedPattern(digitsPattern, "num", "a number") + "%"', shown("d", "  Matching:", '    num + "%"', "  Using named patterns:", "    num: a number", "  Show more details")],
    ["g = @(p) p; c = {lettersPattern}; disp(class(c{1})); disp(isa(g(c{1}), 'pattern')); disp(masks())", "pattern\n   1\n   1\n"],
    ['a = ["x" "y"] + digitsPattern; disp(size(a)); disp(size(a\')); a(end + 1) = "z"; disp(count("x1y2z", a)); b = a(2); disp(extract("x1y2", b))', "     1     2\n     2     1\n     3\ny2\n"],
    ['disp(contains("aaa", atLeast("a", 3))); disp(contains("aa", atLeast("a", 3)))', "   1\n   0\n"],
  ], 'function r = masks()\nv = lettersPattern;\nr = matches("ab", maskedPattern(v));\nend\nfunction p = atLeast(p, n)\narguments\n  p pattern\n  n double\nend\np = asManyOfPattern(p, n);\nend\n');
});

test("matlab patterns: every order of alternatives that could match otherwise is looked at", () => {
  const open = "Two alternatives of the pattern match different text at character 1, and MATLAB's documentation does not say which of them | takes: not supported in Sagebrush.\n";
  const whether = open.replace(" at character 1", "");
  check([
    // (the first and the last agree, the one between them doesn't)
    [ex('"0xFF"', '"0" | "0x" | digitsPattern'), open],
    [ex('"0xFF"', '"0x" | "0" | digitsPattern'), open],
    [ex('"0xFF"', '("0x" | "1") + "F"'), "0xF\n"],
    [ex('"abcd"', 'asManyOfPattern("a" | "ab" | "c" | "bcd", 1)'), open],
    [ex('"c12"', 'possessivePattern("c" | "c1") + "2"'), open],
    ['disp(contains("c12", possessivePattern("c" | "c1") + "2"))', whether],
    ['disp(contains("c12", ("c" | "c1") + "2"))', "   1\n"],
    // (words of which none begins another: no order matters)
    [ex('"Mon, Tuesday, Thu"', '("Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun") + lettersPattern(0, 9)'), "Mon,Tuesday,Thu\n"],
    ['p = pattern("w1"); for k = 2:300, p = p | ("w" + k); end; ' + ex('"w7 w8"', "p"), "w7,w8\n"],
    [ex('"w25"', "p"), open],
  ]);
});

test("matlab patterns: tokens are the outermost groups; an empty array of patterns matches nothing", () => {
  check([
    ["disp(matches([\"abc-c\" \"abc-b\"], regexpPattern('(a(b))(c)-\\2')))", "   1   0\n"],
    ["disp(matches(\"aba\", regexpPattern('(?<q>a)b\\k<q>')))", "   1\n"],
    ['p = pattern(strings(0, 1)); disp([numel(p) contains("abc", p) count("abc", p) startsWith("abc", p)])', "     0     0     0     0\n"],
  ]);
});

test("matlab patterns: a possessive choice in a lookahead or an Except is checked in every order", () => {
  const open = "Two alternatives of the pattern match different text at character 1, and MATLAB's documentation does not say which of them | takes: not supported in Sagebrush.\n";
  const look = (a: string, b: string) => `disp(join(extract("3kg", digitsPattern + lookAheadBoundary(possessivePattern("${a}" | "${b}") + textBoundary("end"))), ","))`;
  check([
    [look("k", "kg"), open],
    [look("kg", "k"), open],
    ['disp(extract("3kg", digitsPattern + lookAheadBoundary(("k" | "kg") + textBoundary("end"))))', "3\n"],
    ['disp(extract("3kg", digitsPattern + lookAheadBoundary(possessivePattern("k" | "m") + "g")))', "3\n"],
  ]);
});
