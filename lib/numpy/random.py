"""numpy.random: NumPy's random streams.

RandomState (and the np.random.seed / rand / randn / randint ... functions)
is MT19937 with NumPy's legacy algorithms, so a seeded program gives the same
numbers as NumPy.  default_rng() is PCG64 seeded by NumPy's SeedSequence:
random(), integers(), uniform(), choice(), permutation() and shuffle() give
NumPy's numbers; normal() and the other Generator distributions are correctly
distributed but not NumPy's stream (NumPy uses ziggurat tables for them).
"""

import math as _math
import operator as _operator
import itertools as _itertools
import numpy as _np
import _nprandom as _r

__all__ = ["seed", "rand", "randn", "random", "random_sample", "ranf", "sample", "randint", "random_integers",
           "uniform", "normal", "standard_normal", "exponential", "standard_exponential", "poisson", "binomial",
           "gamma", "standard_gamma",
           "choice", "shuffle", "permutation", "RandomState", "Generator", "default_rng", "get_state", "set_state"]


def _dim(d):
    # (one dimension of a shape, as NumPy reads it: through __index__, so a NumPy integer is an int; a bool or a
    # float is refused)
    if isinstance(d, (bool, _np.bool_)):
        raise TypeError("an integer is required")
    if isinstance(d, _np.ndarray) and d.ndim:
        raise TypeError("only integer scalar arrays can be converted to a scalar index")
    if isinstance(d, _np.generic) and not isinstance(d, _np.integer):
        raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % type(d).__name__)
    return _nonneg_dim(_operator.index(d))


def _nonneg_dim(n):
    if n < 0:
        raise ValueError("negative dimensions are not allowed")
    if n > 2**63 - 1:
        raise ValueError("Maximum allowed dimension exceeded")
    if float(n) != n:
        # (a shape's lengths are doubles in Sagebrush: refused, never rounded)
        raise NotImplementedError("dimensions beyond 2**53 are not supported yet")
    return n


def _size(size):
    """A draw's size as NumPy's np.empty(size) reads it: an integer (through __index__), else a sequence of them (an
    array too)."""
    if size is None:
        return None
    # (__index__ read once, as NumPy reads it)
    if not isinstance(size, (bool, _np.bool_)) and not (isinstance(size, _np.ndarray) and size.ndim):
        try:
            n = _operator.index(size)
        except TypeError:
            n = None
        if n is not None:
            return [_nonneg_dim(n)]
    if isinstance(size, (tuple, list, range, str, _np.ndarray)):
        return [_dim(d) for d in size]
    raise TypeError(f"expected a sequence of integers or a single integer, got '{size}'")


def _sz(*args):
    return [_dim(d) for d in args] if args else None


def _scalar_or(x):
    return x


def _broadcast_error(shapes):
    # (NumPy's message: the first pair of arguments whose shapes do not broadcast)
    for j in range(len(shapes)):
        for i in range(j):
            try:
                _np.broadcast_shapes(shapes[i], shapes[j])
            except ValueError:
                return ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between "
                                  "arg %d with shape %s and arg %d with shape %s." % (i, shapes[i], j, shapes[j]))
    return ValueError("shape mismatch: objects cannot be broadcast to a single shape")


def _bsize(size, *params):
    """The draw size for array parameters: one draw per element of their
    broadcast shape when size is None; otherwise they must broadcast to size."""
    shapes = [_np.shape(q) for q in params]
    if size is None:
        return _np.broadcast_shapes(*shapes) if any(shapes) else None
    shape = tuple(_size(size))
    if any(shapes) and _np.broadcast_shapes(shape, *shapes) != shape:
        raise ValueError("shape mismatch: objects cannot be broadcast to a single shape")
    return size


def _f(*xs):
    # (NumPy's: all 0-d, each through PyFloat_AsDouble; else each as float64)
    if all(_scalar(x) or _text(x) for x in xs):
        return [_real(x) for x in xs]
    return [_np.asarray(x, float) for x in xs]


def _text(x):
    return x is None or isinstance(x, (str, bytes))


def _real(x):
    if _text(x):
        raise TypeError("must be real number, not " + ("numpy." if isinstance(x, _np.generic) else "") + type(x).__name__)
    return float(x)


def _nonneg(x, name):
    # (NumPy's CONS_NON_NEGATIVE: the sign bit, so -0.0 is refused, NaN passed)
    a = _np.asarray(x, float)
    if _np.any(_np.signbit(a) & ~_np.isnan(a)):
        raise ValueError("%s < 0" % name)


# (NumPy's POISSON_LAM_MAX: np.iinfo('l').max - np.sqrt(np.iinfo('l').max) * 10)
_POISSON_LAM_MAX = float(2**63 - 1) - _math.sqrt(float(2**63 - 1)) * 10


def _poisson(g, lam, size):
    # (NumPy's CONS_POISSON: a scalar's NaN or sign first; an array's size first, which NaN fails too)
    if _text(lam) or not _np.shape(lam):
        lv = _real(lam)
        if not lv >= 0:
            raise ValueError("lam < 0 or lam is NaN")
        if lv > _POISSON_LAM_MAX:
            raise ValueError("lam value too large")
        return _r.poisson(g, lv, _size(_bsize(size, lam)))
    lam = _np.asarray(lam, float)
    if not _np.all(lam <= _POISSON_LAM_MAX):
        raise ValueError("lam value too large")
    if not _np.all(lam >= 0):
        raise ValueError("lam < 0 or lam contains NaNs")
    size = _bsize(size, lam)
    lam = _np.broadcast_to(lam, tuple(_size(size)))
    return _np.array([_r.poisson(g, float(v), None) for v in lam.ravel().tolist()], dtype=_np.int64).reshape(lam.shape)


def _binomial(g, n, p, size, legacy):
    """NumPy's binomial draws (random_binomial: inversion, or BTPE when n min(p, 1 - p) > 30): p converted, then n,
    then p checked, then n"""
    pa = 0.0 if _text(p) else _np.asarray(p, float)
    # (n as NumPy's PyArray_FROM_OTF(n, NPY_INT64), exactly: an array cast safely, else each value through int)
    if isinstance(n, _np.ndarray):
        if not _np.can_cast(n.dtype, _np.int64):
            raise TypeError("Cannot cast array data from %r to dtype('int64') according to the rule 'safe'" % n.dtype)
        ns, nv = n.shape, n.astype(_np.int64).ravel().tolist()
    elif _scalar(n) or _text(n):
        ns, nv = (), [_cint(int(n) if n is None else n)]
    else:
        ns, nv = _int_values(n)
    if any(v > 2**63 - 1 or v < -2**63 for v in nv):
        raise OverflowError("Python int too large to convert to C long")
    if not ns and not _np.ndim(pa):
        p = _real(p)
        if not 0 <= p <= 1:
            raise ValueError("p < 0, p > 1 or p is NaN")
        if nv[0] < 0:
            raise ValueError("n < 0")
        # (n kept as its Python int: exact past 2**53, as NumPy's int64 n, the draws too)
        return _r.binomial(g, nv[0], p, _size(size), legacy)
    pa = _np.asarray(p, float)
    if _np.any(pa < 0) or _np.any(pa > 1) or _np.any(_np.isnan(pa)):
        raise ValueError("p < 0, p > 1 or p contains NaNs")
    if any(v < 0 for v in nv):
        raise ValueError("n < 0")
    shape = tuple(_size(_bsize(size, pa, _np.empty(ns, bool))))  # (NumPy's order: p, then n)
    k = _math.prod(shape)
    return _np.array(_r.binomial_each(g, _bvalues(nv, ns, shape, k), _np.broadcast_to(pa, shape).ravel().tolist(),
                                      legacy), dtype=_np.int64).reshape(shape)


def _scalar(x):
    # (a 0-d bound, seen without making an array of it, which a Python int past 2**53 would refuse)
    return isinstance(x, (int, float, _np.generic)) or (isinstance(x, _np.ndarray) and x.ndim == 0)


def _int_values(x):
    # (a bound's shape and its values as Python ints, truncated, a scalar never made an array)
    if _scalar(x):
        return (), [int(x)]
    a = x if isinstance(x, _np.ndarray) else _np.asarray(x, dtype=object)
    return a.shape, [int(v) for v in a.ravel().tolist()]


def _bshape(ls, hs, shape):
    # (the draw's shape, and the bounds' broadcast with it)
    out = _np.broadcast_shapes(ls, hs) if shape is None else tuple(shape)
    try:
        return out, _np.broadcast_shapes(ls, hs, out)
    except ValueError:
        raise _broadcast_error([ls, hs, out]) from None


def _bvalues(v, s, full, n):
    # (the first n values of shape s broadcast to full, in C order, as NumPy's multi-iterator)
    return [v[i] for i in _r.bidx(list(s), list(full), n)]


def _bits(dt):
    # (the width of NumPy's draws for an integer dtype: bool one bit, else its size)
    return 1 if dt.kind == "b" else 8 * dt.itemsize


def _nonnative(dtype):
    # (a big-endian dtype string: NumPy refuses it, or warns; Sagebrush's dtypes are native)
    return isinstance(dtype, str) and dtype[:1] in (">", "!") and _np.dtype(dtype).itemsize > 1


def _bounds_error(closed, low):
    # (NumPy's format_bounds_error: low = 0, the default, named as high's bound)
    if not _np.any(low):
        return "high < 0" if closed else "high <= 0"
    return "low > high" if closed else "low >= high"


def _rand_int(g, low, high, size, dt, lemire, closed):
    """NumPy's _rand_<type> (_bounded_integers.pyx): integers in [low, high) (closed: [low, high]) of dtype dt, the
    legacy masked method or Lemire's (the Generator's), on NumPy's draws for the dtype's width"""
    shape = _size(size)
    if shape is not None and _math.prod(shape) == 0:
        return _np.empty(tuple(shape), dt)
    bits = _bits(dt)
    lb, ub = (0, 1) if bits == 1 else (int(_np.iinfo(dt).min), int(_np.iinfo(dt).max))
    if _scalar(low) and _scalar(high):
        lo, hi = int(low), int(high)
        if not closed:
            hi -= 1
        if lo < lb:
            raise ValueError("low is out of bounds for %s" % dt.name)
        if hi > ub:
            raise ValueError("high is out of bounds for %s" % dt.name)
        if lo > hi:
            raise ValueError(_bounds_error(closed, lo))
        r = _r.integers(g, lo, hi - lo, shape, bits, lemire, dt.name)
        if shape is None:
            return dt.type(r)
        return r if r.dtype == dt else r.astype(dt)
    # (array bounds, as NumPy's _rand_<type>_broadcast: checked on their values (the 64-bit types' after the cast to
    # integers), cast (floats truncated), then one draw per element of the broadcast in C order, the 8- and 16-bit
    # and bool buffer shared; the range and offset wrap modulo the type's width, as C's unsigned arithmetic, so
    # fractional bounds that truncate to an empty range draw over the whole type)
    if bits == 64:
        # (the 64-bit types: checked as integers, Python's, without int64 arrays, which hold doubles)
        (ls, lv), (hs, hv) = _int_values(low), _int_values(high)
        if any(v < lb for v in lv):
            raise ValueError("low is out of bounds for %s" % dt.name)
        if any(v > (ub if closed else ub + 1) for v in hv):
            raise ValueError("high is out of bounds for %s" % dt.name)
        bs = (_np.zeros(ls, bool) & _np.zeros(hs, bool)).shape
        k = _math.prod(bs)
        if any(a > b if closed else a >= b for a, b in zip(_bvalues(lv, ls, bs, k), _bvalues(hv, hs, bs, k))):
            raise ValueError(_bounds_error(closed, any(lv)))
    else:
        la, ha = _np.asarray(low), _np.asarray(high)
        if _np.any(la < lb):
            raise ValueError("low is out of bounds for %s" % dt.name)
        if _np.any(ha >= ub + 1) if closed else _np.any(ha > ub + 1):
            raise ValueError("high is out of bounds for %s" % dt.name)
        if _np.any(la > ha) if closed else _np.any(la >= ha):
            raise ValueError(_bounds_error(closed, la))
        # (then forced to the next wider type, a NaN as that cast makes it)
        up = "uint8" if bits == 1 else "%sint%d" % ("" if dt.kind == "i" else "u", 2 * bits)
        (ls, lv), (hs, hv) = [(a.shape, a.astype(up).ravel().tolist()) for a in (la, ha)]
    out, full = _bshape(ls, hs, shape)
    k = _math.prod(out)
    lows, highs = _bvalues(lv, ls, full, k), _bvalues(hv, hs, full, k)
    highs = [b - (not closed) for b in highs]
    width = 8 if bits == 1 else bits
    mod = 1 << width
    rngs = [(b - a) % mod for a, b in zip(lows, highs)]
    if bits == 64:
        # (int64 and uint64 arrays hold doubles: a range with an integer no double holds is refused before any draw)
        for a, b, r in zip(lows, highs, rngs):
            if not (b - a == r and -2**53 <= a and b <= 2**53 or r == 0 and int(float(a)) == a):
                raise NotImplementedError("%s values beyond 2**53 are not supported yet" % dt.name)
    vals = _r.integers_each(g, [0] * len(lows), [min(r, 1) for r in rngs] if bits == 1 else rngs, bits, lemire)
    if bits == 1:
        vals = [v if r else a % mod for a, r, v in zip(lows, rngs, vals)]
    else:
        signed = dt.kind == "i"
        vals = [(a + v) % mod for a, v in zip(lows, vals)]
        if signed:
            vals = [v - mod if v >= mod >> 1 else v for v in vals]
    return _np.array([bool(v) for v in vals] if bits == 1 else vals, dtype=dt).reshape(out)


def _gamma(g, shape, scale, size):
    # (NumPy's legacy gamma: shape, then scale, checked; array parameters drawn element by element in C order of
    # their broadcast shape, each scale * standard_gamma(shape))
    shape, scale = _f(shape, scale)
    _nonneg(shape, "shape")
    _nonneg(scale, "scale")
    size = _bsize(size, shape, scale)
    if not _np.shape(shape) and not _np.shape(scale):
        z = _r.legacy_gamma(g, float(shape), _size(size))
        return float(scale) * z
    sh = tuple(_size(size))
    sv = _np.broadcast_to(_np.asarray(shape, float), sh).ravel().tolist()
    cv = _np.broadcast_to(_np.asarray(scale, float), sh).ravel().tolist()
    return _np.array([c * _r.legacy_gamma(g, v, None) for v, c in zip(sv, cv)], dtype=float).reshape(sh)


class RandomState:
    def __init__(self, seed=None):
        self.seed(seed)

    def seed(self, seed=None):
        if seed is None and _cell_seed():
            # (a reactive notebook's cell: from the cell's seed, one stream per
            # request of the run)
            s = _cell_seed()
            s[2][0] += 1
            seed = list(s[1]) + [s[2][0]]
        if seed is None:
            # fresh entropy, as NumPy
            import os
            seed = [int.from_bytes(os.urandom(4), "little") for _ in range(8)]
        self._g = _legacy_seeding(seed)

    def get_state(self, legacy=True):
        key, pos, has_gauss, gauss = _r.get_state(self._g)
        key, pos, has_gauss, gauss = _np.array(key, dtype=_np.uint32), int(pos), int(has_gauss), float(gauss)
        if legacy:
            return ("MT19937", key, pos, has_gauss, gauss)
        return {"bit_generator": "MT19937", "state": {"key": key, "pos": pos}, "has_gauss": has_gauss, "gauss": gauss}

    def set_state(self, state):
        # (NumPy's checks: a dict's keys, a tuple's tag; a 3-tuple leaves no Gaussian cached; the key read element by
        # element, 624 of them)
        if isinstance(state, dict):
            if "bit_generator" not in state or "state" not in state:
                raise ValueError("state dictionary is not valid.")
            if state["bit_generator"] != "MT19937":
                raise ValueError("state must be for a MT19937 PRNG")
            st = state
        else:
            if not isinstance(state, (tuple, list)):
                raise TypeError("state must be a dict or a tuple.")
            if state[0] != "MT19937":
                raise ValueError("set_state can only be used with legacy MT19937 state instances.")
            st = {"state": {"key": state[1], "pos": state[2]}}
            if len(state) > 3:
                st["has_gauss"] = state[3]
                st["gauss"] = state[4]
        # (in NumPy's order: the Gaussian cache set first, then the key element by element (a value outside uint32
        # or not an integer refused, those before it kept), then the position, unchecked, as NumPy 2.5.1)
        gauss = st.get("gauss", 0.0)
        if isinstance(gauss, (str, bytes, complex)) or not isinstance(gauss, (int, float, _np.number)):
            raise TypeError("must be real number, not %s" % type(gauss).__name__)
        _r.set_gauss(self._g, int(st.get("has_gauss", 0)), float(gauss))
        key, words = st["state"]["key"], []
        try:
            for i in range(624):
                v = _cint(key[i])
                if v < 0 or v > 0xFFFFFFFF:
                    raise OverflowError("can't convert negative value to uint32_t" if v < 0 else
                                        "value too large to convert to uint32_t")
                words.append(v)
        finally:
            _r.set_key(self._g, words)
        _r.set_pos(self._g, _cint(st["state"]["pos"]))

    def random_sample(self, size=None):
        return _r.doubles(self._g, _size(size))

    random = ranf = sample = random_sample

    def rand(self, *args):
        return _r.doubles(self._g, _sz(*args))

    def randn(self, *args):
        return _r.legacy_gauss(self._g, _sz(*args))

    def standard_normal(self, size=None):
        return _r.legacy_gauss(self._g, _size(size))

    def normal(self, loc=0.0, scale=1.0, size=None):
        loc, scale = _f(loc, scale)
        _nonneg(scale, "scale")
        size = _bsize(size, loc, scale)
        return loc + scale * _r.legacy_gauss(self._g, _size(size))

    def uniform(self, low=0.0, high=1.0, size=None):
        # (NumPy's: low and high as doubles, high - low finite, low + (high - low) u)
        low, high = _f(low, high)
        rng = high - low
        if not _np.all(_np.isfinite(rng)):
            raise OverflowError("Range exceeds valid bounds")
        size = _bsize(size, low, rng)
        return low + rng * _r.doubles(self._g, _size(size))

    def standard_exponential(self, size=None):
        return _r.legacy_exponential(self._g, _size(size))

    def exponential(self, scale=1.0, size=None):
        scale, = _f(scale)
        _nonneg(scale, "scale")
        size = _bsize(size, scale)
        return scale * _r.legacy_exponential(self._g, _size(size))

    def poisson(self, lam=1.0, size=None):
        return _poisson(self._g, lam, size)

    def binomial(self, n, p, size=None):
        """Draws from the binomial distribution of n trials of probability p, as NumPy's (the same numbers for a
        seed)."""
        return _binomial(self._g, n, p, size, True)

    def standard_gamma(self, shape, size=None):
        return _gamma(self._g, shape, 1.0, size)

    def gamma(self, shape, scale=1.0, size=None):
        return _gamma(self._g, shape, scale, size)

    def randint(self, low, high=None, size=None, dtype=int):
        if high is None:
            low, high = 0, low
        if _nonnative(dtype):
            import warnings
            warnings.warn("Providing a dtype with a non-native byteorder is not supported. If you require "
                          "platform-independent byteorder, call byteswap when required.\nIn future version, providing "
                          "byteorder will raise a ValueError", DeprecationWarning, stacklevel=2)
        dt = _np.dtype(dtype)
        if dt.kind not in "biu":
            raise TypeError("Unsupported dtype %r for randint" % dt)
        r = _rand_int(self._g, low, high, size, dt, False, False)
        # (dtype=int or dtype=bool, the Python types, give a Python scalar, as NumPy's)
        if (dtype is int or dtype is bool) and not isinstance(r, _np.ndarray):
            return dtype(r)
        return r

    def random_integers(self, low, high=None, size=None):
        if high is None:
            low, high = 1, low
        return self.randint(low, high + 1, size)

    def shuffle(self, x):
        # (validated before any draw: read-only refused, an empty array untouched)
        if isinstance(x, _np.ndarray) and not x.flags.writeable:
            raise ValueError("array is read-only")
        n = len(x)
        if isinstance(x, _np.ndarray) and x.size == 0:
            return
        _swaps(x, n, _r.shuffle_order(self._g, n, False))

    def permutation(self, x):
        if isinstance(x, int):
            arr = _np.arange(x)
        else:
            arr = _np.array(x)
        self.shuffle(arr)
        return arr

    def choice(self, a, size=None, replace=True, p=None):
        # (NumPy's RandomState.choice, step by step)
        a = _np.asarray(a)
        if a.ndim == 0:
            try:
                pop_size = _operator.index(a.item())
            except TypeError:
                raise ValueError("a must be 1-dimensional or an integer") from None
            if pop_size <= 0 and _drawn(size):
                raise ValueError("a must be greater than 0 unless no samples are taken")
        elif a.ndim != 1:
            raise ValueError("a must be 1-dimensional")
        else:
            pop_size = a.shape[0]
            if pop_size == 0 and _drawn(size):
                raise ValueError("'a' cannot be empty unless no samples are taken")
        if p is not None:
            p = _check_p(p, pop_size, True)
        shape = size
        size = 1 if shape is None else int(_np.prod(shape))
        if replace:
            if p is not None:
                cdf = p.cumsum()
                cdf /= cdf[-1]
                idx = _np.asarray(cdf.searchsorted(self.random_sample(shape), side="right"))
            else:
                idx = self.randint(0, pop_size, size=shape)
        else:
            if size > pop_size:
                raise ValueError("Cannot take a larger sample than population when 'replace=False'")
            elif size < 0:
                raise ValueError("Negative dimensions are not allowed")
            if p is not None:
                idx = _weighted_noreplace(self.rand, p, size, shape)
            else:
                idx = self.permutation(pop_size)[:size]
                if shape is not None:
                    idx = idx.reshape(_size(shape))
        if shape is None and isinstance(idx, _np.ndarray):
            idx = idx.item(0)
        if a.ndim == 0:
            return idx
        if shape is not None and _np.ndim(idx) == 0:
            res = _np.empty((), dtype=a.dtype)
            res[()] = a[idx]
            return res
        return a[idx]

    def bytes(self, length):
        # (NumPy's: 32-bit words, little-endian, cut to length)
        n = _nwords(length)
        return self.randint(0, 4294967296, size=n, dtype=_np.uint32).astype("<u4").tobytes()[:length]


def _cint(v):
    # (a C integer as Cython converts it: through __int__, a string or None refused)
    if v is None or isinstance(v, (str, bytes, complex)):
        raise TypeError("an integer is required")
    return int(v)


def _nwords(length):
    # (the 32-bit words of bytes(length): (length - 1) / 4 + 1 in C's division, truncating toward zero, so one word
    # for lengths 0, -1 and -2; the bytes are then cut as Python's [:length])
    m = _operator.index(length) - 1
    return (m // 4 if m >= 0 else -(-m // 4)) + 1


def _swaps(x, n, js):
    # (Fisher-Yates: x[i] and x[j] exchanged for i = n - 1 down to 1)
    for i, j in zip(range(n - 1, 0, -1), js):
        if i == j:
            continue
        if isinstance(x, _np.ndarray) and x.ndim > 1:
            tmp = x[j].copy()
            x[j] = x[i]
            x[i] = tmp
        else:
            x[i], x[j] = x[j], x[i]


def _weighted_noreplace(rand, p, size, shape):
    # (NumPy's draw without replacement by weight, the legacy and the Generator's: uniforms for the indices still
    # missing, through the cdf of p with those already found zeroed, keeping each new index's first occurrence, until
    # there are size of them)
    if _np.count_nonzero(p > 0) < size:
        raise ValueError("Fewer non-zero entries in p than size")
    n_uniq = 0
    p = p.copy()
    found = _np.zeros(_size(shape) or (), dtype=_np.int64)
    flat = found.reshape(-1)
    while n_uniq < size:
        x = rand(size - n_uniq)
        if n_uniq > 0:
            p[flat[0:n_uniq]] = 0
        cdf = _np.cumsum(p)
        cdf /= cdf[-1]
        new = cdf.searchsorted(x, side="right")
        _, unique_indices = _np.unique(new, return_index=True)
        unique_indices.sort()
        new = new.take(unique_indices)
        flat[n_uniq:n_uniq + new.size] = new
        n_uniq += new.size
    return flat.reshape(found.shape)


def _legacy_seeding(seed):
    # (NumPy's MT19937._legacy_seeding: an integer (an array squeezed to one, a 0-d array) through __index__, else a
    # non-empty 1-d array of 32-bit values cast safely to int64)
    if hasattr(seed, "squeeze"):
        seed = seed.squeeze()
    idx = None
    if not (isinstance(seed, _np.ndarray) and seed.ndim):
        try:
            idx = _operator.index(seed)
        except TypeError:
            pass
    if idx is not None:
        if idx > 2**32 - 1 or idx < 0:
            raise ValueError("Seed must be between 0 and 2**32 - 1")
        return _r.mt19937(idx)
    obj = _np.asarray(seed)
    if obj.size == 0:
        raise ValueError("Seed must be non-empty")
    if not (obj.dtype.kind in "bi" or obj.dtype.kind == "u" and obj.dtype.itemsize < 8):  # (int64's safe casts)
        raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'"
                        % ("scalar" if obj.ndim == 0 else "array data", obj.dtype))
    obj = obj.astype(_np.int64)
    if obj.ndim != 1:
        raise ValueError("Seed array must be 1-d")
    if _np.any((obj > 2**32 - 1) | (obj < 0)):
        raise ValueError("Seed must be between 0 and 2**32 - 1")
    return _r.mt19937([int(v) for v in obj.tolist()])


def _cell_seed():
    # (the reactive notebook's per-cell seed: src/notebook-session.ts)
    import builtins
    return getattr(builtins, "__pyjs_seed__", None)


# (fresh entropy, as NumPy; in a reactive notebook's cell, from the cell's seed)
_global = RandomState(_cell_seed()[1] if _cell_seed() else None)
seed = _global.seed
get_state = _global.get_state
set_state = _global.set_state
random_sample = _global.random_sample
random = ranf = sample = random_sample
rand = _global.rand
randn = _global.randn
standard_normal = _global.standard_normal
normal = _global.normal
uniform = _global.uniform
exponential = _global.exponential
standard_exponential = _global.standard_exponential
poisson = _global.poisson
binomial = _global.binomial
gamma = _global.gamma
standard_gamma = _global.standard_gamma
randint = _global.randint
random_integers = _global.random_integers
shuffle = _global.shuffle
permutation = _global.permutation
choice = _global.choice


def _check_output(out, dt, size):
    # (NumPy's check_output, before any draw: C- or Fortran-contiguous and writable, then out's dtype, then size)
    if not (isinstance(out, _np.ndarray) and out.flags.writeable and out.flags.aligned
            and (out.flags.c_contiguous or out.flags.f_contiguous)):
        raise ValueError("Supplied output array must be contiguous, writable, aligned, and in machine byte-order.")
    if out.dtype != dt:
        raise TypeError("Supplied output array has the wrong type. Expected %s, got %s" % (dt, out.dtype))
    if size is not None:
        try:
            tup = tuple(size)
        except TypeError:
            tup = (size,)
        if tup != out.shape:
            raise ValueError("size must match out.shape when used together")


def _fill(draw, size, dtype, out, name, f32=None):
    """NumPy's double_fill and float_fill: dtype float64 drawn by draw, float32 by f32 (None: not implemented, its
    stream being NumPy's float ziggurat), out checked first and then filled in its memory order"""
    dt = _np.dtype(dtype)
    if dt != _np.float64 and dt != _np.float32 or _nonnative(dtype):
        raise TypeError("Unsupported dtype %s for %s" % ("dtype('>%s%d')" % (dt.kind, dt.itemsize) if _nonnative(dtype)
                                                          else repr(dt), name))
    if dt == _np.float32:
        if f32 is None:
            raise NotImplementedError("only dtype=float64 is implemented for this distribution")
        draw = f32
    if out is None:
        return draw(_size(size))
    _check_output(out, dt, size)
    r = draw([out.size])
    if out.ndim == 0:
        out[()] = r[0]
    elif out.flags.c_contiguous:
        out[...] = r.reshape(out.shape)
    else:
        out.T[...] = r.reshape(out.shape[::-1])
    return out


def _axis(axis, ndim):
    a = _operator.index(axis)
    if not -ndim <= a < ndim:
        raise _np.exceptions.AxisError(axis, ndim)
    return a % ndim


def _check_p(p, n, legacy):
    # (NumPy's choice checks on p, in its order and with its words (the legacy RandomState's lower case); the sum
    # Kahan's, its tolerance sqrt(eps) of float64 or of p's own floating dtype, the larger)
    atol = _math.sqrt(float(_np.finfo(_np.float64).eps))
    if isinstance(p, _np.ndarray) and _np.issubdtype(p.dtype, _np.floating):
        atol = max(atol, float(_np.sqrt(_np.finfo(p.dtype).eps)))
    d = len(p)
    p = _np.array(p, dtype=float)
    if p.ndim != 1:
        raise ValueError("'p' must be 1-dimensional" if legacy else "p must be 1-dimensional")
    if p.size != n:
        raise ValueError("'a' and 'p' must have same size" if legacy else "a and p must have same size")
    v = p.tolist()
    total, c = (v[0] if d else 0.0), 0.0
    for i in range(1, d):
        y = v[i] - c
        t = total + y
        c = (t - total) - y
        total = t
    if total != total:
        raise ValueError("probabilities contain NaN" if legacy else "Probabilities contain NaN")
    if _np.any(p < 0):
        raise ValueError("probabilities are not non-negative" if legacy else "Probabilities are not non-negative")
    if abs(total - 1.0) > atol:
        raise ValueError("probabilities do not sum to 1" if legacy else
                         "Probabilities do not sum to 1. See Notes section of docstring for more information.")
    return p


def _drawn(size):
    return size is None or _np.prod(size) != 0


def _entropy_words(entropy):
    # (NumPy's SeedSequence(entropy) checks and _coerce_to_uint32_array: each integer's 32-bit words, little-endian,
    # concatenated)
    if not isinstance(entropy, (int, _np.integer, list, tuple, range, _np.ndarray)):
        raise TypeError("SeedSequence expects int or sequence of ints for entropy not {}".format(entropy))
    return _coerce_words(entropy, False)


def _coerce_words(x, inner):
    if isinstance(x, str):
        try:
            x = int(str(x), 16) if x.startswith("0x") else int(str(x), 10)
        except ValueError:
            raise ValueError("unrecognized seed string") from None
    if isinstance(x, _np.bool_):
        raise TypeError("object of type 'numpy.bool' has no len()")
    if isinstance(x, (int, _np.integer)) and not (isinstance(x, _np.ndarray)):
        x = int(x)
        if x < 0:
            raise ValueError("expected non-negative integer")
        words = []
        while True:
            words.append(x & 0xFFFFFFFF)
            x >>= 32
            if not x:
                return words
    if isinstance(x, (float, _np.floating, _np.complexfloating)):
        raise TypeError("seed must be integer")
    if isinstance(x, _np.generic):
        raise TypeError("object of type 'numpy.%s' has no len()" % type(x).__name__)
    if inner:
        raise TypeError("SeedSequence does not accept nested sequences.")
    if isinstance(x, _np.ndarray) and x.ndim == 0:
        raise TypeError("len() of unsized object")
    out = []
    for v in x:
        if isinstance(x, _np.ndarray) and x.dtype == _np.bool_:
            raise TypeError("object of type 'numpy.bool' has no len()")
        out += _coerce_words(v, True)
    return out


class Generator:
    """numpy.random.Generator over PCG64 (see the module docstring for which
    methods reproduce NumPy's stream)."""

    def __init__(self, seed=None):
        if seed is None and _cell_seed():
            # (a reactive notebook's cell: each default_rng() of the run its own
            # stream, from the cell's seed)
            s = _cell_seed()
            s[2][0] += 1
            seed = list(s[1]) + [s[2][0]]
        elif seed is None:
            import os
            seed = int.from_bytes(os.urandom(16), "little")  # 128 bits, as NumPy's SeedSequence
        self._g = _r.pcg64(_entropy_words(seed))

    def __repr__(self):
        return "Generator(PCG64)"

    def random(self, size=None, dtype=_np.float64, out=None):
        return _fill(lambda sh: _r.doubles(self._g, sh), size, dtype, out, "random", lambda sh: _r.floats(self._g, sh))

    def integers(self, low, high=None, size=None, dtype=_np.int64, endpoint=False):
        if high is None:
            low, high = 0, low
        if _nonnative(dtype):
            raise ValueError("Providing a dtype with a non-native byteorder is not supported. If you require "
                             "platform-independent byteorder, call byteswap when required.")
        dt = _np.dtype(dtype)
        if dt.kind not in "biu":
            raise TypeError("Unsupported dtype %r for integers" % dt)
        r = _rand_int(self._g, low, high, size, dt, True, endpoint)
        # (dtype=int or dtype=bool, the Python types, give a Python scalar, as NumPy's)
        if (dtype is int or dtype is bool) and not isinstance(r, _np.ndarray):
            return dtype(r)
        return r

    def uniform(self, low=0.0, high=1.0, size=None):
        # (NumPy's: low and high as doubles, high - low finite and not negative (its sign bit), low + (high - low) u)
        scalar = _scalar(low) and _scalar(high)
        low, high = _f(low, high)
        rng = high - low
        if not _np.all(_np.isfinite(rng)):
            raise OverflowError("high - low range exceeds valid bounds" if scalar else "Range exceeds valid bounds")
        _nonneg(rng, "high - low")
        size = _bsize(size, low, rng)
        return low + rng * _r.doubles(self._g, _size(size))

    def standard_normal(self, size=None, dtype=_np.float64, out=None):
        return _fill(lambda sh: _r.zig_normal(self._g, sh), size, dtype, out, "standard_normal")

    def normal(self, loc=0.0, scale=1.0, size=None):
        loc, scale = _f(loc, scale)
        _nonneg(scale, "scale")
        size = _bsize(size, loc, scale)
        return loc + scale * _r.zig_normal(self._g, _size(size))

    def standard_exponential(self, size=None, dtype=_np.float64, method="zig", out=None):
        # (method "zig" NumPy's ziggurat, any other the inversion -log1p(-u), as NumPy's)
        if method == "zig":
            return _fill(lambda sh: _r.zig_exponential(self._g, sh), size, dtype, out, "standard_exponential")
        return _fill(lambda sh: _r.inv_exponential(self._g, sh), size, dtype, out, "standard_exponential")

    def exponential(self, scale=1.0, size=None):
        scale, = _f(scale)
        _nonneg(scale, "scale")
        size = _bsize(size, scale)
        return scale * _r.zig_exponential(self._g, _size(size))

    def poisson(self, lam=1.0, size=None):
        return _poisson(self._g, lam, size)

    def binomial(self, n, p, size=None):
        """Draws from the binomial distribution of n trials of probability p, as NumPy's (the same numbers for a
        seed: NumPy's algorithm over this generator's stream)."""
        return _binomial(self._g, n, p, size, False)

    def shuffle(self, x, axis=0):
        # (validated before any draw: read-only refused, the axis checked, an empty array untouched)
        n = len(x)
        if isinstance(x, _np.ndarray):
            if not x.flags.writeable:
                raise ValueError("array is read-only")
            axis = _axis(axis, x.ndim)
            if x.size == 0:
                return
            # (along axis: the same swaps on the view with that axis first)
            x = _np.swapaxes(x, 0, axis)
            n = len(x)
        elif axis != 0:
            raise NotImplementedError("Axis argument is only supported on ndarray objects")
        _swaps(x, n, _r.shuffle_order(self._g, n, False))

    def permutation(self, x, axis=0):
        if isinstance(x, (int, _np.integer)):
            arr = _np.arange(x)
            self.shuffle(arr)
            return arr
        arr = _np.array(x)
        ax = _axis(axis, arr.ndim)
        if arr.ndim == 1:
            self.shuffle(arr)
            return arr
        # (NumPy's draws: a shuffled index along axis, then taken)
        idx = _np.arange(arr.shape[ax])
        self.shuffle(idx)
        return arr.take(idx, axis=ax)

    def permuted(self, x, axis=None, out=None):
        x = _np.asarray(x)
        if out is None:
            out = x.copy()
        else:
            if not isinstance(out, _np.ndarray):
                raise TypeError("out must be a numpy array")
            if out.shape != x.shape:
                raise ValueError("out must have the same shape as x")
            if not _np.can_cast(x.dtype, out.dtype, casting="safe"):
                raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'" % (x.dtype, out.dtype))
            out[...] = x
        if axis is None:
            if out.ndim > 1:
                flat = out.ravel()
                self.shuffle(flat)
                out[...] = flat.reshape(out.shape)
            else:
                self.shuffle(out)
            return out
        ax = _axis(axis, out.ndim)
        # each 1-d slice along axis shuffled on its own, the slices in C order (NumPy's nditer over out)
        m = out.transpose([i for i in range(out.ndim) if i != ax] + [ax])
        for i in _itertools.product(*[range(d) for d in m.shape[:-1]]):
            self.shuffle(m[i])
        return out

    def choice(self, a, size=None, replace=True, p=None, axis=0, shuffle=True):
        # (NumPy's Generator.choice, step by step)
        pop = _np.asarray(a)
        # (a 0-d a is an integer population size, as NumPy's)
        whole = pop.ndim == 0
        if whole:
            try:
                n = _operator.index(pop.item())
            except TypeError:
                raise ValueError("a must be a sequence or an integer, not %s" % type(a)) from None
            if n <= 0 and _drawn(size):
                raise ValueError("a must be a positive integer unless no samples are taken")
        else:
            n = pop.shape[axis]
            if n == 0 and _drawn(size):
                raise ValueError("a cannot be empty unless no samples are taken")
        if p is not None:
            p = _check_p(p, n, False)
        k = 1 if size is None else int(_np.prod(_np.asarray(size)))
        if replace:
            if p is not None:
                cdf = _np.cumsum(p)
                cdf /= cdf[-1]
                idx = _np.searchsorted(cdf, self.random(size), side="right")
            else:
                idx = self.integers(0, n, size=size)
        else:
            if k > n:
                raise ValueError("Cannot take a larger sample than population when replace is False")
            elif k < 0:
                raise ValueError("negative dimensions are not allowed")
            if p is not None:
                idx = _weighted_noreplace(lambda m: self.random((m,)), p, k, size)
            else:
                idx = _np.array(_r.choice_noreplace(self._g, n, k, shuffle), dtype=_np.int64)
                idx = idx.reshape(_size(size)) if size is not None else idx[0]
        if whole:
            # (the draws are the population's elements, never made as an array; one draw
            # is a Python int, as NumPy's)
            return int(idx) if size is None else _np.asarray(idx, _np.int64)
        if axis % pop.ndim == 0:
            return pop[idx]
        return pop.take(idx, axis=axis % pop.ndim)

    def bytes(self, length):
        # (NumPy's: 32-bit words, little-endian, cut to length)
        n = _nwords(length)
        return self.integers(0, 4294967296, size=n, dtype=_np.uint32).astype("<u4").tobytes()[:length]


def default_rng(seed=None):
    if isinstance(seed, Generator):
        return seed
    return Generator(seed)


class SeedSequence:
    def __init__(self, entropy=None):
        self.entropy = entropy


def PCG64(seed=None):
    return seed


def MT19937(seed=None):
    return RandomState(seed)
