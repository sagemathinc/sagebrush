# np.loadtxt and np.genfromtxt of a list of lines, or of anything that gives them one by one, and np.dtype of a type
# code with its size written as C reads a number: recorded from NumPy 2.5.1 (#22455)
import itertools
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
