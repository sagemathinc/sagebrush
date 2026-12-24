import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// textscan: the examples of MathWorks' textscan page (their files rebuilt from the outputs shown), its rules for empty
// fields, delimiters, white space and the last line, and reading a file in pieces.

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-textscan-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

function checks(setup: string[], conditions: string[], files: Record<string, string> = {}) {
  const out = run([...setup, ...conditions.map((c, i) => `fprintf('%d %d\\n', ${i}, ${c});`), ONE], files);
  const failed = conditions.filter((_, i) => !out.split("\n").includes(`${i} 1`));
  assert.deepEqual(failed, [], out);
}

// (the first conversion's column)
const ONE = "function r = one(varargin), C = textscan(varargin{:}); r = C{1}; end";

test("textscan: the page's examples on text", () => {
  checks([
    "chr = '0.41 8.24 3.57 6.24 9.27'; h = '0xFF 0x100 0x3C5E A F 10'; b = '0b101010 0b11 0b100 1001 10';",
    "ff = textscan(sprintf('one\\ftwo\\fthree'), '%s', 'delimiter', sprintf('\\f')); [w, pos] = textscan('Greetings to all', '%9c', 1);",
  ], [
    "isequal(one(chr,'%f'), [0.41;8.24;3.57;6.24;9.27])",
    "isequal(one(chr,'%3.1f %*1d'), [0.4;8.2;3.5;6.2;9.2])",
    "isequal(one(h,'%x'), uint64([255;256;15454;10;15;16])) && isa(one(h,'%x'), 'uint64') && isa(one(h,'%xs32'), 'int32')",
    "isequal(one('0xAF 100','%3x'), uint64([10;15;256]))",
    "isequal(one(b,'%b'), uint64([42;3;4;9;2])) && isequal(one('0b1010 100','%3b'), uint64([1;2;4])) && isa(one(b,'%bs32'), 'int32')",
    "isequal(ff{1}, {'one';'two';'three'}) && strcmp(w{1}, 'Greetings') && pos == 9",
    "isequal(one('123.456 7','%5f'), [123.4;56;7]) && strcmp(one('abcdefg','%5c',1), 'abcde')",
    "isequal(one('Level1','Level%u8'), uint8(1)) && isequal(one('2Step','%u8Step'), uint8(2)) && isequal(one('abcdefg','%*3s %s'), {'defg'})",
    "isequal(one('summer','%[mus]',1), {'summ'}) && isequal(one('summer','%[^xrg]',1), {'summe'})",
  ]);
});

const SCAN1 = [
  "09/12/2005 Level1 12.34 45 1.23e10 inf NaN Yes 5.1+3i",
  "10/12/2005 Level2 23.54 60 9e19 -inf  0.001 No 2.2-.5i",
  "11/12/2005 Level3 34.90 12 2e5   10  100   No 3.1+.1i",
].join("\n");
const FILES = {
  "scan1.dat": SCAN1,
  "data.csv": "1,  2,  3,  4,   ,  6\n7, 8, 9,  , 11, 12\n",
  "data2.csv": "abc, 2, NA, 3, 4\n// Comment Here\ndef, na, 5, 6, 7\n",
  "data3.csv": "1,2,3,,4\n5,6,7,,8\n",
  "grades.txt": "Student_ID | Test1 | Test2 | Test3\n   1           91.5     89.2     77.3\n   2           88.0     67.8     91.0\n   3           76.3     78.1     92.5\n   4           96.4     81.2     84.6\n",
  "names.txt": '"Smith, J.","M",38,71.1\n"Bates, G.","F",43,69.3\n"Curie, M.","F",38,64.1\n',
};

test("textscan: the page's examples on files", () => {
  checks([
    "f = fopen('scan1.dat'); A = textscan(f, '%s %s %f32 %d8 %u %f %f %s %f'); frewind(f); B = textscan(f, '%s Level%d %f32 %d8 %u %f %f %s %f'); frewind(f); D = textscan(f, '%s %*[^\\n]'); fclose(f);",
    "f = fopen('data.csv'); E = textscan(f, '%f %f %f %f %u8 %f', 'Delimiter', ',', 'EmptyValue', -Inf); fclose(f);",
    "f = fopen('data2.csv'); F = textscan(f, '%s %n %n %n %n', 'Delimiter', ',', 'TreatAsEmpty', {'NA','na'}, 'CommentStyle', '//'); fclose(f);",
    "f = fopen('data3.csv'); G = textscan(f, '%f %f %f %f', 'Delimiter', ',', 'MultipleDelimsAsOne', 1); fclose(f);",
    "f = fopen('grades.txt'); H = textscan(f, '%s', 4, 'Delimiter', '|'); H0 = textscan(f, '%d %f %f %f'); frewind(f); textscan(f, '%s', 4, 'Delimiter', '|'); H1 = textscan(f, ['%d', repmat('%f',[1,3])], 'CollectOutput', 1); e = feof(f); fclose(f);",
    "f = fopen('names.txt'); N = textscan(f, '%q %*q %*d %f', 'Delimiter', ','); fclose(f);",
  ], [
    "isequal(size(A), [1 9]) && isequal(A{1}, {'09/12/2005';'10/12/2005';'11/12/2005'}) && isequal(A{3}, single([12.34;23.54;34.9])) && isequal(A{4}, int8([45;60;12]))",
    "isequal(A{5}, uint32([4294967295;4294967295;200000])) && isequal(A{6}, [Inf;-Inf;10]) && isequaln(A{7}, [NaN;0.001;100]) && isequal(A{9}, [5.1+3i;2.2-0.5i;3.1+0.1i])",
    "isequal(B{2}, int32([1;2;3])) && isa(B{2}, 'int32') && isequal(D, {{'09/12/2005';'10/12/2005';'11/12/2005'}})",
    "isequal(E{4}, [4;-Inf]) && isequal(E{5}, uint8([0;11])) && isa(E{5}, 'uint8') && isequal(E{6}, [6;12])",
    "isequal(F{1}, {'abc';'def'}) && isequaln(F(2:5), {[2;NaN], [NaN;5], [3;6], [4;7]})",
    "isequal(G, {[1;5], [2;6], [3;7], [4;8]})",
    "isequal(strtrim(H{1}), {'Student_ID';'Test1';'Test2';'Test3'}) && isequal(H0{1}, int32([1;2;3;4])) && isequal(H0{4}, [77.3;91;92.5;84.6])",
    "isequal(size(H1), [1 2]) && isequal(size(H1{2}), [4 3]) && e",
    "isequal(N, {{'Smith, J.';'Bates, G.';'Curie, M.'}, [71.1;69.3;64.1]})",
  ], FILES);
});

test("textscan: empty fields, the last line, white space, options, output classes", () => {
  checks([
    "c = @(varargin) textscan(varargin{:}, 'Delimiter', ','); nl = newline;",
  ], [
    "isequaln(one('1,,3',  '%f', 'Delimiter', ','), [1;NaN;3]) && isequaln(one(',5', '%f', 'Delimiter', ','), [NaN;5]) && isequal(one('1, ,3', '%d', 'Delimiter', ','), int32([1;0;3]))",
    "isequaln(c(['1,2,3' nl '4,5'], '%f%f%f'), {[1;4], [2;5], 3}) && isequaln(c(['1,2,3' nl '4,5' nl], '%f%f%f'), {[1;4], [2;5], [3;NaN]})",
    "isequaln(c(['1,2,' nl '3,4,5'], '%f%f%f'), {[1;3], [2;4], [NaN;5]}) && isequal(c(['1,2,3' nl '4,5,'], '%f%f%f'), {[1;4], [2;5], 3})",
    "isequaln(one(['1,2,3' nl '4,5,'], '%f%f%f', 'Delimiter', ',', 'CollectOutput', 1), [1 2 3;4 5 NaN])",
    "isequal(c('a,,b', '%s%s%s'), {{'a'}, {''}, {'b'}}) && isequal(c(' a b , c', '%s%s'), {{'a b '}, {'c'}})",
    "isequal(textscan(['1 2' nl nl '3 4' nl], '%f%f'), {[1;3], [2;4]}) && isequal(textscan('1 2 3 4 5', '%f%f', 2), {[1;3], [2;4]})",
    "isequal(textscan(['4 x 5' nl '6 7 8'], '%f%f%f'), {4, zeros(0,1), zeros(0,1)}) && isequal(textscan('1 2 3', ''), {1, 2, 3})",
    "isequal(one('1;2,3', '%f', 'Delimiter', {',', ';'}), [1;2;3]) && isequal(one('1;2,3', '%f', 'Delimiter', ',;'), [1;2;3]) && isequal(one('1--2-3', '%f', 'Delimiter', {'--', '-'}), [1;2;3])",
    "isequal(one('1 /* x */ 2', '%f', 'CommentStyle', {'/*', '*/'}), [1;2]) && isequal(one('1e3 1d2 -7j', '%f'), [1000;100;-7i])",
    "isequal(one('a b', '%s', 'TextType', 'string'), [\"a\";\"b\"]) && isequal(one('\"a\"\"b\" c', '%q'), {'a\"b';'c'})",
    "isequal(one('300 -5 nan inf', '%u8'), uint8([255;0;0;255])) && isequal(one('1 2', '%f', Inf), [1;2]) && isequal(size(one('', '%f')), [0 1]) && isequal(size(one('', '%s')), [0 1])",
    "isequal(one([' a' nl ' b c '], '%s', 'Delimiter', '\\n', 'Whitespace', ''), {' a';' b c '}) && isequal(one(['a' char([13 10]) 'b'], '%s'), {'a';'b'})",
    "isequal(one(['h' nl nl '1 2'], '%f', 'HeaderLines', 2), [1;2])",
    "isequal(one(['x y' nl char(9) nl], '%s', 'Delimiter', ','), {'x y'})",
  ]);
});

test("textscan: a file read in pieces, positions in bytes, a long file", () => {
  let long = "";
  for (let i = 0; i < 20000; i++) long += `${i},x${i}\n`;
  checks([
    "f = fopen('long.csv'); s = 0; n = 0; while ~feof(f), C = textscan(f, '%f %s', 6000, 'Delimiter', ','); n = n + numel(C{2}); s = s + sum(C{1}); end, fclose(f);",
    "f = fopen('long.csv'); fgetl(f); A = textscan(f, '%f %s', 2, 'Delimiter', ','); p = ftell(f); rest = fgetl(f); next = fgetl(f); fclose(f);",
    "f = fopen('utf.txt'); [U, q] = textscan(f, '%s', 2); fclose(f);",
  ], [
    "n == 20000 && s == 199990000",
    "isequal(A, {[1;2], {'x1';'x2'}}) && p == 14 && isempty(rest) && strcmp(next, '3,x3')",
    "isequal(U{1}, {'\u00e9a';'b'}) && q == 5",
  ], { "long.csv": long, "utf.txt": "\u00e9a b c" });
});

test("textscan: what it refuses, and ReturnOnError", () => {
  const bad = [
    "textscan('1,2,3\\n4,5\\n6,7,8', '%f%f%f', 'Delimiter', ',')", "textscan('1,2\\n\\n3,4', '%f%f', 'Delimiter', ',')",
    "textscan('1,2,\\n3,4', '%f%f', 'Delimiter', ',')", "textscan('1.5', '%d')", "textscan('1.5e0', '%d')", "textscan('1.', '%d')", "textscan('ab cd', '%3c')",
    "textscan('2024-01-01', '%D')", "textscan('1 2')", "textscan('1', '%y')", "textscan('1', '%f', 'Foo', 1)", "textscan('1', '%f', 1.5)", "textscan('1', '%f', 'EmptyValue', 'a')",
    "textscan('x', '%f', 'ReturnOnError', false)", "textscan(99, '%f')", "textscan('abc', '')", "textscan('FF', '%xs8')",
    // (a line with fewer fields, a skipped one too; a delimiter at the end of the last line; words after numbers)
    "textscan('1\\n2 3\\n', '%f%*f')", "textscan('1,2,\\n', '%f%f', 'Delimiter', ',')", "textscan('1,2,\\n', '%f%f', 1, 'Delimiter', ',')",
    "textscan('3item', '%f%s')", "textscan('5in', '%d%s')", "textscan('1+2i,3', '%d%f', 1, 'Delimiter', ',')", "textscan('7i', '%u8')", "textscan('9007199254740993e0', '%d64')", "textscan('4503599627370497.5e0', '%d64')", "textscan('\"abc', '%q')", "textscan('\"abc\"', '%4q')", "textscan('a b', '%c%c')", "textscan('A B', '%[A B]')",
  ];
  const out = run(bad.map((c, i) => `try, r = ${c.replace(/'([^']*\\n[^']*)'/, "sprintf('$1')")}; fprintf('%d accepted\\n', ${i}); catch, fprintf('%d refused\\n', ${i}); end`));
  assert.deepEqual(out.trim().split("\n"), bad.map((_, i) => `${i} refused`));
});

test("textscan: a file read a few fields at a time", () => {
  checks([
    "f = fopen('a.txt'); v = []; p = []; while ~feof(f), C = textscan(f, '%f', 1, 'Delimiter', ','); v = [v; C{1}]; p = [p ftell(f)]; end, fclose(f);",
    "f = fopen('b.txt'); s = {}; for k = 1:3, C = textscan(f, '%s', 1, 'Delimiter', {'--'}); s = [s; C{1}]; end, fclose(f);",
    "f = fopen('q.txt'); [Q, qp] = textscan(f, '%q', 1, 'Delimiter', ','); fclose(f);",
    "f = fopen('a.txt'); m = ''; try, textscan(f, '%y'); catch e, m = e.message; end, p0 = ftell(f); R = textscan(f, '%f', 'Delimiter', ','); fclose(f);",
    "f = fopen('w.txt'); try, textscan(f, '%d', 'Delimiter', ','); catch, end, p1 = ftell(f); fclose(f);",
    "g = {}; for n = [1 2 Inf], f = fopen('n.txt'); c = []; while ~feof(f), C = textscan(f, '%1c', n); c = [c; double(C{1})]; end, fclose(f); g{end+1} = c; end",
    "f = fopen('c.txt'); c = ''; while ~feof(f), C = textscan(f, '%c', 1); c = [c C{1}]; end, fclose(f);",
  ], [
    "isequal(v, [1;2;3;4]) && isequal(p, [2 4 6 7])", "isequal(s, {'a';'';'b'})",
    "numel(Q{1}{1}) == 70002 && qp == 70004", "~isempty(m) && p0 == 0 && isequal(R{1}, [1;2;3;4])", "p1 == 0", "strcmp(c, 'abcd')", "isequal(g, repmat({[10;10;65;66]}, 1, 3))",
  ], { "a.txt": "1,2,3,4", "b.txt": "a----b", "q.txt": '"a,' + "b".repeat(70000) + '"', "w.txt": "1,2,1.5", "c.txt": "ab\ncd", "n.txt": "\n\n\nAB" });
});

test("textscan: wide lines, numbers beside delimiters and words, widths, characters", () => {
  checks([
    "tic; W = textscan([repmat('1  ',1,31) '1'], repmat('%f',1,32)); V = textscan([repmat('  ,',1,40) 'x' newline], repmat('%f',1,41), 'Delimiter', ','); U = textscan([repmat(' ',1,3000) 'a' repmat(' ',1,3000) ',x' newline], '%s%f', 'Delimiter', ','); slow = toc > 5; d = {'Delimiter', ','};",
    "[X, xp] = textscan('1+2iX', '%fX'); [L, lp] = textscan([newline 'AB'], '%2c', 1); [E, ep] = textscan('A,,C', '%s%[^,]%s', d{:}); K = textscan('abc', '%c%c', 'CollectOutput', true);",
  ], [
    "isequal(W, num2cell(ones(1,32))) && ~slow && isempty(V{41}) && isempty(U{2})",
    "isequal(textscan('4503599627370497', '%d64'), {int64(4503599627370497)}) && isequal(textscan('9007199254740991', '%u64'), {uint64(9007199254740991)}) && isequal(textscan('-4503599627370497', '%d64'), {int64(-4503599627370497)})",
    "isequal(textscan('4503599627370497e0 9007199254740991e0 90071992547409910e-1', '%d64%u64%d64'), {int64(4503599627370497), uint64(9007199254740991), int64(9007199254740991)}) && isequal(one('0e-400 12e2 0.0000012e7', '%d'), int32([0;1200;12]))",
    "isequal(textscan(sprintf('1 2\\t3 4'), '', 'Whitespace', '', 'EndOfLine', char(9)), {[1;3], [2;4]}) && isequal(textscan('1+2i3+4i', '%2f%2f'), {1+2i, 3+4i})",
    "isequal(one('2e5 1.5e1 1e0 1e3', '%u8'), uint8([255;15;1;255])) && isequal(one('-3e9', '%d'), int32(-2147483648))",
    "isequaln(textscan(sprintf('1.2\\n'), '%f%f', 'Delimiter', '.'), {1.2, NaN}) && isequal(one(sprintf('1e5\\n'), '%f', 'Delimiter', 'e'), 1e5)",
    "isequal(X, {1+2i}) && xp == 5 && isequal(double(L{1}), [10 65]) && lp == 2 && isequal(E, {{'A'}, {''}, {'C'}}) && ep == 4",
    "isequal(K{1}, ['ab';'c ']) && isequal(one('a--b', '%2s', 1, 'Delimiter', {'--'}), {'a'})",
    "isequal(one('\"abc\"', '%5q'), {'abc'}) && isequal(one('A B', '%[A B]', 1, 'Whitespace', ''), {'A B'})",
    "isequal(textscan('1 2', '', 'Whitespace', ''), {1, 2}) && isequal(one(['a' newline 'b c'], '%s%*[^\\n]'), {'a';'b'})",
  ]);
});

test("textscan: %c after a comment, whose end of line belongs to the comment", () => {
  const hash = "'CommentStyle', '#'", block = "'CommentStyle', {'/*', '*/'}";
  checks([
    `[A, ap] = textscan(sprintf('A 1\\n# skip\\nB 2'), '%c %f', ${hash}); [D, dp] = textscan(sprintf('A,1\\n# skip\\nB,2'), '%c %f', ${hash}, 'Delimiter', ',');`,
    `f = fopen('c.txt'); [F, fp] = textscan(f, '%c %f', ${hash}); fclose(f); f = fopen('d.txt'); [G, gp] = textscan(f, '%c %f', ${hash}, 'Delimiter', ','); fclose(f);`,
    `f = fopen('c.txt'); c = ''; v = []; while ~feof(f), C = textscan(f, '%c %f', 1, ${hash}); c = [c C{1}]; v = [v C{2}]; end, fclose(f);`,
    `t = @(x, fmt) textscan(sprintf(x), fmt, ${hash});`,
  ], [
    "isequal(A, {['A';'B'], [1;2]}) && ap == 14", "isequal(D, A) && dp == 14", "isequal(F, A) && fp == 14", "isequal(G, A) && gp == 14", "strcmp(c, 'AB') && isequal(v, [1 2])",
    // (first in the text, more than one, after a row, after CRLF, with white space before it)
    "isequal(t('# x\\nA 1\\nB 2', '%c %f'), A) && isequal(t('A 1 # x\\n# y\\n#\\nB 2', '%c %f'), A) && isequal(t('A 1\\r\\n# x\\r\\nB 2', '%c %f'), A) && isequal(t('A 1\\n  # x\\n  B 2', '%c %f'), A)",
    // (an end of line that no comment runs to is a character)
    "isequal(double(one(sprintf('A\\n# x\\n\\nB'), '%c', " + hash + ")), [65;10;66])",
    `isequal(double(one(sprintf('/* x */\\nA'), '%c', ${block})), [10;65]) && isequal(textscan(sprintf('A 1\\n/* x */B 2'), '%c %f', ${block}), A)`,
    // (before a %c that isn't the first field)
    "isequal(t('1 # x\\nA\\n2 B', '%f %c'), A([2 1])) && isequal(t('x # y\\nA', 'x %c'), {'A'}) && isequal(textscan('1 /* x */ A', '%f %c', " + block + "), {1, 'A'})",
  ], { "c.txt": "A 1\n# skip\nB 2", "d.txt": "A,1\n# skip\nB,2" });
});
