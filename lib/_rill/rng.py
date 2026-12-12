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
    """A word as .Random.seed holds it: a signed integer, the pattern 0x80000000 being NA, as in R."""
    if w == 2147483648:
        return None
    return w - 4294967296 if w > 2147483648 else w


def _type_name(sess, v):
    """R's typeof() of a value, for the warning about a .Random.seed that isn't an integer vector."""
    if v is NULL:
        return "NULL"
    if isinstance(v, (RVector, RList)):
        return v.type
    from .base import typeof_
    return typeof_(sess, None, [(None, v)]).data[0]


def _kind(sess, call):
    """The session's kind code (kind + 100 * normal kind + 10000 * sample kind), read from .Random.seed[1] as R
    reads it: (code, the seed vector or None when there is none).  The kinds are the session's, kept when
    .Random.seed is removed.  An ignored .Random.seed is R's warning, and a fresh seed with the default kinds is
    written at once, so the next read doesn't warn again."""
    v = sess.globals.get(".Random.seed")
    if v is None:
        return getattr(sess, "rng_code", CODE), None
    message = None
    if not isinstance(v, RVector) or v.type != "integer":
        message = "'.Random.seed' is not an integer vector but of type '%s', so ignored" % _type_name(sess, v)
    else:
        code = v.data[0] if v.data else None
        if code is None or not 0 <= code <= 11000:
            message = "'.Random.seed[1]' is not a valid integer, so ignored"
        elif (code % 10000) // 100 > 5:
            message = "'.Random.seed[1]' is not a valid Normal type, so ignored"
        elif code % 100 > 7:
            message = "'.Random.seed[1]' is not a valid RNG kind so ignored"
        elif code % 100 == 5:
            message = "'.Random.seed[1] = 5' but no user-supplied generator, so ignored"
        elif code % 100 != 3:
            raise NotSupported("a .Random.seed of another RNG kind than Mersenne-Twister")
    if message is not None:
        sess.warn(message, call)
        sess.rng_code = CODE
        _put_seed(sess, _random_seed())
        return CODE, sess.globals[".Random.seed"]
    sess.rng_code = code
    return code, v


class _State:
    """The session's generator, read from .Random.seed and written back by put()."""

    def __init__(self, sess, call):
        self.sess = sess
        self.code, v = _kind(sess, call)
        if v is None:
            self._fresh()
            return
        if len(v.data) < N + 2:
            raise RError("'.Random.seed' has wrong length", call)
        words = [2147483648 if w is None else w % 4294967296 for w in v.data[2:N + 2]]
        if not any(words):
            # (a state of zeros is replaced by a new seed, silently, its kinds kept, R 4.5.3)
            self._fresh()
            return
        pos = v.data[1]
        if pos is None or pos < 0:
            raise NotSupported("a .Random.seed whose position is negative or NA")
        if pos == N + 1:
            words, pos = _sgenrand(4357), N
        elif pos == 0 or pos > N:
            pos = N
        self.mt = _MT(words, pos)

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
        # (u / 2^27 can round to 1: qnorm's boundary, Inf, R 4.5.3)
        from .dist import qnorm
        return qnorm(u / BIG, 0.0, 1.0, True, False)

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
    # (the session's kinds are kept, as R keeps them, with R's warnings for an invalid .Random.seed)
    code, _ = _kind(sess, call)
    _put_seed(sess, seed, code)
    sess.visible = False
    return NULL


XLEN_MAX = 4503599627370496  # 2^52: R's longest vector


def _count(sess, v, call):
    """How many draws n asks for: its value when it has one element, else its length (NULL is an error)."""
    if isinstance(v, (RVector, RList)) and len(v.data) != 1:
        return len(v.data)
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "character", "complex"):
        raise RError("invalid arguments", call)
    e = v.data[0]
    if v.type == "character" and e is not None:
        from .access import _parse_number
        e = _parse_number(e)
        if e is False:
            sess.warn("NAs introduced by coercion", call)
            e = None
    elif v.type == "complex" and e is not None:
        if e.imag != 0 and e.imag == e.imag:
            sess.warn("imaginary parts discarded in coercion", call)
        e = e.real
    if e is None or e != e or e < 0 or e > XLEN_MAX:
        raise RError("invalid arguments", call)
    return int(e)


def _param(v, call):
    """A numeric parameter's values, checked but not copied (each element is read as a float when drawn)."""
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or \
            (cls is not None and "factor" in cls.data):
        raise RError("invalid arguments", call)
    return v.data


def _at(p, i):
    e = p[i % len(p)]
    return math.nan if e is None else float(e)


def _draws(sess, call, args, defaults, one):
    a = dict(args)
    # (the parameters are checked before n is read: an invalid one is R's error without n's coercion warning)
    ps = [_param(a[name], call) if a.get(name, MISSING) is not MISSING else [d] for name, d in defaults]
    n = _count(sess, a["n"], call)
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
            r = one(st, *[_at(p, i) for p in ps])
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
