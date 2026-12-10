"""Sage's and Magma's integer xgcd, gcd and inverse_mod in the engine (its
half-gcd) above their crossovers, in the CPython package:

- the same results as the pure-Python routes, to the last sign: Sage's
  cofactor normalization (lib/sage_all.py _xgcd_int) applied to the engine's
  Euclidean cofactors; every sign of a and b, the special cases (|a| = |b|,
  a or b 0, |a| or |b| = 2g, a large common factor, coprime), at the
  crossover's edge (one bit short of it: the Python route) and from 2^10 to
  2^18 bits; inverse_mod with a negative modulus, a negative a, no inverse;
  Magma's Gcd, Xgcd and Modinv, its errors included;
- the routes: each threshold's sizes reach the engine (counted), one bit
  fewer doesn't;
- under a stand-in total for the engine (a 16 GiB joint cgroup with 2.2 MB
  of room past the reserve), an xgcd, gcd or
  inverse_mod of 2^22-bit operands is refused before it allocates, as
  SagebrushMemoryError (a MemoryError), and a 2^11-bit one still answers;
  with the real total again, the 2^22-bit xgcd answers.

    python engine/py/test_zz_gcd.py
"""
import os
import random
import tempfile
import time

import sagebrush
import sagebrush.sage  # noqa: F401  (the Sage layer's names: sage_all, _memguard)
from sagebrush import _engine
import _memguard
import sage_all as S

calls = []
_real_call = _engine.call


def _counting(fn, **args):
    calls.append(fn)
    return _real_call(fn, **args)


_engine.call = _counting


def python_route(f, *args):
    """f(*args) with both thresholds out of reach: the pure-Python routes."""
    saved = S._ENGINE_XGCD_MIN_BITS, S._ENGINE_GCD_MIN_BITS
    S._ENGINE_XGCD_MIN_BITS = S._ENGINE_GCD_MIN_BITS = 1 << 62
    try:
        return f(*args)
    finally:
        S._ENGINE_XGCD_MIN_BITS, S._ENGINE_GCD_MIN_BITS = saved


def engine_route(f, *args):
    """f(*args) with both thresholds at 1 bit: the engine for every nonzero operand."""
    saved = S._ENGINE_XGCD_MIN_BITS, S._ENGINE_GCD_MIN_BITS
    S._ENGINE_XGCD_MIN_BITS = S._ENGINE_GCD_MIN_BITS = 1
    try:
        return f(*args)
    finally:
        S._ENGINE_XGCD_MIN_BITS, S._ENGINE_GCD_MIN_BITS = saved


def outcome(f, *args):
    try:
        return ("ok", f(*args))
    except Exception as e:  # noqa: BLE001  (the error is part of the result compared)
        return (type(e).__name__, str(e))


def pairs(rng):
    """(a, b) pairs: every sign, the special cases, sizes from small to 2^18 bits."""
    out = [(0, 5), (5, 0), (7, 7), (-7, 7), (7, -7), (6, 3), (3, 6), (-6, 3), (4, 2), (2, 4), (12, 18), (240, 46), (1, 1),
           (0, -5), (-5, 0)]
    for bits in [64, 1000, 1023, 1024, 1025, 2048, 1 << 14, 1 << 16, 1 << 18]:
        for _ in range(3 if bits <= 1 << 14 else 1):
            g = rng.getrandbits(bits // 3) | 1
            a, b = rng.getrandbits(bits) | (1 << (bits - 1)), rng.getrandbits(bits) | 1
            for x, y in [(a, b), (a * g, b * g), (a, 2 * a), (2 * a, a), (a, a), (a, a + 1)]:
                for sa in (1, -1):
                    for sb in (1, -1):
                        out.append((sa * x, sb * y))
    return out


def agreement():
    rng = random.Random(20261208)
    n = 0
    for a, b in pairs(rng):
        for f in (S.xgcd, S.gcd, S.inverse_mod):
            want = outcome(python_route, f, a, b)
            got = outcome(engine_route, f, a, b)
            assert got == want, (f.__name__, a.bit_length(), b.bit_length(), a < 0, b < 0, want, got)
            n += 1
        if a and b:
            g, s, t = S.xgcd(a, b)
            assert g == s * a + t * b and g > 0, (a, b)
    print("agreement: ok (%d comparisons)" % n)


def routes():
    rng = random.Random(7)
    for f, edge in [(S.xgcd, S._ENGINE_XGCD_MIN_BITS), (S.inverse_mod, S._ENGINE_XGCD_MIN_BITS), (S.gcd, S._ENGINE_GCD_MIN_BITS)]:
        for bits, engine in [(edge - 1, False), (edge, True)]:
            a = rng.getrandbits(bits) | (1 << (bits - 1)) | 1
            b = rng.getrandbits(bits + 5) | (1 << (bits + 4)) | 2
            del calls[:]
            outcome(f, a, b)
            assert bool(calls) == engine, (f.__name__, bits, calls)
    print("routes: ok")


def types_and_subclasses():
    # the engine route returns what the Python route returns: an Integer
    # inverse for Integer operands (Integer.__pow__ wraps), an int for ints;
    # and an int subclass's own __abs__ or __int__ is never called by the
    # routing (the Python route's math.gcd reads the values themselves)
    a, m = S.Integer(2) ** 600 + 1, S.Integer(2) ** 601 + 1
    for f in (S.inverse_mod,):
        want, got = python_route(f, a, m), engine_route(f, a, m)
        assert type(got) is type(want) and got == want, (type(got), type(want))
    assert S.inverse_mod(a, m).nbits() == python_route(S.inverse_mod, a, m).nbits()
    assert type(S.inverse_mod(int(a), int(m))) is int

    class Odd(int):
        def __abs__(self):
            raise AssertionError("the routing called __abs__")

        def __int__(self):
            raise AssertionError("the routing called __int__")

    for x, y in [(12, 18), (3 * 2 ** 70000 + 3, 6 * 5 ** 30000)]:
        want = python_route(S.gcd, x, y)
        for route in (python_route, engine_route):
            assert route(S.gcd, Odd(x), Odd(y)) == want, route.__name__
    # a subclass keeps the Python route whole: no hook of its own is called
    # beyond what pow(a, -1, |m|) itself calls (a __pow__ that only answers
    # -1, a modulus whose truth value raises)
    class PowOnly(int):
        def __pow__(self, e, mod=None):
            if e != -1:
                raise RuntimeError("unexpected exponent %r" % (e,))
            return int.__pow__(self, e, mod)

    class NoBool(int):
        def __bool__(self):
            raise RuntimeError("truth value asked")

    a0, m0 = 2 ** 600 + 1, 2 ** 601 + 1
    for route in (python_route, engine_route):
        assert route(S.inverse_mod, PowOnly(a0), m0) == pow(a0, -1, m0)
        assert route(S.inverse_mod, a0, NoBool(m0)) == pow(a0, -1, m0)
    print("types and subclasses: ok")


# The stand-in total: a 16 GiB joint cgroup whose usage file leaves
# STAND_IN_AVAILABLE bytes under it, so that the engine's room past D0's
# reserve (256 MiB + a tenth) is 2,195,660 bytes: the room the old 32 MiB
# total with 1 MB used left (#8036: a cgroup row's working set is its room;
# the share holds this process's own memory, far below 16 GiB / 4 / phi).
STAND_IN = 16 << 30
STAND_IN_AVAILABLE = 300701240


def refusals():
    rng = random.Random(32)
    big = [rng.getrandbits(1 << 22) | (1 << ((1 << 22) - 1)) | 1 for _ in range(2)]
    small = [rng.getrandbits(1 << 11) | (1 << ((1 << 11) - 1)) | 1 for _ in range(2)]
    source = sagebrush._capacity_total
    with tempfile.TemporaryDirectory() as d:
        usage = os.path.join(d, "memory.current")
        with open(usage, "w") as f:
            f.write("%d\n" % (STAND_IN - STAND_IN_AVAILABLE))
        # (the engine's total: STAND_IN, joint, its cgroup row leaving 2.2 MB
        # of room; the ledger asks again when its total is 100 ms old)
        sagebrush._capacity_total = lambda: (STAND_IN, 0, True, [("cgroup", usage, STAND_IN)])
        time.sleep(0.15)
        try:
            for f in (S.xgcd, S.gcd, S.inverse_mod):
                try:
                    f(*big)
                    raise AssertionError("%s of 2^22-bit operands with 2.2 MB of room: no refusal" % f.__name__)
                except _memguard.SagebrushMemoryError as e:
                    assert isinstance(e, MemoryError) and e.record["total"] == STAND_IN, e.record
                    assert e.record["what"] in ("zz_xgcd", "zz_gcd", "zz_invmod"), e.record
            g, s, t = S.xgcd(*small)
            assert g == s * small[0] + t * small[1], "a 2^11-bit xgcd answers with 2.2 MB of room"
        finally:
            sagebrush._capacity_total = source
            time.sleep(0.15)
    g, s, t = S.xgcd(*big)
    assert g == s * big[0] + t * big[1], "the real total: the 2^22-bit xgcd answers"
    print("refusals: ok")


if __name__ == "__main__":
    agreement()
    routes()
    types_and_subclasses()
    refusals()
