"""Record stdout with CPython 3.14.10, SciPy 1.18.1 and NumPy 2.5.1.
Run in a scratch directory containing the files from fixtures/scipy-io.
"""

import sys
sys.tracebacklimit = 0
import struct
import warnings
from io import BytesIO, StringIO
import scipy.io as sio
from scipy.io import wavfile
import numpy as np


def case(label, fn):
    print(">", label)
    try:
        fn()
    except Exception as e:
        print(type(e).__name__, str(e))


def raw_elements():
    # hand-built v5 files: an unnamed variable is SciPy's __function_workspace__, kept as stored; bytes that are no text
    def el(t, b):
        return struct.pack("<II", t, len(b)) + b + b"\0" * (-len(b) % 8)

    def mat(cls, dims, name, data, flags=0):
        body = (el(6, struct.pack("<II", cls | flags, 0)) + el(5, struct.pack("<%di" % len(dims), *dims))
                + el(1, name) + data)
        return struct.pack("<II", 14, len(body)) + body

    def file(*parts):
        return BytesIO(b"MATLAB 5.0 MAT-file".ljust(116) + b"\0" * 8 + struct.pack("<H", 0x0100) + b"IM" + b"".join(parts))

    three = el(9, struct.pack("<d", 3.0))
    pair = mat(6, (1, 2), b"", el(2, b"\1\2"))

    def show(f, **kw):
        r = sio.loadmat(f, **kw)
        print([(k, r[k]) for k in sorted(r) if k not in ("__header__", "__version__")])

    for kw in ({}, {"squeeze_me": True}, {"mat_dtype": True}, {"chars_as_strings": False}, {"simplify_cells": True},
               {"variable_names": "__function_workspace__"}, {"variable_names": ["a"]}, {"variable_names": [""]}):
        case("unnamed %s" % kw, lambda: show(file(mat(6, (1, 1), b"a", three), pair), **kw))
    case("unnamed twice", lambda: show(file(mat(6, (1, 1), b"", three), pair)))
    case("unnamed global", lambda: print(sio.loadmat(file(mat(6, (1, 1), b"", three, 0x400)))["__globals__"]))
    case("unnamed text", lambda: show(file(mat(4, (1, 2), b"", el(16, b"ab")))))
    case("unnamed listed", lambda: print(sio.whosmat(file(pair, mat(6, (1, 1), b"a", three)))))
    for dims in ((1, 1), (1, 3), (0, 0)):
        case("unnamed fieldless struct %r" % (dims,), lambda: show(
            file(mat(2, dims, b"", el(5, struct.pack("<i", 1)) + el(1, b""))), squeeze_me=True))
    for tag, raw, n in ((16, b"caf\xe9", 4), (16, b"\xff\xfe", 2), (17, b"\x00\xd8a\0", 2), (1, b"a\xe9", 2)):
        case("text %d %r" % (tag, raw), lambda: show(file(mat(4, (1, n), b"x", el(tag, raw)))))


def raw_names():
    def back(d, **kw):
        b = BytesIO()
        sio.savemat(b, d, **kw)
        b.seek(0)
        print(sio.loadmat(b)["x"])

    case("bytes", lambda: back({"x": b"caf\xe9"}))
    for k in ("caf\xe9", "\u20ac", ""):
        case("field %r" % k, lambda: back({"x": {"a": 1, k: 2}}))
        case("nested field %r" % k, lambda: back({"x": {"a": {k: 2}}}, long_field_names=True))
    case("field order", lambda: back({"x": {"\xe9": None}}))
    case("empty name", lambda: back({"": 1, "x": 2}))
    case("latin1 name", lambda: back({"\xe9": 1, "x": 2}))


def guide():
    # scipy.io user guide, in page order. Record dtype sections are
    # separate because full structured dtypes are unavailable.
    mat_contents = sio.loadmat("octave_a.mat")
    print(repr(mat_contents))
    oct_a = mat_contents["a"]
    print(repr(oct_a))
    print(oct_a.shape)
    vect = np.arange(10)
    print(vect.shape)
    sio.savemat("np_vector.mat", {"vect": vect})
    print(sio.whosmat("octave_a.mat"))
    mat_contents = sio.loadmat("octave_struct.mat", struct_as_record=False)
    oct_struct = mat_contents["my_struct"]
    print(repr(oct_struct[0, 0].field1))
    mat_contents = sio.loadmat("octave_struct.mat", struct_as_record=False, squeeze_me=True)
    oct_struct = mat_contents["my_struct"]
    case("scalar shape", lambda: oct_struct.shape)
    print(type(oct_struct))
    print(oct_struct.field1)
    a_dict = {"field1": 0.5, "field2": "a string"}
    sio.savemat("saved_struct.mat", {"a_dict": a_dict})
    mat_contents = sio.loadmat("octave_cells.mat")
    oct_cells = mat_contents["my_cells"]
    print(oct_cells.dtype)
    val = oct_cells[0, 0]
    print(repr(val))
    print(val.dtype)
    obj_arr = np.zeros((2,), dtype=object)
    obj_arr[0] = 1
    obj_arr[1] = "a string"
    print(repr(obj_arr))
    sio.savemat("np_cells.mat", {"obj_arr": obj_arr})
    print(repr(sio.loadmat("np_cells.mat")["obj_arr"]))
    print(sio.loadmat("saved_struct.mat", simplify_cells=True)["a_dict"])
    print(repr(sio.loadmat("octave_cells", simplify_cells=True)["my_cells"]))


def mat_examples():
    print(sio.whosmat("octave_a", appendmat=True, squeeze_me=True))
    d = sio.loadmat("testdouble.mat", spmatrix=False)
    print(sorted(d.keys()))
    print(repr(d["testdouble"]))
    teststruct = sio.loadmat("teststruct.mat", struct_as_record=False)["teststruct"]
    print(teststruct.size, teststruct.shape)
    print(repr(teststruct[0, 0].stringfield))
    print(repr(teststruct[0, 0].doublefield))
    print(repr(sio.loadmat("teststruct.mat", squeeze_me=True, struct_as_record=False)["teststruct"].complexfield))
    a = np.arange(20)
    mdic = {"a": a, "label": "experiment"}
    print(mdic)
    sio.savemat("matlab_matrix.mat", mdic)
    a = np.array([[10, 20, 30], [11, 21, 31]], dtype=np.int32)
    b = np.geomspace(1, 10, 5)
    f = BytesIO()
    sio.savemat(f, {"a": a, "b": b})
    print(sio.whosmat(f))
    sio.savemat("plain", {"x": 3}, appendmat=False)
    mdict = {"keep": 9}
    print(sio.loadmat("plain", mdict, appendmat=False, squeeze_me=True) is mdict, mdict["keep"], mdict["x"])
    sio.savemat("bare", {"x": [3, 4]})
    print(sio.whosmat("bare", appendmat=False))
    print(sio.whosmat("octave_struct"))


def mat(fmt, v, **kw):
    f = BytesIO()
    sio.savemat(f, v, format=fmt, **kw)
    data = f.getvalue()
    # Keep all bytes except the 24-character asctime field.
    if fmt == "5":
        offset = len(b"MATLAB 5.0 MAT-file Platform: posix, Created on: ")
        data = data[:offset] + data[offset + 24:]
    print(data.hex())
    print(sio.whosmat(f))
    d = sio.loadmat(f, struct_as_record=False)
    for name in v:
        if name != "record":
            print(name, repr(d[name]))
    if "record" in v:
        print(sio.loadmat(f, simplify_cells=True)["record"])
        print(sio.loadmat(f, variable_names="x", squeeze_me=True)["x"])
        obj = sio.loadmat(f, struct_as_record=False)["record"][0, 0]
        print(obj._fieldnames, repr(obj.nested[0, 0].value))


def mat_types(fmt):
    for dtype in ("float64", "float32", "int8", "uint8", "int16", "uint16", "int32", "uint32",
                  "int64", "uint64", "bool", "complex64", "complex128"):
        a = np.array([[0, 2, 3], [4, 5, 6]], dtype=dtype)
        if a.dtype.kind == "c":
            a.imag = -a.real
        case(fmt + "/" + dtype, lambda: mat(fmt, {"test": a}))
    mat(fmt, {"s": "café", "words": np.array(["a", "bc"]), "x": np.arange(3)}, oned_as="column")


def options():
    f = BytesIO()
    sio.savemat(f, {"text": np.array([["cat", "a"]]), "t": True, "x": np.array([[1+2j]])})
    print(sio.whosmat(f, chars_as_strings=False, squeeze_me=True))
    print(repr(sio.loadmat(f, chars_as_strings=False, squeeze_me=True)["text"]))
    print(repr(sio.loadmat(f, variable_names=["t"], mat_dtype=True)["t"]))
    print(sorted(sio.loadmat(f, variable_names="text")))
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        print(repr(sio.loadmat(f, variable_names="x", mat_dtype=True)["x"]))
        print([(x.category.__name__, str(x.message)) for x in w])
    print(repr(sio.loadmat(f, matlab_compatible=True, variable_names="text")["text"]))
    v = np.empty((2, 2), object)
    v[0, 0], v[0, 1], v[1, 0], v[1, 1] = 1, "x", np.array([2., 3.]), True
    mat("5", {"cell": v, "longname": np.arange(12.).reshape(1, 3, 4)}, do_compression=True)
    mat("5", {"record": {"nested": {"value": 42}, "a" * 32: "ok"}, "x": 5}, long_field_names=True)
    mat("5", {"col": np.array([1, 2], dtype="int16")}, oned_as="column")
    mat("5", {"zz": np.array(["αβ", "ö"])})
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        sio.savemat("keys.mat", {"_skip": 1, "data": {"1x": 2, "y": 4}})
        print(sio.loadmat("keys.mat", simplify_cells=True)["data"])
        print([(x.category.__name__, str(x.message)) for x in w])
    sio.savemat("cells.mat", {"x": np.array([{"x": 1}, {"x": 2}], object)})
    print(sio.loadmat("cells.mat", simplify_cells=True)["x"])


def wav(dtype, channels):
    a = np.array([0, 1, 2, 3, 4, 5], dtype=dtype)
    if dtype != "uint8":
        a[1] = -7
    a = a.reshape((-1, channels)) if channels > 1 else a[:5]
    f = BytesIO()
    wavfile.write(f, 11025, a)
    print(f.tell(), f.getvalue().hex())
    rate, b = wavfile.read(f, mmap=False)
    print(rate, repr(b), b.flags.writeable, f.tell())


def packed():
    raw = bytes.fromhex("000080 ffffff 000000 ffff7f")
    fmt = struct.pack("<HHIIHH", 1, 2, 8000, 48000, 6, 24)
    for extra in (b"", b"LIST", b"fact", b"JUNK", b"cue ", b"PEAK", b"PAD "):
        chunk = extra + struct.pack("<I", 3) + b"abc\0" if extra else b""
        body = b"WAVEfmt " + struct.pack("<I", 16) + fmt + chunk + b"data" + struct.pack("<I", len(raw)) + raw
        f = BytesIO(b"RIFF" + struct.pack("<I", len(body)) + body)
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            rate, a = wavfile.read(f)
            print(extra, rate, a.tolist(), [(x.category.__name__, str(x.message)) for x in w])


def damaged():
    f = BytesIO()
    wavfile.write(f, 8000, np.array([1, 2, 3, 4], dtype="int16"))
    raw = f.getvalue()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        print(wavfile.read(BytesIO(raw[:-4])))
        print([(x.category.__name__, str(x.message)) for x in w])
    wavfile.read(BytesIO(raw[:28] + struct.pack("<I", 77) + raw[32:]))


def wav_examples():
    samplerate, data = wavfile.read("stereo.wav")
    print(f"number of channels = {data.shape[1]}")
    length = data.shape[0] / samplerate
    print(f"length = {length}s")
    print(data[1].tolist())
    samplerate = 44100
    fs = 100
    t = np.linspace(0., 1., samplerate)
    amplitude = np.iinfo(np.int16).max
    data = amplitude * np.sin(2. * np.pi * fs * t)
    wavfile.write("example.wav", samplerate, data.astype(np.int16))
    rate, signal = wavfile.read("example.wav")
    print(rate, signal.shape, signal[:8].tolist(), signal.flags.writeable)


def market(a, **kw):
    target = BytesIO()
    sio.mmwrite(target, a, **kw)
    print(target.getvalue().decode("latin1"))
    target.seek(0)
    print(sio.mminfo(target))
    target.seek(0)
    print(repr(sio.mmread(target)))


def market_examples():
    text = """%%MatrixMarket matrix coordinate real general
 5 5 7
 2 3 1.0
 3 4 2.0
 3 5 3.0
 4 1 4.0
 4 2 5.0
 4 3 6.0
 4 4 7.0
"""
    print(sio.mminfo(StringIO(text)))
    print(sio.mminfo(StringIO("%%MatrixMarket matrix coordinate pattern symmetric\n3 3 2\n2 1\n3 3\n")))
    a = np.array([[1.0, 0, 0, 0], [0, 2.5, 0, 6.25]])
    market(a)
    market(a, comment="\n Some test data.\n", precision=3)
    z = np.array([[3, 1+2j, 4-3j], [1-2j, 1, -5j], [4+3j, 5j, 2.5]])
    print(repr(z))
    market(z, precision=2)
    market(np.array([[0, 1, 2], [-1, 0, 3], [-2, -3, 0]]))
    market(np.array([[2, 4], [4, 3]]))
    market(np.array([[1, 2], [3, 4]]), field="real", symmetry="symmetric")
    market(np.array([[1., 2.5, 3.]]), field="integer", symmetry="general")
    market(np.array([[.7, -1.2, 10, .0035, 2e8]], dtype="float32"))
    market(np.array([[2, 3]], dtype="uint32"))
    market(np.array([[0, 1], [1, 0]], dtype="uint16"))
    market(np.array([[1., -2.5], [10., 0.125]]), field="complex", symmetry="general")
    market(np.array([[1., 2., 3.]]), field="pattern")
    market(np.array([[0., -1., 2.], [1., 0., 0.], [-2., 0., 0.]]), symmetry="skew-symmetric")
    sio.mmwrite("dense", np.array([[1., -3.], [4., 1.]]), symmetry=None)
    print(sio.mminfo("dense.mtx"), repr(sio.mmread("dense.mtx", spmatrix=False)))


def guide_records():
    # Oracle-only rows for full structured dtypes. Field access is tested separately.
    mat_contents = sio.loadmat("octave_struct.mat")
    print(mat_contents)
    oct_struct = mat_contents["my_struct"]
    print(oct_struct.shape)
    val = oct_struct[0, 0]
    print(repr(val))
    print(repr(val["field1"]))
    print(repr(val["field2"]))
    print(repr(val.dtype))
    val = oct_struct[0, 0]
    mat_contents = sio.loadmat("octave_struct.mat", squeeze_me=True)
    oct_struct = mat_contents["my_struct"]
    print(oct_struct.shape)
    dt = [("f1", "f8"), ("f2", "S10")]
    arr = np.zeros((2,), dtype=dt)
    print(repr(arr))
    arr[0]["f1"] = 0.5
    arr[0]["f2"] = "python"
    arr[1]["f1"] = 99
    arr[1]["f2"] = "not perl"
    sio.savemat("np_struct_arr.mat", {"arr": arr})
    teststruct = sio.loadmat("teststruct.mat")["teststruct"]
    print(repr(teststruct.dtype), teststruct.size, teststruct.shape)
    print(repr(teststruct[0, 0]["stringfield"]))
    print(repr(teststruct["doublefield"][0, 0]))
    squeezed = sio.loadmat("teststruct.mat", squeeze_me=True)["teststruct"]
    print(squeezed.shape, squeezed["complexfield"].shape)
    print(repr(squeezed["complexfield"].item()))


if "--records" in sys.argv:
    case("guide records", guide_records)
    sys.exit(0)


case("guide", guide)
case("MAT docstrings", mat_examples)
case("MAT 4", lambda: mat_types("4"))
case("MAT 5", lambda: mat_types("5"))
case("MAT keywords", options)
for dtype in ("uint8", "int16", "int32", "int64", "float32", "float64"):
    for channels in (1, 2, 3):
        case("WAV %s %d" % (dtype, channels), lambda: wav(dtype, channels))
case("PCM 24", packed)
case("WAV damaged", damaged)
case("WAV docstrings", wav_examples)
case("Market", market_examples)

case("format", lambda: sio.savemat(BytesIO(), {}, format="7"))
case("v4 long", lambda: sio.savemat(BytesIO(), {}, format="4", long_field_names=True))
case("v4 cells", lambda: sio.savemat(BytesIO(), {"x": np.array([1], object)}, format="4"))
case("v4 dims", lambda: sio.savemat(BytesIO(), {"x": np.ones((1, 2, 3))}, format="4"))
case("oned_as", lambda: sio.savemat(BytesIO(), {"x": [1]}, oned_as="bad"))
case("field name", lambda: sio.savemat(BytesIO(), {"x": {"a"*32: 1}}))
case("truncated", lambda: sio.loadmat(BytesIO(b"abc")))
case("HDF", lambda: sio.loadmat(BytesIO(b"MATLAB" + bytes(119) + b"\2IM")))
case("loadmat keyword", lambda: sio.loadmat("octave_a.mat", bad=True))
case("missing file", lambda: sio.loadmat("notfound"))
case("no append", lambda: sio.loadmat("octave_a", appendmat=False))
case("WAV signature", lambda: wavfile.read(BytesIO(b"nope")))
case("WAV form", lambda: wavfile.read(BytesIO(b"RIFF" + bytes(8))))
case("WAV fmt", lambda: wavfile.read(BytesIO(b"RIFF\x10\0\0\0WAVEdata" + bytes(8))))
case("WAV dtype", lambda: wavfile.write(BytesIO(), 8000, np.array([1], "uint16")))
case("MM banner", lambda: sio.mmread(StringIO("bad")))
case("MM field", lambda: sio.mmwrite(BytesIO(), np.eye(2), field="oops"))
case("MM symmetry", lambda: sio.mmwrite(BytesIO(), np.eye(2), symmetry="oops"))
case("MM shape", lambda: sio.mmwrite(BytesIO(), np.arange(3)))
case("MM text", lambda: sio.mmwrite(StringIO(), np.eye(2)))
case("MM short", lambda: sio.mmread(StringIO("%%MatrixMarket matrix array real general\n2 2\n1\n")))
case("MM number", lambda: sio.mmread(StringIO("%%MatrixMarket matrix array real general\n1 1\nx\n")))


def default_struct():
    d = sio.loadmat("octave_struct.mat")
    print(d["my_struct"]["field1"][0, 0].item())
    d = sio.loadmat("octave_struct.mat", struct_as_record=True)
    print(d["my_struct"]["field2"][0, 0].item())
    d = sio.loadmat("octave_struct.mat", squeeze_me=True)
    print(d["my_struct"]["field1"])


def saved(fmt, x, **kw):
    f = BytesIO()
    sio.savemat(f, {"x": x}, format=fmt, **kw)
    return f.getvalue()


def char_file(width, tag, payload):
    # An independent small data element so the writer cannot normalize
    # the reader's NUL or transcode its 16-bit units.
    flags = struct.pack("<4I", 6, 8, 4, 0)
    dims = struct.pack("<4I", 5, 8, 1, width)
    name = struct.pack("<HH4s", 1, 1, b"x")
    body = flags + dims + name + struct.pack("<HH4s", tag, len(payload), payload)
    return BytesIO(b"MATLAB 5.0 MAT-file".ljust(124, b"\0") + b"\0\1IM" + struct.pack("<II", 14, len(body)) + body)


def nul_chars():
    print(sio.loadmat(char_file(3, 16, b"a\0b"))["x"].tolist())
    for fmt in ("4", "5"):
        mat(fmt, {"x": "a\0b"})


def uint16_chars():
    for codec in ("utf-16-le", "utf-16"):
        f = char_file(2, 4, struct.pack("<HH", 65, 937))
        print(sio.loadmat(f, uint16_codec=codec)["x"].tolist())


def duplicates(fmt):
    first = saved(fmt, 1)
    second = BytesIO()
    sio.savemat(second, {"x": 2, "y": 3}, format=fmt)
    data = first + second.getvalue()[128 if fmt == "5" else 0:]
    for names in ("x", None, ["x", "y"], ["x", "x"]):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            d = sio.loadmat(BytesIO(data), variable_names=names)
            print(names, d["x"].item(), d["y"].item() if "y" in d else None)
            print([(i.category.__name__, str(i.message)) for i in w])


def empty_arrays(fmt):
    for order in ("row", "column"):
        f = BytesIO()
        d = {"x": [], "matrix": np.empty((0, 2))}
        if fmt == "5":
            d["cell"] = np.array([], object)
        sio.savemat(f, d, format=fmt, oned_as=order)
        print(sio.whosmat(f))
        loaded = sio.loadmat(f)
        print([loaded[k].shape for k in d])


def v4_chars():
    mat("4", {"x": ["a", "b"], "grid": np.array([["a", "b"], ["c", "d"]])})
    mat("4", {"x": ["a", "b"]}, oned_as="column")


for dtype, minimum in (("int8", -128), ("int16", -32768), ("int32", -2147483648)):
    case("Market minimum " + dtype, lambda: market(np.array([[minimum, 1], [-1, 0]], dtype=dtype)))
case("MAT default struct", default_struct)
case("MAT empty string", lambda: mat("5", {"x": "", "words": ["", ""]}))
case("MAT NUL", nul_chars)
case("MAT uint16 codec", uint16_chars)
case("MAT native", lambda: print(sio.loadmat(BytesIO(saved("5", 2)), byte_order="native")["x"].tolist()))
case("MAT early stop", lambda: print(sio.loadmat(BytesIO(saved("5", [1, 2]) + b"12345678"),
                                                variable_names="x")["x"].tolist()))
for fmt in ("4", "5"):
    case("MAT duplicates " + fmt, lambda: duplicates(fmt))
    case("MAT empty arrays " + fmt, lambda: empty_arrays(fmt))
case("MAT v4 chars", v4_chars)
case("MAT bytes", lambda: mat("5", {"x": b"abc", "padded": b"a\0b"}))
case("Market uint64", lambda: market(np.array([[1, 2], [3, 4]], dtype="uint64")))
case("Market uint64 zero diagonal", lambda: market(np.array([[0, 2], [3, 0]], dtype="uint64")))
for fmt in ("4", "5"):
    for order in ("row", "column"):
        case("MAT %s empty character %s" % (fmt, order),
             lambda: mat(fmt, {"grades": ["A", "", "B"]}, oned_as=order))
        case("MAT %s empty word %s" % (fmt, order),
             lambda: mat(fmt, {"grades": ["AA", "", "B"]}, oned_as=order))


# Compare the complete tagged element, including every nested class,
# dimension, numeric type and value, without the dated file header.
def mat_element(value, resave=False, **kw):
    raw = saved("5", value, **kw)
    if resave:
        raw = saved("5", sio.loadmat(BytesIO(raw))["x"], **kw)
    print(sio.whosmat(BytesIO(raw)))
    print(raw[128:].hex())


def nested_cell():
    x = np.empty(2, object)
    x.flat[0] = np.array(1, object)
    x[1] = np.array([np.uint8(3), np.float32(1)], object)
    mat_element(x, resave=True, oned_as="column")


def ignored_cells():
    loaded = sio.loadmat(BytesIO(saved("5", np.array([1], object))))["x"]
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        f = BytesIO()
        sio.savemat(f, {"_x": loaded, "_bad": np.array([None], object), "ok": 1})
        print(sio.whosmat(f))
        print([(x.category.__name__, str(x.message)) for x in w])


class Point:
    def __init__(self):
        self.x, self.y, self._private = 1, 2, None


case("MAT numeric cell resave", lambda: mat_element(np.array([1], object), resave=True))
case("MAT multidimensional cell resave", lambda: mat_element(np.arange(4).reshape(1, 2, 2).astype(object),
                                                            resave=True, do_compression=True))
case("MAT nested cell resave", nested_cell)
case("MAT empty cell resave", lambda: mat_element(np.empty((0, 3), object), resave=True))
case("MAT record shapes", lambda: print(sio.whosmat("records.mat")))
case("MAT ignored cells", ignored_cells)
case("MAT scalar struct resave", lambda: mat_element({"a": np.array([1], object)}, resave=True))
case("MAT empty mapping", lambda: mat_element({}))
case("MAT empty mapping resave", lambda: mat_element({}, resave=True))
case("MAT public attributes", lambda: mat_element(Point()))
case("MAT ragged lists", lambda: mat_element([[1], [2, 3]]))
case("MAT ragged singleton", lambda: mat_element([np.ones((1, 1)), np.arange(1)]))
case("MAT ragged array", lambda: mat_element([np.eye(2), np.arange(2)]))
case("MAT ragged empty list", lambda: mat_element([[], np.zeros((0, 1))]))
case("MAT ragged empty arrays", lambda: mat_element([np.zeros((0, 1)), np.arange(0)]))
case("MAT mixed bytes", lambda: mat_element([1, b"a"]))
case("MAT explicit bytes cell", lambda: mat_element(np.array([b"a", 1], object)))
case("MAT field ASCII", lambda: mat_element({"é": 1}))
case("MAT empty field", lambda: mat_element({"": 1}))
case("MAT long field", lambda: mat_element({"a"*63: 1}, long_field_names=True))
case("MAT too long field", lambda: mat_element({"a"*64: 1}, long_field_names=True))
case("MAT struct orientation", lambda: mat_element({"a": 1}, oned_as="bad"))
case("MAT empty variable", lambda: sio.savemat(BytesIO(), {"": None}))
case("MAT variable encoding", lambda: sio.savemat(BytesIO(), {"猫": None}))
case("MAT invalid cell", lambda: mat_element(np.array([None], object)))
case("MAT invalid set", lambda: mat_element(np.array([{1, 2}], object)))
# A symmetric permutation can cancel out if applied on both saves.
case("MAT multidimensional cell order", lambda: mat_element(np.arange(4).reshape(1, 2, 2).astype(object)))


def mat_mappings():
    from collections import ChainMap, UserDict
    mat_element(UserDict({"a": 1, "b": np.array([1], object)}))
    mat_element(ChainMap({"b": 1}, {"a": 2}))


case("MAT mappings", mat_mappings)


class ArrayLike:
    def __array__(self, dtype=None, copy=None):
        return np.arange(3)


class ArrayWithFields(ArrayLike):
    def __init__(self):
        self.x = 10


def ellipsis_assignment():
    scalar = np.empty((), object)
    vector = np.empty(1, object)
    for v in ([1], [1, 2], (3, 4), np.array(5, object), np.array([6])):
        scalar[...] = v
        vector[0, ...] = v
        print(scalar.item() is v, vector.item() is v, scalar.item(), vector.item())


def byte_strings(value):
    mat_element(value)
    a = sio.loadmat(BytesIO(saved("5", value)))["x"]
    print(a.shape, [x.tolist() for x in a.ravel()] if a.dtype.kind == "O" else a.tolist())


def ambiguous_align():
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            print(np.dtype("i4", align=np.array([0, 1])))
        finally:
            print([(x.category.__name__, str(x.message)) for x in w])


case("MAT array protocol", lambda: mat_element(ArrayLike()))
case("MAT array protocol with fields", lambda: mat_element(ArrayWithFields()))
case("object ellipsis assignment", ellipsis_assignment)
case("MAT mixed undecodable bytes", lambda: byte_strings([b"\xff", "b"]))
case("MAT mixed ASCII bytes", lambda: byte_strings(["b", b"a"]))
case("MAT blank bytes", lambda: byte_strings([b"", b""]))
case("MAT raw bytes", lambda: byte_strings([b"\xff"]))
case("MAT raw byte padding", lambda: byte_strings([b"a\xff", b""]))
case("MAT raw bytes and numeric", lambda: byte_strings([b"\xff", 1]))
case("MAT ragged empty strings", lambda: mat_element([[], np.empty((0, 1), "U1")]))
case("MAT ragged empty strings reversed", lambda: mat_element([np.empty((0, 1), "U1"), []]))
case("MAT matching empty strings", lambda: mat_element([np.empty((0, 2), "U1"), np.empty((0, 2), "U1")]))
case("MAT ragged empty prefix", lambda: mat_element([np.zeros((0, 2)), np.zeros((0, 2, 3))]))
case("MAT ragged empty suffix", lambda: mat_element([np.zeros((0, 2, 3)), np.zeros((0, 2, 4))]))
case("MAT Unicode digit field", lambda: mat_element({"٢a": 1}))
case("dtype missing argument", lambda: print(np.dtype(align=True)))
case("dtype ambiguous align", ambiguous_align)
case("dtype scalar align", lambda: print(np.dtype(dtype="i4", align=True)))
case("dtype list field", lambda: print(np.dtype([["f", "i4"]])))
case("dtype short field", lambda: print(np.dtype([("f",)])))
case("dtype long field", lambda: print(np.dtype([("a", "i4", 1, 2)])))
case("dtype invalid field type", lambda: print(np.dtype([("f", "bad")])))
case("dtype invalid comma string", lambda: print(np.dtype("bad,foo")))
case("dtype invalid second format", lambda: print(np.dtype("i4,bad")))
case("dtype duplicate field", lambda: print(np.dtype([("a", "i4"), ("a", "f8")])))
case("dtype invalid field shape", lambda: print(np.dtype([("a", "i4", -1)])))
case("dtype invalid mapping format", lambda: print(np.dtype({"names": ["a"], "formats": ["bad"]})))
raw_elements()
raw_names()


def element(tag, payload):
    return struct.pack("<II", tag, len(payload)) + payload + b"\0" * (-len(payload) % 8)


def text_elements():
    # (the text a character matrix holds: laid over its dimensions, more characters left out, fewer an error; none at
    # all, blanks; the types that are text)
    for dims in ((1, 0), (1, 1), (1, 2), (2, 2)):
        for tag, payload in ((16, b""), (16, b"\xff\xa9"), (16, b"\xc3\xa9b"), (16, b"\xe2\x82"), (2, b"a\xe9b\0"), (4, b"a\0b"),
                             (17, b"a\0b\0"), (18, b"a\0\0\0"), (5, b""), (5, b"a\0\0\0"), (9, b"abcdefgh")):
            body = element(6, struct.pack("<II", 4, 0)) + element(5, struct.pack("<2i", *dims)) + element(1, b"x")
            data = b"MATLAB 5.0 MAT-file".ljust(124, b"\0") + b"\0\1IM" + element(14, body + element(tag, payload))
            for strings in (True, False):
                try:
                    a = sio.loadmat(BytesIO(data), chars_as_strings=strings)["x"]
                    print(dims, tag, payload, a.tolist(), a.shape)
                except (TypeError, ValueError) as e:
                    print(dims, tag, payload, type(e).__name__, e)


def names_first():
    # (a variable's name is checked before its fields; the digits a field may not start with are ASCII's)
    for name in ("\u20ac", "\xe9", "x"):
        for field in ("", "\xe9", "ok", "\u0663", "\xb2x", "\uff11a", "1a", "_a"):
            f = BytesIO()
            with warnings.catch_warnings(record=True) as w:
                warnings.simplefilter("always")
                try:
                    sio.savemat(f, {name: {field: 1, "z": 2}})
                    print(ascii(name), ascii(field), sio.loadmat(f, simplify_cells=True)[name], [str(i.message) for i in w])
                except (IndexError, UnicodeEncodeError) as e:
                    print(ascii(name), ascii(field), type(e).__name__, ascii(str(e)))


case("MAT text elements", text_elements)
case("MAT names first", names_first)
