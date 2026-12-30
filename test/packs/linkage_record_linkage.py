# Duplicate and matching records (engine/algo-linkage-record-linkage), and connected_components of a large graph, which uses
# their clusters.  linkage_record_linkage.expected comes from other programs under CPython: the definitions of the pack's
# SPEC.md in fractions and 40 digits, double loops, SciPy 1.18.1 for the graph and the assignment.  The refusals are our own.
import datetime, hashlib, random
import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.sparse import coo_array
from scipy.sparse.csgraph import connected_components
from _packs import linkage_record_linkage as R

r = random.Random(7)


def num(x):
    return [num(y) for y in x] if isinstance(x, (list, tuple, np.ndarray)) else "nan" if x is None or x != x else f"{float(x) + 0.0:.10g}"


def digest(x):
    return len(x), hashlib.sha256(repr(x).encode()).hexdigest()[:12]


# texts.  MARTHA/MARHTA (also in WORDS below) and DIXON/DICKSONX: W. E. Winkler, Advanced methods for record linkage, US Census
# Bureau report RR94/05 (1994), table 2.1.  Washington, Ashcraft, Pfister, Tymczak and Lee: US National Archives, The Soundex
# Indexing System, archives.gov/research/census/soundex.  Both are publications of the US government, in the public domain there.
A = ["".join(r.choice("ABHWé") for _ in range(r.randrange(9))) for _ in range(300)]
B = ["".join(r.choice("ABHWé") for _ in range(r.randrange(9))) for _ in range(300)]
for f in (R.jaro, R.jaro_winkler, R.levenshtein, R.levenshtein_similarity):
    print(f.__name__, num([f("MARTHA", "MARHTA"), f("DIXON", "DICKSONX"), f("", ""), f("", "A")]), digest(num(f(A, B))), num(f("ABBA", ["ABAB", None, "abba"])))
print(num(R.jaro_winkler(A[:9], B[:9], prefix_weight=0.25, max_prefix=1)))
print(R.soundex(["Washington", "Ashcraft", "Pfister", "o'Brien", "Tymczak", "", "12", None, "éa"]), R.soundex("Lee"), digest(R.soundex(A)))
print(type(R.jaro("a", "b")).__name__, type(R.levenshtein("a", "b")).__name__, R.jaro([], []).shape, R.jaro("a", []).shape)
# (longer than the pack's old limit of 10000 characters)
print(R.levenshtein("ab" * 6000, "ba" * 100), num(R.levenshtein_similarity("ab" * 6000, "é")))

# blocking and comparison: one table and two, all passes, all comparisons, missing entries
WORDS = ["ANNA", "ANA", "HANNA", "SMITH", "SMYTH", "MARTHA", "MARHTA", "O'BRIEN", "", "DE LA CRUZ", "LA CRUZ CRUZ", "ÉMILE", "12"]


def table(n):
    some = lambda x: None if r.random() < 0.15 else x
    return {"name": [some(r.choice(WORDS)) for _ in range(n)], "size": [some(r.choice([0.0, -0.0, 1, 1.5, 2.25, 1e300])) for _ in range(n)],
            "born": [some(datetime.date(r.choice([1999, 2000]), r.choice([1, 2, 3, 12]), r.choice([1, 2, 3, 12, 28]))) for _ in range(n)]}


one, two = table(40), table(25)
PLANS = {"full": R.Full(), "exact": R.Exact("name"), "keys": [R.Exact("size", R.Prefix("name", 1)), R.Exact(R.Soundex("name"))],
         "sorted": R.Sorted("born", window=4), "sorted2": [R.Sorted("name", "size", window=3), R.Exact("born")],
         "tokens": R.Tokens("name", max_block=9), "all": [R.Tokens("name", max_block=10**12), R.Exact("name"), R.Sorted("size", window=2)], "none": []}
FIELDS = {"name": R.jaro_winkler_levels(0.7, 0.85, 1), "size": R.numeric_levels(2, 0.5, 0), "born": R.date_levels(366, 40, swapped=True)}
MORE = {"name": R.levenshtein_levels(0.3, 0.6), "size": R.exact_levels(), "born": R.date_levels()}
for other in (None, two):
    for name, plan in PLANS.items():
        i, j = R.pairs(one, other, block=plan)
        print(name, R.count_pairs(one, other, block=plan), digest(list(zip(i.tolist(), j.tolist()))), i.dtype, end=";\n" if name == "none" else "; ")
    for fields in (FIELDS, MORE):
        p = R.compare(one, other, block=PLANS["full"], fields=fields)
        print(p.levels, p.counts.sum(), digest([(v, int(c)) for v, c in zip(p.vectors.tolist(), p.counts.tolist())]), p.vectors[:2].tolist())
        for c, levels in fields.items():
            b = None if other is None else other[c]
            print("  ", c, R.random_agreement(one[c], b), [str(x) for x in R.random_levels(one[c], b, levels=levels)])

# more pairs and more different vectors than go out in one block (32768, 16384)
many = {c: [r.randrange(12) for _ in range(300)] for c in "abcdefgh"}
i, j = R.pairs(many, block=R.Full())
p = R.compare(many, block=R.Full(), fields={c: R.numeric_levels(4, 1, 0) for c in many})
print(len(i), int((i * j % 1009).sum()), len(p.counts), p.counts.sum(), p.counts.max(), p.vectors[::3000].tolist(),
      int(((p.vectors * 5 ** np.arange(8)).sum(axis=1) % 1009 * p.counts * (np.arange(len(p.counts)) % 97)).sum()))

# the model: the start of the run, its end, one from given values with u held, and what it warns of
COUNTS = [40, 3, 9, 14, 700, 60, 21, 95]
VECTORS = [[1, 2, 1], [1, 2, 0], [0, 2, 1], [1, 1, -1], [0, 0, 0], [1, 0, 0], [-1, 1, 0], [0, 0, 1]]
P = ((2, 3, 2), VECTORS, COUNTS)
for options in (dict(max_iter=0), dict(max_iter=3), dict(tol=1e-13, max_iter=10**12), dict(start=R.start_model((2, 3, 2), p=0.2, u=[[0.9, 0.1], [0.8, 0.1, 0.1], [0.7, 0.3]]), fix_u=True, tol=1e-13)):
    f = R.fit(P, **options)
    print(num(f.model.p), num(f.model.m), num(f.model.u), num(f.log_likelihood), f.converged, f.warnings)
print(R.fit(((2, 2), [[1, 1], [0, 0], [1, 0]], [10, 80, 5])).warnings, R.fit(((2, 2, 2), [[1, 1, -1], [0, 0, -1], [1, 0, -1]], [10, 80, 5])).warnings)
model = R.start_model((4, 4, 5), p=0.01)
for other in (None, two):
    for terms in (None, {"name": 0.12}):
        s = R.score(one, other, model=model, block=PLANS["full"], fields=FIELDS, min_weight=1, term_frequency=terms)
        print(digest(list(zip(s.i.tolist(), s.j.tolist(), num(s.weight), num(s.probability)))), num(s.weight[:3]), num(s.probability[:3]))
small = R.start_model((2, 3))
v, m, u = R.all_vectors(small)
print(v.tolist(), num(m), num(u), [num(x) for x in R.weights(small, v)], [num(x) for x in R.smoothed(small, 0.5).m])
print([x.tolist() if x.ndim == 2 else num(x) for x in R.shares(P, R.start_model((2, 3, 2)))])
print(num(R.start_model([255]).m[0][-1]), len(R.fit(((2,) * 39, [[1] * 39, [0] * 39], [3, 30])).model.m))

# the rule: split at the borders, sent to review, no review needed
M, U = [0.5, 0.3, 0.15, 0.05, 0.0], [0.0, 0.05, 0.15, 0.3, 0.5]
for mu, lam, split in ((0.1, 0.1, True), (0.1, 0.1, False), (0.3, 0.2, True)):
    d = R.decide(M, U, false_links=mu, missed=lam, randomised=split)
    print([num(x) for x in d.actions], num([d.false_links, d.missed, d.review_matches, d.review_nonmatches, d.upper, d.lower]), d.overlap)

# from pairs to matches
g = np.random.default_rng(3)
weight = np.round(g.uniform(-3, 9, (60, 70)), 2)
i, j = (x.ravel() for x in np.indices(weight.shape))
a = R.one_to_one(i, j, weight.ravel())
rows = linear_sum_assignment(np.maximum(weight, 0), maximize=True)
print(num(a.total), num(np.maximum(weight, 0)[rows].sum()), a.gap_bound < 1e-9, len(set(a.i.tolist())) == len(a.i) == len(set(a.j.tolist())),
      abs(sum(a.left_duals.values()) + sum(a.right_duals.values()) - a.total) < 1e-9)
i, j, w = [0, 0, 1, 2, 3], [1, 2, 2, 3, 4], [2.0, 3.0, 2.5, 3.0, -1.0]
print([x.tolist() for x in R.greedy(i, j, w)], [x.tolist() for x in R.greedy(i, j, w, threshold=-2, one_table=False)])
for c in (R.clusters(i, j, w, 6), R.clusters(i, j, w, 5, 6, threshold=2.5)):
    print(c.left.tolist(), None if c.right is None else c.right.tolist(), c.sizes.tolist(), c.not_one_to_one)
truth = [0, 2, 0], [2, 3, 5]
print(num(R.evaluate(i, j, w, truth, threshold=2.5)), num(R.evaluate([], [], [], ([], []))))
s, best = R.sweep(i, j, w, truth)
print([num(x) for x in s], best, R.sweep([], [], [], truth)[1], num(R.blocking_stats(i, j, 6, truth=truth)), num(R.blocking_stats([], [], 0, 4, truth=([], []))))

# a large graph: SciPy's labels, and both calls go to the kernel
n, asked, components = 61000, [], getattr(R, "components", None)
R.components = lambda *a: asked.append(1) or components(*a)
i, j = g.integers(0, n, n), g.integers(0, n, n)
graph = coo_array((g.integers(0, 3, n).astype(float), (i, j)), shape=(n, n)).tocsr()
k, labels = connected_components(graph, directed=False)
print(type(k).__name__, k, labels.dtype, labels[:8].tolist(), int((labels.astype(np.int64) * (np.arange(n) % 97)).sum()), connected_components(graph, return_labels=False) == k)
print("asked", len(asked))

# other kinds of input: arrays that are read-only, reversed, float32; one row, none; NaN
x = np.array([1, 2, 2, np.nan, 5], dtype=np.float32)
x.setflags(write=False)
y = np.array([5, 0, 2, 0, 2, 0, 1, 0, 1, 0])[::2]
print([x.tolist() for x in R.pairs({"k": x}, {"k": y}, block=R.Exact("k"))], [x.tolist() for x in R.pairs({"k": x[::-1]}, block=R.Exact("k"))],
      [x.tolist() for x in R.pairs({"k": ["a"]}, block=R.Full())], R.count_pairs({"k": []}, {"k": ["a"]}, block=R.Full()), R.count_pairs({}, block=[]),
      R.count_pairs({"k": [None, None]}, {"k": [1, 2]}, block=R.Exact("k")), R.compare({"k": []}, block=R.Full(), fields={"k": R.exact_levels()}).vectors.shape)


# refusals
def no(f):
    try:
        print("no refusal", f())
    except Exception as e:
        print(type(e).__name__, e)


T = {"t": ["a", "b"], "x": [1, 2]}
E = {"t": R.exact_levels()}
for f in (lambda: R.pairs({"a": [1], "b": [1, 2]}, block=R.Full()), lambda: R.pairs([1], block=R.Full()), lambda: R.pairs(T, block=R.Exact("z")), lambda: R.pairs(T, block="t"),
          lambda: R.pairs(T, block=R.Exact()), lambda: R.pairs(T, block=R.Sorted("t", window=1)), lambda: R.pairs(T, block=R.Sorted("t", window=2.5)), lambda: R.pairs(T, block=R.Exact(R.Soundex("x"))),
          lambda: R.pairs(T, block=R.Exact(R.Prefix("t", 0))), lambda: R.pairs(T, block=R.Tokens("x", max_block=3)), lambda: R.pairs(T, {"t": [1], "x": [1]}, block=R.Exact("t")),
          lambda: R.pairs({"k": [2**53 + 1, 2**53]}, block=R.Exact("k")), lambda: R.pairs({"k": np.array([2**53 + 2])}, block=R.Exact("k")), lambda: R.pairs({"k": ["a", 1]}, block=R.Exact("k")), lambda: R.pairs({"k": ["\ud800"]}, block=R.Exact("k")),
          lambda: R.compare(T, block=R.Full(), fields={}), lambda: R.compare(T, block=R.Full(), fields={"x": R.jaro_winkler_levels(0.5)}), lambda: R.compare(T, block=R.Full(), fields={"t": R.levenshtein_levels(0.5, 0.4)}),
          lambda: R.compare(T, block=R.Full(), fields={"t": R.levenshtein_levels()}), lambda: R.compare(T, block=R.Full(), fields={"t": R.jaro_winkler_levels(0.5, max_prefix=5)}), lambda: R.compare(T, block=R.Full(), fields={"t": R.jaro_winkler_levels(0.5, prefix_weight=0.3)}),
          lambda: R.compare({"t": T["t"]}, block=R.Full(), fields={"t": R.levenshtein_levels(*[k / 256 for k in range(1, 256)])}),
          lambda: R.score(T, model=R.start_model([3]), block=R.Full(), fields=E), lambda: R.score(T, model=R.Model(0.5, [[0.5, 0.6]], [[0.5, 0.5]]), block=R.Full(), fields=E), lambda: R.score(T, model=R.start_model([2]), block=R.Full(), fields=E, min_weight=float("nan")),
          lambda: R.score(T, model=R.start_model([2]), block=R.Full(), fields={"x": R.exact_levels()}, term_frequency={"x": 0}), lambda: R.score(T, model=R.Model(0.5, [[0, 1]], [[0, 1]]), block=R.Full(), fields=E).weight.tolist(),
          lambda: R.weights(R.Model(0.5, [[0, 1], [1, 0]], [[1, 0], [0, 1]]), [[0, 0]]), lambda: R.fit(((2, 2), [[1, 1]], [0])), lambda: R.fit(((2, 2), [[1, 1], [1, 1]], [1, 2])), lambda: R.fit(((2, 2), [[1, 2]], [1])), lambda: R.fit(((2, 2), [[1, 1]], [-1])),
          lambda: R.fit(((2,) * 40, [[1] * 40], [1])), lambda: R.fit(P, fix_p=True), lambda: R.fit(P, fix_u=[True]), lambda: R.fit(P, tol=float("nan")), lambda: R.fit(P, start=small), lambda: R.fit(P, max_iter=2.5), lambda: R.fit(P, max_iter=-1),
          lambda: R.decide([1], [1], false_links=1.5, missed=0), lambda: R.decide([1, 0], [1], false_links=0, missed=0), lambda: R.decide([0], [1], false_links=0, missed=0),
          lambda: R.one_to_one([0, 0], [1, 1], [1, 2]), lambda: R.one_to_one([0], [1], [np.inf]), lambda: R.one_to_one([0], [1], [np.nan]), lambda: R.one_to_one([0], [1, 2], [1]), lambda: R.one_to_one([-1], [1], [1]), lambda: R.one_to_one([0.5], [1], [1]),
          lambda: R.greedy([1], [0], [1.0]), lambda: R.clusters([0], [5], [1.0], 3), lambda: R.evaluate([0], [1], [1], ([0, 0], [1, 1])), lambda: R.jaro(["a"], ["b", "c"]), lambda: R.jaro(1, "a"), lambda: R.jaro([1], "a")):
    no(f)

# dates are whole days: midnight is one, any other time of day is refused, in a column of any kind that holds dates
day, dawn, night = datetime.date(2024, 5, 1), datetime.datetime(2024, 5, 1), datetime.datetime(2024, 5, 1, 20, 30)
print(R.random_agreement([day, dawn]), [x.tolist() for x in R.pairs({"d": [day, None, dawn]}, block=R.Exact("d"))])
for f in (lambda: R.random_agreement([dawn, night]), lambda: R.pairs({"seen": [night, night]}, block=R.Exact("seen")), lambda: R.pairs({"d": [day]}, {"d": [datetime.datetime(2024, 5, 1, 0, 0, 0, 1)]}, block=R.Exact("d")),
          lambda: R.compare({"d": [dawn, night]}, block=R.Full(), fields={"d": R.date_levels(1)})):
    no(f)

# scipy.sparse.csgraph.connected_components without its kernel (no connection, say): the same, only slower
from scipy.sparse import csr_matrix
def gone(*_):
    raise RuntimeError("no kernel")
large, there = csr_matrix((120000, 120000)), R.components
for R.components in (there, gone):
    print("components", connected_components(large, return_labels=False), connected_components(large)[1].tolist() == list(range(120000)))
R.components = there
