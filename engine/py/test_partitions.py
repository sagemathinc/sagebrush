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
  retried (SagebrushMemoryError, a MemoryError).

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
    saved = C._ENGINE_PARTITIONS_MIN
    C._ENGINE_PARTITIONS_MIN = t
    try:
        return f(*args)
    finally:
        C._ENGINE_PARTITIONS_MIN = saved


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


if __name__ == "__main__":
    oracle()
    routes()
    refusals()
    uses_the_engine_result()
