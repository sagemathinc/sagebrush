# Text and binary I/O as NumPy's: loadtxt, genfromtxt, savetxt, fromstring, fromfile, ndarray.tofile.
# What Sagebrush's numpy refuses (an int64 past 2**53, a big-endian dtype, bzip2 files) is checked as
# "NumPy's value or the refusal", never a wrong value.
import io
import os
import re
import tempfile
import warnings

import numpy as np

D = tempfile.mkdtemp()


def path(name, data=None):
    p = os.path.join(D, name)
    if data is not None:
        with open(p, "wb") as f:
            f.write(data)
    return p


def raw(name):
    with open(os.path.join(D, name), "rb") as f:
        return f.read()


def L(s, **k):
    return np.loadtxt(io.StringIO(s), **k)


def G(s, **k):
    return np.genfromtxt(io.StringIO(s), **k)


def S(X, **k):
    f = io.StringIO()
    np.savetxt(f, X, **k)
    return f.getvalue()


def fmt(v):
    if isinstance(v, np.ndarray):
        if v.dtype.kind in "OU":
            return "%s %s %r" % (v.dtype, v.shape, v.tolist())
        return "%s %s %s" % (v.dtype, v.shape, v.tobytes().hex())
    if isinstance(v, tuple):
        return "(" + ", ".join(fmt(x) for x in v) + ")"
    return repr(v)


# Not compared, where sagebrush's answer is another: files opened in text mode (refused here, in words), text that
# genfromtxt or a gzip file refuses in other words, the place of the file after some text that is no number, converters
# whose results are arrays or complex numbers, UTF-32 text that isn't any (NumPy: SystemError), and what
# design/python-deviations.md lists: text that NumPy takes for a number though it is none.
DIFFERENT = set("""
    13d 15a 15b 15c 15e 40s 41a 41b 41e 41i 42a 42b 42c 53a 53b 54a 560 561 570 571 580 581 62f 67k 67l 67n 67o
    68a 68b 68c 68d 68e 68f 690 691 692 72a 72b 74d 75a 75b 75c 75d 75e 75f 76a 76b 76c 76d 76e 76f 76g 780 781
    791 802 81a 81b 81c 81d 81e 81f 81g 82a 82b 82d 82f 82g 82h 82i 82k 82l 82m 82n 830 831 832 833 834 835 836
    837 85a 85b 860 861 862 863 864 870 871 872 873 874 880 881 882 883 890 891 892 90a 90b 91 920 921 922 923
    9a 9942 1164 9952 10131 10191 10280-1 102801 102802 10282-1 102821 102822 1031-11 103111 103121 103151""".split())


def show(label, f):
    if label in DIFFERENT:
        return
    # (the warnings are not compared: sagebrush gives no floating-point ones yet)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            r = fmt(f())
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    out = label + " " + r
    print(re.sub(r" at 0x[0-9a-f]+", "", out).replace("_io.", "io.").replace(D, "D"))


def exact_or_refused(f, want):
    try:
        return f() == want
    except NotImplementedError:
        return True


# 1: integers and text read as themselves, never through a float
show("1a", lambda: L("1.9", dtype=int))
show("1b", lambda: L("1e2", dtype=int))
show("1c", lambda: L("0.5", dtype=bool))
show("1d", lambda: L("1_2"))
show("1e", lambda: L("01", dtype="U2"))
show("1f", lambda: L("x", dtype="U1"))
show("1g", lambda: L("01", dtype="O"))
show("1h", lambda: L("-1", dtype="uint8"))
show("1i", lambda: L("128", dtype="int8"))
show("1j", lambda: L("2 0 -3", dtype=bool))
show("1k", lambda: L("9007199254740992", dtype="int64"))
print("1l", exact_or_refused(lambda: int(L("9007199254740993", dtype="int64")), 9007199254740993))
print("1m", exact_or_refused(lambda: int(L("18446744073709551615", dtype="uint64")), 18446744073709551615))
show("1n", lambda: L("abc def", dtype="U"))
# 2, 3: genfromtxt's usecols
show("2a", lambda: G("1\n2 3", usecols=-1))
show("2b", lambda: G("1 2\n3", usecols=-1))
show("3a", lambda: G("1", usecols=[]))
show("3b", lambda: G("1", usecols=[], dtype=None))
# 4, 5: max_rows counts rows kept; the stream is read no further
show("4a", lambda: G("1 2\n3\n4 5", max_rows=2, invalid_raise=False))
s = io.StringIO("1\n2\n3\n")
show("5a", lambda: (np.genfromtxt(s, max_rows=1), s.tell()))
s = io.StringIO("1\n2\n3\n")
show("5b", lambda: (np.loadtxt(s, max_rows=1), s.tell()))
# 6: ndmin
show("6a", lambda: G("1\n2", ndmin=2))
show("6b", lambda: G("1 2", ndmin=2))
show("6c", lambda: G("1", usecols=[1], invalid_raise=False, ndmin=2))
# 7: bytes delimiter and comments
show("7a", lambda: G("1,2", delimiter=b","))
show("7b", lambda: G("1#x", comments=b"#"))
# 8, 9, 10: converters
show("8a", lambda: G(" 1 ,2", delimiter=",", converters={0: lambda s: float(len(s))}))
show("9a", lambda: G("1", encoding="bytes", converters={0: lambda s: float(isinstance(s, bytes))}))
show("9b", lambda: np.genfromtxt(io.BytesIO(b"1#\xe9"), encoding="latin1"))
show("10a", lambda: G("1", converters={0: lambda s: 7}))
show("10b", lambda: G("x", dtype=None, converters={0: lambda s: 7}))
calls = []


def count(s):
    calls.append(s)
    return int(s) + 1


show("10c", lambda: (G("1\n2", converters={0: count}), tuple(calls)))
# 11: complex fields as Python's complex reads them
show("11a", lambda: G("1+infj", dtype=complex))
show("11b", lambda: G("1i", dtype=complex))
show("11c", lambda: G("1i", dtype=complex, loose=False))
# 12: a big-endian dtype: NumPy's bytes or the refusal
print("12a", exact_or_refused(lambda: L("1", dtype=">i4").tobytes().hex(), "00000001"))
print("12b", exact_or_refused(lambda: G("1", dtype=">i4").tobytes().hex(), "00000001"))
show("12c", lambda: L("x", dtype=">i4"))
# 13: the sign of a NaN
show("13a", lambda: L("-nan"))
show("13b", lambda: G("-nan"))
show("13c", lambda: L("-nan", dtype=complex))
show("13d", lambda: np.array([float("-nan"), complex("1-nanj").imag]))
# 14: a vertical tab is whitespace, not a line break
show("14a", lambda: L("1 2\v3 4"))
show("14b", lambda: G("1 2\v3 4"))
show("14c", lambda: L("1 2\f3 4\x1c5"))
show("14d", lambda: np.loadtxt(b"1 2\v3 4\n5 6\v7 8".splitlines(True)))
show("14e", lambda: L("1 2\r3 4"))


# 15: like=


class Override:
    def __array_function__(self, func, types, args, kwargs):
        return "dispatched " + func.__name__ + " " + ",".join(sorted(kwargs))


show("15a", lambda: G("1", like=Override()))
show("15b", lambda: L("1", like=Override()))
show("15c", lambda: G("1", like=1))
show("15d", lambda: L("1", like=np.array(1)))
show("15e", lambda: np.fromstring("1 2", sep=" ", like=Override()))
# 16, 17, 18: savetxt's encoding, compression, ranks
show("16a", lambda: (np.savetxt(path("l1.txt"), [1], fmt="%d", header="\xe9", encoding="latin1"), raw("l1.txt")))
show("16b", lambda: (np.savetxt(path("u8.txt"), [1], fmt="%d", header="\xe9"), raw("u8.txt")))
show("16c", lambda: (np.savetxt(path("l2.txt"), [[1]], encoding="latin1", header="\U0001f600"), raw("l2.txt")))
show("16d", lambda: (np.savetxt(path("g.txt.gz"), [1.5, 2], fmt="%g"), raw("g.txt.gz")[:2], np.loadtxt(path("g.txt.gz"))))


def bz2_save():
    np.savetxt(path("b.txt.bz2"), [1], fmt="%d")
    return raw("b.txt.bz2")[:3]


print("17a", exact_or_refused(bz2_save, b"BZh"))
show("18a", lambda: S(np.ones((1, 1, 1)), fmt="%s"))
show("18b", lambda: S(np.array(1)))
# 19, 20, 21: fromstring, fromfile, tofile
show("19a", lambda: np.fromstring("1", sep=" "))
show("19b", lambda: np.fromstring("1"))
show("19c", lambda: np.fromstring("1, 2 ,3", dtype=int, sep=","))
show("19d", lambda: np.fromstring("1 2 x", sep=" "))
show("19e", lambda: np.fromstring("1 2 x", sep=" ", count=2))
show("19f", lambda: np.fromstring("1e5,2.,.5,-inf,nan", sep=","))
show("19g", lambda: np.fromstring("1+2j 3j -1-1j 2", dtype=complex, sep=" "))
show("19h", lambda: np.fromstring("300 -1 70000", dtype="int16", sep=" "))
show("19i", lambda: np.fromstring("1 0 2", dtype=bool, sep=" "))
show("19j", lambda: np.fromstring("1", dtype="U4", sep=" "))
show("19k", lambda: np.fromstring("1", dtype="O", sep=" "))
show("19l", lambda: np.fromstring(b"1\xc3\xa92", sep="\xe9"))
show("19m", lambda: np.fromstring(5, sep=" "))
show("20a", lambda: np.fromfile(path("one.bin", b"\x01"), dtype="uint8"))
show("20b", lambda: np.fromfile(path("one.txt", b"1"), sep=" ", dtype="int32"))
show("20c", lambda: np.fromfile(path("i16.bin", b"\x01\x00\x02\x00\x03"), dtype="int16"))
show("20d", lambda: np.fromfile(path("i16.bin"), dtype="int16", offset=2, count=5))
show("20e", lambda: np.fromfile(path("one.txt"), sep=" ", offset=1))
show("20f", lambda: np.fromfile(io.BytesIO(b"\x01"), dtype="uint8"))
show("20g", lambda: np.fromfile(path("one.bin"), dtype="O"))


def from_open(data, start, **k):
    with open(path("open.dat", data), "rb") as f:
        f.seek(start)
        return np.fromfile(f, **k), f.tell()


show("20h", lambda: from_open(b"\x00\x01\x02\x03\x04\x05\x06\x07", 1, dtype="int8", count=3))
show("20i", lambda: from_open(b"4294967295\n0001\n+3\n", 0, dtype="int32", sep="\n", count=1))
show("20j", lambda: from_open(b"1.5, 2.5, 3.5", 0, sep=","))
show("21a", lambda: (np.array([1], dtype="uint8").tofile(path("t1.bin")), raw("t1.bin")))
show("21b", lambda: (np.array([1], dtype="uint8").tofile(path("t2.txt"), sep=","), raw("t2.txt")))
show("21c", lambda: (np.arange(6, dtype="int16").reshape(2, 3).T.tofile(path("t3.bin")), raw("t3.bin")))
show("21d", lambda: (np.array([1.5, 2.25], dtype="float32").tofile(path("t4.txt"), sep=" ", format="%r"), raw("t4.txt")))
show("21e", lambda: (np.array([[1, 2], [3, 4]]).tofile(path("t5.txt"), sep="\xe9", format="%03d"), raw("t5.txt")))
show("21f", lambda: np.array([1]).tofile(io.BytesIO()))
show("21g", lambda: np.fromfile(path("t1.bin"), dtype="uint8"))
# 22: loadtxt's keywords
show("22a", lambda: L("1\n2", max_rows=1))
show("22b", lambda: L("x", converters=lambda s: 7))
show("22c", lambda: L("x y", converters={-1: lambda s: 7, 0: lambda s: 3}))
show("22d", lambda: L("x y", converters={2: lambda s: 7}))
show("22e", lambda: L('"1"', quotechar='"'))
show("22f", lambda: L('"1,2",3', quotechar='"', delimiter=",", dtype="U"))
show("22g", lambda: L('"a""b"', quotechar='"', dtype="U"))
show("22h", lambda: np.loadtxt(io.BytesIO(b"1#\xe9"), encoding="latin1"))
show("22i", lambda: L("1", converters={0: lambda s: float(isinstance(s, bytes))}, encoding="bytes"))
# 23: line iterables
show("23a", lambda: np.loadtxt(["1"]))
show("23b", lambda: np.loadtxt(iter(["1 2", "3 4"])))
show("23c", lambda: np.loadtxt([b"1"]))
show("23d", lambda: np.loadtxt(["1\n2"]))
show("23e", lambda: np.loadtxt(5))
# 24, 25: warnings
show("24a", lambda: L(""))
show("24b", lambda: L("", ndmin=2))
show("25a", lambda: G("1e40", dtype="float32"))
show("25b", lambda: G("1e40 1e40\n1 1e40", dtype="float32"))
show("25c", lambda: L("1e40", dtype="float32"))
# 26 to 29: savetxt's formats, complex values, binary streams, errors
show("26a", lambda: S([[1, 2]], fmt=["%d", "%02d"], delimiter=","))
show("26b", lambda: S([[1, 2]], fmt="%d,%02d"))
show("26c", lambda: S([], fmt="%d %d"))
show("26d", lambda: S([[1, 2]], fmt=["%d"]))
show("27a", lambda: S([1j]))
show("27b", lambda: S([1j], fmt="%f%+fj"))
show("27c", lambda: S([1j], fmt="%s"))
show("27d", lambda: S(np.array([1 - 2j], dtype="complex64"), fmt="%r"))


def save_bytes(X, **k):
    f = io.BytesIO()
    np.savetxt(f, X, **k)
    return f.getvalue()


show("28a", lambda: save_bytes([1], fmt="%d"))
show("28b", lambda: save_bytes([1], fmt="%d", header="\xe9"))
show("29a", lambda: S([float("nan")], fmt="%d"))
show("29b", lambda: S([float("inf")], fmt="%d"))
show("29c", lambda: "%d" % float("nan"))
show("29d", lambda: np.savetxt(None, [1]))
# 31, 32: empty input, float32 text
show("31a", lambda: S([]))
show("32a", lambda: S(np.array([1.2], dtype="float32"), fmt="%s"))
show("32b", lambda: S(np.array([1], dtype="int8"), fmt="%r"))
# more of loadtxt's parser: column counts, column indices, controls, skiprows
show("40a", lambda: L("1\n2 3"))
show("40b", lambda: L("1", usecols=1))
show("40c", lambda: L("1 2\n3 4 5", usecols=-1))
show("40d", lambda: L("1 ", delimiter=" "))
show("40e", lambda: L("1,2\n,\n3,4", delimiter=","))
show("40f", lambda: L("j", dtype=complex))
show("40g", lambda: L("(1+2j) 3-1j", dtype=complex))
show("40h", lambda: L("1% note", comments=["#", "%"]))
show("40i", lambda: L("1", delimiter=""))
show("40j", lambda: L("1::2", delimiter="::"))
show("40k", lambda: L("1", comments=""))
show("40l", lambda: L("1", skiprows=-1))
show("40m", lambda: L("1", skiprows=0.5))
show("40n", lambda: L("#c\nx\n1", skiprows=1))
show("40o", lambda: L("1 2", usecols=1.0))
show("40p", lambda: L("1", delimiter="#"))
show("40q", lambda: L("1,2", comments=[",", "#"], delimiter=","))
show("40r", lambda: L("x", converters=lambda s: 1 / 0))
show("40s", lambda: np.loadtxt(path("nofile.txt")))
show("40t", lambda: np.loadtxt(path("crlf.txt", b"1 2\r\n3 4\r\n")))
show("40u", lambda: L('"a\nb"', quotechar='"', dtype="U"))
# genfromtxt: text columns, upgrades, NumPy's own errors
show("41a", lambda: G("a b\nc d", dtype=None))
show("41b", lambda: G("1,2", delimiter=",", dtype=str))
show("41c", lambda: G("1.5 2\n3 4.5", dtype=None))
show("41d", lambda: G("1 x", dtype=None, converters={1: lambda s: 2}))
show("41e", lambda: G("1,2\nNA,X\n", dtype=None, delimiter=",", loose=False))
show("41f", lambda: G("1.0", dtype="uint8"))
show("41g", lambda: G("1", comments=""))
show("41h", lambda: G("1,NA\n", delimiter=",", missing_values="NA", filling_values={5: 7}))
show("41i", lambda: G("1,\n2,", delimiter=",", dtype=None))
# gzip files: every member, and gzip's errors
show("42a", lambda: np.loadtxt(path("bad.gz", b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x02\xff3\xe4\x02\x00R\xfcQg\x02\x00\x00\x00")))
show("42b", lambda: np.loadtxt(path("short.gz", b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x02\xff3\xe4\x02\x00")))
show("42c", lambda: np.loadtxt(path("plain.gz", b"1\n")))
# the review's cases: arguments checked before a file is touched, converters' results, raw file bytes,
# fromfile's float scan and position, reading only as far as max_rows, one byte order mark, star imports
keep = path("keep.bin", b"keep")
show("50a", lambda: np.array([1, 2], dtype="u1").tofile(keep, sep=1))
show("50b", lambda: np.array([1, 2], dtype="u1").tofile(keep, sep=",", format=1))
show("50c", lambda: np.array([1, 2], dtype="u1").tofile(keep, sep="\x00"))
show("50d", lambda: raw("keep.bin"))
show("51a", lambda: L("x", dtype="int8", converters=lambda s: 128))
show("51b", lambda: L("x", dtype="uint8", converters=lambda s: -1))
show("51c", lambda: L("x", dtype="int8", converters=lambda s: 7.9))
show("51d", lambda: L("x", dtype="float32", converters=lambda s: 1e40))
show("52a", lambda: L("a b\nc d", dtype=object, converters=lambda s: (s, len(s))))


def from_text_handle():
    with open(path("crlf.bin", b"A\r\nB"), "r") as f:
        return np.fromfile(f, dtype="u1", count=2), f.tell()


show("53a", from_text_handle)


def to_text_handle():
    with open(path("th.txt"), "w") as f:
        f.write("ab")
        np.array([1, 2], dtype="u1").tofile(f)
    return raw("th.txt")


show("53b", to_text_handle)
show("54a", lambda: np.fromfile(path("s1.txt", b"1e,3"), sep=","))
show("54b", lambda: np.fromfile(path("s2.txt", b"j,3"), dtype=complex, sep=","))
show("54c", lambda: np.fromfile(path("s3.txt", b"1 2 3j 4+5j"), dtype=complex, sep=" "))
show("54d", lambda: np.fromfile(path("s4.txt", b"inf,-nan,.,3"), sep=","))


def position_after_error(dtype):
    with open(path("s5.txt", b"1,x,3"), "rb") as f:
        try:
            np.fromfile(f, sep=",", dtype=dtype)
        except ValueError as e:
            return str(e), f.tell(), f.read()


show("55a", lambda: position_after_error(float))
show("55b", lambda: position_after_error(int))
import struct as _struct  # noqa: E402
import zlib as _zlib  # noqa: E402


def gz_member(d):
    c = _zlib.compress(d)
    return b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff" + c[2:-4] + _struct.pack("<II", _zlib.crc32(d), len(d))


broken = path("broken.gz", gz_member(b"1\n" * 16384) + gz_member(b"2\n")[:-8])
bad_utf8 = path("bad.txt", b"1\n" * 25001 + b"\xff\n")
for k, f in enumerate((np.loadtxt, np.genfromtxt)):
    show("56%d" % k, lambda: (f(broken, max_rows=1), f(bad_utf8, max_rows=1)))
    show("57%d" % k, lambda: f(broken))
    show("58%d" % k, lambda: f(bad_utf8))
show("59a", lambda: (np.savetxt(path("sig.gz"), [1, 2], header="header", fmt="%d", encoding="utf-8-sig"), _zlib.decompress(raw("sig.gz"), 31)))
show("59b", lambda: (np.savetxt(path("u16.gz"), [1, 2], header="h", fmt="%d", encoding="utf-16"), _zlib.decompress(raw("u16.gz"), 31)))
show("59c", lambda: np.loadtxt(path("u16.txt", "1 2\n3 4\n".encode("utf-16")), encoding="utf-16"))
star = {}
exec("from numpy import *", star)
show("60a", lambda: [n in star for n in ("loadtxt", "genfromtxt", "savetxt", "fromstring", "fromfile")])
show("61a", lambda: np.fromstring("1\x002", sep="\x00"))
show("61b", lambda: np.fromfile(path("one.txt"), sep="a\x00"))
# the third review's cases: integer setitem of a converter's result, decoding in pieces (one gzip member, UTF-16),
# BOM aliases, the position after a scan error, text handles, fromstring's argument, byte-string names, str setitem
# of bytes, a converter's object result in genfromtxt, a lone surrogate


class MyInt(int):
    pass


class Index:
    def __init__(self, v):
        self.v = v

    def __index__(self):
        return self.v


class IntOnly:
    def __int__(self):
        return 128


for k, (dt, v) in enumerate([("int8", MyInt(128)), ("int8", Index(128)), ("int8", IntOnly()), ("int8", np.int16(300)),
                             ("int8", np.int16(-128)), ("uint8", np.int16(-1)), ("uint8", np.float64(255)), ("uint8", MyInt(-1)),
                             ("int8", MyInt(5)), ("int8", 300.0), ("int64", np.uint64(2**64 - 1)), ("int8", Index(-3))]):
    show("62%s" % "abcdefghijkl"[k], lambda: L("x", dtype=dt, converters=lambda s: v))


def err_type(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


one_gz = path("one.gz", gz_member(b"1\n" * 25001 + b"\xff\n"))
u16_odd = path("u16odd.txt", ("1\n" * 25001).encode("utf-16") + b"\x00")
for k, f in enumerate((np.loadtxt, np.genfromtxt)):
    show("63%d" % k, lambda: (f(one_gz, max_rows=1), f(u16_odd, max_rows=1, encoding="utf-16"), f(u16_odd, max_rows=1, encoding="UTF16")))
    show("64%d" % k, lambda: (err_type(lambda: f(one_gz)), err_type(lambda: f(u16_odd, encoding="utf-16"))))
pair = "a" * 4094 + "\U0001F600\n" + "b" * 3 + "\n"
for k, enc in enumerate(("utf-16", "utf-16-le", "utf-16-be", "utf-32", "UTF_32BE", "u16")):
    show("65%d" % k, lambda: [(len(s), ord(s[-1])) for s in np.loadtxt(path("pair%d.txt" % k, pair.encode(enc)), dtype=str, encoding=enc).tolist()])
show("65z", lambda: np.loadtxt(path("be.txt", b"\xfe\xff\x001\x00 \x002"), encoding="utf-16"))
show("66a", lambda: (np.savetxt(path("U16.gz"), [1, 2], header="header", fmt="%d", encoding="UTF16"), _zlib.decompress(raw("U16.gz"), 31)))
show("66b", lambda: (np.savetxt(path("U32.gz"), [1], fmt="%d", encoding="utf_32"), _zlib.decompress(raw("U32.gz"), 31)))


def scan_position(data, dtype, **k):
    with open(path("s6.txt", data), "rb") as f:
        try:
            r = np.fromfile(f, sep=",", dtype=dtype, **k)
        except ValueError as e:
            r = str(e)
        return r, f.tell(), f.read()


for k, (data, dt) in enumerate([(b"1+2,3", complex), (b"1,  -q", float), (b"1+", complex), (b"1+q", complex), (b"1-2x,3", complex),
                                (b"1,+", float), (b"1, -q", int), (b"1,-", int), (b"1, -q", bool), (b"1, -", complex), (b"1,j", complex),
                                (b"1,+-2j,3", complex), (b"1,1.e", float)]):
    show("67%s" % "abcdefghijklm"[k], lambda: scan_position(data, dt))
show("67n", lambda: scan_position(b"1+2,3", complex, count=1))
show("67o", lambda: scan_position(b"1+2", complex, count=1))


def from_text_handle_rest(data, newline=None):
    with open(path("crlf2.bin", data), "r", newline=newline) as f:
        return np.fromfile(f, dtype="u1", count=2), f.tell(), f.read()


show("68a", lambda: from_text_handle_rest(b"A\r\nB"))
show("68b", lambda: from_text_handle_rest(b"AB\r\nC"))
show("68c", lambda: from_text_handle_rest(b"A\r\nB", newline=""))


def to_text_handle_raw(enc, text=""):
    with open(path("th2.txt"), "w", encoding=enc) as f:
        f.write(text)
        np.array([1, 2]).tofile(f, sep=",")
        f.write("x")
    return raw("th2.txt")


show("68d", lambda: to_text_handle_raw("utf-16-le"))
show("68e", lambda: to_text_handle_raw("utf-16-le", "ab"))
show("68f", lambda: to_text_handle_raw("utf-8", "ab"))
import array as _array  # noqa: E402
for k, s in enumerate((bytearray(b"1 2"), memoryview(b"1 2"), _array.array("b", b"1 2"), 5)):
    show("69%d" % k, lambda: np.fromstring(s, sep=" "))
bname = path("bname.bin", b"\x07").encode()
show("70a", lambda: np.fromfile(bname, dtype="u1"))
show("70b", lambda: (np.array([7, 8], dtype="u1").tofile(path("bname2.bin").encode()), raw("bname2.bin")))
show("70c", lambda: (np.array([7, 8], dtype="u1").tofile(path("bname3.bin").encode(), sep=","), raw("bname3.bin")))
for k, (dt, v) in enumerate([("U3", b"abc"), ("U2", b"abc"), ("U", b"abc"), ("U3", b"\xffbc"), ("U3", 12)]):
    show("71%d" % k, lambda: L("x", dtype=dt, converters=lambda s: v))


class Marker:
    def __index__(self):
        return 1


show("72a", lambda: (lambda r: (r.dtype, r.shape, type(r.item()).__name__))(G("1", dtype="u1", converters={0: lambda s: Marker()})))
show("72b", lambda: (lambda r: (r.dtype, r.shape, type(r.item()).__name__))(G("1", dtype=None, converters={0: lambda s: Marker()})))
show("73a", lambda: np.fromfile(path("sur.bin", b"\x00\xd8\x00\x00"), dtype="U1"))
show("73b", lambda: np.fromfile(path("sur2.bin", b"a\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00a\x00\x00\x00"), dtype="U2"))
# 74: a converter's sequence or Python complex is not an element; a NumPy complex scalar is cast with a warning
for k, (dt, v) in enumerate([("i1", np.array([128])), ("f8", np.array([1.5])), ("U3", [5]), ("?", np.array([1])), ("f8", 1 + 2j),
                             ("i1", 1 + 0j), ("c16", 1 + 2j), ("i8", np.complex128(5 + 1j)), ("f4", np.complex128(300)),
                             ("i1", np.complex128(300)), ("u1", np.complex64(5 + 1j)), ("f8", np.array(1 + 2j))]):
    show("74%s" % "abcdefghijkl"[k], lambda: L("x", dtype=dt, converters=lambda s: v))
# 75: the text handles' raw bytes: no newline translation, a separator in UTF-8, the position after them
def to_text_handle(arr, sep, text="", after="", **k):
    f = open(path("th3.txt"), "w", **k)
    f.write(text)
    np.array(arr).tofile(f, sep=sep)
    t = f.tell()
    f.write(after)
    f.close()
    return raw("th3.txt"), t


show("75a", lambda: to_text_handle([1, 2], "\n", encoding="utf-8", newline="\r\n"))
show("75b", lambda: to_text_handle([1, 2], "\n", "x\n", "y\n", encoding="utf-8", newline="\r\n"))
show("75c", lambda: to_text_handle([1, 2], "é", encoding="utf-8"))
show("75d", lambda: to_text_handle([1, 2], "é", "ab", "z", encoding="utf-8"))
show("75e", lambda: to_text_handle([1, 2], ",", encoding="utf-16-le"))
show("75f", lambda: to_text_handle(np.array([10, 66], dtype="u1"), "", encoding="utf-8", newline="\r\n"))


def from_text_handle_after(data, pre, count=2, dtype="u1", sep="", **k):
    with open(path("th4.txt", data), "r", **k) as f:
        a = f.read(pre)
        try:
            r = np.fromfile(f, dtype=dtype, count=count, sep=sep)
        except OverflowError as e:
            r = "OverflowError: %s" % e
        return a, r, f.read()


show("76a", lambda: from_text_handle_after(b"ABCD", 1))
show("76b", lambda: from_text_handle_after(b"A\r\nBCD", 2))
show("76c", lambda: from_text_handle_after("éBCD".encode(), 1))
show("76d", lambda: from_text_handle_after(b"1 2 3 4", 2, dtype="i4", sep=" "))
show("76e", lambda: from_text_handle_after("AB".encode("utf-16"), 1, encoding="utf-16"))
show("76f", lambda: from_text_handle_after(b"AB\rCDEF", 3))
show("76g", lambda: from_text_handle_after(b"A\r\nBCDEF", 2, newline=""))
# 77: an offset before the file's start
def before_start(off, start):
    with open(path("off.bin", b"abc"), "rb") as f:
        f.seek(start)
        try:
            r = np.fromfile(f, dtype="u1", count=1, offset=off)
        except OSError as e:
            r = "OSError %s" % (e.errno,)
        return r, f.tell()


show("77a", lambda: before_start(-1, 0))
show("77b", lambda: before_start(-1, 1))
show("77c", lambda: before_start(-4, 3))
# 78: a separator's trailing whitespace: NumPy's swab_separator puts none after a separator ending otherwise
for k, s in enumerate(("1,  ", "1, ", "1 , 2 ", "1,2")):
    show("78%d" % k, lambda: (np.fromstring(s, dtype="f4", sep=","), np.fromstring(s, dtype="i4", sep=","), scan_position(s.encode(), "f4"),
                             scan_position(s.encode(), "i4")))
# 79: utf-16 and utf-32 files need a byte order mark
for k, (enc, e2) in enumerate((("utf-16", "utf-16-le"), ("utf-32", "utf-32-le"), ("utf-16", "utf-16-be"))):
    p = path("nobom%d.txt" % k, "1 2\n".encode(e2))
    show("79%d" % k, lambda: (err_type(lambda: np.loadtxt(p, encoding=enc)), err_type(lambda: np.genfromtxt(p, encoding=enc))))
# 80: loadtxt's conflicting control characters, named as NumPy names them
for k, (c, d, q) in enumerate(((",", ",", '"'), (",", ",", ","), ("#", ",", ","), (" ", None, '"'), ("#", None, " "), (" ", None, " "),
                               ("\xa0", None, '"'))):
    show("80%d" % k, lambda: np.loadtxt(io.StringIO("1"), comments=c, delimiter=d, quotechar=q))
# 81: a text handle after tofile's raw bytes: overwritten after a seek back, its position the file's size after a
# flush, its newlines kept
def after_raw(steps, **k):
    p = path("th5.txt")
    f = open(p, "w", **k)
    out = []
    for s in steps:
        if s == "flush":
            f.flush()
            out.append(f.tell())
        elif isinstance(s, tuple) and s[0] == "seek":
            out.append(f.seek(*s[1:]))
        elif isinstance(s, tuple):
            np.array(s[0]).tofile(f, sep=s[1])
        else:
            f.write(s)
    out.append(f.tell())
    f.close()
    return raw("th5.txt"), tuple(out)


show("81a", lambda: after_raw([([1, 2], "é"), ("seek", 0), "X", "flush"], encoding="utf-8"))
show("81b", lambda: after_raw([([1, 2], "é"), "z", "flush", "w"], encoding="utf-8"))
show("81c", lambda: after_raw([([1, 2], "\n"), "x\n", "flush", "y\n"], encoding="utf-8", newline="\r\n"))
show("81d", lambda: after_raw([([1, 2], "é"), ("seek", 0, 2), "Z"], encoding="utf-8"))
show("81e", lambda: after_raw(["ab", ([1, 2], "é"), ("seek", 0), "X"], encoding="utf-8"))
show("81f", lambda: after_raw([([1, 2], "é"), ("seek", 0), "X", (np.array([3], dtype="i8"), "")], encoding="utf-8"))
show("81g", lambda: after_raw([([1, 2], "é"), ("seek", 0, 1), ("seek", 4), "X"], encoding="utf-8"))
show("81h", lambda: exact_or_refused(lambda: after_raw([(np.array([255], dtype="u1"), ""), ("seek", 0), "X"], encoding="utf-8"),
                                     (b"X", (0, 1))))
# 82: a converter's sequence whose type makes a number of it is that number
class IntTuple(tuple):
    def __int__(self):
        return 7


class FloatTuple(tuple):
    def __float__(self):
        return 2.5


class IndexTuple(tuple):
    def __index__(self):
        return 3


class ComplexTuple(tuple):
    def __complex__(self):
        return 1 + 2j


class IntList(list):
    def __int__(self):
        return 7


for k, (dt, v) in enumerate([("i1", IntTuple((1,))), ("u1", IntTuple((1, 2))), ("f8", IntTuple((1,))), ("f8", FloatTuple((1,))),
                             ("i1", FloatTuple((1,))), ("c16", FloatTuple(())), ("f4", IndexTuple((1,))), ("u1", IndexTuple((1,))),
                             ("c16", ComplexTuple((1,))), ("f8", ComplexTuple((1,))), ("i1", IntList([1])), ("?", IntTuple(())),
                             ("?", (1, 2)), ("?", [])]):
    show("82%s" % "abcdefghijklmn"[k], lambda: L("x", dtype=dt, converters=lambda s: v))
# 83: fromfile after a text handle's read with an error handler: the byte its text was read to
for k, (data, pre, errors) in enumerate([(b"AB\xffCD", 1, "replace"), (b"AB\xffCD", 3, "replace"), (b"A\xe2\x82BCD", 2, "replace"),
                                         (b"A\xe2\x82BCD", 1, "replace"), (b"AB\xffCD", 1, "surrogateescape"),
                                         (b"AB\xffCD", 3, "backslashreplace"), (b"A\r\nB\xffCD", 2, "replace"),
                                         (b"A\xe2\x82\r\nBCD", 1, "replace")]):
    show("83%d" % k, lambda: from_text_handle_after(data, pre, count=1, errors=errors))
def decode_error(f):
    try:
        return f()
    except UnicodeDecodeError as e:
        return "UnicodeDecodeError", e.encoding, e.start, e.end, e.reason


# 85: a write after tofile's raw bytes and a seek back overwrites as many bytes as it writes
show("85a", lambda: after_raw([([1, 2], "é"), ("seek", 0), "XYZ", "flush"], encoding="utf-8"))
show("85b", lambda: after_raw([([1, 2], "é"), ("seek", 0), "XYZW", "flush"], encoding="utf-8"))
show("85c", lambda: exact_or_refused(lambda: after_raw([([1, 2], "é"), ("seek", 0), "é", "flush"], encoding="utf-8"),
                                     (b"\xc3\xa9\xa92", (0, 2, 2))))
show("85d", lambda: exact_or_refused(lambda: after_raw([([1, 2], "é"), ("seek", 0), "XY"], encoding="utf-8"), (b"XY\xa92", (0, 2))))
# 86-88: fromfile through a text handle with an error handler: a character's bytes split by the text read, a byte
# order mark, a second fromfile after the first split a character
for k, (data, pre, errors, n) in enumerate([(b"A\xc3\xa9B", 2, "backslashreplace", 1), (b"A\xc3\xa9B", 1, "backslashreplace", 1),
                                            (b"A\xc3\xa9B", 2, "surrogateescape", 1), (b"A\xc3\xa9BC", 1, "replace", 3),
                                            (b"A\xc3\xa9B\xffC", 1, "backslashreplace", 2)]):
    show("86%d" % k, lambda: from_text_handle_after(data, pre, count=n, errors=errors))
for k, (data, pre) in enumerate([(b"\xef\xbb\xbfAB", 1), (b"\xef\xbb\xbfAB", 2), (b"ABCD", 1), (b"ABCD", 3), (b"\xef\xbb\xbfA\xc3\xa9B", 2)]):
    show("87%d" % k, lambda: from_text_handle_after(data, pre, count=1, encoding="utf-8-sig", errors="replace"))


def from_text_handle_twice(data, pre, **k):
    with open(path("th6.txt", data), "r", **k) as f:
        a = f.read(pre)
        r = []
        for _ in range(3):
            try:
                r.append(np.fromfile(f, dtype="u1", count=1))
            except OverflowError as e:
                r.append("OverflowError: %s" % e)
        return a, tuple(r), f.read()


for k, (data, pre, errors) in enumerate([(b"A\xc3\xa9B", 1, "replace"), (b"A\xe2\x82\xacBC", 1, "replace"), (b"A\xc3\xa9B", 1, "surrogateescape"),
                                         (b"\xef\xbb\xbfA\xc3\xa9B", 1, "replace")]):
    show("88%d" % k, lambda: from_text_handle_twice(data, pre, encoding="utf-8-sig" if data[:1] == b"\xef" else "utf-8", errors=errors))
# 89: utf-16 without a byte order mark: a high surrogate before another is the data's error
for k, data in enumerate((b"\x00\xd8\x00\xd8", b"1\x00\x00\xd8\x00\xd8", b"\x00\xd8\x00\xd8\x00\xdc", b"1\x00" * 4095 + b"\x00\xd8\x00\xd8")):
    p = path("nobom2-%d.txt" % k, data)
    show("89%d" % k, lambda: (decode_error(lambda: np.loadtxt(p, encoding="utf-16", dtype=str)),
                              decode_error(lambda: np.genfromtxt(p, encoding="utf-16", dtype=str))))


# 90: a seek to 0 after fromfile read just the byte order mark reads from the file's first byte
def from_bom_rewind(seek):
    with open(path("th7.txt", b"\xef\xbb\xbfAB"), "r", encoding="utf-8-sig", errors="replace") as f:
        a = np.fromfile(f, dtype="u1", count=3)
        f.seek(*seek)
        return a, np.fromfile(f, dtype="u1", count=1), f.read()


show("90a", lambda: from_bom_rewind((0,)))
show("90b", lambda: from_bom_rewind((0, 1)))


# 91: a write its encoding can't write, after tofile's raw bytes and a seek back, writes nothing
def after_raw_bad_write():
    f = open(path("th8.txt"), "w", encoding="ascii", newline="\r\n")
    np.array([1, 2]).tofile(f, sep="\n")
    f.seek(0)
    f.write("X")
    try:
        f.write("é")
    except UnicodeEncodeError as e:
        r = "UnicodeEncodeError: %s" % e
    t = f.tell()
    f.close()
    return r, t, raw("th8.txt")


show("91", after_raw_bad_write)


# 92: a strict text file left inside a character (or a byte order mark) by fromfile: the next read raises, until a seek
def strict_rest(data, n, **k):
    with open(path("th9.txt", data), "r", **k) as f:
        a = np.fromfile(f, dtype="u1", count=n)
        try:
            r = f.read()
        except UnicodeDecodeError as e:
            r = "UnicodeDecodeError: %s" % e
        f.seek(0)
        return a, r, f.read()


for k, (data, n, enc) in enumerate([(b"\xef\xbb\xbfAB", 1, "utf-8-sig"), (b"\xef\xbb\xbfAB", 3, "utf-8-sig"), (b"A\xc3\xa9B", 2, "utf-8"), (b"A\xc3\xa9B", 3, "utf-8")]):
    show("92%d" % k, lambda: strict_rest(data, n, encoding=enc))


# 93: the numeric review's cases: a gzip file's text is UTF-8 too; complex arrays with no rows
show("93a", lambda: (np.savetxt(path("h1.gz"), [1, 2], header="é", fmt="%d"), _zlib.decompress(raw("h1.gz"), 31), np.loadtxt(path("h1.gz"))))
show("93b", lambda: (np.savetxt(path("h2.gz"), [1, 2], header="μ", footer="→", fmt="%d"), _zlib.decompress(raw("h2.gz"), 31)))
show("93c", lambda: (np.savetxt(path("h3.gz"), [1], header="é", fmt="%d", encoding="latin1"), _zlib.decompress(raw("h3.gz"), 31)))
for k, shape in enumerate([(0,), (0, 2), (2, 0), (0, 0), (1, 1)]):
    show("94%d" % k, lambda: (np.savetxt(path("c%d.txt" % k), np.zeros(shape, dtype=complex), header="h", fmt="%g"), raw("c%d.txt" % k)))


# 95: every kind of open binary file, at the place where it is
def through(mode, sep="", **k):
    with open(path("k.bin", b"0123456789abcdef"), mode, **k) as f:
        if "r" in mode:
            f.seek(3)
        f.write(b"<")
        np.array([65, 66], dtype="u1").tofile(f, sep=sep)
        t = f.tell()
        f.write(b">")
        if "+" not in mode:
            return t, f.closed
        f.seek(1)
        a = np.fromfile(f, dtype="u1", count=3)
        b = np.fromfile(f, dtype="<u2", count=1, offset=1)
        return t, a, b, f.tell(), f.read(2), np.fromfile(f, dtype="<u4"), f.read()


for k, mode in enumerate(["wb", "ab", "xb", "r+b", "w+b", "a+b"]):
    for j, buffering in enumerate([-1, 0, 5]):
        if mode == "xb":
            show("95%d%d" % (k, j), lambda: (np.arange(3, dtype="u1").tofile(open(path("x%d.bin" % j), mode, buffering)), len(raw("x%d.bin" % j))))
        else:
            show("95%d%d" % (k, j), lambda: (through(mode, buffering=buffering), raw("k.bin")))
            show("96%d%d" % (k, j), lambda: (through(mode, ", ", buffering=buffering), raw("k.bin")))


def error_of(f):
    try:
        return f()
    except Exception as e:
        return "OSError" if isinstance(e, OSError) else type(e).__name__


def wrong_way(mode, buffering):
    with open(path("k2.bin", b"0123"), mode, buffering) as f:
        r = error_of(lambda: np.fromfile(f, dtype="u1")) if mode != "rb" else error_of(lambda: np.zeros(2).tofile(f))
    return r, raw("k2.bin"), error_of(lambda: np.zeros(2).tofile(f)), error_of(lambda: np.fromfile(f))


for k, mode in enumerate(["wb", "ab", "rb"]):
    show("97%d" % k, lambda: (wrong_way(mode, -1), wrong_way(mode, 0)))


def big_through_small_buffer():
    a = np.arange(50000.0)
    with open(path("big.bin"), "wb", 100) as f:
        f.write(b"head")
        a.tofile(f)
        f.write(b"tail")
    with open(path("big.bin"), "rb", 0) as f:
        return f.read(4), (np.fromfile(f, count=50000) == a).all(), f.read()


show("98", big_through_small_buffer)


# 99: the second reader's cases: separators that a number may hold, signs, how far a file is read
def at_file(data, *a, **k):
    with open(path("k3.bin", data), "rb") as f:
        r = error_of(lambda: np.fromfile(f, *a, **k))
        return r, f.tell(), f.read()


for k, (t, sep) in enumerate([("1.2", "."), ("1e2", "e"), ("1.2.3.4", "."), ("1.5e3.5", "e"), ("1-2", "-"), ("1+2", "+"), ("1x2", "x"), ("1n2", "n")]):
    for j, dt in enumerate(("f8", "i4", "c16")):
        show("99%d%d" % (k, j), lambda: (error_of(lambda: np.fromstring(t, dtype=dt, sep=sep)), at_file(t.encode(), dtype=dt, sep=sep)))
for k, t in enumerate(["-1", "+1", "-0", "300", "9223372036854775808", "7"]):
    for dt in ("u1", "u2", "u4", "i1", "i2"):
        show("100%d%s" % (k, dt), lambda: (error_of(lambda: np.fromstring(t, dtype=dt, sep=" ")), at_file(t.encode(), dtype=dt, sep=" ")))
for k, t in enumerate(["1+2J", "1+2j", "2j", "1+2", "1j2", "nan(foo)", "NaN() 2", "nan(a-b)", "1+nan(x)j", "1+2 3", "1 +2j", "-infj"]):
    for j, dt in enumerate(("f8", "c16")):
        show("101%d%d" % (k, j), lambda: error_of(lambda: np.fromstring(t, dtype=dt, sep=" ")))
for k, data in enumerate([b"1  ", b"1  x", b"1,  -q", b"1 , 2", b"1 ,", b"1,,2", b",1", b"", b"  ", b"q", b"  -", b"1 ; ; 2", b"1\x1c2", b"1,na", b"1, 2 3"]):
    for j, sep in enumerate((",", " ", "; ;", ", ")):
        for count in (-1, 1, 2):
            show("102%d%d%d" % (k, j, count), lambda: at_file(data, dtype=[float, int][j % 2], sep=sep, count=count))
for k, dt in enumerate(("i2", "U1", "u1", "f8")):
    for count in (-1, 0, 1, 2, 5):
        for offset in (0, 1, 2, 9, -1):
            show("103%d%d%d" % (k, count, offset), lambda: (at_file(b"\x01\x00\x02\x00\x03", dtype=dt, count=count, offset=offset), at_file(b"", dtype=dt, count=count)))
show("104", lambda: [error_of(lambda: np.fromfile(path("k4.bin", b"abc"), "u1", offset=o)) for o in (0.0, None, "1")])
show("105", lambda: (at_file(b"abc", "U", count=0)[1:], at_file(b"abc", "U", count=2)[1:], at_file(b"abc", "U")))


def into(a, *k, **kw):
    path("k5.bin", b"keep")
    return error_of(lambda: a.tofile(*k, **kw)), raw("k5.bin")


k5 = path("k5.bin", b"keep")
show("106", lambda: (into(np.array([5], "u1"), fid=k5), into(np.array([5], "u1"), file=k5), into(np.array([1, 2]), k5, sep="é"),
                     into(np.array(["é"]), k5, sep=","), into(np.array([1, 2]), k5, ",", "%dé")))
times10 = lambda s: 10 * float(s)
for k, rows in enumerate((["1 2 3", "4 5"], ["4 5", "1 2 3"], ["1 2 3", "4 5 6"])):
    show("107%d" % k, lambda: [np.loadtxt(rows, usecols=u, converters={c: times10}) for u, c in ((-1, -1), (1, 1), ([0, -1], -1), ([0, -1], 0), ([1, 0], 5), ([-2, -1], -2))])
for k, f in enumerate((np.float32, np.float64, float, np.int64, lambda s: np.complex128(float(s)))):
    for j, (t, dt) in enumerate((("300", "i1"), ("-7", "i1"), ("2.7" if k != 3 else "2", "u1"), ("nan" if k != 3 else "9", "i1"))):
        show("108%d%d" % (k, j), lambda: np.loadtxt([t], dtype=dt, converters=f))
for k, f in enumerate((np.int64, np.float32, np.bool_, float, str, lambda s: None, lambda s: [1], lambda s: np.array(5))):
    show("109%d" % k, lambda: np.loadtxt(["0 1", "2 3"], dtype=str, converters=f))
for k, (rows, kw) in enumerate([(['# "x"', "1,2"], {}), (['"" # "x"', "1"], dict(dtype=str)), (['"a//b",c'], dict(dtype=str, comments="//")), (["a,c"], dict(dtype=str, comments=["#", "%"])),
                               (['"1",2\n3,4'], {}), (['"1",2\r3,4'], {}), (['"1",2\r\n'], {}), (['"1",2\n\n'], {}), (['"1",2#\n3'], {}), (['"a\nb",c'], dict(dtype=str)), (['"a"\r#b'], dict(dtype=str))]):
    show("110%d" % k, lambda: np.loadtxt(rows, delimiter=",", quotechar='"', **kw))


def rest_of(text, **k):
    f = io.StringIO(text)
    return np.loadtxt(f, **k), f.tell()


for text in ("1\n2\n3\n", "#a\n1\n2\n", "\n\n1\n"):
    show("111" + repr(text), lambda: [rest_of(text, skiprows=s, max_rows=m) for s in (0, 1, 2, 9) for m in (0, 1, 2, None)])
for n in (0, 10, 8000, 20000, 100000):
    show("112%d" % n, lambda: [err_type(lambda: np.loadtxt(path("late.txt", b"1\n" * n + b"\xff"), max_rows=m, encoding=e).sum()) for m in (1, 5000, None) for e in (None, "ascii")])
for k, (a, v) in enumerate([(np.matrix([[1, 2], [3, 4]]), lambda a: a[0]), (np.array([[1, 2], [3, 4]]), lambda a: np.asmatrix(a)[0]), (np.matrix([[1, 2], [3, 4]]), lambda a: np.asarray(a)[0])]):
    show("113%d" % k, lambda: (error_of(lambda: np.put(a, [1, 4], v(a))), np.asarray(a), error_of(lambda: np.put(a, [1, 2], v(a))), np.asarray(a)))


# 114: the third round: arrays written between reads and writes through one file's buffer
def interleaved(mode, steps, buffering=-1):
    with open(path("k6.bin", b"12345678"), mode, buffering) as f:
        out = []
        for s in steps:
            if s == "r":
                out.append(error_of(lambda: np.fromfile(f, "u1", count=1)))
            elif s == "t":
                out.append(error_of(lambda: np.fromfile(f, "u1", count=1, sep=",")))
            elif s == "a":
                out.append(error_of(lambda: np.array([65 + len(out), 97 + len(out)], "u1").tofile(f)))
            elif s == "A":
                out.append(error_of(lambda: np.arange(3).tofile(f, sep=",")))
            elif s == "p":
                out.append(error_of(lambda: f.read(2)))
            elif s == "w":
                out.append(error_of(lambda: f.write(b"<%d>" % len(out))))
            else:
                out.append(error_of(lambda: f.seek(int(s))))
            out.append(f.tell())
            out.append(raw("k6.bin") if s in "aA" else None)
    return tuple(out), raw("k6.bin")


import random as _random  # noqa: E402
_rng = _random.Random(6)
for mode in ("a+b", "r+b", "w+b", "ab", "wb", "rb"):
    show("114" + mode, lambda: [interleaved(mode, "0ra0ra", b) for b in (-1, 0, 4)])
    for k in range(40):
        # (Python's own reads and writes are kept apart by a seek to the end, NumPy's need not be)
        steps = "".join(_rng.choice(("r", "a", "A", "0", "2", "5", "0r", "2p", "9w9", "t")) for _ in range(8))
        show("115%s%d" % (mode, k), lambda: (steps, interleaved(mode, steps, _rng.choice((-1, 0, 4, 64)))))
for k, (data, count) in enumerate([(b"12+34j,5", 1), (b"12.5e1-3j", -1), (b"infinity-1j,7", -1), (b"12", 1), (b"1+q", 1), (b"123,45", -1), (b"1e2j,3", -1)]):
    show("116%d" % k, lambda: (at_file(data, complex, count=count, sep=","), error_of(lambda: np.fromstring(data, complex, count=count, sep=","))))
show("117", lambda: [err_type(lambda: np.loadtxt(path("late16.txt", ("1\n" * n).encode(e) + b"\xff"), max_rows=1, encoding=e)) for e in ("utf-16", "utf-16-le", "utf-8", "utf-32") for n in (4096, 8192, 12000, 16384, 20000, 40000)])
