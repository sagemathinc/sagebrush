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

sample() and sample.int() up to the draw (rill-tests/rng/test_6.R and test_7.R; R's help page of sample for what it states):

- sample.int() evaluates n, then what useHash's default needs of replace, prob and size, in the order the help page
  writes it, then the rest in the order size, replace, prob.  sample() evaluates x first, decides whether size is
  missing, then does the same.
- The checks come after all arguments are evaluated, but for n's length and useHash's own errors: _arguments.
- .Random.seed is written for a sample of 0 elements, and not when an error comes.

Refused: prob =, useHash =, values with a length(), [, is.numeric() or operator method of the user's own, a population
with a fraction where the draw needs it, a number in a string whose last digit's rounding decides (_readings); the
other kinds (RNGkind, set.seed(kind =) and a .Random.seed of another kind's code), and a position that is negative, NA or 625.
"""

import math

from .eval import (EMPTY_DOT, PLAIN, UNFORCED, Callback, Catching, Caught, NotSupported, RError, _aliased, _Promise, plain_call,
                   plain_error)
from .frames import is_df
from .summary import truth
from .values import MISSING, NULL, Lang, PartNA, RBuiltin, RClosure, REnv, RList, RVector, Sym, dbl, lgl, user_marked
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
_HASHED_ABOVE = 1e7     # sample.int's useHash is only for n above it (its help page, Usage)
_POPULATION_MAX = 4.5e15  # the largest n (R 4.5.3: 4.5e15 + 0.5 is an invalid first argument, s34)
# is.numeric() is FALSE for these
_NOT_NUMERIC = ("factor", "Date", "POSIXct", "difftime")


def draw(sess, call, n, size, replace, hashed):
    """size indices from 1 to n, by the generator and the sample kind in use, whose state it stores.  n: a whole number
    up to 4.5e15, the population's whole part (0 for one below 1); size: at most n unless replace; hashed: the way of
    useHash = TRUE, for size at most n / 2 without replace.  The caller has checked all of it and holds the result's
    reservation; call is for .Random.seed's own errors."""
    # (the population's pool only when it is drawn from twice or more, and for a small sample only the places whose
    # element was moved, at most one per draw: a matter of memory alone.  An entry of that dictionary or of the
    # hashed way's taken set, with its integers, is at most 157 bytes, measured at 40 sizes to 360,000: 3 doubles as
    # reserve() counts them)
    few = size < n // 16
    temps = [(3 * size, "double")] if hashed or few else [(n, "integer")]
    if replace or size <= 1 and not hashed:
        temps = []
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
            m = n
            if few:
                moved = {}
                for _ in range(size):
                    j = st.index(m)
                    out.append(moved.get(j, j) + 1)
                    m -= 1
                    moved[j] = moved.get(m, m)
            else:
                pool = list(range(n))
                for _ in range(size):
                    j = st.index(m)
                    out.append(pool[j] + 1)
                    m -= 1
                    pool[j] = pool[m]
        st.put()
        return out


def _class_of(v):
    attrs = getattr(v, "attrs", None)
    cls = attrs.get("class") if attrs else None
    return () if cls is None else cls.data


# the classes whose own method in R comes before one of the user's, by generic: R 4.5.3 never calls the user's
# (nor `[.noquote`, which Rill's `[` would call: refused)
_R_HAS = {"[": ("factor", "Date", "difftime", "POSIXct", "data.frame", "table", "AsIs"),
          "is.numeric": ("Date", "difftime"),
          "Ops": ("factor", "ordered", "Date", "difftime", "data.frame")}


def _no_methods(sess, name, v, generics):
    """Refuses a value whose class has a method of the user's own for one of generics, a built-in class too: R calls it,
    Rill's functions don't.  Methods are looked up from the global environment: one defined inside the calling function
    isn't used (sample-methods-not-used)."""
    from .s3 import GROUP, find_method
    for g in generics:
        for c in _class_of(v):
            for m in (g, GROUP[g]) if g in GROUP else (g,):
                if c not in _R_HAS.get(m, ()) and find_method(sess, m + "." + c, None) is not None:
                    raise NotSupported("%s() with a method %s.%s of the user's own" % (name, m, c))


def _operand(v):
    """v as an operator's operand: without the attributes and classes of the user's own (_no_methods has looked for
    their methods)."""
    if not user_marked(v):
        return v
    return RVector(v.type, v.data) if isinstance(v, RVector) else RList(v.data)


def _number(v):
    """The one element of a plain number or logical as a float (NaN for NA), or None for anything else."""
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 and \
            not any(c in _NOT_NUMERIC for c in _class_of(v)):
        e = v.data[0]
        return math.nan if e is None else float(e)
    return None


class _Sampling:
    """One call of sample() or sample.int(): its arguments, each evaluated where R evaluates it, and the call that
    errors and warnings name.  sample()'s own errors are shown without a call, "Error: invalid 'size' argument"
    (s17, s19, s46)."""
    __slots__ = ("sess", "call", "name", "args", "values", "inner", "callback")

    def __init__(self, sess, call, name, args, steps):
        self.sess, self.call, self.name = sess, call, name
        # (an empty argument is a missing one, through dots too: sample-empty-argument)
        self.args = {k: MISSING if getattr(v, "expr", None) is EMPTY_DOT else v for k, v in args}
        self.values = {}
        self.inner = name == "sample"
        self.callback = Callback(self.framed(steps(self)), frame_call=call, frame_names=(name,))

    def framed(self, steps):
        """steps, with sample.int's name on its errors' "Calls:" line (sample-error-in-a-function); sample()'s have no
        such line."""
        try:
            return (yield from steps)
        except RError as err:
            if not err.frames and not self.inner:
                err.frames = list(_aliased(self.call, (self.name,)))
            raise

    def error(self, message):
        return plain_error(message) if self.inner else RError(message, self.call)

    def warn(self, message):
        self.sess.warn(message, PLAIN if self.inner else self.call)

    def under(self, plain):
        """What is evaluated next has its errors and warnings shown under the program's call, or (plain) without one."""
        self.callback.frame_call = PLAIN if plain else self.call

    def missing(self, name):
        """Whether the call doesn't give name: for sample()'s size also a missing argument of the calling function's,
        passed on: f <- function(n, s) sample(n, s); f(5) is a permutation, and so it is with s = s as the formal's
        default (sample-missing-argument-passed-on, sample-default-that-is-itself)."""
        a = self.args.get(name, MISSING)
        if self.name != "sample" or name != "size":
            return a is MISSING
        seen = set()
        while isinstance(a, _Promise) and isinstance(a.expr, Sym) and a.value is UNFORCED:
            if a.data is not None:
                # (a name among data is a column there, or no argument of the function: sample-size-a-column)
                return False
            if id(a) in seen or self.sess._leads_to_missing(a.expr.name, a.env):
                return True
            seen.add(id(a))
            bindings = getattr(a.env, "bindings", None)
            a = None if bindings is None else bindings.get(a.expr.name)
        return a is MISSING

    def first(self, name):
        """Steps: the first argument.  An error in sample()'s x is shown under its call (sample-error-in-x); one in
        sample.int()'s n without a call, which is Rill's choice."""
        a = self.args.get(name, MISSING)
        if a is MISSING:
            raise RError('argument "%s" is missing, with no default' % name, self.call)
        self.under(name == "n")
        v = yield a
        self.under(self.inner)
        return v

    def get(self, name, default):
        """Steps: the value of size, replace or prob, evaluated at the first use only."""
        if name not in self.values:
            if self.args.get(name, MISSING) is MISSING:
                self.values[name] = default
            else:
                self.values[name] = yield self.args[name]
            if name == "prob" and self.values[name] is not NULL:
                raise NotSupported("%s(prob =)" % self.name)
        return self.values[name]


_NO_DOUBLE = "'list' object cannot be coerced to type 'double'"
_COERCIONS = ("NAs introduced by coercion", "imaginary parts discarded in coercion")


def _caught(run, target, *operands):
    """Steps: a built-in function's value for these values, or a Caught with its error."""
    from .conditions import Handler, established
    token = object()
    call = Callback.call(RBuiltin(target), [(None, v) for v in operands])
    return (yield from established(run.sess, [Handler("error", None, token)], Catching(call, token)))


def _operator(run, op, *operands):
    """Steps: Rill's own operator on values, its error shown without a call (s28, s48, s50, s59); but what the elements
    of a list give when they are read as numbers names sample.int()'s call (sample-size-list-calls)."""
    warnings = run.sess.warnings
    before = len(warnings)
    v = yield from _caught(run, op, *[_operand(v) for v in operands])
    if not run.inner:
        warnings[before:] = [(run.call if m in _COERCIONS else c, m) for c, m in warnings[before:]]
    if isinstance(v, Caught):
        message = v.error.message
        raise run.error(message) if message == _NO_DOUBLE else plain_error(message)
    return v


def _no_vector(v):
    """Whether v is a function, a name, a call or an environment."""
    return isinstance(v, (RClosure, RBuiltin, Sym, Lang, REnv))


def _condition(v):
    """An operand of useHash's `&&` as True, False or None (NA)."""
    if not isinstance(v, RVector) or v.type != "logical":
        raise NotSupported("this kind of argument in sample.int()'s useHash")
    if len(v.data) > 1:
        raise plain_error("'length = %d' in coercion to 'logical(1)'" % len(v.data))
    return v.data[0] if v.data else None


def _hashed_form(run, n):
    """Steps: whether the draw takes the useHash form, sample.int's default as its help page states it:
    n > 1e+07 && !replace && is.null(prob) && size <= n/2, read from left to right, with each argument evaluated when it
    is reached (s37 to s39).  The comparisons are R's: a text size is compared as text."""
    sess, name = run.sess, run.name
    number = _number(n)
    if number is None:
        if "factor" in _class_of(n):
            raise NotSupported("%s() of a factor as n" % name)
        first = _condition((yield from _operator(run, ">", n, dbl([_HASHED_ABOVE]))))
    else:
        first = None if number != number else number > _HASHED_ABOVE
    if first is False:
        return False
    replace = yield from run.get("replace", lgl([False]))
    _no_methods(sess, name, replace, ("!",))
    if "factor" in _class_of(replace) or isinstance(replace, RList) and is_df(replace):
        raise NotSupported("%s() of this kind of replace" % name)
    r = _number(replace)
    if _no_vector(replace):
        raise plain_error("invalid argument type")
    if r is None:
        second = _condition((yield from _operator(run, "!", replace)))
    else:
        second = None if r != r else r == 0
    if second is False:
        return False
    _no_methods(sess, name, replace, ("is.na", "anyNA", "all"))
    yield from run.get("prob", NULL)
    size = yield from run.get("size", n)
    _no_methods(sess, name, size, ("<=",))
    _no_methods(sess, name, n, ("/", "<="))
    if "factor" in _class_of(size) or isinstance(size, RList) and is_df(size):
        raise NotSupported("%s() of this kind of size" % name)
    if isinstance(size, Lang) and is_df(n):
        raise NotSupported("%s() of a data frame as n with a call as size" % name)
    k = _number(size)
    if k is None or number is None:
        half = yield from _operator(run, "/", n, dbl([2.0]))
        if _no_vector(size):
            raise plain_error("comparison (<=) is not possible for language types" if isinstance(size, (Sym, Lang)) else
                              "comparison (<=) is possible only for atomic and list types")
        third = _condition((yield from _operator(run, "<=", size, half)))
    else:
        third = None if k != k or number != number else k <= number / 2
    if third is False:
        return False
    if first is None or second is None or third is None:
        raise plain_error("missing value where TRUE/FALSE needed")
    return True


_TEXT_MAX = 400


def _readings(run, text):
    """The doubles a string may be read as: one, or for a decimal that isn't a double itself the two on either side of
    it.  R's is one of those two, not always the nearest (120,000 strings up to 400 characters beside R 4.5.3's
    as.numeric()).  A longer number is refused: 400 is a limit of Rill's own, where that measurement ends.  None for NA,
    False for no number."""
    from .access import _DECIMAL, _HEX, _LEAD_SPACE, _TRAIL_SPACE, _parse_number
    body = text.lstrip(_LEAD_SPACE).rstrip(_TRAIL_SPACE)
    negative, body = body[:1] == "-", body[1:] if body[:1] in ("+", "-") else body
    decimal = _DECIMAL.match(body)
    if len(body) > _TEXT_MAX and (decimal or _HEX.match(body)):
        raise NotSupported("%s() of a number in a string of more than %d characters" % (run.name, _TEXT_MAX))
    x = _parse_number(text)
    if not decimal or not 0.5 <= abs(x) < 9007199254740992.0:
        # (below 0.5 the whole part is 0, from 2^53 on everything is too large)
        return [x]
    mantissa, _, exponent = body.lower().partition("e")
    whole, _, fraction = mantissa.partition(".")
    value, places = int(whole + fraction), len(fraction) - int(exponent or 0)
    if places <= 0:
        return [x]
    # (at most some 400 places, as the value is 0.5 or more)
    y = abs(x)
    top, bottom = y.as_integer_ratio()
    off = top * 10 ** places - value * bottom
    if off == 0:
        return [x]
    pair = [y, math.nextafter(y, math.inf if off < 0 else 0.0)]
    return [-e for e in pair] if negative else pair


def _doubles(run, v):
    """The one element of a number, a logical or a text as the floats it may be (_readings), NaN where it is none (a text
    that isn't a number with R's warning, NA_character_ and "" without)."""
    e = v.data[0]
    values = [e]
    if v.type == "character" and e is not None:
        values = [False] if e.strip(" \t\n\r\v\f") == "NA" else _readings(run, e)
        if values[0] is False:
            run.warn("NAs introduced by coercion")
            values = [None]
    return [math.nan if e is None else float(e) for e in values]


def _population(run, n):
    """n as the floats it may be, NaN where it isn't a number (an invalid first argument)."""
    if isinstance(n, RVector) and n.type in ("logical", "integer", "double", "character"):
        return _doubles(run, n)
    return [math.nan]


def _plain_sizes(run, size):
    """size as the floats it may be where it is an integer, a double or a text; None for another kind, whose error comes
    after n's (p17)."""
    if not isinstance(size, RVector) or size.type not in ("integer", "double", "character"):
        return [None]
    if size.type == "integer" and size.data[0] is None:
        raise run.error("vector size cannot be NA")
    return _doubles(run, size)


def _hashed_sizes(run, size):
    """size as the integers it may be on the useHash way, None for NA, with as.integer()'s warnings."""
    from .base import _integer_scalar
    values = [size]
    if isinstance(size, RVector) and size.type == "character" and size.data[0] is not None:
        readings = _readings(run, size.data[0])
        if len(readings) > 1:
            values = [dbl([e]) for e in readings]
    read = {_integer_scalar(v) for v in values}
    if len(read) > 1:
        raise _undecided(run)
    (k, warning), = read
    if warning:
        run.warn(warning)
    return [k]


def _undecided(run):
    return NotSupported("%s() of a number in a string this close to a whole number" % run.name)


def _one(v):
    return isinstance(v, (RVector, RList)) and len(v.data) == 1


def _single(v):
    """Whether v is a function, a name, a call without arguments or an environment of one object: a size of this kind
    is an error only after replace's and n's (sample-size-no-vector)."""
    return isinstance(v, (RClosure, RBuiltin, Sym, REnv)) or isinstance(v, Lang) and not v.args


def _outcome(n, k, replace, hashed):
    """What n (a float) and size (a float or an int, None for another kind) lead to, checked in R's order: a message, or n
    as an int, whether it is above 2^31 - 1, whether it has a fraction that matters, and size as an int."""
    if k is not None and not hashed:
        if k != k:
            return "vector size cannot be NA/NaN"
        if math.isinf(k):
            return "vector size cannot be infinite"
        if k > XLEN_MAX:
            return "vector size specified is too large"
        k = int(k)
    if n != n or n < 0 or n > _POPULATION_MAX or n == 0 and k is not None and k > 0:
        return "invalid first argument"
    if k is None or k < 0:
        return "invalid 'size' argument"
    if hashed and k > n / 2:
        # (only a text gets here: "15000000" sorts before "1e+07")
        return "This algorithm is for size <= n/2"
    if not replace and k > int(n):
        return "cannot take a sample larger than the population when 'replace = FALSE'"
    return int(n), n > _INT_MAX, k > 0 and n != int(n) and (n > _INT_MAX or hashed), k


def _arguments(run, n, hashed):
    """_outcome's n, its two marks and size, and replace, checked in R's order."""
    size, replace = run.values["size"], run.values["replace"]
    if hashed:
        sizes = _hashed_sizes(run, size)
        ns, replace = _population(run, n), False
    else:
        if not _one(size) and not _single(size):
            raise run.error("invalid 'size' argument")
        replace = truth(replace) if _one(replace) else None
        if replace is None:
            raise run.error("invalid 'replace' argument")
        ns = _population(run, n)
        sizes = _plain_sizes(run, size)
    outcomes = {_outcome(a, k, replace, hashed) for a in ns for k in sizes}
    if len(outcomes) > 1:
        # (just below a whole number the two readings part, just above it they don't: sample-text-just-above and -below)
        raise _undecided(run)
    outcome, = outcomes
    if isinstance(outcome, str):
        raise run.error(outcome)
    return outcome + (replace,)


def _drawn(run, n):
    """Steps: the sample of 1 to n, an integer vector, or a double one where n is above 2^31 - 1.  n is an R value of
    length 1."""
    if run.missing("size"):
        # (decided here: what replace's expression assigns comes too late, sample-missing-size-decided-before-replace)
        run.values["size"] = n
    hashed = yield from _hashed_form(run, n)
    # (what useHash didn't need is evaluated now, in this order)
    size = yield from run.get("size", n)
    replace = yield from run.get("replace", lgl([False]))
    yield from run.get("prob", NULL)
    if isinstance(size, REnv):
        # (an environment of one object is rejected later than another)
        count = yield Callback.call(RBuiltin("length"), [(None, size)])
        if count.data != [1]:
            size = run.values["size"] = NULL
    n, large, fraction, size, replace = _arguments(run, n, hashed)
    if fraction:
        raise NotSupported("%s() of a population with a fraction above 2^31 - 1 or with useHash" % run.name)
    # (a sample of more than 2^31 - 1 elements is double too: the size R's allocation error names)
    kind = "double" if large or size > _INT_MAX else "integer"
    with mem.reserve(size, kind):
        idx = draw(run.sess, PLAIN if run.inner else run.call, n, size, replace, hashed)
        return RVector(kind, idx if kind == "integer" else [float(i) for i in idx])


def _sample_int_steps(run):
    if "useHash" in run.args:
        raise NotSupported("sample.int(useHash =)")
    n = yield from run.first("n")
    if n is not NULL and not isinstance(n, (RVector, RList)):
        raise NotSupported("sample.int() of this kind of n")
    _no_methods(run.sess, "sample.int", n, ("length", ">", "names") if is_df(n) and len(n.data) == 1 else ("length", ">"))
    if n is NULL or len(n.data) != 1:
        # (the "Calls:" line: recorded, rng/test_3.R, invalid-population-length-error)
        err = RError("length(n) == 1L is not TRUE", run.call)
        err.frames = ("sample.int", "stopifnot")
        raise err
    return (yield from _drawn(run, n))


def sample_int(sess, call, args):
    return _Sampling(sess, call, "sample.int", args, _sample_int_steps).callback


def _sample_steps(run):
    sess, call = run.sess, run.call
    x = yield from run.first("x")
    if x is not NULL and not isinstance(x, (RVector, RList)):
        raise NotSupported("sample() of this kind of value")
    _no_methods(sess, "sample", x, ("length", "is.numeric"))
    n = _number(x) if isinstance(x, RVector) and x.type in ("integer", "double") else None
    if n is not None:
        _no_methods(sess, "sample", x, ("is.finite", ">=", ">", "/", "<="))
    if n is not None and math.isfinite(n) and n >= 1:
        # (one number from 1 on stands for 1:x, its attributes unused)
        return (yield from _drawn(run, RVector(x.type, x.data)))
    count = 0 if x is NULL else len(x.data)
    if x is not NULL:
        # (before the draw: a method for [ that doesn't use the indices draws nothing in R, p31)
        _no_methods(sess, "sample", x, ("[", "names" if is_df(x) else "dim"))
    idx = yield from _drawn(run, RVector("integer", [count]))
    if x is NULL:
        return NULL
    return (yield from _elements(run, x, idx))


def _elements(run, x, idx):
    """Steps: x's elements at the 1-based indices idx, x[idx]."""
    from .access import index
    if isinstance(x, RVector) and not x.attrs:
        return index(run.sess, run.call, [(None, x), (None, idx)])
    dim = x.attrs.get("dim") if x.attrs else None
    if isinstance(x, RVector) and dim is not None and len(dim.data) == 1 and not _class_of(x) and "dimnames" not in x.attrs:
        # (its other attributes are lost, and dim for 0 and 1 elements: sample-one-dimensional-array)
        v = index(run.sess, run.call, [(None, RVector(x.type, x.data)), (None, idx)])
        if len(v.data) > 1:
            v.attrs = {"dim": RVector("integer", [len(v.data)])}
        return v
    if isinstance(x, RVector) and tuple(_class_of(x)) == ("AsIs",) and (dim is None or len(dim.data) > 1):
        # (I(x) stays one, with its names: sample-as-is)
        names = x.attrs.get("names")
        v = index(run.sess, run.call, [(None, RVector(x.type, x.data, None if names is None else {"names": names})), (None, idx)])
        v.attrs = {**(v.attrs or {}), "class": x.attrs["class"]}
        return v
    if user_marked(x) and run.sess.frame is not None:
        from .s3 import find_method
        if any(find_method(run.sess, "[." + c, run.sess.frame) is not None for c in _class_of(x)):
            raise NotSupported("sample() with a method for [ inside a function")
    if "AsIs" in _class_of(x) and "factor" in _class_of(x):
        raise NotSupported("sample() of a factor in I()")
    v = yield from _caught(run, "[", x, idx)
    if isinstance(v, Caught):
        raise plain_error(v.error.message)
    return v


def sample(sess, call, args):
    return _Sampling(sess, call, "sample", args, _sample_steps).callback


ENTRIES = {"set.seed": set_seed, "runif": runif, "rnorm": rnorm, "sample": sample, "sample.int": sample_int,
           "RNGkind": rngkind}
