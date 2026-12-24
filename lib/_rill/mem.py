"""Rill's memory discipline (design/rill.md §8.5): size first, reserve, then release.

Every allocation computes its size in Python integers (which can't overflow)
before anything is allocated, and reserves the operation's peak live storage
against the session's allowance; the reservation is released in `finally`,
so an R error or Stop gives it back.  The allowance is the memory this host
can observe free now (lib/_capacity.py), less the reservations open in the
session.  Where no figure can be observed, a fixed cap per operation applies
instead, and the refusal says so.

A refusal is lib/_memguard.py's SagebrushMemoryError; the session reports it
as R's allocation error ("cannot allocate vector of size 762.9 Mb", in R's
own sizes), with Sagebrush's sentence on the next line.
"""

import math
import time
import _memguard

# below this, an operation is admitted without reading the host's memory (reading it costs
# more than the allocation); larger ones are checked against the live figure
SMALL_BYTES = 1 << 20
# the cap per operation where the host's memory can't be observed (no capacity figure)
UNMEASURED_OPERATION_BYTES = 1 << 28

# the host's bytes per element of each type, for reservations, measured on the CLI's engine (Node 24.21.0): the
# resident growth of a list of 10^6 elements, two runs (doubles 44.8 and 59.4 B, integers 27.8 and 31.1, logicals
# about 2 plus their 8-byte slot, short strings 125.1 and 129.0, None 8.1), rounded up; a complex is two doubles
ELEMENT_BYTES = {"logical": 8, "integer": 32, "double": 64, "complex": 128, "character": 136,
                 # a list's slot: one reference to a value the list shares, never copies (a 64-bit pointer)
                 "list": 8}
# the parser's tokens and tree per character of source, held while a program runs: a token and a tree node for each
# character is the most there is.  Measured as the CLI's peak resident memory (Node 24.21.0) less an empty program's, for
# sources of 2,000,000 characters: a+a+... 640 bytes a character, x[1] a line 522, f(a) a line 457, c(1,1,...) 412
PARSE_BYTES_PER_CHAR = 700
# a vector's element as a value of its own, an argument or a list's element: its RVector, its list, its pair, and
# their places in the result and in a call built of them (360 bytes measured in the CLI's engine)
PART_BYTES = 400
# a call's argument, or an element as c() and as.call() take it: its (name, value) pair, the value shared, and the
# pair's place in a list (186 bytes measured in the CLI's engine, a list of 10^6 of them)
PAIR_BYTES = 192
# R's bytes per element, for R's message
R_ELEMENT_BYTES = {"logical": 4, "integer": 4, "double": 8, "complex": 16, "character": 8, "list": 8}

_open = [0]     # the bytes reserved by operations still running in this session
# the last reading of the host's memory: [bytes (None: no figure), when (None: take a new one)]. A reading costs some 0.1 ms,
# a small reservation 0.001, and a loop over 200,000 elements that holds more than SMALL_BYTES makes one for each. So a
# reading is used again until SMALL_BYTES more would have been reserved on it, or for READING_SECONDS (at 0.1 ms each,
# readings then take 0.2 percent of the time). What was given back since is still taken off it, as the results of those
# operations may be there. Only a reading just taken refuses.
READING_SECONDS = 0.05
_reading = [None, None]
_since = [0]    # the bytes reserved since that reading, all together
_returned = [0]  # the bytes given back since that reading


def _allowance():
    """(bytes, unmeasured reason or None) available to a new reservation now (the memory figure's module is
    imported here, on the first reservation above SMALL_BYTES, never at Rill's start)."""
    now = time.monotonic()
    if _reading[1] is None or not 0 <= now - _reading[1] < READING_SECONDS:
        import _capacity
        rec = _capacity.capacity()
        g = _capacity.effective_guard_bytes(rec)
        _reading[:] = None if g is None else int(g), now
        _since[0] = _returned[0] = 0
    if _reading[0] is None:
        return None, "no memory figure"
    return max(0, _reading[0] - _open[0] - _returned[0]), None


def r_size(nbytes):
    """R's wording of a size: "762.9 Mb", "2.2 Gb" (R 4.5.3, rill-tests/mem/ and the PR's probes)."""
    if nbytes >= 1 << 30:
        return "%.1f Gb" % (nbytes / float(1 << 30))
    if nbytes >= 1 << 20:
        return "%.1f Mb" % (nbytes / float(1 << 20))
    return "%.1f Kb" % (nbytes / 1024.0)


class Reservation:
    """`with reserve(n, "double"):` reserves n elements' peak storage for the
    operation and gives it back when the block ends, however it ends."""

    def __init__(self, nbytes, r_bytes, what):
        self.nbytes = nbytes
        self.r_bytes = r_bytes
        self.what = what

    def __enter__(self):
        need = self.nbytes
        if _since[0] + need > SMALL_BYTES:
            _reading[1] = None  # (so a large one is always measured anew, and the next one checked after it)
        # (a small reservation skips the check, unless the reservations already open take the total past
        # SMALL_BYTES: a staged operation's later part is admitted against what its earlier parts still hold)
        if need > SMALL_BYTES or (_open[0] and _open[0] + need > SMALL_BYTES):
            read = _reading[1]
            avail, unmeasured = _allowance()
            if unmeasured is None and need > avail and read is not None and read == _reading[1]:
                _reading[1] = None  # (an earlier reading: what was given back since may be free again)
                avail, unmeasured = _allowance()
            if unmeasured is not None:
                # A staged operation may hold several reservations at once. They share the fallback cap,
                # just as _allowance subtracts the open balance from an observed memory figure.
                total = _open[0] + need
                if total > UNMEASURED_OPERATION_BYTES:
                    e = _memguard.memory_guard(self.what, total, UNMEASURED_OPERATION_BYTES, "one operation", fixed=True,
                                               unmeasured=unmeasured)
                    e.r_bytes = self.r_bytes
                    raise e
            elif need > avail:
                e = _memguard.memory_guard(self.what, need, avail, "one operation")
                e.r_bytes = self.r_bytes
                raise e
        _open[0] += need
        _since[0] += need
        return self

    def __exit__(self, *exc):
        _open[0] -= self.nbytes
        _returned[0] += self.nbytes
        return False


NOUNS = {"logical": "logical values", "integer": "integers", "double": "numbers", "complex": "complex numbers",
         "character": "strings", "list": "list elements"}

# a packed vector's bytes per element (packed.py): an int32 value or string code, a double's 8 bytes and its NA-mask
# byte; R's message and noun are the type's own
for _t, _b in (("logical", 4), ("integer", 4), ("double", 9), ("character", 4)):
    ELEMENT_BYTES["packed " + _t] = _b
    R_ELEMENT_BYTES["packed " + _t] = R_ELEMENT_BYTES[_t]
    NOUNS["packed " + _t] = NOUNS[_t]


# (strings made from numbers: a number's text can be long at a large scipen, at options(scipen = 999) each of 1e300
# is 301 characters, R 4.5.3, while a string's allowance covers about 79; text_extra bounds the rest, per element and
# without building anything, and only when scipen makes such text possible: 0 at the default, and 0 for numbers whose
# text stays short, rep(1, n) at any scipen)
_ALLOWED_CHARS = 79


def _text_len(x, scipen):
    """An upper bound on as.character(x)'s length for a double: 15 significant digits, fixed when its width is
    within the scientific width plus scipen."""
    if x is None or x != x or x in (math.inf, -math.inf):
        return 4
    neg = 1 if x < 0 else 0
    if x == 0:
        return 1
    e = math.floor(math.log10(abs(x)))
    sci = neg + 21
    decimals = max(0, 14 - e)
    fixed = neg + max(e + 1, 1) + (decimals + 1 if decimals else 0)
    return fixed if fixed <= sci + scipen else sci


def text_extra(v, to="character"):
    """Bytes beyond the strings' allowance (ELEMENT_BYTES["character"] each) that v's elements need as text when
    they become `to`: none unless numbers become strings at a scipen that allows long text."""
    # (a double's text is at most 22 + scipen characters, a complex's two of them and "+", "i")
    if not long_text_possible(v, to):
        return 0
    from .fmt import session_scipen
    s = session_scipen()
    extra = 0
    if v.type == "double":
        for x in v.data:
            n = _text_len(x, s)
            if n > _ALLOWED_CHARS:
                extra += n - _ALLOWED_CHARS
    else:
        for z in v.data:
            if z is None:
                continue
            n = _text_len(z.real, s) + _text_len(z.imag, s) + 2
            if n > _ALLOWED_CHARS:
                extra += n - _ALLOWED_CHARS
    # (and half as much again: long strings leave no slack for what is built around them, a match() table's index or
    # factor()'s level keys, which short ones absorb)
    return extra * 3 // 2


def long_text_possible(v, to="character"):
    """Whether v's elements can become text longer than a string's allowance covers: numbers turned into strings
    when the session's scipen allows long fixed notation."""
    if to != "character" or getattr(v, "type", None) not in ("double", "complex") or not v.data:
        return False
    from .fmt import session_scipen
    s = session_scipen()
    return (s + 22 if v.type == "double" else 2 * (s + 22) + 2) > _ALLOWED_CHARS


def reserve(n, type, *temporaries, extra_bytes=0):
    """A reservation for an operation's whole peak: its n-element result of `type`, and each temporary
    (count, type) it holds at the same time (coerced copies of its operands, element strings), plus extra_bytes
    (counts are Python ints).  R's message names the result's size, as R would allocate it."""
    n = max(0, int(n))
    nbytes = n * ELEMENT_BYTES[type] + int(extra_bytes)
    for count, t in temporaries:
        nbytes += max(0, int(count)) * ELEMENT_BYTES[t]
    # (R's message names the result vector; an operation without one, cat or print, names its whole need)
    return Reservation(nbytes, n * R_ELEMENT_BYTES[type] if n else nbytes,
                       "A vector of %d %s" % (n, NOUNS[type]) if n else "Formatting %d bytes of output" % nbytes)


class covered:
    """`with covered(nbytes):` inside an open reservation: nbytes of it are for what the block makes, so that the
    block's own reservations count only for what they need beyond that (never twice for the same storage)."""

    def __init__(self, nbytes):
        self.nbytes = nbytes

    def __enter__(self):
        self.nbytes = min(self.nbytes, _open[0])
        _open[0] -= self.nbytes

    def __exit__(self, *exc):
        _open[0] += self.nbytes
        return False


class _Nothing:
    """A reservation too small to count."""
    __slots__ = ()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


NOTHING = _Nothing()
# below this hold() doesn't count a reservation at all: a quarter of what one operation takes unchecked, as a few of
# them can be open in one another
UNCOUNTED_BYTES = SMALL_BYTES // 4


def hold(nbytes, n=0):
    """reserve(), of nbytes in all for n list elements (or for text, without n), where nearly every use is of a few
    and counting them would cost more than they do."""
    return NOTHING if nbytes < UNCOUNTED_BYTES else reserve(n, "list", extra_bytes=nbytes - n * ELEMENT_BYTES["list"])


class Held:
    """`with Held() as held:` keeps each reservation given to held.add() until the block ends."""
    __slots__ = ("open",)

    def __init__(self):
        self.open = []

    def add(self, reservation):
        reservation.__enter__()
        self.open.append(reservation)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        while self.open:
            self.open.pop().__exit__(*exc)
        return False


def text_bytes(s):
    """The most a copy of s takes: one byte a character of ASCII, else up to four."""
    return len(s) if s.isascii() else 4 * len(s)


def open_bytes():
    """The bytes reserved by operations still running (0 between statements; the pins check it)."""
    return _open[0]
