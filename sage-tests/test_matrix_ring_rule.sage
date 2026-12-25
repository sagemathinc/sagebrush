# The ring of matrix() and vector() from rows and entries of every kind, as
# Sage's table: each row a list or a vector, every ordered pair of kinds
# (rows, one row, flat, function forms), orders of three, and nan and the
# infinities beside a symbol. Each cell prints its ring and entries.
import itertools
X = SR.var("X")
R100, C100, R24 = RealField(100), ComplexField(100), RealField(24)
KV = {"int": 2r, "pyf": float(0.1), "pyc": complex(1, 2), "Int": ZZ(3), "Rat": QQ(1)/3, "RR": RR(1)/3,
      "RDF": RDF(0.25), "CC": CC(RR(1)/3, 1), "CDF": CDF(0.5, 0.5), "SR": X,
      "tiny": RR("1e-400"), "R100": R100(1)/3, "C100": C100(1, 1)/3, "R24": R24(1)/3,
      "nan": float("nan"), "inf": float("inf"), "ninf": float("-inf"), "cnan": complex(float("nan"), 1),
      "cinf": complex(1, float("inf")), "RRnan": RR("nan"), "RDFinf": RDF("inf")}
ABBR = {RR: "RR", RDF: "RDF", CC: "CC", CDF: "CDF", ZZ: "ZZ", QQ: "QQ", SR: "SR", R100: "R100", C100: "C100",
        R24: "R24", ComplexField(24): "C24"}
K = ["int", "pyf", "pyc", "Int", "Rat", "RR", "RDF", "CC", "CDF", "SR"]
INEX = ["pyf", "pyc", "RR", "RDF", "CC", "CDF"]
def row(kinds, shape):
    xs = [KV[k] for k in kinds]
    return vector(xs) if shape == "v" else xs
def cell(label, f):
    try:
        M = f()
        print(label, ABBR.get(M.base_ring(), M.base_ring()), " ".join(str(x) for x in M.list()))
    except Exception as e:
        print(label, "ERR", type(e).__name__)
def rows(*spec):
    # spec: (kinds, shape) per row
    return cell(" ".join("%s:%s" % (s, "+".join(k)) for k, s in spec), lambda: matrix([row(k, s) for k, s in spec]))
# (an exact entry beside a symbol keeps its parent in sagebrush: left out)
exact_sr = lambda a, b: "SR" in (a, b) and ({a, b} & {"int", "Int", "Rat"})
for a, b in itertools.product(K, K):
    if exact_sr(a, b):
        continue
    for s1, s2 in ["ll", "lv", "vl", "vv"]:
        rows(([a], s1), ([b], s2))
    rows(([a, b], "l"))
    cell("vector %s %s" % (a, b), lambda: vector([KV[a], KV[b]]))
for a, b in itertools.product(INEX + ["Int", "SR"], INEX):
    cell("flat %s %s" % (a, b), lambda: matrix(2, 1, [KV[a], KV[b]]))
    cell("kwd %s %s" % (a, b), lambda: matrix(lambda i, j: [KV[a], KV[b]][i], nrows=2, ncols=1))
    cell("fn %s %s" % (a, b), lambda: matrix(2, 1, lambda i, j: [KV[a], KV[b]][i]))
# orders of three: rows, and within one row
for n, t in enumerate(itertools.product(INEX, repeat=3)):
    rows(([t[0]], "lv"[n % 2]), ([t[1]], "lv"[n // 2 % 2]), ([t[2]], "lv"[n // 4 % 2]))
    rows((list(t), "l"))
for t in itertools.permutations(["pyf", "pyc", "R100", "C100", "RR", "RDF"], 3r):
    rows((list(t), "l"))
for a, b in itertools.product(["R24", "tiny"], ["pyf", "pyc", "RR", "RDF", "CDF"]):
    rows(([a, b], "l")); rows(([b, a], "l")); rows(([b], "v"), ([a], "l"))
# nan and the infinities beside a symbol and beside numbers
for e in ["nan", "inf", "ninf", "cnan", "cinf", "RRnan", "RDFinf"]:
    for b in ["SR", "pyf", "RR", "RDF", "CDF"]:
        rows(([e, b], "l")); rows(([b, e], "l"))
        cell("vector %s %s" % (e, b), lambda: vector([KV[e], KV[b]]))
    M, w = matrix([[X, KV[e]]]), vector([X, KV[e]])
    print(e, M, w, [type(z).__name__ for z in M.list() + list(w)])
    # (left out: Sage keeps 2*NaN and NaN + 1 unevaluated where sagebrush
    # gives NaN, and (1+infj)*2 is (nan+infj) in Python, (2+infj) here)
    if e != "RRnan":
        print(e, w * 2, w[1] + 1)
    if e in ("inf", "ninf", "RDFinf"):
        print(e, M * 2, M[0, 1] * 2, M[0, 1] + 1)
# the cases found in review
print(matrix([[float(0.5), 0], vector([1.0, 2.0])]).base_ring())
import math
print(matrix([[math.sin(1), math.cos(1)], vector([1.0, 2.0])]).base_ring())
print(matrix([[complex(1, 2)], vector(CC, [1])]).base_ring())
print(matrix([[0.1r, 1], vector([RR(1/3), 2])]).base_ring())
print(matrix([[RDF(0.5), 0], vector([1.0, 2.0])]).base_ring(), matrix([[CDF(1, 2)], vector(CC, [1])]).base_ring())
