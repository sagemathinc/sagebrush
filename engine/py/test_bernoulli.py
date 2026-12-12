"""Sage's bernoulli(n) in the engine (engine/bigint/src/exact.rs: the
tangent-number table, Brent and Harvey's recurrence) from its crossover, in
the CPython package:

- the same values as Sage 10.10 (engine/py/fixtures/bernoulli_sage.json, a
  black-box run of native Sage: exact strings, or the SHA-256, length and
  denominator of long ones) by both routes: the pure-Python
  Akiyama-Tanigawa loop and the engine; B_1 = -1/2; B_odd = 0 past it and a
  negative n answered as master already answers them (Integer 0, ValueError;
  Sage gives Rational 0 and OverflowError);
- the routes: from the threshold the engine is asked (counted), one below it
  isn't; an odd n never reaches it;
- under a stand-in total for the engine (a 16 GiB joint cgroup with 2.2 MB
  of room past the reserve), a bernoulli whose table can't fit is refused before
  it allocates, as SagebrushMemoryError (a MemoryError), and one inside the
  table already made still answers.

    python engine/py/test_bernoulli.py
"""
import hashlib
import json
import os
import tempfile
import time

import sagebrush
import sagebrush.sage  # noqa: F401  (the Sage layer's names: sage_all, _memguard)
from sagebrush import _engine
import _memguard
import sage_all as S

HERE = os.path.dirname(os.path.abspath(__file__))
ORACLE = json.load(open(os.path.join(HERE, "fixtures", "bernoulli_sage.json")))["values"]

calls = []
_real_call = _engine.call


def _counting(fn, **args):
    calls.append(fn)
    return _real_call(fn, **args)


_engine.call = _counting


def with_threshold(t, f, *args):
    saved = S._ENGINE_BERNOULLI_MIN
    S._ENGINE_BERNOULLI_MIN = t
    try:
        return f(*args)
    finally:
        S._ENGINE_BERNOULLI_MIN = saved


def matches(n, v):
    want, s = ORACLE[str(n)], str(v)
    if isinstance(want, str):
        return s == want
    return (len(s) == want["len"] and hashlib.sha256(s.encode()).hexdigest() == want["sha256"]
            and str(v.denominator()) == want["den"])


def oracle():
    for n in sorted(ORACLE, key=int):
        n = int(n)
        for route, t in (("python", 1 << 62), ("engine", 0)):
            v = with_threshold(t, S.bernoulli, n)
            assert matches(n, v), (route, n, str(v)[:80])
    # (B_1, and the odd zeros and negative n as master already answers them:
    # an Integer 0 and a ValueError; Sage 10.10 gives a Rational 0 and raises
    # OverflowError, differences this PR leaves as they were)
    assert str(S.bernoulli(1)) == "-1/2" and type(S.bernoulli(3)).__name__ == type(S.Integer(0)).__name__
    for t in (1 << 62, 0):
        try:
            with_threshold(t, S.bernoulli, -2)
            raise AssertionError("bernoulli(-2) answered")
        except ValueError:
            pass
    print("oracle: ok (%d values, both routes)" % len(ORACLE))


def routes():
    edge = S._ENGINE_BERNOULLI_MIN
    assert edge == 32, edge                 # (the measured crossover: n = 32 goes to the engine)
    del calls[:]
    S.bernoulli(32)
    assert calls == ["bernoulli"], calls
    for n, engine in [(edge - 2 if edge % 2 == 0 else edge - 1, False), (edge if edge % 2 == 0 else edge + 1, True),
                      (edge + 1 if edge % 2 == 0 else edge, False)]:
        del calls[:]
        S.bernoulli(n)
        assert ("bernoulli" in calls) == engine, (n, calls)
    print("routes: ok")


# The stand-in total: a 16 GiB joint cgroup whose usage file leaves
# STAND_IN_AVAILABLE bytes under it, so that the engine's room past D0's
# reserve (256 MiB + a tenth) is 2,195,660 bytes: the room the old 32 MiB
# total with 1 MB used left (#8036: a cgroup row's working set is its room;
# the share holds this process's own memory, far below 16 GiB / 4 / phi).
STAND_IN = 16 << 30
STAND_IN_AVAILABLE = 300701240


def refusals():
    source = sagebrush._capacity_total
    S.bernoulli(600)                        # (the table this thread already has: past 600)
    with tempfile.TemporaryDirectory() as d:
        usage = os.path.join(d, "memory.current")
        with open(usage, "w") as f:
            f.write("%d\n" % (STAND_IN - STAND_IN_AVAILABLE))
        sagebrush._capacity_total = lambda: (STAND_IN, 0, True, [("cgroup", usage, STAND_IN)])
        time.sleep(0.15)
        try:
            try:
                S.bernoulli(20000)
                raise AssertionError("bernoulli(20000) with 2.2 MB of room: no refusal")
            except _memguard.SagebrushMemoryError as e:
                assert isinstance(e, MemoryError) and e.record["total"] == STAND_IN, e.record
                assert e.record["what"] == "bernoulli", e.record
            assert matches(400, S.bernoulli(400)), "a value inside the table answers with 2.2 MB of room"
        finally:
            sagebrush._capacity_total = source
            time.sleep(0.15)
    print("refusals: ok")


if __name__ == "__main__":
    oracle()
    routes()
    refusals()
