"""Combinations(L, k).cardinality() and Permutations(L, k).cardinality() of a
multiset L in the engine from their crossovers, in the CPython package: the
coefficient of x^k in prod_c (1 + x + ... + x^c), or k! times that of
prod_c (sum_{j <= c} x^j / j!), from one series_pow per distinct multiplicity
and series_mul joining them (lib/_sage_combinat.py _counts_engine):

- the same values as Sage 10.10 (engine/py/fixtures/multiset_counts_sage.json,
  a black-box run of native Sage; a case Sage couldn't count within its
  limits has no value there and is checked against the loop) by both routes,
  the quadratic loops and the engine, with Sage's Integer type;
- the crossovers pinned (k = 100 for choices, 28 for arrangements): from the
  threshold the engine is asked, one below it isn't;
- the public functions return the engine's own result (a stubbed series
  answers, not the loop);
- the real engine answers: _counts_engine itself (not None) gives every Sage
  value and the loop's value on the random cases, so a broken request that
  makes every call refuse and fall back fails here;
- a request past the series ops' fixed limits (2^24 bytes, 2^17 terms, 4096
  bits a coefficient) is never built: such an input goes to the loop before
  any engine call (the arrangements of 4000 out of 4001 equal elements would
  build 22 MB of numerators top!/j!); the last top with top! in 4096 bits is
  asked, the next isn't;
- an engine cap refusal (a ValueError) falls back to the loop with the same
  value; a memory refusal is raised, not retried (SagebrushMemoryError).

    python engine/py/test_multiset_counts.py
"""
import json
import os
import random

import sagebrush
import sagebrush.sage  # noqa: F401  (the Sage layer's names: sage_all, _memguard)
from sagebrush import _engine
import _memguard
import _sage_combinat as C

HERE = os.path.dirname(os.path.abspath(__file__))
ORACLE = json.load(open(os.path.join(HERE, "fixtures", "multiset_counts_sage.json")))["cases"]

calls = []
_real_call = _engine.call


def _counting(fn, **args):
    calls.append(fn)
    return _real_call(fn, **args)


_engine.call = _counting


def with_thresholds(t, f, *args):
    saved = C._ENGINE_CHOICES_MIN, C._ENGINE_ARRANGEMENTS_MIN
    C._ENGINE_CHOICES_MIN = C._ENGINE_ARRANGEMENTS_MIN = t
    try:
        return f(*args)
    finally:
        C._ENGINE_CHOICES_MIN, C._ENGINE_ARRANGEMENTS_MIN = saved


def multiset(mults):
    return sum(([i] * m for i, m in enumerate(mults)), [])


def card(which, mults, k):
    cls = C.Combinations if which == "comb" else C.Permutations
    return cls(multiset(mults), k).cardinality()


def oracle():
    n = 0
    for case in ORACLE:
        mults, k, which = case["mults"], case["k"], case["which"]
        loop = with_thresholds(1 << 62, card, which, mults, k)
        eng = with_thresholds(0, card, which, mults, k)
        assert type(eng) is type(loop) is type(C._Z(0)), (type(eng), type(loop))
        assert eng == loop, (mults, k, which, eng, loop)
        if case["res"] is not None:
            assert str(eng) == case["res"]["v"], (mults, k, which, eng, case["res"]["v"])
            n += 1
    rng = random.Random(9)
    for _ in range(40):
        mults = [rng.choice([1, 2, 3, 5, 9, 40]) for _ in range(rng.randrange(1, 30))]
        k = rng.randrange(0, sum(mults) + 2)
        for which in ("comb", "perm"):
            assert with_thresholds(0, card, which, mults, k) == with_thresholds(1 << 62, card, which, mults, k), (mults, k, which)
    print("oracle: ok (%d Sage values, all cases and 80 random ones by both routes)" % n)


def engine_answers():
    n = 0
    for case in ORACLE:
        if case["res"] is None:
            continue
        mults, k, which = case["mults"], case["k"], case["which"]
        v = C._counts_engine(mults, k, which == "perm")
        assert v is not None, ("the engine refused", mults, k, which)
        assert str(v) == case["res"]["v"], (mults, k, which, v, case["res"]["v"])
        n += 1
    rng = random.Random(11)
    for _ in range(40):
        mults = [rng.choice([1, 2, 3, 5, 9, 40]) for _ in range(rng.randrange(1, 30))]
        k = rng.randrange(0, sum(mults) + 1)
        for which in ("comb", "perm"):
            v = C._counts_engine(mults, k, which == "perm")
            assert v is not None, ("the engine refused", mults, k, which)
            assert v == with_thresholds(1 << 62, card, which, mults, k), (mults, k, which, v)
    print("engine answers: ok (%d Sage values, 80 random cases)" % n)


def _edge():
    # the largest top with top! within 4096 bits
    from math import factorial
    t = 1
    while factorial(t + 1).bit_length() <= 4096:
        t += 1
    return t


EDGE = _edge()


def past_the_limits():
    def no_series(fn, **args):
        if fn.startswith("series_"):
            raise AssertionError("%s asked past its fixed limits" % fn)
        return _real_call(fn, **args)

    _engine.call = no_series
    try:
        # 4000!/j! for j <= 4000: about 22 MB of numerators
        assert C._counts_engine([4001], 4000, True) is None
        assert C._counts_engine([EDGE + 2], EDGE + 1, True) is None
        # every group's limit is checked before the first request is built:
        # here the smaller group (top = EDGE) is within it and comes first, the
        # larger (top = EDGE + 1) is not, and no series op may be asked at all
        assert C._counts_engine([EDGE + 2, EDGE], EDGE + 1, True) is None
        assert card("perm", [4001], 4000) == 1
        # k + 1 terms past 2^17
        assert C._counts_engine([1 << 17], 1 << 17, False) is None
        assert C._counts_engine([1] * (1 << 17), 1 << 17, True) is None
    finally:
        _engine.call = _counting
    # just inside: the engine is asked and answers
    del calls[:]
    assert C._counts_engine([EDGE + 2], EDGE, True) == 1
    assert C._counts_engine([3] * 400, EDGE, True) == with_thresholds(1 << 62, card, "perm", [3] * 400, EDGE)
    assert "series_pow" in calls
    print("past the limits: ok (top! within 4096 bits up to top = %d)" % EDGE)


def routes():
    assert (C._ENGINE_CHOICES_MIN, C._ENGINE_ARRANGEMENTS_MIN) == (100, 28)
    mults = [3] * 60
    for which, edge in (("comb", 100), ("perm", 28)):
        for k, engine in ((edge - 1, False), (edge, True)):
            del calls[:]
            card(which, mults, k)
            assert ("series_pow" in calls) == engine, (which, k, calls)
    print("routes: ok")


def uses_the_engine_result():
    # with every series answering "42 at x^k" (over 1), the engine route must
    # return 42 (times k! for arrangements is avoided by a k of 0 offset: the
    # stub answers a numerator making the final value 42 exactly)
    from math import factorial
    k = 120

    def stubbed(fn, **args):
        calls.append(fn)
        if fn in ("series_pow", "series_mul"):
            return {"c": ",".join(["0"] * k + ["2a"]), "d": "1"}
        return _counting(fn, **args)

    _engine.call = stubbed
    try:
        assert card("comb", [3] * 60, k) == 42
        assert card("perm", [3] * 60, k) == 42 * factorial(k)
    finally:
        _engine.call = _counting
    print("uses the engine result: ok")


def refusals():
    mults, k = [3] * 60, 120
    want = with_thresholds(1 << 62, card, "comb", mults, k)

    def capped(fn, **args):
        if fn.startswith("series_"):
            raise ValueError("%s: past its cap" % fn)
        return _real_call(fn, **args)

    def no_memory(fn, **args):
        if fn.startswith("series_"):
            raise _memguard.SagebrushMemoryError("refused", fn, 1 << 40, 1 << 25, None)
        return _real_call(fn, **args)

    _engine.call = capped
    try:
        assert card("comb", mults, k) == want, "a cap refusal falls back to the loop"
    finally:
        _engine.call = _counting
    _engine.call = no_memory
    try:
        try:
            card("comb", mults, k)
            raise AssertionError("a memory refusal was retried or swallowed")
        except MemoryError:
            pass
    finally:
        _engine.call = _counting
    print("refusals: ok")


if __name__ == "__main__":
    oracle()
    engine_answers()
    past_the_limits()
    routes()
    uses_the_engine_result()
    refusals()
