"""numpy.random: NumPy's random streams.

RandomState (and the np.random.seed / rand / randn / randint ... functions)
is MT19937 with NumPy's legacy algorithms, so a seeded program gives the same
numbers as NumPy.  default_rng() is PCG64 seeded by NumPy's SeedSequence.
"""

import builtins as _builtins
import math as _math
import operator as _operator
import warnings as _warnings
from collections.abc import Sequence as _Sequence
import numpy as _np
import _numpy as _array_core
import _nprandom as _r

__all__ = ["seed", "rand", "randn", "random", "random_sample", "ranf", "sample", "randint", "random_integers",
           "uniform", "normal", "standard_normal", "exponential", "standard_exponential", "poisson", "binomial",
           "gamma", "standard_gamma",
           "choice", "shuffle", "permutation", "RandomState", "Generator", "default_rng", "get_state", "set_state",
           "bytes"]


_INTP_MAX = 2**63 - 1


def _dim(d):
    # (one dimension of a shape, as NumPy reads it: through __index__, so a NumPy integer is an int; a bool or a
    # float is refused; then past intp refused)
    if isinstance(d, (bool, _np.bool_)):
        raise TypeError("an integer is required")
    return _intp_dim(_operator.index(d))


def _intp_dim(n):
    if n > _INTP_MAX or n < -_INTP_MAX - 1:
        raise ValueError("Maximum allowed dimension exceeded")
    return n


def _nonneg_dim(n):
    if n < 0:
        raise ValueError("negative dimensions are not allowed")
    return n


def _dims(ds):
    # (more than 64 dimensions refused first; then every dimension read and range-checked, in order, before any is
    # refused as negative, as NumPy's shape conversion: (-1, 2**63) is past intp, not negative)
    if len(ds) > 64:
        raise ValueError("maximum supported dimension for an ndarray is currently 64, found %d" % len(ds))
    dims = [_dim(d) for d in ds]
    for n in dims:
        _nonneg_dim(n)
    return dims


def _size(size):
    if size is None:
        return None
    if isinstance(size, (tuple, list)):
        return _dims(size)
    # (a 1-d array is a sequence of its elements, each a NumPy scalar of its dtype, as NumPy reads it)
    if isinstance(size, _np.ndarray) and size.ndim > 0:
        if size.ndim > 1:
            raise TypeError("only integer scalar arrays can be converted to a scalar index")
        if size.dtype.kind in "fc":
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % size.dtype.name)
        return _dims(list(size))
    # (__index__ read once, as NumPy reads it)
    if not isinstance(size, (bool, _np.bool_)):
        try:
            n = _operator.index(size)
        except TypeError:
            n = None
        if n is not None:
            return [_nonneg_dim(_intp_dim(n))]
    raise TypeError(f"expected a sequence of integers or a single integer, got '{size}'")


_NUMBER = (int, float, _np.number, _np.bool_)


def _no_draws(size):
    """Whether size has no elements, as NumPy's integer draws ask first: by the product of its entries, so an entry
    that only has __index__ is refused there ('*' unsupported); a size with no elements is then read as a shape, its
    errors before the bounds', and any other size only after the bounds are checked."""
    if size is None:
        return False
    if isinstance(size, (tuple, list)):
        if all(isinstance(d, _NUMBER) for d in size):
            return any(d == 0 for d in size)
        p = size[0]
        for d in size[1:]:
            p = p * d
        return p == 0
    if isinstance(size, _np.ndarray):
        return size.size > 0 and bool((size == 0).any())
    return isinstance(size, _NUMBER) and size == 0


def _int_bounds(low, high, dt, endpoint):
    # (the bounds checked against the dtype's range, then their order, as NumPy's; the inclusive high returned)
    low, high = int(low), int(high)
    lo_b, hi_b = (0, 1) if dt.kind == "b" else (int(_np.iinfo(dt).min), int(_np.iinfo(dt).max))
    if low < lo_b:
        raise ValueError("low is out of bounds for %s" % dt.name)
    if high > (hi_b if endpoint else hi_b + 1):
        raise ValueError("high is out of bounds for %s" % dt.name)
    hi = high if endpoint else high - 1
    if hi < low:
        raise ValueError("low >= high" if not endpoint else "low > high")
    return low, hi


def _sz(*args):
    return _dims(args) if args else None


def _scalar_or(x):
    return x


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


def _poisson(g, lam, size):
    _nonneg(lam, "lam")
    size = _bsize(size, lam)
    if not _np.shape(lam):
        return _r.poisson(g, lam, _size(size))
    lam = _np.broadcast_to(_np.asarray(lam, float), tuple(_size(size)))
    return _np.array([_r.poisson(g, float(v), None) for v in lam.ravel().tolist()], dtype=_np.int64).reshape(lam.shape)


def _binomial(g, n, p, size, legacy):
    """NumPy's binomial draws (random_binomial: inversion, or BTPE when n min(p, 1 - p) > 30), n checked first"""
    # (a scalar n kept as its Python int: exact past 2**53, as NumPy's int64 n, the draws too)
    scalar = isinstance(n, int) or not _np.shape(n)
    if scalar:
        n = int(n)
        if n > 2**63 - 1 or n < -2**63:
            raise OverflowError("Python int too large to convert to C long")
        if n < 0:
            raise ValueError("n < 0")
    elif _np.any(_np.asarray(n) < 0):
        raise ValueError("n < 0")
    pa = _np.asarray(p, float)
    if _np.any(pa < 0) or _np.any(pa > 1) or _np.any(_np.isnan(pa)):
        raise ValueError("p < 0, p > 1 or p is NaN")
    size = _bsize(size, p, 0 if scalar else n)  # (NumPy's order: p, then n)
    if scalar and not _np.shape(p):
        if size is None or n < 2**53:
            return _r.binomial(g, n, float(p), _size(size), legacy)
        # (n past 2**53 with a size: drawn one by one, each exactly, kept only where an int64 array holds it
        # (they are doubles), else refused, never rounded)
        shape = tuple(_size(size))
        return _np.array([_r.binomial(g, n, float(p), None, legacy) for _ in range(_math.prod(shape))],
                         dtype=_np.int64).reshape(shape)
    shape = tuple(_size(size))
    nb = _np.broadcast_to(_np.asarray(n).astype(_np.int64), shape).ravel().tolist()
    pb = _np.broadcast_to(pa, shape).ravel().tolist()
    return _np.array([_r.binomial(g, int(a), float(b), None, legacy) for a, b in zip(nb, pb)],
                     dtype=_np.int64).reshape(shape)


def _gamma(g, shape, scale, size):
    # (NumPy's legacy gamma: shape, then scale, checked; array parameters drawn element by element in C order of
    # their broadcast shape, each scale * standard_gamma(shape))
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
        if isinstance(seed, (list, tuple, _np.ndarray)):
            self._g = _r.mt19937([int(s) for s in _np.asarray(seed).ravel().tolist()])
        else:
            s = int(seed)
            if s < 0 or s > 0xFFFFFFFF:
                raise ValueError("Seed must be between 0 and 2**32 - 1")
            self._g = _r.mt19937(s)

    def get_state(self, legacy=True):
        # (legacy: NumPy's 5-tuple; otherwise, as for any false legacy, the MT19937 bit generator's state dict)
        key, pos, has_gauss, gauss = _r.get_state(self._g)
        key, gauss = _np.array(key, dtype=_np.uint32), float(gauss)  # (the kernel's gauss 0 is a float, as NumPy's)
        if not legacy:
            return {"bit_generator": "MT19937", "state": {"key": key, "pos": pos},
                    "has_gauss": has_gauss, "gauss": gauss}
        return ("MT19937", key, pos, has_gauss, gauss)

    def set_state(self, state):
        # (NumPy's three forms: get_state(legacy=False)'s dict, its has_gauss and gauss 0 when absent; the legacy
        # tuple; and the tuple's first three items, with no cached gaussian)
        if isinstance(state, dict):
            if "bit_generator" not in state or "state" not in state:
                raise ValueError("state dictionary is not valid.")
            if state["bit_generator"] != "MT19937":
                raise ValueError("state must be for a MT19937 PRNG")
            key, pos = state["state"]["key"], state["state"]["pos"]
            has_gauss, gauss = state.get("has_gauss", 0), state.get("gauss", 0.0)
        elif isinstance(state, (tuple, list)):
            if state[0] != "MT19937":
                raise ValueError("set_state can only be used with legacy MT19937 state instances.")
            key, pos = state[1], state[2]
            has_gauss, gauss = (0, 0.0) if len(state) == 3 else (state[3], state[4])
        else:
            raise TypeError("state must be a dict or a tuple.")
        # (NumPy reads the key's first 624 words: a shorter key is refused, never set in part)
        key = _np.asarray(key)
        if key.ndim != 1:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        if len(key) < 624:
            raise IndexError(f"index {len(key)} is out of bounds for axis 0 with size {len(key)}")
        if gauss is None or isinstance(gauss, (str, _builtins.bytes, bytearray)):
            raise TypeError(f"must be real number, not {type(gauss).__name__}")
        _r.set_state(self._g, key[:624].tolist(), _c_int(pos), _c_int(has_gauss), float(gauss))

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
        _nonneg(scale, "scale")
        size = _bsize(size, loc, scale)
        z = _r.legacy_gauss(self._g, _size(size))
        return _np.asarray(loc) + _np.asarray(scale) * z if _size(size) is not None or not isinstance(z, float) else float(loc + scale * z)

    def uniform(self, low=0.0, high=1.0, size=None):
        # (the range checked before the size, as NumPy's; RandomState allows high < low)
        if not _np.all(_np.isfinite(_np.asarray(high, float) - _np.asarray(low, float))):
            raise OverflowError("Range exceeds valid bounds")
        size = _bsize(size, low, high)
        u = _r.doubles(self._g, _size(size))
        return _np.asarray(low) + (_np.asarray(high) - _np.asarray(low)) * u if size is not None else low + (high - low) * u

    def standard_exponential(self, size=None):
        return _r.legacy_exponential(self._g, _size(size))

    def exponential(self, scale=1.0, size=None):
        _nonneg(scale, "scale")
        size = _bsize(size, scale)
        return (_np.asarray(scale) if size is not None else scale) * _r.legacy_exponential(self._g, _size(size))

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
        # (Python ints for the bounds and a non-negative intp size, the default dtype: the draw at once, as below)
        if (dtype is int and type(low) is int and type(high) is int and type(size) is int and -2**63 <= low < high <= 2**63
                and 0 <= size <= _INTP_MAX):
            return _r.bounded(self._g, low, high - 1, [size], False)
        dt = _np.dtype(dtype)
        if dt.kind not in "biu":
            raise TypeError("Unsupported dtype %r for randint" % dt)
        if high is None:
            low, high = 0, low
        # (a size with no elements read first, any other after the bounds, as NumPy's: _no_draws)
        if _no_draws(size):
            return _np.zeros(tuple(_size(size)), dt)
        low, hi = _int_bounds(low, high, dt, False)
        r = _r.bounded(self._g, low, hi, _size(size), False)
        if isinstance(r, _np.ndarray):
            return r if dt == _np.int64 else r.astype(dt)
        return int(r)

    def random_integers(self, low, high=None, size=None):
        if high is None:
            low, high = 1, low
        return self.randint(low, high + 1, size)

    def shuffle(self, x):
        # (a read-only array refused before any draw, in NumPy's words)
        if isinstance(x, _np.ndarray) and not x.flags.writeable:
            raise ValueError("array is read-only")
        n = len(x)
        # (a writable 1-D array: the same swaps, from the same draws, made on its storage at once)
        if type(x) is _np.ndarray and x.ndim == 1 and _r.shuffle_1d(self._g, x, False):
            return
        js = _r.shuffle_order(self._g, n, False)
        for i, j in zip(range(n - 1, 0, -1), js):
            if isinstance(x, _np.ndarray) and x.ndim > 1:
                tmp = x[i].copy()
                x[i] = x[j]
                x[j] = tmp
            else:
                x[i], x[j] = x[j], x[i]

    def permutation(self, x):
        if isinstance(x, int):
            arr = _np.arange(x)
        else:
            arr = _np.array(x)
        self.shuffle(arr)
        return arr

    def choice(self, a, size=None, replace=True, p=None):
        pop = _np.arange(a) if isinstance(a, int) else _np.asarray(a)
        n = len(pop)
        shape = size
        # (draws with replacement from a 1-D real or string array: the indices randint draws, the same stream, gathered
        # at once; the size read once, choice_take never declining such an array)
        if replace and p is None and shape is not None and n > 0 and not isinstance(a, int) and type(pop) is _np.ndarray \
                and pop.ndim == 1 and pop.dtype.kind in "biufU":
            r = _r.choice_take(self._g, pop, _size(shape), False)
            if r is not None:
                return r
        if replace:
            if p is not None:
                p = _check_p(p, n)
                cdf = _np.cumsum(p)
                cdf /= cdf[-1]
                u = self.random_sample(shape)
                idx = _np.searchsorted(cdf, u, side="right")
            else:
                idx = self.randint(0, n, size=shape)
        else:
            _noreplace_shape(shape, "Negative dimensions are not allowed")
            k = 1 if shape is None else int(_np.prod(_np.asarray(shape)))
            if k > n:
                raise ValueError("Cannot take a larger sample than population when 'replace=False'")
            if p is not None:
                # (NumPy's legacy draw: rand() for the indices still missing, through the cdf of p with those
                # already found zeroed, keeping each new index's first occurrence, until there are k)
                p = _check_p(p, n)
                if _np.count_nonzero(p > 0) < k:
                    raise ValueError("Fewer non-zero entries in p than size")
                n_uniq = 0
                p = p.copy()
                found = _np.zeros(k, dtype=_np.int64)
                while n_uniq < k:
                    x = self.rand(k - n_uniq)
                    if n_uniq > 0:
                        p[found[0:n_uniq]] = 0
                    cdf = _np.cumsum(p)
                    cdf /= cdf[-1]
                    new = _np.searchsorted(cdf, x, side="right")
                    _, unique_indices = _np.unique(new, return_index=True)
                    unique_indices.sort()
                    new = new.take(unique_indices)
                    found[n_uniq:n_uniq + new.size] = new
                    n_uniq += new.size
                idx = found
            else:
                idx = self.permutation(n)[:k]
            if shape is not None:
                idx = idx.reshape(shape)
            else:
                idx = idx[0]
        return pop[idx] if not isinstance(a, int) or isinstance(idx, _np.ndarray) else idx

    def bytes(self, length):
        # (as NumPy's: (length - 1) / 4 + 1 whole uint32 draws, the division C's, toward zero, so a length of 0 or
        # -1 still draws one word; their little-endian bytes then cut to length as a Python slice)
        length = _bytes_length(length)
        n = _bytes_words(length)
        words = self.randint(0, 4294967296, size=n, dtype=_np.uint32).tolist()
        return b"".join(int(w).to_bytes(4, "little") for w in words)[:length]


def _bytes_length(length):
    # (bytes' length a C long, as NumPy's signature converts it: an int as it is, anything else through its type's
    # __int__ (a float truncated, a 0-d array's item), never __index__ alone; past a C long, OverflowError)
    if isinstance(length, int):
        # (an int subclass by its value, as C's PyLong_AsLong reads it, not its overridden __int__)
        n = int.__int__(length)
    elif isinstance(length, _np.ndarray) and length.ndim != 0:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    else:
        f = getattr(type(length), "__int__", None)
        if f is None:
            raise TypeError("an integer is required")
        n = f(length)
        if not isinstance(n, int):
            raise TypeError("__int__ returned non-int (type %s)" % type(n).__name__)
        n = int(n)
    if not -2 ** 63 <= n < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    return n


def _bytes_words(length):
    # (the count of uint32 words, (length - 1) / 4 + 1 in C's long arithmetic: length - 1 wraps at -2**63, and a
    # count past the largest array is refused before anything is drawn, as NumPy 2.5.1's)
    q = length - 1
    if q < -2 ** 63:
        q += 2 ** 64
    n = (q // 4 if q >= 0 else -((-q) // 4)) + 1
    if 4 * n >= 2 ** 63:
        raise ValueError("array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.")
    return n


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
# (numpy.random.bytes: from here on, this module's bytes is that function, not the builtin type; code in this file
# that means the type writes _builtins.bytes, as test/random-shadowed-builtins.test.ts checks)
bytes = _global.bytes


def _mtrand_module():
    # (numpy.random.mtrand, NumPy's legacy module: its RandomState is numpy.random's, and its _rand is the global
    # RandomState behind numpy.random's legacy functions, which libraries draw from when given no seed, e.g.
    # networkx's create_random_state; registered in sys.modules so that `import numpy.random.mtrand` finds it too)
    import sys
    import types
    m = types.ModuleType("numpy.random.mtrand")
    m.__package__ = "numpy.random"
    m.RandomState = RandomState
    m._rand = _global
    for name in ("seed", "get_state", "set_state", "random_sample", "random", "ranf", "sample", "rand", "randn", "bytes",
                 "standard_normal", "normal", "uniform", "exponential", "standard_exponential", "poisson", "binomial",
                 "gamma", "standard_gamma", "randint", "random_integers", "shuffle", "permutation", "choice"):
        setattr(m, name, globals()[name])
    sys.modules["numpy.random.mtrand"] = m
    return m


mtrand = _mtrand_module()


def _noreplace_shape(size, negative):
    # (a draw without replacement's shape checked before its sample is compared with the population, as NumPy's: a
    # negative dimension refused first, then one past intp)
    if isinstance(size, (tuple, list)):
        dims = [_operator.index(d) for d in size]
        if any(d < 0 for d in dims):
            raise ValueError(negative)
        for d in dims:
            _intp_dim(d)


def _osize(size, out):
    """The size of the draw: out's shape when an output array is given."""
    if out is None:
        return size
    if size is not None and tuple(_np.atleast_1d(size)) != out.shape:
        raise ValueError("size must match out.shape when used together")
    return out.shape


def _fill(r, dtype, out):
    # only float64 streams are implemented: a float32 stream draws
    # differently in NumPy, so another dtype is refused, not converted
    if _np.dtype(dtype) != _np.float64:
        raise NotImplementedError("only dtype=float64 is implemented for this distribution")
    if out is None:
        return r
    if out.dtype != _np.float64:
        raise TypeError("Supplied output array has the wrong type. Expected float64, got %s" % out.dtype)
    out[...] = r
    return out


def _axis(axis, ndim):
    a = _operator.index(axis)
    if not -ndim <= a < ndim:
        raise _np.exceptions.AxisError(axis, ndim)
    return a % ndim


def _c_int(x):
    # (a C int argument, as NumPy's set_state reads pos and has_gauss: an integer, or a float truncated)
    try:
        return _operator.index(x)
    except TypeError:
        if isinstance(x, (float, _np.floating)):
            return int(x)
        raise TypeError("an integer is required") from None


def _nonneg(x, name):
    if _np.any(_np.asarray(x) < 0):
        raise ValueError("%s < 0" % name)


def _check_p(p, n):
    p = _np.asarray(p, float)
    if p.ndim != 1 or len(p) != n:
        raise ValueError("'a' and 'p' must have same size")
    if _np.any(p < 0) or not _np.all(_np.isfinite(p)):
        raise ValueError("probabilities are not non-negative")
    if abs(float(p.sum()) - 1.0) > _math.sqrt(_np.finfo(_np.float64).eps):
        raise ValueError("probabilities do not sum to 1")
    return p


def _seed_entropy(seed):
    if seed is None and _cell_seed():
        # Each default_rng() of a reactive cell run gets its own stream.
        s = _cell_seed()
        s[2][0] += 1
        return list(s[1]) + [s[2][0]]
    if seed is None:
        import os
        return int.from_bytes(os.urandom(16), "little")
    return seed.entropy if isinstance(seed, SeedSequence) else seed


class _PCG64:
    """A PCG64 stream that can be shared by multiple Generators."""

    def __init__(self, seed=None):
        seed = _seed_entropy(seed)
        if isinstance(seed, (list, tuple, _np.ndarray)):
            seed = [_operator.index(x) for x in seed]
        else:
            seed = int(seed)
        self._g = _r.pcg64(seed)

    @property
    def state(self):
        state, inc, has_uint32, uinteger = _r.pcg_state(self._g)
        return {"bit_generator": "PCG64", "state": {"state": state, "inc": inc},
                "has_uint32": has_uint32, "uinteger": uinteger}

    @state.setter
    def state(self, value):
        if not isinstance(value, dict):
            raise TypeError("state must be a dict")
        if value.get("bit_generator") != "PCG64":
            raise ValueError("state must be for a PCG64 RNG")
        # (NumPy splits each 128-bit word as v // 2**64 and v % 2**64, each stored in a uint64 array element, in
        # the order state, inc, then has_uint32 and uinteger read as a C int and a uint32_t)
        words = []
        for key in ("state", "inc"):
            v = _word_operand(value["state"][key])
            words += [_u64_word(v // 2**64), _u64_word(v % 2**64)]
        state, inc = words[0] << 64 | words[1], words[2] << 64 | words[3]
        has_uint32, uinteger = value["has_uint32"], value["uinteger"]
        has_uint32 = _c_integer(has_uint32)
        if not -2**63 <= has_uint32 < 2**63:
            raise OverflowError("Python int too large to convert to C long")
        if not -2**31 <= has_uint32 < 2**31:
            raise OverflowError("value too large to convert to int")
        uinteger = _c_integer(uinteger)
        if uinteger < 0:
            raise OverflowError("can't convert negative value to uint32_t")
        if uinteger >= 2**64:
            raise OverflowError("Python int too large to convert to C unsigned long")
        if uinteger >= 2**32:
            raise OverflowError("value too large to convert to uint32_t")
        _r.pcg_set_state(self._g, state, inc, has_uint32, uinteger)


def _word_operand(v):
    # (the operand of NumPy's v // 2**64 and v % 2**64: a NumPy integer can't take 2**64 as an operand, a complex
    # or string can't floor-divide, a 0-d object array divides its element; an object array with dimensions
    # divides each element, and the array result can't be stored in a uint64)
    if isinstance(v, (_np.generic, _np.ndarray)) and _np.asarray(v).dtype.kind in "biu":
        raise OverflowError("Python int too large to convert to C long")
    if isinstance(v, _np.complexfloating):
        raise TypeError(f"unsupported operand type(s) for //: 'numpy.{type(v).__name__}' and 'int'")
    if isinstance(v, _np.ndarray):
        if v.dtype.kind in "cSUV":
            raise TypeError("ufunc 'floor_divide' not supported for the input types, and the inputs could not be "
                            "safely coerced to any supported types according to the casting rule ''safe''")
        if v.dtype.kind == "O":
            if not v.ndim:
                return v[()]
            for x in v.flat:
                x // 2**64
            raise ValueError("setting an array element with a sequence.")
    return v


def _u64_word(h):
    # (a value stored in a uint64 array element: an array with dimensions is a sequence; a NumPy float is cast
    # as C casts it (NaN, infinities and values out of range warn, NaN and values below -2**63 store 2**63, values
    # from 2**64 store 0, negatives wrap); anything else is converted by int() and must lie in [-2**63, 2**64), a
    # negative one then refused)
    if isinstance(h, _np.ndarray):
        if h.ndim:
            raise ValueError("setting an array element with a sequence.")
        h = h[()]
    if isinstance(h, _np.floating):
        x = float(h)
        if x != x or not -2.0**63 <= x < 2.0**64:
            _warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=3)
            return 0 if x >= 2.0**64 else 2**63
        return int(x) % 2**64
    n = int(h)
    if not -2**63 <= n < 2**64:
        raise OverflowError("Python int too large to convert to C long")
    if n < 0:
        raise OverflowError(f"Python integer {n} out of bounds for uint64")
    return n


def _c_integer(v):
    # (Cython's conversion to a C integer: an int as it is (an int subclass's __int__ unused), else the type's
    # __int__ (a float truncated, a NumPy complex warned and its real part taken, a 0-d array its element); str,
    # bytes, bytearray, NumPy strings, None, lists and complex have none)
    if isinstance(v, int):
        return int.__int__(v)
    if isinstance(v, _np.ndarray):
        if v.ndim:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        return _c_integer_of_item(v[()])
    f = getattr(type(v), "__int__", None)
    if isinstance(v, _np.str_) and f == getattr(_np.str_, "__int__", None):
        f = None
    if isinstance(v, _np.complexfloating):
        return _c_integer_of_item(v)
    if f is None:
        raise TypeError("an integer is required")
    return _int(v)


def _c_integer_of_item(x):
    # (int() of a value: a NumPy complex warns and drops its imaginary part)
    if isinstance(x, _np.complexfloating):
        _warnings.warn("Casting complex values to real discards the imaginary part", _np.exceptions.ComplexWarning,
                       stacklevel=4)
        return int(x.real)
    return _int(x)


def _int(x):
    # (CPython's int() of a str or bytes subclass: the subclass's own __int__ first, else its text parsed)
    if isinstance(x, (str, _builtins.bytes)) and not isinstance(x, _np.generic):
        f = getattr(type(x), "__int__", None)
        if f is None:
            return int(str.__str__(x) if isinstance(x, str) else _builtins.bytes(x))
        n = f(x)
        if not isinstance(n, int):
            raise TypeError(f"__int__ returned non-int (type {type(n).__name__})")
        return int.__int__(n)
    return int(x)


def _buffer_array(x):
    # (a bytearray or a memoryview of bytes, as NumPy converts it: a 1-d array of its bytes)
    if isinstance(x, (bytearray, memoryview)) and memoryview(x).format in ("B", "b") and memoryview(x).ndim == 1:
        return _np.frombuffer(x, _np.uint8 if memoryview(x).format == "B" else _np.int8)
    return x


def _count_shape(x):
    # (a Python number or string is a scalar, whatever its size)
    return () if isinstance(x, (int, float, complex, str, _builtins.bytes)) else _np.shape(x)


def _size_dims(size):
    # (each dimension read by operator.index, in order: a NumPy float, complex or string names its type as
    # NumPy's tp_name does, numpy.<name>)
    # (each __index__ is read once, and a dimension outside a C ssize_t is refused before the next is read)
    if not (isinstance(size, (list, tuple)) or isinstance(size, _np.ndarray) and size.ndim):
        return _array_core.shape_dims(size)
    dims = []
    for d in size:
        if isinstance(d, (bool, _np.bool_)):
            # (a bool dimension is refused where shape_dims reads it; the dimensions before it are not read again)
            return _array_core.shape_dims(dims + list(size[len(dims):]))
        if isinstance(d, _np.generic) and not isinstance(d, _np.integer):
            raise TypeError(f"'numpy.{type(d).__name__}' object cannot be interpreted as an integer")
        if isinstance(d, _np.ndarray) and d.ndim:
            raise TypeError("only integer scalar arrays can be converted to a scalar index")
        n = _operator.index(d)
        if not -2**63 <= n < 2**63:
            raise ValueError("Maximum allowed dimension exceeded")
        dims.append(n)
    return _array_core.shape_dims(tuple(dims))


def _safe_cast(dt, to):
    # (no string or bytes dtype casts safely to a number)
    return dt.kind not in "SU" and _np.can_cast(dt, to)


def PCG64(seed=None):
    return _PCG64(seed)


def _shuffle_axis(axis, ndim):
    if isinstance(axis, _np.ndarray) and axis.ndim != 0:
        raise TypeError("only integer scalar arrays can be converted to a scalar index")
    if isinstance(axis, float) and not isinstance(axis, _np.float32):
        raise TypeError("integer argument expected, got float")
    a = _operator.index(axis)
    if not -2**63 <= a < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2**31 <= a < 2**31:
        raise OverflowError("Python int too large to convert to C int")
    return _axis(a, ndim)


def _lascl(cfrom, cto, xs):
    # LAPACK's dlascl: xs times cto/cfrom, in steps that keep the factor from
    # overflowing or underflowing (so its rounding is LAPACK's)
    tiny, big = 2.0 ** -1022, 2.0 ** 1022
    while True:
        cfrom1 = cfrom * tiny
        if cfrom1 == cfrom:
            mul, done = cto / cfrom, True
        else:
            cto1 = cto / big
            if cto1 == cto:
                mul, done = cto, True
            elif abs(cfrom1) > abs(cto) and cto != 0:
                mul, done, cfrom = tiny, False, cfrom1
            elif abs(cto1) > abs(cfrom):
                mul, done, cto = big, False, cto1
            else:
                mul, done = cto / cfrom, True
                if mul == 1:
                    return xs
        xs = [x * mul for x in xs]
        if done:
            return xs


def _mvn_diagonal(cov, method):
    # NumPy factors cov with LAPACK (eigh: dsyevd, svd: dgesdd), and its eigenvector
    # order in tied eigenspaces and its singular-vector signs change the seeded output.
    # For a diagonal cov those reduce to these steps of the reference LAPACK (BSD):
    # no rotations, its scalings of extreme values, then its selection sorts, which are
    # not stable, so ties are kept in the order LAPACK leaves them.  Checked against
    # NumPy 2.5.1's output.
    # Returns (diag, inverse, singular, sign): x[:, j] = z[:, inverse[j]] * sqrt(singular[j]) * sign[j].
    for i in range(len(cov)):
        if _np.any(cov[i, :i]) or method == "svd" and _np.any(cov[i, i + 1:]):
            raise NotImplementedError(f"multivariate_normal: method={method!r} requires a diagonal covariance")
    diag = _np.diag(cov).tolist()
    n = len(diag)
    order, sign = list(range(n)), [1.0] * n
    s = [abs(x) for x in diag]

    def swap(d, i, k):
        d[i], d[k] = d[k], d[i]
        order[i], order[k] = order[k], order[i]

    def select(d, first):
        # selection sort that swaps the first strict minimum (maximum) into place
        for i in range(n - 1):
            swap(d, i, d.index(first(d[i:]), i))

    anrm = max(s)
    if not all(_math.isfinite(x) for x in diag):
        pass  # (refused by the caller when n > 1)
    elif method == "eigh":
        # dsyevd: a 1x1 as it is, else scaled into [2**-485, 2**485] and back
        rmin, rmax = 2.0 ** -485, 2.0 ** 485
        sigma = None if n == 1 else rmin / anrm if 0 < anrm < rmin else rmax / anrm if anrm > rmax else None
        w = _lascl(1.0, sigma, diag) if sigma else diag
        select(list(w), min)  # dsteqr / dstedc
        if sigma:
            unscale = 1.0 / sigma
            s = [abs(x * unscale) for x in w]
    else:
        # dgesdd: scaled into [2**-459, 2**459] and back
        small, large = 2.0 ** -459, 2.0 ** 459
        scl = small if 0 < anrm < small else large if anrm > large else None
        a = _lascl(anrm, scl, diag) if scl else diag
        s = [abs(x) for x in a]
        if n == 1:
            sign[0] = -1.0 if a[0] < 0 else 1.0  # dbdsdc puts a 1x1's sign in U (a -0.0 gives +1)
        elif n <= 25:
            d = list(s)  # dbdsqr: each last minimum to the end, then an ascending selection sort
            for e in range(n - 1, 0, -1):
                swap(d, e - d[e::-1].index(min(d[:e + 1])), e)
            select(d, min)
            select([s[i] for i in order], max)  # dbdsdc: descending
        elif max(s):
            # dbdsdc's divide and conquer: scaled by the largest, values below its eps raised
            # to it (with their sign), the last 1x1's sign in U, unscaled, sorted descending
            top, eps = max(s), 0.9 * 2.0 ** -53
            b = [_math.copysign(eps, x) if abs(x) < eps else x for x in _lascl(top, 1.0, a)]
            sign[-1] = _math.copysign(1.0, b[-1])
            s = _lascl(1.0, top, [abs(x) for x in b])
            select([s[i] for i in order], max)
        if scl:
            s = _lascl(scl, anrm, s)
    inverse = [0] * n
    for c, r in enumerate(order):
        inverse[r] = c
    return _np.asarray(diag), inverse, _np.asarray(s), _np.asarray(sign)


class Generator:
    """Draw samples from a PCG64 stream."""

    def __init__(self, bit_generator=None):
        self._bit_generator = bit_generator if isinstance(bit_generator, _PCG64) else PCG64(bit_generator)
        self._g = self._bit_generator._g

    @property
    def bit_generator(self):
        return self._bit_generator

    def __repr__(self):
        return "Generator(PCG64)"

    def random(self, size=None, dtype=_np.float64, out=None):
        return _fill(_r.doubles(self._g, _size(_osize(size, out))), dtype, out)

    def integers(self, low, high=None, size=None, dtype=_np.int64, endpoint=False):
        # (the requested dtype's bounds are checked, as NumPy's; the draws are the
        # int64 algorithm's, so a narrower dtype's stream is not NumPy's)
        dt = _np.dtype(dtype)
        if dt.kind not in "biu":
            raise TypeError("Unsupported dtype %r for integers" % dt)
        if high is None:
            low, high = 0, low
        # (a size with no elements read first, any other after the bounds, as NumPy's: _no_draws)
        if _no_draws(size):
            return _np.zeros(tuple(_size(size)), dt)
        low, hi = _int_bounds(low, high, dt, endpoint)
        r = _r.bounded(self._g, low, hi, _size(size), True)
        if isinstance(r, _np.ndarray):
            return r if dt == _np.int64 else r.astype(dt)
        # (dtype=int or dtype=bool, the Python types, give a Python scalar, as NumPy's)
        return dtype(r) if dtype is int or dtype is bool else dt.type(r)

    def uniform(self, low=0.0, high=1.0, size=None):
        # (the range checked before the size, as NumPy's)
        scalar = not _np.shape(low) and not _np.shape(high)
        rng = _np.asarray(high, float) - _np.asarray(low, float)
        if not _np.all(_np.isfinite(rng)):
            raise OverflowError("high - low range exceeds valid bounds" if scalar else "Range exceeds valid bounds")
        if _np.any(rng < 0):
            raise ValueError("high - low < 0")
        size = _bsize(size, low, high)
        u = _r.doubles(self._g, _size(size))
        return _np.asarray(low) + (_np.asarray(high) - _np.asarray(low)) * u if size is not None else low + (high - low) * u

    def standard_normal(self, size=None, dtype=_np.float64, out=None):
        return _fill(_r.zig_normal(self._g, _size(_osize(size, out))), dtype, out)

    def normal(self, loc=0.0, scale=1.0, size=None):
        _nonneg(scale, "scale")
        size = _bsize(size, loc, scale)
        z = _r.zig_normal(self._g, _size(size))
        return _np.asarray(loc) + _np.asarray(scale) * z if size is not None else loc + scale * z

    def standard_exponential(self, size=None, dtype=_np.float64, method="zig", out=None):
        if method != "zig":
            raise NotImplementedError("standard_exponential: only method='zig' is implemented")
        return _fill(_r.zig_exponential(self._g, _size(_osize(size, out))), dtype, out)

    def exponential(self, scale=1.0, size=None):
        _nonneg(scale, "scale")
        size = _bsize(size, scale)
        return (_np.asarray(scale) if size is not None else scale) * _r.zig_exponential(self._g, _size(size))

    def poisson(self, lam=1.0, size=None):
        return _poisson(self._g, lam, size)

    def binomial(self, n, p, size=None):
        """Draws from the binomial distribution of n trials of probability p, as NumPy's (the same numbers for a
        seed: NumPy's algorithm over this generator's stream)."""
        return _binomial(self._g, n, p, size, False)

    def multivariate_normal(self, mean, cov, size=None, check_valid="warn", tol=1e-8, *, method="svd"):
        if method not in ("svd", "eigh", "cholesky"):
            raise ValueError("method must be one of {'eigh', 'svd', 'cholesky'}")
        mean, cov = _np.asarray(mean), _np.asarray(cov)
        if mean.dtype.kind == "c" or cov.dtype.kind == "c":
            raise TypeError("mean and cov must not be complex")
        if mean.ndim != 1:
            raise ValueError("mean must be 1 dimensional")
        if cov.ndim != 2 or cov.shape[0] != cov.shape[1]:
            raise ValueError("cov must be 2 dimensional and square")
        n = len(mean)
        if n != len(cov):
            raise ValueError("mean and cov must have same length")
        if isinstance(size, _np.ndarray) and size.ndim == 0:
            raise IndexError("too many indices for array: array is 0-dimensional, but 1 were indexed")
        if isinstance(size, _np.generic) and not isinstance(size, (_np.integer, _np.flexible)):
            raise IndexError("invalid index to scalar variable.")
        if isinstance(size, bool):
            raise TypeError("an integer is required")
        if size is not None and not isinstance(size, (int, _np.integer)):
            # (NumPy takes any other size as a sequence, size[:]: an object with only __index__ is unsliceable)
            if not hasattr(type(size), "__getitem__"):
                raise TypeError(f"'{type(size).__name__}' object is unsliceable")
            size = list(size[:])
        shape = (() if size is None else _size_dims(size)) + (n,)
        if not n:
            raise ValueError("cannot reshape array of size 0 into shape (0)")
        _array_core._admit_work(3 * _math.prod(shape) * 8, "multivariate_normal")
        cov = _np.asarray(cov, float)
        if method != "cholesky":
            diag, inverse, singular, sign = _mvn_diagonal(cov, method)
            if n > 1 and not _np.all(_np.isfinite(diag)):
                raise NotImplementedError(f"multivariate_normal: method={method!r} requires finite covariance values")
        z = (_np.empty(shape) if 0 in shape else self.standard_normal(shape)).reshape(-1, n)
        if method == "cholesky":
            x = z @ _np.linalg.cholesky(cov).T
        else:
            if method == "svd" and _np.isnan(diag[0]):
                raise _np.linalg.LinAlgError("SVD did not converge")
            if method == "svd" and _np.isinf(diag[0]):
                singular = _np.array([_np.nan])
            if check_valid not in ("warn", "raise", "ignore"):
                raise ValueError("check_valid must equal 'warn', 'raise', or 'ignore'")
            if check_valid != "ignore":
                invalid = (_np.any(diag < -tol) if method == "eigh" else
                           not _np.allclose(singular, diag, rtol=tol, atol=tol))
                if invalid:
                    msg = "covariance is not symmetric positive-semidefinite."
                    if check_valid == "raise":
                        raise ValueError(msg)
                    _warnings.warn(msg, RuntimeWarning, stacklevel=2)
            x = z[:, inverse] * (_np.sqrt(singular) * sign)
        if mean.dtype.kind in "SU":
            raise _np._UFuncTypeError("ufunc 'add' did not contain a loop with signature matching types (%r, dtype('float64')) -> None"
                                      % (mean.dtype,))
        return (mean + x).reshape(shape)

    def dirichlet(self, alpha, size=None):
        n = len(alpha)
        alpha = _buffer_array(alpha)
        if isinstance(alpha, _np.ndarray) and alpha.ndim > 1:
            # (the array's depth is checked before its cast)
            raise ValueError("object too deep for desired array")
        if isinstance(alpha, _np.ndarray) and not _safe_cast(alpha.dtype, _np.float64):
            # (an array is cast to float64 only safely: an object, string or complex array is refused)
            raise TypeError("Cannot cast array data from %r to dtype('float64') according to the rule 'safe'"
                            % (alpha.dtype,))
        alpha = _np.asarray(alpha, float)
        if alpha.ndim == 0:
            raise ValueError("object of too small depth for desired array")
        if alpha.ndim != 1:
            raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number of dimension of 1.")
        if n > alpha.size:
            raise ValueError("alpha has fewer elements than its reported length")
        alpha = alpha[:n]
        _nonneg(alpha, "alpha")
        if size is not None:
            # (NumPy's size: operator.index(size), else tuple(size), so a float size is not iterable and a
            # dict's keys or a range's items are the dimensions)
            if isinstance(size, _np.generic) and not isinstance(size, (_np.integer, _np.flexible)):
                raise TypeError(f"'numpy.{type(size).__name__}' object is not iterable")
            try:
                if isinstance(size, _np.ndarray) and size.ndim:
                    raise TypeError("only integer scalar arrays can be converted to a scalar index")
                size = (_operator.index(size),)
            except Exception:
                size = tuple(size)
        shape = (() if size is None else _size_dims(size)) + (n,)
        out = _np.zeros(shape)
        return _r.dirichlet(self._g, alpha, out)

    def hypergeometric(self, ngood, nbad, nsample, size=None):
        # (a bytearray or memoryview count is a buffer, an array of its items)
        inputs = tuple(_buffer_array(x) for x in (ngood, nbad, nsample))
        scalar = not any(_count_shape(x) for x in inputs)
        counts = []
        for x in inputs:
            if isinstance(x, _np.ndarray) and not _safe_cast(x.dtype, _np.int64):
                raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'"
                                % ("array data" if x.ndim else "scalar", x.dtype))
            if type(x) in (str, _builtins.bytes):
                x = int(x)
            if scalar or not (isinstance(x, _np.ndarray) or _count_shape(x)):
                # (a scalar count, kept a Python int beside array counts too)
                x = _c_integer_of_item(x.item() if isinstance(x, _np.ndarray) else x)
                if not -2**63 <= x < 2**63:
                    raise OverflowError("Python int too large to convert to C long")
            else:
                x = _np.asarray(x, _np.int64)
            counts.append(x)
        if scalar:
            # (all three converted as arrays first, then each read again as a C integer, through its __int__ (a
            # string or bytes count, which the array conversion takes, has none), and that second value is drawn
            # with)
            counts = [_c_integer(x) for x in inputs]
        good, bad, sample = counts
        if _np.any(good >= 10**9) or _np.any(bad >= 10**9):
            raise ValueError("both ngood and nbad must be less than 1000000000")
        if _np.any(good + bad < sample):
            raise ValueError("ngood + nbad < nsample")
        for n, name in ((good, "ngood"), (bad, "nbad"), (sample, "nsample")):
            _nonneg(n, name)
        if not scalar:
            size = _bsize(size, *counts)
        elif size is None:
            return _r.hypergeometric(self._g, *counts)
        shape = _array_core.shape_dims(size)
        out = _np.empty(shape, dtype=_np.int64)
        return _r.hypergeometric_array(self._g, out, *[_np.broadcast_to(x, shape) for x in counts])

    def shuffle(self, x, axis=0):
        if isinstance(x, _np.ndarray):
            if not x.flags.writeable:
                raise ValueError("array is read-only")
            if x.ndim == 0:
                raise TypeError("len() of unsized object")
            ax = _shuffle_axis(axis, x.ndim)
            if x.size == 0:
                return
            # (along axis: the same swaps on the view with that axis first)
            x = _np.swapaxes(x, 0, ax)
            # (a 1-D array: the same swaps, from the same draws, made on its storage at once)
            if type(x) is _np.ndarray and x.ndim == 1 and _r.shuffle_1d(self._g, x, False):
                return
        elif axis != 0:
            raise NotImplementedError("Axis argument is only supported on ndarray objects")
        n = len(x)
        if not isinstance(x, (_np.ndarray, _Sequence)):
            _warnings.warn(f"you are shuffling a '{type(x).__name__}' object which is not a subclass of 'Sequence'; "
                           "`shuffle` is not guaranteed to behave correctly. E.g., non-numpy array/tensor objects "
                           "with view semantics may contain duplicates after shuffling.", UserWarning, stacklevel=2)
        for i in range(n - 1, 0, -1):
            # A user sequence may reject an assignment. Draw only for the swap being attempted.
            j = _r.shuffle_index(self._g, i)
            if isinstance(x, _np.ndarray) and x.ndim > 1:
                tmp = x[i].copy()
                x[i] = x[j]
                x[j] = tmp
            else:
                x[i], x[j] = x[j], x[i]

    def permutation(self, x, axis=0):
        if isinstance(x, (int, _np.integer)) and not isinstance(x, _np.bool_):
            # uint64 and the implicit int64 start/step promote to float64.
            dt = float if isinstance(x, _np.uint64) else _np.int64
            arr = _np.arange(x, dtype=dt)
            self.shuffle(arr)
            return arr
        arr = _np.frombuffer(x, dtype=_np.uint8) if isinstance(x, bytearray) else _np.asarray(x)
        ax = _shuffle_axis(axis, arr.ndim)
        if arr.ndim == 1:
            # An empty array has no memory overlap, so NumPy shuffles it as-is.
            if arr.size:
                arr = arr.copy()
            self.shuffle(arr)
            return arr
        # (NumPy's draws: a shuffled index along axis, then taken)
        idx = _np.arange(arr.shape[ax])
        self.shuffle(idx)
        return arr.take(idx, axis=ax)

    def permuted(self, x, axis=None, out=None):
        x = _np.asarray(x)
        if out is None:
            # Slowest to fastest, breaking ties in C order.
            order = sorted(range(x.ndim), key=lambda i: -abs(x.strides[i]))
            if order == list(range(x.ndim)):
                out = x.copy()
            else:
                inverse = sorted(range(x.ndim), key=order.__getitem__)
                out = _array_core._own(x.transpose(order).copy().transpose(inverse), True)
        else:
            if not isinstance(out, _np.ndarray):
                raise TypeError("out must be a numpy array")
            if out.shape != x.shape:
                raise ValueError("out must have the same shape as x")
            if not out.flags.writeable:
                raise ValueError("out is read-only")
            if out is not x:
                if out.dtype.kind == "U":
                    safe = _array_core._can_cast_to_unicode(x, out)
                else:
                    safe = out.dtype.kind == "O" or (x.dtype.kind not in "OU" and _np.can_cast(x.dtype, out.dtype))
                if not safe:
                    raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'" % (x.dtype, out.dtype))
                out[...] = x
        if axis is None:
            if out.ndim <= 1:
                self.shuffle(out)
                return out
            if out.size == 0:
                return out
            # C order unless out is only F-contiguous, as NumPy's ravel
            m = out.T if out.flags.f_contiguous and not out.flags.c_contiguous else out
            flat = m.ravel()
            self.shuffle(flat)
            if not m.flags.c_contiguous:
                m[...] = flat.reshape(m.shape)
            return out
        ax = _shuffle_axis(axis, out.ndim)
        if out.ndim > 32:
            raise RuntimeError(f"this function only supports up to 32 dimensions but the array has {out.ndim}.")
        if not out.size or out.shape[ax] <= 1:
            return out
        # Shuffle each 1-d slice independently, visiting the slices in C order.
        m = out.transpose([i for i in range(out.ndim) if i != ax] + [ax])
        shape = m.shape[:-1]
        for k in range(_math.prod(shape)):
            idx = []
            for d in reversed(shape):
                k, i = divmod(k, d)
                idx.append(i)
            self.shuffle(m[tuple(reversed(idx))])
        return out

    def choice(self, a, size=None, replace=True, p=None, axis=0, shuffle=True):
        pop = _np.asarray(a)
        # (a positive Python int of draws with replacement from a non-empty 1-D array, along its axis: the indices
        # integers draws, the same stream, gathered at once, before the general checks below, which pass for it)
        if replace and p is None and type(size) is int and size > 0 and type(pop) is _np.ndarray and pop.ndim == 1 \
                and type(axis) is int and (axis == 0 or axis == -1) and pop.shape[0] > 0:
            r = _r.choice_take(self._g, pop, [size], True)
            if r is not None:
                return r
        # (the size read once, through __index__, as integers reads it; one it refuses read as before, by asarray,
        # so its error comes where it came)
        shp = None
        if size is not None:
            try:
                shp = _size(size)
            except (TypeError, ValueError, OverflowError):
                shp = None
        drawn = size is None or (_math.prod(shp) != 0 if shp is not None else int(_np.prod(_np.asarray(size))) != 0)
        # (a 0-d a is an integer population size, as NumPy's)
        whole = pop.ndim == 0
        if whole:
            try:
                n = _operator.index(pop.item())
            except TypeError:
                raise ValueError("a must be a sequence or an integer, not %s" % type(a)) from None
            if n <= 0 and drawn:
                raise ValueError("a must be a positive integer unless no samples are taken")
        else:
            n = pop.shape[axis]
            if n == 0 and drawn:
                raise ValueError("a cannot be empty unless no samples are taken")
        # (draws with replacement from a 1-D real or string array: the indices integers draws, the same stream,
        # gathered at once; the size read once, choice_take never declining such an array)
        if replace and p is None and shp is not None and n > 0 and not whole and type(pop) is _np.ndarray \
                and pop.ndim == 1 and pop.dtype.kind in "biufU":
            r = _r.choice_take(self._g, pop, shp, True)
            if r is not None:
                return r
        if replace:
            if p is not None:
                p = _check_p(p, n)
                cdf = _np.cumsum(p)
                cdf /= cdf[-1]
                idx = _np.searchsorted(cdf, self.random(size), side="right")
            else:
                idx = self.integers(0, n, size=size)
        else:
            _noreplace_shape(size, "negative dimensions are not allowed")
            k = 1 if size is None else int(_np.prod(_np.asarray(size)))
            if k > n:
                raise ValueError("Cannot take a larger sample than population when replace is False")
            if p is not None:
                raise NotImplementedError("choice(replace=False, p=...)")
            idx = _np.array(_r.choice_noreplace(self._g, n, k, shuffle), dtype=_np.int64)
            idx = idx.reshape(size) if size is not None else idx[0]
        if whole:
            # (the draws are the population's elements, never made as an array; one draw
            # is a Python int, as NumPy's)
            return int(idx) if size is None else _np.asarray(idx, _np.int64)
        if axis % pop.ndim == 0:
            return pop[idx]
        return pop.take(idx, axis=axis % pop.ndim)

    def bytes(self, length):
        # (as NumPy's: (length - 1) / 4 + 1 whole uint32 draws, the division C's, toward zero, so a length of 0 or
        # -1 still draws one word; their little-endian bytes then cut to length as a Python slice)
        length = _bytes_length(length)
        n = _bytes_words(length)
        words = self.integers(0, 4294967296, size=n, dtype=_np.uint32).tolist()
        return b"".join(int(w).to_bytes(4, "little") for w in words)[:length]


def default_rng(seed=None):
    if isinstance(seed, Generator):
        return seed
    return Generator(seed)


class SeedSequence:
    def __init__(self, entropy=None):
        self.entropy = _seed_entropy(entropy)


def MT19937(seed=None):
    return RandomState(seed)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
