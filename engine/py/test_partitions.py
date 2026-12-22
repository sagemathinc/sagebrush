"""Sage's number_of_partitions(n) in the engine from its crossover, in the
CPython package: the coefficients of 1 / prod_(m>=1) (1 - q^m) mod q^(n+1),
from series_euler (Euler's pentagonal product) and one zpoly_divrem of the
reversed polynomials (q^(2n) by rev_n of the product, monic: the quotient,
reversed, is the reciprocal), its constant term p(n):

- the same values as Sage 10.10 (engine/py/fixtures/partitions_sage.json, a
  black-box run of native Sage: exact strings, or the SHA-256 and length of
  long ones) by both routes, the pure-Python loop and the engine; negative n
  refused with Sage's error;
- the routes: from the threshold the engine is asked (both ops counted), one
  below it isn't;
- an engine cap refusal (a ValueError: a size past the ops' fixed caps) falls
  back to the loop with the same value; a memory refusal is raised, not
  retried (SagebrushMemoryError, a MemoryError);
- from n = 350 the Hardy-Ramanujan-Rademacher route (partitions_p): its edges
  (349 the Euler route, 350 partitions_p, past the engine's largest n not
  asked); the same values as the Euler route for 350 <= n < 1200; p(10^5) and
  p(10^6) by their SHA-256 from FLINT (python-flint 0.9.0, a black box); the
  Ramanujan congruences mod 5, 7 and 11 near 10^7; the engine's own result
  returned; its errors raised, never sent to another route.

    python engine/py/test_partitions.py
"""
import hashlib
import json
import os

import sagebrush
import sagebrush.sage  # noqa: F401  (the Sage layer's names: sage_all, _memguard)
from sagebrush import _engine
import _memguard
import _sage_combinat as C

HERE = os.path.dirname(os.path.abspath(__file__))
ORACLE = json.load(open(os.path.join(HERE, "fixtures", "partitions_sage.json")))["values"]

calls = []
_real_call = _engine.call


def _counting(fn, **args):
    calls.append(fn)
    return _real_call(fn, **args)


_engine.call = _counting


def with_threshold(t, f, *args):
    # (t past every n: the loop alone, both engine routes out of reach)
    saved = C._ENGINE_PARTITIONS_MIN, C._ENGINE_HRR_MIN
    C._ENGINE_PARTITIONS_MIN = t
    if t >= 1 << 62:
        C._ENGINE_HRR_MIN = t
    try:
        return f(*args)
    finally:
        C._ENGINE_PARTITIONS_MIN, C._ENGINE_HRR_MIN = saved


def outcome(f, *args):
    try:
        return str(f(*args))
    except Exception as e:  # noqa: BLE001  (the error is part of the result compared)
        return "%s: %s" % (type(e).__name__, e)


def matches(n, s):
    want = ORACLE[str(n)]
    if isinstance(want, str):
        return s == want
    return len(s) == want["len"] and hashlib.sha256(s.encode()).hexdigest() == want["sha256"]


def oracle():
    for n in sorted(ORACLE, key=int):
        n = int(n)
        for route, t in (("python", 1 << 62), ("engine", 0)):
            if route == "python" and n > 2000:
                continue                       # (the loop's n^2 steps: the engine's values are checked)
            s = with_threshold(t, outcome, C.number_of_partitions, n)
            assert matches(n, s), (route, n, s[:80])
    print("oracle: ok (%d values)" % len(ORACLE))


def routes():
    edge = C._ENGINE_PARTITIONS_MIN
    for n, engine in [(edge - 1, False), (edge, True)]:
        del calls[:]
        C.number_of_partitions(n)
        assert (calls == ["series_euler", "zpoly_divrem"]) == engine and (calls == []) != engine, (n, calls)
    print("routes: ok")


def refusals():
    n = C._ENGINE_PARTITIONS_MIN + 10
    want = with_threshold(1 << 62, C.number_of_partitions, n)

    def capped(fn, **args):
        if fn == "zpoly_divrem":
            raise ValueError("zpoly_divrem: past its work cap")
        return _real_call(fn, **args)

    def no_memory(fn, **args):
        if fn == "zpoly_divrem":
            raise _memguard.SagebrushMemoryError("zpoly_divrem: the call's memory reservation was refused", fn, 1 << 40, 1 << 25, None)
        return _real_call(fn, **args)

    _engine.call = capped
    try:
        assert C.number_of_partitions(n) == want, "a cap refusal falls back to the loop"
    finally:
        _engine.call = _counting
    _engine.call = no_memory
    try:
        try:
            C.number_of_partitions(n)
            raise AssertionError("a memory refusal was retried or swallowed")
        except MemoryError:
            pass
    finally:
        _engine.call = _counting
    print("refusals: ok")


def uses_the_engine_result():
    # the public function returns the engine's answer, not the loop's: with the
    # division's quotient stubbed to a constant term of 42 (hex 2a), the engine
    # route answers 42, where the loop would answer p(n)
    n = C._ENGINE_PARTITIONS_MIN + 10

    def stubbed(fn, **args):
        if fn == "zpoly_divrem":
            calls.append(fn)
            return {"q": "2a,1,1", "r": ""}
        return _counting(fn, **args)

    _engine.call = stubbed
    try:
        del calls[:]
        assert C.number_of_partitions(n) == 42, "the engine's result is what number_of_partitions returns"
        assert calls == ["series_euler", "zpoly_divrem"], calls
    finally:
        _engine.call = _counting
    assert C.number_of_partitions(n) == with_threshold(1 << 62, C.number_of_partitions, n)
    print("uses the engine result: ok")


# FLINT's p(10^5) and p(10^6) (python-flint 0.9.0, arith_number_of_partitions,
# black box): the SHA-256 and length of the decimal string
FLINT = {
    10 ** 5: ("4a292da494a2b32e3d5cf970dff0657f23d7e67d8530675af2a906c7f778ce67", 347),
    10 ** 6: ("0221606b29163a15371e08e5df2ded103e5fad0379234ef8394b7ca8dcd7bc83", 1108),
}


def hrr_routes():
    lo, hi = C._ENGINE_HRR_MIN, C._ENGINE_HRR_MAX
    assert (lo, hi) == (350, 50000000000)
    del calls[:]
    C.number_of_partitions(lo - 1)
    assert calls == ["series_euler", "zpoly_divrem"], calls
    del calls[:]
    C.number_of_partitions(lo)
    assert calls == ["partitions_p"], calls
    # past the largest: not asked (the Euler route stubbed to answer at once)
    saved = C._partitions_engine
    C._partitions_engine = lambda n: 7
    try:
        del calls[:]
        assert C.number_of_partitions(hi + 1) == 7 and calls == [], calls
    finally:
        C._partitions_engine = saved
    print("hrr routes: ok")


def hrr_values():
    for n in range(350, 1200, 7):
        assert C.number_of_partitions(n) == C._partitions_engine(n), n
    for n, (h, ln) in FLINT.items():
        s = str(C.number_of_partitions(n))
        assert len(s) == ln and hashlib.sha256(s.encode()).hexdigest() == h, n
    assert type(C.number_of_partitions(10 ** 4)) is type(C._Z(0))
    # Ramanujan: p(5k+4) = 0 mod 5, p(7k+5) = 0 mod 7, p(11k+6) = 0 mod 11
    for n, m in ((10000004, 5), (10000002, 7), (10000007, 11)):
        assert n % m == {5: 4, 7: 5, 11: 6}[m] and C.number_of_partitions(n) % m == 0, (n, m)
    print("hrr values: ok")


def hrr_engine():
    def stubbed(fn, **args):
        calls.append(fn)
        if fn == "partitions_p":
            return "2a"
        return _real_call(fn, **args)

    def no_memory(fn, **args):
        if fn == "partitions_p":
            raise _memguard.SagebrushMemoryError("partitions_p: the call's memory reservation was refused", fn, 1 << 40, 1 << 25, None)
        return _real_call(fn, **args)

    def capped(fn, **args):
        if fn == "partitions_p":
            raise ValueError("partitions_p: refused")
        return _real_call(fn, **args)

    for stub, want in ((stubbed, 42), (no_memory, MemoryError), (capped, ValueError)):
        _engine.call = stub
        try:
            if isinstance(want, int):
                assert C.number_of_partitions(500) == want
            else:
                try:
                    C.number_of_partitions(500)
                    raise AssertionError("an engine error was swallowed: %s" % want.__name__)
                except want:
                    pass
        finally:
            _engine.call = _counting
    print("hrr engine: ok")


if __name__ == "__main__":
    hrr_routes()
    hrr_values()
    hrr_engine()
    oracle()
    routes()
    refusals()
    uses_the_engine_result()
