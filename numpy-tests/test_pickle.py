# Arrays, dtypes and scalars through pickle and copy, np.save and np.load of objects, and pickles NumPy 2.5.1 wrote itself
# (REAL, protocols 2 and 5), compared with NumPy by numpy-tests/run.py. The bytes written are compared too, so what is written here
# NumPy reads.
# Not compared, as Sagebrush differs: the byte order of strings (held in the machine's own here), and the pickles of what isn't here yet (bytes, dates, records, float16, masked arrays, integers past 2**53 in an array), which
# are refused in words: test/numpy-pickle.test.ts.
import base64
import copy
import io
import pickle
import tempfile
import numpy as np

REAL = [
    ('f8', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwJLA4ZxCmNudW1weQpkdHlwZQpxC1gCAAAAZjhxDImIh3ENUnEOKEsDWAEAAAA8cQ9OTk5K/////0r/////SwB0cRBiiWgDWDEAAAAAAAAAAAAAAAAAAAAAAMOwPwAAAAAAAABAAAAAAAAACEAAAAAAAAAQQAAAAAAAABRAcRFoBYZxElJxE3RxFGIu'),
    ('f8', 5, 'gAWVpgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWMAAAAAAAAAAAAAAAAAAAAAAAAAAAAPA/AAAAAAAAAEAAAAAAAAAIQAAAAAAAABBAAAAAAAAAFECUjAVudW1weZSMBWR0eXBllJOUjAJmOJSJiIeUUpQoSwOMATyUTk5OSv////9K/////0sAdJRiSwJLA4aUjAFDlHSUUpQu'),
    ('F', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwJLA4ZxCmNudW1weQpkdHlwZQpxC1gCAAAAZjhxDImIh3ENUnEOKEsDWAEAAAA8cQ9OTk5K/////0r/////SwB0cRBiiGgDWDEAAAAAAAAAAAAAAAAAAAAAAAhAAAAAAAAAw7A/AAAAAAAAEEAAAAAAAAAAQAAAAAAAABRAcRFoBYZxElJxE3RxFGIu'),
    ('F', 5, 'gAWVpgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAhAAAAAAAAA8D8AAAAAAAAQQAAAAAAAAABAAAAAAAAAFECUjAVudW1weZSMBWR0eXBllJOUjAJmOJSJiIeUUpQoSwOMATyUTk5OSv////9K/////0sAdJRiSwJLA4aUjAFGlHSUUpQu'),
    ('>i4', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwKFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAGk0cQyJiIdxDVJxDihLA1gBAAAAPnEPTk5OSv////9K/////0sAdHEQYoloA1gMAAAAAAAAAcO/w7/Dv8O+cRFoBYZxElJxE3RxFGIu'),
    ('>i4', 5, 'gAWVfAAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWCAAAAAAAAAAAAAAB/////pSMBW51bXB5lIwFZHR5cGWUk5SMAmk0lImIh5RSlChLA4wBPpROTk5K/////0r/////SwB0lGJLAoWUjAFDlHSUUpQu'),
    ('b', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwKFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAGIxcQyJiIdxDVJxDihLA1gBAAAAfHEPTk5OSv////9K/////0sAdHEQYoloA1gCAAAAAQBxEWgFhnESUnETdHEUYi4='),
    ('b', 5, 'gAWVdgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWAgAAAAAAAAABAJSMBW51bXB5lIwFZHR5cGWUk5SMAmIxlImIh5RSlChLA4wBfJROTk5K/////0r/////SwB0lGJLAoWUjAFDlHSUUpQu'),
    ('c8', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwGFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAGM4cQyJiIdxDVJxDihLA1gBAAAAPHEPTk5OSv////9K/////0sAdHEQYoloA1gJAAAAAADCgD8AAABAcRFoBYZxElJxE3RxFGIu'),
    ('c8', 5, 'gAWVfAAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWCAAAAAAAAAAAAIA/AAAAQJSMBW51bXB5lIwFZHR5cGWUk5SMAmM4lImIh5RSlChLA4wBPJROTk5K/////0r/////SwB0lGJLAYWUjAFDlHSUUpQu'),
    ('U', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwKFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAFUzcQyJiIdxDVJxDihLA1gBAAAAPHEPTk5OSwxLBEsIdHEQYoloA1gaAAAAYQAAAAAAAAAAAAAAYgAAAMOpAAAAAMO2AQBxEWgFhnESUnETdHEUYi4='),
    ('U', 5, 'gAWVhgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWGAAAAAAAAABhAAAAAAAAAAAAAABiAAAA6QAAAAD2AQCUjAVudW1weZSMBWR0eXBllJOUjAJVM5SJiIeUUpQoSwOMATyUTk5OSwxLBEsIdJRiSwKFlIwBQ5R0lFKULg=='),
    ('>U', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwKFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAFUzcQyJiIdxDVJxDihLA1gBAAAAPnEPTk5OSwxLBEsIdHEQYoloA1gYAAAAAAAAYQAAAAAAAAAAAAAAYgAAAGMAAABkcRFoBYZxElJxE3RxFGIu'),
    ('>U', 5, 'gAWVhgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWGAAAAAAAAAAAAABhAAAAAAAAAAAAAABiAAAAYwAAAGSUjAVudW1weZSMBWR0eXBllJOUjAJVM5SJiIeUUpQoSwOMAT6UTk5OSwxLBEsIdJRiSwKFlIwBQ5R0lFKULg=='),
    ('O', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwSFcQpjbnVtcHkKZHR5cGUKcQtYAgAAAE84cQyJiIdxDVJxDihLA1gBAAAAfHEPTk5OSv////9K/////0s/dHEQYoldcREoSwFYAQAAAGFxEk5dcRNLAmFldHEUYi4='),
    ('O', 5, 'gAWVlgAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAxfcmVjb25zdHJ1Y3SUk5SMBW51bXB5lIwHbmRhcnJheZSTlEsAhZRDAWKUh5RSlChLAUsEhZRoA4wFZHR5cGWUk5SMAk84lImIh5RSlChLA4wBfJROTk5K/////0r/////Sz90lGKJXZQoSwGMAWGUTl2USwJhZXSUYi4='),
    ('0d', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBKWNudW1weQpkdHlwZQpxClgCAAAAaThxC4mIh3EMUnENKEsDWAEAAAA8cQ5OTk5K/////0r/////SwB0cQ9iiWgDWAgAAAADAAAAAAAAAHEQaAWGcRFScRJ0cRNiLg=='),
    ('0d', 5, 'gAWVeQAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWCAAAAAAAAAADAAAAAAAAAJSMBW51bXB5lIwFZHR5cGWUk5SMAmk4lImIh5RSlChLA4wBPJROTk5K/////0r/////SwB0lGIpjAFDlHSUUpQu'),
    ('empty', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbmRhcnJheQpxAUsAhXECY19jb2RlY3MKZW5jb2RlCnEDWAEAAABicQRYBgAAAGxhdGluMXEFhnEGUnEHh3EIUnEJKEsBSwBLA4ZxCmNudW1weQpkdHlwZQpxC1gCAAAAZjhxDImIh3ENUnEOKEsDWAEAAAA8cQ9OTk5K/////0r/////SwB0cRBiiWNfX2J1aWx0aW5fXwpieXRlcwpxESlScRJ0cRNiLg=='),
    ('empty', 5, 'gAWVdgAAAAAAAACME251bXB5Ll9jb3JlLm51bWVyaWOUjAtfZnJvbWJ1ZmZlcpSTlCiWAAAAAAAAAACUjAVudW1weZSMBWR0eXBllJOUjAJmOJSJiIeUUpQoSwOMATyUTk5OSv////9K/////0sAdJRiSwBLA4aUjAFDlHSUUpQu'),
    ('scalar', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpzY2FsYXIKcQBjbnVtcHkKZHR5cGUKcQFYAgAAAGY0cQKJiIdxA1JxBChLA1gBAAAAPHEFTk5OSv////9K/////0sAdHEGYmNfY29kZWNzCmVuY29kZQpxB1gFAAAAAADDgD9xCFgGAAAAbGF0aW4xcQmGcQpScQuGcQxScQ0u'),
    ('scalar', 5, 'gAWVZgAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAZzY2FsYXKUk5SMBW51bXB5lIwFZHR5cGWUk5SMAmY0lImIh5RSlChLA4wBPJROTk5K/////0r/////SwB0lGJDBAAAwD+UhpRSlC4='),
    ('str_', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpzY2FsYXIKcQBjbnVtcHkKZHR5cGUKcQFYAgAAAFUycQKJiIdxA1JxBChLA1gBAAAAPHEFTk5OSwhLBEsIdHEGYmNfY29kZWNzCmVuY29kZQpxB1gIAAAAYQAAAGIAAABxCFgGAAAAbGF0aW4xcQmGcQpScQuGcQxScQ0u'),
    ('str_', 5, 'gAWVZAAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAZzY2FsYXKUk5SMBW51bXB5lIwFZHR5cGWUk5SMAlUylImIh5RSlChLA4wBPJROTk5LCEsESwh0lGJDCGEAAABiAAAAlIaUUpQu'),
    ('dtype', 2, 'gAJjbnVtcHkKZHR5cGUKcQBYAgAAAGY4cQGJiIdxAlJxAyhLA1gBAAAAPnEETk5OSv////9K/////0sAdHEFYi4='),
    ('dtype', 5, 'gAWVNwAAAAAAAACMBW51bXB5lIwFZHR5cGWUk5SMAmY4lImIh5RSlChLA4wBPpROTk5K/////0r/////SwB0lGIu'),
    ('matrix', 2, 'gAJjbnVtcHkuX2NvcmUubXVsdGlhcnJheQpfcmVjb25zdHJ1Y3QKcQBjbnVtcHkKbWF0cml4CnEBSwCFcQJjX2NvZGVjcwplbmNvZGUKcQNYAQAAAGJxBFgGAAAAbGF0aW4xcQWGcQZScQeHcQhScQkoSwFLAksChnEKY251bXB5CmR0eXBlCnELWAIAAABpOHEMiYiHcQ1ScQ4oSwNYAQAAADxxD05OTkr/////Sv////9LAHRxEGKJaANYIAAAAAEAAAAAAAAAAgAAAAAAAAADAAAAAAAAAAQAAAAAAAAAcRFoBYZxElJxE3RxFGIu'),
    ('matrix', 5, 'gAWVqgAAAAAAAACMFm51bXB5Ll9jb3JlLm11bHRpYXJyYXmUjAxfcmVjb25zdHJ1Y3SUk5SMBW51bXB5lIwGbWF0cml4lJOUSwCFlEMBYpSHlFKUKEsBSwJLAoaUaAOMBWR0eXBllJOUjAJpOJSJiIeUUpQoSwOMATyUTk5OSv////9K/////0sAdJRiiUMgAQAAAAAAAAACAAAAAAAAAAMAAAAAAAAABAAAAAAAAACUdJRiLg=='),
]


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(tag, "->", r)


def tell(r):
    if isinstance(r, np.matrix):
        return "matrix", type(r).__name__, r.tolist(), str(r.dtype)
    if isinstance(r, np.ndarray):
        f = r.flags
        return r.tolist(), r.dtype.str if r.dtype.kind != "U" else r.dtype.itemsize, r.shape, f.c_contiguous, f.f_contiguous, f.writeable
    return repr(r), type(r).__name__


for name, p, b in REAL:
    show("NumPy's %s %d" % (name, p), lambda: tell(pickle.loads(base64.b64decode(b))))
    # (as NumPy 1 named them)
    if p == 2:
        old = base64.b64decode(b).replace(b"numpy._core.", b"numpy.core.")
        show("NumPy 1's " + name, lambda: tell(pickle.loads(old)))

A = np.arange(12.).reshape(3, 4)
CASES = {
    "C": A, "F": np.asfortranarray(A), "T": A.T, "step": A[:, ::2], "back": A[::-1], "row": A[1], "0-d": np.array(2.5),
    "one": np.ones((1, 1)), "empty": np.zeros((0, 3)), "empty 1": np.array([]), "3-d": np.arange(24).reshape(2, 3, 4).transpose(1, 0, 2),
    "nan": np.array([np.nan, -0.0, np.inf]), "far": np.array([2**53 - 1, -2**53 + 1, -1]), "ufar": np.array([2**53 - 1], "u8"),
    "text": np.array([["a", ""], ["b\u00e9", "\U0001f600x"]]), "text F": np.asfortranarray(np.array([["a", "b"], ["cc", "d"]])),
    "no text": np.array(["", ""]), "surrogates": np.array(["\ud83d", "\ude00"]), "text 0": np.zeros((0, 2), "U3"),
    "objects": np.array([1, "a", None, [2, {"b": 3}], 2.5], dtype=object), "objects F": np.asfortranarray(np.array([[1, "a"], [None, 2]], dtype=object)),
    "object": np.array({"a": 1}, dtype=object), "objects 0": np.zeros((2, 0), dtype=object), "matrix": np.matrix([[1, 2], [3, 4]]),
}
for d in "? i1 u1 i2 u2 i4 u4 i8 u8 f4 f8 c8 c16 >i2 >u4 >i8 >f4 >f8 >c16 U4".split():
    CASES[d] = np.array([[0, 1], [1, 0]]).astype(d)
for name, a in CASES.items():
    for p in range(6):
        s = pickle.dumps(a, p)
        r = pickle.loads(s)
        show("%s %d" % (name, p), lambda: (tell(r), type(r) is type(a), r is not a, base64.b64encode(s)))
    show(name + " copied", lambda: (tell(copy.copy(a)), tell(copy.deepcopy(a))))

# what a view drags along: its own elements only
big = np.zeros(100000)
print(len(pickle.dumps(big[:3])) < 400, len(pickle.dumps(big[::50000])) < 400)
# the copy is its own
r = pickle.loads(pickle.dumps(A))
r[0, 0] = 9
print(A[0, 0], r[0, 0], r.sum(), (r @ r.T).shape, r.dtype is not None and r.dtype == np.float64)
f = np.arange(3.)
f.flags.writeable = False
print([pickle.loads(pickle.dumps(f, p)).flags.writeable for p in range(6)])

# dtypes, scalars and what holds arrays
for d in "? i1 u8 f4 f8 c16 O U0 U3 >f8 >i4 =i4".split():
    d = np.dtype(d)
    show("dtype %r" % d, lambda: (d.__reduce__()[1:], [pickle.loads(pickle.dumps(d, p)) == d for p in range(2, 6)], copy.copy(d) == d, copy.deepcopy(d) == d))
d = pickle.loads(pickle.dumps(np.dtype(">f8")))
print(np.ones(2, d), np.ones(2, d).dtype, d.newbyteorder(), np.dtype(d), np.dtype("f8"), np.ones(1).dtype, d.itemsize, d.kind, hash(d) == hash(np.dtype(">f8")))
d = pickle.loads(pickle.dumps(np.dtype("f8")))
print(np.result_type(d, "f4"), np.can_cast(d, "f4"), A.astype(d).dtype, (np.ones(2, d) + 1).dtype, np.arange(3, dtype=d), np.zeros(2, d).tolist(), np.promote_types("i4", d))
for x in (np.float64(0.1), np.float32(1.5), np.int8(-3), np.int64(2**62 + 1), np.uint64(2**64 - 1), np.bool_(True), np.complex64(1 + 2j), np.str_("ab")):
    show(repr(x), lambda: [(repr(y), type(y).__name__) for y in [pickle.loads(pickle.dumps(x, p)) for p in range(6)] + [copy.copy(x), copy.deepcopy(x)]])
    if not isinstance(x, str):
        show("  bytes", lambda: (x.__reduce_ex__(2)[1], [base64.b64encode(pickle.dumps([x, x], p)) for p in range(6)]))


y = pickle.loads(pickle.dumps({"scalars": [np.float64(1), np.True_]}))["scalars"]
print(y, y[1] is np.True_)


class Held:
    def __init__(self, a):
        self.a, self.by = a, {"rows": [a, a[0]], 1: np.float32(2)}


for p in range(6):
    b = io.BytesIO()
    pickle.dump(Held(A), b, p)
    b.seek(0)
    h = pickle.load(b)
    print(p, tell(h.a), h.by["rows"][0] is h.a, tell(h.by["rows"][1]), repr(h.by[1]))
L = [1]
both = {"a": A, "again": A, "o": np.array([L, L, None], dtype=object), "L": L}
r = pickle.loads(pickle.dumps(both))
print(r["a"] is r["again"], r["o"][0] is r["o"][1], r["o"][0] is r["L"])
o = np.array([None, 1], dtype=object)
o[0] = o
r = pickle.loads(pickle.dumps(o))
print(r[0] is r, r[1], r.dtype, r.shape)
p = pickle.loads(pickle.dumps(np.polynomial.Polynomial([1, 2, 3])))
print(p(2), pickle.loads(pickle.dumps(np.poly1d([1, 2])))(3))

# copy.deepcopy copies what an array of objects holds; copy.copy doesn't
o = np.array([[1], {"a": [2]}, None], dtype=object)
shallow, deep = copy.copy(o), copy.deepcopy(o)
o[0].append(9)
o[1]["a"].append(9)
print(shallow, deep)
x = [L, np.array([L, None], dtype=object)]
y = copy.deepcopy(x)
print(y[0] is y[1][0], y[0] is L)

# the functions themselves
a = np.zeros(2)
for state in (3, (1, (3,), np.dtype("f8"), False, b"12"), (2, (1,), np.dtype("f8"), False, bytes(8)), (1, (1,), np.dtype("f8"), False, 3)):
    show("state", lambda: a.__setstate__(state))
a.__setstate__(((2,), np.dtype("i1"), False, b"12"))
print(a, a.dtype)
print([x if i else x.__name__ for i, x in enumerate(np.arange(2).__reduce__())])

# a dtype's own state: versions 0 to 4, the last with a dict of the person's after it
for state in ((99, "<", None, None, None, -1, -1, 0), (5, ">", None, None, None, -1, -1, 0, None), (-1, "<", None, None, None, -1, -1, 0),
              (3, "<"), ("<",), (3, "<", None, None, None, -1, -1, 0, 1, 2), ("a", "<", None, None, None, -1, -1, 0),
              (4, ">", None, None, None, -1, -1, 0, None), (3, ">", None, None, None, -1, -1, 0), (2, ">", None, None, None, -1, -1),
              (1, ">", None, None, -1, -1), (">", None, None, -1, -1)):
    def states():
        d = np.dtype("f8", False, True)
        d.__setstate__(state)
        return d.str
    show("dtype state", states)

# np.save and np.load
for name in ("objects", "objects F", "object", "objects 0"):
    b = io.BytesIO()
    np.save(b, CASES[name])
    show("save " + name, lambda: (b.getvalue(), tell(np.load(io.BytesIO(b.getvalue()), allow_pickle=True))))
    show("load " + name, lambda: np.load(io.BytesIO(b.getvalue())))
b = io.BytesIO()
np.savez(b, a=A, o=o)
b.seek(0)
z = np.load(b, allow_pickle=True)
print(z["a"].sum(), z["o"])


class Counts:
    n = 0

    def __getstate__(self):
        self.n += 1
        return {"n": self.n}


# (each object is asked for its state once)
for save in (np.save, np.savez, np.savez_compressed):
    b, x = io.BytesIO(), Counts()
    save(b, np.array([x, None], dtype=object))
    b.seek(0)
    z = np.load(b, allow_pickle=True)
    print(save.__name__, x.n, (z if save is np.save else z["arr_0"])[0].n)
with tempfile.TemporaryDirectory() as t:
    np.savez(t + "/o.npz", o=o)
    try:
        np.savez(t + "/o.npz", a=A, o=np.array([1, 2], dtype=object), allow_pickle=False)
    except ValueError as e:
        print(e)
show("a pickle", lambda: tell(np.load(io.BytesIO(pickle.dumps(A)), allow_pickle=True)))
try:
    np.load(io.BytesIO(b"hello, there"), allow_pickle=True)
except pickle.UnpicklingError as e:
    print(str(e)[:24], str(e)[-12:])
with tempfile.TemporaryDirectory() as t:
    np.save(t + "/o.npy", o)
    print(np.load(t + "/o.npy", allow_pickle=True))
