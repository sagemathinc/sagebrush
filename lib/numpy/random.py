"""numpy.random: NumPy's random streams.

RandomState (and the np.random.seed / rand / randn / randint ... functions)
is MT19937 with NumPy's legacy algorithms, so a seeded program gives the same
numbers as NumPy.  default_rng() is PCG64 seeded by NumPy's SeedSequence.
The conversions, checks and their order follow numpy/random/_common.pyx,
_generator.pyx, mtrand.pyx and bit_generator.pyx.
"""

import builtins as _builtins
import math as _math
import operator as _operator
import re as _re
import warnings as _warnings
from collections.abc import Sequence as _Sequence
import numpy as _np
import _numpy as _array_core
import _nprandom as _r

__all__ = ["seed", "rand", "randn", "random", "random_sample", "ranf", "sample", "randint", "random_integers",
           "uniform", "normal", "standard_normal", "exponential", "standard_exponential", "poisson", "binomial",
           "gamma", "standard_gamma",
           "choice", "shuffle", "permutation", "RandomState", "Generator", "default_rng", "get_state", "set_state",
           "bytes", "BitGenerator", "SeedSequence", "PCG64", "MT19937", "Philox", "get_bit_generator",
           "set_bit_generator"]


def _size(size):
    # (the dimensions, exactly, as NumPy's np.empty(size) reads them, each __index__ once)
    return None if size is None else _array_core.shape_dims(size)


def _cast_error(a, to):
    return TypeError("Cannot cast %s from %r to dtype('%s') according to the rule 'safe'"
                     % ("array data" if a.ndim else "scalar", a.dtype, to))


def _doubles(x):
    """A parameter as NumPy's cont() and disc() convert it: a float64 array, from an array only by a safe cast."""
    if type(x) is float or type(x) is int:
        return _np.asarray(float(x))
    x = _buffer_array(x)
    if isinstance(x, _np.complexfloating):
        return _np.asarray(_double(x))
    if isinstance(x, (_np.ndarray, _np.generic)):
        a = _np.asarray(x)
        if not _safe_cast(a.dtype, _np.float64):
            raise _cast_error(a, "float64")
        return a if a.dtype == _np.float64 else a.astype(_np.float64)
    if type(x) is complex:
        raise TypeError("float() argument must be a string or a real number, not 'complex'")
    return _np.asarray(x, _np.float64)


def _double(x):
    """A scalar parameter's second reading, C's PyFloat_AsDouble."""
    if type(x) is float:
        return x
    if isinstance(x, _np.complexfloating):
        _warnings.warn("Casting complex values to real discards the imaginary part", _np.exceptions.ComplexWarning,
                       stacklevel=2)
        x = x.real
    if x is None or isinstance(x, (str, _builtins.bytes)) and not isinstance(x, _np.generic):
        raise TypeError("must be real number, not %s" % type(x).__name__)
    return float(x)


# The constraints of numpy/random/_common.pyx: each a test of an array of doubles and the text for a scalar and for an
# array that fail it.  A NaN passes _NONNEG; -0.0 doesn't.
_LAM_MAX = float(2**63 - 1) - _math.sqrt(2**63 - 1) * 10
_NONNEG = [(lambda a: ~_np.signbit(a) | _np.isnan(a), "{0} < 0", "{0} < 0")]
_BELOW_LAM_MAX = lambda a: a <= _LAM_MAX  # noqa: E731
_NOT_BELOW_0 = (lambda a: a >= 0, "{0} < 0 or {0} is NaN", "{0} < 0 or {0} contains NaNs")
_LAM = [_NOT_BELOW_0, (_BELOW_LAM_MAX, "{0} value too large", "{0} value too large")]
_PROB = [(lambda a: (a >= 0) & (a <= 1), "{0} < 0, {0} > 1 or {0} is NaN", "{0} < 0, {0} > 1 or {0} contains NaNs")]


def _constrain(a, name, rules, scalar):
    # (NumPy tests an array lam's size before its sign)
    for ok, one, many in rules if scalar else reversed(rules):
        if not _np.all(ok(a)):
            raise ValueError((one if scalar else many).format(name))


_PLAIN_NUMBERS = frozenset((float, int, _np.float64, _np.float32, _np.int64, _np.int32))


def _parameters(params):
    """params, (value, name, constraint) each, checked: (True, floats), or (False, arrays) where one has dimensions."""
    if all(type(x) in _PLAIN_NUMBERS and (rules is None or rules is _NONNEG and x > 0) for x, _, rules in params):
        return True, [float(x) for x, _, _ in params]
    arrays = [_doubles(x) for x, _, _ in params]
    scalar = not any(a.ndim for a in arrays)
    for i, (x, name, rules) in enumerate(params):
        if scalar:
            arrays[i] = _double(x)
        if rules is not None:
            _constrain(arrays[i], name, rules, scalar)
    return scalar, arrays


def _broadcast_dims(shapes):
    """The broadcast shape as C's PyArray_MultiIterNew finds it: at most 32 dimensions, and the two arguments that
    disagree named."""
    nd = max(map(len, shapes))
    for s in shapes:
        if len(s) > 32:
            raise RuntimeError(f"this function only supports up to 32 dimensions but the array has {len(s)}.")
    out = []
    for i in range(nd):
        dim, src = 1, 0
        for j, s in enumerate(shapes):
            d = s[i - nd + len(s)] if i - nd + len(s) >= 0 else 1
            if d == 1 or d == dim:
                continue
            if dim != 1:
                raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between "
                                 f"arg {src} with shape {shapes[src]} and arg {j} with shape {s}.")
            dim, src = d, j
        out.append(dim)
    return tuple(out)


def _fit(size, arrays):
    """The shape of the draws for array parameters, and the parameters broadcast to it: size, which they must
    broadcast to, or else their own broadcast shape."""
    shapes = [a.shape for a in arrays]
    shape = _size(size)
    if shape is None:
        shape = shapes[0] if len(shapes) == 1 else _broadcast_dims(shapes)
    elif any(d < 0 for d in shape):
        raise ValueError("negative dimensions are not allowed")
    full = _broadcast_dims([shape] + shapes)
    if full != shape:
        raise ValueError(f"Output size {shape} is not compatible with broadcast dimensions of inputs {full}.")
    return shape, [_np.broadcast_to(a, shape) for a in arrays]


def _scaled(draw, g, loc, scale, size):
    """loc + scale * draw, or scale * draw for a None loc: one draw per element, in C order."""
    scalar, ps = _parameters([p for p in (loc, scale) if p is not None])
    if scalar:
        scale = ps[-1]
        if size is None:
            z = scale * draw(g, None)
            return z if loc is None else ps[0] + z
        return _r.affine(draw(g, size), scale, None if loc is None else ps[0])
    size, ps = _fit(size, ps)
    return _r.affine(draw(g, size), ps[-1], None if loc is None else ps[0])


def _uniform(g, low, high, size, message, rules):
    if type(low) is float and type(high) is float:
        a, b = low, high
    else:
        a, b = _doubles(low), _doubles(high)
        if not a.ndim and not b.ndim:
            a, b = _double(low), _double(high)
    if isinstance(a, float):
        rng = b - a
        if not _math.isfinite(rng):
            raise OverflowError(message)
    else:
        rng = _np.subtract(b, a)
        if not _np.all(_np.isfinite(rng)):
            raise OverflowError("Range exceeds valid bounds")
    return _scaled(_r.doubles, g, (a, "", None), (rng, "high - low", rules), size)


def _bound_array(x):
    # (bounds an int64 array can't hold, such as 2**53 + 1, stay exact as Python ints)
    try:
        return _np.asarray(x)
    except NotImplementedError:
        return _np.asarray(x, object)


def _wide_bound(x):
    """A 64-bit dtype's bound for the kernel, which truncates and checks it: a
    number array as it is, any other array's elements through int()."""
    if isinstance(x, int) or x.dtype.kind in "biuf":
        return x
    out = _np.empty(x.shape, object)
    out[...] = _np.asarray([_c_integer_of_item(v) for v in x.flat], object).reshape(x.shape)
    return out


_NEXT_LARGER = {"bool": _np.uint8, "int8": _np.int16, "uint8": _np.uint16, "int16": _np.int32,
                "uint16": _np.uint32, "int32": _np.int64, "uint32": _np.uint64}


def _narrow_bounds(low, high, dt, endpoint):
    """Array bounds of a dtype below 64 bits, as NumPy's _rand_*_broadcast has them: compared before they are
    truncated (so 255.5 is within uint8's inclusive range, and a NaN passes), then cast to the next larger type."""
    bits = 1 if dt.kind == "b" else dt.itemsize * 8
    span = 2**bits
    lower = -(span // 2) if dt.kind == "i" else 0
    if not _np.can_cast(low.dtype, dt) and _np.any(_np.less(low, lower)):
        raise ValueError("low is out of bounds for %s" % dt.name)
    if not _np.can_cast(high.dtype, dt) and _np.any(
            (_np.greater_equal if endpoint else _np.greater)(high, lower + span)):
        raise ValueError("high is out of bounds for %s" % dt.name)
    if _np.any((_np.greater if endpoint else _np.greater_equal)(low, high)):
        if any(low.flat):
            raise ValueError("low > high" if endpoint else "low >= high")
        raise ValueError("high < 0" if endpoint else "high <= 0")
    wider = _NEXT_LARGER[dt.name]
    return low.astype(wider), high.astype(wider)


def _integers(g, low, high, size, dtype, lemire, endpoint):
    if (dtype is int or dtype is _np.int64) and type(low) is int and (high is None or type(high) is int) \
            and (size is None or type(size) is int and size > 0):
        # (the common Python int bounds and size, drawn at once)
        if high is None:
            low, high = 0, low
        r = _r.bounded(g, low, high, size if size is None else [size], lemire, "int64", bool(endpoint))
        return r if size is not None or dtype is int else _np.int64(r)
    dt = _np.dtype(dtype)
    if dt.kind not in "biu":
        raise TypeError("Unsupported dtype %r for %s" % (dt, "integers" if lemire else "randint"))
    if high is None:
        low, high = 0, low
    shape = _size(size)
    if shape is not None and 0 in shape:
        return _np.zeros(tuple(shape), dt)

    # Keep scalar bounds as Python ints (including an exclusive 2**64).
    low, high = (int(x) if isinstance(x, (int, _np.integer)) else _bound_array(x) for x in (low, high))
    shapes = [a.shape for a in (low, high) if isinstance(a, _np.ndarray)]
    if any(shapes):
        if dt.itemsize < 8:
            low, high = _narrow_bounds(_bound_array(low), _bound_array(high), dt, endpoint)
        else:
            low, high = _wide_bound(low), _wide_bound(high)
        if shape is None:
            shape = list(_np.broadcast_shapes(*shapes))
        # (the bounds need only broadcast together with size, as NumPy's iterator over the three: where that is a larger
        # shape, the draws use its first places in order, and every bound is still checked)
        full = _np.broadcast_shapes(tuple(shape), *shapes)
        if full != tuple(shape):
            _r.bounded(g, *(x if isinstance(x, int) else _np.broadcast_to(x, full) for x in (low, high)), list(full), lemire,
                       dt.name, bool(endpoint), True)

        def bound(x):
            if isinstance(x, int):
                return x
            x = _np.broadcast_to(x, full)
            return x if full == tuple(shape) else x.ravel()[:_math.prod(shape)].reshape(tuple(shape))
        low, high = bound(low), bound(high)
    else:
        low, high = (int(x.item()) if isinstance(x, _np.ndarray) else x for x in (low, high))
    r = _r.bounded(g, low, high, shape, lemire, dt.name, bool(endpoint))
    if shape is not None:
        return r
    return dtype(r) if dtype is int or dtype is bool else dt.type(r)


def _poisson(g, lam, size):
    scalar, (lam,) = _parameters([(lam, "lam", _LAM)])
    if not scalar:
        size, (lam,) = _fit(size, [lam])
    return _r.poisson(g, lam, size)


def _int64s(x):
    """An int64 parameter: an array of int64, from an array only by a safe cast, or a scalar's exact Python int."""
    if type(x) is not int:
        x = _buffer_array(x)
        if isinstance(x, _np.ndarray):
            if not _safe_cast(x.dtype, _np.int64):
                raise _cast_error(x, "int64")
            if x.ndim:
                return x.astype(_np.int64)
        elif x is None or type(x) is complex:
            raise TypeError(f"int() argument must be a string, a bytes-like object or a real number, not '{type(x).__name__}'")
        elif _count_shape(x):
            return _np.asarray(x, _np.int64)
        x = _c_integer(x)
    if not -2**63 <= x < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    return x


def _binomial(g, n, p, size, legacy):
    """NumPy's binomial draws (random_binomial: inversion, or BTPE when n min(p, 1 - p) > 30)"""
    pa, n = _doubles(p), _int64s(n)
    scalar = not pa.ndim and isinstance(n, int)
    pa = _double(p) if scalar else pa
    _constrain(pa, "p", _PROB, scalar)
    if _np.any(n < 0):
        raise ValueError("n < 0")
    if not scalar:
        size, fitted = _fit(size, [pa] if isinstance(n, int) else [pa, n])
        pa, n = fitted[0], fitted[-1] if len(fitted) == 2 else n
    return _r.binomial(g, n, pa, size, legacy)


def _gamma(g, size, shape, *scale):
    # (each draw standard_gamma(shape), times the scale where there is one)
    scalar, ps = _parameters([(shape, "shape", _NONNEG)] + [(x, "scale", _NONNEG) for x in scale])
    if not scalar:
        size, ps = _fit(size, ps)
    z = _r.standard_gamma(g, ps[0], size)
    if not scale:
        return z
    return ps[1] * z if size is None else _r.affine(z, ps[1], None)


def _population(a, given, size, axis, words):
    """The length of choice's population a, an array made of the argument given."""
    empty = lambda: size is not None and _np.prod(size) == 0  # noqa: E731
    if a.ndim == 0:
        try:
            n = _operator.index(a.item())
        except TypeError:
            raise ValueError(words[0] % type(given) if "%" in words[0] else words[0]) from None
        if n <= 0 and not empty():
            raise ValueError(words[1])
        return n
    if axis is None and a.ndim != 1:
        raise ValueError("a must be 1-dimensional")
    n = a.shape[axis or 0]
    if n == 0 and not empty():
        raise ValueError(words[2])
    return n


def _probabilities(p, n, words):
    """choice's p, checked: a float32 or float16 p's sum within the root of its own precision, as NumPy's."""
    d = len(p)
    atol = _math.sqrt(_np.finfo(_np.float64).eps)
    if isinstance(p, _np.ndarray) and p.dtype.kind == "f":
        atol = max(atol, _math.sqrt(float(_np.finfo(p.dtype).eps)))
    p = _doubles(p)
    if p.ndim != 1:
        raise ValueError(words[0])
    if p.size != n:
        raise ValueError(words[1])
    total = c = 0.0
    for i, x in enumerate(p.tolist()):  # (Kahan's sum)
        if i == 0:
            total = x
            continue
        y = x - c
        t = total + y
        c = t - total - y
        total = t
    if total != total:
        raise ValueError(words[2])
    if _np.any(p < 0):
        raise ValueError(words[3])
    if abs(total - 1.0) > atol:
        raise ValueError(words[4])
    return p


def _found(uniform, p, shape, k):
    """The indices of a choice without replacement by p: uniforms for those still missing, through the cdf of p with
    those already found zeroed, keeping each new index's first occurrence, until there are k."""
    if _np.count_nonzero(p > 0) < k:
        raise ValueError("Fewer non-zero entries in p than size")
    n_uniq = 0
    p = p.copy()
    found = _np.zeros(k, dtype=_np.int64)
    while n_uniq < k:
        x = uniform((k - n_uniq,))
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
    return found.reshape(shape)


def _by_p(uniform, p, shape):
    cdf = _np.cumsum(p)
    cdf /= cdf[-1]
    return _np.asarray(_np.searchsorted(cdf, uniform(shape), side="right"), dtype=_np.int64)


def _chosen(a, idx, size, axis):
    """a's elements at the indices drawn: a scalar for a None size, an array otherwise, a 0-d one too."""
    if size is None:
        idx = idx.item(0) if isinstance(idx, _np.ndarray) else int(idx)
    if a.ndim == 0:
        return idx
    if size is not None and idx.ndim == 0 and a.ndim == 1:
        res = _np.empty((), dtype=a.dtype)
        res[()] = a[int(idx)]
        return res
    return a[idx] if a.ndim == 1 else a.take(idx, axis=axis)


class RandomState:
    def __init__(self, seed=None):
        if isinstance(seed, BitGenerator):
            self._initialize_bit_generator(seed)
            return
        if isinstance(seed, type) and issubclass(seed, BitGenerator):
            raise ValueError("Invalid bit generator. The bit generator must be instantized.")
        self._initialize_bit_generator(MT19937.__new__(MT19937))
        self._bit_generator._legacy_seeding(seed)

    def _initialize_bit_generator(self, bit_generator):
        self._bit_generator = bit_generator
        self._g = bit_generator._g
        self._aug = _r.legacy(self._g)

    def __repr__(self):
        return f"{self} at 0x{id(self):X}"

    def __str__(self):
        return f"{type(self).__name__}({type(self._bit_generator).__name__})"

    def __getstate__(self):
        return self.get_state(legacy=False)

    def __setstate__(self, state):
        self.set_state(state)

    def __reduce__(self):
        # (the spare Gaussian, which isn't the bit generator's)
        return _rebuilt_random_state, (self._bit_generator, *_r.gauss_state(self._aug))

    def seed(self, seed=None):
        if not isinstance(self._bit_generator, MT19937):
            raise TypeError("can only re-seed a MT19937 BitGenerator")
        self._bit_generator._legacy_seeding(seed)
        _r.set_gauss(self._aug, 0, 0.0)

    def get_state(self, legacy=True):
        # (legacy: NumPy's 5-tuple; otherwise, as for any false legacy, the MT19937 bit generator's state dict)
        st = self._bit_generator.state
        if legacy and not isinstance(self._bit_generator, MT19937):
            _warnings.warn("get_state and legacy can only be used with the MT19937 BitGenerator. To silence this "
                           "warning, set `legacy` to False.", RuntimeWarning, stacklevel=2)
            legacy = False
        st["has_gauss"], st["gauss"] = _r.gauss_state(self._aug)
        if legacy:
            return ("MT19937", st["state"]["key"], st["state"]["pos"], st["has_gauss"], st["gauss"])
        return st

    def set_state(self, state):
        # (NumPy's three forms: get_state(legacy=False)'s dict, its has_gauss and gauss 0 when absent; the legacy
        # tuple; and the tuple's first three items, with no cached gaussian)
        if isinstance(state, dict):
            if "bit_generator" not in state or "state" not in state:
                raise ValueError("state dictionary is not valid.")
            st = state
            has_gauss, gauss = state.get("has_gauss", 0), state.get("gauss", 0.0)
        elif isinstance(state, (tuple, list)):
            if state[0] != "MT19937":
                raise ValueError("set_state can only be used with legacy MT19937 state instances.")
            st = {"bit_generator": "MT19937", "state": {"key": state[1], "pos": state[2]}}
            has_gauss, gauss = (0, 0.0) if len(state) == 3 else (state[3], state[4])
        else:
            raise TypeError("state must be a dict or a tuple.")
        if gauss is None or isinstance(gauss, (str, _builtins.bytes, bytearray)):
            raise TypeError(f"must be real number, not {type(gauss).__name__}")
        has_gauss, gauss = _c_int(has_gauss), float(gauss)
        self._bit_generator.state = st
        _r.set_gauss(self._aug, has_gauss, gauss)

    def random_sample(self, size=None):
        return _r.doubles(self._g, size)

    random = ranf = sample = random_sample

    def rand(self, *args):
        return _r.doubles(self._g, args or None)

    def randn(self, *args):
        return _r.legacy_gauss(self._aug, args or None)

    def standard_normal(self, size=None):
        return _r.legacy_gauss(self._aug, size)

    def normal(self, loc=0.0, scale=1.0, size=None):
        return _scaled(_r.legacy_gauss, self._aug, (loc, "", None), (scale, "scale", _NONNEG), size)

    def uniform(self, low=0.0, high=1.0, size=None):
        return _uniform(self._g, low, high, size, "Range exceeds valid bounds", None)

    def standard_exponential(self, size=None):
        return _r.legacy_exponential(self._g, size)

    def exponential(self, scale=1.0, size=None):
        return _scaled(_r.legacy_exponential, self._g, None, (scale, "scale", _NONNEG), size)

    def poisson(self, lam=1.0, size=None):
        return _poisson(self._g, lam, size)

    def binomial(self, n, p, size=None):
        """Draws from the binomial distribution of n trials of probability p, as NumPy's (the same numbers for a
        seed)."""
        return _binomial(self._g, n, p, size, True)

    def standard_gamma(self, shape, size=None):
        return _gamma(self._aug, size, shape)

    def gamma(self, shape, scale=1.0, size=None):
        return _gamma(self._aug, size, shape, scale)

    def randint(self, low, high=None, size=None, dtype=int):
        return _integers(self._g, low, high, size, dtype, False, False)

    def random_integers(self, low, high=None, size=None):
        if high is None:
            low, high = 1, low
        _warnings.warn(f"This function is deprecated. Please call randint({low}, {high} + 1) instead",
                       DeprecationWarning, stacklevel=2)
        return self.randint(low, int(high) + 1, size)

    def shuffle(self, x):
        # (a read-only array refused before any draw, in NumPy's words)
        if isinstance(x, _np.ndarray) and not x.flags.writeable:
            raise ValueError("array is read-only")
        n = len(x)
        # (a writable 1-D array: the same swaps, from the same draws, made on its storage at once)
        if type(x) is _np.ndarray and x.ndim == 1 and _r.shuffle_1d(self._g, x, False):
            return
        if isinstance(x, _np.ndarray) and x.size == 0:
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
        if isinstance(x, (int, _np.integer)):
            arr = _np.arange(x, dtype=float if isinstance(x, _np.uint64) else _np.int64)
            self.shuffle(arr)
            return arr
        arr = _np.asarray(x)
        if arr.ndim < 1:
            raise IndexError("x must be an integer or at least 1-dimensional")
        if arr.ndim == 1:
            arr = _np.array(arr)
            self.shuffle(arr)
            return arr
        idx = _np.arange(arr.shape[0])
        self.shuffle(idx)
        return arr[idx]

    def choice(self, a, size=None, replace=True, p=None):
        # (draws with replacement from a 1-D real or string array: the indices randint draws, the same stream, gathered
        # at once)
        pop = _np.asarray(a)
        if replace and p is None and size is not None:
            if type(pop) is _np.ndarray and pop.ndim == 1 and pop.dtype.kind in "biufU" and len(pop):
                size = _choice_size(size)
                r = _r.choice_take(self._g, pop, size, False)
                if r is not None:
                    return r
        n = _population(pop, a, size, None, ("a must be 1-dimensional or an integer",
                                           "a must be greater than 0 unless no samples are taken",
                                           "'a' cannot be empty unless no samples are taken"))
        if p is not None:
            p = _probabilities(p, n, ("'p' must be 1-dimensional", "'a' and 'p' must have same size",
                                      "probabilities contain NaN", "probabilities are not non-negative",
                                      "probabilities do not sum to 1"))
        shape = _choice_shape(size, None if replace else "Negative dimensions are not allowed")
        k = _math.prod(shape)
        if replace:
            idx = self.randint(0, n, None if size is None else shape) if p is None else _by_p(self.random_sample, p, shape)
        else:
            if k > n:
                raise ValueError("Cannot take a larger sample than population when 'replace=False'")
            idx = self.permutation(n)[:k].reshape(shape) if p is None else _found(self.random_sample, p, shape, k)
        return _chosen(pop, idx, size, 0)

    def bytes(self, length):
        # (as NumPy's: (length - 1) / 4 + 1 whole uint32 draws, the division C's, toward zero, so a length of 0 or
        # -1 still draws one word; their little-endian bytes then cut to length as a Python slice)
        length = _bytes_length(length)
        n = _bytes_words(length)
        words = self.randint(0, 4294967296, size=n, dtype=_np.uint32).tolist()
        return b"".join(int(w).to_bytes(4, "little") for w in words)[:length]


def _choice_size(size):
    # (NumPy's choice multiplies the dimensions as C longs before it reads them: an int past 64 bits is refused there)
    for d in size if isinstance(size, (list, tuple)) else (size,):
        if isinstance(d, int) and not -2 ** 63 <= d < 2 ** 64:
            raise OverflowError("Python int too large to convert to C long")
    return _size(size)


def _choice_shape(size, message):
    # (without replacement, NumPy checks the count's sign, in words of its own, before it makes an array)
    shape = () if size is None else _choice_size(size)
    if any(d < 0 for d in shape):
        raise ValueError(message if message and _math.prod(shape) < 0 else "negative dimensions are not allowed")
    return shape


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


def _fill(name, draws, g, size, dtype, out):
    """draws[0]'s float64 or draws[1]'s float32 stream, into out where it is given: in the order out has in memory, C's
    or Fortran's, as NumPy fills it."""
    if out is None and dtype is _np.float64:
        return draws[0](g, size)
    dt = _np.dtype(dtype)
    if dt != _np.float64 and dt != _np.float32:
        raise TypeError("Unsupported dtype %r for %s" % (dt, name))
    draw = draws[dt == _np.float32]
    if out is None:
        return draw(g, size)
    if not isinstance(out, _np.ndarray):
        raise TypeError(f"out must be an ndarray, not {type(out).__name__}")
    flags = out.flags
    if not (flags.writeable and (flags.c_contiguous or flags.f_contiguous)):
        raise ValueError("Supplied output array must be contiguous, writable, aligned, and in machine byte-order.")
    if out.dtype != dt:
        raise TypeError(f"Supplied output array has the wrong type. Expected {dt}, got {out.dtype}")
    if size is not None:
        try:
            shape = tuple(size)
        except TypeError:
            shape = (size,)
        if shape != out.shape:
            raise ValueError("size must match out.shape when used together")
    memory = out if flags.c_contiguous else out.T
    memory[...] = draw(g, memory.shape)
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


def _entropy_words(x):
    """A seed as uint32 words (_coerce_to_uint32_array): an integer's, least significant first, or those of a sequence's
    elements, one after another."""
    if isinstance(x, str):
        if x.startswith("0x"):
            x = int(x, 16)
        elif _re.match(r"[0-9]+$", x):
            x = int(x)
        else:
            raise ValueError("unrecognized seed string")
    if isinstance(x, (int, _np.integer)) and not isinstance(x, _np.bool_):
        x = int(x)
        if x < 0:
            raise ValueError("expected non-negative integer")
        return _r.seed_words(x)
    if isinstance(x, (float, _np.inexact)):
        raise TypeError("seed must be integer")
    len(x)  # (as NumPy: a TypeError for one without a length)
    words = []
    for v in x:
        if hasattr(v, "__len__") and not isinstance(v, str):
            raise TypeError("SeedSequence does not accept nested sequences.")
        words += _entropy_words(v)
    return words


class SeedSequence:
    """Entropy mixed into the initial state of bit generators, as NumPy mixes it, and spawned into independent
    children."""

    def __init__(self, entropy=None, *, spawn_key=(), pool_size=4, n_children_spawned=0):
        if pool_size < 4:
            raise ValueError("The size of the entropy pool should be at least 4")
        if entropy is None:
            if _cell_seed():
                # (each generator of a reactive cell's run has its own stream)
                s = _cell_seed()
                s[2][0] += 1
                entropy = list(s[1]) + [s[2][0]]
            else:
                import os
                entropy = int.from_bytes(os.urandom(4 * pool_size), "little")
        elif not isinstance(entropy, (int, _np.integer, list, tuple, range, _np.ndarray)) or isinstance(entropy, _np.bool_):
            raise TypeError(f"SeedSequence expects int or sequence of ints for entropy not {entropy}")
        self.entropy = entropy
        self.spawn_key = tuple(spawn_key)
        self.pool_size = pool_size
        self.n_children_spawned = n_children_spawned
        run, spawned = _entropy_words(entropy), _entropy_words(self.spawn_key)
        if spawned and len(run) < pool_size:
            run += [0] * (pool_size - len(run))
        self._pool = _r.seed_pool(run + spawned, pool_size)

    @property
    def pool(self):
        return _np.array(self._pool, dtype=_np.uint32)

    @property
    def state(self):
        return {k: getattr(self, k) for k in ("entropy", "spawn_key", "pool_size", "n_children_spawned")
                if getattr(self, k) is not None}

    def __repr__(self):
        lines = [f"{type(self).__name__}(", f"    entropy={self.entropy!r},"]
        if self.spawn_key:
            lines.append(f"    spawn_key={self.spawn_key!r},")
        if self.pool_size != 4:
            lines.append(f"    pool_size={self.pool_size!r},")
        if self.n_children_spawned != 0:
            lines.append(f"    n_children_spawned={self.n_children_spawned!r},")
        return "\n".join(lines + [")"])

    def generate_state(self, n_words, dtype=_np.uint32):
        dt = _np.dtype(dtype)
        if dt == _np.uint32:
            return _np.array(_r.seed_state(self._pool, _operator.index(n_words)), dtype=_np.uint32)
        if dt != _np.uint64:
            raise ValueError("only support uint32 or uint64")
        # (refused by name where a word is one a uint64 array can't hold here)
        w = _r.seed_state(self._pool, 2 * _operator.index(n_words))
        return _np.array([lo | hi << 32 for lo, hi in zip(w[::2], w[1::2])], dtype=_np.uint64)

    def spawn(self, n_children):
        if n_children < 0:
            raise ValueError("n_children must be non-negative")
        first = self.n_children_spawned
        self.n_children_spawned += n_children
        return [type(self)(self.entropy, spawn_key=self.spawn_key + (i,), pool_size=self.pool_size)
                for i in range(first, first + n_children)]


class BitGenerator:
    """The base of the bit generators: a stream that Generators and a RandomState can share."""

    def __init__(self, seed=None):
        if type(self) is BitGenerator:
            raise NotImplementedError("BitGenerator is a base class and cannot be instantized")
        self._seed_seq = seed if isinstance(seed, SeedSequence) else SeedSequence(seed)
        self._g = self._seeded()

    @property
    def seed_seq(self):
        return self._seed_seq

    def spawn(self, n_children):
        if n_children < 0:
            raise ValueError("n_children must be non-negative")
        if self._seed_seq is None:
            raise TypeError("The underlying SeedSequence does not implement spawning.")
        return [type(self)(seed=s) for s in self._seed_seq.spawn(n_children)]

    def random_raw(self, size=None, output=True):
        """The generator's next words, as they are."""
        if output:
            return _r.random_raw(self._g, size)
        _r.skip_raw(self._g, 1 if size is None else int(_np.asarray(size).sum()))
        return None

    def __reduce__(self):
        return _rebuilt_bit_generator, (type(self), self._seed_seq, self._raw_state())

    def _state_dict(self, value):
        # (a new state, checked)
        if not isinstance(value, dict):
            raise TypeError("state must be a dict")
        name = type(self).__name__
        if value.get("bit_generator", "") != name:
            raise ValueError(f"state must be for a {name} {'RNG' if name == 'PCG64' else 'PRNG'}")
        return value


def _rebuilt_bit_generator(cls, seed_seq, state):
    # (pickle and copy.deepcopy)
    b = cls.__new__(cls)
    b._seed_seq = seed_seq
    b._g = b._blank()
    b._set_raw_state(state)
    return b


def _rebuilt_random_state(bit_generator, has_gauss, gauss):
    r = RandomState(bit_generator)
    _r.set_gauss(r._aug, has_gauss, gauss)
    return r


class MT19937(BitGenerator):
    """The Mersenne Twister, seeded by a SeedSequence (RandomState seeds its own in the older way)."""

    def __new__(cls, *args, **kwargs):
        self = object.__new__(cls)
        self._seed_seq, self._g = None, self._blank()
        return self

    @staticmethod
    def _blank():
        return _r.mt19937(0)

    def _seeded(self):
        return _r.mt19937_words(_r.seed_state(self._seed_seq._pool, 624))

    def _raw_state(self):
        return _r.get_state(self._g)

    def _set_raw_state(self, state):
        _r.set_state(self._g, *state)

    def _legacy_seeding(self, seed):
        if seed is None and _cell_seed():
            # (a reactive notebook's cell: from the cell's seed, one stream per request of the run)
            s = _cell_seed()
            s[2][0] += 1
            seed = list(s[1]) + [s[2][0]]
        if seed is None:
            words = _r.seed_state(SeedSequence()._pool, 624)
            _r.set_state(self._g, [0x80000000] + words[1:], 624)
            self._seed_seq = None
            return
        if hasattr(seed, "squeeze"):
            seed = seed.squeeze()
        try:
            n = _operator.index(seed)
        except TypeError:
            n = None
        if n is not None:
            if n > 2**32 - 1 or n < 0:
                raise ValueError("Seed must be between 0 and 2**32 - 1")
        else:
            a = _np.asarray(seed)
            if a.size == 0:
                raise ValueError("Seed must be non-empty")
            if not _safe_cast(a.dtype, _np.int64):
                raise _cast_error(a, "int64")
            if a.ndim != 1:
                raise ValueError("Seed array must be 1-d")
            n = a.tolist()
            if any(x > 2**32 - 1 or x < 0 for x in n):
                raise ValueError("Seed must be between 0 and 2**32 - 1")
        _r.mt19937_legacy_seed(self._g, n)
        self._seed_seq = None

    @property
    def state(self):
        key, pos = _r.get_state(self._g)[:2]
        return {"bit_generator": type(self).__name__, "state": {"key": _np.array(key, dtype=_np.uint32), "pos": pos}}

    @state.setter
    def state(self, value):
        if isinstance(value, tuple):
            if value[0] != "MT19937" or len(value) not in (3, 5):
                raise ValueError("state is not a legacy MT19937 state")
            value = {"bit_generator": "MT19937", "state": {"key": value[1], "pos": value[2]}}
        value = self._state_dict(value)["state"]
        # (NumPy reads the key's first 624 words: a shorter key is refused, never set in part)
        key, pos = _np.asarray(value["key"]), value["pos"]
        if key.ndim != 1:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        if len(key) < 624:
            raise IndexError(f"index {len(key)} is out of bounds for axis 0 with size {len(key)}")
        _r.set_state(self._g, key[:624].tolist(), _c_int(pos))


class PCG64(BitGenerator):
    """A PCG64 stream that can be shared by multiple Generators."""

    @staticmethod
    def _blank():
        return _r.pcg64([0] * 8)

    def _seeded(self):
        return _r.pcg64(_r.seed_state(self._seed_seq._pool, 8))

    def _raw_state(self):
        return _r.pcg_state(self._g)

    def _set_raw_state(self, state):
        _r.pcg_set_state(self._g, *state)

    @property
    def state(self):
        state, inc, has_uint32, uinteger = _r.pcg_state(self._g)
        return {"bit_generator": type(self).__name__, "state": {"state": state, "inc": inc},
                "has_uint32": has_uint32, "uinteger": uinteger}

    @state.setter
    def state(self, value):
        self._state_dict(value)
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


def _wide_words(x, name, n):
    # (a key or counter of Philox: an integer below 2**(64 n), or n words)
    if _np.shape(x) == ():
        x = int(x)
        if x < 0 or x >= 2**(64 * n):
            raise ValueError(f"{name} must be positive and less than 2**{64 * n}.")
        return x
    if len(x) != n:
        raise ValueError(f"{name} must have {n} elements when using array form")
    return sum(_operator.index(w) % 2**64 << 64 * i for i, w in enumerate(x))


class Philox(BitGenerator):
    """The counter-based generator Philox 4x64 of 10 rounds."""

    def __init__(self, seed=None, counter=None, key=None):
        if seed is not None and key is not None:
            raise ValueError("seed and key cannot be both used")
        self._start = (0 if counter is None else counter, key)
        BitGenerator.__init__(self, seed)
        del self._start

    @staticmethod
    def _blank():
        return _r.philox(0, 0)

    def _seeded(self):
        counter, key = self._start
        if key is None:
            words = _r.seed_state(self._seed_seq._pool, 4)
            key = sum(w << 32 * i for i, w in enumerate(words))
        else:
            key = _wide_words(key, "key", 2)
            self._seed_seq = None
        self._key = key
        return _r.philox(key, _wide_words(counter, "counter", 4))

    def _raw_state(self):
        return [self._key] + _r.philox_state(self._g)

    def _set_raw_state(self, state):
        self._key = state[0]
        self._g = _r.philox(state[0], 0)
        _r.philox_set_state(self._g, *state[1:])

    @property
    def state(self):
        raise NotImplementedError("Philox.state: its uint64 arrays hold values past 2**53, which are not supported yet")

    @state.setter
    def state(self, value):
        self._state_dict(value)
        raise NotImplementedError("Philox.state: its uint64 arrays hold values past 2**53, which are not supported yet")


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
    """Draw samples from a bit generator's stream."""

    def __init__(self, bit_generator):
        if isinstance(bit_generator, type) and issubclass(bit_generator, BitGenerator):
            raise ValueError("Invalid bit generator. The bit generator must be instantiated.")
        if not isinstance(bit_generator, BitGenerator):
            raise AttributeError(f"'{type(bit_generator).__name__}' object has no attribute 'capsule'")
        self._bit_generator = bit_generator
        self._g = bit_generator._g

    @property
    def bit_generator(self):
        return self._bit_generator

    def __repr__(self):
        return f"{self} at 0x{id(self):X}"

    def __str__(self):
        return f"{type(self).__name__}({type(self._bit_generator).__name__})"

    def __reduce__(self):
        return Generator, (self._bit_generator,)

    def spawn(self, n_children):
        return [type(self)(g) for g in self._bit_generator.spawn(n_children)]

    def random(self, size=None, dtype=_np.float64, out=None):
        return _fill("random", (_r.doubles, _r.floats), self._g, size, dtype, out)

    def integers(self, low, high=None, size=None, dtype=_np.int64, endpoint=False):
        return _integers(self._g, low, high, size, dtype, True, endpoint)

    def uniform(self, low=0.0, high=1.0, size=None):
        return _uniform(self._g, low, high, size, "high - low range exceeds valid bounds", _NONNEG)

    def standard_normal(self, size=None, dtype=_np.float64, out=None):
        return _fill("standard_normal", (_r.zig_normal, _r.zig_normal_f), self._g, size, dtype, out)

    def normal(self, loc=0.0, scale=1.0, size=None):
        return _scaled(_r.zig_normal, self._g, (loc, "", None), (scale, "scale", _NONNEG), size)

    def standard_exponential(self, size=None, dtype=_np.float64, method="zig", out=None):
        draws = (_r.zig_exponential, _r.zig_exponential_f) if method == "zig" else (_r.inv_exponential, _r.inv_exponential_f)
        return _fill("standard_exponential", draws, self._g, size, dtype, out)

    def exponential(self, scale=1.0, size=None):
        return _scaled(_r.zig_exponential, self._g, None, (scale, "scale", _NONNEG), size)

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
        if scalar and size is None:
            return _r.hypergeometric(self._g, *counts)
        shape, counts = _fit(size, [_np.asarray(x) for x in counts])
        return _r.hypergeometric_array(self._g, _np.empty(shape, dtype=_np.int64), *counts)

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
        if replace and p is None and type(size) is int and 0 < size < 2 ** 63 and type(pop) is _np.ndarray and pop.ndim == 1 \
                and type(axis) is int and (axis == 0 or axis == -1) and pop.shape[0] > 0:
            r = _r.choice_take(self._g, pop, [size], True)
            if r is not None:
                return r
        n = _population(pop, a, size, axis, (
            "a must be a sequence or an integer, not %s", "a must be a positive integer unless no samples are taken",
            "a cannot be empty unless no samples are taken"))
        if p is not None:
            p = _probabilities(p, n, ("p must be 1-dimensional", "a and p must have same size",
                                      "Probabilities contain NaN", "Probabilities are not non-negative",
                                      "Probabilities do not sum to 1. See Notes section of docstring for more information."))
        shape = _choice_shape(size, None)
        # (draws with replacement from a 1-D real or string array: the indices integers draws, the same stream,
        # gathered at once)
        if replace and p is None and size is not None and n > 0 and type(pop) is _np.ndarray and pop.ndim == 1 \
                and pop.dtype.kind in "biufU":
            r = _r.choice_take(self._g, pop, shape, True)
            if r is not None:
                return r
        k = _math.prod(shape)
        if replace:
            idx = self.integers(0, n, None if size is None else shape) if p is None else _by_p(self.random, p, shape)
        else:
            if k > n:
                raise ValueError("Cannot take a larger sample than population when replace is False")
            idx = _r.choice_noreplace(self._g, n, k, bool(shuffle)).reshape(shape) if p is None \
                else _found(self.random, p, shape, k)
        return _chosen(pop, idx, size, axis)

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
    if isinstance(seed, RandomState):
        return Generator(seed._bit_generator)
    return Generator(seed if isinstance(seed, BitGenerator) else PCG64(seed))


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


def get_bit_generator():
    return _global._bit_generator


def set_bit_generator(bitgen):
    if not isinstance(bitgen, BitGenerator):
        raise AttributeError(f"'{type(bitgen).__name__}' object has no attribute 'capsule'")
    _global._initialize_bit_generator(bitgen)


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
                 "gamma", "standard_gamma", "randint", "random_integers", "shuffle", "permutation", "choice",
                 "get_bit_generator", "set_bit_generator"):
        setattr(m, name, globals()[name])
    sys.modules["numpy.random.mtrand"] = m
    return m


mtrand = _mtrand_module()


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
