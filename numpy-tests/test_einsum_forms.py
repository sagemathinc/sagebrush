# np.einsum with "..." standing for axes, with the axes given as lists, with out=, dtype=, order= and casting=, and
# np.einsum_path: values, dtypes, memory order and the words of the errors, as NumPy 2.5.1.
import warnings
import numpy as np

warnings.simplefilter("ignore")


def text(r):
    if isinstance(r, tuple) and r and isinstance(r[0], list):
        return "%s\n%s" % r
    if isinstance(r, np.ndarray):
        return "%s %s%s %s" % (r.dtype, r.shape, " F" if r.flags.f_contiguous and not r.flags.c_contiguous else "", r.tolist())
    return "%s %r" % (type(r).__name__, r)


def show(s, f):
    try:
        r = text(f())
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(s, "=>", r)


b = np.arange(12.).reshape(3, 4)
for s in """np.einsum('ij,jk',a,b,out=f4)
np.einsum('ij,jk',a,b,out=f4,casting='same_kind')
np.einsum('ij,jk',a,b,out=ii,casting='unsafe')
np.einsum('ij,jk',a,b,out=z)
np.einsum('ij,jk',a,b,out=g) is g
np.einsum('ij,jk',i,b.astype(int),out=g)
np.einsum('ij,jk',a.astype('f4'),b.astype('f4'),out=g)
np.einsum('ij,jk',a,b,out=np.zeros((2,5)))
np.einsum('ij,jk',a,b,out=np.zeros((2,)))
np.einsum('ij,jk',a,b,out=np.zeros((1,2,4)))
np.einsum('ij,jk',a,b,out=[1])
np.einsum('ij,jk',a,b,out=f4,optimize=True)
np.einsum('ij,jk',a,b,out=np.zeros((2,5)),optimize=True)
np.einsum('ij,jk',a,b,dtype=int)
np.einsum('ij,jk',a,b,dtype='f4')
np.einsum('ij,jk',a,b,dtype='f4',casting='same_kind')
np.einsum('ij,jk',a,b,dtype=complex)
np.einsum('ij,jk',a,b,dtype='U3')
np.einsum('ij,jk',a,b,dtype=complex,optimize=True)
np.einsum('ij,jk',a,b,dtype=int,optimize=True)
np.einsum('ij->ji',a,dtype=int)
np.einsum('ij->ji',a,dtype=int,optimize=True)
np.einsum('ij,jk',a,b,order='F')
np.einsum('ij,jk',a,b,order='F',optimize=True)
np.einsum('ij,jk',a,b,order='Z')
np.einsum('ij,jk',a,b,order='Z',optimize=True)
np.einsum('ij,jk',a,b,casting='Z')
np.einsum('ij,jk',a,b,foo=3)
np.einsum('ij,jk',a,b,foo=3,optimize=True)
np.einsum()
np.einsum(3)
np.einsum(a)
np.einsum(a,[0,1])
np.einsum(a,[0,1],[1,0])
np.einsum(a,[0,1],b,[1,2])
np.einsum(a,[0,1],b,[1,2],[2,0])
np.einsum(a,[0,1],b,[1,2],[2,0],optimize=True)
np.einsum(a,(0,...),b,(0,1),optimize=True)
np.einsum(a,(27,2),[2,27])
np.einsum(a,(-1,2))
np.einsum(a,(-1,2),optimize=True)
np.einsum(a,(52,2))
np.einsum(a,('a',2))
np.einsum(a,('a',2),optimize=True)
np.einsum(a,(Ellipsis,Ellipsis))
np.einsum(a,5)
np.einsum(a,(1.0,2))
np.einsum(a,[1,2],b)
np.einsum(a,[1,2],3)
np.einsum('...j,jk',a,b)
np.einsum('...j,jk->k...',a,b)
np.einsum('...j,jk->k',a,b)
np.einsum('...',a)
np.einsum('...,...',a,2)
np.einsum('...,...->...',a,b)
np.einsum('i...->...',a)
np.einsum('...i->...',a)
np.einsum('...ii->...i',np.arange(8).reshape(2,2,2))
np.einsum('...ij,...jk->...ik',np.ones((5,1,2,3)),np.ones((4,3,2))).shape
np.einsum('...ij,...jk->...ik',np.ones((5,1,2,3)),np.ones((4,3,2)),optimize=True).shape
np.einsum('...ij,...jk->...ik',np.ones((5,3,2,3)),np.ones((4,3,2)))
np.einsum('ij,jk',a,a)
np.einsum('ij,jk',a,a,optimize=True)
np.einsum('ij,jk->ki',a,a)
np.einsum('ij,kj->ik',b,a)
np.einsum('ij...->...',a)
np.einsum('ijk...->...',a)
np.einsum('i->',np.array([1,2],object))
np.einsum('i,i',np.array([1,2],object),np.array([1,2.5]))
np.einsum('ij->i',a,out=np.zeros(2,dtype=int))
np.einsum('ij->ji',a,out=np.zeros((3,2)))
np.einsum('i->',np.array([200,100],'u1'))
np.einsum('i->',np.array([200,100],'u1'),dtype=int)
np.einsum('i->',np.array([200,100],'u1'),out=np.zeros((),int))
np.einsum('i,i',np.array([200,100],'u1'),np.array([3,3],'u1'),out=np.zeros((),int))
np.einsum('ij,ij->ij',np.ones((2,3),order='F'),np.ones((2,3),order='F'))
np.einsum('ij,ij->ij',np.ones((2,3),order='F'),np.ones((2,3),order='F'),order='C')
np.einsum('ij,ij->ij',np.ones((2,3),order='F'),np.ones((2,3),order='F'),order='A')
np.einsum('ij,ij->ij',a,a,order='A')
np.einsum('ij->ij',a,order='F')
np.einsum_path('ij,jk,kl',a,b,b.T)
np.einsum_path('ij,jk,kl',a,b,b.T,optimize='optimal')[0]
np.einsum_path('ij,jk',a,b)[0]
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=False)[0]
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=['einsum_path',(0,1),(0,1)])
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=['einsum_path',(0,1)])
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=('greedy',2))[0]
np.einsum_path('ij,jk,kl',a,b,b.T,optimize='foo')
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=7)
np.einsum_path('ij,jk,kl',a,b,b.T,optimize=(1,2,3))
np.einsum_path()
np.einsum_path('ij')
np.einsum_path(a,[0,1],b,[1,2],b.T,[2,3])[0]""".split("\n"):
    a, i, g, z, ii, f4 = np.arange(6.).reshape(2, 3), np.arange(6).reshape(2, 3), np.zeros((2, 4)), np.zeros((2, 4), complex), np.zeros((2, 4), int), np.zeros((2, 4), "f4")
    show(s, lambda: eval(s))

# (every pattern of these, with lengths of 1, for each kind of number, layout, and form of the call)
rng = np.random.default_rng(3)
SPECS = ["...i,...i->...", "...ij,...jk->...ik", "i...,i...", "...,...", "i...j,j...->...i", "...ij->...ji", "...ii->...", "i...->i", "...ij,...j", "ij...,jk...->ik...",
         "...i->...i", "...ij,...jk,...k->...i", "...ab,b...", "a...b,...->b...a", "...,...,...->...", "i...i->..."]
EXTRA = [(), (2,), (1,), (3, 2), (3, 1)]
DTYPES = ["i8", "f8", "f4", "c16", "i1", "?", "c8", "u2"]
SIZE = dict(i=2, j=3, k=2, a=3, b=2)


def operand(term, k):
    n = [SIZE[c] if rng.random() < .93 else 1 for c in term.replace("...", "")]
    at = term.find("...")
    if at >= 0:
        n[at:at] = EXTRA[rng.integers(len(EXTRA))]
    dt = np.dtype(DTYPES[rng.integers(len(DTYPES))]) if k % 4 else np.dtype("f8")
    x = rng.integers(-4, 5, n)
    x = (x + 1j * rng.integers(-3, 3, n) if dt.kind == "c" else x if dt.kind in "ib" else np.abs(x) if dt.kind == "u" else x / 4).astype(dt)
    how = rng.integers(5)
    return np.asfortranarray(x) if how == 1 else x[::-1] if how == 2 and x.ndim else np.repeat(x, 2, 0)[::2] if how == 3 and x.ndim else x


for k in range(900):
    s = SPECS[rng.integers(len(SPECS))]
    ops = [operand(t, k) for t in s.split("->")[0].split(",")]
    kw = {}
    if rng.random() < .3:
        kw["order"] = "CFAK"[rng.integers(4)]
    if rng.random() < .2:
        kw["dtype"] = ["f8", "c16", "i8"][rng.integers(3)]
        kw["casting"] = ["safe", "same_kind", "unsafe"][rng.integers(3)]
    if rng.random() < .35 and not any(x.dtype.kind == "c" for x in ops) and kw.get("dtype") != "c16" and "order" not in kw:
        kw["optimize"] = [True, "optimal", None][rng.integers(3)]
    show("%d %s %s %s" % (k, s, [(x.dtype.str[1:], x.shape) for x in ops], kw), lambda: np.einsum(s, *ops, **kw))

# (into an array: its type, layout and strides, one that shares memory with an operand)
for k in range(250):
    s = ["...ij,...jk->...ik", "ij,jk->ik", "...i->...", "ij->ji", "ij,ij->i", "i,j->ij"][k % 6]
    ops = [operand(t.replace("...", ""), k) for t in s.split("->")[0].split(",")]
    try:
        r = np.einsum(s, *ops)
    except ValueError:
        continue
    o = np.zeros(r.shape, DTYPES[rng.integers(4)], order="CF"[k % 2])
    o = o[::-1] if k % 5 == 1 and o.ndim else o
    kw = {"casting": ["safe", "same_kind", "unsafe"][rng.integers(3)]}
    if k % 7 == 0 and not any(x.dtype.kind == "c" for x in ops + [o]):
        kw["optimize"] = True
    show("%d %s %s %s %s" % (k, s, [x.dtype.str[1:] for x in ops], o.dtype, kw), lambda: np.einsum(s, *ops, out=o, **kw))
    show("  out", lambda: o)
a = np.arange(9.).reshape(3, 3)
show("shared", lambda: np.einsum("ij,jk->ik", a, a, out=a))
show("view", lambda: np.shares_memory(a, np.einsum("...i->i...", a)))
show("longer out", lambda: np.einsum("ij->ij", np.ones((1, 3)), out=np.zeros((2, 3))))
show("shorter out", lambda: np.einsum("ij->ij", np.ones((2, 3)), out=np.zeros((1, 3))))
ro = np.zeros(3)
ro.flags.writeable = False
show("read-only", lambda: np.einsum("ii->i", a, out=ro))

# (the path of longer products, and what is printed of it)
SIZE = dict(zip("abcdefgh", (2, 5, 3, 7, 4, 2, 6, 3)))
for k in range(60):
    terms = ["".join(rng.choice(list("abcdefgh"), rng.integers(1, 4), replace=False)) for _ in range(rng.integers(1, 7))]
    letters = sorted(set("".join(terms)))
    s = ",".join(terms) + "->" + "".join(c for c in letters if rng.random() < .3)
    ops = [np.ones([SIZE[c] for c in t]) for t in terms]
    for how in ("greedy", "optimal", ("greedy", 40), ("optimal", 12), False):
        if how != "optimal" and how != ("optimal", 12) or len(terms) < 6:
            show("%s %s" % (s, how), lambda: np.einsum_path(s, *ops, optimize=how))

# (objects, and strings, which can't be multiplied)
o = np.array([[1, 2.5], [3, 2**70]], object)
for s, ops in (("ij->", [o]), ("ij->j", [o]), ("...i,i", [o, o[0]]), ("ij,jk", [o, np.eye(2, dtype=int)]), ("ii", [o]), ("ij->ji", [o]),
               ("i,i", [np.array(["a", "b"]), np.ones(2)]), ("i->i", [np.array(["a", "b"])]), ("i->", [np.array(["a", "b"], object)])):
    show("%s %s" % (s, [x.dtype.kind for x in ops]), lambda: np.einsum(s, *ops))
    if ops[0].dtype.kind == "O":
        show("%s optimize" % s, lambda: np.einsum(s, *ops, optimize=True))

# (longer sums of products, whose last digits show the order of the additions: every place of the strides)
for dt in ("f8", "f4"):
    x, y = rng.random((7, 9, 11)).astype(dt), rng.random((7, 9, 11)).astype(dt) * 1e3
    for s in ("ijk,ijk->", "ijk,ijk->i", "ijk,ijk->j", "ijk,ijk->k", "ijk,ijk->ij", "ijk,ijk->ik", "ijk,ijk->kj", "ijk,ljk->il", "ijk,ilk->jl", "ijk,ijl->kl", "ijk,k->ij",
              "ijk,j->ik", "i,ijk->jk", "ijk,lmk->ijlm"):
        for how in (0, 1, 2):
            u, w = (x, y) if how == 0 else (x[::-1, :, ::2], y[::-1, :, ::2]) if how == 1 else (np.asfortranarray(x), y)
            ts = s.split("->")[0].split(",")
            u, w = [v if len(t) == 3 else v[(0,) * (3 - len(t))] if t == "k" else v[0, :, 0] if t == "j" else v[:, 0, 0] for v, t in ((u, ts[0]), (w, ts[1]))]
            if s[4:7] not in ("ijk", "k->", "j->") and how != 1 and "l" in s:
                w = w[:7, :7] if s == "ijk,ilk->jl" else w
            show("%s %s %d" % (dt, s, how), lambda: [float(v).hex() for v in np.einsum(s, u, w).ravel()[:40]])
