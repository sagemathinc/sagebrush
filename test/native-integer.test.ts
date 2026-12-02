import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Sage's Integer as a native type of the runtime (src/runtime/integer.ts;
// design/integer.md, M1b phase 2, option (a)): Sage mode's operators are
// Integer-first, and with SAGEBRUSH_SAGE_INTEGER=1 (off by default until the
// Sage layer's M1b-1) its integer literals are Integers; Python mode's ints,
// and its generated code, are as they were.

// (the literals on, unless `literals` is "0": the build's default, off)
const cli = (...args: string[]) => cliWith("1", ...args);
const cliWith = (literals: string, ...args: string[]) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_SAGE_INTEGER: literals } });
// one printed line per row: `rows([[code, expected], ...])` runs every code in one Sage-mode (or Python-mode) process
function rows(table: [string, string][], sage = true) {
  const src = table.map(([c]) => `try:\n    print(repr(${c}))\nexcept Exception as e:\n    print(type(e).__name__ + ': ' + str(e))`).join("\n");
  const got = (sage ? cli("--sage", "-c", src) : cli("-c", src)).split("\n");
  table.forEach(([c, want], i) => assert.equal(got[i], want, c));
}

test("Sage mode, the literals off (this build's default): Python's ints through Sage mode's operators, as before", () => {
  const src = [
    "print(type(1), type(2^100), 2/3, 2^-1, 4/2, ~2, -7 // 2, 7 % -3, 2^10 // 3, 1 << 70, True + 1, type(True + 1))",
    "n = int(5); m = int(7); s = 0",
    "for i in range(10):",
    "    s = s + n*m",
    "print(s, type(s), [1, 2] * 2, 'ab' * 3, 3 > 2.5, 1 == 1.0, {1: 'a'}[True])",
    "import _sbinteger",
    "print(_sbinteger.literals(), type(_sbinteger.Integer(5) + 1), _sbinteger.Integer(5) / 2, 2^_sbinteger.Integer(3))",
  ].join("\n");
  assert.equal(
    cliWith("0", "--sage", "-c", src),
    "<class 'int'> <class 'int'> 2/3 1/2 2 -3 -4 -2 341 1180591620717411303424 2 <class 'int'>\n350 <class 'int'> [1, 2, 1, 2] ababab True True a\nFalse <class 'sage.rings.integer.Integer'> 5/2 8\n",
  );
});

test("Sage mode: the literals are Sage's Integer, range and len Python's ints", () => {
  rows([
    ["type(1)", "<class 'sage.rings.integer.Integer'>"],
    ["(type(1).__module__, type(1).__qualname__, type(1).__name__)", "('sage.rings.integer', 'Integer', 'Integer')"],
    ["str(parent(1))", "'Integer Ring'"],
    ["type(int(1))", "<class 'int'>"],
    ["(isinstance(1, int), type(1) is int, issubclass(type(1), int))", "(True, False, True)"],
    ["(type(-5), type(0x1f), type(2^100), type(5r), type(-5r))", "(<class 'sage.rings.integer.Integer'>, <class 'sage.rings.integer.Integer'>, <class 'sage.rings.integer.Integer'>, <class 'int'>, <class 'int'>)"],
    ["[type(i) for i in range(2)] + [type(len([1])), type(range(3)[0])]", "[<class 'int'>, <class 'int'>, <class 'int'>, <class 'int'>]"],
    ["(type(int(5) * int(7)), int(5) * int(7), type(len([1]) + len([2])))", "(<class 'int'>, 35, <class 'int'>)"],
    ["(1, -1, 2^70, repr(7), str(7), f'{7:05d} {7!r} {255:x}', '%d %s' % (7, 7))", "(1, -1, 1180591620717411303424, '7', '7', '00007 7 ff', '7 7')"],
    ["(12).factor()", "2^2 * 3"],
    ["((5).numerator(), (5).denominator(), (12).is_prime(), (2^64).nbits())", "(5, 1, False, 65)"],
    ["iter(5)", "TypeError: 'sage.rings.integer.Integer' object is not iterable"],
  ]);
});

test("Sage mode: Integer's operator table (design/integer.md section 2)", () => {
  const Z = "<class 'sage.rings.integer.Integer'>";
  rows([
    ["(2 + 3, type(2 + 3), 2 - 5, 6 * 7, type(6 * 7), 7 // 2, -7 // 2, -7 % 3, type(-7 % 3))", `(5, ${Z}, -3, 42, ${Z}, 3, -4, 2, ${Z})`],
    ["(2/3, 4/2, parent(4/2), 1/2 + 1/2)", "(2/3, 2, Rational Field, 1)"],
    ["(~2, -(2), abs(-2), type(abs(-2)), +2, type(+2))", `(1/2, -2, 2, ${Z}, 2, ${Z})`],
    ["(2**int(3), type(2**int(3)), 2^3, 2^-1, 2^-2, type(2^10), 3^200 * 3^200 == 3^400)", `(8, ${Z}, 8, 1/2, 1/4, ${Z}, True)`],
    ["(int(2)**3, type(int(2)**3))", "(8, <class 'int'>)"],
    ["(pow(3, int(4), int(5)), type(pow(3, int(4), int(5))))", `(1, ${Z})`],
    ["(divmod(-7, int(2)), [type(t) for t in divmod(-7, int(2))], divmod(-7, int(2))[1] / int(2))", `((-4, 1), [${Z}, ${Z}], 1/2)`],
    ["(-7 % int(3), int(-7) % 3, -7 // int(2), type(int(-7) % 3))", `(2, 2, -4, ${Z})`],
    ["(1 / 2, 1 / int(2), int(1) / 2, type(int(1) / 2))", "(1/2, 1/2, 1/2, <class 'sage_all.Rational'>)"],
    ["(7 / float(2), 7 // float(2), 7 + float(0.5), 7 * 0.5r, type(7 / float(2)))", "(3.5, 3.0, 7.5, 3.5, <class 'float'>)"],
    ["(True + 1, type(True + 1), 1 + True, type(1 + True), True / 2, 3 / True)", `(2, ${Z}, 2, ${Z}, 1/2, 3)`],
    ["(1 << int(70), -8 >> int(1), 6 & int(3), 6 | int(3), 6 ^^ int(3), type(6 ^^ int(3)))", `(1180591620717411303424, -4, 2, 7, 5, ${Z})`],
    ["(round(5), type(round(5)), round(15, int(-1)), type(round(15, int(-1))))", `(5, ${Z}, 20, ${Z})`],
    ["(float(2^1100), 2^1100 / float(1), type(float(2)))", "(inf, inf, <class 'float'>)"],
    ["1/0", "ZeroDivisionError: rational division by zero"],
    ["int(1)/0", "ZeroDivisionError: rational division by zero"],
    ["1//0", "ZeroDivisionError: division by zero"],
    ["0^int(-1)", "ZeroDivisionError: rational division by zero"],
    ["(sum([]), type(sum([])), type(sum([int(1)])), type(sum([1])))", `(0, <class 'int'>, <class 'int'>, ${Z})`],
    ["(type(max(int(1), 1)), type(max(1, int(1))))", `(<class 'int'>, ${Z})`],
    ["(5 == 5.0, 5 < 5.5, 5 > 4, 5 == int(5), 5 != 6, 5 >= True, sorted([3, 1r, 2]))", "(True, True, True, True, True, True, [1, 2, 3])"],
    ["(2^100 > 2^99, 2^100 == 2^100, -2^60 < 3, 2^100 > 1.5)", "(True, True, True, True)"],
    ["('ab' * 3, [1, 2, 3][1], [1, 2, 3][0:2], (1, 2, 3)[-1], 3 * [0])", "('ababab', 2, [1, 2], 3, [0, 0, 0])"],
    ["(1 if 0 else 2, 1 if 7 else 2, not 0, bool(0), bool(-3), 0 or 5, 4 and 0)", "(2, 1, True, False, True, 5, 0)"],
  ]);
});

test("Sage mode: in-place operators keep Integers, and keep containers' own", () => {
  const src = [
    "a = 10", "a += 1; print(a, type(a).__name__)", "a -= int(2); print(a, type(a).__name__)", "a *= 3; print(a, type(a).__name__)",
    "a //= 4; print(a, type(a).__name__)", "a %= 4; print(a, type(a).__name__)", "a ^= 3; print(a, type(a).__name__)", "a /= 2; print(a, type(a).__name__)",
    "b = int(7)", "b += 1; print(b, type(b).__name__)", "b /= 2; print(b, type(b).__name__)",
    "c = int(3)", "c += 4; print(c, type(c).__name__)",
    "l = [1]", "l += [2]; l *= 2; print(l)", "s = {1}", "s |= {2}; print(sorted(s))",
    "t = 0", "for i in range(5):", "    t += i", "print(t, type(t).__name__)",
  ].join("\n");
  assert.equal(
    cli("--sage", "-c", src),
    "11 Integer\n9 Integer\n27 Integer\n6 Integer\n2 Integer\n8 Integer\n4 Rational\n8 Integer\n4 Rational\n7 Integer\n[1, 2, 1, 2]\n[1, 2]\n10 Integer\n",
  );
});

test("Sage mode: NumPy's integers are int-like to Integer's operators, and keep their own", () => {
  rows([
    ["(2 + np.int64(3), type(2 + np.int64(3)), 3 / np.int64(2))", "(5, <class 'sage.rings.integer.Integer'>, 3/2)"],
    ["(np.int64(3) + 2, np.int64(3) / 2, 2 * np.float64(1.5))", "(np.int64(5), np.float64(1.5), np.float64(3.0))"],
  ].map(([c, w]) => [c.replace(/np\./g, "__import__('numpy')."), w] as [string, string]));
});

test("Sage mode: hash, dict keys, json, pickle and copy are int's (and Sage's pickle)", () => {
  rows([
    ["(hash(5) == hash(int(5)), hash(-1), hash(2^100) == hash(int(2^100)))", "(True, -2, True)"],
    ["({5: 'a'}[int(5)], {int(5): 'b'}[5], {5: 1, int(5): 2}, len({5, int(5), 5.0}))", "('a', 'b', {5: 2}, 1)"],
    ["__import__('json').dumps([5, {5: 2^70}, -1])", `'[5, {"5": 1180591620717411303424}, -1]'`],
    // (the bytes Sage 10.9 writes for pickle.dumps(1): sage.rings.integer.make_integer('1'))
    ["__import__('pickle').dumps(1) == b'\\x80\\x05\\x95/\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x8c\\x12sage.rings.integer\\x94\\x8c\\x0cmake_integer\\x94\\x93\\x94\\x8c\\x011\\x94\\x85\\x94R\\x94.'", "True"],
    ["[(x, type(x).__name__) for x in __import__('pickle').loads(__import__('pickle').dumps([0, -7, 2^100, -2^100]))]", "[(0, 'Integer'), (-7, 'Integer'), (1267650600228229401496703205376, 'Integer'), (-1267650600228229401496703205376, 'Integer')]"],
    ["__import__('pickle').loads(__import__('pickle').dumps(type(1))) is type(1)", "True"],
    ["(__import__('copy').copy(5), type(__import__('copy').deepcopy([5])[0]).__name__)", "(5, 'Integer')"],
    ["(int(5), type(int(5)), float(5), 5 .__index__(), type(5 .__index__()), __import__('operator').index(5))", "(5, <class 'int'>, 5.0, 5, <class 'int'>, 5)"],
    ["(isinstance(5, __import__('numbers').Integral), isinstance(5, type(1)), isinstance(int(5), type(1)))", "(True, True, False)"],
    ["(type(1)('12'), type(1)('0x1f'), type(1)('ff', 16), type(1)(7.0), type(type(1)(int(3))).__name__)", "(12, 31, 255, 7, 'Integer')"],
    ["type(1)(1/2)", "TypeError: no conversion of this rational to integer"],
    ["(5).foo", "AttributeError: 'sage.rings.integer.Integer' object has no attribute 'foo'"],
  ]);
});

test("Sage mode: Python's library takes an Integer wherever it takes an int", () => {
  rows([
    ["(__import__('math').factorial(5), __import__('math').gcd(12, 18), __import__('math').comb(5, 2), __import__('math').isqrt(17), __import__('math').ldexp(1.0, 3))", "(120, 6, 10, 4, 8.0)"],
    ["('%*d|%x|%o|%5.2f' % (4, 7, 255, 8, 3), bin(5), hex(255), format(255, 'b'), f'{1000000:,}', str(10).zfill(4))", "('   7|ff|10| 3.00', '0b101', '0xff', '11111111', '1,000,000', '0010')"],
    ["(bytes([65, 66]), (255).to_bytes(2, 'big'), __import__('struct').pack('<i', 7), bytearray(3), chr(65), [0] * 3)", "(b'AB', b'\\x00\\xff', b'\\x07\\x00\\x00\\x00', bytearray(b'\\x00\\x00\\x00'), 'A', [0, 0, 0])"],
    ["(lambda b: (b.__setitem__(0, 66), b)[1])(bytearray(b'a'))", "bytearray(b'B')"],
    ["(list(range(1, 10, 3)), 'abcdef'[1:4], 'abcdef'[::2], [1, 2, 3][-2:], (1, 2, 3).index(2), {1: 'a'}.get(1), divmod(17, 5))", "([1, 4, 7], 'bcd', 'ace', [2, 3], 1, 'a', (3, 2))"],
    ["(__import__('numpy').array([1, 2, 3]).dtype, __import__('numpy').arange(5)[2], __import__('numpy').zeros((2, 3)).shape)", "(dtype('int64'), np.int64(2), (2, 3))"],
    ["(__import__('datetime').date(2026, 12, 2).isoformat(), __import__('random').Random(5).randint(1, 10) in range(1, 11), __import__('collections').Counter([1, 1, 2])[1])", "('2026-12-02', True, 2)"],
  ]);
});

test("Sage mode: Integer(x) takes an int, a bool or an Integer itself; NumPy's scalars go through the convert hook", () => {
  // (a convert hook that refuses NumPy's bool, as Sage does, else sage_all._int_value: NumPy's bool_ is an int
  // subclass here, and Integer's own fast path took it as 1 without asking the hook)
  const hook = [
    "import _sbinteger, sage_all, numpy as np",
    "calls = []",
    "def conv(x, *base):",
    "    calls.append(type(x).__name__)",
    "    if isinstance(x, np.bool_):",
    "        raise TypeError('unable to coerce %r to an integer' % type(x))",
    "    return sage_all._int_value(x, *base)",
    "_sbinteger.set_hook('convert', conv)",
    "Z = type(1)",
    "def show(x):",
    "    try:",
    "        r = Z(x)",
    "        return '%r %s' % (r, type(r).__name__)",
    "    except TypeError as e:",
    "        return 'TypeError: %s' % e",
    "print([show(x) for x in (True, False, 7, 2^70, int(3), np.bool_(True), np.bool_(False), np.int64(5), np.int32(-3), np.uint8(7), np.int64(2**62), np.float64(5.0), np.float64(5.5))])",
    "print(calls)",
    "_sbinteger.set_hook('convert', None)",
    "print(Z(np.int64(5)), type(Z(np.int64(5))).__name__, Z(True), type(Z(True)).__name__)",
  ].join("\n");
  assert.equal(
    cli("--sage", "-c", hook),
    "['1 Integer', '0 Integer', '7 Integer', '1180591620717411303424 Integer', '3 Integer', \"TypeError: unable to coerce <class 'numpy.bool'> to an integer\", \"TypeError: unable to coerce <class 'numpy.bool'> to an integer\", '5 Integer', '-3 Integer', '7 Integer', '4611686018427387904 Integer', '5 Integer', 'TypeError: cannot convert non-integral float to integer']\n" +
      "['bool', 'bool', 'int64', 'int32', 'uint8', 'int64', 'float64', 'float64']\n" +
      "5 Integer 1 Integer\n",
  );
});

test("Sage mode: an Integer compared with anything not int-like answers as the shared comparison does, both orders, every op", () => {
  // (the compiled comparisons go straight to the rich-comparison dispatch then; operator's functions, the shared
  // comparison, are the reference)
  const src = [
    "import operator as op, fractions",
    "class C:",
    "    def __eq__(s, o): return 'C.eq'",
    "    def __ne__(s, o): return 'C.ne'",
    "    def __lt__(s, o): return 'C.lt'",
    "    def __le__(s, o): return 'C.le'",
    "    def __gt__(s, o): return 'C.gt'",
    "    def __ge__(s, o): return 'C.ge'",
    "class N:",
    "    def __eq__(s, o): return NotImplemented",
    "    def __lt__(s, o): return NotImplemented",
    "    def __gt__(s, o): return NotImplemented",
    "c, n = C(), N()",
    "others = [fractions.Fraction(11, 2), fractions.Fraction(5), 11/2, 5.5, 5.0, 'a', [5], c, n, None]",
    "def r(f):",
    "    try:",
    "        return repr(f())",
    "    except TypeError:",
    "        return 'TypeError'",
    "got, ref = [], []",
    "for o in others:",
    "    got.append([r(lambda: 5 == o), r(lambda: 5 != o), r(lambda: 5 < o), r(lambda: 5 <= o), r(lambda: 5 > o), r(lambda: 5 >= o),",
    "                r(lambda: o == 5), r(lambda: o != 5), r(lambda: o < 5), r(lambda: o <= 5), r(lambda: o > 5), r(lambda: o >= 5)])",
    "    ref.append([r(lambda: f(5, o)) for f in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge)] + [r(lambda: f(o, 5)) for f in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge)])",
    "print(type(5).__name__, got == ref)",
    "for g in got: print(' '.join(g))",
  ].join("\n");
  assert.equal(cli("--sage", "-c", src), EXPECTED_CMP);
});

test("Sage mode: the compare hook answers an Integer's comparison with another parent's element, not with an int, float or Rational", () => {
  const src = [
    "import _sbinteger, fractions",
    "calls = []",
    "class P: pass",
    "class Q:",
    "    def __eq__(s, o): return 'Q.eq'",
    "    def __lt__(s, o): return 'Q.lt'",
    "    def __gt__(s, o): return 'Q.gt'",
    "def hook(op, a, b):",
    "    calls.append((op, type(a).__name__, type(b).__name__))",
    "    return 'hook' + op if isinstance(a, P) or isinstance(b, P) else NotImplemented",
    "_sbinteger.set_hook('compare', hook)",
    "p, q = P(), Q()",
    "print(5 < p, p < 5, 5 == p, p >= 5, 5 != p)",
    "print(5 == q, q < 5, 5 < q)",
    "print(calls)",
    "n = len(calls)",
    "print(5 == 5, 5 < int(7), int(4) < 5, 5 < 5.5, 5.0 == 5, 5 == fractions.Fraction(5), fractions.Fraction(9, 2) < 5, 5 < 11/2, 5 == RR(5), RDF(6) > 5, 5 == 2^70 - 2^70 + 5)",
    "print(len(calls) == n)",
    "_sbinteger.set_hook('compare', None)",
    "print(5 == q, 5 == p)",
  ].join("\n");
  assert.equal(
    cli("--sage", "-c", src),
    "hook__lt__ hook__lt__ hook__eq__ hook__ge__ hook__ne__\n" +
      "Q.eq Q.lt Q.gt\n" +
      "[('__lt__', 'Integer', 'P'), ('__lt__', 'P', 'Integer'), ('__eq__', 'Integer', 'P'), ('__ge__', 'P', 'Integer'), ('__ne__', 'Integer', 'P'), ('__eq__', 'Integer', 'Q'), ('__lt__', 'Q', 'Integer'), ('__lt__', 'Integer', 'Q')]\n" +
      "True True True True True True True True True True True\n" +
      "True\n" +
      "Q.eq False\n",
  );
});

test("Sage mode: a Python subclass of Integer keeps its own methods", () => {
  const src = [
    "class Z(type(1)):",
    "    def __add__(self, o): return 'mine'",
    "    def __lt__(self, o): return 'less'",
    "class W(type(1)):",
    "    pass",
    "z = Z(2)",
    "print(z + 3, z < 3, isinstance(z, type(1)), type(z).__name__, 3 + z, z * 2, type(z * 2).__name__)",
    "w = W(5)",
    "w.tag = 1",
    "print(w + 1, type(w + 1).__name__, w.tag, w / 2, -w, type(-w).__name__)",
    "import pickle",
    "print(pickle.loads(pickle.dumps(w)).tag)",
  ].join("\n");
  // (a module-level class: pickle finds W in __main__)
  assert.equal(cli("--sage", "-c", src), "mine less True Z 5 4 Integer\n6 Integer 1 5/2 -5 Integer\n1\n");
});

test("Python mode: ints unchanged; an Integer an int subclass with Sage's operators", () => {
  rows(
    [
      ["(type(1), 2/3, 7//2, -7 % 3, 2**-1, ~2, True + 1, type(True + 1), 1 << 3)", "(<class 'int'>, 0.6666666666666666, 3, 2, 0.5, -3, 2, <class 'int'>, 8)"],
      ["(hash(-1), {1: 2}[True], __import__('json').dumps([1, True]), isinstance(True, int))", "(-2, 2, '[1, true]', True)"],
      ["(lambda Z: (Z(2) + 3, type(Z(2) + 3).__name__, type(3 + Z(2)).__name__, type(int(2) ** Z(3)).__name__, Z(2) ** 3, type(Z(7) // 2).__name__))(__import__('_sbinteger').Integer)", "(5, 'Integer', 'Integer', 'int', 8, 'Integer')"],
      ["(lambda Z: (repr(Z(5)), hash(Z(5)) == hash(5), {5: 1}[Z(5)], Z(5) == 5.0, 2.5 + Z(1), type(True + Z(1)).__name__))(__import__('_sbinteger').Integer)", "('5', True, 1, True, 3.5, 'int')"],
      ["(lambda Z: [(x, type(x).__name__) for x in __import__('pickle').loads(__import__('pickle').dumps([Z(3)]))])(__import__('_sbinteger').Integer)", "[(3, 'Integer')]"],
    ],
    false,
  );
});

test("Python mode: the shared operators' slow paths give an Integer what its own methods give", () => {
  const Z = "(__import__('_sbinteger').Integer)";
  rows(
    [
      [`(lambda Z: [type(v).__name__ for v in (Z(7) - 2, 2 - Z(7), Z(7) * Z(2), 7 // Z(2), Z(7) % 3, Z(1) << 3, 6 & Z(3), Z(6) ^ 3, -Z(2), +Z(2), abs(Z(-2)), divmod(Z(7), 2)[0], True + Z(1), True & Z(1), 2 ** Z(3), Z(2) ** 3)])${Z}`, "['Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'Integer', 'int', 'int', 'int', 'Integer']"],
      [`(lambda Z: (Z(7) - 2, 7 // Z(2), Z(-7) % 3, divmod(Z(-7), 2), 2 ** Z(-1), Z(5) == 5.0, Z(5) < 5.5, 2.5 < Z(3), Z(2**70) > 2.0**69, hash(Z(-1)), hash(Z(2**80)) == hash(2**80), bool(Z(0)), bool(Z(2**70)), int(Z(9)), type(int(Z(9))).__name__))${Z}`, "(5, 3, 2, (-4, 1), 0.5, True, True, True, True, -2, True, False, True, 9, 'int')"],
      ["(lambda n: [isinstance(x, c) for x in (1, True, 2.5, 1j, 'a', __import__('_sbinteger').Integer(3)) for c in (n.Integral, n.Rational, n.Real, n.Complex, n.Number)])(__import__('numbers'))", "[True, True, True, True, True, True, True, True, True, True, False, False, True, True, True, False, False, False, True, True, False, False, False, False, False, True, True, True, True, True]"],
      // (an int or float subclass keeping its base's comparisons declines what its base declines, without calling
      // it: the other operand's reflected method answers; one with its own comparisons keeps them)
      ["(lambda F, Z: (Z(5) == F(5), Z(5) < F(11, 2), F(5) == Z(5), Z(5) != F(1, 2), Z(5) == 'a', Z(5) == [5], Z(5) == 5.0, type('R', (float,), {})(2.0) == F(2), type('W', (int,), {'__eq__': lambda s, o: 'mine'})(5) == F(5)))(__import__('fractions').Fraction, __import__('_sbinteger').Integer)", "(True, True, True, True, False, False, True, True, 'mine')"],
      ["(lambda Z: Z(5) < 'a')(__import__('_sbinteger').Integer)", "TypeError: '<' not supported between instances of 'Integer' and 'str'"],
      ["(lambda n: (issubclass(int, n.Rational), issubclass(float, n.Rational), issubclass(bool, n.Integral), issubclass(__import__('fractions').Fraction, n.Rational), issubclass(str, n.Number)))(__import__('numbers'))", "(True, False, True, True, False)"],
      ["(lambda abc: (lambda A: (isinstance(1, A), A.register(int), isinstance(1, A), isinstance(True, A), issubclass(float, A))[0::2])(abc.ABCMeta('A', (), {})))(__import__('abc'))", "(False, True, False)"],
    ],
    false,
  );
});

test("Python mode's generated code is unchanged; Sage mode's calls Integer's operators", () => {
  const C = require("../src/compile");
  const src = readFileSync(__dirname + "/../../test/integer_codegen_cases.py", "utf8");
  const py = C.compile(src, "integer_codegen_cases.py", "m", false, false, {}).code;
  // (Python mode names none of Sage mode's operators)
  assert.doesNotMatch(py, /\b(z[a-z]+T?|iz[a-z]+)\(|zzc\(|__sage_raw_int__/);
  // The SHA-256 of that code at the commit before Sage mode's operators (69ac6cc0); test/integer_codegen_cases.py
  // covers each operator, constant and truth test the emitter writes.  A change to Python mode's generated code
  // for these must be deliberate: update the hash with it, in its own commit.
  assert.equal(createHash("sha256").update(py).digest("hex"), PY_CODEGEN_SHA256);
  const sage = C.compile(src, "integer_codegen_cases.sage", "m", false, false, { sage: true, sageIntegers: true }).code;
  assert.match(sage, /const \{zadd, /);
  assert.match(sage, /zzc\(7\)/);
  assert.match(sage, /zzc\(1267650600228229401496703205376n\)/);
  assert.match(sage, /izadd\(/);
  assert.match(sage, /zlt\(/);
  assert.match(sage, /ztruth\(/);
  // (5r: Python's int, a plain constant)
  const raw = C.compile("x = 5r + 1\n", "r.sage", "m", false, false, { sage: true, sageIntegers: true }).code;
  assert.match(raw, /zadd\(5, \$K0\)/);
  // (the literals off: Sage mode's operators on plain constants)
  const off = C.compile("x = 5r + 1\n", "r.sage", "m", false, false, { sage: true, sageIntegers: false }).code;
  assert.match(off, /zadd\(5, 1\)/);
  assert.doesNotMatch(off, /zzc\(/);
});

const PY_CODEGEN_SHA256 = "94269fe1fa12843b5d8a8c130bf90a59f36fd523abff395529c7269d831c698d";

// (Fraction(11, 2), Fraction(5), the Rational 11/2, 5.5, 5.0, a str, a list, an object with its own comparisons,
// one whose methods decline, None; each row: 5 op x for == != < <= > >=, then x op 5)
const EXPECTED_CMP =
  "Integer True\n" +
  "False True True True False False False True False False True True\n" +
  "True False False True False True True False False True False True\n" +
  "False True True True False False False True False False True True\n" +
  "False True True True False False False True False False True True\n" +
  "True False False True False True True False False True False True\n" +
  "False True TypeError TypeError TypeError TypeError False True TypeError TypeError TypeError TypeError\n" +
  "False True TypeError TypeError TypeError TypeError False True TypeError TypeError TypeError TypeError\n" +
  "'C.eq' 'C.ne' 'C.gt' 'C.ge' 'C.lt' 'C.le' 'C.eq' 'C.ne' 'C.lt' 'C.le' 'C.gt' 'C.ge'\n" +
  "False True TypeError TypeError TypeError TypeError False True TypeError TypeError TypeError TypeError\n" +
  "False True TypeError TypeError TypeError TypeError False True TypeError TypeError TypeError TypeError\n";
