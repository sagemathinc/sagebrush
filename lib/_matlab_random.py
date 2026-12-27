"""Random numbers for lib/_matlab.py, loaded at their first use: rand, randn, randi, randperm and rng.  A seed gives the
same numbers each time; those of randn, randi and randperm (lib/_matlab_randnum.py) are not the ones MATLAB gives for it.
"""

import math as _math

import numpy as np

import _matlab as _m
import _matlab_randnum as _num
from _matlab import _bi, _bs, _err, _finish, _isnumlike, _istext, _numel, _scalar, _text, Char, class_


class _Twister:
    """the uniform source of lib/_matlab_randnum.py on a generator of rand's (a RandStream is one itself)"""

    def __init__(self, rs):
        self.rs = rs

    def words(self, n):
        return self.rs.randint(0, 4294967296, size=n, dtype=np.uint32)

    def doubles(self, n):
        return _open(self.rs.random_sample(n))


def _open(u):
    """rand's 53-bit numbers, which can be 0, in the open interval (0, 1): a 0 is taken as 2^-54, half the step"""
    zero = u == 0
    if zero.any():
        u[zero] = 2.0 ** -54
    return u


def _source():
    rs = _m._rng[0]
    return rs if hasattr(rs, "words") else _Twister(rs)


def _randn(n):
    """n standard normals of the global stream, one uniform number each (a RandStream: by its own NormalTransform)"""
    rs = _m._rng[0]
    return rs.normals(n) if hasattr(rs, "normals") else _num.normal(_Twister(rs), n)


@_bs("rand")
def rand_(*args):
    d, cls = _m._rand_class(args, "rand", ("double", "single"))
    # (the samples in double and the class's copy)
    with _m._made(d, _m._cls_bytes(cls), native=8, copies=2):
        n = _m._prod(d)
        v = _m._rng[0].random_sample(n) if n else np.zeros(0)
        return _finish(np.asarray(v, dtype=np.float64).reshape(_m._stored(d)), cls or "double")


@_bs("randn")
def randn_(*args):
    d, cls = _m._rand_class(args, "randn", ("double", "single"))
    # (the uniform numbers, the samples in double and the class's copy)
    with _m._made(d, _m._cls_bytes(cls), native=8, copies=3):
        n = _m._prod(d)
        v = _randn(n) if n else np.zeros(0)
        return _finish(np.asarray(v, dtype=np.float64).reshape(_m._stored(d)), cls or "double")


@_bs("randi")
def randi_(r, *args):
    ra = _m._farr(r).reshape(-1)
    if ra.size not in (1, 2) or not np.all(np.isfinite(ra)) or not np.all(ra == np.floor(ra)):
        raise _err("randi: the range must be an integer imax, or [imin imax] with integers.")
    lo, hi = (1, int(ra[0])) if ra.size == 1 else (int(ra[0]), int(ra[1]))
    if hi < lo:
        raise _err("randi: the range must have imin <= imax (imax >= 1 for randi(imax)).")
    d, cls = _m._rand_class(args, "randi", ("double", "single", "int8", "uint8", "int16", "uint16", "int32", "uint32", "logical")) if args else ((1, 1), None)
    # (the range's integers sampled exactly, in double, then converted to the class, which
    # saturates as the page says: past 2^53, or single's 2^24, they aren't exact)
    top = 2.0 ** 24 if cls == "single" else 2.0 ** 53
    if abs(lo) > top or abs(hi) > top:
        raise _err("randi: the range [%d %d] is past the integers %s holds exactly: not supported in Sagebrush." % (lo, hi, "single" if cls == "single" else "a double"))
    # (the numbers as int64, in double and the class's copy, and the draws')
    with _m._made(d, _m._cls_bytes(cls), native=8, copies=4):
        v = _num.integers(_source(), lo, hi, _m._prod(d))
        return _finish(v.astype(np.float64).reshape(_m._stored(d)), cls or "double")


@_bs("randperm")
def randperm_(n, k=None):
    n = _m._int_arg(n)
    k = n if k is None else _m._int_arg(k)
    if n < 0:
        raise _err("randperm: N must be a nonnegative integer.")
    if not 0 <= k <= n:
        raise _err("randperm: K must be from 0 to N.")
    if n > _num.FLINTMAX:
        raise _err("randperm: N is past 2^53, the integers a double holds exactly: not supported in Sagebrush.")
    with _m._made((1, k), 8, native=8, copies=4):
        return _num.permutation(_source(), n, k).astype(np.float64).reshape((k, 1))


def _rng_generator(g):
    """rng's generator argument: Mersenne Twister only; another is refused, not substituted"""
    t = _text(g).lower() if _istext(g) else None
    if t not in ("twister", "default"):
        raise _err("rng: the generator '%s' is not supported in Sagebrush; 'twister' is." % (_text(g) if _istext(g) else class_(g)))


def _rng_seed_arg(a):
    x = _scalar(a) if not _istext(a) and _numel(a) == 1 else None
    if x is None or x != x or x != _math.floor(x) or not 0 <= x < 4294967296:
        raise _err("rng: the seed must be a nonnegative integer less than 2^32.")
    return int(x)


@_bi("rng")
def rng_n(nargout, *args):
    prev = None
    stream = _m._rng[0] if hasattr(_m._rng[0], "for_rng") else None  # (a RandStream)
    if stream is not None and (args or nargout >= 1):
        stream.for_rng()
    if nargout >= 1:
        # (State: the generator's state as a 625-by-1 uint32 column, as rng's page shows it: Mersenne Twister's
        # 624 words, then its position; MATLAB doesn't document the words' layout, only that rng(s) restores it)
        _n, key, pos = _m._rng[0].get_state()[:3]
        state = np.empty((1, 625), dtype=np.uint32)
        state[0, :624] = key
        state[0, 624] = pos
        prev = _m._struct1({"Type": Char("twister"), "Seed": _m._rng_seed[0], "State": state})
    if len(args) > 2:
        raise _err("rng: too many input arguments.")
    if args:
        a = args[0]
        if type(a) is _m.Struct:
            if len(args) > 1:
                raise _err("rng: a settings structure takes no other argument.")
            d = a.a[0] if len(a.a) == 1 else {}
            key = d.get("State")
            bad = "rng: the settings' State must be a generator state as rng returns it, a 625-by-1 uint32 vector."
            typ = d.get("Type")
            if typ is not None and (not _istext(typ) or _text(typ).lower() != "twister"):
                raise _err("rng: only the 'twister' generator is supported in Sagebrush; these settings are for another.")
            st = None if key is None or _numel(key) != 625 or not _isnumlike(key) or np.iscomplexobj(_m._arr(key)) else np.asarray(_m._arr(key)).reshape(-1)
            if st is None or not (0 <= float(st[624]) <= 624) or np.any(st != np.floor(st)) or np.any(st < 0) or np.any(st > 4294967295):
                raise _err(bad)
            if (int(st[0]) & 0x80000000) == 0 and not np.any(st[1:624]):
                # (the Mersenne Twister's one degenerate state: every bit that matters zero; it would give zeros forever
                # (randn would never return))
                raise _err("rng: the settings' State is the degenerate all-zero state, which no generator can be in.")
            _m._rng[0].set_state(("MT19937", st[:624].astype(np.uint32), int(st[624]), 0, 0.0))
            _m._rng_seed[0] = float(_scalar(d.get("Seed", 0.0)))
            return prev if prev is not None else _m.NOVAL
        if len(args) > 1:
            _rng_generator(args[1])
        if _istext(a):
            s = _text(a).lower()
            if s == "default":
                if len(args) > 1:
                    raise _err("rng: 'default' takes no generator.")
                seed = 0
            elif s == "shuffle":
                import time
                seed = int(time.time() * 1000) % 4294967296
            else:
                # (a generator named alone is rng(0, generator), as rng's page says; only twister)
                _rng_generator(a)
                seed = 0
        else:
            seed = _rng_seed_arg(a)
        if stream is not None:
            stream.replaced()
        _m._rng[0] = np.random.RandomState(seed if seed != 0 else 5489)
        _m._rng_seed[0] = float(seed)
    return prev if prev is not None else _m.NOVAL


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
