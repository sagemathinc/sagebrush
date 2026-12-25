# numpy._random_more, numpy.random's seldom-used parts, its own chunk in the browser (mod-numpy-random-more,
# web/lib-chunks.mts): neither numpy's import nor the common calls import it; the calls that need it do, and give
# NumPy's values.  Its own process: nothing may have imported it before.
# Run by test/numpy-random-more-lazy.test.ts; each check prints one "ok ..." line.
import sys
import warnings
import numpy as np

M = "numpy._random_more"
assert M not in sys.modules, "imported at numpy's import"
print("ok importing numpy doesn't import numpy._random_more")

g = np.random.default_rng(1)
r = np.random.RandomState(1)
np.random.seed(1)
for o in (g, r, np.random):
    o.normal(size=3), o.uniform(1, 2), o.standard_normal(), o.random(2), o.exponential(2.0), o.poisson(3, 4)
    o.binomial(5, 0.5), o.choice(5, 2, replace=False)
    o.permutation(4), o.shuffle([1, 2, 3])
g.integers(5, size=3), r.randint(5, size=3), r.gamma(2.0), g.spawn(2), g.hypergeometric(5, 5, 3)
r.set_state(r.get_state())
np.random.Generator(np.random.PCG64(3)).random(), np.random.Generator(np.random.MT19937(3)).random()
assert M not in sys.modules, "imported by a common call"
print("ok the common calls don't import it")

s = np.random.PCG64(3).state


def set_state():
    b = np.random.PCG64(0)
    b.state = s
    assert b.state == s


calls = (("multivariate_normal", lambda: np.random.default_rng(1).multivariate_normal([0, 0], [[1, 0], [0, 2]])),
         ("dirichlet", lambda: np.random.default_rng(1).dirichlet([1, 2])),
         ("hypergeometric", lambda: np.random.default_rng(1).hypergeometric([5, 6], 5, 3)),
         ("permuted", lambda: np.random.default_rng(1).permuted([[1, 2], [3, 4]], axis=1)),
         ("PCG64.state", set_state),
         ("Philox", lambda: np.random.Philox(key=[1, 2])))
for name, call in calls:
    sys.modules.pop(M, None)
    vars(np).pop("_random_more", None)
    call()
    assert M in sys.modules, name
print("ok multivariate_normal, dirichlet, hypergeometric of arrays, permuted, a PCG64 state and Philox import it")

# (the warning names the caller's line, as the method's own warning does)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    np.random.default_rng(1).multivariate_normal([0, 0], [[1, 0], [0, -2]])
assert [(x.category, x.filename) for x in w] == [(RuntimeWarning, __file__)], [(x.category, x.filename) for x in w]
print("ok multivariate_normal's warning is at its caller's line")
