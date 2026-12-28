# Matrices and vectors beside NumPy's numbers: remainders, comparisons, zeros, strings and arrays without entries.
import operator, warnings
import numpy as np
warnings.filterwarnings("ignore")

def show(r):
    if isinstance(r, np.ndarray):
        return "array %s %s" % (r.dtype, [str(e) for e in r.reshape(-1).tolist()])
    if hasattr(r, "base_ring"):
        return "%s over %s" % (r.list(), r.base_ring())
    return str(r)

def ask(f, *args):
    try:
        return show(f(*args))
    except Exception as e:
        return type(e).__name__

numbers = [("3", 3), ("1", 1), ("0", 0), ("True", True), ("int64 2", np.int64(2)), ("int64 -3", np.int64(-3)), ("int64 0", np.int64(0)),
           ("float64 2", np.float64(2)), ("float64 2.5", np.float64(2.5)), ("float64 0", np.float64(0)), ("inf", np.float64("inf")),
           ("float32 2", np.float32(2)), ("array 3", np.array(3)), ("array 2.0", np.array(2.0)), ("array 0", np.array(0)),
           ("array [1, 2]", np.array([1, 2])), ("array [3]", np.array([3])), ("list", [1, 2]), ("complex", np.complex128(2j))]
for R, xs in [(ZZ, [5, -7]), (ZZ, [2^70 + 1, 3]), (QQ, [3, 5]), (QQ, [-7/3, 11/4]), (RDF, [2.5, -3.5]), (CDF, [3, 5]), (GF(7), [3, 5]),
              (Zmod(6), [3, 5]), (GF(4, "a"), [1, 0]), (SR, [3, 5])]:
    print(R, xs)
    for name, x in numbers:
        if name == "float32 2" and R in (GF(7), Zmod(6)):
            continue  # (Sage's answer depends on what the session did before)
        print("  % " + name, "|", ask(operator.mod, vector(R, xs), x), "|", ask(operator.mod, matrix(R, [xs]), x))
print("RR")
for name, x in numbers:
    if name != "float32 2":
        print("  % " + name, "|", ask(operator.mod, matrix(RR, [[3, 5]]), x))
for x in (np.bool_(True), np.bool_(False)):
    print(vector([1, 2]) % x, matrix([[1, 2]]) % x, vector([2^70, 3]) % np.bool_(True), vector(RDF, [1, 2]) % x, ask(operator.mod, vector(QQ, [1, 2]), x))
print(ask(operator.mod, vector(GF(2), [1, 0]), 1), matrix(GF(2), [[1, 0]]) % 1, vector(GF(7), [3, 5]) % np.int64(7))
v = vector([5, 7]); w = v
w = operator.imod(w, 3)
print(v, w, vector(CDF, []) % 0, matrix(CDF, 0, 2) % [1, 2])

print("equality")
for A in (zero_matrix(GF(5), 2), matrix(GF(5), [[1]]), identity_matrix(Zmod(6), 2), matrix(GF(7), [[3, 5]]), vector(GF(7), [0, 0]), identity_matrix(2)):
    for x in (np.float64(0), np.float64(1), np.complex128(0), np.int64(1), np.int64(0), float(0)):
        print(show(A == x), show(A != x))

print("zeros")
f, c = np.float64(0), np.complex128(0)
print(vector([1, 2]) / f, vector(QQ, [1/2, -5]) / f, vector([0, 0]) / f, vector([1, 2]) / c, vector(CDF, [1, 2]) / c, matrix(RR, [[1, 2]]) / c)
print(vector(RDF, [1, 2]) < f, vector(RDF, [1, 2]) >= np.int64(0), vector(GF(7), [1, 2]) < np.int64(0))

print("arrays without dimensions")
for A in (matrix(RDF, [[1, 2], [3, 4]]), matrix(CDF, [[3, 5]]), matrix([[1, 2], [3, 4]])):
    for x in (np.array(3), np.array(2.0)):
        print(show(A + x), show(A - x), show(A * x), show(A / x))

print("floors and orders")
for A in (matrix(GF(4, "a"), [[1, 1]]), vector(SR, [3, 5])):
    print(ask(operator.floordiv, A, np.int64(3)), ask(operator.floordiv, np.float64(3), A), ask(operator.floordiv, A, np.array(3)))
print(show(matrix([[5, 7]]) // np.int64(2)))

print("NumPy's arrays")
for A in (vector([1, 2]), matrix([[1, -200]]), vector(RDF, [3, 5.5]), matrix(RR, [[3, 5.5]]), vector(GF(7), [3, 5]), matrix([[2^70, 1]])):
    a = A.numpy(dtype=str)
    a.flat[0] = "123"
    print(a.dtype, a.tolist())
print(ask(lambda: vector(CDF, [1, 2]).numpy(dtype=str)), ask(lambda: matrix(QQ, [[1/2, 2]]).numpy(dtype=str)))
for R in (ZZ, QQ, RDF, CDF, GF(7)):
    print(vector(R, []).numpy().dtype, matrix(R, 0, 2).numpy().dtype, vector(R, []).numpy(None).dtype, np.array(vector(R, [])).dtype, vector(R, [1, 2]).numpy(None).dtype)

print("floors by a float")
R = RealField(100)
for A in (vector(R, [3, 5]), vector(R, [-1.25, 7]), matrix(R, [[3, 5], [7, 9]]), matrix(ZZ, 1, 2, [2^70 + 1, -5]), vector([2^70, 3]), vector(R, [1/3, -1/3, 3/10])):
    for k in (np.float64(2), np.float32(-0.5)):
        print(ask(operator.floordiv, A, k), ask(operator.floordiv, k, A), ask(operator.mod, k, A))
A = vector(NumberField(polygen(QQ)^3 - 2, "d"), [3, 5])
print(ask(operator.floordiv, A, np.float64(2)), ask(operator.floordiv, np.float64(2), A))

print("remainders of a real vector by a float")
for R in (RR, RealField(100), RealField(20), RDF):
    for x in (np.float64(2), np.float64(-1.5), np.float32(0.5), np.float64(0), np.float64("inf"), np.bool_(True), np.array(2.0), np.array(3)):
        v = vector(R, [5/2, -15/4, 4]) % x
        print(v.base_ring() == R, [float(e) for e in v])
print([float(e) for e in vector(RR, [2.5, -3.7, 4]) % np.float64(2)], vector(RR, []) % np.float64(2))
print([float(e) for e in vector(RR, [0.3, 0.6]) % np.float32(0.3)], [float(e) for e in vector(R, [0.1, -2]) % np.float32(-0.7)])
print(ask(operator.mod, vector(RealField(100), [1]), np.array(0.0)))
for A in (vector(NumberField(polygen(QQ)^3 - 2, "d"), [3, 5]), matrix(QuadraticField(2, "a"), [[1/2, 3]])):
    print(A // np.bool_(True), np.bool_(True) // A, A // np.array(2), A // np.array([2, 3]))

print("integers past int64 as strings")
print([[np.array(v, dtype=d).tolist(), np.array(v).astype(d).dtype.str] for v in (matrix([[2^70, 1]]), vector([2^70, 1])) for d in (str, "U5")])
