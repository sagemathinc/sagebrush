import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Numbers whose result was silently wrong: complex spacings and fill values, the ends of the double range,
// saturating integer sums, and values outside a function's documented domain. The expected values are what
// MathWorks' page of the function states, exact arithmetic, or values computed with mpmath at 40 digits.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-numbers-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 180_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each expression is true; prints those that are not (near(a, b, t): the same size and class, within t) */
function checks(lines: string[]) {
  assert.equal(run(lines.map((l) =>
    `try, r = ${l}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('${l.replace(/'/g, "''")}'), end`).join("\n") +
    "\nfunction r = near(a, b, t)\nr = isequal(size(a), size(b)) && strcmp(class(a), class(b)) && all(abs(a(:) - b(:)) <= t);\nend\n" +
    "function r = same(a, b)\nr = strcmp(class(a), class(b)) && isequaln(a, b);\nend\n" +
    "function varargout = grid(varargin)\n[a, b, c] = ndgrid(varargin{:}); varargout = {class(a), class(b), class(c), c};\nend\n" +
    "function r = steps(x)\ns = x; p = x; for k = 2:numel(x), s(k) = s(k-1) + x(k); p(k) = p(k-1)*x(k); end\n" +
    "r = isequal(cumsum(x), s) && isequal(cumprod(x), p) && sum(x, 'native') == s(end) && prod(x, 'native') == p(end);\nend\n" +
    "function r = classes(varargin)\n[a, b, c] = grid(varargin{:}); r = [a ' ' b ' ' c];\nend\n"), "");
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([s]) => `try, ${s}; disp('no error'), catch e, disp(e.message), end`).join("\n")).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([s, text], i) => assert.ok(out[i].includes(text), `${s}: ${out[i]}`));
}

test("gradient and del2: complex spacings and coordinates", () => {
  checks([
    "near(gradient([1 4 9], 1i), [-3i -4i -5i], 1e-15)",
    "near(gradient([1 4 9], 2+1i), [1.2-0.6i 1.6-0.8i 2-1i], 1e-15)",
    "near(gradient([1 4 9], [0 1i 2]), [-3i 4 2+1i], 1e-15)",
    "near(gradient(single([1 4 9]), 1i), single([-3i -4i -5i]), 1e-6)",
    "near(del2((1:5).^3, 1+1i), [-0.75i -1.5i -2.25i -3i -3.75i], 1e-15)",
    "isequal(gradient([1 4 9], 2), [1.5 2 2.5]) && isequal(gradient([1 4 9], complex(2, 0)), [1.5 2 2.5])",
    // (a complex spacing without an imaginary part is the real one, for infinite and NaN data too)
    "isequaln(del2([1 Inf 3 4 5], complex(2, 0)), [-Inf -Inf Inf 0 -Inf]) && isequaln(gradient([1 NaN 3 4], complex(2, 0)), [NaN 0.5 NaN 0.5])",
  ]);
});

test("linspace: end points whose distance is past the largest double", () => {
  checks([
    "isequal(linspace(-1e308, 1e308, 3), [-1e308 0 1e308])",
    "near(linspace(-1.7e308, 1.7e308, 5)/1e308, [-1.7 -0.85 0 0.85 1.7], 1e-15)",
    "all(isfinite(linspace(realmax, -realmax))) && isequal(linspace(realmax, -realmax, 2), [realmax -realmax])",
    "isequal(linspace(complex(-1e308, 1), complex(1e308, 3), 3), [complex(-1e308, 1) 2i complex(1e308, 3)])",
  ]);
});

test("complex division at the ends of the double range and by infinite values", () => {
  checks([
    "(1e308+1e308i)/(1e308+1e308i) == 1 && (1e-310+1e-310i)/(1e-310+1e-310i) == 1 && (1e-310+1e-310i)/1e-310i == 1-1i",
    "near(1/(1e308+1e308i)*1e300, 5e-9-5e-9i, 1e-22)",
    "isequal([1e308+1e308i 3+4i 1e-310i 0]./[1e308+1e308i 1-2i 1e-310i 1i], [1 -1+2i 1 0])",
    "isequal((1+1i)./[1+1i 1e308+1e308i], [1 1e-308])",
    "1/complex(Inf, Inf) == 0 && 1/complex(-Inf, 2) == 0 && isequal([1 2+1i]./complex(NaN, Inf), [0 0])",
    "isequal(complex(Inf, Inf)/1i, complex(Inf, -Inf)) && isnan(complex(Inf, Inf)/complex(Inf, Inf))",
    "sec(1-800i) == 0 && csc(1+800i) == 0 && isequal(sec([1-800i 0]), [0 1]) && isequal(csc([1+800i pi/2]), [0 1])",
    "complex(-Inf, 1).^-3 == 0 && isequal([1e308+1e308i 2i].^-1*1e300, [(1e308+1e308i)\\1 -0.5i]*1e300) && (1e308+1e308i)^-1 ~= 0",
    // (a power past the largest double under a result that is a small double: exact arithmetic, 1.2444e-309+4.2667e-309i)
    "near((1.2e154-0.9e154i)^-2*2^1000, 1.2444444444444445e-309*2^1000+4.266666666666667e-309i*2^1000, 1e-20)",
    "near([complex(1e103,1e103) 1i 1e200].^[-3 -2 -2]*2^1000, [-2.5e-310-2.5e-310i -1 0]*2^1000, 1e-20)",
    "isequal((1e200+1e-130i)^-2, 0) && isequal([1e200+1e-130i 2i].^-2, [0 -0.25])",
    "isequal([1+1i 1 2i]./[0 complex(Inf,1) 1i], [complex(Inf,Inf) 0 2])",
    "(3+4i)/(1-2i) == -1+2i && isequal(single(3+4i)./single(1-2i), single(-1+2i))",
  ]);
});

test("values outside a function's domain are refused", () => {
  errors([
    ["nthroot(2+1i, 3)", "must be real"], ["nthroot(8, 3+1i)", "must be real"],
    ["primes(10+2i)", "must be real"], ["primes(single(10+2i))", "must be real"], ["primes(NaN)", "must be finite"], ["primes(Inf)", "must be finite"],
    ["lcm(-4, 6)", "real, positive integers"], ["lcm(0, 5)", "real, positive integers"],
  ]);
  checks([
    "nthroot(-27, 3) == -3 && isequal(size(primes(-Inf)), [1 0]) && isequal(primes(10.5), [2 3 5 7])",
    "gcd(-12, 18) == 6 && gcd(0, 0) == 0 && same(gcd(int8(12), 18), int8(6)) && same(lcm(uint8(4), 6), uint8(12))",
  ]);
});

test("integer sums and products in their own class saturate at each step", () => {
  checks([
    "same(sum(int8([100 100 -100]), 'native'), int8(27)) && same(prod(int8([64 4 -1]), 'native'), int8(-127))",
    "same(cumsum(int8([100 100 -100])), int8([100 127 27])) && same(cumprod(int8([64 4 -1])), int8([64 127 -127]))",
    "same(cumsum(int8([100 100 -100]), 'reverse'), int8([100 0 -100])) && same(sum(int32([2e9; 2e9; -2e9]), 'native'), int32(147483647))",
    "same(sum(int8([100 1; 100 2; -100 3]), 'native'), int8([27 6])) && same(sum(int8([100 100 -100; 1 2 3]), 2, 'native'), int8([27; 6]))",
    "same(sum(int8([100 -100 100]), 'all', 'native'), int8(100)) && same(cumsum(int8(cat(3, 100, 100, -100)), 3), int8(cat(3, 100, 127, 27)))",
    "same(sum(uint8([200 100]), 'native'), uint8(255)) && same(cumsum(uint8([200 100 1; 1 2 3]), 2), uint8([200 255 255; 1 3 6]))",
    "same(sum(zeros(0, 3, 'int8'), 'native'), int8([0 0 0])) && same(prod(zeros(0, 3, 'int8'), 'native'), int8([1 1 1]))",
    "sum(int8([100 100 -100])) == 100 && prod(int8([64 4 -1])) == -256 && same(prod(int8([100 100 0]), 'native'), int8(0))",
    "same(cumsum(int64([2^52 2^52-1 -2^52])), int64([2^52 2^53-1 2^52-1]))",
    // (a vector of dimensions: one row of all elements)
    "same(prod(int8([5;6;6;-8]), [1 2], 'native'), int8(-128)) && same(sum(int8([127;127;-128;-128;-128]), [1 2], 'native'), int8(-128))",
    "same(sum(int8([100 100 -100]), [1 2], 'native'), int8(27)) && same(sum(int8([100 -100; 100 1]), [1 2], 'native'), int8(28))",
    // (int64's least value, reached by saturation)
    "prod(int64([2^32 -2^32]), 'native') == intmin('int64') && isequal(cumprod(int64([-2^32 2^32])), [int64(-2^32) intmin('int64')])",
    "prod(int64([2^32 -2^32 0]), 'native') == 0 && prod(int64([2^32; -2^32]), [1 2], 'native') == intmin('int64')",
    // (long rows and many rows, against a loop of integer steps)
    "steps(int8(mod((1:900).^2, 201) - 100)) && steps(int8(mod((1:900).^2, 5) - 2)) && steps(int32(mod((1:900).^2, 201) - 100)*int32(2e7))",
    "isequal(cumsum(repmat(int8([100; 100; -100]), 1, 200)), repmat(int8([100; 127; 27]), 1, 200)) && isequal(sum(repmat(int8([100; 100; -100]), 1, 200), 'native'), repmat(int8(27), 1, 200))",
    // (past 2^53 in between, where a double running value rounds)
    "same(sum(int64([2^53-1 2 1-2^53]), 'native'), int64(2)) && same(sum(int64([1-2^53 -2 2^53-1]), 'native'), int64(-2))",
    "same(prod(int64([2^52 2^52 -1 0]), 'native'), int64(0))",
  ]);
});

test("ndgrid keeps the class of each vector", () => {
  checks([
    "strcmp(classes(single([1 2]), 1:2, int8([3 4])), 'single double int8') && strcmp(classes(uint8(1:2)), 'uint8 uint8 uint8')",
    "same(ndgrid(int8([1 2])), int8([1; 2])) && isequal(ndgrid([1 2i]), [1; 2i])",
  ]);
  assert.equal(run("[x, y] = ndgrid(single([1 2]), int8([3 4])); disp([class(x) ' ' class(y)]), disp([double(x) double(y)])"),
    "single int8\n     1     1     3     4\n     2     2     3     4\n");
});

test("complex fill values of the moving statistics and fillmissing", () => {
  checks([
    "near(movmean([1 2 3], 3, 'Endpoints', 1i), [1+1i/3 2 5/3+1i/3], 1e-15) && isequal(movsum([1 2 3], 3, 'Endpoints', 1i), [3+1i 6 5+1i])",
    "isequal(movsum([1 2 3], 3, 'Endpoints', complex(0, Inf)), [complex(3, Inf) 6 complex(5, Inf)])",
    "isequal(movmean([1 2 3], 3, 'Endpoints', complex(0, Inf)), [complex(1, Inf) 2 complex(5/3, Inf)])",
    "isequal(movprod([1 2 3], 3, 'Endpoints', 2i), [4i 6 12i]) && isequal(movprod([1 2 3], 9, 'Endpoints', 2i), [-384 -384 -384])",
    // (a window inside the data has no complex factor or term: Inf stays Inf)
    "isequal(movprod([1 2 Inf 4 5], 3, 'Endpoints', 1i), [2i Inf Inf Inf 20i])",
    "isequal(movprod([1 2 Inf 4 5], 3, 'Endpoints', complex(Inf, 2)), [complex(Inf, 4) Inf Inf Inf complex(Inf, 40)])",
    // (a NaN in either part is a missing value: left out, or NaN in the windows that reach outside)
    "isequal(movprod([2 3 4], 3, 'omitnan', 'Endpoints', complex(NaN, 1)), [6 24 12]) && isequal(movprod([2 3 4], 3, 'omitnan', 'Endpoints', complex(1, NaN)), [6 24 12])",
    "isequaln(movprod([2 3 4], 3, 'Endpoints', complex(NaN, 1)), [NaN 24 NaN]) && isequal(movsum([2 3 4], 3, 'omitnan', 'Endpoints', complex(NaN, 1)), [5 9 7])",
    "near(movstd([2 3 4], 3, 'omitnan', 'Endpoints', complex(1, NaN)), [sqrt(0.5) 1 sqrt(0.5)], 1e-15) && isequal(movmean([2 3 4], 3, 'omitnan', 'Endpoints', complex(NaN, 1)), [2.5 3 3.5])",
    "isequaln(movmean([2 NaN 3], [0 0], 'omitnan', 'Endpoints', 1i), [2 NaN 3]) && isreal(movsum(single([1 2 3]), 3, 'Endpoints', complex(1, 1e-200)))",
    "near(movvar([1 2 3], 3, 'Endpoints', 1i), [4/3 1 8/3], 1e-15)",
    "isequal(fillmissing([1 NaN 3], 'constant', 2i), [1 2i 3]) && isequal(fillmissing([1 NaN; NaN 3], 'constant', [1i 2]), [1 2; 1i 3])",
    "isequal(fillmissing([1 NaN], 'constant', 5, 'EndValues', 2i), [1 2i]) && isequal(fillmissing([1 NaN 3 NaN], 'linear', 'EndValues', 2i), [1 2 3 2i])",
    "same(fillmissing(single([1 NaN]), 'constant', 2i), single([1 2i])) && same(fillmissing([1 NaN 3], 'constant', 2), [1 2 3])",
    // (integers have no missing elements: nothing to fill)
    "same(fillmissing(int8([1 2]), 'constant', complex(5, 0)), int8([1 2])) && same(fillmissing(int8([1 2]), 'constant', 2i), int8([1 2]))",
    "same(fillmissing(int8([1 2]), 'constant', complex(5, 0), 'MissingLocations', [true false]), int8([5 2]))",
  ]);
  errors([
    ["movmax([1 2 3], 3, 'Endpoints', 1i)", "complex value for 'Endpoints'"],
    ["movmedian([1 2 3], 3, 'Endpoints', 1i)", "complex value for 'Endpoints'"],
    ["fillmissing(int8([1 2]), 'constant', 2i, 'MissingLocations', [true false])", "complex fill value"],
  ]);
});

test("normalize 'range' of a range past the largest double, and legendre of degree 1 at a small x", () => {
  checks([
    "isequal(normalize([-1 0 1]*1e308, 'range'), [0 0.5 1]) && isequal(normalize([1 2 3], 'range', [-1e308 1e308]), [-1e308 0 1e308])",
    "isequal(normalize([-1e308 1; 1e308 2], 'range'), [0 0; 1 1])",
    "isequal(legendre(1, 1e-17), [1e-17; -1]) && isequal(legendre(1, [-1 1e-12 1]), [-1 1e-12 1; 0 -1 0])",
    "near(legendre(1, 1e-17, 'norm'), [1e-17*sqrt(1.5); sqrt(0.75)], 1e-16) && isequal(legendre(1, single(1e-17), 'sch'), [single(1e-17); 1])",
  ]);
});

test("erfinv and erfcinv: within 2 units in the last place in every part of the domain, and fast on arrays", () => {
  // (mpmath, 40 digits, rounded to double)
  const inv: [number, number][] = [
    [1e-300, 8.86226925452758e-301], [1e-09, 8.86226925452758e-10], [-0.1, -0.08885599049425769],
    [0.3, 0.2724627147267543], [-0.5, -0.4769362762044699], [0.7, 0.7328690779592167], [0.84375, 1.00253397062404],
    [-0.85, -1.0179024648320276], [0.9, 1.1630871536766743], [0.97, 1.5344856217777179],
    [-0.999, -2.3267537655135246], [0.999999, 3.458910737275499], [0.999999999999, 5.042031898572696],
    [0.9999999999999999, 5.8635847487551676], [-0.095241, -0.08460658485779127], [0.119545, 0.1063435190418338],
    [0.848421, 1.01397443078214], [-0.0687, -0.06095921434674339], [0.015683, 0.013899591947492584],
    [0.17477, 0.1561456715912829],
  ];
  const cinv: [number, number][] = [
    [5e-324, 27.21329321081295], [1e-310, 26.644806559364763], [1e-300, 26.209469960516124],
    [1e-100, 15.065574702592645], [1e-20, 6.601580622355143], [1e-16, 5.8723700904539635],
    [1e-09, 4.320005384913445], [0.002, 2.1851242191330043], [0.05, 1.385903824349678], [0.15, 1.0179024648320276],
    [0.15625, 1.00253397062404], [0.2, 0.9061938024368232], [0.35, 0.6608544253423859], [0.6, 0.37080715859355795],
    [0.999999999, 8.862269003885489e-10], [1.2, -0.17914345462129164], [1.84, -0.9935356283473045],
    [1.9, -1.1630871536766738], [1.9999, -2.75106390571208], [1.999999999999, -5.042021094113473],
  ];
  const col = (v: number[]) => `[${v.map((x) => x.toPrecision(17)).join(";")}]`;
  const cases = (f: string, rows: [number, number][]) => {
    const x = col(rows.map((r) => r[0])), y = col(rows.map((r) => r[1]));
    // (as scalars and in a long array: the same values)
    return [`all(abs(arrayfun(@${f}, ${x}) - ${y}) <= 2*eps(${y}))`, `isequal(${f}(repmat(${x}, 9, 1)), repmat(arrayfun(@${f}, ${x}), 9, 1))`];
  };
  checks([
    ...cases("erfinv", inv), ...cases("erfcinv", cinv),
    "isequaln(erfinv([0 1 -1 2 NaN]), [0 Inf -Inf NaN NaN]) && isequaln(erfcinv([1 0 2 -1 NaN]), [0 Inf -Inf NaN NaN]) && 1/erfinv(-0) == -Inf",
    "isequaln(erfinv(repmat([0 1 -1 2 NaN], 1, 9)), repmat([0 Inf -Inf NaN NaN], 1, 9)) && isequaln(erfcinv(repmat([1 0 2 -1 NaN], 1, 9)), repmat([0 Inf -Inf NaN NaN], 1, 9))",
    "isa(erfinv(single(0.5)), 'single') && isempty(erfinv([]))",
    // (one at a time these take ten minutes)
    "isequal(size(erfinv(linspace(-1, 1, 1e6))), [1 1e6])",
  ]);
});
