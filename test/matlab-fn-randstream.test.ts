import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/numeric_randstream.py.  The numbers were computed apart from Sagebrush: CPython's Mersenne Twister, its
// state set to x[0] = seed, x[i] = 1812433253 (x[i-1] ^ (x[i-1] >> 30)) + i mod 2^32, and with its uniforms u the
// documented rules: 1 - u (Antithetic), the normal distribution's inverse function (statistics.NormalDist), and polar pairs.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const START = [
  "n = @(varargin) RandStream('twister', 'Seed', 11, varargin{:});",
  "p = @(x) fprintf('%s\\n', strtrim(sprintf('%.12f ', x)));",
];
/** the message of the error each line gives */
const errors = (lines: string[]) =>
  run([...START, "s = n();", ...lines.map((l) => `try, ${l}; disp('no error'), catch e, disp(e.message), end`)]).trimEnd().split("\n");

const POLAR = "-0.286072996816 1.749454741305 -2.653318559261 -0.484565132221 -0.319631363764 -0.008284629373 0.315402668426";

test("RandStream: uniform, antithetic, polar and inversion numbers, randi and randperm", () => {
  assert.equal(run([...START,
    "p(rand(n(), 1, 4))", "p(rand(n('Antithetic', true), 1, 4))", "p(randn(n('NormalTransform', 'Polar'), 1, 7))",
    "p(randn(n('NormalTransform', 'Polar', 'Antithetic', 1), 1, 4))",
    "p(randn(n('NormalTransform', 'Inversion'), 1, 4))", "p(randn(n('NormalTransform', 'Inversion', 'Antithetic', 1), 1, 4))",
    "disp(randi(n(), 100, 1, 5)); disp(randperm(n(), 6))",
    "x = randn(n('NormalTransform', 'Polar'), 100001, 1); fprintf('%.8f %.12f\\n', sum(x), x(end));",
    "rng(11); a = randn(1, 500); disp(isequal(a, randn(n(), 1, 500)))",
    "disp(size(rand(n(), 0, 3))); disp(size(rand(n(), 2, 3, 2))); disp(class(rand(n(), 2, 'single'))); disp(class(randi(n(), 5, 2, 'int8')))",
  ]), [
    "0.180269688877 0.019475241488 0.463218526498 0.724933929192", "0.819730311123 0.980524758512 0.536781473502 0.275066070808", POLAR,
    "0.286072996816 -1.749454741305 2.653318559261 0.484565132221",
    "-0.914337793158 -2.064709628811 -0.092328490373 0.597562126453", "0.914337793158 2.064709628811 0.092328490373 -0.597562126453",
    "    19     7     2    67    47", "     2     1     5     6     4     3", "681.32259637 -0.204132646165", "   1",
    "     0     3", "     2     3     2", "single", "int8", ""].join("\n"));
});

test("RandStream: polar pairs across calls, State between the two, and what follows other draws refused", () => {
  assert.equal(run([...START,
    "s = n('NormalTransform', 'polar'); p([randn(s, 1, 2) randn(s) randn(s, 1, 0) randn(s, 1, 3) randn(s)])",
    "reset(s); randn(s, 1, 3); st = s.State; disp(class(st)); disp(size(st)); a = randn(s, 1, 4); s.State = st; disp(isequal(a, randn(s, 1, 4)))",
    "s.State = st; b = copy(s); disp(isequal(randn(b, 1, 2), randn(s, 1, 2)))",
    "s.State = st; t = RandStream('twister'); set(t, get(s)); disp(isequal(randn(t, 1, 4), a)); disp(t.Seed)",
    "s.State = st; rand(s); try, randn(s), catch e, disp(e.message(1:6)), end, st = s.State; s.State = st; try, randn(s), catch e, disp(e.message(1:6)), end",
    "reset(s); p(randn(s))",
  ]), [POLAR, "uint32", "   625     1", "   1", "   1", "   1", "   11", "randn:", "randn:", "-0.286072996816", ""].join("\n"));
});

test("RandStream: a handle, its display, properties and reset", () => {
  assert.equal(run([...START,
    "s = n('NormalTransform', 'Inversion')", "t = s; t.NormalTransform = \"Polar\"; disp(s.NormalTransform); disp([s == t, s == copy(s), isequal(s, t), isa(s, 'handle')]); disp(class(s))",
    "reset(s, 12); disp(t.Seed); disp(class(t.Seed)); disp([t.NumStreams t.StreamIndex]); disp(t.Substream)", "c = {s}",
    "x = rand(s, 1, 3); s.reset(); disp(isequal(x, s.rand(1, 3)))",
    "z = RandStream.create('twister', CellOutput=true, Seed=11); p(rand(z{1}))",
    "disp(cellfun(@(q) q.Seed, {s, z{1}}))",
    "get(s)",
  ]), "\ns = \n\nmt19937ar random stream\n             Seed: 11\n  NormalTransform: Inversion\n\n"
    + "Polar\n   1   0   1   1\nRandStream\n   12\nuint32\n   1   1\n     1\n\nc =\n\n  1×1 cell array\n\n    {1×1 RandStream}\n\n   1\n0.180269688877\n   12   11\n"
    + "               Type: 'mt19937ar'\n         NumStreams: 1\n        StreamIndex: 1\n          Substream: 1\n               Seed: 12\n"
    + "              State: [625×1 uint32]\n    NormalTransform: 'Polar'\n         Antithetic: 0\n      FullPrecision: 1\n\n");
});

test("RandStream: the global stream, and rng", () => {
  assert.equal(run([...START,
    "rng(11); g = RandStream.getGlobalStream", "a = rand; st = g.State; b = rand; g.State = st; disp(b == rand); reset(g); disp(a == rand); disp(RandStream.getGlobalStream.Seed)",
    "s = n('NormalTransform', 'Polar'); prev = RandStream.setGlobalStream(s); disp(prev == g); p(randn(1, 7)); randn(n(), 1, 3); reset(s); p(randn(1, 7))",
    "x = rand(prev); RandStream.setGlobalStream(prev); reset(prev); rand; disp(x == rand)",
    "reset(prev, 5); r = rng; disp(r.Seed); y = rand; rng(r); disp(y == rand)",
    "try, prev.Seed, catch e, disp(e.message(1:11)), end",
    "RandStream.setGlobalStream(s); try, rng(1), catch e, disp(e.message(1:4)), end",
    "f = @() RandStream.getGlobalStream; disp(f() == s)",
  ]), ["", "g = ", "", "mt19937ar random stream (current global stream)", "             Seed: 11", "  NormalTransform: Inversion", "",
    "   1", "   1", "   11", "   1", POLAR, POLAR, "   1", "     5", "   1", "RandStream:", "rng:", "   1", ""].join("\n"));
});

test("RandStream: refused in words", () => {
  const generators = ["RandStream('mrg32k3a')", "RandStream('philox')", "RandStream.create('pcg')"];
  const seeds = ["-1", "1.5", "NaN", "Inf", "2^32", "1i", "[1 2]", "[]", "'x'"].map((x) => `RandStream('twister', 'Seed', ${x})`);
  const others = ["RandStream('twister', 'Antithetic', 1i)", "RandStream('twister', 'FullPrecision', 0)", "RandStream('twister', 'Other', 1)", "RandStream('twister', 'Seed')",
    "RandStream('nosuch')", "RandStream()", "[a, b] = RandStream.create('twister')", "RandStream.create('twister', 'NumStreams', 2)", "T = RandStream.list",
    "s.Seed = 3", "s.Substream = 2", "s.State = zeros(625, 1)", "s.State = zeros(625, 1, 'uint32')", "s.Other", "[s s]", "s(2)", "s'", "for q = s, end", "delete(s)",
    "reset(5)", "reset(s, 'shuffle')", "copy(3)", "rand(3, s)", "RandStream('twister', 'NormalTransform', 'Ziggurat')", "disp(n('Antithetic', true))"];
  const got = errors([...generators, ...seeds, ...others, "q = RandStream('twister', 'Seed', uint32(4294967295)); disp(q.Seed)"]);
  assert.equal(got.length, generators.length + seeds.length + others.length + 2);
  assert.deepEqual(got.splice(-2), ["   4294967295", "no error"]);
  got.forEach((m, i) => {
    if (i < generators.length) assert.match(m, /generator '\w+' is not supported in Sagebrush/);
    else if (i < generators.length + seeds.length) assert.match(m, /seed must be a nonnegative integer/);
    assert.notEqual(m, "no error");
    assert.doesNotMatch(m, /attribute|NoneType|unexpected/);
  });
});

test("RandStream: with sparse matrices in use before", () => {
  assert.equal(run([...START, "x = sparse([0 1]); p(rand(n(), 1, 2)); disp(size(rand(3, 1)))"]), "0.180269688877 0.019475241488\n     3     1\n");
});
