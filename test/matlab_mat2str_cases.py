"""Tests of lib/_matlab_mat2str.py.

The evaluator below reads only the forms the module writes, by the rules of
the pages named in the module: literals are doubles, class(x) converts, a
class around one integer literal keeps every digit, a+bi is a sum.
a+1i*Inf is read as the pair of parts it was written from; whether MATLAB's
own arithmetic gives that number back is not claimed.
"""

import math
import random
import re
import struct
import sys

import numpy as np

from _matlab_mat2str import mat2str_text as m

INTS = [f"{u}int{b}" for u in ("", "u") for b in (8, 16, 32, 64)]
TOKEN = re.compile(
    r"(?P<num>(?:\d+\.?\d*(?:e[+-]\d+)?)i?)|(?P<str>'(?:[^'\n\r]|'')*')"
    r'|(?P<dstr>"(?:[^"\n\r]|"")*")'
    r"|(?P<name>[A-Za-z]\w*)|(?P<op>[-+*\[\]();, ])")


def as_single(x):
    with np.errstate(over="ignore"):
        return float(np.float32(x))


class Reader:
    """Values are (class, m, n, list of rows of elements); char elements are code units,
    or whole characters with units=False."""

    def __init__(self, text, units=True):
        self.units = units
        self.toks, at = [], 0
        while at < len(text):
            hit = TOKEN.match(text, at)
            assert hit, f"can't read {text!r} at {at}"
            self.toks.append((hit.lastgroup, hit.group()))
            at = hit.end()
        self.toks.append(("end", ""))
        self.at = 0

    def peek(self):
        return self.toks[self.at][1] if self.toks[self.at][0] in ("op", "end") else None

    def take(self, op=None):
        tok = self.toks[self.at]
        assert op is None or tok == ("op", op), (tok, op)
        self.at += 1
        return tok

    def whole(self):
        v = self.sum()
        assert self.toks[self.at][0] == "end"
        return v

    def sum(self):
        neg = self.peek() == "-"
        if neg:
            self.take()
        v = self.atom()
        if neg:
            v = scalar(v[0], -one(v))
        while self.peek() in ("+", "-"):
            sign = self.take()[1]
            a, b = one(v), one(self.atom())
            assert isinstance(b, complex)
            if self.peek() == "*":
                self.take()
                part = one(self.atom())
                assert b == 1j and not math.isfinite(part)
                v = scalar("double", complex(a, part if sign == "+" else -part))
                continue
            im = 0.0 + b.imag if sign == "+" else 0.0 - b.imag
            re_ = a + b.real if sign == "+" else a - b.real
            v = scalar("double", complex(re_, im))
        return v

    def atom(self):
        kind, s = self.take()
        if kind == "num":
            if s.endswith("i"):
                return scalar("double", complex(0.0, float(s[:-1])))
            return scalar("double", float(s))
        if kind == "str":
            row = elements(s[1:-1].replace("''", "'"), self.units)
            return ("char", 1, len(row), [row]) if row else ("char", 0, 0, [])
        if kind == "dstr":
            return scalar("string", s[1:-1].replace('""', '"'))
        if kind == "name":
            return self.name(s)
        assert s == "["
        return self.matrix()

    def name(self, s):
        words = {"Inf": math.inf, "NaN": math.nan, "true": True, "false": False}
        if s == "missing":
            return scalar("missing", None)
        if self.peek() != "(":
            return scalar("logical" if s in ("true", "false") else "double", words[s])
        start = self.at
        self.take("(")
        args = [self.sum()]
        while self.peek() == ",":
            self.take()
            args.append(self.sum())
        self.take(")")
        inner = self.toks[start + 1:self.at - 1]
        if s in ("zeros", "false"):
            h, w = int(one(args[0])), int(one(args[1]))
            fill = 0.0 if s == "zeros" else False
            return ("double" if s == "zeros" else "logical", h, w, [[fill] * w for _ in range(h)])
        if s == "strings":
            h, w = int(one(args[0])), int(one(args[1]))
            return ("string", h, w, [[""] * w for _ in range(h)])
        if s == "string":
            (kind, h, _, rows), = args
            if kind == "missing":
                return scalar("string", None)
            assert (kind, h) == ("char", 1)
            data = struct.pack(f"<{len(rows[0])}H", *rows[0])
            return scalar("string", data.decode("utf-16-le", "surrogatepass"))
        if s == "complex":
            return scalar("double", complex(one(args[0]), one(args[1])))
        (_, h, w, rows), = args
        if s in INTS:
            literal = "".join(t for _, t in inner)
            if re.fullmatch(r"-?\d+", literal):
                return scalar(s, int(literal))
            info = np.iinfo(s)
            rows = [[min(max(int(x), info.min), info.max) for x in r] for r in rows]
        elif s == "single":
            rows = [[complex(as_single(x.real), as_single(x.imag)) if isinstance(x, complex)
                     else as_single(x) for x in r] for r in rows]
        elif s == "char":
            rows = [[int(x) for x in r] for r in rows]
        elif s == "logical":
            rows = [[bool(x) for x in r] for r in rows]
        else:
            assert s == "double", s
        return (s, h, w, rows)

    def matrix(self):
        blocks = [[]]
        while self.peek() != "]":
            if self.peek() == " ":
                self.take()
            elif self.peek() == ";":
                self.take()
                blocks.append([])
            else:
                blocks[-1].append(self.sum())
        self.take("]")
        if blocks == [[]]:
            return ("double", 0, 0, [])
        kinds = {v[0] for b in blocks for v in b}
        assert len(kinds) == 1, kinds
        rows = []
        for b in blocks:
            assert all(v[1] == 1 for v in b)
            rows.append([x for v in b for x in v[3][0]])
        assert len({len(r) for r in rows}) == 1
        return (kinds.pop(), len(rows), len(rows[0]), rows)


def elements(text, units=True):
    if not units:
        return [ord(c) for c in text]
    return [u for (u,) in struct.iter_unpack("<H", text.encode("utf-16-le", "surrogatepass"))]


def scalar(cls, x):
    return (cls, 1, 1, [[x]])


def one(v):
    assert v[1:3] == (1, 1)
    return v[3][0][0]


def ev(text, units=True):
    return Reader(text, units).whole()


def near(got, want, digits, single=False):
    """got is want rounded to `digits` digits, sign of zero included."""
    if isinstance(want, complex) or isinstance(got, complex):
        g, w = complex(got), complex(want)
        return near(g.real, w.real, digits, single) and near(g.imag, w.imag, digits, single)
    if math.isnan(want):
        return math.isnan(got)
    if want == 0 or math.isinf(want):
        return got == want and math.copysign(1, got) == math.copysign(1, want)
    if digits >= (9 if single else 17):
        return got == want
    unit = 10.0 ** (math.floor(math.log10(abs(want))) + 1 - digits)
    slack = 2**-23 if single else 2**-51
    return abs(got - want) <= 0.5 * unit * (1 + 1e-6) + abs(want) * slack


count = 0


def same(got, want):
    global count
    count += 1
    assert got == want, f"got {got!r}, want {want!r}"


def refuses(*args, **kw):
    global count
    count += 1
    try:
        got = m(*args, **kw)
    except ValueError as e:
        assert str(e).startswith("mat2str: ") and str(e).endswith(".")
        return
    raise AssertionError(f"{args} {kw} gave {got!r}")


def page_examples():
    a = [[3.85, 2.91], [7.74, 8.99]]
    same(m(a, "double"), "[3.85 2.91;7.74 8.99]")
    same(ev(m(a, "double")), ("double", 2, 2, a))
    same(m([[3.1416, 2.7183]], "double", 3), "[3.14 2.72]")
    x = [[256, 512]]
    same(m(x, "uint16", with_class=True), "uint16([256 512])")
    same(ev(m(x, "uint16", with_class=True)), ("uint16", 1, 2, x))
    same(m(x, "uint16"), "[256 512]")
    same(ev(m(x, "uint16")), ("double", 1, 2, x))


def matlab_run():
    """Every row of the table printed by one run in MATLAB R2026b (26.2) Update 2 on 2026-12-27, made with
    permission for these questions only."""
    inf, nan, pi = math.inf, math.nan, as_single(math.pi)
    for rows, cls, n, wc, want in [
        ([[1, -2], [3, 4]], "int8", None, True, "int8([1 -2;3 4])"),
        ([[pi]], "single", None, True, "single(3.14159274101257)"),
        ([[pi]], "single", 4, True, "single(3.142)"),
        ([[1.5, 2.0]], "double", None, True, "double([1.5 2])"),
        ([[True, False]], "logical", None, True, "logical([true false])"),
        (["ab"], "char", None, True, "'ab'"),
        ([[5]], "uint8", None, True, "uint8(5)"),
        ([[1 + 2j, 3 + 0j]], "single", None, True, "single([1+2i 3])"),
        ([[complex(nan, inf)]], "double", None, False, "NaN+1i*Inf"),
        ([[complex(nan, inf), complex(1, -inf)]], "double", None, False, "[NaN+1i*Inf 1-1i*Inf]"),
        ([[complex(1, nan)]], "double", None, False, "1+1i*NaN"),
    ]:
        same(m(rows, cls, n, wc), want)
    # Not rows of the table: they follow from its rules together.
    same(m([[complex(1, -nan)]], "double"), "1+1i*NaN")
    same(m([[complex(nan, inf)]], "single", with_class=True), "single(NaN+1i*Inf)")
    same(m([[complex(1, 0)]], "double"), "1")
    same(m([[complex(-0.0, inf)]], "double"), "-0+1i*Inf")


def fixed_texts():
    inf, nan = math.inf, math.nan
    same(m([[math.pi]], "double"), "3.14159265358979")
    same(m([[math.pi * 50]], "double", 2), "1.6e+02")  # formatting-strings, %.2g
    same(m([[1 / 2**-52]], "double", 5), "4.5036e+15")  # sprintf page, %0.5g
    same(m([[2**-52]], "double", 5), "2.2204e-16")  # num2str page, eps
    same(m([[1.0, nan], [-inf, inf]], "double"), "[1 NaN;-Inf Inf]")
    same(m([[-0.0]], "double"), "-0")
    same(m([[1 + 2j, 3 - 4j]], "double"), "[1+2i 3-4i]")
    same(m([[1.0, 2j]], "double"), "[1 0+2i]")
    same(m([[complex(nan, inf), complex(1, -0.0)]], "double"), "[NaN+1i*Inf complex(1,-0)]")
    same(m([[complex(inf, 1)]], "double"), "Inf+1i")
    same(m([[1.5]], "double", with_class=True), "double(1.5)")
    same(m([[as_single(0.1)]], "single", with_class=True), "single(0.100000001490116)")
    same(m([[True]], "logical"), "true")
    same(m([[True, False]], "logical"), "[true false]")
    same(m([[True, False]], "logical", with_class=True), "logical([true false])")
    same(m([[5]], "uint8", with_class=True), "uint8(5)")
    big = [[-72057594035891654, 81997179153022975]]  # the integers page
    text = "[int64(-72057594035891654) int64(81997179153022975)]"
    same(m(big, "int64", 19, True), text)
    same(ev(text), ("int64", 1, 2, big))
    same(m(["They said, 'Welcome!' and waved."], "char"),
         "'They said, ''Welcome!'' and waved.'")  # the text page
    same(m(["ab", "c'"], "char", with_class=True), "['ab';'c''']")
    same(m(["a\nb"], "char"), "char([97 10 98])")


def strings():
    same(m([["Hello, world"]], "string"), '"Hello, world"')  # the text page
    same(m([['They said, "Welcome!" and waved.']], "string"),
         '"They said, ""Welcome!"" and waved."')  # the text page
    rows = [["Mercury", "Gemini", "Apollo"], ["Skylab", "Skylab B", "ISS"]]
    text = '["Mercury" "Gemini" "Apollo";"Skylab" "Skylab B" "ISS"]'
    same(m(rows, "string", with_class=True), text)
    same(ev(text), ("string", 2, 3, rows))
    same(m([[None]], "string"), "string(missing)")
    same(m([["it's", None, ""]], "string"), '["it\'s" string(missing) ""]')
    same(m([["a\nb", "\n"]], "string"), "[string(char([97 10 98])) string(char(10))]")
    same(m([], "string", shape=(0, 3)), "strings(0,3)")
    refuses(["ab"], "string")
    refuses([[1.0]], "string")
    refuses([["a", "b"], ["c"]], "string")
    rng = random.Random(2)
    pool = "ab '\"%;[]()\t\n\r\\é\u2028\0\U0001F600\ud800"
    for _ in range(4000):
        h, w = rng.randint(1, 3), rng.randint(1, 3)
        chars = pool if rng.random() < 0.5 else "xy'\"; \U0001F600"
        rows = [[None if rng.random() < 0.1 else
                 "".join(rng.choice(chars) for _ in range(rng.randint(0, 5)))
                 for _ in range(w)] for _ in range(h)]
        same(ev(m(rows, "string", with_class=rng.random() < 0.5)), ("string", h, w, rows))


def wide():
    """Characters above U+FFFF, with the width in characters or in code units."""
    e = "\U0001F600"
    for shape in (None, (1, 1), (1, 2)):
        same(m([e], "char", shape=shape), f"'{e}'")
    for shape in (None, (1, 3), (1, 4)):
        same(m([f"a{e}b"], "char", shape=shape), f"'a{e}b'")
        same(m([f"a{e}\n"], "char", shape=shape), f"['a{e}' char(10)]")
    same(m([e, "a"], "char", shape=(2, 1)), f"['{e}';'a']")
    same(m([e, "a"], "char"), f"['{e}';'a']")
    same(m([e, "ab"], "char", shape=(2, 2)), f"['{e}';'ab']")
    same(m([e + "\r\n", "a'b"], "char", shape=(2, 3)), f"['{e}' char([13 10]);'a''b']")
    same(m([[f"{e}\n"]], "string"), f"string(['{e}' char(10)])")
    refuses([e], "char", shape=(1, 3))
    refuses([e, "abc"], "char")
    refuses([e], "char", shape=(1, 0))
    refuses([e, "a"], "char", shape=(2, 2))
    rng = random.Random(3)
    for _ in range(4000):
        h, w = rng.randint(1, 3), rng.randint(1, 4)
        rows = ["".join(rng.choice(f"ab' \n{e}\U0001D54F\ud800") for _ in range(w)) for _ in range(h)]
        text = m(rows, "char", shape=(h, w))
        same(ev(text, units=False), ("char", h, w, [elements(r, False) for r in rows]))
        by_units = [elements(r) for r in rows]
        if len({len(r) for r in by_units}) == 1:
            wide_ = len(by_units[0])
            same(m(rows, "char", shape=(h, wide_)), text)
            same(ev(text), ("char", h, wide_, by_units))


def empties():
    for cls in ["double", "single", "logical", "char", "string", *INTS]:
        for shape in [(0, 0), (0, 3), (2, 0), (1, 0)]:
            for wc in (False, True):
                got = ev(m([], cls, with_class=wc, shape=shape))
                same(got[1:3], shape)
                kept = wc or cls in ("logical", "char", "string")
                same(got[0], cls if kept else "double")
    same(m([], "double"), "[]")
    same(m([], "double", shape=(0, 3)), "zeros(0,3)")
    same(m([""], "char", shape=(0, 0)), "''")
    same(m([], "int8", with_class=True, shape=(0, 0)), "int8([])")


def refusals():
    for n in (0, -1, 2.5, math.inf, math.nan, True, "3", [3, 4]):
        refuses([[1.0]], "double", n)
    refuses([[1.0]], "cell")
    refuses([[1.0, 2.0], [3.0]], "double")
    refuses([[1.0]], "double", shape=(1, 1, 1))
    refuses([[300]], "uint8")
    refuses([[1.0]], "char")


def rounded():
    """Integers beyond the precision, and the largest finite numbers."""
    same(m([[255]], "uint8", 2), "2.6e+02")
    same(m([[255, 7]], "uint8", 2, True), "uint8([2.6e+02 7])")
    same(m([[99]], "int8", 1), "1e+02")
    same(m([[-125, 100]], "int8", 2), "[-1.2e+02 1e+02]")
    same(m([[2**60]], "int64"), "1152921504606846976")
    same(m([[2**60]], "int64", 15), "1.15292150460685e+18")
    x = 1234567890123456
    same(m([[x]], "int64", with_class=True), f"int64({x})")
    same(m([[x]], "int64", 15, True), "int64(1.23456789012346e+15)")
    for cls in INTS:
        info = np.iinfo(cls)
        ends = [[int(info.min), int(info.max)]]
        same(ev(m(ends, cls, with_class=True)), (cls, 1, 2, ends))
    v = 72057594035891654
    same(m([[v]], "int64", 15, True), "int64(7.20575940358917e+16)")
    same(m([[v]], "int64", 16), "7.205759403589165e+16")
    same(m([[v, 1]], "int64", 16, True), "int64([7.205759403589165e+16 1])")
    same(m([[v, 1]], "int64", 17, True), f"[int64({v}) int64(1)]")
    # Up to 2^53 a double holds the integer, so Python's own %g must agree.
    rng = random.Random(1)
    for _ in range(5000):
        v = rng.choice([-1, 1]) * rng.randint(0, 10 ** rng.randint(1, 15))
        n = rng.randint(1, 16)
        same(m([[v]], "int64", n), f"{float(v):.{n}g}" if v else "0")
    top = sys.float_info.max
    same(m([[top]], "double"), "1.79769313486232e+308")
    same(ev(m([[top]], "double")), scalar("double", math.inf))
    same(ev(m([[top]], "double", 17)), scalar("double", top))
    top = float(np.finfo(np.float32).max)
    same(m([[top]], "single", 4, True), "single(3.403e+38)")
    same(ev(m([[top]], "single", with_class=True)), scalar("single", top))


def random_float(rng, single):
    k = rng.random()
    if k < 0.15:
        return rng.choice([0.0, -0.0, math.inf, -math.inf, math.nan])
    if k < 0.4:
        x = float(rng.randint(-10**6, 10**6))
    elif k < 0.7:
        x = rng.gauss(0, 1)
    else:
        x = rng.choice([-1, 1]) * rng.uniform(1, 9) * 10.0 ** rng.randint(*((-36, 37) if single else (-300, 300)))
    return as_single(x) if single else x


def round_trips():
    global count
    rng = random.Random(20261227)
    alphabet = "ab '\"%;[]()\t\n\r\\,é€\u2028" + chr(0) + "\U0001F600"
    for _ in range(12000):
        h, w = rng.randint(1, 4), rng.randint(1, 4)
        cls = rng.choice(["double", "double", "single", "single", "logical", "char", *INTS])
        wc = rng.random() < 0.5
        n = rng.choice([None, 1, 2, 5, 9, 15, 17, 25])
        digits = n or (20 if cls in INTS else 15)
        if cls in ("double", "single"):
            s = cls == "single"
            z = rng.random() < 0.4
            rows = [[complex(random_float(rng, s), random_float(rng, s)) if z
                     else random_float(rng, s) for _ in range(w)] for _ in range(h)]
        elif cls == "logical":
            rows = [[rng.random() < 0.5 for _ in range(w)] for _ in range(h)]
        elif cls == "char":
            pool = alphabet[:-1] if rng.random() < 0.5 else "xy'z "
            rows = ["".join(rng.choice(pool) for _ in range(w)) for _ in range(h)]
            if rng.random() < 0.1:
                rows = [r + "\U0001F600" for r in rows]
        else:
            info = np.iinfo(cls)
            rows = [[rng.choice([info.min, info.max, rng.randint(info.min, info.max), rng.randint(0, 99)])
                     for _ in range(w)] for _ in range(h)]
        text = m(rows, cls, n, wc)
        gc, gh, gw, got = ev(text)
        count += 1
        if cls == "char":
            want = [[u for (u,) in struct.iter_unpack("<H", r.encode("utf-16-le"))] for r in rows]
            assert (gc, got) == ("char", want), (rows, text)
            continue
        assert (gh, gw) == (h, w), text
        assert gc == (cls if wc or cls == "logical" else "double"), text
        for gr, wr in zip(got, rows):
            for g, v in zip(gr, wr):
                if cls in ("double", "single"):
                    ok = near(g, v, digits, cls == "single" and wc)
                elif cls == "logical":
                    ok = g == v
                elif len(str(abs(v))) <= digits:
                    # without 'class' the text is of doubles
                    ok = g == (v if wc else float(v))
                else:
                    # n digits of an integer; the double read adds its own rounding
                    unit = 10 ** (len(str(abs(v))) - digits)
                    ok = abs(int(g) - v) <= unit / 2 + abs(v) * 2**-52
                assert ok, (v, g, text)


if __name__ == "__main__":
    for test in (page_examples, matlab_run, fixed_texts, strings, wide, empties, refusals, rounded, round_trips):
        test()
        print("ok", test.__name__)
    print(count, "checks passed")
