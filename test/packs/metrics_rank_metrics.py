# The scores of a model from ranks and probabilities (engine/algo-metrics-rank-metrics): curves, areas, losses and measures
# of rows, against scikit-learn 1.9.1, whose output (`python3` on this file, with the class below) is
# metrics_rank_metrics.expected.
import random
import warnings
from fractions import Fraction

import numpy as np

try:
    from _packs import metrics_rank_metrics as side
except ImportError:
    from sklearn import metrics as M

    class side:  # scikit-learn in the kernel's words
        def curve(kind, y, s, w=None, drop=False):
            if kind == "counts":
                _, fps, _, tps, t = M.confusion_matrix_at_thresholds(y, s, sample_weight=w)
                return fps, tps, t, None
            if kind == "precision_recall":
                p, r, t = M.precision_recall_curve(y, s, sample_weight=w, drop_intermediate=drop)
                return r, p, t, None
            return *(M.roc_curve if kind == "roc" else M.det_curve)(y, s, sample_weight=w, drop_intermediate=drop), None

        def average(measure, y, s, w=None, how="macro", max_fpr=1.0):
            s = np.asarray(s)
            f = M.average_precision_score if measure == "average_precision" else M.roc_auc_score
            more = {"max_fpr": max_fpr} if measure == "partial_auc" else {}
            if y.shape[1] == 1:
                return f(y[:, 0], s[:, 0], sample_weight=w, **more), None, None
            return f(y, s, sample_weight=w, average=how, **more), None, None

        def pairs(y, s, prevalence=False):
            return M.roc_auc_score(y, s, multi_class="ovo", average="weighted" if prevalence else "macro")

        def loss(kind, y, p, w=None, single=False):
            if kind == "log":
                return M.log_loss(y, p, sample_weight=w), M.log_loss(y, p, sample_weight=w, normalize=False), 0
            f = 0.5 if p.ndim == 1 else 1
            with warnings.catch_warnings(record=True) as said:
                warnings.simplefilter("always")
                mean = f * M.brier_score_loss(y, p, sample_weight=w, scale_by_half=False, labels=range(max(2, np.shape(p)[-1])) if np.ndim(p) == 2 else None)
            return mean, mean * (len(y) if w is None else np.sum(w)), sum("not sum to one" in str(x.message) for x in said)

        def rows(kind, right, s, k=None, last=False, weights=None):
            s = np.asarray(s)
            if kind == "top_k":
                return M.top_k_accuracy_score(right, s, k=k, sample_weight=weights, labels=range(s.shape[1])), None
            f = {"dcg": M.dcg_score, "ndcg": M.ndcg_score, "coverage": M.coverage_error, "ranking_loss": M.label_ranking_loss,
                 "ranking_average_precision": M.label_ranking_average_precision_score}[kind]
            return f(right, s, sample_weight=weights, **({} if k is None else {"k": k})), None
    late = None
else:
    import _algos
    import _skltree

    def late():
        """How many calls were refused for memory after their start, near the least bound that admits each."""
        g, refused, ran = np.random.default_rng(3), 0, 0
        n = 60000
        y, s, w, one = g.integers(0, 2, n), g.random(n), g.random(n) + 0.1, np.zeros(n)
        by = lambda a, c: a.reshape(-1, c)
        shapes = [lambda: side.curve("roc", y, s), lambda: side.curve("det", y, one, w), lambda: side.curve("counts", y, s, w),
                  lambda: side.average("roc_auc", by(y, 1), by(s, 1)),
                  lambda: side.average("average_precision", by(y, 5), by(s, 5), w[:n // 5], "micro"),
                  lambda: side.average("roc_auc", by(y, 2), by(s, 2), None, "samples"),
                  lambda: side.pairs(np.arange(n // 1000), by(s, 1000)), lambda: side.loss("log", y, by(np.r_[s, s], 2)),
                  lambda: side.rows("ndcg", by(s, n), by(s, n)), lambda: side.rows("ranking_loss", by(y, n), by(one, n)),
                  lambda: side.rows("top_k", y, by(np.r_[s, s], 2), 1)]
        for f in shapes:
            low, high = 2**20, 2**25
            while high - low > 2**16:
                bound = (low + high) // 2
                # (a call refused at its start gives back what is idle; what later ones left charged is beside the bound)
                _skltree._test_bound(1)
                try:
                    f()
                except MemoryError:
                    pass
                debt, given_up = _algos._state()
                _skltree._test_bound(debt + bound)
                try:
                    f()
                    high, ran = bound, ran + 1
                except MemoryError:
                    low, refused = bound, refused + (_algos._state()[1] > given_up)
                finally:
                    _skltree._test_bound(None)
        assert ran >= len(shapes)
        return refused


def show(*xs):
    out = []
    for x in xs:
        out += [f"{v + 0.0:.9g}" for v in np.atleast_1d(np.asarray(x, dtype=float)).tolist()]
    return " ".join(out)


r = random.Random(7)
for t in range(24):
    n = r.choice([2, 3, 7, 12])
    y = np.array([0, 1] + [int(r.random() < 0.4) for _ in range(n - 2)])
    s = np.array([r.choice([r.uniform(-2, 2), r.randint(0, 3), -0.0]) for _ in range(n)])
    w = [None, np.array([r.randint(1, 3) for _ in range(n)]), np.array([r.random() + 0.01 for _ in range(n)])][t % 3]
    drop = t % 2 == 1 and t % 3 != 2  # (weights that aren't whole: scikit-learn's rounded steps keep some points more)
    for kind in ("counts", "roc", "precision_recall", "det"):
        print(t, kind, *(show(v) for v in side.curve(kind, y, s, w, drop)[:3]), sep=" | ")
    for measure in ("roc_auc", "average_precision", "partial_auc"):
        print(t, measure, show(side.average(measure, y[:, None], s[:, None], w, max_fpr=0.4)[0]))

g = np.random.default_rng(5)
Y, S, w = g.integers(0, 2, (30, 4)), np.round(g.random((30, 4)), 1), g.random(30)
Y[0], Y[1] = 0, 1
for how in ("macro", "weighted", "micro"):
    print(how, *(show(side.average(m, Y, S, x, how, 0.3)[0]) for m in ("roc_auc", "average_precision", "partial_auc") for x in (None, w)))
mixed = (Y.any(1) & ~Y.all(1))
print("samples", show(side.average("roc_auc", Y[mixed], S[mixed], None, "samples")[0], side.average("average_precision", Y, S, w, "samples")[0]))
P = g.random((90, 5)) + 1e-3
P /= P.sum(axis=1)[:, None]
c, v = g.integers(0, 5, 90), g.random(90)
c[:5] = range(5)
print("pairs", show(side.pairs(c, P), side.pairs(c, P, True)))
for kind in ("log", "brier"):
    print(kind, *(show(*side.loss(kind, *a)[:2]) for a in ((c, P), (c, P, v), (c % 2, P[:, 0]), (c % 2, P[:, 0], v))))
print("log at 0 and 1", show(side.loss("log", np.array([0, 1, 1]), np.array([1.0, 0.0, 1.0]))[0]))
# rows that don't add up to 1 (scikit-learn says that there are some, not how many: one here)
for a in (([0, 1], np.array([[.6, .6], [.1, .9]])), ([0, 1], np.array([[.4, .6], [.1, .9]])), ([2, 1, 0], np.array([[.5, .25, .25], [.1, .3, .5], [1, 0, 0]]), np.array([1, 2, .5]))):
    print("brier, rows off", show(*side.loss("brier", *a)))
R = np.round(g.random((30, 4)) * 5)
for kind, right in (("dcg", R), ("ndcg", R), ("coverage", Y), ("ranking_loss", Y), ("ranking_average_precision", Y)):
    print(kind, *(show(side.rows(kind, right, S, k, weights=x)[0]) for k in ((None, 1, 3, 99) if "cg" in kind else (None,)) for x in (None, w)))
print("top_k, the last of tied classes first", *(show(side.rows("top_k", c[:30] % 4, S, k, True, x)[0]) for k in (1, 2, 3) for x in (None, w)))

# weights and relevances far from 1 (the kernel gets them times a power of 2)
y, s = np.array([0, 1, 1, 0, 1]), np.array([0.1, 0.4, 0.35, 0.8, 0.9])
for scale in (1e-290, 1e-80, 1e90, 1e290):
    x = np.array([1.0, 2.5, 0, 3, 1.25]) * scale
    print(scale, *(show(v) for v in side.curve("counts", y, s, x)[:2]), show(side.average("roc_auc", y[:, None], s[:, None], x)[0]),
          show(side.loss("log", y, s, x)[1]), show(side.rows("dcg", x[None], s[None])[0], side.rows("ndcg", x[None], s[None])[0]), sep=" | ")

# the area with whole weights is the fraction rounded once, whatever the order of the points
def exact(y, s, w):
    pairs = [(a * b, 2 if p > q else 1 if p == q else 0) for a, p, i in zip(w, s, y) if i for b, q, j in zip(w, s, y) if not j]
    return float(Fraction(sum(m * k for m, k in pairs), 2 * sum(m for m, _ in pairs)))


right = 0
for _ in range(100):
    n = r.randint(2, 30)
    y, s, w = [0, 1] + [r.randrange(2) for _ in range(n - 2)], [r.randint(0, 9) / 7 for _ in range(n)], [r.randint(1, 9) for _ in range(n)]
    right += late is None or side.average("roc_auc", np.array(y)[:, None], np.array(s)[:, None], w)[0] == exact(y, s, w)
print("areas rounded once:", right)

# whole scores that float64 can't tell apart (thresholds are float64)
for base in (2**53, 2**60, -2**62):
    y, s = [0, 1, 1, 0, 1, 0, 1], [base + v for v in (0, 1, 3, 2, -1, 1, 2)]
    print("whole", *(show(side.average(m, np.array(y)[:, None], [[v] for v in s])[0]) for m in ("roc_auc", "average_precision")),
          *(show(*side.curve(k, y, s)[:3]) for k in ("roc", "precision_recall", "det")),
          *(show(side.rows(k, [y], [s])[0]) for k in ("ndcg", "coverage", "ranking_loss", "ranking_average_precision")), show(side.rows("top_k", [3], [s], 3, True)[0]), sep=" | ")
print("whole and not", show(side.average("roc_auc", np.array([[0], [1], [0]]), np.array([[2**53], [2**53 + 1], [0.5]], dtype=object) if late is not None else np.array([[1], [2], [0]]))[0]))

# what a caller may hand over: read-only, every other element, float32, integers
y, s = np.array([0, 1, 0, 1, 1, 0]), np.array([1.0, 3, 2, 2, 5, 4])
s.setflags(write=False)
for a, b in ((y, s), (np.repeat(y, 2)[::2], np.repeat(s, 2)[::2]), (y.astype(bool), s.astype(np.float32)), (y[::-1][::-1], s.astype(int))):
    print("input", show(*side.curve("roc", a, b)[:3]))
# wrong ones
nan = np.array([1.0, np.nan, 2, 3, 4, 5])
for name, words, f in (("nan", "is NaN", lambda: side.curve("roc", y, nan)), ("lengths", "lengths", lambda: side.curve("roc", y, s[:4])),
                       ("complex", "Complex data", lambda: side.curve("roc", y, s + 0j)),
                       ("weights 0", "positive weight", lambda: side.curve("roc", y, s, np.zeros(6))),
                       ("probability", "between 0 and 1", lambda: side.loss("log", y, s)),
                       ("one class", "one class", lambda: side.curve("det", y * 0, s)), ("k", "k must", lambda: side.rows("ndcg", R, S, 0))):
    try:
        print(name, f())
    except Exception as e:
        print(name, isinstance(e, ValueError) and (late is None or words in str(e)))
print("refused after the start:", late() if late else 0)
