"""Seeded differential grid for scipy.sparse. Run the same file under CPython (SciPy 1.18.1, NumPy 2.5.1) and
under Sagebrush, then compare the two outputs with scipy_sparse_grid_compare.py.

    python scipy_sparse_grid.py SHARD SHARDS SKIP > out.txt      (default: 0 1 0, everything)

It takes minutes, so no test runs it: use it by hand after changing lib/scipy/sparse.
Each line is: case, tab, outcome. A case is Python source, so a line can be pasted into a session after `prelude`."""
import sys
from random import Random
import warnings
import numpy as np
import scipy.sparse as s
from scipy.sparse import linalg

SEED = 21042
FORMATS = ["csr", "csc", "coo", "lil", "dok", "dia", "bsr"]
DTYPES = ["bool", "int8", "int64", "float32", "float64", "complex128"]


def D(shape, dtype, seed=0):
    """A dense array with about half zeros, fixed by its shape, dtype and seed."""
    rng = Random(repr((shape, dtype, seed)))
    n = 1
    for k in shape:
        n *= k
    out = []
    for _ in range(n):
        v = rng.choice([0, 0, 0, 1, 2, -3, 5, 100])
        if dtype[0] == "f" or dtype[0] == "c":
            v = v / 2
        if dtype[0] == "c" and rng.random() < .6:
            v = v + 1j * rng.choice([0, 1, -2])
        out.append(bool(v) if dtype == "bool" else v)
    return np.array(out, dtype=dtype).reshape(shape)


def C(cls, shape, dtype, seed=0):
    """The same array in a sparse container."""
    d = D(shape, dtype, seed)
    if cls.startswith("bsr"):
        d = np.where(d == 0, np.ones(shape, dtype=dtype), d) if 2 * np.count_nonzero(d) < d.size else d
        one = getattr(s, "csr" + cls[3:])(np.ones((1, 1), dtype=dtype))
        return s.kron(one, getattr(s, "coo" + cls[3:])(d), format="bsr")
    return getattr(s, cls)(d)


def U(cls, dtype, v=(3, 1, 2, 0, 1)):
    """Unsorted indices, a duplicate and an explicit zero."""
    v = np.array(v, dtype=dtype)
    if cls.startswith("coo"):
        return getattr(s, cls)((v, ([1, 0, 0, 1, 0], [2, 2, 0, 1, 2])), shape=(2, 3))
    if cls.startswith("csr"):
        return getattr(s, cls)((v, [2, 0, 2, 1, 0], [0, 3, 5]), shape=(2, 3))
    return getattr(s, cls)((v, [1, 0, 1, 1, 0], [0, 3, 3, 5]), shape=(2, 3))


def L(a):
    return linalg.aslinearoperator(a)


def set_(a, key, value):
    a[key] = value
    return a


def do(a, name, *args, **kw):
    getattr(a, name)(*args, **kw)
    return a


def aug(a, op, b):
    c = a
    if op == "+=":
        a += b
    elif op == "-=":
        a -= b
    elif op == "*=":
        a *= b
    elif op == "/=":
        a /= b
    elif op == "**=":
        a **= b
    elif op == "@=":
        a @= b
    else:
        a //= b
    return a is c, a


ns = dict(np=np, s=s, linalg=linalg, D=D, C=C, U=U, L=L, set_=set_, do=do, aug=aug,
          nan=float("nan"), inf=float("inf"))


def seq(a):
    return "[" + ",".join(repr(x) for x in np.asarray(a).tolist()) + "]"


def stored(a):
    f = a.format
    if f in ("csr", "csc"):
        return "indptr%s indices%s data%s" % (seq(a.indptr), seq(a.indices), seq(a.data))
    if f == "bsr":
        return "block%s indptr%s indices%s data%s" % (tuple(int(k) for k in a.blocksize), seq(a.indptr), seq(a.indices), seq(a.data))
    if f == "coo":
        return "coords%s data%s" % (",".join(seq(c) for c in a.coords), seq(a.data))
    if f == "dia":
        return "offsets%s data%s" % (seq(a.offsets), seq(a.data))
    if f == "lil":
        return "rows%s data%s" % ([[int(j) for j in r] for r in a.rows], [[repr(v) for v in r] for r in a.data])
    return "items%s" % [(tuple(int(i) for i in k) if isinstance(k, tuple) else int(k), type(v).__name__, np.asarray(v).tolist()) for k, v in a.items()]


def describe(x):
    if s.issparse(x):
        return "|".join([type(x).__name__, str(x.dtype), str(tuple(int(n) for n in x.shape)),
                         repr(x.toarray().tolist()), stored(x)])
    if isinstance(x, (np.ndarray, np.generic)) or type(x).__name__ == "matrix":
        return "|".join([type(x).__name__, str(x.dtype), str(tuple(int(n) for n in x.shape)), repr(x.tolist()), ""])
    if isinstance(x, linalg.LinearOperator):
        return "|".join([type(x).__name__, str(x.dtype), str(tuple(x.shape)), "", ""])
    if isinstance(x, (tuple, list)):
        return type(x).__name__ + "(" + " ; ".join(describe(y) for y in x) + ")"
    return "|".join([type(x).__name__, "", "", repr(x), ""])


def run(code):
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            out = "= " + describe(eval(code, dict(ns)))
        except RecursionError:
            out = "! RecursionError: "
        except Exception as e:
            out = "! " + type(e).__name__ + ": " + str(e)
    names = sorted(set(w.category.__name__ for w in seen))
    return (out + ("\tw:" + ",".join(names) if names else "\tw:")).replace("\r", "").replace("\n", "\\n")


rng = Random(SEED)
cases = []


def add(*codes):
    cases.extend(codes)


def some(items, n):
    items, out = list(items), []
    while items and len(out) < n:
        out.append(items.pop(rng.randrange(len(items))))
    return out


def classes():
    for f in FORMATS:
        for k in ("_array", "_matrix"):
            yield f + k


def containers(cls, dtype, shapes=((2, 3), (3, 3), (1, 3), (3, 1), (1, 1))):
    out = ["C('%s',%r,'%s')" % (cls, sh, dtype) for sh in shapes]
    if cls in ("csr_array", "coo_array", "dok_array"):
        out += ["C('%s',(3,),'%s')" % (cls, dtype), "C('%s',(1,),'%s')" % (cls, dtype)]
    if cls[:3] in ("csr", "csc", "coo"):
        out.append("U('%s','%s')" % (cls, dtype))
    return out


AX = ["", "axis=0", "axis=1", "axis=-1", "axis=(0,1)", "axis=2", "axis=(0,)"]
UNARY = """-a|+a|abs(a)|~a|a.T|a.transpose(copy=True)|a.transpose(axes=(1,0))|a.transpose((0,1))|a.conj()|a.conjugate()
a.real|a.imag|a.copy()|a.toarray()|a.todense()|a.toarray(order='F')|a.trace()|a.trace(1)|a.nonzero()|a.nnz|a.size|a.ndim|a.shape
a.count_nonzero()|str(a)|repr(a)|len(a)|bool(a)|list(a)|a.diagonal()|a.diagonal(1)|a.diagonal(-1)|a.diagonal(k=5)|a.diagonal(-9)
a**2|a**3|a**1|a**0|a**-1|a**2.0|a**.5|a**True|a**np.int8(2)|a**np.array(2)|a.power(2)|a.power(3)|a.power(2,dtype=float)|a.power(0)|a.power(.5)|a.power(np.array([2]))
do(a,'eliminate_zeros')|do(a,'sum_duplicates')|do(a,'sort_indices')|a.sorted_indices()|a.has_sorted_indices|a.has_canonical_format
a.sin()|a.sqrt()|a.sign()|a.floor()|a.ceil()|a.rint()|a.trunc()|a.expm1()|a.log1p()|a.deg2rad()|a.arctan()|a.tanh()
a.getrow(0)|a.getcol(0)|a.getrow(-1)|a.getcol(7)|a.getformat()|a.getnnz()|a.getnnz(axis=0)|a.getnnz(axis=1)|a.getmaxprint()|a.asfptype()|a.get_shape()|a.getH()|a.A|a.H
do(a,'setdiag',7)|do(a,'setdiag',[1,2])|do(a,'setdiag',[4],1)|do(a,'setdiag',2.5)|do(a,'setdiag',0)|do(a,'setdiag',[1,2,3,4,5])|do(a,'setdiag',1,k=5)|do(a,'setdiag',np.array([[1,2]]))|do(a,'setdiag',[])
do(a,'resize',(2,2))|do(a,'resize',4,5)|do(a,'resize',(3,))|do(a,'resize',(5,1))|do(a,'resize',(-1,2))
a.reshape(-1)|a.reshape((3,-1))|a.reshape(3,-1)|a.reshape((-1,1),order='F')|a.reshape(1,-1)|a.reshape(-1,-1)|a.reshape((4,4))|a.reshape((1,-1),copy=True)|a.reshape((1,1,-1))|a.reshape(3,2,order='F')
a.tobsr()|a.tobsr(blocksize=(1,1))|a.asformat('xyz')|a.asformat(None)|a.tocsr(copy=True)|a.tocoo(copy=True)|a.tocoo(copy=False)
np.abs(a)|np.sum(a)|np.transpose(a)|np.shape(a)|np.ndim(a)|np.sqrt(a)|np.negative(a)|np.conj(a)
s.find(a)|s.tril(a)|s.triu(a)|s.tril(a,1)|s.triu(a,-1,format='csc')|s.kron(a,a)|s.kron(a,a,format='csr')|s.kron(a,np.eye(2))|s.kron(np.ones((1,2)),a)|s.kronsum(a,a)
s.hstack([a,a])|s.vstack([a,a])|s.hstack([a,a.tocoo()])|s.vstack([a,a.tocoo()],format='csc')|s.vstack([a,a],dtype='float32')|s.hstack([a,D((2,2),'int64')])|s.block_array([[a,None],[None,a]])|s.block_diag([a,a])|s.block_diag([a,2])|s.bmat([[a,a]])|s.bmat([[a],[a]],format='lil')
s.issparse(a)|s.isspmatrix(a)|s.isspmatrix_csr(a)|s.csr_array(a)|s.csc_matrix(a)|s.coo_array(a)|s.coo_matrix(a)|s.lil_array(a)|s.dok_matrix(a)|s.dia_array(a)|s.csr_matrix(a,dtype='float32')|s.bsr_array(a)
s.swapaxes(a,0,1)|s.permute_dims(a,(1,0))|s.expand_dims(a,axis=0)|s.get_index_dtype()|s.safely_cast_index_arrays(a)
linalg.norm(a)|linalg.norm(a,1)|linalg.norm(a,np.inf)|linalg.norm(a,-1)|linalg.norm(a,0)|linalg.norm(a,'fro')|linalg.norm(a,axis=0)|linalg.norm(a,axis=1,ord=1)|linalg.norm(a,ord=0,axis=0)|linalg.norm(a,ord=3)
[x for x in a]|a.maxprint|a.check_format()|1 in a|a.flags|round(a)|float(a)|int(a)|a.max().dtype|hash(a)==hash(a)|a.dot(2)|a.multiply(3)|a.multiply(0)|a.dtype|a.format|a.has_canonical_format""".replace("\n", "|").split("|")
for m in ("sum", "mean"):
    UNARY += ["a.%s(%s)" % (m, x) for x in AX + ["axis=0,dtype='float32'", "dtype='int64'", "axis=1,dtype=complex", "axis=()", "axis=1.5", "axis=(0,0)"]]
for m in ("max", "min", "argmax", "argmin", "nanmax", "nanmin"):
    UNARY += ["a.%s(%s)" % (m, x) for x in AX + ["explicit=True", "axis=0,explicit=True"]]
UNARY += ["a.count_nonzero(%s)" % x for x in AX[1:]]
UNARY += ["a.to%s()" % f for f in FORMATS] + ["a.asformat('%s')" % f for f in FORMATS]
UNARY += ["a.astype('%s')" % d for d in DTYPES] + ["a.astype('float32',casting='safe')", "a.astype('int64',copy=False)", "a.astype('float16')", "a.astype(object)"]


def let(code, a, b=None):
    """Substitute the operands: the parameter names stand alone in the templates."""
    if b is None:
        return "(lambda a: %s)(%s)" % (code, a)
    return "(lambda a, b: %s)(%s, %s)" % (code, a, b)


for cls in classes():
    for dtype in DTYPES:
        boxes = containers(cls, dtype)
        for code in UNARY:
            for box in some(boxes, 3):
                add(let(code, box))

# Binary operators. Every class and dtype meets each kind of operand, in both orders, with a random dtype.
BIN = ["a+b", "a-b", "a*b", "a/b", "a//b", "a%b", "a**b", "a@b", "a==b", "a!=b", "a<b", "a<=b", "a>b", "a>=b"]
CALLS = ["a.multiply(b)", "a.maximum(b)", "a.minimum(b)", "a.dot(b)", "a.power(b)", "np.add(a,b)", "np.multiply(a,b)", "np.matmul(a,b)", "a.__rmul__(b)",
         "a&b", "divmod(a,b)", "aug(a,'+=',b)", "aug(a,'-=',b)", "aug(a,'*=',b)", "aug(a,'/=',b)", "aug(a,'@=',b)", "aug(a,'//=',b)", "aug(a,'**=',b)"]
SCALARS = ["0", "2", "-1", "True", "2.5", "0.0", "1j", "nan", "inf", "np.float32(2)", "np.int8(3)", "np.bool_(True)", "np.complex64(1j)", "np.float64(0)", "300"]


def operands(shape, code):
    """Source of right operands. A product needs other shapes than an elementwise operation."""
    m, n = shape if len(shape) == 2 else (1, shape[0])
    t = lambda: rng.choice(DTYPES)
    mat = "@" in code or "dot" in code or "matmul" in code or rng.random() < .15
    dense = ["D((%d,),'%s',1)" % (n, t()), "D((%d,),'%s',1)" % (m, t()), "D((1,),'%s',1)" % t(), "D((%d,%d),'%s',1)" % (m, n, t()),
             "D((1,%d),'%s',1)" % (n, t()), "D((%d,1),'%s',1)" % (m, t()), "D((1,1),'%s',1)" % t(), "D((4,5),'%s',1)" % t(),
             "D((2,%d,%d),'%s',1)" % (m, n, t()), "D((%d,%d),'%s',1)" % (n, m, t()), "D((0,%d),'%s',1)" % (n, t())]
    if mat:
        dense += ["D((%d,2),'%s',1)" % (n, t()), "D((%d,1),'%s',1)" % (n, t())]
    out = [("scalar", x) for x in some(SCALARS, 3)]
    out += [("0-d", "np.array(%s)" % x) for x in some(SCALARS[:9], 2)]
    out += [("dense", x) for x in some(dense, 4)] + [("dense", dense[3])]
    out.append(("list", "%s.tolist()" % rng.choice(dense)))
    out.append(("matrix", "np.matrix(%s)" % rng.choice(dense[:2] + dense[3:7])))
    shapes = [(m, n), (m, n), (m, n), (1, n), (m, 1), (1, 1), (4, 5), (n, m), (n,), (1,), (4,)]
    if mat:
        shapes += [(n, 2), (n, 1), (n, 4), (n, m), (n,)]
    for cls in some(list(classes()), 3) + ["csr_array"]:
        sh = rng.choice(shapes)
        if len(sh) == 1 and cls not in ("csr_array", "coo_array", "dok_array"):
            sh = (m, n)
        out.append(("sparse", "C('%s',%r,'%s',2)" % (cls, sh, t())))
    out.append(("sparse", "C('%s_array',%r,'%s',2)" % (rng.choice(FORMATS), (n, m) if mat else (m, n), t())))
    out.append(("operator", "L(%s)" % rng.choice([dense[3], dense[9], "C('csr_array',%r,'%s',2)" % ((n, m), t())])))
    out.append(("other", rng.choice(["None", "'x'", "object()", "[1,2]", "{}"])))
    return out


for cls in classes():
    for dtype in DTYPES:
        shapes = [(2, 3), (3, 3), (1, 3), (3, 1), (1, 1)] + ([(3,), (1,)] if cls in ("csr_array", "coo_array", "dok_array") else [])
        for code in BIN + CALLS:
            sh = rng.choice(shapes) if rng.random() < .5 else rng.choice(shapes[:2])
            a = "C('%s',%r,'%s')" % (cls, sh, dtype)
            if cls[:3] in ("csr", "csc", "coo") and rng.random() < .15:
                a, sh = "U('%s','%s')" % (cls, dtype), (2, 3)
            for _, b in operands(sh, code):
                add(let(code, a, b))
            if code in BIN:
                n = sh[::-1] if "@" in code else sh
                for kind, b in operands(n, code):
                    if kind != "sparse":
                        add(let(code, b, a))

# Indexing and assignment.
KEYS2 = """0|1|-1|7|-9|(0,0)|(1,2)|(-1,-1)|(0,9)|(5,0)|slice(None)|slice(0,1)|slice(None,None,-1)|slice(1,1)|(0,slice(None))|(slice(None),0)|(slice(None),slice(1,None))
(slice(None,None,2),slice(None,None,-1))|(slice(None),slice(5,9))|(slice(0,1),1)|(-1,slice(0,2))|[0,1]|[1,0,1]|[]|([0,1],[1,0])|([0,1],[0,1,0])|([0,1],slice(None))|(slice(None),[1,0])|(slice(None),[2,2,0])
(0,[1,0])|([1,0],0)|np.array([True,False])|[True,False]|np.array([True,False,True])|(slice(None),np.array([True,False,True]))|(slice(None),[True,False,True])|D((2,3),'bool')|C('csr_array',(2,3),'bool')
...|(...,0)|(0,...)|None|(None,0)|(0,None)|1.0|'x'|(0,0,0)|np.array(0)|np.int8(1)|(np.array([[0],[1]]),np.array([0,2]))|(np.array([[0,1]]),np.array([[1,0]]))|np.array([[0,1]])|(slice(0,2),slice(0,0))|True|[9]|([0,1],[0,9])|(slice(None),[-1,-3])
([1,0],slice(1,3))|(slice(None,None,-1),[0,1])|(np.ix_([0,1],[0,2]))|(0,True)|(slice(None),slice(None))|()""".replace("\n", "|").split("|")
KEYS1 = "0|1|-1|7|-9|slice(None)|slice(1,None)|slice(None,None,-1)|slice(1,1)|[0,1]|[2,0,2]|[]|np.array([True,False,True])|[True,False]|...|(0,)|(0,0)|None|(None,0)|1.0|'x'|np.array([[0,1]])|np.array(1)|D((3,),'bool')|()|[9]|(slice(None),)".split("|")
VALUES = ["5", "0", "2.5", "True", "1j", "nan", "[1,2,3]", "[[1],[2]]", "[1,2]", "np.array(4)", "np.array([7])", "D((2,3),'int64',3)", "D((1,3),'float64',3)", "D((2,1),'float64',3)", "D((3,),'int64',3)",
          "C('csr_array',(2,3),'float64',3)", "C('coo_array',(1,3),'int64',3)", "C('csc_matrix',(2,1),'int64',3)", "C('csr_array',(3,),'int64',3)", "C('csr_array',(1,1),'int64',3)", "C('lil_array',(4,5),'int64',3)", "None", "'x'", "[]"]
for cls in classes():
    for dtype in DTYPES:
        boxes = ["C('%s',(2,3),'%s')" % (cls, dtype)]
        if cls[:3] in ("csr", "csc", "coo"):
            boxes.append("U('%s','%s')" % (cls, dtype))
        for key in KEYS2:
            add(let("a[%s]" % key, rng.choice(boxes)))
            for value in some(VALUES, 3):
                add(let("set_(a,%s,%s)" % (key, value), rng.choice(boxes)))
        if cls in ("csr_array", "coo_array", "dok_array"):
            for key in KEYS1:
                add(let("a[%s]" % key, "C('%s',(3,),'%s')" % (cls, dtype)))
                for value in some(VALUES, 3):
                    add(let("set_(a,%s,%s)" % (key, value), "C('%s',(3,),'%s')" % (cls, dtype)))

# Duplicates that wrap, narrow dtypes under a dense minuend, casting= and out=.
OUT = """a.sum(axis=0,out=np.zeros((2,1)))|a.sum(axis=0,out=np.zeros((1,3)))|a.sum(axis=0,out=np.zeros(3))|a.sum(axis=1,out=np.zeros(2))|a.sum(axis=1,out=np.zeros((2,1)))|a.sum(out=np.zeros(()))
a.mean(axis=0,out=np.zeros(3))|a.mean(axis=1,out=np.zeros((3,2)))|a.max(out=np.zeros(1))|a.argmax(axis=0,out=np.zeros(3))|np.array([[5,0,1]])-a|np.zeros((2,3),dtype='uint8')-a|0-a|a.astype('int8',casting='safe')|a.astype('int64',casting='same_kind')|a.astype('complex64',casting='no')
a.multiply(np.array([nan,0.,inf]))|a*np.array([[nan],[inf]])|a.multiply(s.csr_array([[nan,0.,inf],[inf,1.,nan]]))|a@np.array([inf,nan,1.])|a.sum()|a.sum(axis=0)|a.sum(axis=1)|a.mean()|a.tocsr().tocsc()|a.tocsc().tocsr()|s.csc_array(a)|a.tocoo().tocsr()|a.sum(dtype='float64')|a.toarray()""".replace("\n", "|").split("|")
for cls in classes():
    for dtype in DTYPES + ["uint8"]:
        for code in OUT:
            add(let(code, "C('%s',(2,3),'%s')" % (cls, dtype)))
            if cls[:3] in ("csr", "csc", "coo"):
                add(let(code, "U('%s','%s')" % (cls, dtype)), let(code, "U('%s','%s',(127,100,5,0,120))" % (cls, dtype)))

# Shapes with a zero.
EMPTY = [(0, 3), (3, 0), (0, 0)]
NOTHING = """a.sum()|a.sum(axis=0)|a.sum(axis=1)|a.mean()|a.mean(axis=0)|a.max()|a.max(axis=0)|a.argmin(axis=1)|a.T|-a|a*2|a/2|a==0|a!=0|a<1|a+0|a**2|a.count_nonzero(axis=0)|a.nonzero()|a.trace()|a.diagonal()
do(a,'setdiag',2.5)|do(a,'resize',(3,3))|a.reshape(-1,1)|a.astype('int8')|a[:0]|a[0]|a[:,[0]]|s.hstack([a,a])|s.vstack([a,a])|s.kron(a,a)|linalg.norm(a)|a.toarray()|list(a)|str(a)|a.copy()""".replace("\n", "|").split("|")
for cls in classes():
    for m, n in EMPTY:
        for code in NOTHING:
            add(let(code, "s.%s(%r,dtype='%s')" % (cls, (m, n), rng.choice(DTYPES))))
        for code in BIN + CALLS[:9]:
            for sh in some([(m, n), (1, n), (m, 1), (1, 1), (n,), (1,), (n, 2), (0,), (0, 0), (2, 3)], 4):
                a = "s.%s(%r,dtype='%s')" % (cls, (m, n), rng.choice(DTYPES))
                b = "np.zeros(%r,dtype='%s')" % (sh, rng.choice(DTYPES))
                add(let(code, a, b), let(code, b, a))
                if len(sh) == 2:
                    add(let(code, a, "s.%s(%r,dtype='%s')" % (rng.choice(list(classes())), sh, rng.choice(DTYPES))))
        for sh in some([(2, 3), (3, 2), (1, 3), (3, 1)], 2):
            add(let("a.multiply(b)", "C('%s',%r,'int64')" % (cls, sh), "np.zeros(%r)" % ((m, n),)))

# Construction.
for cls in classes():
    f = "s." + cls
    for args in ["(2,3)", "(2,3),dtype='int8'", "3", "[1,0,2]", "[[1,0],[0,2.5]]", "np.array([[1,0]]),dtype=bool", "[[1,2]],shape=(1,2)", "[[1,2]],shape=(2,2)", "(0,0)", "(2,0)", "(-1,2)", "(2.5,2)", "None", "'x'", "[]", "[[]]", "(3,)", "(2,3,4)",
                 "D((2,2,2),'int64')", "np.array(3)", "np.array([['a']])", "[[1,2]],dtype='float16'", "([1,2],([0,1],[1,0]))", "([1,2],([0,1],[1,0])),shape=(3,3)", "([1,2],([0,5],[1,0])),shape=(3,3)", "([1,2],([0,0],[1,1]))",
                 "([1,2],[0,1],[0,1,2])", "([1,2],[0,1],[0,1,2]),shape=(2,2)", "([1,2],[0,5],[0,1,2]),shape=(2,2)", "([[1,2],[3,4]],[0,1]),shape=(2,2)", "([1,2],0),shape=(2,2)", "C('csr_array',(2,3),'int64'),dtype=float", "C('coo_matrix',(2,3),'int64'),shape=(2,3)"]:
        add("%s(%s)" % (f, args))
for f in ("None", "'csr'", "'csc'", "'coo'", "'lil'", "'dok'", "'dia'"):
    add("s.eye(3,format=%s)" % f, "s.eye_array(2,3,k=1,format=%s)" % f, "s.identity(2,dtype='int8',format=%s)" % f, "s.diags([1,2],format=%s)" % f,
        "s.diags_array([[1,2],[3]],offsets=[0,1],format=%s)" % f, "s.eye(3,dtype=bool,format=%s)" % f)


if __name__ == "__main__":
    # A third argument skips the first cases of the shard (SciPy itself crashes on a few).
    shard, shards, skip = [int(x) for x in sys.argv[1:4]] if len(sys.argv) > 3 else (0, 1, 0)
    for code in sorted(set(cases))[shard::shards][skip:]:
        print(code + "\t" + run(code), flush=True)
