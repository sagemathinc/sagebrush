import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Text functions that gave a wrong answer without an error: the rules are MathWorks' pages', and where a page is silent
// Octave's results.

const cli = join(__dirname, "..", "src", "cli.js");

/** the conditions that do not hold, by their text; refused: the calls that must be errors and are not */
function check(conditions: string[], refused: string[] = [], setup: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-text-"));
  writeFileSync(join(dir, "main.m"), [...setup,
    ...conditions.map((c, i) => `if ~(${c}), fprintf('F%d\\n', ${i}); end`),
    ...refused.map((c, i) => `try, x = ${c}; fprintf('A%d\\n', ${i}); catch, end`)].join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split("\n").filter(Boolean).map((l) => (l[0] === "F" ? conditions : refused)[Number(l.slice(1))] ?? l);
  assert.deepEqual(out, []);
}

test("sprintf: an empty text, a format without data, an invalid operator or code", () => {
  check([
    "isequal(sprintf('%g ', 1, '', 2, 3), '1  2 3 ')", "isequal(sprintf('%d|', '', 5), '|5|')", "isequal(sprintf('%d,', '', 1, 2, 3), ',1,2,3,')", "isequal(sprintf('%c-', \"\", 65), '-A-')",
    "isequal(sprintf('a %d b'), 'a ')", "isempty(sprintf('%d and %d'))", "isempty(sprintf('%s and'))", "isequal(sprintf('50%% of\\n'), ['50% of' newline])", "sprintf(\"a %d b\") == \"a \"",
    "isequal(sprintf('value = %z', 1), 'value = ')", "isequal(sprintf('%d %z', 1, 2), '1 ')", "isequal(sprintf('100%'), '100')",
    "isequal(sprintf('character \\x99999 = %s', 'q'), 'character ')", "isequal(sprintf('\\x5A\\132'), 'ZZ')", "isequal(sprintf('%s|', ''), '|')",
  ]);
});

test("num2str and int2str of a large whole number, str2double of a complex number in any order", () => {
  check([
    "isequal(num2str(2^53), '9007199254740992') && isequal(int2str(2^53), '9007199254740992') && isequal(num2str(1234567890123456), '1234567890123456')",
    "isequal(int2str(-1e17), '-100000000000000000') && isequal(num2str(1e20), '1e+20') && isequal(num2str(realmax), '1.797693134862316e+308')",
    "isequal(int2str(3.7), '4') && isequal(int2str(-0.2), '0') && isequal(int2str(NaN), 'NaN') && isequal(int2str([1.2 3]), '1  3') && isequal(num2str(pi), '3.1416')",
    "isequal(str2double({'2i','2j','i','1e3i','2*i','2i+1','i+1','-2i','+i','i*2','3-i*4','3.14 + 2.7i'}), [2i 2i 1i 1000i 2i 1+2i 1+1i -2i 1i 2i 3-4i 3.14+2.7i])",
    "isequal(real(str2double('Inf+2i')), Inf) && isequal(imag(str2double('1+Infi')), Inf) && double(\"2i\") == 2i && isequal(str2double({'inf','-Inf','1,200.5','.5'}), [Inf -Inf 1200.5 0.5])",
    "all(isnan(str2double({'1+2','1 2','2i+3i','1+2i+3','ii','i2','','1e','+','abc'})))",
  ]);
});

test("a character matrix is not read as one text", () => {
  check([
    "~strcmp({['a';'b']}, 'ab') && strcmp({['a';'b']}, {['a';'b']}) && isequal(strcmp({['a';'b'],'x'}, {'ab','x'}), [false true]) && strcmpi({['a';'b']}, {['A';'B']})",
    "isequal(strtrim({[' a ';'  b']}), {['a ';' b']}) && isequal(deblank({['a  ';'bb ']}), {['a ';'bb']}) && isequal(strtrim({' a ',' b'}), {'a','b'})",
    "isequal(size(strtrim(['a' char(160);'b' char(160)])), [2 2]) && isequal(strtrim([char(9) 'a';char(9) 'b']), ['a';'b']) && isequal(double(strtrim(char([0 65 0]))), [0 65 0])",
  ], [
    "strfind(['ab';'cd'], 'b')", "regexp(['a';'b'], 'ab')", "contains(['a';'b'], 'ab')", "contains({['a';'b']}, 'ab')", "strsplit(['a,';'b,'], ',')", "strjoin({['ab';'cd']}, ',')", "strcat({['ab';'cd']}, 'x')",
    "strsplit('a b', {})", "contains('ABC', 'b', 'foo', true)", "contains('ABC', 'b', 'IgnoreCase')", "contains('ABC', 'b', true)", "startsWith('abc', 'AB', 'foo', 1)",
  ]);
});

test("upper and lower keep the number of characters; the kinds of characters", () => {
  check([
    "isequal(upper(['stra' char(223) 'e']), ['STRA' char(223) 'E']) && isequal(double(lower(char([65 931]))), [97 963]) && isequal(double(lower(char(304))), 304) && upper(\"abc\") == \"ABC\"",
    "isequal(isspace(char([133 160 8195 32 65])), [true true true true false]) && isequal(isstrprop(char([8195 65]), 'wspace'), [true false])",
    "isequal(isspace({'a b'}), false) && isequal(isletter({'a'}), false) && isequal(isletter([\"a\" \"b\"]), false) && isequal(isspace(\"a b\"), [false true false]) && isequal(isspace(5), false)",
    "isequal(isstrprop('a1gF', 'xdigit'), logical([1 1 0 1])) && isequal(isstrprop(['a ' 10], 'graphic'), logical([1 0 0])) && isequal(isstrprop(['a ' 10], 'print'), logical([1 1 0])) && isequal(isstrprop(['a ' 10], 'cntrl'), logical([0 0 1]))",
    "isequal(isstrprop('ab', 'alpha', 'ForceCellOutput', true), {[true true]}) && isequal(isstrprop({'a b','c'}, 'wspace'), {[false true false], false})",
  ], ["isspace([\"a b\" \"c\"])", "isstrprop('a', 'zzz')"]);
});

test("regexp: \\\\s and \\\\d are the page's characters; a string gives strings", () => {
  check([
    "isempty(regexp(char([97 160 98]), '\\s')) && regexp(char([1633 49]), '\\d') == 2 && isequal(regexp('a b1', '[\\s\\d]'), [2 4]) && isequal(regexp('a b1', '[^\\s\\d]'), [1 3]) && isequal(regexp('a b1', '\\S'), [1 3 4]) && isequal(regexp('a b1', '\\D'), 1:3)",
    "numel(regexprep(char([97 160 98 32]), '\\s', '')) == 3",
    "isequal(regexp(\"abc\", 'b', 'match'), \"b\") && isstring(regexp(\"abc\", 'b', 'match', 'once')) && isempty(regexp(\"abc\", 'x', 'match', 'once')) && isequal(regexp(\"a1b\", '\\d', 'split'), [\"a\" \"b\"])",
    "isstring(t{1}) && isequal(t, {[\"a\" \"1\"], [\"b\" \"2\"]}) && isstring(m{1}) && isequal(m{1}, \"1\") && isempty(m{2}) && isstring(n.a)",
    "isequal(regexp('abc', 'b', 'match'), {'b'}) && ischar(regexp('abc', 'b', 'match', 'once')) && isequal(regexp({'a1','b'}, '\\d', 'match'), {{'1'}, cell(1,0)})",
  ], [], ["t = regexp(\"a1b2\", '(\\w)(\\d)', 'tokens'); m = regexp([\"a1\" \"b\"], '\\d', 'match'); n = regexp(\"k=v\", '(?<a>\\w)=(?<b>\\w)', 'names');"]);
});

test("what the first version of these changes broke or missed", () => {
  check([
    "isequal(regexp(char(160), '[\\s\\S]'), 1) && isequal(regexp(char(1633), '[\\d\\D]'), 1) && isequal(regexp(char([97 160 32 49]), '[\\Sx]'), [1 2 4]) && isequal(regexp('a-1 b', '[\\s-]'), [2 4]) && isequal(regexp(char([1633 49 97]), '[^\\D]'), 2)",
    "isequal(regexp('ab-z', '[a\\-z]'), [1 3 4]) && isequal(regexp('a-c', '[]-a]'), 1) && isequal(regexp('b-', '[a-c-]'), [1 2])",
    "1/real(str2double('-0+1i')) == -Inf && 1/real(str2double('-0-2i')) == -Inf && 1/real(str2double('1i-0')) == -Inf",
    "all(isnan(str2double({'2I','2J','2D3i','2d3i','I','Inf+2I','i*+2','2*-i'}))) && isequal(str2double({'2D3','1+2I','1+2D3i'}), [2000 1+2i 1+2000i])",
    "isequal(str2double({'i*-2','3-i*-2','3+i*-2','-i*-2'}), [-2i 3+2i 3-2i 2i])",
    "strncmp({['a';'b']}, 'xy', 0) && strncmpi({['a';'b']}, 'AB', 1) && strncmp({['a';'b']}, {['a';'c']}, 1) && ~strncmp({['a';'b']}, {['a';'c']}, 2)",
    "isequal(isstrprop([32.8 33.1], 'graphic', 'ForceCellOutput', true), {[true true]}) && isequal(isstrprop([64.6 -1 NaN], 'alpha'), [true false false]) && isequal(isstrprop('A', 'alpha', 'ForceCellOutput', false), true)",
    "isequal(int2str(single(2^60)), '1152921504606846976') && isequal(int2str(int64(2)^52), '4503599627370496') && isequal(int2str(true), '1')",
    "isequal(sprintf('ok\\q %d', 7), 'ok') && isequal(sprintf('ok\\xZZ %d', 7), 'ok') && isequal(sprintf('C:\\\\dir %d', 7), 'C:\\dir 7') && isequal(sprintf('ok %d %*2$d'), 'ok ') && isequal(sprintf('a%%b %a'), 'a%b ')",
  ], [
    "regexp('abc', '[\\s-z]')", "regexp('abc', '[!-\\d]')", "regexp('abc', '[\\d-\\s]')", "isstrprop('A', 'alpha', 'ForceCellOutput', [1 0])", "isstrprop({'A'}, 'alpha', 'ForceCellOutput', 'yes')",
    "startsWith('a', 'A', 'IgnoreCase', [true true])", "endsWith('a', 'A', 'IgnoreCase', 'false')", "strjoin({'a','b'}, {['12';'34']})", "strjoin({'a','b'}, ['12';'34'])",
  ]);
});
