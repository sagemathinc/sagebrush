# modf, frexp, ldexp, bitwise_count and logaddexp2 (lib/numpy/_more_ufuncs.py and the engine's loops), and the products of
# vectors vecdot, matvec and vecmat: values, types, memory order, out=, where=, casting=, dtype=, signature=, axes= and the
# words of the errors, as NumPy 2.5.1. Half precision, which is refused here, is left out.
import itertools
import warnings
import numpy as np

A, inf, nan = np.array, np.inf, np.nan


def text(r):
    if isinstance(r, tuple):
        return "(" + ", ".join(text(x) for x in r) + ")"
    if isinstance(r, np.matrix):
        return "matrix %s %s" % (r.dtype, r.tolist())
    if isinstance(r, np.ndarray):
        return "%s %s %s%s %s" % (type(r).__name__, r.dtype, r.shape, " F" if r.flags.f_contiguous and not r.flags.c_contiguous else "", r.tolist())
    return "%s %r" % (type(r).__name__, r)


def show(label, f, words=True):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        warnings.simplefilter("ignore", PendingDeprecationWarning)
        try:
            s = text(f())
        except Exception as e:
            s = "%s: %s" % (type(e).__name__, e) if words else type(e).__name__
    print(label, "->", s, "".join(" | %s" % x.message for x in w))


rng = np.random.default_rng(5)
NUM = [3.75, -0.0, 0.0, inf, -inf, nan, 5, -7, 0, 1 + 2j, "a", None, np.float32(2.5), np.int16(-5), np.int32(9), np.uint32(2**31), np.uint64(2**53),
       [1.5, -2.5], [], [[1, 2], [3, 4]], 2**70, 5e-324, -1e-310, 1.7e308, 1e22, np.float32(1e-45), A([1e-40, -3e38], "f4"), A([1, 300], "i2")]
for f in (np.modf, np.frexp):
    for v in NUM:
        show("%s %r" % (f.__name__, v), lambda: f(v))
for v in (5, -7, 0, 2**40, -2**63, 2**63, 2**64 - 1, 2**70, True, np.int8(-128), np.uint8(255), np.int16(-32768), np.uint64(2**63 + 1), np.int64(-2**62 - 1),
          [1, 2, 3], [[-1, 255], [256, 65535]], A([-128, 127, 0], "i1"), A([2**31, 2**32 - 1], "u4"), A([-2**31, 2**31 - 1], "i4"), A([2**40 - 1, -2**45 + 1]),
          A([3, None, 5], object), A([3, 2**80, -5], object), 1.5, "a", None, 1j, A([True, False])):
    show("bitwise_count %r" % (v,), lambda: np.bitwise_count(v))
for x in (0.5, np.float32(.5), [1, 2.5], 3, A([1, -3], "f4"), -0.0, inf, nan, 5e-324, 1.5e308, A([1, 2]), A([300, 2], "i2"), True, 1j, "a"):
    for e in (3, -3, 2000, -2000, -1070, 2.0, [1, 2], np.int8(4), np.uint8(4), np.int64(2**40), np.int64(-2**40), np.uint64(3), np.uint32(3), True, 2**33, 2**70, 1j, None):
        if not (type(x) is int and type(e) not in (int, float) or x is True):
            show("ldexp %r %r" % (x, e), lambda: np.ldexp(x, e))
x = np.concatenate([rng.uniform(-1, 1, 200) * 10. ** rng.integers(-320, 300, 200), rng.uniform(-9, 9, 100)])
for d in ("f8", "f4"):
    with np.errstate(all="ignore"):
        y = x.astype(d)
    show("modf many %s" % d, lambda: np.modf(y))
    show("frexp many %s" % d, lambda: np.frexp(y))
    show("ldexp many %s" % d, lambda: np.ldexp(y, rng.integers(-1100, 1100, 300)))
    show("ldexp near the smallest %s" % d, lambda: np.ldexp(y[200:], rng.integers(-1080, -1020, 100) if d == "f8" else rng.integers(-155, -120, 100)))
    m, e = np.frexp(y)
    show("frexp and back %s" % d, lambda: bool((np.ldexp(m, e) == y).all()))
show("bitwise_count many", lambda: np.bitwise_count(rng.integers(-2**52, 2**52, 300)))
# ---- logaddexp2
S = (1., -inf, inf, nan, 0, 3000, -1100., 1024.5, np.float32(2), np.int32(3), [0.5, 2], A([1, 2], "f4"))
for x, y in itertools.product(S, S):
    with np.errstate(all="ignore"):
        show("logaddexp2 %r %r" % (x, y), lambda: np.logaddexp2(x, y))
p, q = rng.uniform(-60, 60, (2, 300))
show("logaddexp2 f4", lambda: np.logaddexp2(A([1.5, -1, 0.5, -4, 100], "f4"), -1).tobytes())
show("logaddexp2 many", lambda: np.logaddexp2(p, q))
for f in (lambda: np.logaddexp2.reduce([1., 2, 3]), lambda: np.logaddexp2.reduce([]), lambda: np.logaddexp2.accumulate([1., 2, 3]), lambda: np.logaddexp2.outer([1., 2], [3, 4.]),
          lambda: np.logaddexp2.reduceat([1., 2, 3], [0, 2]), lambda: np.logaddexp2.reduce(np.ones((2, 3, 2)), axis=(0, 2)), lambda: np.logaddexp2.identity,
          lambda: np.logaddexp2(1, 2, dtype="f4"), lambda: np.logaddexp2([1., 2], 2, out=np.zeros(2, "f4")), lambda: np.logaddexp2([1., 2], 2, where=[True, False], out=np.zeros(2))):
    show("logaddexp2 method", f)
for mode in ("ignore", "raise"):
    with np.errstate(all=mode):
        for f in (lambda: np.logaddexp2(1e308, -1e308), lambda: np.logaddexp2(5000., 0.), lambda: np.logaddexp2(nan, 0.), lambda: np.logaddexp2(1.7e308, 1.7e308),
                  lambda: np.logaddexp2(np.float32(200), np.float32(0)), lambda: np.ldexp(1., 5000), lambda: np.ldexp([1., 2], -5000), lambda: np.ldexp(1., -1074),
                  lambda: np.ldexp(1.5, -1074), lambda: np.ldexp(np.float32(1), 200), lambda: np.ldexp(np.float32(3), -150), lambda: np.ldexp(inf, 3), lambda: np.ldexp(0., 5000),
                  lambda: np.modf([inf, nan]), lambda: np.frexp([inf, nan]), lambda: np.ldexp([1., 2.], [5000, -5000])):
            show("errstate %s" % mode, f)
# ---- the ufuncs themselves
for f in (np.modf, np.frexp, np.ldexp, np.bitwise_count, np.logaddexp2, np.vecdot, np.matvec, np.vecmat):
    print(repr(f), f.__name__, f.nin, f.nout, f.identity, getattr(f, "signature", None))
    show("isinstance", lambda: isinstance(f, np.ufunc))
    x = np.ones(3)
    for m in ("reduce", "accumulate"):
        show("%s.%s" % (f.__name__, m), lambda: getattr(f, m)(x))
    show("%s.reduceat" % f.__name__, lambda: f.reduceat(x, [0]))
show("ldexp.outer", lambda: np.ldexp.outer([1., 2, 3], [1, 2]))
show("vecdot.outer", lambda: np.vecdot.outer([1., 2, 3], [1, 2]))
for f in (np.modf, np.frexp, np.bitwise_count):
    show("%s.outer" % f.__name__, lambda: f.outer([1, 2], [1]))
x = A([1., 2, 3])
show("ldexp.at", lambda: (np.ldexp.at(x, [0, 0, 2], [1, 2, 3]), x)[1])
show("modf.at", lambda: np.modf.at(x, [0]))
show("vecdot.at", lambda: np.vecdot.at(x, [0], x))
k = A([7, 8])
show("bitwise_count.at", lambda: (np.bitwise_count.at(k, [0, 0]), k)[1])
# ---- memory order
B = np.arange(12.).reshape(3, 4) / 4
I = np.arange(12).reshape(3, 4)
for name, x, i in (("C", B, I), ("F", B.T, I.T), ("step", B[::2, ::-1], I[::2, ::-1]), ("3-D", np.arange(24.).reshape(2, 3, 4).transpose(1, 0, 2), np.arange(24).reshape(2, 3, 4).transpose(1, 0, 2))):
    for o in ("K", "C", "F", "A"):
        for f in (lambda: np.modf(x, order=o), lambda: np.frexp(x, order=o), lambda: np.ldexp(x, i, order=o), lambda: np.ldexp(x, 2, order=o), lambda: np.bitwise_count(i, order=o),
                  lambda: np.ldexp(x, i.copy(order="C"), order=o)):
            show("order %s %s" % (name, o), f)
show("order bad", lambda: np.modf(B, order="X"))
show("0-d", lambda: np.modf(A(2.5)))
show("0-d F", lambda: np.ldexp(A(2.5), A(1)))
show("broadcast", lambda: np.ldexp([[1.], [2.]], [1, 2, 3]))
show("broadcast bad", lambda: np.ldexp([1., 2], [1, 2, 3]))
# ---- out=, where=, casting=
def three(d="f8", n=2):
    return np.full(n, 9, d)


for f in (lambda: np.modf([1.5, 2.5], out=(three(), three())), lambda: np.modf([1.5, 2.5], three()), lambda: np.modf([1.5, 2.5], three(), three()), lambda: np.modf([1.5, 2.5], None, three()),
          lambda: np.modf([1.5, 2.5], out=(None, three("f4"))), lambda: np.modf([1.5, 2.5], out=three()), lambda: np.modf([1.5, 2.5], out=(three(),)), lambda: np.modf([1.5, 2.5], out=None),
          lambda: np.modf([1.5, 2.5], out=(three("i8"), None)), lambda: np.modf([1.5, 2.5], out=(three("i8"), None), casting="unsafe"), lambda: np.modf([1.5, 2.5], out=...),
          lambda: np.modf(1.5, out=...), lambda: np.modf(1.5, out=(three(), None)), lambda: np.modf([1.5, 2.5], out=(three(n=3), None)), lambda: np.modf([1.5, 2.5], out=(1, None)),
          lambda: np.frexp([1.5, 2.5], out=(three(), three())), lambda: np.frexp([1.5, 2.5], out=(None, three("i2"))), lambda: np.frexp([1.5, 2.5], out=(None, three("u2"))),
          lambda: np.frexp([1.5, 2.5], where=[True, False], out=(three(), three("i4"))), lambda: np.frexp([1.5, 2.5], where=[1, 0], out=(three(), three("i4"))),
          lambda: np.ldexp([1.5, 2.5], 3, out=three()), lambda: np.ldexp([1.5, 2.5], 3, three("f4")), lambda: np.ldexp([1.5, 2.5], 3, out=three("i4")), lambda: np.ldexp([1.5, 2.5], 3, where=[False, True], out=three()),
          lambda: np.ldexp([1.5, 2.5], 3, out=(three(),)), lambda: np.ldexp([1.5, 2.5], 3, out=(three(), three())), lambda: np.ldexp([1.5, 2.5], 3, three(), out=three()), lambda: np.ldexp([1.5, 2.5], 3, out=three(n=1)),
          lambda: np.ldexp([1.5, 2.5], 3, out=three(n=4).reshape(2, 2)), lambda: np.bitwise_count([1, 3], out=three("i8")), lambda: np.bitwise_count([1, 3], out=three("?")), lambda: np.bitwise_count([1, 3], out=three("f4")),
          lambda: np.bitwise_count([1, 3], where=[True, False], out=three("u1")), lambda: np.bitwise_count(5, out=three("u1")), lambda: np.bitwise_count(5, out=...),
          lambda: np.ldexp(), lambda: np.ldexp(1.), lambda: np.ldexp(1., 2, 3, 4), lambda: np.modf(), lambda: np.modf(1, 2, 3, 4), lambda: np.ldexp(1., 2, foo=1), lambda: np.modf(1., axis=0),
          lambda: np.ldexp(1., 2, casting="no"), lambda: np.ldexp(1., np.int8(2), casting="no"), lambda: np.ldexp(1., A([2], "i4"), casting="no"), lambda: np.ldexp(1., 2, casting="maybe"), lambda: np.modf(A([1, 2]), casting="no"),
          lambda: np.modf(A([1, 2]), casting="safe"), lambda: np.modf(1.5, subok=1), lambda: np.ldexp(1., 2, subok=False), lambda: np.ldexp(np.float32(2), True, casting="no"), lambda: np.ldexp(A([1., 2]), 2, casting="no"), lambda: np.ldexp(A([1., 2]), 2**40, casting="safe")):
    show("out", f)
# (one array for both outputs)
for d, x in itertools.product(("f8", "f4"), (A([1.5, 2.25]), A([3, 4]), A([1.5, 2.25], "f4"))):
    o = three(d)
    show("one out %s %s" % (d, x.dtype), lambda: (np.modf(x, o, o), o))
    if x.dtype != int:
        show("one out frexp %s %s" % (d, x.dtype), lambda: (np.frexp(x, o, o), o))
for w in (True, False, A(True), A(False)):
    show("0-d where", lambda: np.modf(-2.5, out=(A(7.), A(8.)), where=w))
    show("0-d where", lambda: np.ldexp(-2.5, 3, out=A(7.), where=w))
    show("0-d where", lambda: np.bitwise_count(7, out=A(5, "u1"), where=w))
for f, a in ((np.modf, (B,)), (np.frexp, (B.T,)), (np.ldexp, (B.T, 1)), (np.bitwise_count, (I[:, ::2].T,)), (np.modf, (np.arange(24.).reshape(2, 3, 4).transpose(1, 0, 2),))):
    r = f(*a)
    show("owns its data %s" % f.__name__, lambda: [x.flags.owndata for x in (r if type(r) is tuple else (r,))])
x = A([1.5, 2.5, -3.25])
show("overlap", lambda: (np.modf(x, x, None), x))
x = A([1.5, 2.5, -3.25])
show("overlap shifted", lambda: (np.ldexp(x[1:], 1, out=x[:-1]), x))
r = np.zeros(2)
r.flags.writeable = False
show("read-only", lambda: np.ldexp([1., 2], 1, out=r))
# ---- dtype= and signature=
for f, a in ((np.modf, (A([1.5, 2]),)), (np.frexp, (A([1.5, 2]),)), (np.ldexp, (A([1.5, 2]), A([1, 2]))), (np.bitwise_count, (A([5, 6]),)), (np.logaddexp2, (A([1.5, 2]), A([1, 2])))):
    for d in ("f4", "f8", "i4", "u1", None, int):
        show("%s dtype %r" % (f.__name__, d), lambda: f(*a, dtype=d))
    for s in ("f->ff", "d->dd", "d->di", "f->fi", "fi->f", "dl->d", "di->d", "l->B", "dd->d", "ff->f", "d", "dd", (None, None), (None, None, None), (None, "f", "f"), (None, "f", "d"), ("f", None, None), ("d",), (None, "i", None), 5):
        if f is not np.logaddexp2 or s not in ("dl->d", (None, "i", None)):
            show("%s signature %r" % (f.__name__, s), lambda: f(*a, signature=s))
show("both", lambda: np.modf(1.5, dtype="f8", signature="d->dd"))
show("sig", lambda: np.modf(1.5, sig="d->dd"))


# ---- overrides and subclasses
class O:
    def __array_ufunc__(self, uf, method, *a, **kw):
        return uf.__name__, method, len(a), sorted(kw)


class W:
    def __array__(self, dtype=None, copy=None):
        return A([1.5, 2.5])

    def __array_wrap__(self, r, context=None, return_scalar=False):
        return "wrapped", r.tolist(), None if context is None else (context[0].__name__, context[2])


for f in (lambda: np.modf(O()), lambda: np.ldexp(1., O()), lambda: np.ldexp(O(), 1, where=True), lambda: np.vecdot(O(), 1), lambda: np.vecdot([1.], [1.], out=O()), lambda: np.logaddexp2(1, O()),
          lambda: np.modf(W()), lambda: np.ldexp(W(), 1), lambda: np.vecdot(W(), W()), lambda: np.bitwise_count(O(), casting="safe")):
    show("override", f)
M = np.matrix([[1.5, 2], [3, 4]])
for f in (lambda: np.modf(M), lambda: np.ldexp(M, 1), lambda: np.bitwise_count(np.matrix([[1, 2]])), lambda: np.logaddexp2(M, 1)):
    show("matrix", f)
# ---- products of vectors
G = np.arange(6.).reshape(2, 3)
C = G + 1j * G[::-1]
ops = {"G": G, "Gt": G.T, "v3": G[0], "v2": G[:, 1], "0-d": A(2.), "c": C, "cv": C[1], "i": np.arange(6).reshape(2, 3), "f4": G.astype("f4"), "bool": G > 2, "i1": A([100, 100, 3], "i1"), "obj": A([1, 2, 3], object),
       "3-D": np.arange(24.).reshape(4, 2, 3), "empty": np.zeros((2, 0)), "list": [1, 2, 3], "str": A(["a", "b", "c"]), "2x1x3": np.arange(6).reshape(2, 1, 3)}
for f in (np.vecdot, np.matvec, np.vecmat):
    for (n, a), (m, b) in itertools.product(ops.items(), ops.items()):
        if "str" in (n, m) and n != m:
            continue
        show("%s %s %s" % (f.__name__, n, m), lambda: f(a, b))
P, Q, R = rng.uniform(-1, 1, (3, 40, 40))
# (the last digits are those of np.dot and np.matmul here, which are not always OpenBLAS's)
for f in (np.vecdot, np.matvec, np.vecmat):
    show("%s many" % f.__name__, lambda: f(P, Q).round(11) + 0)
    show("%s many columns" % f.__name__, lambda: f(P.T, Q.T).round(11) + 0)
    show("%s many complex" % f.__name__, lambda: f(P + 1j * R, Q - 1j * P).round(11) + 0)
    show("%s many f4" % f.__name__, lambda: f(P.astype("f4"), Q.astype("f4")).astype(float).round(4) + 0)
for kw in ({"axis": 0}, {"axis": -1}, {"axis": 2}, {"keepdims": True}, {"axis": 0, "keepdims": True}, {"axes": [0, 0, ()]}, {"axes": [0, 0]}, {"axes": [0]}, {"axes": (0, 0)}, {"axes": [0, 0, 0]}, {"axes": [1, 1, ()], "axis": 1},
           {"axes": [(-2, -1), -1, -1]}, {"axes": [(-1, -2), 0, 0]}, {"axes": [-1, (-2, -1), -1]}, {"axes": [0, (1, 0), 0]}, {"dtype": "f4"}, {"dtype": "D"}, {"dtype": "i4"}, {"casting": "no"}, {"casting": "odd"}, {"out": np.zeros(2)},
           {"out": np.zeros(3)}, {"out": np.zeros(3, "i4")}, {"out": np.zeros((2, 2))}, {"where": True}, {"foo": 1}, {"subok": False}, {"out": ...}, {"out": (np.zeros(2), 1)}, {"order": "K"}):
    for f, a, b in ((np.vecdot, G, G), (np.matvec, G, G), (np.vecmat, G, G.T), (np.vecmat, G.T, G)):
        show("%s %r" % (f.__name__, kw), lambda: f(a, b, **kw), "out" not in kw)
show("vecdot count", lambda: np.vecdot(G))
show("vecdot positional out", lambda: np.vecdot(G, G, np.zeros(2)))
# ---- axes= with out=, casting= of every input, signature= of Python numbers, errors told after the outputs are stored,
# outputs that overlap, the order in memory with a mask or an output given, overrides of the methods
def said(f):
    try:
        r = f()
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)
    return " ".join(map(repr, r)) if isinstance(r, tuple) else repr(r)


print(said(lambda: np.vecdot([2,3],[2,3],keepdims=True,out=np.zeros(2,int))))
print(said(lambda: np.vecdot([2,3],[2,3],keepdims=True,out=np.zeros((2,1),int))))
print(said(lambda: np.vecdot([2,3],[2,3],keepdims=True,axis=0,out=np.zeros((1,2),int))))
print(said(lambda: np.vecdot([[2,3]]*3,[2,3],keepdims=True,axes=[1,0,0],out=np.zeros((1,3),int))))
m=[[1,2],[3,4]]
v=[2,3]
for n,x,y,ax in (('matvec',m,v,[(0,1),0,0]),('matvec',m,v,[(0,1),0,1]),('vecmat',v,m,[0,(0,1),0]),('matvec',m,v,[(0,1),0,2]),('matvec',m,v,[(0,1),0,-1])):
    print(n,ax,said(lambda: getattr(np,n)(x,y,axes=ax,out=np.zeros((2,2),int))),said(lambda: getattr(np,n)(x,y,axes=ax)),said(lambda: getattr(np,n)(x,y,axes=ax,out=np.zeros((2,3),int))),said(lambda: getattr(np,n)(x,y,axes=ax,out=np.zeros((3,2),int))))
for n,a in (('vecdot',([2],)),('matvec',([[2]],)),('vecmat',([2],))):
    f=getattr(np,n)
    for c in ('no','equiv','safe','same_kind','unsafe'):
        for y,s in (([3.],0),(np.array([3],np.float32),1),(np.array([3],'>i8'),2),([True],3)):
            y=np.asarray(y); y=y[None] if n=='vecmat' else y
            o=np.array([9.]) if n!='vecdot' else np.array(9.)
            print(n,c,s,said(lambda: f(a[0],y,casting=c)),said(lambda: f(y[None],y,casting=c)) if n=='matvec' else said(lambda: f(y[0] if n=='vecmat' else y,y,casting=c)),said(lambda: f(a[0],y,out=o,casting=c)),o)
for x in (-1,257,-129,300,2**63,2**64-1,2**64,-2**63,True,1.5,np.int8(-1),np.int64(300),np.array(-1),[300,-1]):
    for s in ('L->B','b->B','l->B','B->B','h->B'):
        for c in ('same_kind','unsafe','safe'): print('bc',x,s,c,said(lambda: np.bitwise_count(x,signature=s,casting=c)))
for a in (1.5,[1.5],np.float32(1.5),np.array([1.5],'f'),np.float64(1.5)):
    for e in (2,[2],np.int8(2),np.int32(2),True,2**31,2**63,np.array([2],np.int32)):
        for c in ('no','equiv','safe','same_kind','unsafe'):
            print('ld',a,repr(e),c,said(lambda: np.ldexp(a,e,casting=c)),*[said(lambda: np.ldexp(a,e,signature=s,casting=c)) for s in ('fi->f','dl->d','fl->f','di->d')],said(lambda: np.ldexp(a,e,dtype='f',casting=c)))
for n in ('modf','frexp','ldexp','bitwise_count'):
    f=getattr(np,n)
    for c in ('no','equiv','safe','same_kind','unsafe'):
        for t in ('>f8','<f8','>f4','>i4','>u2'):
            x=np.array([2],t); print(n,c,t,said(lambda: f(x,*([1] if n=='ldexp' else []),casting=c)), said(lambda: f(np.array([2.]),x,casting=c)) if n=='ldexp' else '', said(lambda: f(x[0],*([1] if n=='ldexp' else []),casting=c)))
for n in ('modf','frexp'):
    for x in (1+1j,[1+1j],np.complex64(2+1j)):
        for s in (('d->dd','f->ff') if n=='modf' else ('d->di','f->fi')):
            for c in ('unsafe','same_kind'): print(n,x,s,said(lambda: getattr(np,n)(x,signature=s,casting=c)))
class U:
    __array_ufunc__=lambda self,uf,method,*a,**kw:(method,uf.__name__,len(a),sorted(kw))
for n in ('ldexp','modf','bitwise_count','vecdot','matvec'):
    f=getattr(np,n)
    for k in ('reduce','accumulate'): print(n,k,said(lambda: getattr(f,k)(U())),said(lambda: getattr(f,k)(U(),axis=0)),said(lambda: getattr(f,k)([1.],out=U())))
    if n=='ldexp': print(n,said(lambda: f.reduceat(U(),[0])),said(lambda: f.at(U(),[0],1)),said(lambda: f.outer(U(),1)))
def rep(f):
    s=[]
    for k in ('over','under','invalid'):
        with np.errstate(all='ignore',**{}):
            with np.errstate(**{k:'raise'}): s.append(said(f))
    return ' | '.join(s)
for e in (-1022,-1023,-1024,-1074,-1075,-1076):
    for x in (1.9999999999999998,1.,1.5,-1.9999999999999998): print(e,x,rep(lambda: np.ldexp(x,e)))
for e in (-126,-127,-128,-149,-150):
    for x in (1.9999999,1.,1.5): print(e,x,rep(lambda: np.ldexp(np.float32(x),e)))
for n,a,b in (('matvec',[[1e300]],[1e300]),('vecdot',[1e300],[1e300]),('vecmat',[1e300],[[1e300]]),('vecdot',[1e-300],[1e-300])):
    for t in ('d','f'):
        o=np.array([9.]*(2 if len(a)==2 else 1),t) if n!='vecdot' else np.array(9.,t); print(n,t,rep(lambda: getattr(np,n)(a,b,out=o)),o,rep(lambda: getattr(np,n)(a,b)))
for d in ('f4','f8'):
    for q in ('f4','f8'):
        for v in ([1e-50],[1e300],[1.5e300,2.5]):
            a,b=np.full(len(v),9.,d),np.full(len(v),9.,q); print('out2',d,q,rep(lambda: np.modf(v,out=(a,b))),a,b)
            a,b=np.full(len(v),9.,d),np.full(len(v),9,'i8'); print('out2',d,q,rep(lambda: np.frexp(v,out=(a,b))),a,b)
def ov(f,s,t,n,x,dt='d'):
    o=np.zeros(n,dt); f(x,out=(o[s],o[t])); return o
X=[1.25,2.5]; S=slice
for f in (np.modf,):
    for s,t,n in ((S(1,None),S(0,2),3),(S(0,2),S(1,None),3),(S(None),S(None),2),(S(None),S(None,None,-1),2),(S(0,None,2),S(1,None,2),4),(S(0,4,2),S(1,3),4)):
        for dt in 'df': print(s,t,ov(f,s,t,n,X,dt),ov(f,s,t,n,np.array(X,'f'),dt))
x=np.arange(6.).reshape(2,3).T
for f in (np.modf,np.frexp,lambda x,**k: np.ldexp(x,1,**k),lambda x,**k: np.bitwise_count(x.astype(int),**k)):
    for kw in ({'where':np.ones((3,2),bool)},{'where':np.ones((2,3),bool).T},{'where':np.ones(2,bool)},{'where':np.ones((3,1),bool)},{'out':0},{'out':1},{'where':True}):
        for z in (x,x.T.copy(),x[::-1],np.ones((3,1))*2,np.asfortranarray(np.ones((3,2,2)))):
            k=dict(kw)
            if 'out' in k:
                if f is not np.modf and f is not np.frexp: continue
                o=np.zeros(z.shape); o=o if k['out'] else np.zeros(z.shape,order='F'); k['out']=(o,None)
            def g():
                r=f(z,**k); r=r if isinstance(r,tuple) else (r,)
                return [q.strides for q in r],
            print(said(g))
print(said(lambda: np.modf(1.,signature=None)),said(lambda: np.modf(1.,sig=None)),said(lambda: np.modf(1.,dtype=None)),said(lambda: np.vecdot([2,3],[2,3],keepdims=1)))
for r in (np.matvec(m,v),np.vecdot(m,[1,2],keepdims=True),np.vecdot(m,[1,2]),np.vecmat(v,m),np.matvec([m,m],v)): print(r.flags.owndata,r.strides)
print("end")
