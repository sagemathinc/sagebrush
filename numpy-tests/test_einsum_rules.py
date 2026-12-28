# np.einsum beside test_einsum_forms.py: a call per rule (scalars, objects, matrices, casts, layouts, reversed axes with
# out=, subscripts, keywords, the words of the errors), and random calls over the types that file leaves out: complex
# numbers and objects, optimized, with dtype=, casting=, order= and out=. As NumPy 2.5.1; sums of floats by their first
# digits where the path takes matrix products. Not here, as NumPy's answer is wrong: a matrix made three-dimensional
# ('ij,jk->ijk', optimized, loses an axis) and dtype=">i4" (the bytes of the sum reversed).
import random
import warnings
import numpy as np

E = np.einsum


def words(r):
    if isinstance(r, tuple):
        return "(" + ", ".join(words(x) for x in r) + ")"
    if not isinstance(r, (np.ndarray, np.generic, np.matrix)):
        return "%s %r" % (type(r).__name__, r)
    return "%s %s %s %s %s" % (type(r).__name__, r.dtype, r.shape, r.strides, [few(x) for x in np.asarray(r).ravel().tolist()])


def few(x):
    if isinstance(x, complex):
        return "%.9g%+.9gj" % (x.real + 0.0, x.imag + 0.0)
    return "%.9g" % (x + 0.0) if isinstance(x, float) else repr(x)


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = words(f())
        except Exception as e:
            s = "%s: %s" % (type(e).__name__, e)
    print(label, "=>", s, *["| " + v.category.__name__ for v in w])


x, z, o = np.full((2, 2), 100, "i1"), np.ones((2, 2), complex), np.array([[1, 2], [3, 4]], object)
p, m, a = np.array([1e20, 1, -1e20, 1]), np.matrix([[1, 2], [3, 4]]), np.array(3)
q, f, A, v = np.array([p, p], order="F"), np.arange(6.0).reshape(2, 3), np.arange(4.0).reshape(2, 2), np.arange(2)


def into(eq, *ops, out, **k):
    out = np.array(out)
    was = out.copy()
    try:
        E(eq, *ops, out=out, **k)
    except Exception as e:
        return type(e).__name__, str(e), bool((out == was).all())
    return out


r = E("", a)
print(type(r).__name__, a)
for line in """E('',a)
E('...',a)
E('->',np.array(3,object))
E('',a,optimize=True)
E('...->...',np.array(2.5))
E('ij,ij->ij',o,o,optimize=True)
E(',->',np.array(2,object),np.array(3,object),optimize=True)
E('ij,jk->ik',o,o,optimize=True)
E('ij,jk->ki',o,o,optimize=True)
E('ij,jk,kl->il',o,o,o,optimize=True)
E('ij,ij->',o,o,optimize=True)
E('i,i->',o[0],o[1],optimize=True)
E('ij,jk->ik',o,A,optimize=True)
E('ij,kl->ijkl',o,o,optimize=True)
E('ij,jk->ik',m,A,optimize=True)
E('ij,jk->ki',m,A,optimize=True)
E('ij,jk->ik',m,m,optimize=True)
E('ij,jk->ik',m,m)
E('ij,ij->ij',m,m,optimize=True)
E('ij,ij->ji',m,m,optimize=True)
E('ij,j->i',m,v,optimize=True)
E('ij,ij->',m,m,optimize=True)
E('ij->ji',m,optimize=True)
E('ij,jk,kl->il',m,m,m,optimize=True)
into('i->',[2,3],dtype=int,out=99.)
into('i->',[2.,3],dtype=float,out=99)
into('i->',[2,3],dtype=float,out=99)
into('i->',[2,3],dtype=float,out=99,casting='same_kind')
into('i->',[2,3],dtype=float,out=99,casting='unsafe')
into('i->',[2,3],dtype=int,out=99.,casting='unsafe')
into('i->',[2,3],dtype='f4',out=99.)
into('i->',[2.,3],dtype='f4',out=99.)
into('i->',[2,3],dtype='i4',out=99,casting='same_kind')
into('i->',np.array([2,3],'i2'),dtype='i4',out=99)
into('i->',np.array([2,3],'i2'),out=99)
E('...i,...i->...',x,x,dtype=object)
E('...i,...i->...',x,x,out=np.zeros(2,object))
E('...i,...i->...',x,x,dtype=object,optimize=True)
E('...i,...i->...',x,x,out=np.zeros(2,object),optimize=True)
E('ij,ij->ij',x,x,dtype=object,optimize=True)
E('ij,jk',x,x,dtype=object,optimize=True)
E('ij,jk',x,x,dtype=object,optimize=True,casting='unsafe')
E('ij->',x,dtype=object)
E('i->',np.array([1.8,1.8],object),dtype=int,casting='unsafe')
E('i->',np.array(['12','34'],object),dtype=int,casting='unsafe')
E('i->',np.array(['12','34']),dtype=int,casting='unsafe')
E('i->',np.array(['12','34']),dtype=object,casting='unsafe')
E('i->i',np.array(['12','34']))
E('i,i->i',np.array(['12','34']),[1,2])
E('i->',np.array([1.8,1.8],object),dtype=int)
E('i,i->',np.array([1,2],object),[1.5,2],dtype=float,casting='unsafe')
E('i,i->i',np.array([1,2],object),[1.5,2],dtype=float,casting='unsafe',optimize=True)
E('i->',[16777216+0j,-16777217+0j],dtype='c8',casting='same_kind')
E('i,i->',[16777216+0j,-16777217+0j],[1,1],dtype='c8',casting='same_kind')
E('i,i->i',[16777217+16777217j,1],[1,1],dtype='c8',casting='same_kind')
E('i->i',[16777217+16777217j,1],dtype='c8',casting='same_kind')
E('i->',[16777216.,-16777217.],dtype='f4',casting='same_kind')
E('...i,...i,...i->...',x,x,z,optimize=True)
E('...i,...i,...i->...',x,x,z,optimize=['einsum_path',(0,1),(0,1)])
E('ij,jk,kl->il',x,x,z,optimize=True)
E('...i,...i->...',z,z,optimize=True,out=np.zeros(2))
E('...i,...i->...',z,z,optimize=True,out=np.zeros(2,'c8'))
E('ij,jk->ik',z,z,optimize=True,order='K')
E('ij,jk->ik',z,z,optimize=True)
E('ij,jk->ki',z,z,optimize=True)
E('ij,jk->ik',z,z,optimize=True,order='F')
E('ij,jk->ik',z,A,optimize=True,dtype='c8')
E('ij,jk->ik',z,A,optimize=True,dtype='c8',casting='same_kind')
E('ij,ij->ij',z,A,optimize=True)
E('ij,ij->ji',z,A,optimize=True)
E('ij,kl->ijkl',z,A,optimize=True)
E('i,i->',z[0],z[1],optimize=True)
E('i,i->',p[::-1],np.ones(4)[::-1],out=np.zeros(()))
E('i,i->',p[::-1],np.ones(4)[::-1])
E('i,i->',p[::-1],np.ones(4)[::-1],out=np.zeros(()),order='C')
E('i,i->',p[::-1],np.ones(4)[::-1],out=np.zeros(()),order='A')
E('i,i->',p[::-1],np.ones(4),out=np.zeros(()))
E('i->',p[::-1],out=np.zeros(()))
E('i->',p[::-1])
E('ij->i',q[:,::-1],out=np.zeros(2))
E('ij->i',q[::-1,::-1],out=np.zeros(2)[::-1])
E('ij->j',f[::-1,::-1],out=np.zeros(3)[::-1])
E('ij->j',f[::-1,::-1],out=np.zeros(3))
E('ij,ij->i',f[::-1,::-1],f[:,::-1],out=np.zeros(2))
E('...j,...j->...',np.array(q,order='C'),np.ones((2,4)),optimize=True)
E('ij,ij->ij',o,o,order='F').flags.f_contiguous
E('ij,ij->ij',o.T,o.T).flags.f_contiguous
E('ij,ij->ij',o.T,o.T,order='C').flags.f_contiguous
E('ij->ji',o,order='F').flags.f_contiguous
E('ij,ij->ji',o,o).flags.f_contiguous
E('ij,jk->ik',o,o,order='F').flags.f_contiguous
E('ij,ij->ij',o,o,order='F',optimize=True).flags.f_contiguous
E([1,2],[True])
E([1,2],[np.True_])
E([1,2],[2**100])
E([1,2],[2**40])
E([1,2],[2**31])
E([1,2],[2**31-1])
E([1,2],[-1])
E([1,2],[-2**31-1])
E([1,2],[1.0])
E([1,2],[np.int8(3)])
E([1,2],[np.array(3)])
E([1,2],[np.array([3])])
E([1,2],[0],[True])
E([1,2],[True],optimize=True)
E('i->',[2,3],order=b'F',casting=b'safe')
E('i->',[2,3],casting=None)
E('i->',[2,3],casting=1)
E('i->',[2,3],casting='foo')
E('i->',[2,3],casting='')
E('i->',[2,3],casting='SAFE')
E('i->',[2,3],casting=b'foo')
E('i->',[2,3],order=1)
E('i->',[2,3],order=None)
E('i->',[2,3],order='f')
E('i->',[2,3],order='Fortran')
E('i->',[2,3],order='')
E('i->',[2,3],order=b'x')
E('i->',[2,3],order='x')
E('i,i->',[2,3],[4,5],order=b'F',optimize=True)
E('i,i->',[2,3],[4,5],order=1,optimize=True)
E('i,i->',[2,3],[4,5],order='x',optimize=True)
E('i,i->',[2,3],[4,5],order='',optimize=True)
E('i,i->',[2,3],[4,5],casting=None,optimize=True)
E('i,i->',[2,3],[4,5],casting='x',optimize=True)
np.einsum_path('ij,jk,ki->',x,x,x,optimize=('greedy',np.int64(2)))[0]
np.einsum_path('ij,jk,ki->',x,x,x,optimize=('greedy',np.float64(2)))[0]
np.einsum_path('ij,jk,ki->',x,x,x,optimize=('greedy',True))[0]
np.einsum_path('ij,jk,ki->',x,x,x,optimize=['greedy',2])[0]
np.einsum_path('ij,jk,ki->',x,x,x,optimize=('greedy','2'))[0]
np.einsum_path('ij,jk,ki->',x,x,x,optimize=('greedy',float('inf')))[0]
E('iij,j->i',np.ones((2,2,3)),np.ones(4))
E('jii,j->i',np.ones((3,2,2)),np.ones(4))
E('iji,j->i',np.ones((2,3,2)),np.ones(4))
E('iijj,j->i',np.ones((2,2,3,3)),np.ones(4))
E('i,i->',np.ones(3),np.ones(4))
E('i,i->i',np.ones(3),np.ones(4))
E('ij->ij',x,out=np.zeros((1,1)))
E('ij->ij',x,out=np.zeros((1,2)))
E('ij->ij',x,out=np.zeros((2,1)))
E('ij->ij',x,out=np.zeros((1,3)))
E('ij->ji',x,out=np.zeros((1,1)))
E('ij,ij->ij',x,x,out=np.zeros((1,1),'i1'),optimize=True)
type(E('i,i->',z[0],z[1],optimize=True)).__name__
E('i->',[1+2j],dtype=float,casting='unsafe')
E('i->i',[1+2j],dtype=float,casting='unsafe')
E('ijk,jil->kl',np.arange(24.).reshape(2,3,4),np.arange(12).reshape(3,2,2),optimize=True)""".split("\n"):
    show(line, lambda: eval(line))

rnd = random.Random(26367)
PATTERNS = ["ij,jk->ik", "ij,jk->ki", "...ij,...jk->...ik", "ij,ij->ij", "ij,ij->ji", "ij,ij->i", "i,j->ij", "ij,j->i", "ij->ji", "ii->i",
            "iij->j", "ij,jk,kl->il", "ij,jk,ki->", "ijk,kj->i", "ij,kl->iljk", "...i,...i->...", "ij,ij,ij->ij", "ijk,ilk->jl"]
SIZES = dict(i=2, j=3, k=4, l=2)
TYPES = ["complex128", "complex64", "object", "float64", "int8", "int64", "bool", "float32"]


def operand(term, t):
    square = len(set(term.replace(".", ""))) != len(term.replace(".", ""))
    shape = [SIZES[c] for c in term.replace("...", "")]
    if "..." in term and rnd.random() < 0.5:
        shape = [rnd.choice([1, 3])] + shape
    n = int(np.prod(shape))
    d = [rnd.randint(-9, 9) for _ in range(n)]
    if t.startswith("complex"):
        d = [complex(u, rnd.randint(-9, 9)) / 4 for u in d]
    w = np.array(d, dtype=t).reshape(shape)
    how = rnd.randrange(5)
    if how == 1:
        w = np.array(w, order="F")
    elif how == 2:
        w = w[tuple(slice(None, None, -1) for _ in shape)]
    elif how == 3:
        w = np.repeat(w, 2, axis=-1)[..., ::2]
    elif how == 4 and not square and len(shape) > 1:
        w = np.array(w.T).T
    return w


for n in range(1500):
    eq = rnd.choice(PATTERNS)
    terms = eq.split("->")[0].split(",")
    types = [rnd.choice(TYPES[:3] if rnd.random() < 0.6 else TYPES) for _ in terms]
    if rnd.random() < 0.5:
        types = types[:1] * len(terms)
    ops = [operand(s, t) for s, t in zip(terms, types)]
    kw = {}
    if rnd.random() < 0.8:
        kw["optimize"] = rnd.choice([True, "optimal", "greedy"])
    if rnd.random() < 0.25:
        kw["order"] = rnd.choice("CFAK")
    if rnd.random() < 0.2:
        kw["dtype"] = rnd.choice(["complex128", "complex64", "object", "float64"])
    if rnd.random() < 0.2:
        kw["casting"] = rnd.choice(["unsafe", "same_kind", "safe"])
    if rnd.random() < 0.3:
        try:
            s = E(eq, *ops).shape
        except Exception:
            continue
        w = np.full(s, 7, rnd.choice(TYPES[:4]), order=rnd.choice("CF"))
        kw["out"] = w[tuple(slice(None, None, -1) for _ in s)] if s and rnd.random() < 0.4 else w
    if kw.get("dtype") != "object" and "object" in types and (kw.get("dtype") or "out" in kw and kw["out"].dtype != object) and kw.get("casting") == "unsafe":
        continue  # (objects read into numbers part by part)
    show("%d %s %s %s" % (n, eq, types, {k: u if k != "out" else (str(u.dtype), u.strides) for k, u in kw.items()}), lambda: E(eq, *ops, **kw))

# (complex matrices times vectors, optimized: the shapes, batches, order= and out= of the step whose sums aren't matmul's.
# Small whole numbers, which every order of adding sums alike; the orders themselves are test_products_audit.py's)
A3 = np.arange(24.).reshape(2, 3, 4) + 1j * np.arange(24.)[::-1].reshape(2, 3, 4)
for dt in (np.complex128, np.complex64):
    a, u, w = A3.astype(dt), (np.arange(4.) - 2j).astype(dt), (np.arange(3) + 1j).astype(dt)
    for n, (eq, ops) in enumerate((("bij,j->bi", (a, u)), ("ij,j->i", (a[0], u)), ("ij,j->i", (a[0], u.real)), ("j,bij->bi", (u, a)),
                                   ("i,ij->j", (w, a[0])), ("i,ij,j->", (w, a[0], u)), ("ij,j->i", (a[0][:1], u)),
                                   ("ij,j->i", (a[0][:, :0], u[:0])), ("ij,j->i", (a[0][:0], u)), ("i,i->", (u, u)),
                                   ("ijk,k->ji", (a, u)), ("ijk,jk->i", (a, a[1])), ("ij,j->i", (a[0], u[:3])))):
        for order in "KF":
            show("vector %s %d %s" % (dt.__name__, n, order), lambda: np.einsum(eq, *ops, optimize=True, order=order))
    for o in (np.zeros(3, dt), np.zeros(3), np.zeros(2, dt), np.zeros((3, 1), dt), np.zeros(6, complex)[::2]):
        show("vector out %s %s" % (o.dtype, o.shape), lambda: np.einsum("ij,j->i", a[0], u, optimize=True, out=o))
        print(o.tolist())

# (dtype=object, optimized: a letter of one operand alone is summed in that operand's own type, then the products are
# made of objects; casting= is asked then; an object's sum over all its letters is a plain number in the next step)
BB = np.array([[True, True], [False, True]])
OO = np.array([2, 3], object)
for res in ("i", "", "j"):
    for opt in (True, False):
        show("alone %s %s" % (res, opt), lambda: E("ij,i->" + res, BB, [2, 3], dtype=object, optimize=opt))
        show("alone f4 %s %s" % (res, opt), lambda: E("ij,i->" + res, np.float32([[2 ** 24, 1, 1], [0.1, 0.2, 0.3]]), [2, 3], dtype=object, optimize=opt))
        show("alone i1 %s %s" % (res, opt), lambda: E("i,ij->" + res, [2, 3], np.int8([[100, 100], [1, 2]]), dtype=object, optimize=opt))
for c in ("no", "equiv", "safe", "same_kind", "unsafe"):
    for eq in ("i,i->", "i,j->ij"):
        show("objects %s %s" % (c, eq), lambda: E(eq, [1, 2], OO, casting=c, optimize=True))
        show("to objects %s %s" % (c, eq), lambda: E(eq, [1, 2], [2, 3], dtype=object, casting=c, optimize=True))
for eq, a1, b1 in (("i,j->j", OO, [2, 3]), ("i,j->j", [2, 3], OO), ("i,j->", OO, OO), ("i,i->", [2], [3]), (",->", 2, 3), ("i,->", [2, 5], 3)):
    for d in (None, object):
        show("number %s %s" % (eq, d), lambda: E(eq, a1, b1, dtype=d, optimize=True))
show("no steps", lambda: E("i->i", np.arange(2), optimize=["einsum_path"]))
