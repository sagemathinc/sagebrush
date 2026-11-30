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


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = fmt(f())
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    ws = ["%s: %s" % (x.category.__name__, x.message) for x in w]
    out = label + " " + r + (" W" + repr(ws) if ws else "")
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
