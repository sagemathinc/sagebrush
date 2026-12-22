import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB R2026b reference examples and the cases from issue #20617.
function check(lines: string[], expected: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-20617-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    const cli = join(__dirname, "..", "src", "cli.js");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, expected.join("\n") + "\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("narginchk accepts the endpoints and checks the current call even after a caught error", () => {
  check([
    "f(7);",
    "try, f(), catch e, disp(e.identifier), end",
    "try, f(1,2), catch e, disp(e.identifier), end",
    "function f(varargin)",
    "narginchk(1,1);",
    "try, g(), catch e, disp(e.message), end",
    "narginchk(1,Inf); disp('ok')",
    "end",
    "function g(), narginchk(2,5); end",
  ], ["Not enough input arguments.", "ok", "MATLAB:narginchk:notEnoughInputs", "MATLAB:narginchk:tooManyInputs"]);
});

test("nargoutchk checks requested outputs including zero and can return a message", () => {
  check([
    "a = f(3,4); disp(a)",
    "try, f(3,4); catch e, disp(e.identifier), end",
    "try, [a,b] = f(3,4); catch e, disp(e.identifier), end",
    "disp(nargoutchk(2,5,6))",
    "s = nargoutchk(2,5,1,'struct'); disp(s.identifier)",
    "function [a,b] = f(x,y), nargoutchk(1,1); a=x+y; b=x-y; end",
  ], ["     7", "MATLAB:nargoutchk:notEnoughOutputs", "MATLAB:nargoutchk:tooManyOutputs", "Too many output arguments.", "MATLAB:nargoutchk:notEnoughOutputs"]);
});

test("nargin reads named and anonymous declarations without calling them", () => {
  check([
    "fprintf('%d %d %d %d\\n', nargin(@(x)x), nargin('f'), nargin(@f), nargin(@g))",
    "function y = f(x), y=x; end",
    "function y = g(a,b,varargin), y=a+b; end",
  ], ["1 1 1 -3"]);
});

test("nargout reads named outputs and counts varargout with a negative sign", () => {
  check([
    "fprintf('%d %d %d %d\\n', nargout('f'), nargout(@f), nargout(@g), nargout(@h))",
    "function y = f(x), y=x; end",
    "function [a,b,varargout] = g(x), a=x; b=x; end",
    "function h(), end",
  ], ["1 1 -3 0"]);
});

test("strtok skips leading delimiters and leaves the next one in remain", () => {
  check([
    "disp(strtok('a b'))",
    "[t,r] = strtok(',,a b;c',',;'); fprintf('<%s><%s>\\n',t,r)",
    "[t,r] = strtok({'  abc def','  '}); fprintf('<%s><%s><%s><%s>\\n',t{1},r{1},t{2},r{2})",
    't = strtok(["abc def","gh"]); disp(class(t)); disp(char(t(2)))',
  ], ["a", "<a b><;c>", "<abc>< def><><>", "string", "gh"]);
});

test("setxor removes shared values and repeats, with first indices and stable order", () => {
  check([
    "fprintf('%d ',setxor([1 2],[2 3])); fprintf('\\n')",
    "A=[5 1 3 3 3]; B=[4 1 2];",
    "[C,ia,ib]=setxor(A,B); fprintf('%d ',C,ia,ib,size(ia)); fprintf('\\n')",
    "[C,ia,ib]=setxor(A,B,'stable'); fprintf('%d ',C,ia,ib); fprintf('\\n')",
    "C=setxor([1 2;3 4;3 4],[1 2;5 6],'rows'); fprintf('%d ',C); fprintf('\\n')",
    "fprintf('%d ',size(setxor([],[1 2])),sum(isnan(setxor([5 NaN NaN],[5 NaN NaN])))); fprintf('\\n')",
  ], ["1 3 ", "2 3 4 5 3 1 3 1 2 1 ", "5 3 4 2 1 3 1 3 ", "3 5 4 6 ", "2 1 4 "]);
});

test("typecast preserves bits, orientation and the requested class", () => {
  check([
    "y=typecast(uint8(255),'int8'); fprintf('%s %d\\n',class(y),y)",
    "x=typecast(uint32([1 255 256]),'uint8'); fprintf('%d ',x); fprintf('\\n')",
    "y=typecast(uint16([1;256]),'uint8'); fprintf('%d ',y,size(y)); fprintf('\\n')",
    "disp(typecast(int16(65),'char'))",
    "z=typecast([1.2 2 3.4 4],like=1i); fprintf('%g ',real(z),imag(z),typecast(z,'double')); fprintf('\\n')",
    "fprintf('%d\\n',typecast(typecast(uint32(2139095041),'single'),'uint32'))",
    "try, typecast(uint8(1),'uint16'); catch, disp('invalid size'), end",
  ], ["int8 -1", "1 0 0 0 255 0 0 0 0 1 0 0 ", "1 0 0 1 4 1 ", "A", "1.2 3.4 2 4 1.2 2 3.4 4 ", "2139095041", "invalid size"]);
});

test("anynan reduces the whole array, including imaginary components", () => {
  check([
    "disp(class(anynan([1 NaN])))",
    "fprintf('%d\\n',anynan(sparse([0 NaN])))",
    "fprintf('%d ',anynan([1 NaN]),anynan([0 0;0 NaN]),anynan(complex(1,NaN)),anynan([]),anynan([Inf -Inf])); fprintf('\\n')",
  ], ["logical", "1", "1 1 1 0 0 "]);
});

test("base2dec accepts bases 2 through 36 and returns a double column for cell text", () => {
  check([
    "a=base2dec('A',16); fprintf('%s %d\\n',class(a),a)",
    "v=base2dec({'z','10'},36); fprintf('%d ',v,size(v),base2dec('101',2),base2dec('AB',12)); fprintf('\\n')",
    "try, base2dec('2',2); catch, disp('invalid digit'), end",
    "try, base2dec('A',37); catch, disp('invalid base'), end",
  ], ["double 10", "35 36 2 1 5 131 ", "invalid digit", "invalid base"]);
});

test("issorted allows ties and checks each slice along the specified dimension", () => {
  check([
    "A=[3 1;4 2]; fprintf('%d ',issorted([1 2]),issorted([2 1]),issorted([1 1]),issorted(A),issorted(A,2),issorted(A,2,'descend')); fprintf('\\n')",
  ], ["1 0 1 1 0 1 "]);
});

test("fscanf repeats the format, fills columns, pads a partial column and stops at a mismatch", () => {
  check([
    "f=fopen('data','w'); fprintf(f,'1 0.8147 2 0.9058 3 0.1270 4 0.9134 5 0.6324'); fclose(f);",
    "f=fopen('data'); [a,n]=fscanf(f,'%d %f',[2 Inf]); fclose(f);",
    "fprintf('%g ',a,size(a),n); fprintf('\\n')",
    "f=fopen('data','w'); fprintf(f,'78°C 72°C 64°C 66°C 49°C'); fclose(f);",
    "f=fopen('data'); [a,n]=fscanf(f,'%d°C',[2 3]); fclose(f); fprintf('%d ',a,n); fprintf('\\n')",
    "f=fopen('data','w'); fprintf(f,'12,34 56,78 X'); fclose(f);",
    "f=fopen('data'); [a,n]=fscanf(f,'%*d,%d'); s=fscanf(f,'%c',1); fclose(f);",
    "fprintf('%d ',a,n); disp(s)",
    "f=fopen('data','w'); fprintf(f,'%s1.2e+3 4X',repmat(' ',1,8189)); fclose(f);",
    "f=fopen('data'); [a,n]=fscanf(f,'%f'); fprintf('%g ',a,n); disp(fscanf(f,'%c')); fclose(f);",
    "f=fopen('data','w'); fprintf(f,'summer'); fclose(f);",
    "f=fopen('data'); disp(fscanf(f,'%[mus]')); fclose(f);",
  ], ["1 0.8147 2 0.9058 3 0.127 4 0.9134 5 0.6324 2 5 10 ", "78 72 64 66 49 0 5 ", "34 78 2 X", "1200 4 2 X", "summ"]);
});

test("ftell reports the zero-based byte position after a short read, mismatch and UTF-8 text", () => {
  check([
    "f=fopen('data','w'); fprintf(f,'1+2I°'); fclose(f);",
    "f=fopen('data'); p=ftell(f); a=fscanf(f,'%f',1); q=ftell(f); b=fscanf(f,'%f'); r=ftell(f);",
    "s=fscanf(f,'%2c'); fprintf('%d ',p,a,q,b,r,ftell(f)); disp(s); fclose(f);",
  ], ["0 1 1 2 3 6 I°"]);
});

test("argument checks count name-value arguments, handles, methods and nested functions as the function itself does", () => {
  check([
    "nv(1,A=3); fprintf('%d %d %d\\n',nargin(@nv),nargin(@(varargin)1),nargin(@(x,varargin)1))",
    "disp(rec(3)); outer(1,2)",
    "try, narginchk(0,1), catch, disp('outside'), end",
    "try, nargout(@(x)x), catch, disp('anonymous'), end",
    "function nv(a,o)", "arguments", "a", "o.A=2", "end", "narginchk(1,1); disp(nargin)", "end",
    "function y=rec(n), if n==0, y=0; else, y=1+rec(n-1); end, narginchk(1,1); nargoutchk(1,1); end",
    "function outer(a,b)", "narginchk(size(ones(id(2),1),1),2); h=@() narginchk(2,2); h(); inner(1); narginchk(2,2); disp('ok')",
    "function inner(q)", "narginchk(1,1)", "end", "end",
    "function y=id(x), narginchk(1,1); y=x; end",
  ], ["     1", "1 -1 -2", "     3", "ok", "outside", "anonymous"]);
});

test("nargin and nargout called with parentheses, as a statement or in a multiple assignment give the function's own counts", () => {
  check([
    "f(1,2); q=g(1);",
    "function f(varargin), nargin; disp(ans), if nargin()==2, disp('two'), end, [n]=nargin; disp(n), nargin('g'); disp(ans), end",
    "function r=g(a), r=nargout(); disp(r), end",
  ], ["     2", "two", "     2", "     1", "     1"]);
});

test("setxor's class: double with logical is double, and different classes other than double are refused", () => {
  check([
    "c=setxor(true,[2 3]); fprintf('%s ',class(c)); fprintf('%d ',c); c=setxor([1 2],true); fprintf('%s %d\\n',class(c),c)",
    "c=setxor([1 2],int8([2 3])); fprintf('%s ',class(c)); c=setxor([],'ab'); fprintf('%s %d %d\\n',class(c),size(c))",
    "try, setxor(int8(1),int16(2)), catch e, disp(e.message), end",
    "[c,ia,ib]=setxor([5 1 3 3 3],[4 1 2 2],'legacy'); fprintf('%d ',c,ia,ib,size(ia)); fprintf('\\n')",
    "C=setxor(['cat';'dog';'fox';'pig'],{'dog','cat','fish','horse'}); fprintf('%s ',C{:}); fprintf('\\n')",
    "s=\"a\"; s(3)=\"c\"; try, setxor(s,\"b\"), catch e, disp(e.message), end",
    "try, union(s,\"b\"), catch e, disp(e.message), end",
    "n=numel(setxor(1:1e5,(1:1e5)+5e4)); disp(n)",
  ], ["double 1 2 3 double 2", "int8 char 2 1", "setxor: the inputs must be of the same class, or one of them double, not int8 and int16.",
    "2 3 4 5 5 1 4 1 1 2 ", "fish fox horse pig ",
    "setxor: string arrays with missing elements are not supported in Sagebrush yet.",
    "Set functions of string arrays with missing elements are not supported in Sagebrush yet.", "      100000"]);
});

test("issorted's strict and monotonic directions, 'rows', missing values, text, dates and durations", () => {
  check([
    "L={{[1 1],'strictascend'},{[1 2],'strictascend'},{[2 1],'strictdescend'},{[1 NaN],'strictascend'},{[],'strictascend'},{{'a','a'},'strictascend'}};",
    "for k=1:numel(L), a=L{k}; fprintf('%d ',issorted(a{:})); end, fprintf('\\n')",
    "L={{[2 1],'monotonic'},{[1 3 2],'monotonic'},{[3 2 NaN],'monotonic'},{[NaN 3 2],'monotonic'},{[1 2 2],'strictmonotonic'},{5:-1:1,'strictmonotonic'}};",
    "for k=1:numel(L), a=L{k}; fprintf('%d ',issorted(a{:})); end, fprintf('\\n')",
    "fprintf('%d ',issorted([1 2;1 3;2 0],'rows'),issorted([1 2;1 1],'rows'),issorted([NaN 1]),issorted([NaN 1],'MissingPlacement','first')); fprintf('\\n')",
    "s=[\"Horse\",\"Chicken\";\"cow\",\"Goat\"]; fprintf('%d ',issorted(s),issorted(s,2),issorted(s,2,'descend')); s=\"a\"; s(3)=\"c\"; fprintf('%d\\n',issorted(s))",
    "fprintf('%d ',issorted(datetime(2020,1,1:3)),issorted(datetime(2020,1,3:-1:1)),issorted(hours([1 2])),issorted(3,3)); fprintf('\\n')",
    "A=[NaN NaN 1+i 1+2i 2+2i 3+i]; fprintf('%d\\n',issorted(A,'MissingPlacement','first','ComparisonMethod','real'))",
    "try, issorted([1 2;3 1],'monotonic'), catch, disp('mixed'), end",
  ], ["0 1 1 0 1 0 ", "1 0 0 1 0 1 ", "1 0 0 1 ", "1 0 1 0", "1 0 1 1 ", "1", "mixed"]);
});

test("anynan of durations, base2dec past realmax and of empty text, typecast's empties and refusals", () => {
  check([
    "fprintf('%d ',anynan(hours([1 NaN])),anynan(seconds([1 2])),anynan(calmonths([1 NaN])),anynan('a'),anynan(int8(3))); fprintf('\\n')",
    "try, anynan(\"a\"), catch e, disp(e.message), end",
    "warning('off'); fprintf('%g %g\\n',base2dec(repmat('1',1,1100),2),hex2dec(repmat('f',1,300)))",
    "try, base2dec(\"\",2), catch e, disp(e.message), end",
    "fprintf('%d ',base2dec([\"1777\" \"172\" \"16\"],8),size(typecast(uint8([]),'uint16')),size(typecast(zeros(0,1),'uint8'))); fprintf('\\n')",
    "try, typecast(uint8([0 2]),'logical'), catch, disp('logical'), end",
  ], ["1 0 1 0 0 ", "Undefined function 'anynan' for input arguments of type 'string'.", "Inf Inf",
    "base2dec: Sagebrush does not convert empty text (MATLAB's documentation leaves the result open).",
    "1023 122 14 0 0 0 1 ", "logical"]);
});

test("fscanf counts fields, sets feof, reads fopen's encodings and gives [] where nothing matches", () => {
  check([
    "put('hello big world'); f=fopen('d.txt'); [a,n]=fscanf(f,'%s',1); [b,m]=fscanf(f,'%s'); fclose(f); fprintf('%s %d %s %d\\n',a,n,b,m)",
    "put('10 20 30'); f=fopen('d.txt'); k=0; while ~feof(f) && k<9, a=fscanf(f,'%d',1); k=k+1; end, fclose(f); disp(k)",
    "put('abcd'); f=fopen('d.txt'); fscanf(f,'%c',4); p=feof(f); fscanf(f,'%c',1); fprintf('%d %d\\n',p,feof(f)); fclose(f);",
    "put('x'); f=fopen('d.txt'); [a,n]=fscanf(f,'%d'); fprintf('%d %d %d\\n',size(a),n); fclose(f);",
    "put('ab 12 cd 3'); f=fopen('d.txt'); [a,n]=fscanf(f,'%s %d'); fclose(f); fprintf('%d ',a,n); fprintf('\\n')",
    "f=fopen('d.txt','w','n','ISO-8859-1'); fprintf(f,'7%s 8%s',char(176),char(176)); fclose(f);",
    "f=fopen('d.txt','r','n','ISO-8859-1'); a=fscanf(f,['%d' char(176)]); fprintf('%d ',a,ftell(f)); fclose(f); fprintf('\\n')",
    "put(sprintf('Oranges\\nPine')); f=fopen('d.txt'); fgetl(f); p=ftell(f); a=fscanf(f,'%s'); frewind(f); fprintf('%d %s %d\\n',p,a,ftell(f)); fclose(f);",
    "f=fopen('d.txt','w'); try, fscanf(f,'%d'), catch e, disp(e.message), end, fclose(f);",
    "f=fopen('d.txt','w'); fprintf(f,'%d\\n',1:1e5); fclose(f); f=fopen('d.txt'); a=fscanf(f,'%d'); fclose(f); fprintf('%d\\n',isequal(a,(1:1e5)'))",
    "function put(s), f=fopen('d.txt','w'); fprintf(f,'%s',s); fclose(f); end",
  ], ["hello 1 bigworld 2", "     3", "0 1", "0 0 0", "97 98 12 99 100 3 4 ", "7 8 5 ", "8 Pine 0",
    "fscanf: the file is not open for reading.", "1"]);
});

test("argument, array, text and file functions load independently on first use", () => {
  const code = [
    "import sys, _matlab as m, _matlab_examples as ex",
    "calls = {'arguments':'disp(nargin(@(x)x))', 'arrays':'disp(anynan(NaN))', 'text':\"disp(base2dec('1',2))\", 'fileio':\"f=fopen('package.json'); disp(ftell(f)+1); fclose(f);\"}",
    "assert ex.run('disp(1+1)').strip() == '2'",
    "for family, call in calls.items():",
    "    mod = '_matlab_' + family",
    "    assert mod not in sys.modules, mod",
    "    names = set(m._LAZY_FAMILIES[mod])",
    "    assert names == {n for n,b in m._B.items() if getattr(b.f, '_lazy_module', None) == mod}",
    "    assert ex.run(call).strip() == '1', call",
    "    assert mod in sys.modules and all(not hasattr(m._B[n].f, '_lazy_module') for n in names)",
    "print('ok')",
  ].join("\n");
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", code],
    { cwd: join(__dirname, "..", ".."), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "ok\n");
});
