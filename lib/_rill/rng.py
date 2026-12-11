"""R's random numbers (design/rill.md section 5.4): set.seed, runif and rnorm with R 4.5.3's default kinds, the
Mersenne-Twister and Inversion (rill-tests/rng/).  Fitted from R as a black box, from .Random.seed and the draws.

The generator's state is the global environment's .Random.seed, as in R: read before each call's draws, written
back after them, so saving and restoring it replays a stream.  It is c(code, position, 624 words): the code is
kind + 100 * normal kind + 10000 * sample kind (10403 by default), the position is the index of the next word to
temper (624: generate first).  The words are the runtime's MT19937 (src/runtime/numpy_random.ts, the same generator
NumPy's legacy RandomState uses), or the same generation in Python outside the CLI.

- set.seed(s): s = seed mod 2^32, 50 rounds of s = 69069 s + 1, then 625 more, each giving a word; the first word is
  replaced by the position 624.
- A uniform is a 32-bit output times 2^-32; 0 is moved to about 0.5 / (2^32 - 1), inside (0, 1).
- A normal is qnorm(u / 2^27), where u = floor(2^27 u1) + u2 for two uniforms u1 and u2.

Refused: the other kinds (RNGkind, set.seed(kind =) and a .Random.seed of another kind's code), and a position R
reads outside the state (negative or NA).
"""

import math

from .eval import NotSupported, RError
from .values import MISSING, NULL, RList, RVector
from . import mem

N = 624
CODE = 10403
INV_2_32 = 2.0 ** -32
FIX_LOW = 0.5 * 2.328306437080797e-10  # (1 / (2^32 - 1) to 16 digits, halved: R 4.5.3)
BIG = 134217728.0

try:
    import _nprandom
except ImportError:  # (CPython, outside the CLI)
    _nprandom = None


class _MT:
    """The Mersenne-Twister from 624 words and a position, drawing 32-bit outputs."""

    def __init__(self, words, pos):
        if _nprandom is not None:
            self.g = _nprandom.mt19937(0)
            _nprandom.set_state(self.g, words, pos, 0, 0.0)
        else:
            self.key, self.pos = list(words), pos

    def next32(self):
        if _nprandom is not None:
            return _nprandom.next32(self.g)
        k = self.key
        if self.pos >= N:
            # (CPython, outside the CLI: the same generation, in Python)
            for i in range(N):
                y = (k[i] & 0x80000000) | (k[(i + 1) % N] & 0x7FFFFFFF)
                k[i] = k[(i + 397) % N] ^ (y >> 1) ^ (0x9908B0DF if y & 1 else 0)
            self.pos = 0
        y = k[self.pos]
        self.pos += 1
        y ^= y >> 11
        y ^= (y << 7) & 0x9D2C5680
        y ^= (y << 15) & 0xEFC60000
        return (y ^ (y >> 18)) & 0xFFFFFFFF

    def state(self):
        if _nprandom is not None:
            key, pos, _, _ = _nprandom.get_state(self.g)
            return list(key), pos
        return list(self.key), self.pos


def _scramble(seed):
    """set.seed's words for a seed."""
    s = seed % 4294967296
    for _ in range(50):
        s = (69069 * s + 1) % 4294967296
    words = []
    for _ in range(N + 1):
        s = (69069 * s + 1) % 4294967296
        words.append(s)
    return words[1:]


def _sgenrand(seed):
    """The 1998 Mersenne-Twister seeding, which R uses for the position 625."""
    words = []
    for _ in range(N):
        a = seed & 0xFFFF0000
        seed = (69069 * seed + 1) & 0xFFFFFFFF
        a |= (seed & 0xFFFF0000) >> 16
        seed = (69069 * seed + 1) & 0xFFFFFFFF
        words.append(a)
    return words


def _random_seed():
    """A seed for an unseeded stream, from Sagebrush's random module (R seeds from the time and the process id; Rill
    doesn't read the clock, design section 9): true entropy, or in a reactive notebook's cell the cell's seed, so a
    rerun draws the same stream, as Python's random does there."""
    import random
    return random.Random().getrandbits(32)


def _signed(w):
    return w - 4294967296 if w >= 2147483648 else w


class _State:
    """The session's generator, read from .Random.seed and written back by put()."""

    def __init__(self, sess, call):
        self.sess = sess
        self.code = CODE
        v = sess.globals.get(".Random.seed")
        if v is None:
            self._fresh()
            return
        if not isinstance(v, RVector) or v.type != "integer":
            kind = "NULL" if v is NULL else v.type if isinstance(v, (RVector, RList)) else None
            if kind is None:
                raise NotSupported("a .Random.seed of this kind of value")
            sess.warn("'.Random.seed' is not an integer vector but of type '%s', so ignored" % kind, call)
            self._fresh()
            return
        code = v.data[0] if v.data else None
        if code is None or not 0 <= code <= 11000:
            return self._ignored("'.Random.seed[1]' is not a valid integer, so ignored", call)
        if (code % 10000) // 100 > 5:
            return self._ignored("'.Random.seed[1]' is not a valid Normal type, so ignored", call)
        kind = code % 100
        if kind > 7:
            return self._ignored("'.Random.seed[1]' is not a valid RNG kind so ignored", call)
        if kind == 5:
            return self._ignored("'.Random.seed[1] = 5' but no user-supplied generator, so ignored", call)
        if kind != 3:
            raise NotSupported("random numbers from a .Random.seed of another RNG kind than Mersenne-Twister")
        if len(v.data) < N + 2:
            raise RError("'.Random.seed' has wrong length", call)
        words = [2147483648 if w is None else w % 4294967296 for w in v.data[2:N + 2]]
        if not any(words):
            # (a state of zeros is replaced by a new seed, silently, R 4.5.3)
            self._fresh()
            return
        pos = v.data[1]
        if pos is None or pos < 0:
            raise NotSupported("a .Random.seed whose position is negative or NA")
        if pos == N + 1:
            words, pos = _sgenrand(4357), N
        elif pos == 0 or pos > N:
            pos = N
        self.code = code
        self.mt = _MT(words, pos)

    def _ignored(self, message, call):
        self.sess.warn(message, call)
        self._fresh()

    def _fresh(self):
        self.mt = _MT(_scramble(_random_seed()), N)

    def normal_kind(self):
        return (self.code % 10000) // 100

    def unif(self):
        x = self.mt.next32() * INV_2_32
        return FIX_LOW if x <= 0.0 else x

    def norm(self):
        u = self.unif()
        u = int(BIG * u) + self.unif()
        from .dist import _qnorm_std
        return _qnorm_std(u / BIG, True, False)

    def put(self):
        words, pos = self.mt.state()
        self.sess.globals[".Random.seed"] = RVector("integer", [self.code, pos] + [_signed(w) for w in words])


def _put_seed(sess, seed, code=CODE):
    words = _scramble(seed)
    sess.globals[".Random.seed"] = RVector("integer", [code, N] + [_signed(w) for w in words])


def set_seed(sess, call, args):
    a = dict(args)
    for name in ("kind", "normal.kind", "sample.kind"):
        if a.get(name, MISSING) not in (MISSING, NULL):
            raise NotSupported("set.seed(%s =)" % name)
    from .base import _integer_scalar
    if a["seed"] is NULL:
        # (set.seed(NULL) seeds afresh, as at a session's first draw)
        seed = _random_seed()
    else:
        seed, warning = _integer_scalar(a["seed"])
        if warning:
            sess.warn(warning, call)
        if seed is None:
            raise RError("supplied seed is not a valid integer", call)
    # (the kinds are kept from a .Random.seed of the default generator)
    v = sess.globals.get(".Random.seed")
    code = CODE
    if isinstance(v, RVector) and v.type == "integer" and v.data and v.data[0] is not None and \
            0 <= v.data[0] <= 11000 and v.data[0] % 100 == 3 and (v.data[0] % 10000) // 100 <= 5:
        code = v.data[0]
    _put_seed(sess, seed, code)
    sess.visible = False
    return NULL


def _count(sess, v, call):
    """How many draws n asks for: its value when it has one element, else its length (NULL is an error)."""
    if isinstance(v, (RVector, RList)) and len(v.data) != 1:
        return len(v.data)
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "character"):
        if isinstance(v, RVector) and v.type == "complex":
            raise NotSupported("n = of a complex value")
        raise RError("invalid arguments", call)
    e = v.data[0]
    if v.type == "character" and e is not None:
        from .access import _parse_number
        e = _parse_number(e)
        if e is False:
            sess.warn("NAs introduced by coercion", call)
            e = None
    if e is None or e != e or e < 0 or math.isinf(e):
        raise RError("invalid arguments", call)
    return int(e)


def _param(v, call):
    """A numeric parameter's values as floats (NA as NaN)."""
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or \
            (cls is not None and "factor" in cls.data):
        raise RError("invalid arguments", call)
    return [math.nan if e is None else float(e) for e in v.data]


def _draws(sess, call, args, defaults, one):
    a = dict(args)
    n = _count(sess, a["n"], call)
    ps = [_param(a[name], call) if a.get(name, MISSING) is not MISSING else [d] for name, d in defaults]
    with mem.reserve(n, "double"):
        if n == 0:
            return RVector("double", [])
        if any(not p for p in ps):
            # (a parameter of length 0: NA, with R's warning)
            sess.warn("NAs produced", call)
            return RVector("double", [None] * n)
        st = _State(sess, call)
        out = []
        bad = False
        for i in range(n):
            r = one(st, *[p[i % len(p)] for p in ps])
            if r != r:
                bad = True
            out.append(r)
        st.put()
        if bad:
            sess.warn("NAs produced", call)
        return RVector("double", out)


def _unif(st, a, b):
    if not (math.isfinite(a) and math.isfinite(b)) or b < a:
        return math.nan
    if a == b:
        return a
    return a + (b - a) * st.unif()


def _norm(st, mu, sigma):
    if mu != mu or not math.isfinite(sigma) or sigma < 0:
        return math.nan
    if sigma == 0 or not math.isfinite(mu):
        return mu
    if st.normal_kind() != 4:
        raise NotSupported("rnorm() with another normal.kind than Inversion")
    return mu + sigma * st.norm()


def runif(sess, call, args):
    return _draws(sess, call, args, [("min", 0.0), ("max", 1.0)], _unif)


def rnorm(sess, call, args):
    return _draws(sess, call, args, [("mean", 0.0), ("sd", 1.0)], _norm)


ENTRIES = {"set.seed": set_seed, "runif": runif, "rnorm": rnorm}
