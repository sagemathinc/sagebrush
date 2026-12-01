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
    return _nonneg_dim(_operator.index(d))


def _nonneg_dim(n):
    if n < 0:
        raise ValueError("negative dimensions are not allowed")
    return n


def _size(size):
    if size is None:
        return None
    if isinstance(size, (tuple, list)):
        return [_dim(d) for d in size]
    # (__index__ read once, as NumPy reads it)
    if not isinstance(size, (bool, _np.bool_)):
        try:
            n = _operator.index(size)
        except TypeError:
            n = None
        if n is not None:
            return [_nonneg_dim(n)]
    raise TypeError(f"expected a sequence of integers or a single integer, got '{size}'")


def _sz(*args):
    return [_dim(d) for d in args] if args else None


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
        key, pos, has_gauss, gauss = _r.get_state(self._g)
        return ("MT19937", _np.array(key, dtype=_np.uint32), pos, has_gauss, gauss)

    def set_state(self, state):
        _, key, pos, has_gauss, gauss = state[:5]
        _r.set_state(self._g, list(_np.asarray(key).tolist()), pos, has_gauss, gauss)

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
        if high is None:
            low, high = 0, low
        if high <= low:
            raise ValueError("low >= high")
        r = _r.bounded(self._g, int(low), int(high) - 1, _size(size), False)
        if isinstance(r, _np.ndarray):
            return r if _np.dtype(dtype) == _np.int64 else r.astype(dtype)
        return int(r)

    def random_integers(self, low, high=None, size=None):
        if high is None:
            low, high = 1, low
        return self.randint(low, high + 1, size)

    def shuffle(self, x):
        n = len(x)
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
        return bytes(self.randint(0, 256, length).tolist())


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


def _nonneg(x, name):
    if _np.any(_np.asarray(x) < 0):
        raise ValueError("%s < 0" % name)


def _check_p(p, n):
    # NumPy tests the sum at the source array's floating precision, then
    # builds the sampling CDF in float64 from the original probabilities.
    atol = _math.sqrt(_np.finfo(_np.float64).eps)
    if isinstance(p, _np.ndarray) and p.dtype.kind == "f":
        atol = max(atol, _math.sqrt(_np.finfo(p.dtype).eps))
    p = _np.asarray(p, float)
    if p.ndim != 1 or len(p) != n:
        raise ValueError("'a' and 'p' must have same size")
    if _np.any(p < 0) or not _np.all(_np.isfinite(p)):
        raise ValueError("probabilities are not non-negative")
    if abs(float(p.sum()) - 1.0) > atol:
        raise ValueError("probabilities do not sum to 1")
    return p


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
        self._g = _r.pcg64(list(seed) if isinstance(seed, (list, tuple)) else int(seed))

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
        shape = _size(size)
        if shape is not None and 0 in shape:
            return _np.zeros(tuple(shape), dt)
        low, high = int(low), int(high)
        lo_b, hi_b = (0, 1) if dt.kind == "b" else (int(_np.iinfo(dt).min), int(_np.iinfo(dt).max))
        if low < lo_b:
            raise ValueError("low is out of bounds for %s" % dt.name)
        if high > (hi_b if endpoint else hi_b + 1):
            raise ValueError("high is out of bounds for %s" % dt.name)
        hi = high if endpoint else high - 1
        if hi < low:
            raise ValueError("low >= high" if not endpoint else "low > high")
        r = _r.bounded(self._g, low, hi, shape, True)
        if isinstance(r, _np.ndarray):
            return r if dt == _np.int64 else r.astype(dt)
        # (dtype=int or dtype=bool, the Python types, give a Python scalar, as NumPy's)
        return dtype(r) if dtype is int or dtype is bool else dt.type(r)

    def uniform(self, low=0.0, high=1.0, size=None):
        size = _bsize(size, low, high)
        scalar = not _np.shape(low) and not _np.shape(high)
        rng = _np.asarray(high, float) - _np.asarray(low, float)
        if not _np.all(_np.isfinite(rng)):
            raise OverflowError("high - low range exceeds valid bounds" if scalar else "Range exceeds valid bounds")
        if _np.any(rng < 0):
            raise ValueError("high - low < 0")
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

    def shuffle(self, x, axis=0):
        n = len(x)
        if isinstance(x, _np.ndarray):
            if x.size == 0:
                return
            # (along axis: the same swaps on the view with that axis first)
            x = _np.swapaxes(x, 0, _axis(axis, x.ndim))
            n = len(x)
        elif axis != 0:
            raise NotImplementedError("Axis argument is only supported on ndarray objects")
        js = _r.shuffle_order(self._g, n, False)
        for i, j in zip(range(n - 1, 0, -1), js):
            if isinstance(x, _np.ndarray) and x.ndim > 1:
                tmp = x[i].copy()
                x[i] = x[j]
                x[j] = tmp
            else:
                x[i], x[j] = x[j], x[i]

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
        pop = _np.asarray(a)
        drawn = size is None or int(_np.prod(_np.asarray(size))) != 0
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
        if replace:
            if p is not None:
                p = _check_p(p, n)
                cdf = _np.cumsum(p)
                cdf /= cdf[-1]
                idx = _np.searchsorted(cdf, self.random(size), side="right")
            else:
                idx = self.integers(0, n, size=size)
        else:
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
        return bytes(self.integers(0, 256, length).tolist())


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
