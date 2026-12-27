"""Tests of lib/_sage_interval.py by a second method.   python3 tests.py [CASES]   |  --faults  |  --times  |  --list (left out, differences)"""
import ast, os, random, re, sys, types
from bisect import bisect_left, bisect_right
from fractions import Fraction as F
from math import floor, ceil

HERE = os.path.dirname(os.path.abspath(__file__))
CASES = os.path.join(HERE, "cases.txt")
SOURCE = open(os.path.join(HERE, "..", "..", "lib", "_sage_interval.py")).read()


def load(text):
    m = types.ModuleType("intervals")
    exec(compile(text, "intervals.py", "exec"), m.__dict__)
    return m


M = load(SOURCE)
INF = float("inf")
METHODS = ("absolute_diameter", "relative_diameter", "diameter")


# ==== a second method: exact fractions, nothing shared with the module ====

def val(x):                                     # an end as Fraction, or +-inf as a float; None for NaN
    if type(x) is tuple:
        return x[0] * F(2) ** x[1]
    return {"+inf": INF, "-inf": -INF, "-0": F(0), "nan": None}[x]


def dy(q):                                      # a dyadic Fraction as (m, e), on purpose not normalised
    k = q.denominator.bit_length() - 1
    return (q.numerator, -k)


class Table:                                    # all p-bit numbers with exponents in a range, sorted
    def __init__(self, p, lo, hi):
        pos = {m * F(2) ** e for e in range(lo, hi) for m in range(2 ** (p - 1), 2 ** p)}
        self.v = sorted(pos | {-x for x in pos} | {F(0)})

    def up(self, q):
        i = bisect_left(self.v, q)
        return self.v[i] if i < len(self.v) else INF

    def down(self, q):
        i = bisect_right(self.v, q)
        return self.v[i - 1] if i else -INF


def exact_diameters(u, v):                      # exact values for finite u <= v; None: NaN
    a = v - u
    r = (None if a == 0 else INF) if u + v == 0 else a / abs((u + v) / 2)
    return a, r, a if u <= 0 <= v else r


def is_up(r, q, p):                             # r is the smallest p-bit number >= q > 0, tested by its definition
    m, e = r
    while m and m % 2 == 0:
        m, e = m // 2, e + 1
    if m <= 0 or m >= 2 ** p:
        return False
    x = m * F(2) ** e
    k = p - m.bit_length()
    M_, E_ = m << k, e - k
    pred = (2 ** p - 1) * F(2) ** (E_ - 1) if M_ == 2 ** (p - 1) else (M_ - 1) * F(2) ** E_
    return pred < q <= x


# ==== Sage's inputs, translated ====

class Skip(Exception):
    pass


class Fl:                                       # a floating-point number: v an end
    def __init__(self, v, p=53):
        self.v, self.p = v, p


class Iv:
    def __init__(self, ends, p):
        self.ends, self.p = ends, p


class Oo:
    def __init__(self, s):
        self.s = s


class Field:
    def __init__(self, p, kind):
        self.p, self.kind = p, kind


def nearest(q, p):
    if q == 0:
        return (0, 0)
    k = 0
    while abs(q) / F(2) ** k >= 2 ** p:
        k += 1
    while abs(q) / F(2) ** k < 2 ** (p - 1):
        k -= 1
    return round(q / F(2) ** k), k              # round() of a Fraction: ties to even


def flt(x, p=53):
    if x != x:
        return Fl("nan", p)
    if x in (INF, -INF):
        return Fl("+inf" if x > 0 else "-inf", p)
    n, d = x.as_integer_ratio()
    return Fl("-0" if str(x) == "-0.0" else dy(F(n, d)), p)


SYMBOLIC = {"pi", "e", "x", "I", "sqrt", "exp", "SR", "NaN"}
ALGEBRAIC = {"AA", "QQbar"}
OTHER = {"CC", "complex", "GF", "matrix", "Mod", "RBF"}
ENDS = {}                                       # "RIF(pi)" -> the ends Sage prints as exact fractions


class Reader:
    def __init__(self, env=None):
        self.env = env or {}

    def read(self, text):
        self.text = text.replace("^", "**").strip()
        return self.ev(ast.parse(self.text, mode="eval").body)

    def ev(self, n):
        t = type(n)
        if t is ast.Constant:
            c = n.value
            if type(c) is str:
                raise Skip("string")
            if c is None:
                raise Skip("None")
            return flt(c) if type(c) is float else int(c)
        if t is ast.Name:
            if n.id in self.env:
                return self.env[n.id]
            if n.id in ("oo", "infinity"):
                return Oo("+inf")
            if n.id in SYMBOLIC:
                raise Skip("symbolic")
            raise Skip("other object")
        if t in (ast.Tuple, ast.List):
            return [self.ev(c) for c in n.elts]
        if t is ast.UnaryOp and type(n.op) is ast.USub:
            v = self.ev(n.operand)
            if type(v) in (int, F):
                return -v
            neg = {"+inf": "-inf", "-inf": "+inf", "nan": "nan", "-0": (0, 0), (0, 0): "-0"}
            w = v.s if type(v) is Oo else v.v if type(v) is Fl else None
            if w is None:
                raise Skip("interval arithmetic")
            w = neg[w] if w in neg else ("-0" if w[0] == 0 else (-w[0], w[1]))
            return Oo(w) if type(v) is Oo else Fl(w, v.p)
        if t is ast.BinOp:
            a, b, op = self.ev(n.left), self.ev(n.right), type(n.op)
            if Iv in (type(a), type(b)):
                raise Skip("interval arithmetic")
            p = [x.p for x in (a, b) if type(x) is Fl]
            if op is ast.Pow and type(b) is int and type(a) is Fl:
                return Fl(nearest(val(a.v) ** b, a.p), a.p)
            a, b = (val(x.v) if type(x) is Fl else F(x) for x in (a, b))
            r = {ast.Add: lambda: a + b, ast.Sub: lambda: a - b, ast.Mult: lambda: a * b,
                 ast.Div: lambda: a / b, ast.Pow: lambda: a ** int(b)}[op]()
            if p:
                return Fl(nearest(r, min(p)), min(p))
            rational = op is ast.Div or type(self.ev(n.left)) is F or type(self.ev(n.right)) is F \
                or (op is ast.Pow and b < 0)
            return F(r) if rational else int(r)
        if t is ast.Call:
            return self.call(n)
        raise Skip("other object")

    def call(self, n):
        f = n.func
        if type(f) is ast.Attribute:
            raise Skip("other method")
        if type(f) is ast.Call:                 # RealField(p)(..), RealIntervalField(p)(..)
            field = self.ev(f)
            if type(field) is not Field:
                raise Skip("other object")
        elif f.id in self.env and type(self.env[f.id]) is Field:
            field = self.env[f.id]
        elif f.id in ("RIF", "RR", "RDF"):
            field = Field(53, "I" if f.id == "RIF" else "R")
        elif f.id in ("RealIntervalField", "RealField"):
            return Field(self.ev(n.args[0]), "I" if "Interval" in f.id else "R")
        elif f.id == "float":
            c = n.args[0]
            return flt(float(c.value)) if type(c) is ast.Constant else self.call_field(Field(53, "R"), n)
        elif f.id in ("ZZ", "int"):
            return self.ev(n.args[0])
        elif f.id == "QQ":
            return F(self.ev(n.args[0]))
        elif f.id in SYMBOLIC:
            raise Skip("symbolic")
        elif f.id in ALGEBRAIC:
            raise Skip("algebraic number")
        else:
            raise Skip("other object")
        return self.call_field(field, n)

    def call_field(self, field, n):
        if field.kind == "R":
            v = self.ev(n.args[0])
            if type(v) is Fl:
                return Fl(nearest(val(v.v), field.p), field.p) if type(v.v) is tuple else Fl(v.v, field.p)
            return Fl(v.s if type(v) is Oo else nearest(F(v), field.p), field.p)
        text = ast.get_source_segment(self.text, n)
        if text == "RIF('[2 .. 1]')":           # the only two strings used: reversed ends
            return Iv(((1, 1), (1, 0)), 53)
        if text == "RIF('[1 .. -1]')":
            return Iv(((1, 0), (-1, 0)), 53)
        try:
            args = [self.ev(a) for a in n.args]
        except Skip as why:
            if text in ENDS and str(why) in ("symbolic", "algebraic number"):
                return Iv(tuple(dy(q) for q in ENDS[text]), field.p)
            raise
        if not args:
            raise Skip("RIF() without argument")
        if len(args) == 1 and type(args[0]) is list and len(args[0]) == 2:
            args = args[0]
        return Iv(M.interval(*map(plain, args), p=field.p), field.p)


def plain(x):
    if type(x) is list:
        return tuple(plain(y) for y in x) if len(x) != 2 else M.interval(*map(plain, x))
    return {Fl: lambda: x.v, Oo: lambda: x.s, Iv: lambda: x.ends}.get(type(x), lambda: x)()


# ==== printed numbers ====

def printed(x, text, how):
    """Is `text` what x looks like, rounded down, up or to nearest ("d", "u", "n") to as many digits as the text has?"""
    text = text.strip()
    if text in ("NaN", "+infinity", "-infinity"):
        return x == {"NaN": "nan", "+infinity": "+inf", "-infinity": "-inf"}[text]
    mant, _, ex = text.lstrip("-").partition("e")
    digits = mant.replace(".", "").lstrip("0")
    minus = text.startswith("-")
    if not digits:
        return x == "-0" if minus else (type(x) is tuple and x[0] == 0)
    if type(x) is not tuple or x[0] == 0 or (x[0] < 0) != minus:
        return False
    q, k = val(x), int(ex or 0) - len(mant.partition(".")[2])
    want = F(text.replace("e", "E"))
    ulp = F(10) ** k
    r = {"d": floor, "u": ceil, "n": round}[how](q / ulp) * ulp
    if r == want:
        return True
    return False


def ends_ok(iv, text):
    a, b = text.split(", " if ", " in text else " .. ")
    return printed(iv.ends[0], a, "d") and printed(iv.ends[1], b, "u")


class Difference(Exception):
    pass


def diameter_of(iv, m):
    return getattr(M, m)(*iv.ends, iv.p)


def rel_larger(iv, m, sage):                    # Sage's value: not below the exact one, and ours is the smallest such number
    if None in map(val, iv.ends) or INF in map(abs, map(val, iv.ends)):
        return False
    q = exact_diameters(*map(val, iv.ends))[METHODS.index(m)]
    ours = diameter_of(iv, m)
    return q not in (None, INF, 0) and m != "absolute_diameter" and is_up(ours, q, iv.p) and val(ours) < sage


ERRORS = re.compile(r"(\w+Error): ?(.*)")


def check(rd, text, want):
    """True, or raises Skip or Difference; False or any other error is a failure."""
    err = ERRORS.match(want)
    if text.startswith("parent(") or ".parent()" in text:
        raise Skip("parent")
    m = re.fullmatch(r"\[t\.exact_rational\(\) for t in \((.*)\)\.endpoints\(\)\]", text)
    if m:
        iv = given(rd, m[1])
        return [val(t) for t in iv.ends] == [F(t) for t in want[1:-1].split(", ")]
    m = re.fullmatch(r"\((.*)\)\.endpoints\(\)|(.*)\.endpoints\(\)|B\((.*)\)|(.*)\.str\(style='brackets'\)", text)
    if m:
        try:
            iv = given(rd, next(g for g in m.groups() if g))
        except (TypeError, ValueError) as x:
            if err and err[1] == type(x).__name__:
                return True
            raise
        if want == "[.. NaN ..]":
            return iv.ends == ("nan", "nan")
        return not err and ends_ok(iv, want[1:-1])
    m = re.fullmatch(r"(.*)\.(%s)\(\)(\.exact_rational\(\))?" % "|".join(METHODS), text)
    if m:
        iv = rd.read(m[1])
        got = diameter_of(iv, m[2])
        if err:
            return got == ("nan" if "NaN" in want else "+inf")
        if m[3]:
            if val(got) == F(want):
                return True
            if rel_larger(iv, m[2], F(want)):
                raise Difference("relative diameter: ours %s" % val(got))
            return False
        if printed(got, want, "n"):
            return True
        if rel_larger(iv, m[2], F(want)):
            raise Difference("relative diameter")
        return False
    want = {"True": True, "False": False}.get(want, want)
    if re.fullmatch(r"bool\([^!]*\)", text):
        return M.truth(rd.read(text[5:-1]).ends) is want
    if text.startswith("bool("):
        text = text[5:-1]
    try:
        node = ast.parse(text.replace("^", "**"), mode="eval").body
    except SyntaxError:
        raise Skip("other object")
    if type(node) is ast.Call:
        try:
            rd.read(text)
        except (TypeError, ValueError) as x:
            if err and err[1] == type(x).__name__:
                return True
            raise
        raise Skip("other printout")
    if type(node) is not ast.Compare or type(node.ops[0]) not in (ast.In, ast.NotEq):
        raise Skip("other operation")
    rd.text = text.replace("^", "**")
    a, b = rd.ev(node.left), rd.ev(node.comparators[0])
    if type(node.ops[0]) is ast.In:
        if type(a) is list or type(b) is not Iv:
            raise Skip("list or tuple")
        return M.contains(*b.ends, plain(a)) is want
    if type(a) is not Iv:
        a, b = b, a
    if type(b) is list:
        raise Skip("list or tuple")
    if type(b) is Fl:
        return M.differ(a.ends, b.v, is_float=True) is want
    if type(b) is Oo:
        return M.differ(a.ends, b.s) is want
    if type(b) is Iv:                           # two precisions: the caller rounds outward to the lower one, as Sage does
        a, b = ((x.ends if x.p <= min(a.p, b.p) else M.interval(x.ends, p=min(a.p, b.p))) for x in (a, b))
        return M.differ(a, b) is want
    return M.differ(a.ends, M.interval(plain(b), p=a.p)) is want


def given(rd, text):                            # construction itself: never from the printed ends
    keep = dict(ENDS)
    ENDS.clear()
    try:
        r = rd.read(text)
        if type(r) is not Iv:
            raise Skip("other object")
        return r
    finally:
        ENDS.update(keep)


def run(lines, env=None):
    """lines: (text, printed answer).  Gives (passed, left out, differences); raises AssertionError at the first failure."""
    ok, out, diff = [], [], []
    for text, want in lines:
        rd = Reader(env)
        try:
            good = check(rd, text, want)
            assert good is True, "%s: Sage %s" % (text, want)
            ok.append(text)
        except Skip as why:
            out.append((str(why), text, want))
        except Difference as why:
            diff.append((str(why), text, want))
        except ValueError as x:
            assert "lower end of the interval is greater" in str(x), "%s: %r" % (text, x)
            assert "rev" in text or "[2 .. 1]" in text or "[1 .. -1]" in text, text
            diff.append(("reversed ends: ValueError", text, want))
    return ok, out, diff


# ==== the fixed tests ====

RESULT = {}


def read_cases():
    lines = []
    for l in open(CASES):
        if " => " in l:
            a, b = l.rstrip("\n").split(" => ", 1)
            lines.append((a, b))
    if not ENDS:
        for a, b in lines:
            m = re.fullmatch(r"\[t\.exact_rational\(\) for t in \((.*)\)\.endpoints\(\)\]", a)
            if m:
                ENDS[m[1]] = [F(t) for t in b[1:-1].split(", ")]
    return lines


def test_cases_file():
    lines = read_cases()
    r = RESULT["cases"] = run(lines)
    assert sum(map(len, r)) == len(lines)


def obs_lines(name):
    for l in open(os.path.join(HERE, name + ".out")):
        if len(l) > 53 and re.match(r"[A-Za-z0-9(\-'].*\S", l) and l[52] == " " and not l.startswith(("SageMath", "/", "See")):
            yield l[:52].strip(), l[53:].strip()
        elif re.fullmatch(r"B\(.*\) \[.* \.\. .*\]\s*", l):
            a, b = l.strip().split(") [")
            yield a + ")", "[" + b
        elif " True" in l or " False" in l:
            m = re.fullmatch(r"(\S.*\S)\s+(True|False)\s*", l)
            if m:
                yield m[1], m[2]


def test_observations():
    read_cases()
    I = lambda *a, p=53: Iv(M.interval(*a, p=p), p)
    env = dict(inf=Fl("+inf"), nan=Fl("nan"), a=I(1, 2), t=I(F(1, 3)), N=I("nan"), J=I("-inf", "+inf"), P=I(1, "+inf"),
               M=I("-inf", -1), rev=Iv(((1, 1), (1, 0)), 53), Z=I(0), R100=Field(100, "R"), R5=Field(5, "R"),
               S=Field(100, "I"))
    tot = ([], [], [])
    for name in ("basic", "member", "differ", "more", "nested"):
        lines = list(obs_lines(name))
        assert len(lines) > 13, name
        for u, v in zip(tot, run(lines, env)):
            u.extend(v)
    RESULT["obs"] = tot


def test_observed_diameters():
    """diam.out: sign, mantissa and exponent of 90 diameters; zeros.out: the signs of zeros."""
    read_cases()
    env = dict(inf=Fl("+inf"), nan=Fl("nan"))
    n = [0, 0]
    iv = None
    for l in open(os.path.join(HERE, "diam.out")):
        if not l.startswith("    "):
            iv = Reader(env).read(re.split(r"   +", l.strip())[0])
            continue
        m, text = l.split(None, 1)
        try:
            got = diameter_of(iv, m)
        except ValueError:
            assert val(iv.ends[0]) > val(iv.ends[1])
            n[1] += 1
            continue
        s = re.search(r"\((-?1), (\d+), (-?\d+)\)", text)
        if not s:
            assert printed(got, text, "n"), l
        else:
            s, k, e = map(int, s.groups())
            assert val(iv.ends[0]) <= val(iv.ends[1])
            if k == 0:
                assert got == ((0, 0) if s > 0 else "-0"), (iv.ends, l)
            elif val(got) != s * k * F(2) ** e:
                assert rel_larger(iv, m, s * k * F(2) ** e), (iv.ends, l, got)
                n[1] += 1
                continue
        n[0] += 1
    z = 0
    for l in open(os.path.join(HERE, "zeros.out")):
        m = re.fullmatch(r"(\S.*\S)\s+ends \('(.*)', '(.*)'\)  abs (\S+)  rel (\S+)  diam (\S+)\s*", l)
        try:
            text = m[1].replace("int(0)", "0.0") if "int" in m[1] else m[1]     # a Python int counts as a float here
            iv = Reader(env).read(text)
        except Skip:
            continue
        for x, w in [*zip(iv.ends, (m[2], m[3]))] + [(diameter_of(iv, k), w) for k, w in zip(METHODS, m.groups()[3:])]:
            assert printed(x, w, "n"), l
        z += 1
    assert n[0] > 70 and z > 30
    RESULT["diam"] = (n, z)


def test_brute_diameters():
    """Every pair of small dyadic ends (also with more than p bits) against tables of all p-bit numbers."""
    pts = sorted({s * m * F(2) ** e for s in (1, -1) for m in range(0, 16) for e in (-3, -1, 0, 2)})
    n = 0
    near = M._NEAR
    try:
        for M._NEAR in (near, -1):              # -1: everything takes the way for far exponents, lemmas included
            for p in (1, 2, 3, 4):
                T = Table(p, -14, 14)
                for i, u in enumerate(pts):
                    for v in pts[i:]:
                        for name, q in zip(METHODS, exact_diameters(u, v)):
                            r = val(getattr(M, name)(dy(u), dy(v), p))
                            assert r == (q if q in (None, INF) else T.up(q)), (name, u, v, p, M._NEAR, r)
                            n += 1
                        if u < v and not (i % 7):
                            try:
                                M.diameter(dy(v), dy(u), p)
                                assert 0, "reversed ends accepted"
                            except ValueError:
                                pass
    finally:
        M._NEAR = near
    RESULT["brute diameters"] = n


def test_random_diameters():
    """53, 100 and 200 bits, exponents near and far: the answer is the smallest p-bit number >= the exact value."""
    rnd = random.Random(37)
    n = 0
    for p in (53, 100, 200):
        for i in range(700):
            gap = rnd.choice([0, 1, 3, p - 1, p, p + 1, p + 2, p + 3, 60, 4095, 4096, 4097, 4300])
            u = F(rnd.getrandbits(p) | 1) * rnd.choice([1, -1])
            v = F(rnd.getrandbits(p) | 1) * rnd.choice([1, -1]) * F(2) ** (gap * rnd.choice([1, -1]))
            if i % 10 == 0:
                v = u + F(1, 2 ** rnd.randrange(3))
            u, v = min(u, v), max(u, v)
            for name, q in zip(METHODS, exact_diameters(u, v)):
                r = getattr(M, name)(dy(u), dy(v), p)
                assert is_up(r, q, p), (name, u, v, p, r)
                n += 1
    RESULT["random diameters"] = n


def test_brute_interval():
    """Outward rounding of small fractions against the tables, both orders; the hull of intervals."""
    qs = sorted({F(a, b) * F(2) ** e for a in range(-9, 10) for b in (1, 3, 4, 5, 7) for e in (-1, 0, 2)})
    n = 0
    for p in (1, 2, 3, 4):
        T = Table(p, -14, 14)
        for i, u in enumerate(qs):
            lo, hi = M.interval(u, p=p)
            assert (val(lo), val(hi)) == (T.down(u), T.up(u)), (u, p)
            for v in qs[i::5]:
                w = (T.down(u), T.up(v))
                for r in (M.interval(u, v, p), M.interval(v, u, p)):
                    assert tuple(map(val, r)) == w, (u, v, p, r)
                n += 2
            assert M.interval(M.interval(u, p=9), 1, p) == M.interval(1, M.interval(u, p=9), p)
    for x, y, w in [("+inf", "-inf", ("-inf", "+inf")), ("+inf", None, ("+inf", "+inf")), (F(1, 3), "nan", ("nan", "nan")),
                    ("+inf", 3, ((3, 0), "+inf"))]:
        assert M.interval(x, y, 53) == w
    for bad in (1.5, "1", None, (1,), (1, 2, 3), [1, 2], 1j):
        for args in ((bad,), (1, bad), ("nan", bad)):
            if args[-1] is None and len(args) == 2:
                continue
            try:
                M.interval(*args, p=53)
            except TypeError:
                continue
            assert 0, ("accepted", args)
    for p in (0, -1):
        try:
            M.interval(1, 2, p)
            assert 0, "precision 0 accepted"
        except ValueError as x:
            assert "precision" in str(x)        # not some other ValueError later on
    RESULT["brute interval"] = n


def test_brute_sets():
    """contains, differ, truth on a grid with infinite ends, against comparisons of fractions."""
    g = [F(-2), F(-1, 2), F(0), F(1, 4), F(1), F(3)]
    end = lambda q: "+inf" if q == INF else "-inf" if q == -INF else dy(q)
    x = [-INF] + g + [INF]
    ivs = [(a, b) for a in x for b in x if a <= b]
    ys = g + [F(1, 3), F(-1, 7), F(5, 2), 1 + F(1, 2 ** 90), F(10) ** 400, INF, -INF]
    n = 0
    for a, b in ivs:
        E_ = (end(a), end(b))
        for y in ys:
            forms = [end(y)] if abs(y) == INF else [y] + ([dy(y)] if y.denominator & (y.denominator - 1) == 0 else []) \
                + ([int(y)] if y.denominator == 1 else [])
            for f in forms:
                assert M.contains(*E_, f) is (a <= y <= b), (a, b, f)
                if abs(y) != INF:
                    assert M.differ(E_, f) is (not a <= y <= b), (a, b, f)
                n += 2
        for c, d in ivs:
            J = (end(c), end(d))
            assert M.contains(*E_, J) is (a <= c and d <= b), (a, b, c, d)
            assert M.differ(E_, J) is (max(a, c) > min(b, d)), (a, b, c, d)
            n += 2
        assert M.truth(E_) is not (a == b == 0)
        for f in ("nan", ("nan", "nan"), (end(a), "nan")):
            assert M.contains(*E_, f) is False
        assert M.differ(E_, ("nan", "nan")) is False and M.differ(("nan", (1, 0)), E_) is False
        assert M.differ(E_, (1, 0), is_float=True) is True and M.differ(E_, "nan") is True
        if a > -INF or b < INF:
            if a > -INF and b < INF:
                assert M.differ(E_, "+inf") and M.differ(E_, "-inf")
    R = ((1, 1), (1, 0))
    for f in (lambda: M.contains(*R, 5), lambda: M.contains(*R, (1, 0)), lambda: M.differ(R, 1), lambda: M.differ(R, R),
              lambda: M.differ(((1, 0), (1, 0)), R), lambda: M.truth(R), lambda: M.absolute_diameter(*R, 53),
              lambda: M.relative_diameter(*R, 53), lambda: M.interval(R, p=53), lambda: M.contains((0, 0), (1, 0), R)):
        try:
            f()
        except ValueError:
            n += 1
            continue
        assert 0, "reversed ends accepted"
    RESULT["brute sets"] = n


def test_exponents():
    """Exponents around 2**62 without huge shifts, Sage's limits (limits.out), and small limits against a finite table."""
    L = dict(emin=1 - 2 ** 62, emax=2 ** 62 - 1)
    X = 2 ** 62
    top = (2 ** 53 - 1, X - 1 - 53)
    s = (1, -X)
    A, R = M.absolute_diameter, M.relative_diameter
    neg = lambda x: (-x[0], x[1])
    assert A(neg(top), top, 53, **L) == M.diameter(neg(top), top, 53, **L) == "+inf"
    assert A(neg(top), top, 53) == (2 ** 53 - 1, X - 53)
    assert A((1, 0), top, 53, **L) == top and R((1, 0), top, 53, **L) == (1, 1)
    assert A((2 ** 53 - 1, X - 2 - 53), top, 53, **L) == (2 ** 53 - 1, X - 2 - 53)
    assert A(s, (2 ** 52 + 1, -X - 52), 53, **L) == s and A(s, (2 ** 52 + 1, -X - 52), 53) == (1, -X - 52)
    assert A(neg(s), (1, 0), 53) == (2 ** 52 + 1, -52) and A(s, (1, 0), 53) == (1, 0)
    assert R(s, (1, 0), 53) == (1, 1) and R(neg(s), (1, 0), 53) == (2 ** 52 + 1, -51) and R(neg(s), (1, 0), 1) == (1, 2)
    assert M.contains((0, 0), (1, 0), s) and not M.contains((0, 0), (0, 0), s) and not M.contains(s, (1, 0), 0)
    assert M.contains((1, 0), (1, X), F(7, 3)) and M.truth(((0, 0), s)) and M.differ((s, s), 0)
    assert M.interval((1, -X - 9), p=53, **L) == ((0, 0), s) and M.interval((-1, -X - 9), p=53, **L) == ((-1, -X), "-0")
    assert M.interval((1, X), p=53, **L) == (top, "+inf") and M.interval((-1, X), p=53, **L) == ("-inf", neg(top))
    n = 0
    for p in (1, 2, 3):                         # exponents E = -2 .. 3 only
        T = Table(p, -2 - p, 4 - p)
        for u in [F(a, 48) for a in range(-600, 601, 7)]:
            r = tuple(map(val, M.interval(u, p=p, emin=-2, emax=3)))
            assert r == (T.down(u), T.up(u)), (u, p, r)
            n += 1
        for u in T.v:
            for v in T.v:
                if u <= v:
                    for name, q in zip(METHODS, exact_diameters(u, v)):
                        r = val(getattr(M, name)(dy(u), dy(v), p, emin=-2, emax=3))
                        assert r == (q if q in (None, INF) else T.up(q)), (name, u, v, p, r)
                        n += 1
    RESULT["exponents"] = n


TESTS = [f for k, f in list(globals().items()) if k.startswith("test_")]

# ==== planted faults: (what, old text, new text) ====

FAULTS = [
    ("diameter rounded down", "return _round(m, e, p, True, emin, emax)\n    if not _checked", "return _round(m, e, p, False, emin, emax)\n    if not _checked"),
    ("relative diameter divided by the center with its sign", "s = abs(m + n)", "s = m + n"),
    ("quotient rounded down before the last rounding", "-(-n // d) if up else n // d", "n // d"),
    ("lower end rounded up", "_round_quotient(*lo, p, False,", "_round_quotient(*lo, p, True,"),
    ("order of the ends not mended", "if lo is None or _cmp_number(u, lo) < 0:", "if lo is None:"),
    ("0 at an end does not count as inside", "zero = lo[0] <= 0 <= hi[0]", "zero = lo[0] < 0 < hi[0]"),
    ("upper end not a member", "if _cmp(lo, y) <= 0 <= _cmp(hi, y):", "if _cmp(lo, y) <= 0 < _cmp(hi, y):"),
    ("larger interval inside a smaller one", "return _cmp(lo, u) <= 0 <= _cmp(hi, v)", "return _cmp(lo, u) <= 0"),
    ("denominator forgotten in contains", "hi = (hi[0] * d, hi[1])", "pass"),
    ("intervals that touch count as different", "return _cmp(hi, u) < 0 or _cmp(v, lo) < 0", "return _cmp(hi, u) <= 0 or _cmp(v, lo) <= 0"),
    ("float treated as an exact number in !=", "_checked(lo, hi)\n        return True", "return not contains(lo, hi, y)"),
    ("infinity ring: [-inf, inf] sent to -inf", '"+inf" if hi == "+inf" else "-inf" if lo == "-inf" else None', '"-inf" if lo == "-inf" else "+inf" if hi == "+inf" else None'),
    ("bool of NaN is False", "return not (_checked(lo, hi) and (lo ==", "return _checked(lo, hi) and not ((lo =="),
    ("the point 0 without sign", 'return "-0" if hi == "-0" and lo != "-0" else _ZERO', "return _ZERO"),
    ("inf - inf is inf", 'return "nan" if lo == hi else "+inf"', 'return "+inf"'),
    ("Lemma A: sign of the small part lost", "(1 if n > 0 else -1), c - 1", "1, c - 1"),
    ("Lemma A used too early", "c = min(e, m.bit_length() - 1 + e - p - 2)", "c = min(e, m.bit_length() - 1 + e - p + 1)"),
    ("Lemma R used too early", ">= p + 2:   # Lemma R", ">= p - 1:   # Lemma R"),
    ("comparison without the leading exponent's sign", "return s if d > 0 else -s", "return 1 if d > 0 else -1"),
    ("reversed ends accepted", "    if _cmp_end(lo, hi) > 0:\n        raise _reversed()\n", ""),
    ("overflow not noticed", "if emax is not None and E > emax:", "if False:"),
    ("underflow to 0 when rounding up", "return (1 if m > 0 else -1), emin - 1", "return _ZERO"),
    ("NaN is a member", "return _checked(lo, hi) and y != \"nan\" and", "return _checked(lo, hi) and y == \"nan\" or"),
    ("precision 0 accepted", "if p < 1:", "if p < 0:"),
]


def faults():
    global M
    caught = {f.__name__: 0 for f in TESTS}
    print("| no. | planted fault | tests that fail |\n|---|---|---|")
    for i, (what, old, new) in enumerate(FAULTS, 1):
        assert SOURCE.count(old) == 1, (what, SOURCE.count(old))
        M = load(SOURCE.replace(old, new))
        bad = []
        for f in TESTS:
            try:
                f()
            except Exception:
                bad.append(f.__name__)
                caught[f.__name__] += 1
        print("| %d | %s | %s |" % (i, what, ", ".join(b[5:] for b in bad) or "NONE"), flush=True)
    print("\nFaults caught by each test:", caught)
    print("Every test fails on some fault:", all(caught.values()))


def times():
    import timeit
    a, b, c, d = (6004799503160661, -54), (3002399751580331, -53), (884279719003555, -48), (7074237752028441, -51)
    m, z = (7205759403792793, -54), M.interval(0)
    for what, f in [
        ("contains, number inside", lambda: M.contains(a, d, m)), ("contains, number outside", lambda: M.contains(a, b, c)),
        ("contains, int", lambda: M.contains(a, d, 2)), ("contains, Fraction", lambda q=F(2, 3): M.contains(a, d, q)),
        ("contains, interval", lambda: M.contains(a, d, (b, c))),
        ("differ, intervals that overlap", lambda: M.differ((a, c), (b, d))), ("differ, disjoint", lambda: M.differ((a, b), (c, d))),
        ("absolute_diameter", lambda: M.absolute_diameter(a, d, 53)), ("relative_diameter", lambda: M.relative_diameter(a, d, 53)),
        ("diameter", lambda: M.diameter(a, d, 53)), ("diameter, narrow", lambda: M.diameter(a, b, 53)),
        ("diameter, point 0", lambda: M.diameter(*z, 53)), ("truth", lambda: M.truth((a, d))),
        ("interval, two dyadic", lambda: M.interval(a, d, 53)), ("interval, int", lambda: M.interval(3, None, 53)),
        ("interval, Fraction", lambda q=F(1, 3): M.interval(q, None, 53)), ("(empty call)", lambda: None)]:
        print("%-32s %.2f us" % (what, min(timeit.repeat(f, number=20000, repeat=5)) / 20000 * 1e6))


def main():
    for f in TESTS:
        f()
        print("ok  ", f.__name__)
    for k in ("cases", "obs"):
        ok, out, diff = RESULT.pop(k)
        why = {}
        for w, *_ in out:
            why[w] = why.get(w, 0) + 1
        print("%s: passed %d, left out %d %s, differences %d" % (k, len(ok), len(out), why, len(diff)))
        if "--list" in sys.argv:
            for w, t, a in sorted(out):
                print("   left out (%s): %s => %s" % (w, t, a))
            for w, t, a in diff:
                print("   difference (%s): %s => %s" % (w, t, a))
    print(RESULT)


if __name__ == "__main__":
    for a in sys.argv[1:]:
        if not a.startswith("--"):
            CASES = a
    faults() if "--faults" in sys.argv else times() if "--times" in sys.argv else main()
