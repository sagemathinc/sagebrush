# np.loadtxt and np.genfromtxt of a list of lines, or of anything that gives them one by one, and np.dtype of a type
# code with its size written as C reads a number: recorded from NumPy 2.5.1 (#22455)
import io
import itertools
import os
import tempfile
import warnings
import numpy as np


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            a = f()
            r = "%s %s %s" % (a.shape, a.dtype, a.tolist()) if isinstance(a, np.ndarray) else repr(a)
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(ascii(label), "->", ascii(r), *[x.category.__name__ + (" " + ascii(str(x.message)) if "<" not in str(x.message) else "") for x in w])


class Lines:
    def __iter__(self):
        yield "1 2"
        yield "3 4"


class Old:
    def __getitem__(self, i):
        return ["5 6", "7 8"][i]


for name in "loadtxt", "genfromtxt":
    f = getattr(np, name)
    skip = "skiprows" if name == "loadtxt" else "skip_header"
    for x in [["1 2", "3 4"], ["1 2\n", "3 4\n"], ("1 2", "3 4"), [b"1 2", b"3 4"], [], [""], ["", "1 2", "", "3 4"], ["1 2 # c", "# d", "3 4"],
              ["a b", "3 4"], [1, 2], [["1", "2"]], 5, 2.5, None, b"1 2", bytearray(b"1 2"), {"1 2": 3}, {"5"}, ["1 2\n3 4"], ["1 2\r"], ["1 2\r\n", "3 4"],
              ["1", 2], ["1", None], ["1 2", "3"], np.array(["1 2", "3 4"]), [np.str_("1 2")], [bytearray(b"1 2")], range(3), object, len]:
        show(name + " " + repr(x), lambda: f(x))
        show(name + " int " + repr(x), lambda: f(x, dtype=int))
    show(name + " generator", lambda: f(l for l in ["1 2", "3 4"]))
    show(name + " iterator", lambda: f(iter(["1,2", "3,4"]), delimiter=","))
    show(name + " map", lambda: f(map(str, range(3))))
    show(name + " __iter__", lambda: f(Lines()))
    show(name + " __getitem__", lambda: f(Old()))
    show(name + " options", lambda: f(["x y", "1 2", "3 4"], usecols=1, **{skip: 1}))
    show(name + " unpack", lambda: f(["1 2", "3 4"], unpack=True)[0])
    show(name + " ndmin", lambda: f(["1 2"], ndmin=2))
    show(name + " complex", lambda: f(["1+2j 3"], dtype=complex))
for x, k in [([None, "1 2"], {"skip_header": 1}), ([1, "1 2"], {"skip_header": 1}), (["1 2", None], {"max_rows": 1}), (["1 2", "3 4", 5], {"max_rows": 2}),
             (["1", None], {"skip_footer": 1}), ([1, 2], {"comments": None}), ((), {}), (["# x"], {}), (["", "\n"], {}), (["1 2 3", "4 5 6"], {"delimiter": (1, 2)}), (["12\n", "3\n"], {"delimiter": 1}),
             (["1", "", "# c", "2", "3"], {"max_rows": 2}), (["1 2", "3"], {"max_rows": 1})]:
    show("genfromtxt %r %r" % (x, k), lambda: np.genfromtxt(x, **k))
show("genfromtxt endless", lambda: np.genfromtxt(itertools.repeat("1 2"), max_rows=2))
rest = iter(["1", "2", "3", "4"])
show("genfromtxt reads no further", lambda: np.genfromtxt(rest, skip_header=1, max_rows=1))
print(list(rest))
show("genfromtxt footer", lambda: np.genfromtxt(iter(["1", "2", "3"]), skip_footer=1))
show("genfromtxt max_rows", lambda: np.genfromtxt(iter(["1", "2", "3"]), max_rows=2))
for d in ["U 4", "U\t4", "U04", "U +4", "U 0", "U4 ", "U4 4", "i 4", "i  8", "i\n4", "i04", "i +4", "i -4", "i 5", " i4", "i4 ", "i4 4", "i 4\0",
          "f 8", "f 4", "c 16", "c08", "b 1", "b1", "b +1", "u 2", "u 1", "? 1", "d 8", "<i 4", "=f 8", "|b 1", "> i4", "< f8", "ii4", "i", "i ", "i +", "i\xa04"]:
    show("dtype " + repr(d), lambda: np.dtype(d))
print("== what is read, and how often")


class Counted:
    def __init__(self, items):
        self.items, self.n = iter(items), 0

    def __iter__(self):
        self.n += 1
        return self

    def __next__(self):
        x = next(self.items)
        if isinstance(x, Exception):
            raise x
        return x


def left(label, f, src, **k):
    show(label, lambda: f(src, **k))
    rest = []
    while not hasattr(src, "read"):
        try:
            rest.append(next(src))
        except StopIteration:
            break
        except OSError as e:
            rest.append(e)
    print("   left", ascii(src.read() if hasattr(src, "read") else rest), getattr(src, "n", "-"))


TEXTS = [["bad\n", "2\n"], ["1\n", "bad\n", "3\n"], ["1 2\n", "3\n", "4 5\n", "6 7\n"], ["1\n", "2\n"], ["# c\n", "\n", "1 2\n", "3\n", "4 5"], ["", "1\n"], ["1\r\n", "x\r\n", "3\r\n"], ["\xe9\n", "1\n"], []]
with tempfile.TemporaryDirectory() as d:
    for n, x in enumerate(TEXTS):
        text = "".join(x)
        path = os.path.join(d, "f%d.txt" % n)
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        for f, ks in (np.loadtxt, [{}, {"skiprows": 1}, {"skiprows": 9}, {"usecols": 0}, {"usecols": 1}]), (np.genfromtxt, [{}, {"max_rows": 1}, {"max_rows": 2, "invalid_raise": False}, {"invalid_raise": False}, {"skip_footer": 1}, {"skip_footer": 2, "invalid_raise": False}, {"skip_header": 1, "max_rows": 1}, {"usecols": 1}, {"usecols": (0, 1), "invalid_raise": False}, {"max_rows": 1.5}, {"max_rows": 9}]):
            for k in ks:
                label = "%s %r %r " % (f.__name__, x, k)
                left(label + "iter", f, iter(x), **k)
                left(label + "counted", f, Counted(x), **k)
                left(label + "StringIO", f, io.StringIO(text), **k)
                left(label + "BytesIO", f, io.BytesIO(text.encode()), **k)
                with open(path, encoding="utf-8") as g:
                    left(label + "file", f, g, **k)
                with open(path, "rb") as g:
                    left(label + "bytes file", f, g, **k)
                g = io.StringIO("0\n" + text)
                g.readline()
                left(label + "from line 2", f, g, **k)
    path = os.path.join(d, "f3.txt")
    for f in np.loadtxt, np.genfromtxt:
        for mode in "ab+", "a+":
            with open(path, mode) as g:
                left(f.__name__ + " " + mode, f, g)
                g.write(b"5 6\n" if "b" in mode else "5 6\n")
                left(f.__name__ + " %s after a write" % mode, f, g)
                if "b" in mode:
                    g.seek(0)
                    left(f.__name__ + " ab+ from its start", f, g)
    for f in np.loadtxt, np.genfromtxt:
        show(f.__name__ + " np.str_ name", lambda: f(np.str_(path)))
for f in np.loadtxt, np.genfromtxt:
    n = f.__name__
    left(n + " then a failing item", f, Counted(["bad", OSError("x"), "2"]))
    left(n + " a failing item", f, Counted(["1", OSError("x"), "2"]))
    show(n + " None after bad", lambda: f(iter(["bad", None])))
    show(n + " read, no iter", lambda: f(type("F", (), {"read": lambda self: "3"})()))
    for x, k in [("1 2\n3 4\n", {}), ("1 2\n3 4\n", {"ndmin": 2}), ("1\n2\n", {"ndmin": 1}), ("1\n2\n", {"ndmin": 2}), ("1\n", {"ndmin": 1}), ("1 2\n", {"ndmin": 2}), ("1 2\n3 4\n", {"usecols": 0, "ndmin": 2})]:
        a = f(io.StringIO(x), **k)
        print(n, ascii(x), k, a.flags.owndata, a.base is None)
    for x in [[bytearray(b"12")], [1], [None], [b"12", "34"], ["12", bytearray(b"34")], ["1#2", "3 # 4 # 5"], ["1%2"]]:
        for k in [{}, {"comments": None}, {"comments": "#%"}, {"comments": b"#"}, {"comments": ["#", "%"]} if f is np.loadtxt else {}, {"delimiter": (1, 1)} if f is np.genfromtxt else {}, {"delimiter": 1, "comments": None} if f is np.genfromtxt else {}, {"delimiter": (1, 1), "comments": None} if f is np.genfromtxt else {}]:
            show("%s %r %r" % (n, x, k), lambda: f(x, **k))
for fv in {0: 2.5}, 7:
    show("genfromtxt every row rejected %r" % (fv,), lambda: np.genfromtxt(["1", "2"], usecols=3, filling_values=fv, invalid_raise=False))
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    try:
        print(np.genfromtxt(["1", "2"], usecols=3, filling_values={1: 2.5}, invalid_raise=False))
    except IndexError as e:
        print("genfromtxt every row rejected, a filling value for no column", e)
for h in 1.5, True, -1, None, "1", 0:
    show("genfromtxt skip_header %r" % (h,), lambda: np.genfromtxt(["1", "2", "3"], skip_header=h))
    show("loadtxt skiprows %r" % (h,), lambda: np.loadtxt(["1", "2", "3"], skiprows=h))
for c in "", ["", "#"], [], ("#",), ["#", " "], None:
    show("loadtxt comments %r" % (c,), lambda: np.loadtxt(["1 #x", "2"], comments=c, delimiter=" " if c == ["#", " "] else None))
