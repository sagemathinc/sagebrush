# NumPy's text readers and array printing where whitespace is Python's or C's, never JavaScript's \s and trim() nor
# str.splitlines' line ends (#22251).
# test/js-whitespace.test.ts runs this; js_whitespace_numpy_cases.out is `python3 -I` with CPython 3.14.10, NumPy 2.5.1.
import gzip
import io
import os
import tempfile
import warnings

import numpy as np

warnings.simplefilter("ignore")
CHARS = [9, 0xb, 0xc, *range(0x1c, 0x21), 0x85, 0xa0, 0x1680, 0x2003, 0x200b, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]


def show(label, f, chars=CHARS):
    # the characters of each result together, the character itself (or its escape) written as @
    seen = {}
    for n in chars:
        c = chr(n)
        try:
            r = f(c)
            r = "%s %r" % (r.dtype, r.tolist()) if isinstance(r, np.ndarray) else repr(r)
        except Exception as e:
            r = type(e).__name__ + " " + str(e)
        if n != 0x20:
            for t in (c, repr(c)[1:-1]):
                r = r.replace(t, "@")
        seen.setdefault(ascii(r), []).append("%04X" % n)
    for r, ns in seen.items():
        print(label, "->", r, ":", " ".join(ns))


def load(text, **kw):
    return np.loadtxt(io.StringIO(text), **kw)


def gen(text, **kw):
    return np.genfromtxt(io.StringIO(text), **kw)


show("loadtxt", lambda c: load("1%s2\n3 4\n" % c))
show("loadtxt around", lambda c: load("%s1 2%s\n3 4\n" % (c, c)))
show("loadtxt delimiter", lambda c: load("1%s,%s2\n3,4\n" % (c, c), delimiter=","))
show("loadtxt int", lambda c: load("1%s,%s2\n3,4\n" % (c, c), delimiter=",", dtype=int))
show("loadtxt complex", lambda c: load("1%s,%s2\n3,4\n" % (c, c), delimiter=",", dtype=complex))
show("loadtxt blank", lambda c: load("1 2\n%s\n3 4\n" % c))
show("loadtxt blank, delimiter", lambda c: load("1,2\n%s\n3,4\n" % c, delimiter=","))
show("genfromtxt", lambda c: gen("1%s2\n3 4\n" % c))
show("genfromtxt list", lambda c: np.genfromtxt(["1%s2" % c, "3 4"]))
show("genfromtxt delimiter", lambda c: gen("1%s,%s2\n3,4\n" % (c, c), delimiter=","))
show("genfromtxt int", lambda c: gen("1%s,%s2\n3,4\n" % (c, c), delimiter=",", dtype=int))
show("genfromtxt autostrip", lambda c: gen("1%s,%s2\n3,4\n" % (c, c), delimiter=",", autostrip=True))
show("genfromtxt blank", lambda c: gen("1,2\n%s\n3,4\n" % c, delimiter=","))
show("genfromtxt missing", lambda c: gen("1,%sx\n3,4\n" % c, delimiter=",", loose=False, missing_values="x"))

for text, kw in [("1,2\r\n3,4\r\n", {"delimiter": ","}), ("1,2\n\n3,4\n\n", {"delimiter": ","}), ("1 2\r3 4\r", {}),
                 ("1,2\n  # c\n", {"delimiter": ","}), ("1,2 # c\n# d\n3,4\n", {"delimiter": ","}), ("  # c\n3 4\n", {}),
                 ("1 2 \n", {"delimiter": " "}), ("1\t2\t\n", {"delimiter": "\t"}), ("1_0 2\n", {}), ("\u0661 2\n", {}),
                 ("1.5 2\n", {"dtype": int}), ("+1 -2\n", {"dtype": int}), ("1 2\n3\n", {}), ("nan -inf\n1e3 .5\n", {}),
                 ("1 2 x\n3 4 y\n", {"usecols": (0, 1)})]:
    show("loadtxt %a %r" % (text, kw), lambda c: load(text, **kw), [32])
for text, kw in [("1,2\r\n\r\n3,4\r\n", {"delimiter": ","}), ("1,2\r3,4\r", {"delimiter": ","}), ("1 2\r3 4\r", {}),
                 ("12\r\n34\r\n", {"delimiter": 1}), ("12\n  \n34\n", {"delimiter": 1}), ("12\n\n34\n", {"delimiter": [1, 1]}),
                 ("\t\n1\t2\n", {"delimiter": "\t"}), (" 1 2\n", {"delimiter": " "}), ("1, x\n", {"delimiter": ",", "loose": False}),
                 ("1,  \n3,4\n", {"delimiter": ",", "dtype": None}), (" True ,False\n", {"delimiter": ",", "dtype": bool, "autostrip": True})]:
    show("genfromtxt %a %r" % (text, kw), lambda c: gen(text, **kw), [32])
show("genfromtxt one item", lambda c: np.genfromtxt(["1 2\n3 4"]), [32])

# (a file is read with universal newlines)
path = os.path.join(tempfile.mkdtemp(), "a.txt")
for data in [b"1,2\r3,4\r", b"1,2\r\n3,4", b"1,2\x0b\n3,4\n", b"1,2\x1c\n3,4\n"]:
    with open(path, "wb") as f:
        f.write(data)
    show("file %r" % data, lambda c: [np.loadtxt(path, delimiter=",").tolist(), np.genfromtxt(path, delimiter=",").tolist()], [32])

# (and each other source by its own: a .gz read as a file is, an open file and a StringIO by their newline settings)
for data in ["1 2\r3 4\r", "1 2\r\n3 4\r\n", "1 2\r\r\n3 4", "1 2\n\n3 4\n"]:
    with gzip.open(path + ".gz", "wb") as f:
        f.write(data.encode())
    with open(path, "w", newline="") as f:
        f.write(data)
    for name, source in [("gz", lambda: path + ".gz"), ("open", lambda: open(path)), ("open newline=''", lambda: open(path, newline="")), ("open rb", lambda: open(path, "rb")),
                         ("BytesIO", lambda: io.BytesIO(data.encode())), ("StringIO", lambda: io.StringIO(data)), ("StringIO newline=''", lambda: io.StringIO(data, newline=""))]:
        for reader in [np.loadtxt, np.genfromtxt]:
            show("%s %r %s" % (reader.__name__, data, name), lambda c: reader(source()), [32])

# a printed array's line ends stripped as str.rstrip() does
show("array2string", lambda c: np.array2string(np.arange(12), separator="," + c, max_line_width=20))
show("array2string rows", lambda c: np.array2string(np.arange(4).reshape(2, 2), separator="," + c))

# complex text (#22455): genfromtxt takes what complex() takes ("i" is no unit, inf and infj are infinite), loadtxt a lower-case j
# with a number before it; loadtxt's delimiter is one character
for s in ["1i", "2+3i", "1j", "2+3j", "(1+2j)", "1J", "i", "j", "+j", "inf", "infj", "nan", "1+infj", "1+J"]:
    for f in [np.genfromtxt, np.loadtxt]:
        try:
            r = repr(f(io.StringIO(s), dtype=complex, delimiter=","))
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
        print(f.__name__, repr(s), r)
for d in ["ab", ", ", "", "\n", "\r", b",", ",", 5, (3,)]:
    try:
        r = np.loadtxt(io.StringIO("1,2\n3,4"), delimiter=d).tolist()
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print("delimiter", repr(d), r)

# loadtxt's complex grammar is its C reader's own: a sign after the +, parentheses, whitespace beside those only
for s in ["1+-2j", "1++2j", "1--2j", "1-+2j", "(\vj)", "(\fj)", "( 1j )", "(1)", " (1+2j) ", "( 1+2j", "1+2j)", "()", "(", "1 +2j", "1+ 2j", "1+2", "1e2j", "1e",
          ".5-.5j", ".j", "inf+nanj", "-Infinityj", "infinit", "1_0j", "\u0661j", "1.j", "((1))", "-1j", "1j2"]:
    try:
        r = repr(np.loadtxt(io.StringIO(s), dtype=complex, delimiter=","))
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print("loadtxt complex", ascii(s), r)


# whatever ends an open file's lines ends them here: its class's iteration, its newline setting
class Unseekable(io.StringIO):
    def seekable(self):
        return False


class Upper(io.StringIO):
    def __next__(self):
        return super().__next__().replace("x", "1")


def begun(f):
    next(f)
    return f


for data in ["1 2\r3 4\r", "1 2\n3 4\n", "1 2\r\n3 4\r\n", "1 2\n3 4\r5 6\n", "x 2\nx 4\n", ""]:
    with open(path, "w", newline="") as f:
        f.write(data)
    sources = [("unseekable", lambda: Unseekable(data, newline="")), ("upper", lambda: Upper(data))]
    sources += [("open %r" % n, lambda n=n: open(path, newline=n)) for n in (None, "", "\n", "\r", "\r\n")]
    sources += [("StringIO %r" % n, lambda n=n: io.StringIO(data, newline=n)) for n in (None, "", "\n", "\r", "\r\n")]
    if data:
        sources += [("begun file", lambda: begun(open(path))), ("begun StringIO", lambda: begun(io.StringIO(data))), ("begun rb", lambda: begun(open(path, "rb")))]
    for name, source in sources:
        for reader in [np.loadtxt, np.genfromtxt]:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                try:
                    r = reader(source()).tolist()
                except Exception as e:
                    r = type(e).__name__
            print(reader.__name__, repr(data), name, r)

# a comment ends its line, a \r in it too; an error names the file's column; bytes are latin1; a fixed-width field keeps the newline it reaches
for text, kw in [("# first\r# second\n42", {}), ("1 # a\rb\n2", {}), ("1\r2 # a\n", {}), ("a\rb\n1", {"skiprows": 1}),
                 ("1,2,x", {"delimiter": ",", "usecols": [2]}), ("1,2,x", {"delimiter": ",", "usecols": [0, -1]}), ("x,2,3", {"delimiter": ",", "usecols": -3}),
                 ("1,2\n3,4,x\n", {"delimiter": ",", "usecols": [-1]})]:
    show("loadtxt %a %r" % (text, kw), lambda c: load(text, **kw), [32])
for data in [b"1\xa02\n", b"1 2 # \xe9\n"]:
    print(data, np.loadtxt(io.BytesIO(data)).tolist(), np.genfromtxt(io.BytesIO(data)).tolist(), np.genfromtxt([data]).tolist())
for text, kw in [("1\n2\n", {"delimiter": [2]}), ("1\n2\n", {"delimiter": [2], "autostrip": True}), ("1\n2", {"delimiter": [2]}), ("1#c\n2\n", {"delimiter": [2]}),
                 ("12\n34\n", {"delimiter": [1, 1]}), ("1\r\n2\r\n", {"delimiter": [3]}), ("1\n2\n", {"delimiter": 2}), ("1\n\n2\n", {"delimiter": [2]})]:
    seen = []
    np.genfromtxt(io.StringIO(text, newline=""), converters={0: lambda s: seen.append(s) or float(len(s))}, **kw)
    print("genfromtxt converter", repr(text), kw, seen)

# a negative usecols is counted from the end of the first row, for every row
for text, u in [("1 2\n3 4 5\n", -1), ("1 2\n3 4 5\n", (0, -1)), ("1 2 3\n4 5 6 7\n", (-1, -3)), ("1 2 3\n4 5\n", -1), ("1\n2 3\n", -1)]:
    show("genfromtxt %a usecols=%r" % (text, u), lambda c: gen(text, usecols=u), [32])

# a line end before a comment isn't the line's own; a comment of several characters is cut off first
for text, kw in [("1\r#c\n2\n", {}), ("1\r#c\n2\n", {"delimiter": ","}), ("1\r//c\n2\n", {"comments": "//"}), ("1\r2//c\n", {"comments": "//"}), ("1//c\r2\n3", {"comments": "//"}),
                 ("1 #\n2 #c", {}), ("#\r\n1", {}), ("\r#\n1", {})]:
    show("loadtxt %a %r" % (text, kw), lambda c: load(text, **kw), [32])

# genfromtxt's encoding reads bytes and a path; without it bytes are latin1
for enc in [None, "bytes", "utf-8", "latin1", "utf-8-sig", "cp1252"]:
    for data in ["1\u00e92\u00e93\n4\u00e95\u00e96\n".encode(), b"\xef\xbb\xbf1 2\n3 4\n", b"1\xe92\n"]:
        with open(path, "wb") as f:
            f.write(data)
        for name, source in [("path", lambda: path)] * (enc != "bytes") + [("rb", lambda: open(path, "rb")), ("BytesIO", lambda: io.BytesIO(data)), ("list", lambda: data.splitlines(True))]:
            try:
                r = np.genfromtxt(source(), delimiter=None if b" " in data else "\u00e9", encoding=enc, converters={0: lambda s: float(len(s))}).tolist()
            except Exception as e:
                r = type(e).__name__
            print("encoding", enc, name, data, r)

# a file read as utf-16 begins with its mark
for enc in ["utf-16", "UTF_16", "utf-16-le", "utf-32"]:
    for data in [b"1 2\n3 4\n", "1 2\n3 4\n".encode("utf-16"), "1 2\n3 4\n".encode("utf-16-le"), "\ufeff1 2\n".encode("utf-16-be"), "1 2\n".encode("utf-32"), b""]:
        with open(path, "wb") as f:
            f.write(data)
        with gzip.open(path + ".gz", "wb") as f:
            f.write(data)
        for p in [path, path + ".gz"]:
            try:
                r = np.genfromtxt(p, encoding=enc).tolist()
            except Exception as e:
                r = type(e).__name__
            print("encoding", enc, data[:8], p[-3:] == ".gz", r)

# usecols is read once, whatever gives it: a map's or a generator's columns hold for the rows read field by field too
for text in ["sample_1,10,20\n", "a,1,2\nb_c,3,4\n", "\u00e9,1,2\n"]:
    for name, cols in [("map", lambda: map(int, "12")), ("generator", lambda: (c for c in (2, -2))), ("iter", lambda: iter([1])), ("range", lambda: range(1, 3)), ("array", lambda: np.array([1, 2])), ("int64", lambda: np.int64(2)), ("tuple", lambda: (2,))]:
        for reader in [np.loadtxt, np.genfromtxt]:
            print("usecols", reader.__name__, ascii(text), name, reader(io.StringIO(text), delimiter=",", usecols=cols()).tolist())
try:
    np.loadtxt(io.StringIO("a_b,1,x\n"), delimiter=",", usecols=map(int, "12"))
except ValueError as e:
    print(e)
for s in ["(\xa01j)", "\u20031+2j\xa0", "(1_0j)", "(\u0661j)", "1\xa0+2j"]:
    show("loadtxt complex %a" % s, lambda c: load(s, dtype=complex, delimiter=","), [32])
