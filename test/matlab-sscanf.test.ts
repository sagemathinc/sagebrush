import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// sscanf, against MathWorks' page (R2026b) and MathWorks' answer 98326; fscanf where it shares the reader.
function check(cases: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-sscanf-"));
  try {
    const code = ["show = @(v) disp([class(v) ' ' mat2str(v)]);",
      ...cases.map(([c]) => `try, ${c}, catch e, disp([e.identifier ' ' e.message]), end`)];
    writeFileSync(join(dir, "main.m"), code.join("\n") + "\n");
    const cli = join(__dirname, "..", "src", "cli.js");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, cases.map(([, out]) => out + "\n").join(""));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const NOMATCH = "Input file or string does not contain specified format.";

test("sscanf: the examples of its page", () => {
  check([
    ["show(sscanf('2.7183  3.1416  0.0073','%f'))", "double [2.7183;3.1416;0.0073]"],
    ["show(sscanf(\"2.7183  3.1416  0.0073\",'%f',[1 3]))", "double [2.7183 3.1416 0.0073]"],
    ["show(sscanf(\"2.7183  3.1416  0.0073\",'%f',[2 2]))", "double [2.7183 0.0073;3.1416 0]"],
    ["[A,n] = sscanf(\"78 72 64 66 49\",'%d'); show(A), show(n)", "double [78;72;64;66;49]\ndouble 5"],
    ["[A,n,m] = sscanf(\"3.14159 are the first 6 digits of pi\",'%f'); show(A), show(n), disp(m)", `double 3.14159\ndouble 1\n${NOMATCH}`],
    ["c = '3.14159 are the first 6 digits of pi'; [~,~,~,k] = sscanf(c,'%f'); disp(c(k:end))", "are the first 6 digits of pi"],
    ["d = char(176); show(sscanf(insertBefore(\"78F 72F\",'F',d),strcat(\"%d\",d,\"F\")))", "double [78;72]"],
    ["show(sscanf('Level1','Level%u')), show(sscanf('2Step','%uStep')), show(sscanf('summer ','%[mus]'))", "double 1\ndouble 2\nchar 'summ'"],
  ]);
});

test("sscanf: %d stops at a decimal point and %i at 08, but a point in the format is matched", () => {
  check([
    ["[a,n,m,k] = sscanf('2.34','%3d'); disp([isempty(a) n k]), disp(m)", `     1     0     1\n${NOMATCH}`],
    ["[a,n,m,k] = sscanf('08','%4i'); disp([isempty(a) n k]), disp(m)", `     1     0     1\n${NOMATCH}`],
    ["show(sscanf('0008','%4d')), show(sscanf('010 0x1F 12','%i')')", "double 8\ndouble [8 31 12]"],
    ["show(sscanf('7.10.0','%d.%d.%d')'), show(sscanf('7 10.5','%d')')", "double [7 10 0]\ndouble 7"],
    ["f = fopen('d.txt','w'); fprintf(f,'5 2.5'); fclose(f); f = fopen('d.txt'); [a,n] = fscanf(f,'%d'); fclose(f); show(a), show(n)", "double 5\ndouble 1"],
  ]);
});

test("sscanf and fscanf: a period after a conversion, or first in a format that repeats", () => {
  check([
    ["[a,n] = sscanf('3.5.1','%3f.%d'); show(a'), show(n)", "double [3.5 1]\ndouble 2"],
    ["show(sscanf('3.5.1','%3e.%d')'), show(sscanf('3.5.1','%3g.%i')')", "double [3.5 1]\ndouble [3.5 1]"],
    ["[a,~,~,k] = sscanf('.7.10','.%d'); show(a'), show(k), show(sscanf('.7.10','.%i')'), show(sscanf('.7.10','.%d.%d')')", "double [7 10]\ndouble 6\ndouble [7 10]\ndouble [7 10]"],
    ["f = fopen('p.txt','w'); fprintf(f,'.7.10'); fclose(f); f = fopen('p.txt'); [a,n] = fscanf(f,'.%d'); show(a'), show([n ftell(f)]), fclose(f);", "double [7 10]\ndouble [2 5]"],
    ["f = fopen('p.txt','w'); fprintf(f,'3.5.1'); fclose(f); f = fopen('p.txt'); [a,n] = fscanf(f,'%3f.%d'); fclose(f); show(a'), show(n)", "double [3.5 1]\ndouble 2"],
  ]);
});

test("sscanf: n counts elements, and nothing read is ''", () => {
  check([
    ["[a,n] = sscanf('abc','%3c'); show(a), show(n), [a,n] = sscanf('abc 7','%s %d'); show(a'), show(n)", "char 'abc'\ndouble 3\ndouble [97 98 99 7]\ndouble 4"],
    ["[a,n] = sscanf('1 2 3','%d',[2 2]); show(a), show(n), [~,n] = sscanf('12 ab','%*d %s'); show(n)", "double [1 3;2 0]\ndouble 3\ndouble 2"],
    ["a = sscanf('2.34','%3d'); disp(class(a)), disp(size(a)), a = sscanf('08','%4i'); disp(class(a)), disp(size(a))", "char\n     0     0\nchar\n     0     0"],
    ["disp(class(sscanf('','%d'))), disp(class(sscanf('5 x','%*d %d')))", "double\ndouble"],
    ["show(sscanf('silj 90 ME102-014830 G','%*[^-+]%f G',1)), show(sscanf('a b','%[^ ]')), show(sscanf(sprintf('a b\\nc'),'%[^\\n]'))", "double -14830\nchar 'a'\nchar 'a b'"],
    ["show(sscanf('9007199254740993','%ld'))", " sscanf: inexact 64-bit integers are not supported in Sagebrush yet."],
  ]);
});

test("sscanf: literals, widths, skipped fields and bracket patterns", () => {
  check([
    ["show(sscanf('10:20:30','%d:%d:%d')'), show(sscanf('1, 2, 3','%f,')'), show(sscanf('5%','%d%%'))", "double [10 20 30]\ndouble [1 2 3]\ndouble 5"],
    ["show(sscanf('12345','%2d')'), show(sscanf('1 2 3 4','%*d %d')'), show(sscanf(sprintf('1\\t2\\n3'),'%d')')", "double [12 34 5]\ndouble [2 4]\ndouble [1 2 3]"],
    ["show(sscanf('abc,def','%[^,]')), show(sscanf('ab12','%*[a-z]%d')), show(sscanf('x]y','%[]x]')), show(sscanf('a-b','%[a-]'))", "char 'abc'\ndouble 12\nchar 'x]'\nchar 'a-'"],
    ["show(sscanf(['1 2';'3 4'],'%d')')", "double [13 24]"],
    ["show(sscanf('nan -Inf 1e3 .5','%f')')", "double [NaN -Inf 1000 0.5]"],
  ]);
});

test("sscanf: the class and size of the result", () => {
  check([
    ["show(sscanf('hello big world','%s')), show(sscanf('hello big world','%s',1)), show(sscanf('a b','%c'))", "char 'hellobigworld'\nchar 'hello'\nchar 'a b'"],
    ["show(sscanf('12 A ABC','%*d %s',1)), show(sscanf('ab 5','%s %d')')", "double 65\ndouble [97 98 5]"],
    ["show(sscanf('ab x','%s %d')), show(sscanf('ab','%s %d'))", "char 'ab'\nchar 'ab'"],
    ["disp(class(sscanf('5','%ld'))), disp(class(sscanf('5','%lu'))), disp(class(sscanf('5','%d')))", "int64\nuint64\ndouble"],
    ["show(sscanf('1 2 3 4 5','%d',[2 Inf])), show(sscanf('1 2 3','%d',2)')", "double [1 3 5;2 4 0]\ndouble [1 2]"],
    ["[a,n,m,k] = sscanf('','%d'); disp([size(a) n isempty(m) k])", "     0     0     0     1     1"],
  ]);
});

test("sscanf: what it refuses", () => {
  check([
    ["sscanf(5,'%d')", "MATLAB:badstringarg1_mx First argument must be a text scalar."],
    ["sscanf({'1'},'%d')", "MATLAB:badstringarg1_mx First argument must be a text scalar."],
    ["sscanf(string(missing),'%d')", "MATLAB:badstringarg1_mx First argument must be a text scalar."],
    ["sscanf('1',5)", "MATLAB:badformat_mx Invalid format."],
    ["sscanf('1')", "MATLAB:minrhs Not enough input arguments."],
    ["[a,b,c,d,f] = sscanf('1','%d');", "MATLAB:maxlhs Too many output arguments."],
    ["sscanf('1 2','%d',[Inf 2])", " sscanf: invalid size."],
    ["sscanf('1','%5.2f')", " sscanf: this conversion is not supported in Sagebrush yet."],
    ["sscanf('a b','%[a b]')", " sscanf: white space in a bracket pattern is not supported in Sagebrush yet."],
    ["sscanf('a','%[z-a]')", " sscanf: the range z-a in a bracket pattern is reversed."],
  ]);
});
