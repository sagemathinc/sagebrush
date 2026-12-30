import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Wrong answers found by running external MATLAB code (the coverage corpora),
// each fixed to what the function's documentation page shows, or to Octave's
// value where the page shows none (asin and acos beyond 1).

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));

test("sets, comparisons and text: the pages' values", () => {
  const out = run([
    "[~, loc] = ismember([5 3 4 2], [2 4 4 4 6 8], 'legacy'); fprintf('%g ', loc); fprintf('\\n');",
    "[tf, loc] = ismember([5 NaN NaN], [5 NaN NaN]); fprintf('%g ', tf, loc); fprintf('\\n');",
    "[C, ia, ib] = union([5 7 1], [3 1 1], 'legacy'); fprintf('%g ', C, ia, ib); fprintf('| %d %d\\n', size(ia, 1), size(ib, 1));",
    "fprintf('%g ', unique([5 8 NaN NaN], TreatMissingAsDistinct=false)); fprintf('\\n');",
    "fprintf('%d %d\\n', isequal(\"foo\", 'foo'), isequal('foo', \"foo\"));",
    "fprintf('%d ', isstrprop([77 65 84 76 65 66], 'alpha')); fprintf('\\n');",
    "fprintf('%.4f ', std([1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19], 'omitmissing')); fprintf('\\n');",
    "fprintf('%.4f ', var([1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19], 'omitnan')); fprintf('\\n');",
    "fprintf('[%s]\\n', strrep('abc 2 def 22 ghi 222 jkl 2222', '22', '*'));",
    "fprintf('[%s]\\n', sprintf(' %3$s %2$s %1$s', 'X', 'Y', 'Z'));",
    "[p, n, e] = fileparts(\"/home/jsmith/.cshrc\"); fprintf('[%s][%s][%s]\\n', p, n, e);",
    "B = sort([\"Santos\",\"Burns\"; \"Jones\",\"Morita\"; \"Petrov\",\"Adams\"]); fprintf('%s ', B); fprintf('\\n');",
    "B = sort([\"Santos\",\"Burns\"; \"Jones\",\"Morita\"; \"Petrov\",\"Adams\"], 2); fprintf('%s ', B); fprintf('\\n');",
    "k = strfind('abc', 'x'); fprintf('%d %d\\n', size(k));",
    "T = cell2struct({1; 2}, [\"x\" \"y\"]); fprintf('%d %d\\n', T.x, T.y);",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    "0 0 4 1",
    "1 0 0 1 0 0",
    "1 3 5 7 1 2 3 1 | 1 1",
    "5 8 NaN",
    "1 1",
    "1 1 1 1 1 1",
    "0.0000 0.2440 NaN 2.2203",
    "0.0000 0.0595 NaN 4.9298",
    "[abc 2 def * ghi ** jkl ***]",
    "[ Z Y X]",
    "[/home/jsmith][][.cshrc]",
    // (each column sorted, then along the rows: the pages' B, column by column)
    "Jones Petrov Santos Adams Burns Morita",
    "Burns Jones Adams Santos Morita Petrov",
    "0 0",
    "1 2",
  ]);
});

test("numbers: classes kept, branch cuts, transforms, diagonals, 'like' prototypes", () => {
  const out = run([
    "m = median(int8(1:4)); fprintf('%s %d\\n', class(m), m);",
    "p = primes(uint16(12)); fprintf('%s ', class(p)); fprintf('%d ', p); fprintf('\\n');",
    "c = nchoosek(uint16([10 20 30]), 2); fprintf('%s %d\\n', class(c), c(3, 2));",
    "y = atanh([2 -3 1+2i]); fprintf('%.4f %.4f %.4f %.4f\\n', real(y(1)), imag(y(1)), real(y(2)), imag(y(2)));",
    "fprintf('%.4f ', real([asin(2) acos(2) acos(-2)]), imag([asin(2) acos(2) acos(-2)])); fprintf('\\n');",
    "x = ifft(fft([1 2 3 4 5])); fprintf('%d\\n', isreal(x));",
    "X = ifft2([3+1e-15i 5; 5 3], 'symmetric'); fprintf('%d %g %g %g %g\\n', isreal(X), X);",
    "A = full(spdiags([1 -2 1], -1:1, 4, 4)); fprintf('%g ', A); fprintf('\\n');",
    "x = [1 0; 0 0] \\ [1; 1]; fprintf('%g ', x); fprintf('\\n');",
    "h = histc([1; 2; 2; 5], 0:2:6); fprintf('%d %d|', size(h)); h = histc([1 2 2 5], 0:2:6); fprintf('%d %d\\n', size(h));",
    "d = eps('like', single(1i)); fprintf('%s %d\\n', class(d), isreal(d));",
    "r = realmax('single'); fprintf('%s %g %g\\n', class(r), double(r), double(flintmax('single')));",
    "fprintf('%d %d %d\\n', issparse(realmax('like', sparse(1))), isreal(zeros(2, 'like', 1i)), isreal(eye(2, 'like', 1i)));",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    "int8 3",
    "uint16 2 3 5 7 11",
    "uint16 30",
    // (atanh's page: atanh(2) = 0.5493 + 1.5708i, atanh(-3) = -0.3466 - 1.5708i)
    "0.5493 1.5708 -0.3466 -1.5708",
    // (Octave's: asin(2) = 1.5708 - 1.3170i, acos(2) = 1.3170i, acos(-2) = 3.1416 - 1.3170i)
    "1.5708 0.0000 3.1416 -1.3170 1.3170 -1.3170",
    "1",
    "1 4 0 0 -1",
    "-2 1 0 0 1 -2 1 0 0 1 -2 1 0 0 1 -2",
    "1 Inf",
    "4 1|1 4",
    "single 0",
    "single 3.40282e+38 1.67772e+07",
    "1 0 0",
  ]);
});

test("transforms page by page, 'symmetric' ignoring the second half, cuts at infinity, warning modes", () => {
  const out = run([
    // (fft2 and ifft2 transform each page apart, as ifft2's page says)
    "A = zeros(2,2,3); A(1,1,1) = 1; A(1,1,2) = 2; A(1,1,3) = 3; fprintf('%g ', fft2(A)); fprintf('\\n');",
    "Y = zeros(2,2,3); Y(1,1,2) = 1i; Y(1,1,3) = -1i; fprintf('%g ', imag(ifft2(Y))); fprintf('\\n');",
    "A = rand(3,4,2,2); B = fft2(A); e = 0; for p = 1:2, for q = 1:2, e = max(e, max(max(abs(B(:,:,p,q) - fft(fft(A(:,:,p,q)).').')))); end, end; " +
      "C = ifft2(B); F = fftn(A); fprintf('%d %d %d %d\\n', e < 1e-12, isreal(C), isreal(ifftn(F)), isequal(F(2,3,2,1), conj(F(3,3,2,1))));",
    // ('symmetric': the second half of the spectrum ignored)
    "Y = [0 1 0 9]; fprintf('%g ', ifft(Y, 'symmetric'), ifft2(Y, 'symmetric'), ifftn(Y, 'symmetric')); fprintf('\\n');",
    "fprintf('%.15g ', ifft2([0 1 0 1+1e-10], 'symmetric')); fprintf('\\n');",
    "Y = fft2(magic(4)); Y(4,4) = 99; fprintf('%d\\n', max(max(abs(ifft2(Y, 'symmetric') - magic(4)))) < 1e-12);",
    "P = ifft2(fft2(magic(3)), 5, 4, 'symmetric'); Q = ifftn(fftn(magic(4)), [2 2], 'symmetric'); fprintf('%d %d %d %d %d\\n', size(P), isreal(P), size(Q, 1), isreal(Q));",
    "clear Y; Y(:,:,1) = [1e-15*1i 0; 1 0]; Y(:,:,2) = [0 1; 0 1]; fprintf('%g ', ifftn(Y, 'symmetric')); fprintf('\\n');",
    // (no overflow or underflow making the symmetry exact)
    "fprintf('%.17g ', fft2(3e307*ones(2)), fftn(3e307*ones(2))); fprintf('%g ', real(fft2([5e-324 0; 0 0]))); fprintf('\\n');",
    // (Octave's values at infinity: the real part stays 0, pi or pi/2)
    "fprintf('%g ', real(acos([Inf -Inf])), imag(acos([Inf -Inf])), real(asin([Inf -Inf])), imag(asin([Inf -Inf]))); fprintf('\\n');",
    "z = acos([Inf 1i]); fprintf('%g %g\\n', real(z(1)), imag(z(1)));",
    "warning('off', 'backtrace'); s = warning('query', 'backtrace'); t = warning('on', 'backtrace'); warning(t); u = warning('query', 'backtrace'); " +
      "v = warning('query', 'verbose'); fprintf('%s %s %s %s %s\\n', s.state, t.state, u.state, v.identifier, v.state);",
    "try, warning('on', 'verbose'), catch e, disp(e.message), end",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "1 1 1 1 2 2 2 2 3 3 3 3",
    "0 0 0 0 0.25 0.25 0.25 0.25 -0.25 -0.25 -0.25 -0.25",
    "1 1 1 1",
    "0.5 0 -0.5 0 0.5 0 -0.5 0 0.5 0 -0.5 0",
    "0.5 0 -0.5 0",
    "1",
    "5 4 1 2 1",
    "0.375 -0.125 -0.125 -0.125 -0.125 -0.125 0.375 -0.125",
    "1.1999999999999999e+308 0 0 0 1.1999999999999999e+308 0 0 0 4.94066e-324 4.94066e-324 4.94066e-324 4.94066e-324",
    "0 3.14159 Inf -Inf 1.5708 -1.5708 -Inf Inf",
    "0 Inf",
    "off off off verbose off",
    "warning: the \"verbose\" display mode is not supported in Sagebrush.",
  ]);
});

test("files, warnings, errors and comma-separated lists", () => {
  const out = run([
    "fid = fopen('out.txt', 'w'); n = fprintf(fid, '%5d %5d %5d %5d\\n', magic(4)); fclose(fid); fprintf('%d %d %d\\n', fid > 2, n, isfile('out.txt'));",
    "type out.txt",
    "[fid, msg] = fopen('nope.txt'); fprintf('%d [%s]\\n', fid, msg);",
    "fprintf('%d ', isfile([\"out.txt\" \"nope.txt\"])); fprintf('\\n');",
    "s = warning('off', 'MATLAB:singularMatrix'); x = [1 2; 2 4] \\ [1; 2]; warning(s); [msg, id] = lastwarn; fprintf('[%s] [%s] [%s]\\n', s.state, id, msg);",
    "warning('off'); warning",
    "warning('on'); warning('off', 'MATLAB:singularMatrix'); warning",
    "warning('on');",
    "try, surf, catch err, fprintf('%s|%s\\n', err.message, err.identifier), end",
    "S.a = []; S(2).a = []; S(3).a = []; [S.a] = deal(10, 20, 30); fprintf('%d ', S.a); fprintf('\\n');",
    "[S(2:3).a] = deal(7, 8); fprintf('%d ', S.a); fprintf('\\n');",
    "c = {1, [2 3]};",
    "c{:}",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    "1 96 1",
    "   16     5     9     4",
    "    2    11     7    14",
    "    3    10     6    15",
    "   13     8    12     1",
    "-1 [No such file or directory]",
    "1 0",
    // (the warning was off: lastwarn still has it, as lastwarn's page shows a disabled warning's)
    "[on] [MATLAB:singularMatrix] [Matrix is singular to working precision.]",
    'All warnings have the state "off".',
    'The default warning state is "on". Warnings not set to the default are',
    "State  Warning Identifier",
    "    off  MATLAB:singularMatrix",
    "Not enough input arguments.|MATLAB:narginchk:notEnoughInputs",
    "10 20 30",
    "10 7 8",
    // (c{:} alone: each element as ans, as MATLAB shows idx{:})
    "ans =",
    "     1",
    "ans =",
    "     2     3",
  ]);
});

test("display: struct fields since R2021b, cells of strings, empties, and the documentation's layout", () => {
  const out = run([
    "s.x = linspace(0, 1, 11); s.m = {'Jan', 'Feb', 'Mar'}; s.d = linspace(0, 2*pi);",
    "s",
    "k = zeros(1, 0)",
    "c = zeros(0, 1)",
    "T = {\"highs\", 1; \"lows\", 2}",
  ].join("\n") + "\n");
  const l = lines(out).map((x) => x.trim());
  assert.ok(l.includes("x: [0 0.1000 0.2000 0.3000 0.4000 0.5000 0.6000 0.7000 0.8000 0.9000 1]"), l.join("\n"));
  assert.ok(l.includes("m: {'Jan'  'Feb'  'Mar'}"), l.join("\n"));
  assert.ok(l.some((x) => /^d: \[0 0\.0635 0\.1269 .* … \]$/.test(x)), l.join("\n"));
  assert.ok(l.includes("1×0 empty double row vector") && l.includes("0×1 empty double column vector"), l.join("\n"));
  assert.ok(l.includes('{["highs"]}    {[1]}') && l.includes('{["lows" ]}    {[2]}'), l.join("\n"));
  // (the documentation's layout: warnings in line with the output, a long field and a wide cell whole)
  const doc = lines(run([
    "x = [1 2; 2 4] \\ [1; 2];",
    "s.d = linspace(0, 2*pi)",
    "c = {'accidents.mat', 'airlineResults.mat', 'census.mat', 'earth.mat'}",
  ].join("\n") + "\n", { SAGEBRUSH_MATLAB_DISPLAY: "doc" }));
  assert.equal(doc[0], "Warning: Matrix is singular to working precision.");
  assert.ok(doc.some((x) => x.trim().startsWith("d: [0 0.0635 0.1269") && x.trim().endsWith(" 6.2832]")), doc.join("\n"));
  assert.ok(doc.some((x) => x.includes("{'accidents.mat'}") && x.includes("{'earth.mat'}")), doc.join("\n"));
});

test("[S(I,J).f] = ...: the comma-separated count admitted from the subscripts, before positions or outputs", () => {
  const t0 = Date.now();
  const out = run([
    "S.a = 0; I = [1 1]; [S(I,I).a] = deal(5); fprintf('%d %d\\n', S.a, numel(S));",
    "T = struct('a', {1, 2, 3}); [T([3 1]).a] = deal(30, 10); fprintf('%d ', T.a); fprintf('\\n');",
    // (repeated subscripts into a scalar struct: 400^2 and 10^10 outputs, refused at once)
    "S.a = 0; I = ones(1, 400); try, [S(I,I).a] = deal(1); catch e, disp(e.message), end",
    "I = ones(1, 1e5); try, [S(I,I).a] = deal(1); catch e, disp(e.message), end",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    "5 1",
    "10 2 30",
    "[S(...).f] = ... with 160000 comma-separated outputs is beyond Sagebrush's limit of 100000.",
    "[S(...).f] = ... with 10000000000 comma-separated outputs is beyond Sagebrush's limit of 100000.",
  ]);
  assert.ok(Date.now() - t0 < 30000, "the refusals are immediate");
});

test("fft2, ifft2, fftn and ifftn refuse a transform size that is not a positive integer (CORR-0A8-1)", () => {
  const out = lines(run([
    ...["fft2(ones(2),-1,2)", "ifft2(ones(2),2,-1)", "fftn(ones(2),[-1 2])", "ifftn(ones(2),[2 -1])", "fft2(ones(2),1.5,2)", "fftn(ones(2),[0 2])",
      "fft2(ones(2),Inf,2)", "fftn(ones(2),[2 -Inf])", "ifft2(ones(2),NaN,2)"]
      .map((c) => `try, x = ${c}; disp('ran'), catch e, disp(e.message), end`),
    "disp(mat2str(size(fft2(ones(2), 3, 1))))",
    // (the sizes are checked before X is made dense: a large sparse X is refused at once)
    "S = sparse(100000, 100000); S(1, 1) = 1; try, x = fft2(S, -1, 2); disp('ran'), catch e, disp(e.message), end",
    "try, x = fft2(S, struct(), 2); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifftn(S, {2 2}, 'symmetric'); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifft2(S, \"bogus\", 2); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifft2(S, 2, 2, 'bogus'); disp('ran'), catch e, disp(e.message), end",
    "try, x = fft2(S, 'a', 2); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifft2(S, 2, 2, 3); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifftn(S, [2 2], 3, 'symmetric'); disp('ran'), catch e, disp(e.message), end",
    "try, x = fft2(S, 2, 2, 3); disp('ran'), catch e, disp(e.message), end",
    "try, x = fftn(S, [2 2], 3); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifft2(S, 'symmetric', 2); disp('ran'), catch e, disp(e.message), end",
    "try, x = fft2(S, [2 2], [2 2]); disp('ran'), catch e, disp(e.message), end",
    "try, x = ifft2(S, 2, 'symmetric'); disp('ran'), catch e, disp(e.message), end",
    "try, x = fft2(S, 2); disp('ran'), catch e, disp(e.message), end",
    // (and as the full functions do: the flag only last, known flags only)
    "disp(mat2str(size(ifft2(ones(2), 'symmetric')))); disp(mat2str(size(ifftn(ones(2), [2 3], 'nonsymmetric'))))",
    "try, x = ifft2(ones(2), 'bogus'); disp('ran'), catch e, disp(e.message), end",
  ].join("\n")));
  assert.deepEqual(out, [
    "Invalid number of FFT data points (-1) specified.", "Invalid number of FFT data points (-1) specified.",
    "Invalid number of FFT data points (-1) specified.", "Invalid number of FFT data points (-1) specified.",
    "Invalid number of FFT data points (1.5) specified.", "Invalid number of FFT data points (0) specified.",
    "Invalid number of FFT data points (Inf) specified.", "Invalid number of FFT data points (-Inf) specified.",
    "Invalid number of FFT data points (NaN) specified.",
    "[3 1]",
    "Invalid number of FFT data points (-1) specified.",
    "Expected a numeric value, not struct.",
    "Expected a numeric value, not cell.",
    "Invalid number of FFT data points: a text size is not supported.",
    "ifft2: the option 'bogus' is not supported.",
    "Invalid number of FFT data points: a text size is not supported.",
    "Too many input arguments.", "Too many input arguments.",
    "Too many input arguments.", "Too many input arguments.",
    "Invalid number of FFT data points: a text size is not supported.",
    "fft2(X, m, n): m and n must be scalars.",
    "Not enough input arguments.", "Not enough input arguments.",
    "[2 2]", "[2 3]",
    "ifft2: the option 'bogus' is not supported.",
  ]);
});

test("errors that leaked from the implementation: the documented forms, or MATLAB's errors and explicit refusals", () => {
  const out = run([
    "X = [1 2.5 7 10]; Y = [5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8];",
    "fprintf('%.4f ', trapz(X, Y, 2)); fprintf('|%g %g %g\\n', trapz([1 2 3]), trapz(0.5, [1 2 3]), trapz([1 2 3]', 1));",
    "z = log10([0 1i]); fprintf('%g %g %.4f\\n', real(z(1)), imag(z(1)), imag(z(2)));",
    "[m, s] = regexp('bat cat coat', 'c[aeiou]+t', 'match', 'split', 'forceCellOutput'); fprintf('%s %d %d\\n', class(m), numel(m{1}), numel(s{1}));",
    "t = regexp('01/11 02/20', '(?<m>\\d+)/(?<d>\\d+)', 'names'); fprintf('%d %d %s\\n', size(t), t(2).d);",
    "fprintf('%d\\n', numel(regexp(sprintf('abc\\n de'), '.*', 'match', 'once')));",
    "fprintf('%d\\n', numel(regexp('abc', 'x*', 'match')));",
    "try, regexp('a', 'a', 'bogus'), catch e, disp(e.message), end",
    "try, intmax('int8', 'like', 1), catch e, disp(e.message), end",
    "try, foo = sortrows([3 1; 1 2], 1, 'descend', 'x'); catch e, disp(e.message), end",
    "try, isstrprop(), catch e, disp(e.message), end",
    "b = bar([1 2 3], [2 3 6; 11 23 26]); fprintf('%d %d\\n', numel(b), numel(b(1).YData));",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    // (trapz's page: 82.8000, 85.7250, 82.1250)
    "82.8000 85.7250 82.1250 |4 2 4",
    "-Inf 0 0.6822",
    "cell 2 3",
    "1 2 20",
    "7",
    // (zero-length matches are left out, as regexp's page says of the default 'noemptymatch')
    "0",
    "regexp: the option 'bogus' is not supported in Sagebrush.",
    "intmax: specify the name of an integer class, or \"like\", p.",
    "sortrows with 4 inputs is not supported in Sagebrush (it takes at most 3 here).",
    "Not enough input arguments.",
    // (bar's page: x = [1 2 3] with a 2-by-3 vals is two series of three bars)
    "2 3",
  ]);
});

test("more outputs and string arrays: log2, mode, polyfit, deal into cells, strjoin, strcat, fileparts, cellfun", () => {
  const out = run([
    // (log2's page: [F,E] = log2([1 pi -3 eps realmax realmin]); zeros, Inf and NaN as it says)
    "[F, E] = log2([1 pi -3 eps realmax realmin 0 Inf NaN]); fprintf('%.4f ', F); fprintf('| '); fprintf('%d ', E); fprintf('\\n');",
    "try, [F, E] = log2(1i), catch e, disp(e.message), end",
    // (mode's page: [M,F] = mode([3 3 1 4; 0 0 1 1; 0 1 2 4]); NaN ignored, the class kept)
    "[M, F] = mode([3 3 1 4; 0 0 1 1; 0 1 2 4]); fprintf('%d ', M, F); fprintf('\\n');",
    "[M, F, C] = mode([1 2 2 3 3 NaN NaN NaN]); fprintf('%d %d %d %d %s\\n', M, F, C{1}, class(C));",
    "[M, F, C] = mode(int8([1 1 2 2; 3 3 3 4]), 2); fprintf('%s %d %d %d %d %d\\n', class(M), M, F, numel(C{1}));",
    "v = intmax(like=int16(4)); w = intmin('like', uint8(1)); fprintf('%s %d %s %d\\n', class(v), v, class(w), w);",
    // (complex integers are not represented: refused, not their imaginary parts dropped)
    "try, p = int8([-12 3+2i 2]), catch e, disp(e.message), end",
    "try, t = int16(2) * 1i, catch e, disp(e.message), end",
    // (polyfit's page: Normalize=true, then polyval(coeffsNorm, x, [], centerScale))
    "x = 1750:25:2000; y = 1e6*[791 856 978 1050 1262 1544 1650 2532 6122 8170 11560];",
    "[cn, ~, cs] = polyfit(x, y, 5, Normalize=true); yf = polyval(cn, x, [], cs); fprintf('%.4f %.4f %.4e %.4e\\n', cs, cn(1), max(abs(yf - y)));",
    "[p0, ~, cs0] = polyfit(1:5, [1 4 9 16 25], 2, Normalize=false); fprintf('%.4f %d %d\\n', p0(1), cs0);",
    "try, polyfit(1:3, 1:3, 1, Weights=[1 1 1]), catch e, disp(e.message), end",
    // (deal's page: [C{:}] = deal(A1,A2,A3) and [D{1:3}] = deal(A1,A2,A3))
    "c = {0}; I = ones(1, 1e5); try, [c{I,I}] = deal(1); catch e, disp(e.message), end",
    "c = cell(1, 2); [c{1:3}] = deal(1, 2, 3); fprintf('%d ', size(c), c{:}); fprintf('\\n');",
    "C = cell(1,3); [C{:}] = deal(100, \"foo\", 1:5); D = cell(1,5); [D{1:3}] = deal(100, \"foo\", 1:5); fprintf('%d %s %d %d %d\\n', C{1}, C{2}, numel(C{3}), numel(D{3}), isempty(D{4}));",
    // (strjoin's page: one fewer delimiters than C, as literal text; a string array gives a string)
    "[m, s] = regexp('She sells sea shells by the seashore.', '[Ss]h.', 'match', 'split'); disp(strjoin(s, m));",
    "a = strjoin({'a','b','c'}, {',',' '}); b = strjoin([\"x\",\"y\"], '-'); fprintf('%s %s %s\\n', a, class(b), b);",
    // (strcat's page: string arrays element by element; a character vector's trailing whitespace removed)
    "s = strcat([\"John \",\"Mary \"], [\"Smith\",\"Jones\"]); t = strcat(s, ', M.D.'); u = strcat(\"a \", 'b  ', \"c\"); fprintf('%s|', s, t, u); fprintf('\\n');",
    // (fileparts's page: a 2-by-2 string array)
    "[p, n, e] = fileparts([\"H:/user1/matlab/file1.txt\", \"H:/user2/matlab/file2.txt\"; \"H:/user3/matlab/file3.txt\", \"H:/user4/matlab/file4.txt\"]); fprintf('%s %d %d %s %s\\n', class(p), size(n), p(2,1), e(1,2));",
    // (cellfun's page: a string array's elements as character vectors)
    "B = cellfun(@(x) x(1:3), [\"Saturday\", \"Sunday\"], 'UniformOutput', false); fprintf('%s %s %s\\n', class(B), B{:});",
  ].join("\n") + "\n");
  assert.deepEqual(lines(out), [
    "0.5000 0.7854 -0.7500 0.5000 1.0000 0.5000 0.0000 Inf NaN | 1 2 2 -51 1024 -1021 0 0 0",
    "log2: the two-output syntax does not accept complex input.",
    "0 0 1 4 2 1 2 2",
    "2 2 2 3 cell",
    "int8 1 3 2 3 2",
    "int16 32767 uint8 0",
    "Complex int8 values are not supported in Sagebrush.",
    "Complex int16 values are not supported in Sagebrush.",
    // (numpy's least-squares fit of the normalized x gives the same coefficients and residual)
    "1875.0000 82.9156 -5.9431e+08 6.9883e+08",
    "1.0000 0 1",
    "polyfit: the option Weights is not supported in Sagebrush.",
    "[C{...}] = ... with 10000000000 comma-separated outputs is beyond Sagebrush's limit of 100000.",
    "1 3 1 2 3",
    "100 foo 5 5 1",
    "She sells sea shells by the seashore.",
    "a,b c string x-y",
    "John Smith|Mary Jones|John Smith, M.D.|Mary Jones, M.D.|a bc|",
    "string 2 2 H:/user3/matlab .txt",
    "cell Sat Sun",
  ]);
});

test("format rat in the documentation's layout: no size in the heading, as beta's, log2's and rat's pages show", () => {
  const out = run("format rat\n[F, E] = log2([1 pi -3])\nformat short\nY = [1 2 3]\n", { SAGEBRUSH_MATLAB_DISPLAY: "doc" });
  assert.deepEqual(lines(out).map((x) => x.trim()), ["F =", "1/2          355/452         -3/4", "E =", "1              2              2", "Y = 1×3", "1     2     3"]);
});

test("mode keeps a logical class in M and C; intmax/intmin 'like' a 64-bit integer refuse a limit Sagebrush can't hold exactly (CORR-D252-1, CORR-D252-2)", () => {
  const out = lines(run([
    "[m, f, c] = mode(logical([1 0 1 0])); fprintf('%s %s %s %s %d\\n', class(m), class(c{1}), class(f), mat2str(c{1}), f);",
    "try, x = intmax('like', uint64(1)); disp('ran'), catch e, disp(e.message), end",
    "try, x = intmax('like', int64(1)); disp('ran'), catch e, disp(e.message), end",
    "fprintf('%s %d %s %d\\n', class(intmin('like', int64(1))), intmin('like', int64(1)) == -2^63, class(intmin('like', uint64(1))), intmin('like', uint64(1)));",
    "fprintf('%d %d\\n', intmax('like', int8(1)), intmin('like', uint16(1)));",
  ].join("\n")));
  assert.deepEqual(out, [
    "logical logical double [false;true] 2",
    "intmax(\"like\", p) for uint64 is not supported: Sagebrush's 64-bit integers are not exact at 18446744073709551615.",
    "intmax(\"like\", p) for int64 is not supported: Sagebrush's 64-bit integers are not exact at 9223372036854775807.",
    "int64 1 uint64 0",
    "127 0",
  ]);
});

test("svd, pinv and rank of an empty matrix: MATLAB's shapes, not an internal error (astra3 batch 1: MCF-02)", () => {
  // svd of an m x n empty matrix has no singular values: s is 0x1; [U,S,V] gives U m x m and V n x n identities and
  // S m x n ("econ": m x 0, 0 x 0, n x 0); pinv is n x m; rank is 0.
  const out = lines(run([
    "fprintf('%s %s\\n', mat2str(size(svd([]))), mat2str(size(svd(zeros(0, 3)))));",
    "[U, S, V] = svd(zeros(2, 0)); fprintf('%s %s %s %s\\n', mat2str(size(U)), mat2str(size(S)), mat2str(size(V)), mat2str(U));",
    "[U, S, V] = svd(zeros(0, 3)); fprintf('%s %s %s %s\\n', mat2str(size(U)), mat2str(size(S)), mat2str(size(V)), mat2str(V));",
    "[U, S, V] = svd(zeros(2, 0), 'econ'); fprintf('%s %s %s\\n', mat2str(size(U)), mat2str(size(S)), mat2str(size(V)));",
    "fprintf('%s %s %d %d\\n', mat2str(size(pinv([]))), mat2str(size(pinv(zeros(0, 3)))), rank([]), rank(zeros(0, 3)));",
  ].join("\n")));
  assert.deepEqual(out, [
    "[0 1] [0 1]",
    "[2 2] [2 0] [0 0] [1 0;0 1]",
    "[0 0] [0 3] [3 3] [1 0 0;0 1 0;0 0 1]",
    "[2 0] [0 0] [0 0]",
    "[0 0] [3 0] 0 0",
  ]);
});


test("NaN and Inf as real MATLAB treats them: svd and pinv give NaN, rank, null and orth refuse (astra3 batch 1: MCF-01; William's MATLAB session, Nov 4)", () => {
  // (before: pinv(NaN) and rank(NaN) were 0, null(NaN) was 1, orth(NaN) empty; svd of a 2x2 with a NaN failed to
  // converge. Real MATLAB, a review evidence folder: svd's values and U, S, V are NaN, S's
  // off-diagonal 0; pinv is NaN of the transposed shape; rank, null and orth refuse with their own identifiers; a
  // NaN or Inf imaginary part counts too)
  const out = lines(run([
    "c = {@() rank(NaN), @() rank([1 2; 3 Inf]), @() rank(complex(0, Inf)), @() null(NaN), @() null([1 NaN; 2 3]), @() orth([NaN 1]), @() orth([1 NaN; 2 3])};",
    "for k = 1:numel(c), try, y = c{k}(); disp('no error'), catch e, fprintf('%s | %s\\n', e.identifier, e.message); end, end",
    "fprintf('%s %s %s %s %s\\n', mat2str(svd(NaN)), mat2str(svd([1 NaN; 2 3])), mat2str(svd([1 Inf; 2 3])), mat2str(svd(NaN(2))), mat2str(svd([1 complex(1, NaN)])));",
    "fprintf('%s %s %s %s\\n', mat2str(pinv(NaN)), mat2str(pinv(Inf)), mat2str(pinv([1 NaN; 2 3])), mat2str(pinv([NaN 1])));",
    "[U, S, V] = svd([1 NaN; 2 3]); fprintf('%s %s %s\\n', mat2str(U), mat2str(S), mat2str(V));",
    "[U, S, V] = svd([1 NaN; 2 3; 4 5]); fprintf('%s %s %s\\n', mat2str(size(U)), mat2str(S), mat2str(size(V)));",
    "[U, S, V] = svd([1 NaN; 2 3; 4 5], 'econ'); fprintf('%s %s %s\\n', mat2str(size(U)), mat2str(S), mat2str(size(V)));",
    "[U, S, V] = svd(NaN); fprintf('%s %s %s %s %s\\n', mat2str(U), mat2str(S), mat2str(V), class(svd(single(NaN))), class(pinv(single([NaN 1]))));",
    // (complex: svd's U, S and V are real NaN; pinv stays complex, NaN + 0i; single stays single: real MATLAB)
    "A = complex([1 NaN; 2 3], [4 5; 6 7]); [U, S, V] = svd(A); P = pinv(A); Q = pinv(single(A));",
    "fprintf('%d %d %d %d %d %d %s %d %s\\n', isreal(U), isreal(S), isreal(V), isreal(P), all(isnan(real(P(:)))), all(imag(P(:)) == 0), class(P), isreal(Q), class(Q));",
    "[U1, S1, V1] = svd(single(A)); fprintf('%d %d %d %s %s %s\\n', isreal(U1), isreal(S1), isreal(V1), class(U1), class(S1), class(V1));",
    // (a non-square complex one: the transposed shape, as for real input; the test review C5)
    "P1 = pinv(complex([NaN 1 2], [0 1 0])); P2 = pinv(single(complex([NaN; 1], [0; 1]))); fprintf('%s %d %s %d %s\\n', mat2str(size(P1)), isreal(P1), mat2str(size(P2)), isreal(P2), class(P2));",
    "fprintf('%g %g %g %g\\n', rank(magic(4)), svd([3 0; 0 4]), pinv(2));",
  ].join("\n")));
  assert.deepEqual(out, [
    ...Array(3).fill("MATLAB:rank:matrixWithNaNInf | Input matrix must not contain NaN or Inf values."),
    ...Array(2).fill("MATLAB:null:matrixWithNaNInf | Input matrix must not contain NaN or Inf values."),
    ...Array(2).fill("MATLAB:orth:matrixWithNaNInf | Input matrix must not contain NaN or Inf values."),
    "NaN [NaN;NaN] [NaN;NaN] [NaN;NaN] NaN",
    "NaN NaN [NaN NaN;NaN NaN] [NaN;NaN]",
    "[NaN NaN;NaN NaN] [NaN 0;0 NaN] [NaN NaN;NaN NaN]",
    "[3 3] [NaN 0;0 NaN;0 0] [2 2]",
    "[3 2] [NaN 0;0 NaN] [2 2]",
    "NaN NaN NaN single single",
    "1 1 1 0 1 1 double 0 single",
    "1 1 1 single single single",
    "[3 1] 0 [1 2] 0 single",
    "3 4 3 0.5",
  ]);
});


test("trapz and cumtrapz of more than two dimensions: NumPy's and SciPy's values; a dimension beyond them gives zeros", () => {
  const out = lines(run([
    "A = reshape((1:24).^2, 2, 3, 4); show = @(name, q) fprintf('%s%s\\n', name, sprintf(' %g', q));",
    "for d = 1:3, show(num2str(d), trapz(A, d)); end",
    "show('X', trapz([0 1 5], A, 2)); show('C', cumtrapz([0 1 5], A, 2));",
    "fprintf('%s %d %d %d %d %d\\n', class(trapz(single(A), 3)), isequal(size(trapz(A)), [1 3 4]), isequal(size(cumtrapz(A, 3)), size(A)), trapz(0.25, ones(1, 1, 5)), any(trapz(A, 4), 'all'), any(cumtrapz(A, 5), 'all'));",
    "try, trapz([1 2], A, 2), catch e, disp(e.message), end",
  ].join("\n")));
  assert.deepEqual(out, [
    "1 2.5 12.5 30.5 56.5 90.5 132.5 182.5 240.5 306.5 380.5 462.5 552.5",
    "2 22 36 166 204 454 516 886 972",
    "3 399 462 531 606 687 774",
    "X 73 114 469 570 1225 1386 2341 2562",
    "C 0 0 5 10 73 114 0 0 65 82 469 570 0 0 197 226 1225 1386 0 0 401 442 2341 2562",
    "single 1 1 1 0 0",
    "Point spacing must be a scalar specifying uniform spacing or a vector of x-coordinates with length equal to the size of Y along the integration dimension.",
  ]);
});

test("rref, nextpow2, cumtrapz, unwrap, deg2rad, rad2deg, cart2pol and pol2cart: the pages' forms, Octave 11.1's values (astra3 batch 1: missing functions)", () => {
  const out = lines(run([
    "[R, p] = rref([1 2 1; 2 4 0; 3 6 1]); fprintf('%s %s\\n', mat2str(R), mat2str(p));",
    "fprintf('%s %s\\n', mat2str(rref([1 2 3; 4 5 6; 7 8 10])), mat2str(rref([1 1e-20; 1e-20 1e-40], 1e-30)));",
    "[R, p] = rref(zeros(2)); fprintf('%s %s %s\\n', mat2str(R), mat2str(size(p)), class(rref(single([2 4]))));",
    "fprintf('%s %s %s %d\\n', mat2str(nextpow2([0 1 2 3 4 5 0.3 -5 Inf NaN 1024 1025])), class(nextpow2(int8(5))), class(nextpow2(single(5))), nextpow2(uint8(200)));",
    "fprintf('%s %s %s\\n', mat2str(cumtrapz([1 2 3 4])), mat2str(cumtrapz([1; 2; 3])), mat2str(cumtrapz([0 1 3], [1 2 3])));",
    "fprintf('%s %s %s %s\\n', mat2str(cumtrapz(0.5, [1 2 3])), mat2str(cumtrapz([1 2; 3 4])), mat2str(cumtrapz([1 2; 3 4], 2)), mat2str(size(cumtrapz([]))));",
    "fprintf('%s %s %s\\n', mat2str(unwrap([0 3.5 7]), 6), mat2str(unwrap([0 pi 0]), 6), mat2str(unwrap([0 -pi 0]), 6));",
    "fprintf('%s %s %s\\n', mat2str(unwrap([0 4 8], 2), 6), mat2str(unwrap([0 4; 0 4], [], 2), 6), mat2str(unwrap([0 NaN 7]), 6));",
    "fprintf('%g %g %s %s\\n', deg2rad(180), rad2deg(pi/2), class(deg2rad(single(90))), class(rad2deg(single(1))));",
    "[t, r] = cart2pol([1 0 -1], [0 1 0]); [t3, r3, z3] = cart2pol(1, 1, 5); fprintf('%s %s %.4f %.4f %d\\n', mat2str(t, 5), mat2str(r), t3, r3, z3);",
    "[x, y] = pol2cart(pi/2, 2); [x2, y2, z2] = pol2cart([0 pi], [1 2], [3 4]); fprintf('%.4g %g %s %s\\n', x, y, mat2str(x2), mat2str(z2));",
    "try, deg2rad(int8(90)), catch e, disp(e.message), end",
    "try, cart2pol([1 1; 0 2]), catch e, disp(e.message), end",
  ].join("\n")));
  assert.deepEqual(out, [
    "[1 2 0;0 0 1;0 0 0] [1 3]",
    "[1 0 0;0 1 0;0 0 1] [1 1e-20;0 0]",
    "[0 0;0 0] [1 0] single",
    "[0 0 1 2 2 3 -1 3 Inf NaN 10 11] int8 single 8",
    "[0 1.5 4 7.5] [0;1.5;4] [0 1.5 6.5]",
    "[0 0.75 2] [0 0;2 3] [0 1.5;0 3.5] [0 0]",
    "[0 -2.78319 -5.56637] [0 3.14159 0] [0 -3.14159 0]",
    "[0 -2.28319 -4.56637] [0 -2.28319;0 -2.28319] [0 NaN 0.716815]",
    "3.14159 90 single single",
    "[0 1.5708 3.1416] [1 1 1] 0.7854 1.4142 5",
    "1.225e-16 2 [1 -2] [3 4]",
    "deg2rad: the input must be double or single, not int8.",
    "Not enough input arguments.",
  ]);
});

test("each of the eight runs as the first call of a fresh session (their lazy stubs, grader S1 on #650); nextpow2's up-correction, unwrap's tolerance, rref's row swap and three refusals (R4, R17, R18, R26, R3, R16, R21)", () => {
  const first: [string, string][] = [
    ["disp(mat2str(rref([0 1; 1 0])))", "[1 0;0 1]"],
    ["disp(nextpow2(5))", "3"],
    ["disp(mat2str(cumtrapz([1 2 3])))", "[0 1.5 4]"],
    ["disp(mat2str(unwrap([0 4 8]), 6))", "[0 -2.28319 -4.56637]"],
    ["fprintf('%g\\n', deg2rad(180))", "3.14159"],
    ["disp(rad2deg(pi))", "180"],
    ["[t, r] = cart2pol(0, 1); disp(r)", "1"],
    ["[x, y] = pol2cart(0, 2); disp(x)", "2"],
  ];
  for (const [code, want] of first) assert.deepEqual(lines(run(code)).map((x) => x.trim()), [want], code);
  const out = lines(run([
    // (log2(1024 * (1 + eps)) rounds to exactly 10: the exact correction must still give 11)
    "fprintf('%d %d\\n', nextpow2(1024*(1+eps)), log2(1024*(1+eps)) == 10);",
    "fprintf('%s %s\\n', mat2str(unwrap([0 4 8], 5)), mat2str(unwrap([0 3], 2)));",
    "disp(mat2str(rref([0 1; 1 0])));",
    "try, rad2deg(int8(1)), catch e, disp(e.message), end",
    "try, cumtrapz([1 2], [1 2 3]), catch e, disp(e.message), end",
    "try, unwrap([1i 2]), catch e, disp(e.message), end",
  ].join("\n")));
  assert.deepEqual(out, [
    "11 1",
    "[0 4 8] [0 3]",
    "[1 0;0 1]",
    "rad2deg: the input must be double or single, not int8.",
    "Point spacing must be a scalar specifying uniform spacing or a vector of x-coordinates with length equal to the size of Y along the integration dimension.",
    "unwrap: the angles must be real.",
  ]);
});

test("cart2pol and pol2cart's z output is a value of its own: changing it, or the input z, leaves the other unchanged (astra CART650-Z-ALIAS)", () => {
  const out = lines(run([
    "z = [1 2; 3 4]; [t, r, q] = cart2pol(1, 2, z); q(1) = 99; fprintf('%g %g\\n', z(1), q(1));",
    "z = [1 2; 3 4]; [t, r, q] = cart2pol(1, 2, z); z(1) = 99; fprintf('%g %g\\n', z(1), q(1));",
    "z = [1 2; 3 4]; [x, y, q] = pol2cart(1, 2, z); q(1) = 99; fprintf('%g %g\\n', z(1), q(1));",
    "z = [1 2; 3 4]; [x, y, q] = pol2cart(1, 2, z); z(1) = 99; fprintf('%g %g\\n', z(1), q(1));",
  ].join("\n")));
  assert.deepEqual(out, ["1 99", "99 1", "1 99", "99 1"]);
});

test("tril, triu, diag and sortrows refuse a 3-D array: 'Arguments must be 2-D.' (grader's C9 on #646)", () => {
  const out = lines(run([
    "c = {@() tril(ones(2, 2, 2)), @() triu(ones(2, 2, 2)), @() diag(ones(2, 2, 2)), @() sortrows(ones(2, 2, 2))};",
    "for k = 1:numel(c), try, y = c{k}(); disp('no error'), catch e, disp(e.message); end, end",
  ].join("\n")));
  assert.deepEqual(out, Array(4).fill("Arguments must be 2-D."));
});

test("tril, triu, diag and sortrows keep every class; real, imag and conj keep integers and single; sortrows([]) is [] (astra3 batch 1: MCF-03, MCF-04)", () => {
  // The pages list single, the integers, logical and char among each function's input types; Octave 11.1 keeps
  // the class in all of these (real, imag and conj give double for logical and char).
  const out = lines(run([
    "xs = {single([1 2;3 4]), int8([1 2;3 4]), uint16([1 2;3 4]), true(2), 'ab'};",
    "fs = {'tril','triu','diag','sortrows','real','imag','conj'};",
    "for i = 1:numel(fs), s = fs{i}; for j = 1:4, s = [s ' ' class(feval(fs{i}, xs{j}))]; end, if i <= 4, s = [s ' ' class(feval(fs{i}, xs{5}))]; end, disp(s), end",
    "disp(class(real(true))), disp(class(imag('a'))), disp(class(conj(true)))",
    "y = imag(int8([1 -2])); fprintf('%s %d %d\\n', class(y), y);",
    "t = tril(int8([1 2; 3 4]), -1); fprintf('%s %s\\n', class(t), mat2str(t));",
    "d = diag(true(1, 2)); fprintf('%s %s\\n', class(d), mat2str(d));",
    "[b, i] = sortrows([]); fprintf('%s %s %s\\n', mat2str(size(b)), mat2str(size(i)), class(b));",
    "[b, i] = sortrows(int8([3 1; 1 2; 2 0])); fprintf('%s %s %s\\n', class(b), mat2str(b), mat2str(i'));",
  ].join("\n")));
  assert.deepEqual(out, [
    "tril single int8 uint16 logical char",
    "triu single int8 uint16 logical char",
    "diag single int8 uint16 logical char",
    "sortrows single int8 uint16 logical char",
    "real single int8 uint16 double",
    "imag single int8 uint16 double",
    "conj single int8 uint16 double",
    "double", "double", "double",
    "int8 0 0",
    "int8 [0 0;3 0]",
    "logical [true false;false true]",
    "[0 0] [0 1] double",
    "int8 [1 2;2 0;3 1] [2 3 1]",
  ]);
});

// Oracle pins: MATLAB R2026b Update 1 (26.2.0.3433840), 2026-11-05.
// MathWorks cat and Empty Arrays pages: compatible empty arrays retain the
// concatenated dimension; mixed empty/nonempty arrays omit the empty inputs.
// https://www.mathworks.com/help/matlab/ref/double.cat.html
// https://www.mathworks.com/help/matlab/math/empty-arrays.html
test("compatible empty numeric concatenations retain their dimensions and class", () => {
  const out = run([
    "A = zeros(0,5); disp(mat2str(size([A A]))); disp(mat2str(size([A; A])));",
    "disp(mat2str(size(cat(2,zeros(0,1),zeros(0,2)))));",
    "disp(mat2str(size(cat(1,zeros(1,0),zeros(2,0)))));",
    "disp(mat2str(size(cat(3,zeros(0,2),zeros(0,2)))));",
    "disp(mat2str(size(cat(4,zeros(2,0,3),zeros(2,0,3)))));",
    "A = cat(2,single(zeros(0,1)),zeros(0,2)); disp(class(A)); disp(mat2str(size(A)));",
    "A = cat(1,int8(zeros(1,0)),int8(zeros(2,0))); disp(class(A)); disp(mat2str(size(A)));",
    "A = cat(2,false(0,1),false(0,2)); disp(class(A)); disp(mat2str(size(A)));",
    "disp(mat2str([zeros(0,3) 7])); disp(mat2str([8; zeros(4,0)]));",
    "disp(mat2str(size(cat(1,[],zeros(0,2)))));",
    "A = cat(2,cell(0,1),cell(0,2)); disp(class(A)); disp(mat2str(size(A)));",
    "try, A = cat(1,zeros(0,1),zeros(0,2)); catch e, disp(e.identifier); end;",
    "try, A = cat(2,zeros(1,0),zeros(2,0)); catch e, disp(e.identifier); end;",
    "disp(mat2str(size(cat(3,[],[])))); disp(mat2str(size(cat(2,[],[]))));",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "[0 10]", "[0 5]", "[0 3]", "[3 0]", "[0 2 2]", "[2 0 3 2]",
    "single", "[0 3]", "int8", "[3 0]", "logical", "[0 3]", "7", "8", "[0 2]", "cell", "[0 3]", "MATLAB:catenate:dimensionMismatch", "MATLAB:catenate:dimensionMismatch", "[0 0 2]", "[0 0]",
  ]);
});

// Oracle pins: MATLAB R2026b Update 1 (26.2.0.3433840), 2026-11-05.
// MathWorks chol: two outputs return a failed pivot plus the completed leading
// factor, and each triangle option reads only that half of the input matrix.
// https://www.mathworks.com/help/matlab/ref/chol.html
test("chol returns status and partial factors, and respects its triangle", () => {
  const out = run([
    "[R,p] = chol(0); disp(mat2str(size(R))); disp(p);",
    "[R,p] = chol([4 0;0 -1]); disp(mat2str(R)); disp(p);",
    "[R,p] = chol([4 2 0;2 2 0;0 0 0]); disp(mat2str(R)); disp(p);",
    "[L,p] = chol([4 0;0 -1],'lower'); disp(mat2str(L)); disp(p);",
    "[R,p] = chol([1 0;9 1]); disp(mat2str(R)); disp(p);",
    "[L,p] = chol([1 9;0 1],'lower'); disp(mat2str(L)); disp(p);",
    "[R,p] = chol([1 0;9 1],'upper'); disp(mat2str(R)); disp(p);",
    "disp(mat2str(chol([1 0;9 1]))); disp(mat2str(chol([1 9;0 1],'lower')));",
    "[L,p] = chol(single([4 1;1 2]),'lower'); disp(class(L)); disp(class(p)); disp(p); disp(norm(L*L'-single([4 1;1 2]),'fro') < 1e-6);",
    "[R,p] = chol([]); disp(mat2str(size(R))); disp(p);",
    "[R,p] = chol(single(zeros(0))); disp(class(R)); disp(class(p));",
    "A = eye(48); [R,p] = chol(A); disp(p); disp(norm(R-A,'fro'));",
    "A(48,48) = -1; [R,p] = chol(A); disp(p); disp(mat2str(size(R))); disp(norm(R-eye(47),'fro'));",
    "try, R = chol(0); catch, disp('positive-definite error'); end;",
    "try, [R,p] = chol(ones(2,3)); catch, disp('square error'); end;",
    "try, [R,p] = chol(1,'sideways'); catch, disp('triangle error'); end;",
  ].join("\n"));
  assert.deepEqual(lines(out).map((s) => s.trim()), [
    "[0 0]", "1", "2", "2", "[2 1;0 1]", "3", "2", "2",
    "[1 0;0 1]", "0", "[1 0;0 1]", "0", "[1 0;0 1]", "0",
    "[1 0;0 1]", "[1 0;0 1]", "single", "double", "0", "1",
    "[0 0]", "0", "single", "double", "0", "0", "48", "[47 47]", "0", "positive-definite error", "square error", "triangle error",
  ]);
});

test("NumPy cholesky still raises for an indefinite matrix", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", [
    "import numpy as np",
    "print(np.linalg.cholesky([[4.,2.],[2.,2.]]).tolist())",
    "try: np.linalg.cholesky([[4.,0.],[0.,-1.]])",
    "except np.linalg.LinAlgError: print('positive-definite error')",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(lines(out), ["[[2.0, 0.0], [1.0, 1.0]]", "positive-definite error"]);
});

// MATLAB R2026b Update 1 (26.2.0.3433840), November 5: single fft([]),
// min(single([]),[],1), and max(int8([]),[],1) keep their input classes.
test("empty FFT and extrema retain value classes and double index outputs", () => {
  const out = run([
    "A = fft(single([])); disp(class(A)); disp(mat2str(size(A)));",
    "A = fft(single(ones(2)),0,2); disp(class(A)); disp(mat2str(size(A)));",
    "A = ifft(single([])); disp(class(A)); disp(mat2str(size(A)));",
    "[v,i] = min(single([]),[],1); disp(class(v)); disp(class(i)); disp(mat2str(size(v)));",
    "[v,i] = max(int8([]),[],1); disp(class(v)); disp(class(i)); disp(mat2str(size(v)));",
    "v = min(single([])); disp(class(v)); v = max(int8([])); disp(class(v));",
    "[v,i] = min(single(zeros(0,3)),[],1); disp(class(v)); disp(class(i)); disp(mat2str(size(v)));",
    "[v,i] = max(false(2,0),[],2); disp(class(v)); disp(class(i)); disp(mat2str(size(v)));",
    "disp(class(fft([]))); disp(class(min([]))); disp(class(max([])));",
  ].join("\n"));
  assert.deepEqual(lines(out), [
    "single", "[0 0]", "single", "[2 0]", "single", "[0 0]",
    "single", "double", "[0 0]", "int8", "double", "[0 0]", "single", "int8",
    "single", "double", "[0 3]", "logical", "double", "[2 0]", "double", "double", "double",
  ]);
});

// Real MATLAB R2026b Update 1, frozen run o6: nonzeros(sparse(true))
// returns a full logical column, rather than converting its values to double.
test("nonzeros retains sparse logical values in a full independent column", () => {
  const out = run([
    "S = sparse([true false;false true]); v = nonzeros(S); disp(class(v)); disp(mat2str(size(v))); disp(mat2str(double(v))); disp(issparse(v));",
    "v(1) = false; disp(nnz(S));",
    "v = nonzeros(sparse(true)); disp(class(v)); disp(mat2str(double(v)));",
    "v = nonzeros(sparse([0 2;3 0])); disp(class(v)); disp(mat2str(v));",
    "v = nonzeros([true false true]); disp(class(v)); disp(mat2str(double(v)));",
  ].join("\n"));
  assert.deepEqual(lines(out).map((s) => s.trim()), [
    "logical", "[2 1]", "[1;1]", "0", "2", "logical", "1", "double", "[3;2]", "logical", "[1;1]",
  ]);
});

// Output-class pins from MATLAB R2026b Update 1 (26.2.0.3433840), run o6.
// Only single-polynomial differentiation is covered; the product and quotient
// forms retain their existing algorithm.
test("single-polynomial differentiation and integration retain single outputs", () => {
  const out = run([
    "A = polyder(single([1 2 3])); disp(class(A)); disp(mat2str(A));",
    "A = polyint(single([1 2])); disp(class(A)); disp(mat2str(A));",
    "disp(class(polyder([1 2 3]))); disp(class(polyint([1 2])));",
  ].join("\n"));
  assert.deepEqual(lines(out), ["single", "[2 2]", "single", "[0.5 2 0]", "double", "double"]);
});

// Real MATLAB R2026b Update 1, frozen o19: precision, shapes, and values.
// Avoid exact basis-vector pins: only rank, class and subspace residuals matter.
test("polynomial single and mixed inputs match real MATLAB o19", () => {
  const out = run([
    "a=polyder(single([0.1 0.2 0.3 0.4])); disp(class(a)); disp(isequal(double(a),[0.30000001192092896 0.40000000596046448 0.30000001192092896]));",
    "a=polyder(single(1)); disp(class(a)); disp(isequal(a,single(0)));",
    "a=polyint(single([0.1 0.2 0.3])); disp(class(a)); disp(isequal(double(a),[0.033333335071802139 0.10000000149011612 0.30000001192092896 0]));",
    "a=polyint(single([1 2]),single(3)); disp(class(a)); disp(mat2str(a));",
    "a=polyint([1 2],single(3)); disp(class(a)); disp(mat2str(a));",
    "a=polyint(single([])); disp(class(a)); disp(mat2str(size(a))); disp(a);",
  ].join("\n"));
  assert.deepEqual(lines(out).map((s) => s.trim()), [
    "single", "1", "single", "1", "single", "1", "single", "[0.5 2 3]",
    "single", "[0.5 2 3]", "single", "[1 1]", "0",
  ]);
});

test("null and orth use input precision and spacing in rank tolerance", () => {
  const out = run([
    "xs={single(diag([1 1e-8])),single(diag([1.5 3e-7])),diag([1 1e-8])};",
    "for k=1:3, A=xs{k}; N=null(A); Q=orth(A); disp(class(N)); disp(mat2str(size(N))); disp(class(Q)); disp(mat2str(size(Q))); disp(norm(double(A)*double(N),'fro')<1e-6); disp(norm(double(Q)'*double(Q)-eye(size(Q,2)),'fro')<1e-6); end",
    "N=null(single(zeros(0,2))); Q=orth(single(zeros(2,0))); disp(class(N)); disp(mat2str(size(N))); disp(class(Q)); disp(mat2str(size(Q)));",
    "N=null(single(zeros(2))); Q=orth(single(zeros(2))); disp(class(N)); disp(mat2str(size(N))); disp(class(Q)); disp(mat2str(size(Q)));",
  ].join("\n"));
  assert.deepEqual(lines(out).map((s) => s.trim()), [
    "single", "[2 1]", "single", "[2 1]", "1", "1",
    "single", "[2 0]", "single", "[2 2]", "1", "1",
    "double", "[2 0]", "double", "[2 2]", "1", "1",
    "single", "[2 2]", "single", "[2 0]",
    "single", "[2 2]", "single", "[2 0]",
  ]);
});

test("sortrows: NaN rows as sort places NaN, complex columns, descending ties, through stable passes (engine-bypass audit, Dec 8)", () => {
  // (NaN after every number, first when descending, NaNs equal so the next column decides; it ordered NaN rows
  // wrongly, and refused complex: "ufunc 'less' not supported for complex input")
  const out = lines(run([
    "[B, i] = sortrows([NaN 1; 2 1; NaN 0; 1 5; 2 0]); disp(B), disp(i')",
    "[B, i] = sortrows([NaN 1; 2 1; NaN 0; 1 5; 2 0], -1); disp(i')",
    "[B, i] = sortrows([1 2; -0 1; 0 0; 1 1], [1 -2]); disp(i')",
    "[B, i] = sortrows([1+1i 2; -1 1; 1i 3]); disp(i')",
    // (complex NaNs are equal too: the next column decides (Codex round 1 on #6671))
    "[~, i] = sortrows([complex(Inf, NaN) 2; complex(NaN, 0) 1]); disp(i')",
    "[B, i] = sortrows(int8([-128 1; 127 2; -128 0]), -1); disp(i')",
    // (and at 1,500 rows, the order of a stable sort of one combined key)
    "M = mod((1:1500)' * [7 13 29], [11 5 17]); [~, i] = sortrows(M, [1 -2 3]); [~, j] = sort(M(:,1)*1e6 + (99 - M(:,2))*1e3 + M(:,3)); disp(isequal(i, j))",
    // (complex median: magnitude, then phase angle: 1i, -1, 1+1i, 2i, 3)
    "disp(median([1+1i, -1, 1i, 3, 2i]))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "1     5", "2     0", "2     1", "NaN     0", "NaN     1", "4     5     2     3     1",
    "1     3     2     5     4",
    "2     3     1     4",
    "3     2     1",
    "2     1",
    "2     1     3",
    "1",
    "1.0000 + 1.0000i",
  ], out.join("\n"));
});

test("complex median's sort passes are one-dimensional (argsort's radix path), at 128 values (Codex round 2 on #6671)", () => {
  // (np.argsort recorded: every pass over a 1-D key, none over the 2-D slices; the median as documented)
  const d = mkdtempSync(join(tmpdir(), "sb-csort-"));
  try {
    const py = join(d, "csort.py");
    require("node:fs").writeFileSync(py, [
      "import numpy as np, _matlab",
      "dims = []",
      "orig = np.argsort",
      "def rec(a, *args, **kw):",
      "    dims.append(np.asarray(a).ndim)",
      "    return orig(a, *args, **kw)",
      "np.argsort = rec",
      "try:",
      "    m = _matlab.median_(np.ascontiguousarray((np.arange(1.0, 129.0) + 1j * np.arange(128.0, 0.0, -1.0)).reshape(1, -1)))",
      "finally:",
      "    np.argsort = orig",
      "print(complex(np.asarray(m).ravel()[0]), len(dims) >= 4, set(dims))",
    ].join("\n"));
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", py], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.equal(out.trim(), "(65+64j) True {1}");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("rng's settings: State is the generator's state, a 625-by-1 uint32 column that restores it; isosurface's struct lists vertices first (plans80 T1 #12)", () => {
  // (rng's page shows "State: [625×1 uint32]"; a copy of that struct, State changed by nothing but copying, restores
  // the stream; a State of another size is refused)
  const out = lines(run([
    "rng('default'); s = rng; disp(s)",
    "rng(2); s = rng; a = rand(1, 3); t = struct('Type', s.Type, 'Seed', s.Seed, 'State', s.State); rng(1); rng(t); b = rand(1, 3); disp(isequal(a, b))",
    "try, rng(struct('Type', 'twister', 'Seed', 0, 'State', 99)), catch, disp('refused'), end",
    // (the review's rows: the degenerate all-zero state, a complex State and another generator's settings are refused)
    "s = rng; s.State = zeros(625, 1, 'uint32'); try, rng(s), catch e, disp(e.message), end",
    "s = rng; s.State = complex(double(s.State)); try, rng(s), catch, disp('refused'), end",
    "s = rng; s.Type = 'philox'; try, rng(s), catch, disp('refused'), end",
    "[x, y, z] = meshgrid(-2:2); v = x.^2 + y.^2 + z.^2; s = isosurface(x, y, z, v, 2); disp(strjoin(fieldnames(s)', ' '))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["Type: 'twister'", "Seed: 0", "State: [625×1 uint32]", "1", "refused", "rng: the settings' State is the degenerate all-zero state, which no generator can be in.", "refused", "refused", "vertices faces"], out.join("\n"));
});

test("who and whos -file list a MAT-file's variables, not the workspace's; properties of an MException lists its five (plans80 T1 #7)", () => {
  // (-file was dropped and the file name taken for a variable pattern, so nothing printed)
  const out = lines(run([
    "a = 1; b = [1 2 3]; save('t.mat', 'a', 'b'); clear a b; z = 5;",
    "who('-file', 't.mat')",
    "whos('-file', 't.mat', 'b')",
    "v = who('-file', 't.mat'); disp(v')",
    "s = whos('-file', 't.mat'); disp({s.name})",
    "p = properties(MException('Msg:ID', 'MsgText')); disp(p')",
    // (the Codex review's rows: -regexp filters, in the workspace and a file; whos's nine fields; a stored complex
    // value with a zero imaginary part stays complex, 16 bytes)
    "alpha = 1; beta = 2; save('r.mat', 'alpha', 'beta'); disp(who('-file', 'r.mat', '-regexp', '^a')'), disp(who('-regexp', '^be')')",
    "f = fopen('r.mat'); b = fread(f, Inf, '*uint8'); fclose(f); g = fopen('-prefix.mat', 'w'); fwrite(g, b, 'uint8'); fclose(g); gamma = 3; save('matlab.mat', 'gamma'); disp(who('-file', '-prefix.mat')')",
    "sp = sparse([1 0; 0 2]); z = complex(1, 0); save('u.mat', 'sp', 'z'); S = whos('-file', 'u.mat'); disp(strjoin(fieldnames(S)', ' ')), disp([S.sparse S.complex S.bytes])",
    // (Codex round 2: a loaded complex(1,1) still works in det and inv; a stored complex single stays complex, 8 bytes;
    // MATLAB's word anchors in -regexp; a function's local that only shares a global's name is not global, and its
    // persistent is persistent)
    "w = complex(1, 1); save('c.mat', 'w'); L = load('c.mat'); disp([det(L.w) inv(L.w)])",
    "zs = complex(single(1), single(0)); save('s.mat', 'zs'); W = whos('-file', 's.mat'); disp(W.class), disp([W.bytes W.complex])",
    "disp(who('-file', 'r.mat', '-regexp', '\\<alpha\\>')')",
    // (and in the base workspace, a global declared elsewhere (another script run here, an earlier cell) stays global)
    "f = fopen('declg.m', 'w'); fprintf(f, 'global hh\\nhh = 2;\\n'); fclose(f); run('declg.m'); H = whos('hh'); disp(H.('global'))",
    "global gg", "gg = 3;", "disp(probe())",
    "function r = probe()", "  gg = 7;", "  persistent pp", "  pp = 1;", "  S = whos('gg'); T = whos('pp');", "  r = [S.('global') T.('persistent')];", "end",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "Your variables are:", "a  b",
    "Name      Size            Bytes  Class     Attributes", "b         1x3                24  double",
    "{'a'}    {'b'}", "{'a'}    {'b'}",
    "{'identifier'}    {'message'}    {'cause'}    {'stack'}    {'Correction'}",
    "{'alpha'}", "{'beta'}", "{'alpha'}    {'beta'}",
    "name size bytes class global sparse complex nesting persistent", "1     0     0     1    56    16",
    "1.0000 + 1.0000i   0.5000 - 0.5000i", "single", "8     1", "{'alpha'}", "1", "0   1",
  ], out.join("\n"));
});

test("sprintf: the + flag signs NaN; identifiers with numbered widths and precisions, mixed identifiers stop the output, an array argument gives nothing (audit B1836)", () => {
  const out = lines(run([
    "disp(['[' sprintf('%+g',NaN) '][' sprintf('%+e',NaN) '][' sprintf('%+g',single(NaN)) '][' sprintf('%+g',Inf) '][' sprintf('%+g',-Inf) '][' sprintf('%g',NaN) '][' sprintf('%+8g|',NaN) ']'])",
    "disp(['[' sprintf('%1$*2$g',1,5) '][' sprintf('%1$.*2$e',1,2) '][' sprintf('%d %3$d %d %d',1,2,3,4) ']'])",
    "x = sprintf('%3$.4f %1$.4f %2$.4f',[1.4 2.7 3.1]); disp(size(x))",
    "disp(sprintf('%3$s %2$s %1$s %2$s','A','B','C'))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "[+NaN][+NaN][+NaN][+Inf][-Inf][NaN][    +NaN|]",
    "[    1][1.00e+00][1 ]",
    "1     0",
    "C B A B",
  ], out.join("\n"));
});

test("num2hex and format hex keep a NaN's payload bits, as read from a file; the NaN constant's forms unchanged (audit B1326)", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-nanp-"));
  try {
    const f = join(d, "nanp.bin");
    const b = Buffer.alloc(16);
    b.writeBigUInt64LE(0xfff8000000001234n, 0);
    b.writeBigUInt64LE(0x3ff0000000000000n, 8);
    require("node:fs").writeFileSync(f, b);
    const out = lines(run([
      `fid = fopen('${f}','r'); v = fread(fid, [2 1], 'double')'; fclose(fid);`,
      "disp(num2hex(v)); disp(num2hex([NaN; -NaN]))",
      "format hex; disp(v); disp([NaN 1])",
    ].join("\n"))).map((l) => l.trim());
    assert.deepEqual(out, [
      "fff8000000001234", "3ff0000000000000", "fff8000000000000", "7ff8000000000000",
      "fff8000000001234   3ff0000000000000", "fff8000000000000   3ff0000000000000",
    ], out.join("\n"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("regexprep: (?< inside a character class is three characters; an escaped character in the replacement is itself; a * width or precision must be an integer (audit B1852)", () => {
  const out = lines(run([
    "disp(['[' regexprep('P','[(?<]','x') '][' regexprep('ab<','[(?<]','x') '][' regexprep('a','a','\\.') ']'])",
    "disp(regexprep('2024-01-05', '(?<y>\\d+)-(?<m>\\d+)-(?<d>\\d+)', '$3/$2/$1'))",
    "disp(double(regexprep('a','a','\\\\')))",
    "try, sprintf('%*d',2.5,7), catch e, disp(e.message), end",
    "try, sprintf('%.*f',1.5,1.25), catch e, disp(e.message), end",
    "disp(['[' sprintf('%*d',3,7) '][' sprintf('%.*f',2,1.25) ']'])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "[P][abx][.]", "05/01/2024", "92",
    "Invalid format: a * width must be an integer.", "Invalid format: a * precision must be an integer.",
    "[  7][1.25]",
  ], out.join("\n"));
});

test("rot90 rotates each page of an N-D array (numeric, char, cell); flip keeps a sparse matrix sparse (audit B1363)", () => {
  const out = lines(run([
    "disp([size(rot90(reshape('ab',[1 1 2]))) size(rot90(reshape(1:2,[1 1 2])))])",
    "A = reshape(1:12,[2 3 2]); B = rot90(A); C = rot90(A,3); disp([size(B) isequal(B(:,:,2), rot90(A(:,:,2))) isequal(C(:,:,1), rot90(A(:,:,1),3))])",
    "c = rot90(reshape({1,2,3,4},[1 2 2])); disp([size(c) c{2,1,2}])",
    "S = sparse([1 2;0 0]); disp([issparse(flip(S,3)) issparse(flip(S)) issparse(flip(S,2)) issparse(fliplr(S))]); disp(full(flip(S,2)))",
    "disp(flip([1 2 3]))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "1     1     2     1     1     2",
    "3     2     2     1     1",
    "2     1     2     3",
    "1   1   1   1", "2     1", "0     0",
    "3     2     1",
  ], out.join("\n"));
});

test("rcond of a single matrix is single (audit B1861)", () => {
  const out = lines(run([
    "disp({class(rcond(single(eye(2)))), class(rcond(single([]))), class(rcond(single([1 NaN;0 1]))), class(rcond(single(complex(eye(2))))), class(rcond(eye(2)))})",
    "disp(rcond(single([2 0;0 1])))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["{'single'}    {'single'}    {'single'}    {'single'}    {'double'}", "0.5000"], out.join("\n"));
});

test("an MException's Correction, which properties lists, reads as empty (audit B1890 #11)", () => {
  const out = lines(run([
    "e = MException('A:b','m'); disp([isempty(e.Correction) size(e.Correction)])",
    "try, error('X:y','z'), catch err, disp(isempty(err.Correction)), end",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1     0     0", "1"], out.join("\n"));
});

test("regex: a comment or a class holding [ before a named group; escaped $ and lone \\x, \\o in a replacement; num2hex keeps a signaling NaN's bits (Codex round 1 on #9253)", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-snan-"));
  try {
    const f = join(d, "snan.bin");
    const b = Buffer.alloc(16);
    b.writeBigUInt64LE(0x7ff0000000001234n, 0);
    b.writeBigUInt64LE(0x3ff0000000000000n, 8);
    require("node:fs").writeFileSync(f, b);
    const out = lines(run([
      "disp(regexprep('a','(?# [)(?<key>a)','$1!')); disp(regexp('aZ','[a[](?<key>Z)','once'))",
      "disp([regexprep('a','a','\\${}') '|' regexprep('a','a','\\x') '|' regexprep('a','a','\\o') '|' regexprep('a','a','\\x41')])",
      `fid = fopen('${f}','r'); v = fread(fid, Inf, '*double'); fclose(fid); disp(num2hex(v))`,
    ].join("\n"))).map((l) => l.trim());
    assert.deepEqual(out, ["a!", "1", "${}|x|o|A", "7ff0000000001234", "3ff0000000000000"], out.join("\n"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("regex: a free-spacing (?x) comment before a named group (Codex final round on #9253)", () => {
  const out = lines(run([
    "p = sprintf('(?x)# (?# ignored\\n(?<key>a)'); disp(regexp('a',p,'once')); disp(regexprep('a',p,'$1!'))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1", "a!"], out.join("\n"));
});

test("regex: (?x inside a character class is not the free-spacing flag (TESTS on #9253)", () => {
  const out = lines(run([
    "disp(regexp('(#a','[(?x]#(?<key>a)','once'))",
    "p = sprintf('(?x)# (?# ignored\\n(?<key>a)'); disp(regexprep('a',p,'$1!'))",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1", "a!"], out.join("\n"));
});

test("regex: the 'freespacing' option's # comment holding [ before a named group; a single's signaling NaN bits kept by fread, num2hex and format hex (Codex train review on #12160)", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-snan32-"));
  try {
    const f = join(d, "snan32.bin");
    require("node:fs").writeFileSync(f, Buffer.from([0x34, 0x12, 0x80, 0x7f, 0x00, 0x00, 0x80, 0x3f]));
    const out = lines(run([
      "disp(regexp('a',sprintf('# [ inside a comment\\n(?<key>a)'),'freespacing','once'))",
      "t = regexp('a',sprintf('# [ x\\n(?<key>a)'),'names','freespacing'); disp(t.key)",
      `fid = fopen('${f}','r'); v = fread(fid, [2 1], '*single'); fclose(fid); disp(class(v)); disp(num2hex(v))`,
      // (repeated calls keep the payload: the decision is read from the stored word, TESTS on #9253)
      "for k = 1:8, h = num2hex(v); fprintf('%s ', h(1,:)); end; fprintf('\\n')",
      "disp(num2hex(single(NaN))); disp(num2hex(NaN))",
      "format hex; disp(v)",
    ].join("\n"))).map((l) => l.trim());
    assert.deepEqual(out, ["1", "a", "single", "7f801234", "3f800000", Array(8).fill("7f801234").join(" "), "ffc00000", "fff8000000000000", "7f801234", "3f800000"], out.join("\n"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
