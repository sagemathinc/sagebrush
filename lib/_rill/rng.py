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

Refused: the other kinds (RNGkind, set.seed(kind =) and a .Random.seed of another kind's code), and a position that is
negative, NA or 625.
"""

import math

from .eval import PLAIN, NotSupported, RError, plain_call
from .values import MISSING, NULL, PartNA, RList, RVector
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
            raise NotSupported("a .Random.seed whose position is 625")
        if pos == 0 or pos > N:
            # (from N on, the generator makes the next N words before it tempers one: Matsumoto and Nishimura, "Mersenne
            # Twister", ACM Trans. Model. Comput. Simul. 8 (1998), 3-30, whose index then starts again at 0.  A
            # position of 0 draws as 624 does: rill-tests/rng/test_2.R, positions, 0, 624, 626 and 700)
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

    def index(self, n):
        """An index below n, a whole number up to 4.5e15, by the sample kind (?RNGkind names the two).  The cases are
        those of rill-tests/rng/test_3.R and test_5.R.

        Rounding: floor(n X) for a uniform X (Ottoboni and Stark, "Random problems with R", arXiv:1809.06520v3, p. 1);
        for n "larger than the largest integer" (?sample) X is made of two uniforms, (floor(U R1) + R2) / U with
        U = 2^25 (the same, p. 3): rounding-at-the-integer-range, 2147483647 takes one uniform and 2147483648 two.

        Rejection: k random bits, drawn again while the number they make isn't below n (Ottoboni and Stark, p. 2;
        M. E. O'Neill, "Efficiently Generating a Number in a Range", pcg-random.org, 2018, "Bitmask with Rejection":
        the bits above the lowest k are masked off).  They come in blocks of 16 bits (L. Tierney, R-devel, 19 February
        2019), floor(65536 u), the first block the highest: with the first one the lowest, or with the highest k bits
        kept, index-bits is another.  _blocks() says how many blocks."""
        if self.code // 10000 == 0:
            if n > _INT_MAX:
                r = self.unif()
                return math.floor(n * ((math.floor(33554432.0 * r) + self.unif()) / 33554432.0))
            return math.floor(n * self.unif())
        if n == 0:
            # (a population below 1: element 1 without a uniform; 1 itself uses one: rng/test_5.R, populations-below-one)
            return 0
        mask = (1 << _kept_bits(n)) - 1
        blocks = _blocks(n)
        while True:
            v = 0
            for _ in range(blocks):
                v = 65536 * v + math.floor(65536.0 * self.unif())
            v &= mask
            if v < n:
                return v

    def put(self):
        words, pos = self.mt.state()
        self.sess.globals[".Random.seed"] = RVector("integer", [self.code, pos] + [_signed(w) for w in words])


def _kept_bits(n):
    """The least k with 2^k >= n, as the ceiling of log2(n) taken in doubles.  log2(2^e + j) is e + j / (2^e ln 2) and
    doubles in [32, 64) lie 2^-47 apart, so for j / (2^e ln 2) below half of that it rounds to e, one bit fewer: j = 1
    at e = 49, up to 2 at e = 50 and up to 5 at e = 51 (rill-tests/rng/test_5.R, bits-just-past-a-power-of-two, has
    the j on both sides of each)."""
    k = (n - 1).bit_length()
    if k >= 50 and (n - 2 ** (k - 1)) / math.log(2) < 2.0 ** (k - 49):
        k -= 1
    return k


def _blocks(n):
    """How many uniforms one try takes: k for 2^(16 k - 17) < n <= 2^(16 k - 1) (rill-tests/rng/test_5.R,
    uniforms-per-draw, has n on both sides of each limit)."""
    return (n - 1).bit_length() // 16 + 1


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


_KINDS = ("Wichmann-Hill", "Marsaglia-Multicarry", "Super-Duper", "Mersenne-Twister", "Knuth-TAOCP",
          "user-supplied", "Knuth-TAOCP-2002", "L'Ecuyer-CMRG")
_NORMAL_KINDS = ("Buggy Kinderman-Ramage", "Ahrens-Dieter", "Box-Muller", "user-supplied", "Inversion",
                 "Kinderman-Ramage")
_SAMPLE_KINDS = ("Rounding", "Rejection")


def rngkind(sess, call, args):
    """RNGkind(): the session's kinds, without seeding.  Changing a kind is refused."""
    for name, v in args:
        if v not in (MISSING, NULL):
            raise NotSupported("RNGkind(%s =)" % name)
    code, _ = _kind(sess, call)
    return RVector("character", [_KINDS[code % 100], _NORMAL_KINDS[(code % 10000) // 100], _SAMPLE_KINDS[code // 10000]])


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
    # (a + (b - a) u: L. Devroye, Non-Uniform Random Variate Generation, 1986, II.3, p. 43; rill-tests/rng/test_5.R,
    # runif-order-of-operations, where a (1 - u) + b u, a + (b u - a u) and b - (b - a)(1 - u) differ in the last digit)
    return a + (b - a) * st.unif()


def _norm(st, mu, sigma):
    if mu != mu or not math.isfinite(sigma) or sigma < 0:
        return math.nan
    if sigma == 0 or not math.isfinite(mu):
        return mu
    if st.normal_kind() != 4:
        raise NotSupported("rnorm() with another normal.kind than Inversion")
    # (mean + sd z: Devroye, I.4, example 4.1; rill-tests/rng/test_5.R, rnorm-order-of-operations)
    return mu + sigma * st.norm()


def runif(sess, call, args):
    return _draws(sess, call, args, [("min", 0.0), ("max", 1.0)], _unif)


def rnorm(sess, call, args):
    return _draws(sess, call, args, [("mean", 0.0), ("sd", 1.0)], _norm)


_INT_MAX = 2147483647


def draw(sess, call, n, size, replace, hashed):
    """size indices from 1 to n, by the generator and the sample kind in use, whose state it stores.  n: a whole number
    up to 4.5e15, the population's whole part (0 for one below 1); size: at most n unless replace; hashed: the way of
    useHash = TRUE, for size at most n / 2 without replace.  The caller has checked all of it and holds the result's
    reservation; call is for .Random.seed's own errors."""
    # (the population's pool only when it is drawn from twice or more; the hashed way's taken set, a set entry
    # and its integer per draw)
    temps = [(8 * size, "double")] if hashed else [] if replace or size <= 1 else [(n, "integer")]
    with mem.reserve(0, "integer", *temps):
        st = _State(sess, call)
        out = []
        if replace or size <= 1 and not hashed:
            # (one draw needs no pool: the index is the element itself, below the whole part of n:
            # rill-tests/rng/test_5.R, one-draw-from-a-fractional-population-rounding)
            for _ in range(size):
                out.append(st.index(n) + 1)
        elif hashed:
            # (drawn again while already taken: Devroye, 1986, XII.2.2, p. 613; rill-tests/rng/test_3.R,
            # large-population-hashed)
            seen, again = set(), 0
            while len(out) < size:
                j = st.index(n)
                if j not in seen:
                    seen.add(j)
                    out.append(j + 1)
                    again = 0
                else:
                    # (at most half are taken, so a stream of any quality gives 1000 taken ones in a row with a
                    # chance of 2^-1000; a .Random.seed set by hand to 1, 0, 0, ... does)
                    again += 1
                    if again == 1000:
                        raise NotSupported("sample.int() from a .Random.seed that gives the same numbers again and again")
        else:
            # (each draw from the population left, the last element moved into the drawn one's place: Devroye, 1986,
            # XII.2.1, p. 612; closing the gap instead gives other samples: rill-tests/rng/test_3.R, permutation)
            pool = list(range(n))
            m = n
            for _ in range(size):
                j = st.index(m)
                out.append(pool[j] + 1)
                m -= 1
                pool[j] = pool[m]
        st.put()
        return out


def _sample_error(message, call, via):
    """R's error from sample.int: through sample(), it is under a call of R's own code, so none is shown."""
    if via is None:
        return RError(message, call)
    err = RError(message, PLAIN)
    err.frames = ("sample", "sample.int")
    return err


def _whole(v):
    """A numeric argument's first element as a float (NaN for NA), or None when it isn't a number."""
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or not v.data or cls is not None:
        return None
    e = v.data[0]
    return math.nan if e is None else float(e)


def _replace_flag(v, call, via):
    # (exactly one element: c(FALSE, TRUE) is invalid; a complex one reads as a number, 0i FALSE, R 4.5.3)
    if not isinstance(v, RVector) or len(v.data) != 1:
        raise _sample_error("invalid 'replace' argument", call, via)
    if v.type in ("logical", "integer", "double", "complex"):
        e = v.data[0]
        if e is not None and e == e and not isinstance(e, PartNA):
            return bool(e)
    elif v.type == "character":
        e = v.data[0]
        if e in ("TRUE", "true", "T", "True"):
            return True
        if e in ("FALSE", "false", "F", "False"):
            return False
    raise _sample_error("invalid 'replace' argument", call, via)


_DECIMAL = None
_HEX = None
# (R's largest vector, 2^52: a larger size is "vector size specified is too large", R 4.5.3)
_XLEN_MAX = 4503599627370496.0


def _warn_in(sess, call, via, message):
    sess.warn(message, call if via is None else _sample_error("", call, via).call)


def _string_number(sess, call, e, via):
    """A string size as R reads it (R 4.5.3, black-box): ASCII white space around it dropped; a decimal, a hex
    number (with a p exponent) or inf/infinity/nan in any case; "" is NA quietly; anything else NA with R's
    coercion warning.  A decimal of more than 15 significant digits is refused: R's reading of it isn't
    Python's to the last bit."""
    global _DECIMAL, _HEX
    import re
    if _DECIMAL is None:
        _DECIMAL = re.compile(r"[+-]?(?:([0-9]+)\.?([0-9]*)|\.([0-9]+))(?:[eE][+-]?[0-9]+)?")
        _HEX = re.compile(r"[+-]?0[xX](?:[0-9a-fA-F]+\.?[0-9a-fA-F]*|\.[0-9a-fA-F]+)(?:[pP][+-]?[0-9]+)?")
    if e is None:
        return math.nan
    text = e.strip(" \t\n\r\f\v")
    if text == "":
        return math.nan
    m = _DECIMAL.fullmatch(text)
    if m:
        digits = ((m.group(1) or "") + (m.group(2) or "") + (m.group(3) or "")).lstrip("0").rstrip("0")
        if len(digits) > 15:
            raise NotSupported("sample() and sample.int() with a size string of more than 15 significant digits")
        return float(text)
    if _HEX.fullmatch(text):
        return float.fromhex(text)
    word = text.lower()
    if word.lstrip("+-") in ("inf", "infinity") and word.count("+") + word.count("-") <= 1:
        return -math.inf if word.startswith("-") else math.inf
    if word == "nan":
        return math.nan
    _warn_in(sess, call, via, "NAs introduced by coercion")
    return math.nan


def _size_of(sess, call, size, via):
    """sample.int's size (rill-tests/rng/test_4.R): exactly one element, not logical, complex or a list; a string read
    as a number; NA, NaN, infinities and sizes past 2^52 each with R's error; truncated toward zero (2.9 is 2),
    so what is above -1 draws nothing (-0.5 and -0.9999) and -1 is an error (size-forms)."""
    if not isinstance(size, RVector) or len(size.data) != 1 or size.type in ("logical", "complex"):
        raise _sample_error("invalid 'size' argument", call, via)
    if size.attrs and size.attrs.get("class") is not None:
        raise NotSupported("sample() and sample.int() with this kind of size")
    e = size.data[0]
    if size.type == "character":
        e = _string_number(sess, call, e, via)
    if size.type == "integer" and e is None:
        raise _sample_error("vector size cannot be NA", call, via)
    k = math.nan if e is None else float(e)
    if k != k:
        raise _sample_error("vector size cannot be NA/NaN", call, via)
    if math.isinf(k):
        raise _sample_error("vector size cannot be infinite", call, via)
    if k > _XLEN_MAX:
        raise _sample_error("vector size specified is too large", call, via)
    if k <= -1:
        raise _sample_error("invalid 'size' argument", call, via)
    return int(k) if k > 0 else 0


def _hash_size(sess, call, size, via):
    """The size of the hashed path (rill-tests/rng/test_4.R, large-population-hash-chain): TRUE 1 and FALSE 0, a number
    truncated toward zero (-0.5 draws nothing, -1 is an error), a string read as a number; past the integer range
    NA with R's warning; NA or negative is "invalid 'size' argument"."""
    if size.attrs and size.attrs.get("class") is not None:
        raise NotSupported("sample() and sample.int() with this kind of size")
    e = size.data[0]
    if size.type == "character":
        e = _string_number(sess, call, e, via)
    k = math.nan if e is None else float(e)
    if k == k and (math.isinf(k) or abs(k) >= _INT_MAX + 1):
        _warn_in(sess, call, via, "NAs introduced by coercion to integer range")
        k = math.nan
    if k != k or k <= -1:
        raise _sample_error("invalid 'size' argument", call, via)
    return int(k) if k > 0 else 0


def _sample_int(sess, call, n, size, replace, prob, via=None, hashed=False):
    """sample.int's draws: n (a float), size (an R value or MISSING), replace (an R value or MISSING); prob must
    be NULL; hashed, whether useHash chose the hashed path (_forced).  The result is integer (double past the
    integer range), 1-based."""
    if prob not in (MISSING, NULL):
        raise NotSupported("sample() and sample.int() with prob =")
    if n != n:
        # (an NA population whose useHash is NA is if()'s error, raised by the caller (_forced); one past it, the
        # .Internal's)
        raise _sample_error("invalid first argument", call, via)
    if math.isinf(n):
        sess.warn("NAs introduced by coercion to integer range", call if via is None else _sample_error("", call, via).call)
        raise _sample_error("invalid first argument", call, via)
    # (4.5e15 is accepted, 4.5e15 + 1 isn't: rill-tests/rng/test_3.R, population-bound)
    if n < 0 or n > 4.5e15:
        raise _sample_error("invalid first argument", call, via)
    # (?sample: "Non-integer positive numerical values of n or x will be truncated to the next smallest integer")
    dn, n = n, int(n)
    if hashed:
        rep = False
        k = _hash_size(sess, call, size, via)
        if k > dn / 2:
            raise NotSupported("sample.int()'s hashed path for a size over n/2")
    else:
        # (size is checked before replace, R 4.5.3: sample.int(5, c(NA, 2), c(FALSE, TRUE)) is the size's error)
        k = int(dn) if size is MISSING else _size_of(sess, call, size, via)
        rep = False if replace is MISSING else _replace_flag(replace, call, via)
    if dn == 0 and k > 0:
        raise _sample_error("invalid first argument", call, via)
    if not rep and k > dn:
        raise _sample_error("cannot take a sample larger than the population when 'replace = FALSE'", call, via)
    if dn != n and k and (hashed or dn > _INT_MAX):
        # (R 4.5.3 doesn't truncate it here, unlike its help page: rill-tests/rng/test_3.R, fractional-populations)
        raise NotSupported("sample() and sample.int() from a fractional population this large")
    kind = "double" if dn > _INT_MAX else "integer"
    with mem.reserve(k, kind):
        out = draw(sess, call, n, k, rep, hashed)
        return RVector(kind, [float(x) for x in out] if kind == "double" else out)


def _forced(sess, call, a, n, via=None):
    """Force size, replace and prob in the order R's sample.int does, and whether the hashed path is taken.  ?sample
    gives useHash's default, n > 1e+07 && !replace && is.null(prob) && size <= n/2, so a population over 1e7 (or
    NA) forces replace first, then prob unless replace is TRUE, then size; otherwise size, replace and prob
    (rill-tests/rng/test_3.R, argument-order-witness; test_5.R, population-of-ten-million)."""
    out = {}

    def force(name):
        if name in a and name not in out:
            out[name] = yield a[name]
        return out.get(name, MISSING)

    na_hash = use_hash = False
    if n is None or n != n or n > 10000000:
        rep = yield from force("replace")
        # (useHash's default, evaluated as any R expression: ! and <= are R's
        # (Rill's), && three-valued, stopping at FALSE; more than one element is &&'s length error, none is NA, and
        # if() refuses NA.  A FALSE !replace forces size, then prob, in the .Internal; otherwise prob before size)
        notrep = True if rep is MISSING else _hash_not(sess, rep, via)
        for name in (("size", "prob") if notrep is False else ("prob", "size")):
            yield from force(name)
        size, prob = out.get("size", MISSING), out.get("prob", MISSING)
        acc = _and3(None if n is None or n != n else True, notrep)
        if acc is not False:
            acc = _and3(acc, prob in (MISSING, NULL))
        if acc is not False:
            # (a missing size is n: n <= n/2 is FALSE, NA for an NA n)
            acc = _and3(acc, (None if n is None or n != n else False) if size is MISSING
                        else _hash_compare(sess, size, n, via))
        na_hash, use_hash = acc is None, acc is True
    else:
        for name in ("size", "replace", "prob"):
            yield from force(name)
    return out.get("size", MISSING), out.get("replace", MISSING), out.get("prob", MISSING), na_hash, use_hash




def _and3(a, b):
    """R's && on TRUE, FALSE and NA (None)."""
    if a is False or b is False:
        return False
    return None if a is None or b is None else True


def _hash_one(v, via):
    """The one element && reads of a logical result: NA (None) for none, &&'s error for more than one."""
    if len(v.data) > 1:
        raise _hash_error("'length = %d' in coercion to 'logical(1)'" % len(v.data), via)
    return v.data[0] if v.data else None


def _hash_not(sess, rep, via):
    """!replace, R's (Rill's): "invalid argument type" for NULL, a list or a string."""
    from . import base
    if rep is NULL or not isinstance(rep, RVector):
        raise _hash_error("invalid argument type", via)
    try:
        v = base.logic(sess, plain_call("!"), [(None, rep)])
    except RError as err:
        raise _hash_error(err.message, via)
    return _hash_one(v, via)


def _hash_compare(sess, size, n, via):
    """size <= n/2, R's (Rill's): a string compared as R compares strings, complex refused with R's error."""
    from . import base
    if size is NULL:
        return None
    if isinstance(size, RList):
        if len(size.data) > 1:
            raise _hash_error("'length = %d' in coercion to 'logical(1)'" % len(size.data), via)
        if not size.data:
            return None
        raise NotSupported("sample.int() with a list as size over 1e7")
    if not isinstance(size, RVector):
        raise NotSupported("sample.int() with this kind of size over 1e7")
    try:
        v = base.compare(sess, plain_call("<="), [(None, size), (None, RVector("double", [n / 2]))])
    except RError as err:
        raise _hash_error(err.message, via)
    return _hash_one(v, via)


def _hash_error(message, via):
    """An error from sample.int's default useHash, inside sample.int (and sample): R names a part of its own code, so
    no call is shown."""
    err = RError(message, PLAIN)
    err.frames = ("sample", "sample.int") if via is not None else ("sample.int",)
    return err


def _use_hash_na(via):
    err = RError("missing value where TRUE/FALSE needed", PLAIN)
    err.frames = ("sample", "sample.int") if via is not None else ("sample.int",)
    return err


def _sample_int_steps(sess, call, a):
    if "useHash" in a:
        raise NotSupported("sample.int(useHash =)")
    v = yield a["n"]
    if v is NULL or (isinstance(v, (RVector, RList)) and len(v.data) != 1):
        err = RError("length(n) == 1L is not TRUE", call)
        err.frames = ("sample.int", "stopifnot")
        raise err
    if isinstance(v, RList):
        raise RError("invalid first argument", call)
    n = _whole(v)
    if n is None:
        raise NotSupported("sample.int() of this kind of n")
    size, replace, prob, na_hash, use_hash = yield from _forced(sess, call, a, n)
    if na_hash:
        raise _use_hash_na(None)
    # (size defaults to n itself: a logical n is then an invalid size, R 4.5.3)
    return _sample_int(sess, call, n, v if size is MISSING else size, replace, prob, hashed=use_hash)


def sample_int(sess, call, args):
    from .eval import Callback
    return Callback(_sample_int_steps(sess, call, dict(args)))


def _sample_steps(sess, call, a):
    x = yield a["x"]
    n = _whole(x) if isinstance(x, RVector) and x.type in ("integer", "double") and len(x.data) == 1 else None
    whole = n is not None and math.isfinite(n) and n >= 1
    if not whole:
        if x is NULL:
            n = 0.0
        elif isinstance(x, (RVector, RList)):
            n = float(len(x.data))
        else:
            raise NotSupported("sample() of this kind of value")
    size, replace, prob, na_hash, use_hash = yield from _forced(sess, call, a, n, "x" if whole else "length(x)")
    if na_hash:
        raise _use_hash_na("x" if whole else "length(x)")
    if whole:
        # (a single number of at least 1: a sample of 1:x)
        return _sample_int(sess, call, n, x if size is MISSING else size, replace, prob, via="x", hashed=use_hash)
    idx = _sample_int(sess, call, n, size, replace, prob, via="length(x)", hashed=use_hash)
    from .access import index
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
        # (x[i] with one index drops a matrix's dim and dimnames)
        x = RVector(x.type, x.data, {k: v for k, v in x.attrs.items() if k not in ("dim", "dimnames")} or None)
    return index(sess, call, [(None, x), (None, idx)])


def sample(sess, call, args):
    from .eval import Callback
    return Callback(_sample_steps(sess, call, dict(args)))


ENTRIES = {"set.seed": set_seed, "runif": runif, "rnorm": rnorm, "sample": sample, "sample.int": sample_int,
           "RNGkind": rngkind}
