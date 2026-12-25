"""numpy.matrix: operators, in-place operators, indexing, reductions, functions and copies; poly1d's __array__;
asfortranarray of strings and objects.
"""
import warnings

import numpy as np

warnings.simplefilter("ignore")


def show(x):
    if isinstance(x, tuple): return "(" + ", ".join(map(show, x)) + ")"
    if isinstance(x, (np.matrix, np.ndarray)): return "%s %s %s" % (type(x).__name__, x.dtype, np.asarray(x).tolist())
    return repr(x)


def run(*lines):
    for e in lines:
        m = np.matrix([[1, 2], [3, 4]]); f = np.matrix([[2., 1], [1, 3]]); a = np.array([[1, 1], [2, 2]])
        env = dict(np=np, m=m, f=f, a=a, b=a, n=m, v=np.array([1, 2]), nan=np.nan, inf=np.inf)
        try:
            if ";" in e: s, e = e.rsplit(";", 1); exec(s, env)
            print(e.strip(), "->", show(eval(e, env)))
        except Exception as x: print(e.strip(), "->", "TypeError" if isinstance(x, TypeError) else type(x).__name__)


cases = {
"compare": ["m == 1", "1 == m", "a == m", "m == a", "np.float64(2) == m", "m != m", "m < 3", "a >= m", "m == None", "m != 'a'", "bool(m)", "3 in m", "hash(m)", "bool(np.matrix([[0]]))", "bool(np.matrix([[2]]))", "np.all(m == np.matrix([[1, 2], [3, 4]]))", "np.any(m != np.matrix([[1, 2], [3, 4]]))", "np.all(m.T.T == m)", "np.where(m == np.matrix([[1, 2], [3, 4]]))", "m in [np.matrix([[1, 2], [3, 4]])]", "m in [m]", "np.all(np.asarray(m) == m)", "np.all(a == m)"],
"inplace": ["n += 1; m", "n *= 2.5; m", "n *= [[0, 1], [1, 0]]; m", "n **= 2; m", "n @= a; m", "n -= [1, 2]; m", "n //= 2; m", "n /= 2; m", "v += m[0]; v", "a += m; b", "a *= m; b", "a -= m; a", "a /= m; b"],
"operators": ["m * a", "a * m", "[1, 2] * m", "np.array(2) * m", "m * v", "2 * m", "np.float64(2) * m", "m @ v", "v @ m", "m / a", "a - m", "a // m", "a % m", "divmod(a, m)", "divmod(m, 2)", "-m", "~m", "~f", "m & 1", "1 ^ m", "m << 1", "abs(-m)", "m ** 2", "m ** np.array(2)", "m ** 0", "m ** v", "m ** 2.0", "2 ** m", "a ** m"],
"index": ["m[[0, 1], 0]", "m[..., 0]", "m[0, ...]", "m[:, 0]", "m[0]", "m[:, [0]]", "m[[0, 1], [0, 1]]", "m[m > 1]", "m[:, np.array([True, False])]", "m[1, 1]", "m[0, 0:1]", "list(m)", "m[:, 0] = [7, 8]; m", "m[:, 0] = [[7], [8]]; m", "m[0] = [7, 8]; m", "m[m > 2] = 0; m"],
"reductions": [g % (k, x) for k in ("sum", "mean", "std", "var", "prod", "any", "all", "max", "min", "argmax", "argmin", "ptp") for x in ("", "0", "1") for g in ("m.%s(%s)", "np.%s(m, %s)") if x or g[0] == "m"] + ["np.sum(m, axis=1, keepdims=True)", "m - np.sum(m, axis=1)", "np.average(m, axis=1)", "np.median(m, axis=1)", "np.nansum(m, axis=1)", "np.percentile(m, 50, axis=1)", "np.trapezoid(m)", "np.add.reduce(m, axis=1)", "np.add.reduce(m, axis=None)", "m.std(1, ddof=1)", "m.argmax(-1)"],
"functions": ["np.add(m, 1)", "np.sqrt(m, out=np.zeros((2, 2)))", "np.dot(a, m)", "np.multiply(m, m)", "np.concatenate([a, m])", "np.hstack([m, a])", "np.block([[m, m]])", "np.r_[m, a]", "np.c_[m, a]", "np.tile(m, 2)", "np.cumsum(m)", "np.sort(-m)", "np.squeeze(m[0])", "np.transpose(m)", "np.take(m, 0, axis=1)", "np.zeros_like(m)", "np.zeros_like(m, subok=False)", "np.kron(m, m)", "np.asanyarray(m)", "np.asarray(m)", "np.array(m, subok=True)", "np.where(m > 1, m, 0)", "np.tril(m)", "np.trace(m)", "m.trace()", "np.vectorize(lambda x: x + 1)(m)", "np.polyval([1, 2], m)", "np.sort([m, m])", "np.stack([m, m])", "np.add.outer(m, m)", "np.linalg.matrix_power(m, 2)", "np.array([np.linalg.multi_dot([x, m, x]) for x in np.eye(2, dtype=int)])", "np.linalg.multi_dot([v, m, m, v])", "np.linalg.multi_dot([v, m])", "np.linalg.multi_dot([v, m, m])", "np.linalg.multi_dot([m, m, v])", "np.linalg.multi_dot([m[0], m, m[0].T])", "np.linalg.inv(np.matrix([[2., 0], [0, 4]])) * a", "np.linalg.solve(np.eye(2), f)", "np.linalg.solve(np.matrix(np.eye(2)), v)", "np.linalg.norm(m, axis=0) ** 2 > 0"],
"methods": ["m.A1", "m.ravel()", "m.flatten()", "m.reshape(4, 1)", "m.copy()", "m.astype(float)", "m.T", "m.H", "m.dot(v)", "m.diagonal()", "m.repeat(2)", "m.take(0, 1)", "m.nonzero()", "m.squeeze()", "m.clip(2, 3)", "m.cumsum(0)", "m.tolist()", "m.item(3)", "m.size", "m.ndim", "m.sort(); m"],
"small types": [e.replace("%s", x) for x in ("np.matrix([[100, 3]], np.int8)", "np.matrix([[100, 3]], np.uint8)", "np.matrix([[1.5, 3]], np.float32)") for e in ["100 + %s", "2 - %s", "300 - %s", "2 / %s", "7 // %s", "7 % %s", "divmod(7, %s)", "7 & %s", "8 | %s", "5 ^ %s", "1 << (%s & 3)", "100 >> %s", "2.5 - %s", "np.float32(2) - %s", "range(2) // %s", "%s - range(2)", "[1, 2] - %s", "np.bool_(True) & %s", "np.bool_(False) | %s", "(np.bool_(True) & %s) * [[1], [1]]"]] + ["n = %s; n%s = %s; n" % (x, k, v) for x in ("m.astype(np.int8)", "m.astype(np.uint8)") for k in ("[0, 0]", "[0]", "[:, 0]", "[:]") for v in ("300", "-1", "7.5", "np.nan", "1e40", "np.int16(200)", "[300, 1]", "np.array([300, 1])", "np.matrix([[5, 6]])") if k != "[0, 0]" or v[-1] not in ")]" or v[:8] == "np.int16"],
"creation": ["np.matrix('nan 1')", "np.matrix('1 2, 3 4')", "np.matrix([[[1, 2]]])", "np.asmatrix(np.zeros((2, 1, 2)))", "np.asmatrix(m) is m", "np.asmatrix(a).A.base is a or np.shares_memory(np.asmatrix(a).A, a)",
 "p = np.asmatrix(np.arange(6).reshape(2, 3).T); np.asarray(p, np.float64, order='F', copy=False)", "p = np.asmatrix(np.arange(6).reshape(2, 3).T); np.array(p, np.float64, order='F', copy=False)", "np.asarray(m, float, copy=False)", "np.asarray(m, copy=False)", "np.asarray(m, float)",
 "np.asarray(np.poly1d([1, 2]), copy=False)", "np.array(np.poly1d([1, 2]), copy=False)", "np.asarray(np.poly1d([1, 2]), float, copy=False)", "np.asarray(np.poly1d([1, 2]), float)", "p = np.poly1d([1, 2]); np.array(p) is p.coeffs"],
"object arrays": ["np.%s(%s, dtype=object)" % (g, x) for g in ("array", "asarray") for x in ("[m, m]", "(m,)", "[[m], [m]]", "[m, a]", "[a, m]", "[m[0], m[1]]", "[m, 3]", "[m, m[0]]", "[m, None]")] + ["np.array([m, m], 'O', ndmin=4)"],
"vectorize": ["np.vectorize(str)([m, m])", "np.vectorize(lambda x: x + 1)([m])", "np.vectorize(lambda x: x + 1, otypes='d')([m, m])", "np.vectorize(lambda x: x + 1, cache=True)(m)", "np.vectorize(lambda x: (x, 2 * x))(m)", "np.vectorize(lambda x, y: x * y)(m, v)", "np.vectorize(lambda x, y: x * y)(m, np.ones((2, 2, 2)))", "np.vectorize(lambda x, y: x * y, excluded=[1])([m, m], 3)", "np.vectorize(lambda i, M: int((M * M)[0, 0]) + i, excluded=[1])([0, 1], m)", "np.vectorize(lambda i, M: int((M * M)[0, 0]) + i, excluded=['M'])([0, 1], M=m)", "np.vectorize(lambda x: x.sum(), signature='(n)->()')(m)", "np.vectorize(lambda x: 2 * x, signature='(n)->(n)')(m)"],
"lists of matrices": [e % x for e in ("np.vstack(%s)", "np.hstack(%s)", "np.concatenate(%s)", "np.concatenate(%s, axis=1)", "np.dstack(%s)", "np.column_stack(%s)", "np.stack(%s)") for x in ("[[m, m]]", "[[m, m], [m, m]]", "([m, a], [a, m])", "[[m], [a]]")] + ["np.vstack([m, [m, m]])", "np.vstack(tup=[[m, m], [m, m]])", "np.vstack(tup=[m, a])", "np.vstack([m, [[5, 6]]])", "np.hstack([[[5], [6]], m])", "np.vstack(m)", "np.concatenate([[m, m]], out=np.zeros((2, 2, 2), int))"],
"asfortranarray": ["f = np.asfortranarray(np.array(%s)%s); (f, f.flags.f_contiguous, f.flags.owndata)" % (d, k) for d in ("[['a', 'b'], ['c', 'd']]", "[[1, 'b'], ['c', None]], dtype=object") for k in ("", "[:, ::-1]", ".T[::-1]")],
}
for group in cases.values():
    run(*group)

# like=: a matrix is an array there, and the result is no matrix for it
def like(name, f):
    try: r = f(np.matrix([[1, 2], [3, 4]]))
    except Exception as e: print("like", name, type(e).__name__, e)
    else: print("like", name, type(r).__name__, r.dtype, r.tolist())
like("array", lambda m: np.array([1, 2], like=m))
like("asarray", lambda m: np.asarray([1, 2], float, like=m))
like("asanyarray", lambda m: np.asanyarray([1, 2], like=m))
like("asanyarray of a matrix", lambda m: np.asanyarray(m, like=m))
like("array subok", lambda m: np.array(m, subok=True, like=m))
like("array ndmax", lambda m: np.array(m, ndmax=2, like=m))
like("zeros", lambda m: np.zeros(2, like=m))
like("ones", lambda m: np.ones(2, int, like=m))
like("full", lambda m: np.full(2, 7, like=m))
like("empty", lambda m: np.empty(0, like=m))
like("arange", lambda m: np.arange(3, like=m))
like("eye", lambda m: np.eye(2, like=m))
like("identity", lambda m: np.identity(2, like=m))
like("fromiter", lambda m: np.fromiter([1, 2], int, like=m))
like("fromiter count", lambda m: np.fromiter(iter([1, 2, 3]), float, 2, like=m))
like("fromiter a list", lambda m: np.fromiter([1], int, like=[1]))
like("a list", lambda m: np.array([1], like=[1]))
