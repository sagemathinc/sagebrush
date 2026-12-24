# Vectors, elements of CDF and polynomials beside NumPy arrays: a vector over a finite ring keeps it, one over CDF or CC
# is complex, a vector times a 0-d array is an array, a polynomial over RDF, CDF, CC, a number field, QQbar, AA or SR is
# read by its coefficients and one over any other ring is one object.
import warnings
warnings.simplefilter("ignore")
import numpy as np, operator as o
def T(n, f):
    try:
        v = f()
        print(n, '=>', type(v).__name__ if isinstance(v, (np.ndarray, np.generic, bool)) else '', *((v.dtype, v.shape) if isinstance(v, np.ndarray) else ()), str(v).replace("\n", " ")[:90].rstrip())
    except Exception as e: print(n, '=>', type(e).__name__)
A = {"ints": np.array([int(2), int(3)]), "0-d": np.array(int(2)), "floats": np.array([1.5r, 2.5r]), "complex": np.array([1jr, 2r]), "matrix": np.array([[int(1), int(2)], [int(3), int(4)]])}
w = GF(4, 'w').gen()
V = {"GF(5)": vector(GF(5), [1, 2]), "Zmod(6)": vector(Zmod(6), [1, 2]), "GF(4)": vector(GF(4, 'w'), [1, w]), "CDF": vector(CDF, [1, I]), "CDF real": vector(CDF, [1, 2]),
     "RDF": vector(RDF, [1, 2]), "RR": vector(RR, [1, 2]), "CC": vector(CC, [1, I]), "ZZ": vector(ZZ, [1, 2]), "QQ": vector(QQ, [1/2, 2])}
for vn, v in V.items():
    for an, a in A.items():
        for on in "add sub mul truediv floordiv eq".split():
            if vn == "GF(4)" and on == "floordiv":
                continue  # (2 is 0 there: a ZeroDivisionError here, a TypeError in Sage)
            op = getattr(o, on)
            T("%s %s %s" % (vn, on, an), lambda: op(v, a)); T("%s %s %s" % (an, on, vn), lambda: op(a, v))
        if vn[:3] not in ("ZZ", "QQ"):
            T("%s @ %s" % (an, vn), lambda: a @ v)
    T(vn + " array", lambda: np.array(v));  T(vn + " add", lambda: np.add(v, int(1)))
for en, e in (("CDF(1, 2)", CDF(1, 2)), ("CDF(3)", CDF(3))):
    for an, a in A.items():
        if an == "0-d":
            continue
        for on in "add sub mul truediv pow eq ne lt".split():
            op = getattr(o, on)
            T("%s %s %s" % (en, on, an), lambda: op(e, a)); T("%s %s %s" % (an, on, en), lambda: op(a, e))
    T(en + " array", lambda: np.array(e)); T(en + " list", lambda: np.array([e, 1r])); T(en + " nested", lambda: np.array([[e], [2]])); T(en + " float", lambda: np.array([CDF(3), e.real()], dtype=float))
    T(en + " complex", lambda: np.array([e], dtype=complex)); T(en + " object", lambda: np.array([e], dtype=object)); T(en + " None", lambda: np.array([e, None]))
    for fn in "sqrt exp sin abs conjugate negative angle isfinite sum mean cumsum iscomplexobj".split():
        T("%s %s" % (fn, en), lambda: getattr(np, fn)(e)); T("%s [%s]" % (fn, en), lambda: getattr(np, fn)([e, 1r]))
    for dt in (complex, float):
        def put(key):
            t = np.zeros(int(2), dtype=dt); t[key] = e; return t
        T("%s into %s" % (en, dt.__name__), lambda: put(int(0)))
T("real vector over CDF", lambda: np.array(vector(CDF, [1, 2]), dtype=float)); T("rows over CDF", lambda: np.array(matrix(CDF, 2, [1, I, 2, 3]).rows()))
K = NumberField(polygen(QQ)^2 - 2, 's')
for B in (ZZ, QQ, RDF, CDF, RR, CC, RealField(100), ComplexField(100), GF(5), GF(4, 'a'), Zmod(6), K, QQbar, AA, SR, ZZ['u']):
    t = PolynomialRing(B, 't').gen()
    for pn, p in (("t^2 + 2", t^2 + 2), ("0", t - t), ("t", t)):
        T("%s over %s" % (pn, B), lambda: np.array(p)); T("[%s, 1] over %s" % (pn, B), lambda: np.shape(np.array([p, p + 1])))
P.<a, b> = RDF[]
T("two variables over RDF", lambda: np.array(a + b))
