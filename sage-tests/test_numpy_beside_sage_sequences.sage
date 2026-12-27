# Sage's sequences and polynomials beside NumPy arrays and scalars: a polynomial is one object, never the list of its
# coefficients; a permutation is read as NumPy reads any sequence; a vector beside an array is taken element by element;
# a tuple times np.int64 repeats. not_yet holds what still differs: arrays of polynomials (a TypeError here), a permutation
# or partition divided by an array (another error), and a vector beside a NumPy scalar.
import numpy as np
def T(n, f):
    try:
        v = f()
        print(n, '=>', *((type(v).__name__, v.dtype, v.shape) if isinstance(v, np.ndarray) else ()), str(v).replace("\n", " ")[:80])
    except Exception as e: print(n, '=>', type(e).__name__)
R.<x> = QQ[]
V = {"polynomial": lambda: x + 2, "permutation": lambda: Permutation([2, 1]), "partition": lambda: Partition([2, 1]), "vector ZZ": lambda: vector(ZZ, [1, 2]),
     "vector RDF": lambda: vector(RDF, [1, 2]), "tuple": lambda: (1, 2), "ellipsis": lambda: [1..2]}
A = {"float array": np.array([1.0, 2.0]), "int array": np.array([1, 2]), "matrix": np.array([[1, 2], [3, 4]]), "np.float64": np.float64(2), "np.int64": np.int64(2)}
not_yet = set(s.strip() for s in """
polynomial, float array: s + a; polynomial, float array: a + s; polynomial, float array: s * a; polynomial, float array: a * s; polynomial, float
array: s - a; polynomial, float array: a - s; polynomial, int array: s + a; polynomial, int array: a + s; polynomial, int array: s * a; polynomial,
int array: a * s; polynomial, int array: s - a; polynomial, int array: a - s; polynomial, int array: s / a; polynomial, int array: a / s; polynomial,
matrix: s + a; polynomial, matrix: a + s; polynomial, matrix: s * a; polynomial, matrix: a * s; polynomial, matrix: s - a; polynomial, matrix: a - s;
polynomial, matrix: s / a; polynomial, matrix: a / s; polynomial, np.float64: s + a; polynomial, np.float64: a + s; polynomial, np.float64: s * a;
polynomial, np.float64: a * s; polynomial, np.float64: s - a; polynomial, np.float64: a - s; permutation, float array: s / a; permutation, int array:
s / a; permutation, matrix: s / a; permutation, np.float64: s * a; permutation, np.float64: s / a; permutation, np.int64: s * a; permutation,
np.int64: s / a; partition, float array: s / a; partition, int array: s / a; partition, matrix: s / a; vector ZZ, np.float64: s + a; vector ZZ,
np.float64: s * a; vector ZZ, np.float64: a * s; vector ZZ, np.float64: s - a; vector ZZ, np.float64: s / a; vector ZZ, np.float64: s == a; vector ZZ,
np.int64: s + a; vector ZZ, np.int64: a * s; vector ZZ, np.int64: s - a; vector ZZ, np.int64: s == a; vector RDF, np.float64: s == a; vector RDF,
np.int64: s == a
""".replace("\n", " ").split(";"))
for k, f in V.items():
    for an, a in A.items():
        for on, g in (("s + a", lambda: f() + a), ("a + s", lambda: a + f()), ("s * a", lambda: f()*a), ("a * s", lambda: a*f()), ("s - a", lambda: f() - a), ("a - s", lambda: a - f()), ("s / a", lambda: f()/a), ("a / s", lambda: a/f()), ("a == s", lambda: a == f()), ("s == a", lambda: f() == a)):
            if k + ", " + an + ": " + on not in not_yet: T(k + ", " + an + ": " + on, g)
    T(k + ": np.array(s)", lambda: np.array(f())); T(k + ": np.array([s, s])", lambda: np.array([f(), f()])); T(k + ": np.shape(s)", lambda: np.shape(f()))
