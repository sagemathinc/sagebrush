import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// memoize and its object (lib/_matlab_fn/language_memoize.py): what is a hit, what is shared, what stats says, and that
// it refuses where MATLAB's pages leave the statistics open. The counts are worked out from the pages' rules.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const tryIt = (code: string) => `try, ${code}, catch e, disp(e.message), end`;

test("memoize: hits by value and number of outputs, and the statistics", () => {
  assert.equal(run([
    "mf = memoize(@max);",
    "[m, k] = mf([4 9 2]); [m2, k2] = mf([4 9 2]); disp([m k m2 k2])",
    "a = mf([4 9 2]); b = mf([4; 9; 2]);",
    "s = stats(mf); c = s.Cache",
    "disp(s.MostHitCachedInput.Hits); disp(s.MostHitCachedInput.Input{1}); disp(s.CacheHitRatePercent); disp(s.CacheOccupancyPercent)",
    "disp(c.Outputs{1}{2})",
  ]), [
    "     9     2     9     2", "", "c = ", "", "  struct with fields:", "",
    "         Inputs: {{1×1 cell}  {1×1 cell}  {1×1 cell}}", "        Nargout: [2 1 1]",
    "        Outputs: {{1×2 cell}  {1×1 cell}  {1×1 cell}}", "       HitCount: [1 0 0]", "      TotalHits: 1", "    TotalMisses: 3", "",
    "     1", "     4     9     2", "    25", "    30", "     2", "",
  ].join("\n"));
});

test("memoize: the function runs once for equal inputs: NaN, zeros, text, cells, structures, sparse, none", () => {
  assert.equal(run([
    "mf = memoize(@show); mf.CacheSize = 20;",
    "in = {NaN, [1 NaN; 2 3], 'ab', {1, 'x'}, struct('p', 7), sparse([0 5]), int8(4), 2+3i, []};",
    "for k = 1:numel(in), a = mf(in{k}); b = mf(in{k}); if ~isequaln(a, b), disp('different'), end, end",
    "a = mf(0); a = mf(-0); a = mf(); a = mf();",
    "disp(mf.stats.Cache.TotalHits); disp(mf.stats.Cache.TotalMisses)",
    "function r = show(x)",
    "if nargin == 0, r = 1; fprintf('none\\n'); else, r = {x}; fprintf('%s\\n', class(x)); end",
    "end",
  ]), "double\ndouble\nchar\ncell\nstruct\ndouble\nint8\ndouble\ndouble\ndouble\nnone\n    11\n    11\n");
});

test("memoize: a stored result is a value of its own", () => {
  assert.equal(run(["mf = memoize(@(n) zeros(1, n)); a = mf(3); a(2) = 5; b = mf(3); b(1) = 6; disp(mf(3))"]), "     0     0     0\n");
});

test("memoize: one object for one function; clearing and switching off", () => {
  assert.equal(run([
    "f = memoize(@gcd); g = memoize(@gcd); h = f; disp([f == g, f == h, f ~= memoize(@lcm), isequal(f, g)])",
    "g.CacheSize = 3; disp(h.CacheSize); a = f(12, 18); disp(g.stats.Cache.TotalMisses)",
    "clear f g h; f = memoize(@gcd); disp(f.stats.Cache.TotalMisses); clearCache(f); c = f.stats.Cache",
    "u = @(x) x + 1; disp(memoize(u) == memoize(u)); disp(memoize(@(x) x) == memoize(@(x) x))",
    "p = memoize(@(x) deal(x, fprintf('run %d\\n', x))); [a, n] = p(4); [a, n] = p(4); p.Enabled = false; [a, n] = p(4); [a, n] = p(5);",
    "disp(p.stats.Cache.Inputs{:}); disp([p.stats.Cache.TotalHits p.stats.Cache.TotalMisses]); p.Enabled = true; [a, n] = p(4);",
    "p.CacheSize = 7",
    "clearAllMemoizedCaches; disp(p.stats.Cache.TotalHits)",
  ]), [
    "   1   1   1   1", "     3", "     1", "     1", "", "c = ", "", "  struct with fields:", "",
    "         Inputs: {}", "        Nargout: []", "        Outputs: {}", "       HitCount: []", "      TotalHits: 0", "    TotalMisses: 0", "",
    "   1", "   0", "run 4", "run 4", "run 5", "    {[4]}", "     1     1", "", "p = ", "",
    "  MemoizedFunction with properties:", "", "     Function: @(x)deal(x,fprintf('run %d\\n',x))", "      Enabled: 1", "    CacheSize: 7", "",
    "     0", "",
  ].join("\n"));
});

test("memoize: a full cache drops its oldest result; recursion", () => {
  assert.equal(run([
    "mf = memoize(@sqrt); mf.CacheSize = 2; a = mf(4); b = mf(9); c = mf(16); d = mf(16); s = mf.stats.Cache;",
    "disp([s.Inputs{1}{1} s.Inputs{2}{1}]); disp(s.HitCount); disp(mf.stats.CacheOccupancyPercent)",
    "m = memoize(@fib); m.CacheSize = 100; fprintf('%d\\n', fib(78)); disp(m.stats.Cache.TotalMisses)",
    "function r = fib(n)",
    "m = memoize(@fib);",
    "if n < 2, r = n; else, r = m(n - 1) + m(n - 2); end",
    "end",
  ]), "     9    16\n     0     1\n   100\n8944394323791464\n    78\n");
});

test("memoize: a call as a statement, of a function without outputs, in a cell and a structure, and errors of the function", () => {
  assert.equal(run([
    "p = memoize(@(x) disp(x)); p(5); p(5); p(6)",
    "c = {memoize(@cos)}; c{1}(0)",
    "s.f = memoize(@max); [a, b] = s.f([3 8]); disp([a b])",
    tryIt("x = p(5)"),
    "q = memoize(@(x) error('my:id', 'no %d', x)); for k = 1:2, try, y = q(3); catch e, disp(e.message), end, end",
  ]), "     5\n     6\n\nans =\n\n     1\n\n     8     2\nToo many output arguments.\nno 3\nno 3\n");
});

test("memoize: where the pages leave the statistics open, the value is right and stats refuses", () => {
  const out = run([
    "mf = memoize(@(x) x);",
    "a = mf(3); disp(class(mf(single(3)))); " + tryIt("stats(mf);"),
    "clearCache(mf); mf(3); " + tryIt("stats(mf);"),
    "clearCache(mf); mf.CacheSize = 2; a = mf(1); a = mf(1); a = mf(2); a = mf(3); disp(a); " + tryIt("stats(mf);"),
    "clearCache(mf); m = containers.Map({'k'}, {1}); g = memoize(@(m) m('k')); a = g(m); m('k') = 2; disp(g(m)); " + tryIt("stats(g);"),
    "s = stats(mf)",
    tryIt("s.MostHitCachedInput.Hits"),
    tryIt("s.CacheHitRatePercent > 1"),
    tryIt("size(s.MostHitCachedInput)"),
  ]);
  assert.equal(out.match(/^stats: MATLAB's documentation does not say .* starts new statistics\.$/gm)?.length, 4, out);
  assert.equal(out.match(/^stats: MATLAB's documentation does not say .* gives no value\.$/gm)?.length, 3, out);
  assert.match(out, /^single\n/);
  assert.match(out, /\n     3\nstats: /);
  assert.match(out, /\n     2\nstats: /);
  assert.match(out, /MostHitCachedInput: \(not known in Sagebrush\)\n {6}CacheHitRatePercent: \(not known in Sagebrush\)\n {4}CacheOccupancyPercent: 0\n/);
});

test("memoize: wrong arguments and properties", () => {
  const out = run([
    "mf = memoize(@tan); a = mf(1); a = mf(2);",
    ...["memoize('tan')", "memoize(mf)", "stats(3)", "mf.Function = @sin;", "mf.Other", "[mf mf]", "mf{1}", "mf(1) = 2;", "x(2) = mf;", "mf(:)", "mf.Enabled = 'on';", "mf.CacheSize = 1;"].map(tryIt),
    "for v = {0, -1, 2.5, NaN, Inf, [1 2], 'a', []}, " + tryIt("mf.CacheSize = v{1}; disp('taken')") + ", end",
    "disp(mf.CacheSize); disp(mf.stats.Cache.TotalMisses)",
  ]).split("\n");
  assert.equal(out.length, 12 + 8 + 2 + 1, out.join("\n"));
  assert.ok(out.slice(0, 20).every((l) => /^[A-Z]|^memoize: /.test(l) && !/attribute/.test(l)), out.join("\n"));
  assert.deepEqual(out.slice(12, 20), Array(8).fill("CacheSize must be a positive integer."));
  assert.deepEqual(out.slice(20), ["    10", "     2", ""]);
});

test("a structure's field: a row of scalars and cells is shown when it fits, an empty cell array as {}", () => {
  assert.equal(run(["s = struct('a', {{4, {1, 2}, true}}, 'b', {{}}, 'c', {num2cell(1:30)}, 'd', {{1; 2}})"]),
    "\ns = \n\n  struct with fields:\n\n    a: {[4]  {1×2 cell}  [1]}\n    b: {}\n    c: {1×30 cell}\n    d: {2×1 cell}\n\n");
});
