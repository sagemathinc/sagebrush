# numpy's functions of a sparse array: it is one object to them, whose own methods and operators answer.
# scipy_sparse_numpy.out is what CPython prints with NumPy 2.5.1 and SciPy 1.18.1.
import warnings

import numpy as np
import scipy.sparse as sp

warnings.simplefilter("ignore")


def told(x):
    if sp.issparse(x):
        return "%s %s nnz%d %s" % (type(x).__name__, x.dtype, x.nnz, x.toarray().round(6).tolist())
    if isinstance(x, tuple):
        return "(" + ", ".join(map(told, x)) + ")"
    if isinstance(x, np.ndarray) and x.dtype.kind == "O":
        return "object %s [%s]" % (x.shape, "; ".join(told(y) for y in x.ravel()))
    if isinstance(x, np.ndarray):
        return "%s %s %s" % (type(x).__name__, x.dtype, x.tolist())
    return "%s %r" % (type(x).__name__, x)


def row(name, run):
    try:
        print(name, "->", told(run()))
    except Exception as e:
        print(name, "->", type(e).__name__, str(e)[:120])


D = [[0.25, 0, 0.5], [0, 1, 0]]
for cls in ("csr_array", "coo_array", "dok_array", "lil_array", "dia_array", "csr_matrix"):
    A = getattr(sp, cls)(D)
    for n in ("absolute fabs sqrt square sin cos tan arcsin arctan sinh tanh arcsinh exp expm1 log log1p deg2rad rad2deg floor "
              "ceil rint negative conjugate reciprocal cbrt isnan isfinite signbit logical_not invert").split():
        row("np.%s(%s)" % (n, cls), lambda: getattr(np, n)(A))
A = sp.csr_array(D)
M = sp.csr_matrix(D)
S = sp.csr_array([[1, 2], [0, 3]])
d = np.array([[1., 2, 3], [4, 5, 6]])
for n in "add subtract multiply true_divide power maximum minimum greater equal".split():
    f = getattr(np, n)
    for name, x, y in (("A,A", A, A), ("A,2", A, 2), ("2,A", 2, A), ("A,float64", A, np.float64(2)), ("float64,A", np.float64(2), A),
                       ("A,dense", A, d), ("dense,A", d, A), ("M,2", M, 2), ("S,S", S, S), ("S,2", S, 2)):
        row("np.%s(%s)" % (n, name), lambda: f(x, y))
for n in "real imag nonzero size shape ndim transpose abs".split():
    for name, x in (("A", A), ("S", S)):
        row("np.%s(%s)" % (n, name), lambda: getattr(np, n)(x))
Z = sp.coo_array([[1 + 2j, 0], [0, -3j]])
K = sp.dok_array(D)
for text in ("np.round(A, 1)", "np.sqrt(A, where=True)", "np.add(A, A, out=None)", "np.reshape(A, (3, 2))",
             "np.sqrt(sp.csr_array([1, 0, 4]))", "hasattr(A, '__array_ufunc__')", "np.asarray(A)", "d * A", "d + A", "d @ A.T",
             "d > A", "np.float64(2) * A", "np.int8(2) + A",
             "np.real(Z)", "np.imag(Z)", "np.absolute(Z)", "np.size(A, 0)", "np.size(A, 1)", "np.size(K)", "np.asarray(K)",
             "np.nonzero(K)", "np.size([[1, 2, 3]])", "np.size([[1, 2, 3]], 1)", "np.real([1 + 2j]).tolist()", "float(np.imag(2 + 3j))"):
    row(text, lambda: eval(text))
