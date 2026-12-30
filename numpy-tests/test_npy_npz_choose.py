# np.save and np.load (strings, Fortran order, byte orders, malformed files), np.savez, np.savez_compressed and NpzFile,
# np.choose, np.unique_all and its three siblings, compared with NumPy by numpy-tests/run.py.
# Not compared, as Sagebrush differs: arrays of objects (saved as a pickle by NumPy, refused here), the type of a
# memory-mapped array, the order of np.unique_values and np.unique(sorted=False) (NumPy's isn't sorted; ours is), and strings
# in the other byte order (held in the machine's own here).
import base64
import io
import os
import tempfile
import warnings
import numpy as np

warnings.simplefilter("ignore")
A = np.array


def show(tag, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(tag, "->", r.replace("\n", " "))


def trip(a):
    b = io.BytesIO()
    np.save(b, a)
    b.seek(0)
    r = np.load(b)
    return r, r.dtype, r.shape, r.flags.c_contiguous, r.flags.f_contiguous, r.flags.writeable, b.getvalue()[:256]


U = A([["b", "a", "x"], ["d", "c", "yy"]])
for a in (U, np.asfortranarray(U), A(["", "a\0b", "\u00e9\U0001f600"]), A("ab"), np.zeros((0, 2), "U3"), A(3.5), np.asfortranarray(np.ones((2, 3))),
          np.arange(12).reshape(3, 4)[:, ::2], np.arange(6).reshape(2, 3).T, A([1, 2], ">i4"), A([1 + 2j]), A([True, False]), A([], "f4"),
          np.zeros((3, 0)), A([2**40], "u8"), A([1.5, -0.0, np.nan], "f4"), np.zeros((1,) * 5), [1, 2], 7, np.matrix([[1, 2]])):
    show("save", lambda: trip(a))


def raw(head, body=b"", version=1):
    if isinstance(head, str):
        head = head.encode()
    return io.BytesIO(b"\x93NUMPY" + bytes([version, 0]) + len(head).to_bytes(2 if version == 1 else 4, "little") + head + body)


def head(descr="<i4", fortran=False, shape=(2,)):
    return "{'descr': %r, 'fortran_order': %r, 'shape': %r, }" % (descr, fortran, shape)


two = b"\1\0\0\0\2\0\0\0"
for tag, f in (("plain", raw(head(), two)), ("version 2", raw(head(), two, 2)), ("version 3", raw(head(), two, 3)), ("version 4", raw(head(), two, 4)),
               ("strings", raw(head("<U1", True, (2, 2)), "abcd".encode("utf-32-le"))), ("short", raw(head(), two[:5])), ("longer", raw(head(), two + b"x")),
               ("no header", raw(b"")), ("not a dict", raw("[1]")), ("keys", raw("{'descr': '<i4'}")),
               ("shape list", raw("{'descr': '<i4', 'fortran_order': False, 'shape': [2]}", two)), ("shape float", raw(head(shape=(2.,)), two)),
               ("order", raw("{'descr': '<i4', 'fortran_order': 1, 'shape': (2,)}", two)), ("python 2", raw("{'descr': '<i4', 'fortran_order': False, 'shape': (2L,), }", two)),
               ("descr", raw(head("<q9"), two)), ("objects", raw(head("|O"), two)), ("big header", raw(head() + " " * 11000, two)),
               ("scalar", raw(head(shape=()), two[:4])), ("empty", io.BytesIO(b"")), ("text", io.BytesIO(b"hello world")), ("cut", io.BytesIO(b"\x93NUMPY\1\0"))):
    show("load " + tag, lambda: np.load(f))
show("load big header allowed", lambda: np.load(raw(head() + " " * 11000, two), max_header_size=20000))
show("load encoding", lambda: np.load(raw(head(), two), encoding="utf8"))
b = io.BytesIO()
np.save(b, A([1]))
np.save(b, U)
b.seek(0)
show("load, one after another", lambda: (np.load(b), np.load(b), b.read()))


def pack(f, *args, **named):
    b = io.BytesIO()
    f(b, *args, **named)
    b.seek(0)
    return np.load(b)


for f in (np.savez, np.savez_compressed):
    z = pack(f, A([1, 2]), U, x=np.arange(4000) % 3, **{"\u00e9": A(2.5)})
    show("npz", lambda: (z, z.files, len(z), list(z), "x" in z, "x.npy" in z, "q" in z, z["arr_0"], z["arr_1.npy"], z["\u00e9"], z["x"].sum(), z.f.x.shape))
    show("npz items", lambda: [(k, v.shape) for k, v in z.items()])
    show("npz get", lambda: (z.get("q", 5), z.get("x").size, list(z.keys())[:2], len(list(z.values()))))
    show("npz no key", lambda: z["q"])
    show("npz no attribute", lambda: z.f.q)
    show("npz name taken", lambda: pack(f, 1, arr_0=2))
    show("npz none", lambda: pack(f))
    show("npz many", lambda: pack(f, *range(7)))
    c = io.BytesIO()
    f(c, x=np.zeros(20000))
    print("npz compressed", len(c.getvalue()) < 2000)
Z1 = base64.b85decode(('P)h>@EdT%j2mk;8Apn%^J-7e=|NsC0|NjX96aa2vZDn&VZg6=401yC>000000000^000000001+>=)`A5Xs0;#!#)El3JWxq;934ZWC&xuA`uy'
              'mS0p-l$aNvUzCyx5_e0?DNY577iT0EqyqUGMmm~03bhIp0Ioy^28JXcPG*1r08mQ<1T6pn2nYZG03iTWdyyCa|NsC0|Ns9602BbjsV;7Cc>w?r'
              '0H6Q>0000008sz{000000GsR=>KhQr$WX>mt)7xvoLr=CrJ!z;X`!y8pq`drR8o|f7oT60k_r+JDJo3`3KwT27Ni2X8b&$_Mw&VbwF=||E=C3j'
              'V2096P?`lw0{~D<0|YGq000O8001EX%9C&d|NsC0|NsC02>=uTVRCX`FfMLzc>w?r0H6Q>0000008an_000000GsR=>KhQr$WX>mt)7xvoLr=C'
              'rJ!z;W}&X5pq`drR8o|f7oT60k_r-cOUx-w1&SAEBo?Fs`5GoVnmP)#3KRe?1{CnY9?EclP#g{bP)h*<Edwn8000O8001EXl<hsYP5=M^kN^Mx'
              '2><{90000000000fB^si003@bZDn&VZg6=}O928c11$gm2nYZG03iTWdyyAW0001>0000600000000000001h0f_(r0K=&+Zg6=}O928c11$gm'
              '00;m803iU%lW+r10001>0000900000000000001h0TKZK0AX@+Uob9iaCuNm1qJ{B000930|24`005i;00000'))
Z2 = base64.b85decode(('BO!PSP)h>@6aWAK001)uoL$afi_wGt004vl000F5004L{Zg6>%PE}1%Spfic0DC87WpiV4CpsV}JZUl~EFdRlZ*p{UVQyb<a%5$4CpsWTVQh0{'
              'EFdRyXkl<=CpsV~GAt=9AblVpARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr(hARr0_00sb1O9KQH'
              '0000005b)gU52I*HU$6x00jU500;m80B&z|WiE7hbZBL4Y;RCY0Rj{Q6aWAK001)uoL$afi_wGt004vl000F50000000000004ji00000crI>m'
              'c~DCM0u%!j0000005b)gU52I*HU$6x00jU500;m800000000000Du9f0001PZ**lYba-@7O9ci10000200IDM0002e000090AV0wZ*6U5Zgc'))
with np.load(io.BytesIO(Z1)) as z:
    show("NumPy's own archive", lambda: [(k, v) for k, v in z.items()])
z = np.load(io.BytesIO(Z2[4:]))
show("another archive", lambda: (z.files, z["x"], z["note.txt"]))
bad = bytearray(Z2[4:])
bad[bad.index(b"\x93NUMPY") + 129] ^= 1
try:
    np.load(io.BytesIO(bytes(bad)))["x"]
except Exception as e:
    print("a damaged archive", str(e))
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "a")
    np.save(p, U)
    np.save(p + "2.npy", A([1, 2]))
    np.savez(p, u=U)
    print("files", sorted(os.listdir(d)))
    show("from a file", lambda: (np.load(p + ".npy"), np.load(p + "2.npy")))
    with np.load(p + ".npz") as z:
        show("npz from a file", lambda: z["u"])
    for mode in ("r", "c"):
        r = np.load(p + "2.npy", mmap_mode=mode)
        print("mapped", mode, r.tolist(), r.dtype, r.flags.writeable)
    show("mapped object", lambda: np.load(io.BytesIO(open(p + "2.npy", "rb").read()), mmap_mode="r"))
    with open(p + "3.npy", "wb") as f:
        f.write(open(p + "2.npy", "rb").read()[:-3])
    show("a cut file", lambda: np.load(p + "3.npy"))
    try:
        np.save(p + "2.npy", A([None]), allow_pickle=False)
    except ValueError as e:
        print("objects", e)
try:
    np.load("/nowhere/x.npy")
except FileNotFoundError as e:
    print("no file", e)

I=[[0,1,2],A([1,0,-1]),A([0,5,-4]),2,A(1),A([[0],[1]]),A([True,False]),[],A([0.,1.]),A([0,1],"u1"),A([0,1],"u8"),[0.5],"a",A([[0,1,2],[2,1,0]])]
C=[[[1,2,3],[4,5,6],[7,8,9]],[10,20,30],[A([1,2,3]),4.5,A([1j,2,3])],A([[1,2,3],[4,5,6]],"i1"),[["a","bb","c"],"zzz"],[],5,[[1,2],[3,4]],[A([True]),3],[None,1],[A([1],"f4"),1.5],[[[1],[2]],[[3],[4]]],A(3)]
for i in I:
    for c in C:
        for m in ("raise","clip","wrap"): show((repr(i),repr(c)[:40],m),lambda:np.choose(i,c,mode=m))
for m in (True,3,"x",None,0,1,2): show(("m",m),lambda:np.choose([0,5],[1,2],mode=m))
def o(d,sh=(2,)):
    r=np.full(sh,9,d); return (lambda x:(x is r,r))(np.choose([0,1],[[1,2],[3.7,4.7]],out=r))
for d in "f8 i8 f4 c16 ? O i1".split(): show(("out",d),lambda:o(d))
for s in ((3,),(1,2),(),(2,1)): show(("outs",s),lambda:o("f8",s))
def e(m):
    r=np.zeros(2,int);
    try: np.choose([0,9],[1,2],out=r,mode=m)
    except Exception as x: return type(x).__name__,r
    return r
show("oute",lambda:e("raise")); show("outc",lambda:e("clip"))
show("outl",lambda:np.choose([0,1],[1,2],out=[0,0])); show("kw",lambda:np.choose(a=[0],choices=[5])); show("m",lambda:A([0,1]).choose([5,6])); show("m2",lambda:A([0,1]).choose(5,6)); show("m3",lambda:A([0,1]).choose([5,6],None,"clip"))
show("many",lambda:np.choose([0],[[i] for i in range(40)])); show("matrix",lambda:np.choose(np.matrix([[0,1]]),[5,6]))
show("ro",lambda:np.choose([0,1],[1,2],out=np.broadcast_to(0,(2,))))
X=[A([3,1,3,2]),A([[3,1],[1,2]]),A([np.nan,1,np.nan]),A(["b","a","b"]),A([]),A(5),[2,2,1],A([True,False,True]),A([-0.,0.]),A([1j,1])]
for x in X:
    for f in (np.unique_all,np.unique_counts,np.unique_inverse): show((f.__name__,repr(x)),lambda:f(x))
    show(("uv",repr(x)),lambda:np.sort(np.unique_values(x))); show(("us",repr(x)),lambda:np.sort(np.unique(x,sorted=False)))
r=np.unique_all(A([1])); print(r._fields,type(r).__name__,type(r).__module__,np.unique_counts([1])._fields,np.unique_inverse([1])._fields)
show("us2",lambda:np.unique(A([3,1,3]),return_counts=True,sorted=False)); show("us3",lambda:np.unique(A([3,1,3]),False,False,False,None,sorted=True)); show("us4",lambda:np.unique([1],False,False,False,None,True))


# ---- the first reader's cases
def typed(f):
    r = f()
    return r, type(r).__name__, r.dtype.str if hasattr(r, "dtype") else None, np.asarray(r).flatten(order="K").tolist() if isinstance(r, (np.ndarray, np.matrix)) else None


O = np.empty(2, object)
O[0], O[1] = [1, 2], [3, 4]
CHOICES = {"objects": np.array([1, "red"], object), "lists": O, "U6": np.array(["a", "b"], "U6"), "be": np.array([[1, 2], [3, 4]], ">i4"),
           "list be": [np.array([1, 2], ">i4"), np.array([3, 4], ">i4")], "matrix": np.matrix([[1, 2], [3, 4]]), "matrices": [np.matrix([[1, 2]]), np.matrix([[3, 4]])],
           "U list": [np.array("a", "U6"), "b"], "0d": np.array(5), "none": np.zeros((0, 2)), "tuple": (1, 2.5), "3d": np.arange(8).reshape(2, 2, 2), "range": range(2),
           "str": "ab", "dict": {0: 5, 1: 6}, "F": np.asfortranarray([[1, 2], [3, 4]]), "None": [None, 1], "i1": np.array([1, 2], "i1"), "objects in a list": [O, O]}
INDEX = {"list": [0, 1], "1": 1, "F": np.asfortranarray([[0, 0], [1, 0]]), "matrix": np.matrix([[0, 1]]), "bool": [True, False], "be": np.array([0, 1], ">i4"), "int32": np.int32(1)}
for c, x in CHOICES.items():
    for i, a in INDEX.items():
        show("choose %s by %s" % (c, i), lambda: typed(lambda: np.choose(a, x)))
        if i in ("F", "matrix"):
            show("choose %s by %s, method" % (c, i), lambda: typed(lambda: a.choose(x)))
show("choose of an iterator", lambda: np.choose([0, 1], (i for i in range(3))))
for f in (np.unique_all, np.unique_counts, np.unique_inverse):
    show(f.__name__ + "'s class", lambda: isinstance(f([1]), type(f([2]))))


def npy(shape, descr, data):
    h = repr({"descr": descr, "fortran_order": False, "shape": shape}).encode().ljust(117) + b"\n"
    return b"\x93NUMPY\x01\x00" + len(h).to_bytes(2, "little") + h + data


for shape, descr, data in (((2,), "<U1", "00d8000000dc0000"), ((2,), "<U2", "00d800006100000000dc000062000000"), ((2,), "<U2", "6100000000d8000000dc000062000000")):
    show("npy %s" % data, lambda: (lambda a: (a, a.dtype.str))(np.load(io.BytesIO(npy(shape, descr, bytes.fromhex(data))))))
buf = io.BytesIO()
np.savez(buf, x=[0], y=[1])


def archive(old, new, count, key):
    z = np.load(io.BytesIO(buf.getvalue().replace(old, new, count)))
    try:
        r = z[key]
    except Exception as e:  # (zipfile's BadZipFile, here a ValueError)
        r = str(e)
    return z.files, len(z), list(z.keys()), [v.tolist() for v in z.values()] if count > 1 else None, r


show("another name in the archive", lambda: (archive(b"x.npy", b"z.npy", 1, "x"), archive(b"x.npy", b"z.npy", 1, "y")))
show("a name twice", lambda: archive(b"y.npy", b"x.npy", 2, "x"))
end = os.path.join(tempfile.mkdtemp(), "a.npz")
np.savez(end, x=1)


def closed_twice():
    z = np.load(end)
    return z["x"], z.close(), z.close(), z.files


show("closed twice", closed_twice)


def matrix_to_file(**kw):
    np.matrix([[1, 2], [3, 4]], dtype="i2").tofile(end, **kw)
    with open(end, "rb") as f:
        return f.read()


show("a matrix to a file", lambda: (matrix_to_file(), matrix_to_file(sep=",")))


# more arrays than a .zip archive's end record counts: the 64-bit form
buf = io.BytesIO()
np.savez(buf, **dict.fromkeys(map("a{}".format, range(65537)), np.array(7, "i1")))
z = np.load(io.BytesIO(buf.getvalue()))
last = buf.getvalue()[-98:]  # (without the places: NumPy's local headers are 20 bytes longer)
print("65,537 arrays ->", last[:48].hex(), last[56:64].hex(), last[72:92].hex(), len(z), z.files[-1], z["a65536"], z["a0"])
# data before the archive, a file the person opened, names with .npy inside, 64-bit sizes in the directory
buf = io.BytesIO()
np.savez(buf, **{"x": [1, 2], "a.npy.b": [3], "c.npy": [4]})
z = np.load(io.BytesIO(buf.getvalue()))
show("names", lambda: (z.files, z["a.npy.b"], z["c.npy"], z["x"]))
path = os.path.join(tempfile.mkdtemp(), "b.npz")
with open(path, "wb") as g:
    g.write(b"before" + buf.getvalue())
with open(path, "rb") as g:
    g.seek(6)
    z = np.load(g)
    show("data before the archive", lambda: (z["x"], z["c.npy"]))
    z.close()
    print("still open ->", g.closed)
buf = io.BytesIO()
np.savez(buf, x=[1, 2])
data = buf.getvalue()
at = data.index(b"PK\1\2")
end = data.index(b"PK\5\6")
row, wide = bytearray(data[at:end]), b"\1\0\x10\0" + 2 * int.from_bytes(data[at + 20:at + 24], "little").to_bytes(8, "little")
row[20:28], row[30:32] = b"\xff" * 8, b"\x14\0"
last = bytearray(data[end:])
last[12:16] = (len(row) + 20).to_bytes(4, "little")
show("64-bit sizes", lambda: np.load(io.BytesIO(data[:at] + bytes(row) + wide + bytes(last)))["x"])
h = b"{'descr': '<i8', 'fortran_order': False, 'shape': (1L,), }\n"
show("1L in version 3", lambda: np.load(io.BytesIO(b"\x93NUMPY\3\0" + len(h).to_bytes(4, "little") + h + bytes(8)))[:0])
show("choose U2", lambda: typed(lambda: np.choose([[0], [0]], np.array([""], "U2"))))
