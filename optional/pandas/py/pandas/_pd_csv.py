"""read_csv (plan-pandas-m1-r1 §3, r7 §E): a streaming tokenizer with
typed column builders, and the decoded-memory budget.

The tokenizer reimplements pandas/_libs/src/parser/tokenizer.c's state
machine for the options M1 has (sep, quotechar with doubled quotes, \\n,
\\r\\n and \\r line ends, quoted fields spanning lines, blank lines
skipped), reading 64 KiB blocks.  The builders replace
pandas/_libs/parsers.pyx's type inference, as measured on the oracle:

- a column is int64 while every value is an integer, float64 once a value
  is a float or missing, bool while every value is true or false in any
  case (object with a missing value), and str otherwise, with every value's
  original text (spaces included); a number may have ASCII spaces, tabs,
  vertical tabs and form feeds around it;
- a large column is inferred a block of rows at a time (pandas' low_memory
  blocks, sized by the table's width), the blocks' columns then joined: a
  mix of dtypes is object, with pandas' DtypeWarning;
- '' and pandas' default NA strings are missing (keep_default_na), plus
  na_values;
- an integer outside int64 (pandas' uint64 or object) is NotImplementedError.

The builders keep only the parsed numbers, plus the original text of a
value whose text a number doesn't reproduce ('007', ' 4', '1e5'), so a
column that becomes str shows pandas' text.

The budget (r7 §E 1a): when sagebrush.limit("pandas.decoded_bytes") is
finite, every growth is preflighted (its charge computed before the
allocation and checked against the limit), and a refusal is a ValueError
raised before the growth.  The limit is read at each read_csv call (set it
before the first: reading it fixes all of Sagebrush's limits).  The input
cap (32 MiB) applies only under a finite limit; the 1 MiB field cap always.
"""

import array
import bisect
import re
import warnings

import numpy as np

from .errors import DtypeWarning, EmptyDataError, ParserError, ParserWarning
from ._pd_column import Column
from ._pd_dtypes import STR, resolve_dtype
from ._pd_datetime import DT
from ._pd_index import Index, RangeIndex, default_index

__all__ = ["read_csv"]

_BLOCK = 65536
_PD_READ = 262144       # (pandas' tokenizer chunk: what it asks a file object's read() for)
_FIELD_CAP = 1 << 20
_INPUT_CAP = 32 << 20
_LIMIT_KEY = "pandas.decoded_bytes"

_DEFAULT_NA = frozenset([
    "", "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NaN", "-nan",
    "1.#IND", "1.#QNAN", "<NA>", "N/A", "NA", "NULL", "NaN", "None", "n/a",
    "nan", "null",
])
# (pandas' C parser: a boolean is true or false in any case, nothing around it; its numbers may have C's isspace()
# around them (spaces, tabs, line ends, vertical tabs, form feeds: a quoted field's line end too), but not inf and
# infinity, which are matched as words)
_TRUES = frozenset(["True", "TRUE", "true"])
_FALSES = frozenset(["False", "FALSE", "false"])


def _boolean(text, ci=True):
    """True or False for a boolean's text, else None: any case for the C parser's (ci), pandas' True/TRUE/true and
    False/FALSE/false for its index conversion."""
    if ci:
        if len(text) == 4 and text.lower() == "true":
            return True
        if len(text) == 5 and text.lower() == "false":
            return False
        return None
    if text in _TRUES:
        return True
    if text in _FALSES:
        return False
    return None


_WS = r"[ \t\n\v\f\r]*"
_INT = _WS + r"[+-]?[0-9]+" + _WS
_FLOAT = (r"(?:" + _WS + r"[+-]?(?:[0-9]+\.?[0-9]*(?:[eE][+-]?[0-9]+)?|\.[0-9]+(?:[eE][+-]?[0-9]+)?)" + _WS
          + r"|[+-]?(?:inf|infinity))")
_INT_RE = re.compile(_INT)
_FLOAT_RE = re.compile(_FLOAT, re.I)
# (a chunk's texts joined by line ends, none inside a text: around a joined number, no line end, else a blank text
# between two numbers would be read as their spaces)
_INT_J = _INT.replace(_WS, r"[ \t\v\f\r]*")
_FLOAT_J = _FLOAT.replace(_WS, r"[ \t\v\f\r]*")
_INTS_RE = re.compile(_INT_J + r"(?:\n" + _INT_J + r")*")
_FLOATS_RE = re.compile(_FLOAT_J + r"(?:\n" + _FLOAT_J + r")*", re.I)
_LINE_RE = re.compile(r"\r\n|\r|\n")
_LINE_END_RE = re.compile(r"(\r\n|\r|\n)")

_I64_MIN, _I64_MAX = -(2 ** 63), 2 ** 63 - 1
_U64_MAX = 2 ** 64 - 1
_EXACT = 2 ** 53

_SUPPORTED = frozenset(["sep", "header", "names", "index_col", "usecols", "na_values",
                        "keep_default_na", "dtype", "nrows", "skiprows", "quotechar", "parse_dates"])


class _Narrowed(str):
    """A dtype pandas parses as a wider one and then casts to (float32 as float64, a smaller integer as int64): equal
    to the wide dtype, so the parser fills that, the requested one in .target for the cast and the messages."""

    __slots__ = ("target",)

    def __new__(cls, wide, target):
        s = str.__new__(cls, wide)
        s.target = target
        return s


_NARROW = {"float32": "float64", "int8": "int64", "int16": "int64", "int32": "int64", "uint8": "int64",
           "uint16": "int64", "uint32": "int64"}
_INT_RANGE = {"int8": (-2 ** 7, 2 ** 7 - 1), "int16": (-2 ** 15, 2 ** 15 - 1), "int32": (-2 ** 31, 2 ** 31 - 1),
              "uint8": (0, 2 ** 8 - 1), "uint16": (0, 2 ** 16 - 1), "uint32": (0, 2 ** 32 - 1)}


def _narrowing(d):
    # (whether a dtype argument asks for float32 or a smaller integer)
    if isinstance(d, _Narrowed):
        return True
    try:
        return str(resolve_dtype(d)) in _NARROW
    except Exception:
        return False


def _named(d):
    # (the dtype as the caller asked for it, for pandas' messages)
    return d.target if isinstance(d, _Narrowed) else d


def _parsed_dtype(d):
    # (the dtypes the parser fills: str, object, float64, int64 and bool; float32 and the smaller integers are parsed
    # as float64 or int64 and then cast, as pandas' parser converts them; datetime64[us] is pandas' TypeError, and any
    # other dtype is refused rather than mis-built)
    if d is not None and d is not STR and d in _NARROW:
        return _Narrowed(_NARROW[d], str(d))
    if d is not None and d is not STR and d not in ("object", "float64", "int64", "bool"):
        if d is DT:
            raise TypeError("the dtype %s is not supported for parsing, pass this column using parse_dates instead" % (d,))
        raise _unsupported("dtype=%s" % (d,))
    return d


def _narrowed(col, d, j, fl, budget):
    """col, parsed as d's wide dtype, cast to the dtype asked for, as pandas' parser casts it, the column's output
    charged in the new dtype in place of the wide one: float32 rounded from the float64 (beyond its range infinite,
    under the caller's errstate, as NumPy's cast); a smaller integer only when every value is in its range, else
    pandas' ValueError naming the dtype, the data's (float64 where a float's text was read: fl) and the column's
    position j."""
    if not isinstance(d, _Narrowed) or col is None or not isinstance(col._pd_values, np.ndarray):
        return col
    t, v = d.target, col._pd_values
    n = len(v)
    if t != "float32":
        lo, hi = _INT_RANGE[t]
        if n and (int(_scalar_of(v.min())) < lo or int(_scalar_of(v.max())) > hi):
            raise ValueError("cannot safely convert passed user dtype of %s for %s dtyped data in column %d"
                             % (t, "float64" if fl else col.dtype, j))
    budget.release(8 * n)
    budget.charge(_ITEMSIZE[t] * n, "a column's output")
    out = v.astype(t)
    if t == "float32" and n:
        # (a finite float64 beyond float32's range becomes infinite: NumPy's cast reports that overflow under the
        # caller's errstate, which Sagebrush's cast doesn't yet, so it is reported here as NumPy would)
        grew = np.isinf(out) & np.isfinite(v)
        if bool(grew.any()):
            mode = np.geterr()["over"]
            if mode == "raise":
                raise FloatingPointError("overflow encountered in cast")
            if mode != "ignore":
                warnings.warn("overflow encountered in cast", RuntimeWarning, stacklevel=2)
    return Column(t, out)


_ITEMSIZE = {"float32": 4, "int8": 1, "int16": 2, "int32": 4, "uint8": 1, "uint16": 2, "uint32": 4}


def _scalar_of(x):
    return x[()] if isinstance(x, np.ndarray) else x


def _unsupported(what):
    return NotImplementedError("pandas.read_csv(%s) is not in Sagebrush's pandas 0.x subset" % what)


# --- the budget ------------------------------------------------------------

class _NoBudget(object):
    """The default: no limit, so nothing is counted."""

    __slots__ = ()
    finite = False

    def charge(self, n, what):
        pass

    def release(self, n):
        pass


class _Budget(object):
    """A finite decoded budget: charge() preflights, release() returns."""

    __slots__ = ("limit", "used", "who")
    finite = True

    def __init__(self, limit, who="read_csv"):
        self.limit = limit
        self.used = 0
        self.who = who

    def charge(self, n, what):
        if self.used + n > self.limit:
            raise ValueError(
                "%s: the decoded-memory budget would be exceeded by %s (%d B more, %d B in use, "
                "limit %d B: Sagebrush's limit %r)" % (self.who, what, n, self.used, self.limit, _LIMIT_KEY))
        self.used += n

    def release(self, n):
        self.used -= n


def _string_charge(n):
    # (r7 §E 1a: a string of n code points, before it is created)
    return 64 + 4 * n


def _list_charge(n):
    # (CPython's list_resize for a list grown to length n, unrounded)
    return 8 * (n + (n >> 3) + 6) if n else 0


def _list_capacity(n):
    return (n + (n >> 3) + 6) & ~3 if n else 0


def _array_capacity(length, cap):
    # (CPython 3.14's array_resize growing to length + 1)
    n = length + 1
    return n + (n >> 4) + (3 if length < 8 else 7)


_RAW_ENTRY = 100        # (a retained original text's dict entry, as the index map's label)


def _make_budget(who="read_csv"):
    import sagebrush
    lim = sagebrush.limit(_LIMIT_KEY)
    if lim == float("inf"):
        return _NoBudget()
    return _Budget(int(lim), who)


# --- column builders -------------------------------------------------------

def _wide_first(texts, low=-_U64_MAX - 1, high=_U64_MAX):
    # (an integer beyond uint64 (or outside [low, high]) among texts before the first that isn't an integer)
    if max(map(len, texts)) < 19:
        return False
    for t in texts:
        if not _INT_RE.fullmatch(t):
            return False
        if not low <= int(t) <= high:
            return True
    return False


class _Builder(object):
    """One column's values while parsing: 'empty' (only missing so far),
    'int', 'float', 'bool' or 'str'; or a forced dtype."""

    __slots__ = ("state", "n", "nums", "cap", "charged", "raw", "widen_at", "lst", "lcap",
                 "lcharged", "has_na", "na_before", "budget", "forced", "j", "big", "chunks", "cast", "na_f", "fl", "ci", "bigs",
                 "na_raw", "na_lost")

    def __init__(self, budget, forced, j, na_f=frozenset(), ci=True):
        # (a forced int64, float64 or bool column is inferred, then cast as pandas does: '1.0' is the int 1, 'TRUE'
        # the float 1.0, '1' True, and '1_000' pandas' refusal)
        self.cast = forced if forced in ("int64", "float64", "bool") else None
        self.ci = ci            # (booleans in any case: the C parser's; pandas' index conversion has three spellings)
        if self.cast is not None:
            forced = None
        self.na_f = na_f        # (the numeric missing-value markers, as floats: a float column's equal values are NaN)
        self.fl = False         # (a float's text seen, not an integer's: pandas parses the column as floats)
        self.state = "empty" if forced is None else "forced"
        self.n = 0
        self.nums = None        # array('q') or array('d')
        self.cap = 0            # its modelled capacity
        self.charged = 0        # its charge
        self.raw = None         # {position: original text}
        self.widen_at = 0       # (positions below were ints, in a float column)
        self.lst = None         # str/bool/forced values
        self.lcap = 0
        self.lcharged = 0
        self.has_na = False
        self.na_before = 0
        self.budget = budget
        self.forced = forced
        self.j = j
        self.big = None         # (an integer outside int64, while no text has come)
        self.bigs = 0           # (which such integers: 1 positive within uint64, 2 negative, 4 beyond uint64, 8 one
                                # beyond uint64 before any float's text: pandas' uint64 parse overflows first; 16 a
                                # negative float's text after one, 32 another float's text after one: with only
                                # negative ones, pandas' uint64 parse sees the sign and gives up, so the column keeps
                                # its texts, while an unsigned one sends it to the float parse)
        self.chunks = None      # [(position, joined original texts)] of non-canonical chunks
        self.na_raw = None      # {position: text} of the missing values after such an integer (pandas may keep the
                                # column's texts, theirs too)
        self.na_lost = False    # (a missing value came before it: its text is gone)

    # (growth, preflighted)
    def _num_append(self, v):
        if self.n == self.cap:
            new = 8 * 2 * max(self.cap, 4)
            self.budget.charge(new, "a numeric column's growth")
            self.nums.append(v)
            self.budget.release(self.charged)
            self.charged = new
            self.cap = _array_capacity(self.n, self.cap)
        else:
            self.nums.append(v)
        self.n += 1

    def _list_append(self, v):
        k = len(self.lst)
        if k == self.lcap:
            new = _list_charge(k + 1)
            self.budget.charge(new, "a column's list growth")
            self.lst.append(v)
            self.budget.release(self.lcharged)
            self.lcharged = new
            self.lcap = _list_capacity(k + 1)
        else:
            self.lst.append(v)
        self.n += 1

    def _keep_raw(self, pos, text):
        self.budget.charge(_string_charge(len(text)) + _RAW_ENTRY, "a value's original text")
        if self.raw is None:
            self.raw = {}
        self.raw[pos] = text

    def _new_str(self, text):
        self.budget.charge(_string_charge(len(text)), "a string")
        return text

    def add(self, text, na):
        """Add one field (text, and whether it is a missing value)."""
        st = self.state
        if st == "int":
            if na:
                self._to_float()
                self._num_append(float("nan"))
                return
            if _INT_RE.fullmatch(text):
                v = int(text)
                if _I64_MIN <= v <= _I64_MAX:
                    if str(v) != text:
                        self._keep_raw(self.n, text)
                    self._num_append(v)
                    return
                self._big_int(text)
                return
            if _FLOAT_RE.fullmatch(text):
                self._to_float()
                self._add_float(text)
                return
            self._to_str()
            self._list_append(self._new_str(text))
            return
        if st == "float":
            if na:
                self._num_append(float("nan"))
            elif _FLOAT_RE.fullmatch(text):
                if not self.fl and _INT_RE.fullmatch(text) and not _I64_MIN <= int(text) <= _I64_MAX:
                    # (integers and missing values so far: pandas' uint64 or object, as when it comes first)
                    self._big_int(text)
                    return
                self._add_float(text)
            else:
                self._to_str()
                self._list_append(self._new_str(text))
            return
        if st == "str":
            if self.big is not None and not na:
                if not _FLOAT_RE.fullmatch(text):
                    self.big = None
                elif not _INT_RE.fullmatch(text):
                    self.fl = True
                    self.bigs |= 16 if text.lstrip().startswith("-") else 32
                else:
                    self._mark_big(text)
            elif self.big is not None:
                self._keep_na_text(text)
            self._list_append(float("nan") if na else self._new_str(text))
            return
        if st == "bool":
            if na:
                self.has_na = True
                self._list_append(float("nan"))
            elif _boolean(text, self.ci) is not None:
                if text != "True" and text != "False":
                    self._keep_raw(self.n, text)
                self._list_append(_boolean(text, self.ci))
            else:
                self._bool_to_str()
                self._list_append(self._new_str(text))
            return
        if st == "forced":
            self._add_forced(text, na)
            return
        # (empty: only missing values so far)
        if na:
            self.na_before += 1
            self.n += 1
            return
        if _INT_RE.fullmatch(text) and not self.na_before:
            self.state = "int"
            self.nums = array.array("q")
            self.add(text, na)
        elif _INT_RE.fullmatch(text) and not _I64_MIN <= int(text) <= _I64_MAX:
            # (an integer outside int64 after missing values: pandas' uint64 or object, as when it comes first)
            self._big_int(text)
        elif _INT_RE.fullmatch(text) or _FLOAT_RE.fullmatch(text):
            self._start_float_after_na()
            self._add_float(text)
        elif _boolean(text, self.ci) is not None:
            self.state = "bool"
            self._start_list_after_na()
            self.has_na = self.na_before > 0
            self.add(text, na)
        else:
            self.state = "str"
            self._start_list_after_na()
            self.add(text, na)

    def _big_int(self, text):
        # (pandas makes the column uint64 or object unless text follows,
        # when it is str: so str, provisionally)
        if self.state in ("int", "float"):
            self._to_str()
        elif self.state == "empty":
            self.state = "str"
            self._start_list_after_na()
        self.big = text.strip()
        if any(isinstance(v, float) for v in self.lst):
            self.na_lost = True
        self._mark_big(text)
        self._list_append(self._new_str(text))

    def _keep_na_text(self, text):
        self.budget.charge(_string_charge(len(text)) + _RAW_ENTRY, "a missing value's original text")
        if self.na_raw is None:
            self.na_raw = {}
        self.na_raw[self.n] = text

    def _mark_big(self, text):
        v = int(text)
        if v > _U64_MAX:
            self.bigs |= 4 if self.fl else 12
        elif v < _I64_MIN:
            self.bigs |= 2
        elif v > _I64_MAX:
            self.bigs |= 1

    def _add_float(self, text):
        if not self.fl and not _INT_RE.fullmatch(text):
            self.fl = True
        v = float(text)
        if repr(v) != text:
            self._keep_raw(self.n, text)
        self._num_append(v)

    def _start_float_after_na(self):
        k = self.na_before
        self.state = "float"
        self.nums = array.array("d")
        self.n = 0
        for _ in range(k):
            self._num_append(float("nan"))

    def _start_list_after_na(self):
        k = self.na_before
        self.lst = []
        self.n = 0
        for _ in range(k):
            self._list_append(float("nan"))

    def _to_float(self):
        """int -> float: a new array('d') of the values, preflighted with
        the int array still live; an int beyond 2**53 keeps its text."""
        old = self.nums
        k = len(old)
        new_charge = 8 * 2 * max(k, 4)
        self.budget.charge(new_charge, "widening a column to float64")
        for i, v in enumerate(old):
            if (v > _EXACT or v < -_EXACT) and (self.raw is None or i not in self.raw):
                self._keep_raw(i, str(v))
        self.nums = array.array("d", old)
        self.budget.release(self.charged)
        self.charged = new_charge
        self.cap = k
        self.widen_at = k
        self.state = "float"

    def _num_text(self, i, v, int_state):
        if self.raw is not None and i in self.raw:
            return self.raw[i]
        if int_state:
            return str(v)
        if v != v:
            return None
        return str(int(v)) if i < self.widen_at else repr(v)

    def _to_str(self):
        """int/float -> str, preflighted as one step (r7 §E 1a): the
        target list, one string per value converted, the chunks' texts and
        the scratch (the numeric builder and the original texts are charged
        already)."""
        nums, n = self.nums, self.n
        int_state = self.state == "int"
        charge = _list_charge(n + 1) + 8 * n
        for i in range(n):
            t = self._num_text(i, nums[i], int_state)
            if t is not None:
                charge += _string_charge(len(t))
        for start, joined in self.chunks or ():
            charge += 64 * (joined.count("\n") + 1) + 4 * len(joined)
        self.budget.charge(charge, "widening a column to str")
        lst = []
        for i in range(n):
            t = self._num_text(i, nums[i], int_state)
            lst.append(float("nan") if t is None else t)
        for start, joined in self.chunks or ():
            parts = joined.split("\n")
            lst[start:start + len(parts)] = parts
        self.budget.release(8 * n)
        self.lst = lst
        self.lcap = _list_capacity(n + 1)
        self.lcharged = _list_charge(n + 1)
        self.nums = None
        self.budget.release(self.charged)
        self.charged = 0
        self.raw = None
        self.chunks = None
        self.state = "str"

    def _bool_to_str(self):
        lst = self.lst
        charge = 0
        for i, v in enumerate(lst):
            if v == v and not (self.raw is not None and i in self.raw):
                charge += _string_charge(5)
        self.budget.charge(charge, "widening a column to str")
        for i, v in enumerate(lst):
            if v != v:
                continue
            lst[i] = self.raw[i] if self.raw is not None and i in self.raw else ("True" if v else "False")
        self.raw = None
        self.state = "str"

    def _add_forced(self, text, na):
        d = self.forced
        if self.lst is None:
            self.lst = []
        if d is STR or d == "object":
            self._list_append(float("nan") if na else self._new_str(text))
        elif d == "float64":
            if na:
                self._list_append(float("nan"))
            else:
                try:
                    self._list_append(float(text))
                except ValueError:
                    raise ValueError("could not convert string to float: %r" % text) from None
        elif d == "int64":
            if na:
                raise ValueError("Integer column has NA values in column %d" % self.j)
            if not _INT_RE.fullmatch(text):
                raise ValueError("invalid literal for int() with base 10: %r" % text)
            v = int(text)
            if not _I64_MIN <= v <= _I64_MAX:
                raise OverflowError("Python int too large to convert to C long")
            self._list_append(v)

    # (a chunk of one column's fields at once: one regex over the joined
    # texts, then map(); any chunk it can't decide goes value by value)
    def add_many(self, texts, na):
        st = self.state
        if not texts:
            return
        if not na.isdisjoint(texts) or st in ("bool", "forced") or self.big is not None:
            for t in texts:
                self.add(t, t in na)
            return
        if st == "int" or (st == "empty" and not self.na_before):
            joined = "\n".join(texts)
            if joined.count("\n") == len(texts) - 1 and _INTS_RE.fullmatch(joined):
                vals = list(map(int, texts))
                if _I64_MIN <= min(vals) and max(vals) <= _I64_MAX:
                    if st == "empty":
                        self.state = "int"
                        self.nums = array.array("q")
                    self._keep_chunk(joined, "\n".join(map(str, vals)) == joined)
                    self._num_extend(vals)
                    return
        elif st == "float" or st == "empty":
            joined = "\n".join(texts)
            if joined.count("\n") == len(texts) - 1 and _FLOATS_RE.fullmatch(joined):
                ints = not self.fl and _INTS_RE.fullmatch(joined)
                if ints and not (_I64_MIN <= min(map(int, texts)) and max(map(int, texts)) <= _I64_MAX):
                    # (an integer outside int64 among integers and missing values: value by value, _big_int)
                    for t in texts:
                        self.add(t, False)
                    return
                if not self.fl and not ints and _wide_first(texts, _I64_MIN, _I64_MAX):
                    # (an integer outside int64 before the first float's text: pandas' uint64 parse overflows first, or
                    # gives up at a sign, _big_int)
                    for t in texts:
                        self.add(t, False)
                    return
                vals = list(map(float, texts))
                if st == "empty":
                    self._start_float_after_na()
                if not self.fl and not ints:
                    self.fl = True
                self._keep_chunk(joined, "\n".join(map(repr, vals)) == joined)
                self._num_extend(vals)
                return
        elif st == "str":
            self.budget.charge(64 * len(texts) + 4 * sum(map(len, texts)), "strings")
            self._list_extend(texts)
            return
        for t in texts:
            self.add(t, False)

    def _keep_chunk(self, joined, canonical):
        # (a chunk whose numbers don't reproduce its texts keeps them, joined:
        # one string, as pandas' token buffer keeps every text)
        if canonical:
            return
        self.budget.charge(_string_charge(len(joined)) + 72, "a chunk's original texts")
        if self.chunks is None:
            self.chunks = []
        self.chunks.append((self.n, joined))

    def _num_extend(self, vals):
        """Append vals, preflighting the growth: every resize array.extend
        makes on the way, the last two live together (r7 §E 1a)."""
        target = self.n + len(vals)
        cap, length = self.cap, self.n
        charges = []
        while cap < target:
            charges.append(8 * 2 * max(cap, 4))
            length = cap
            cap = _array_capacity(length, cap)
        if charges:
            peak = charges[-1] + (charges[-2] if len(charges) > 1 else 0)
            self.budget.charge(peak, "a numeric column's growth")
            self.nums.extend(vals)
            self.budget.release(self.charged + peak - charges[-1])
            self.charged = charges[-1]
            self.cap = cap
        else:
            self.nums.extend(vals)
        self.n = target

    def _list_extend(self, vals):
        k = len(self.lst) + len(vals)
        if k > self.lcap:
            new = _list_charge(k)
            self.budget.charge(new, "a column's list growth")
            self.lst.extend(vals)
            self.budget.release(self.lcharged)
            self.lcharged = new
            self.lcap = _list_capacity(k)
        else:
            self.lst.extend(vals)
        self.n += len(vals)

    def finish(self):
        """The column, cast to float32 or a smaller integer where that was asked for (see _narrowed), right after it
        is parsed, so that its errors come in field order, as pandas' parser converts each column in turn."""
        d, j, fl, budget = self.cast, self.j, self.fl, self.budget
        if not isinstance(d, _Narrowed):
            return self._finish_wide()
        try:
            col = self._finish_wide()
        except NotImplementedError as e:
            # (an integer beyond 2**53, which Sagebrush's int64 doesn't hold: out of every smaller integer's range,
            # pandas' unsafe conversion)
            if d.target == "float32" or "2**53" not in str(e):
                raise
            raise ValueError("cannot safely convert passed user dtype of %s for int64 dtyped data in column %d"
                             % (d.target, j)) from None
        return _narrowed(col, d, j, fl, budget)

    def _finish_wide(self):
        """The column; charges the output and the one conversion copy,
        then releases the builder; a forced int64 or float64 cast as pandas
        casts the inferred column."""
        if self.cast is None or self.n == 0:
            return self._finish_inferred()
        d, j = self.cast, self.j
        if d == "bool":
            return self._cast_bool()
        if self.state == "str" and self.big is not None:
            # (integers outside int64: pandas' uint64, a float64 column's floats, or its int64 refusal)
            if d == "int64":
                # (pandas: a float's text makes the column float64, a negative or wider integer overflows int64 and
                # uint64, and uint64 has no missing value)
                if self.bigs & 8:
                    raise OverflowError("Overflow")
                if self.bigs & 48 == 16:
                    # (only negative floats' texts after it: pandas' uint64 parse refuses the sign; one beyond uint64,
                    # or negative ones without a positive one, overflow)
                    if self.bigs & 4 or self.bigs & 3 == 2:
                        raise OverflowError("Overflow")
                    raise ValueError("Cannot convert to numerical dtype")
                if self.fl:
                    # (the column is float64: pandas casts it to int64 first, numpy's invalid cast for a value outside
                    # int64 or missing; -2**63 - 1 rounds to -2**63, in range)
                    if any(not -2.0 ** 63 <= _big_float(v) < 2.0 ** 63 for v in self.lst):
                        _invalid_cast()
                    raise ValueError("cannot safely convert passed user dtype of %s for float64 dtyped data in column %d" % (_named(d), j))
                # (one beyond uint64 overflows it; negative and positive ones together, or a missing value, are
                # numpy's refusal of the object array; negative ones alone overflow int64)
                if self.bigs & 4:
                    raise OverflowError("Overflow")
                if self.bigs & 3 == 3:
                    raise ValueError("Cannot convert to numerical dtype")
                if self.bigs & 2:
                    raise OverflowError("Overflow")
                if any(isinstance(v, float) for v in self.lst):
                    raise ValueError("Cannot convert to numerical dtype")
                raise ValueError("cannot safely convert passed user dtype of %s for uint64 dtyped data in column %d" % (_named(d), j))
            return self._big_floats()
        raw, chunks = self.raw, self.chunks
        if d == "float64" and self.state == "int" and (max(self.nums) > _EXACT or min(self.nums) < -_EXACT):
            # (an integer beyond 2**53 has no int64 column here: its float made directly, rounded as pandas')
            n, b = self.n, self.budget
            b.charge(16 * n, "a column's output")
            arr = np.array([float(x) for x in self.nums], dtype=np.float64)
            self.nums = None
            b.release(self.charged + 8 * n)
            self.charged = 0
            _negative_zeros(arr, raw, chunks)
            return self._masked(Column("float64", arr))
        col = self._finish_inferred()
        dt, v = col.dtype, col._pd_values
        if dt == d:
            if d == "float64" and self.widen_at:
                _negative_zeros(v[:self.widen_at], raw, chunks)
            return self._masked(col) if d == "float64" else col
        if dt in ("int64", "bool") and d == "float64":
            arr = _f64(np.asarray(v))
            if dt == "int64":
                # (an integer's float is its text's, except a zero's sign: '-0' is -0.0, as pandas' float parser)
                _negative_zeros(arr, raw, chunks)
                return self._masked(Column("float64", arr))
            # (a boolean's 1.0 or 0.0 is not a parsed float: no numeric marker matches it, as pandas')
            return Column("float64", arr)
        if dt == "bool":
            return Column("int64", np.asarray(v).astype(np.int64))
        if dt == "float64":
            arr = np.asarray(v)
            # (pandas parses integers and missing values as int64, refusing the missing ones; a column with a
            # float's text as float64, its values equal to a numeric marker missing, then cast: a missing value
            # can't be)
            if not self.fl:
                if np.isnan(arr).any():
                    raise ValueError("Integer column has NA values in column %d" % j)
            else:
                self._masked(col)
            inv = ~((arr >= -2.0 ** 63) & (arr < 2.0 ** 63))
            if inv.any() or not np.all(arr == np.floor(arr)):
                if inv.any():
                    # (a missing, infinite or out-of-range value: pandas casts the floats to int64 before it compares
                    # them, numpy's invalid cast first)
                    _invalid_cast()
                raise ValueError("cannot safely convert passed user dtype of %s for float64 dtyped data in column %d" % (_named(d), j))
            return Column("int64", arr.astype(np.int64))
        if dt == "object":
            # (bools with missing values)
            if d == "int64":
                raise ValueError("cannot safely convert passed user dtype of %s for <class 'numpy.bool'> dtyped "
                                 "data in column %d due to NA values" % (_named(d), j))
            return Column("float64", np.array([x if isinstance(x, float) else float(x) for x in v], dtype=np.float64))
        # (text: each value converted as Python does, the first failure its error; values that all convert are
        # still pandas' refusal, strings not being equal to numbers)
        for x in v:
            if isinstance(x, float):
                if d == "int64" and x != x:
                    raise ValueError("cannot convert float NaN to integer")
                continue
            try:
                (int if d == "int64" else float)(x)
            except ValueError:
                if d == "int64":
                    raise ValueError("invalid literal for int() with base 10: %r" % x) from None
                raise ValueError("could not convert string to float: %r" % x) from None
        raise ValueError("cannot safely convert passed user dtype of %s for object dtyped data in column %d" % (_named(d), j))

    def _big_floats(self):
        """A column of integers outside int64 (and floats, missing values) as float64, its output charged before
        it is made."""
        n = len(self.lst)
        self.budget.charge(8 * n + _list_charge(n), "a column's output")
        vals = [v if isinstance(v, float) else float(v) for v in self.lst]
        col = Column("float64", np.array(vals, dtype=np.float64))
        vals = None
        self.budget.release(_list_charge(n))
        self.lst = None
        return self._masked(col)

    def _cast_bool(self):
        """A forced bool column: pandas parses booleans (missing values its refusal), else infers the column and
        casts it, only 0 and 1 (as numbers) being safe; the refusal names the inferred dtype (integers with missing
        values are int64 there, as pandas' int parser has them before it widens)."""
        st, j = self.state, self.j

        def unsafe(what):
            return ValueError("cannot safely convert passed user dtype of bool for %s dtyped data in column %d" % (what, j))

        if st == "str" and self.big is not None:
            if self.fl:
                raise unsafe("float64")
            if any(isinstance(v, float) for v in self.lst) or self.bigs & 6:
                raise unsafe("object")
            raise unsafe("uint64")
        if st == "empty" or (st == "bool" and self.has_na):
            raise ValueError("Bool column has NA values in column %d" % j)
        if st == "str":
            raise unsafe("object")
        if st == "float" and not self.fl:
            raise unsafe("int64")
        col = self._finish_inferred()
        if col.dtype == "bool":
            return col
        arr = self._masked(col)._pd_values
        if bool(((arr == 0) | (arr == 1)).all()):
            return Column("bool", arr != 0)
        raise unsafe(col.dtype)

    def _masked(self, col):
        # (a float column's values equal to a numeric missing-value marker are missing, as pandas' float parser:
        # na_values=['0'] makes '-0' and '0.0' NaN)
        # (each value looked up in the markers' set itself, as isin's set lookup was (NaN never equal): nothing made
        # in proportion to the markers.  Charged before they are made: the values as a list of Python floats, the
        # list of hits and the mask, returned after the values are set)
        if self.na_f and col.dtype == "float64":
            arr = col._pd_values
            n = len(arr)
            tmp = 2 * _list_charge(n) + 32 * n + n
            self.budget.charge(tmp, "a column's missing-value check")
            try:
                hit = np.array([v in self.na_f for v in arr.tolist()], dtype=np.bool_)
                if hit.any():
                    arr[hit] = np.nan
            finally:
                hit = None
                self.budget.release(tmp)
        return col

    def _finish_inferred(self):
        st, n, b = self.state, self.n, self.budget
        if n == 0:
            return Column("object", [])
        if st == "empty":
            b.charge(16 * n, "a column's output")
            col = Column("float64", np.full(n, float("nan")))
            b.release(8 * n)
            return col
        if st in ("int", "float"):
            dt = "int64" if st == "int" else "float64"
            b.charge(16 * n, "a column's output")
            # (stored into a new array, which refuses an integer beyond 2**53: a copy of the buffer's would hold it, and
            # the column's operations refuse it later)
            vals = np.empty(n, dtype=dt)
            vals[:] = np.frombuffer(memoryview(self.nums), dtype=dt)
            col = Column(dt, vals)
            self.nums = None
            b.release(self.charged + 8 * n)
            self.charged = 0
            if st == "float" and self.cast is None:
                # (pandas parses a column of integers and missing values as int64, then makes it float64: its
                # missing values match by text alone, and '-0' is 0.0; a column with a float's text is parsed as
                # floats: '-0' is -0.0, an integer's too, and a value equal to a numeric marker is missing)
                arr = col._pd_values
                if not self.fl:
                    arr[arr == 0] = 0.0
                    return col
                if self.widen_at:
                    _negative_zeros(arr[:self.widen_at], self.raw, self.chunks)
                return self._masked(col)
            return col
        if st == "bool":
            if self.has_na:
                return self._finish_list("object")
            b.charge(2 * n, "a column's output")
            col = Column("bool", np.array(self.lst, dtype=bool))
            b.release(self.lcharged + n)
            self.lst = None
            return col
        if st == "str":
            if self.big is not None and self.fl and not self.bigs & 8 and self.bigs & 48 != 16:
                # (integers outside int64 with a float's text before any integer beyond uint64: pandas parses floats)
                return self._big_floats()
            if self.big is not None and self.fl and not self.na_lost:
                # (one beyond uint64 before a float's text, or only negative floats' texts after one: pandas keeps the
                # texts, a missing value's too)
                for pos, text in (self.na_raw or {}).items():
                    self.lst[pos] = text
                return self._finish_list(STR)
            if self.big is not None:
                raise NotImplementedError("pandas.read_csv: the integer %s is outside int64 (pandas makes uint64 or object), not in Sagebrush's pandas 0.x subset" % self.big)
            return self._finish_list(STR)
        d = self.forced
        if d in ("float64", "int64", "bool"):
            item = 1 if d == "bool" else 8
            b.charge(2 * item * n, "a column's output")
            col = Column(str(d), np.array(self.lst, dtype=str(d)))
            b.release(self.lcharged + item * n)
            self.lst = None
            return col
        return self._finish_list(d)

    def _finish_list(self, dtype):
        # (the list itself becomes the column: no copy)
        return Column(dtype, self.lst)


# --- the tokenizer ---------------------------------------------------------

# (tokenizer.c's states, as _Reader._machine runs them)
_S_RECORD, _S_FIELD, _S_IN, _S_QUOTED, _S_QQ, _S_CRNL, _S_CRNL_NOP = range(7)
_S_SKIP_FIELD, _S_SKIP_IN, _S_SKIP_QUOTED, _S_SKIP_QQ = range(7, 11)


class _Reader(object):
    """Records of field texts, a block of lines at a time, as tokenizer.c
    makes them.

    A block without the quote character, and without a lone \\r that
    tokenizer.c treats otherwise than \\n, is split into lines and the lines
    on sep.  Otherwise each line is a record: a line without the quote
    character split on sep, a line with it matched by a regex of quoted and
    unquoted fields; and a record that isn't one line (a quoted field that
    continues on the next line, a lone \\r with sep after it, a skipped
    line beginning with a lone \\r) goes through tokenizer.c's state machine.

    batch() returns (rows, numbers) with blank and skipped records left out
    (skip and skip_n are _Rows'), each number tokenizer.c's file_lines after
    the record: records and blank lines counted, a line end inside a quoted
    field not, so the line its errors name.  An EOF inside a quoted field is
    raised when its record is wanted, as pandas, which tokenizes only the
    rows it reads (nrows)."""

    def __init__(self, read, sep, quotechar, budget):
        self.read = read
        self.sep = sep
        self.q = quotechar
        self.budget = budget
        self.pending = ""
        self.pending_charge = 0
        self.eof = False
        self.more = False      # (the pending text ends inside a record: read on before tokenizing again)
        self.rec = 0           # (tokenizer.c's file_lines)
        self.error = None      # (the EOF inside a quoted field, raised by the next batch())
        self.skip = frozenset()
        self.skip_n = 0
        self.skip_max = -1
        self.kept = 0          # (the records kept so far, blank ones not counted)
        self.need = None       # (with a callable skiprows and nrows: the records pandas reads, past which it isn't called)
        self.total = 0
        self.block_charge = 0
        # (where pandas' reads begin, as positions in the text: tokenizer.c's WHITESPACE_LINE backs up to a line's
        # start but not past the read it is in, and a BOM is dropped at a read's start while no line has ended)
        self.raw = 0
        self.lead = 0         # (until a line has ended: tokenizer.c's state at a read's end, -1 after)
        self.cuts = []
        self.base = 0          # (the pending text's position)
        qe, se = re.escape(quotechar), re.escape(sep)
        # (a quoted field's closing quote is never followed by a quote: "x""
        # is a field still open, not x" closed, as tokenizer.c pairs quotes)
        self.field_re = re.compile(
            "(?:%s((?:[^%s]|%s%s)*)%s(?!%s)([^%s]*)|([^%s]*))(?:%s|\\Z)" % (qe, qe, qe, qe, qe, qe, se, se, se))
        self.stop_re = re.compile("[%s\r\n]" % se)
        # (sep the quote character: a quote at a field's start opens a quoted field, as tokenizer.c checks the
        # quote first; such a line goes through the state machine)
        self.same = sep == quotechar
        budget.charge(_BLOCK * 4 + _FIELD_CAP * 4, "the parser's buffers")

    def skipping(self, skip, skip_n):
        self.skip = skip
        self.skip_n = skip_n
        self.skip_max = (float("inf") if isinstance(skip, _SkipCall) else max(skip)) if skip else -1

    def _skipped(self, rec):
        # (tokenizer.c's skip_this_line, for the record after rec records; a callable isn't called past the records
        # pandas tokenizes)
        if rec < self.skip_n:
            return True
        if self.need is not None and self.kept >= self.need:
            return False
        return rec in self.skip

    def _block(self):
        # (pandas' read size, so that each read here is one of pandas': a stream returning less than asked has
        # pandas' reads end where they do here)
        s = self.read(_PD_READ)
        if not isinstance(s, str):
            raise _unsupported("a binary file object")
        if not s:
            self.eof = True
            return ""
        self.raw += len(s)
        if self.lead >= 0:
            if s.startswith("\ufeff"):
                s = s[1:]
            self._first_line(s)
        self.cuts.append(self.total)
        self.total += len(s)
        if self.budget.finite and self.total > _INPUT_CAP:
            raise ValueError("read_csv: the input is larger than %d bytes, the cap under Sagebrush's limits (%r is finite)" % (_INPUT_CAP, _LIMIT_KEY))
        return s

    def _first_line(self, s):
        # (tokenizer.c drops a BOM at a read's start while no line has ended: a line end outside a quoted field,
        # a blank line's too, over the reads so far.  States: 0 a record's start, 5 only blanks so far
        # (WHITESPACE_LINE), 6 a field's start after sep, 1 in a field, 2 in a quoted one, 3 a quote in it,
        # 4 after a record's \r)
        q, sep, st = self.q, self.sep, self.lead
        skipped = self._skipped(0)   # (a skipped line has no WHITESPACE_LINE: its quote opens only at a field's start)
        blanks = False   # (blanks of the line in this read: WHITESPACE_LINE backs up to them, not past the read)
        for c in s:
            if st == 4:
                # (after a record's \r tokenizer.c ends the line at the next character: a BOM starting the next
                # read is still dropped)
                self.lead = -1
                return
            if st == 2:
                if c == q:
                    st = 3
                continue
            if st == 3 and c == q:
                st = 2
                continue
            if c == "\n":
                self.lead = -1
                return
            if c == "\r":
                # (a skipped line's \r ends it at once: SKIP_LINE counts the line, then EAT_CRNL_NOP; so does a
                # blank line's, START_RECORD's or WHITESPACE_LINE's \r)
                if st == 0 or st == 5 or skipped:
                    self.lead = -1
                    return
                st = 4
                continue
            if (st == 0 or st == 5) and (c == " " or c == "\t") and c != sep and not skipped:
                st = 5
                blanks = True
                continue
            if st == 5:
                # (the field begins at the blanks in this read, a quote then a character of it; with none, at c)
                st = 1 if blanks else 0
            if st == 0 and skipped:
                # (a skipped line's first character: a quote opens a quoted field, anything else, sep too, is in a
                # field, as skip_this_line's branch of START_RECORD)
                st = 2 if c == q else 1
                continue
            # (a field's start checks the quote before sep, as tokenizer.c: sep may be the quote character)
            st = 2 if (st == 0 or st == 6) and c == q else (6 if c == sep else 1)
        self.lead = st

    def _refill(self):
        """(the pending text with the next block, the end of its complete
        lines), or (None, 0) at the end."""
        b = self.budget
        b.release(self.block_charge)
        self.block_charge = 0
        # (a record that continues past the text: at least a block more before it is tokenized again)
        want = len(self.pending) + _BLOCK if self.more else 0
        self.more = False
        while True:
            if self.eof and not self.pending:
                return None, 0
            if not self.eof:
                s = self._block()
                if s:
                    # (the text pending is a string about to be created)
                    new = _string_charge(len(self.pending) + len(s))
                    b.charge(new, "the parser's pending text")
                    self.pending += s
                    b.release(self.pending_charge)
                    self.pending_charge = new
            text = self.pending
            if self.eof:
                k = len(text)
            else:
                if len(text) < want:
                    continue
                # (up to the last line end, but not a final \r: a \n may
                # follow it in the next block)
                end = len(text) - 1 if text.endswith("\r") else len(text)
                k = max(text.rfind("\n", 0, end), text.rfind("\r", 0, end)) + 1
                if k == 0:
                    continue
            # (the block's tokens, before they are created: its lines, its
            # fields and their lists, bounded by its separators and length)
            nlines = text.count("\n", 0, k) + text.count("\r", 0, k) + 1
            nfields = text.count(self.sep, 0, k) + nlines
            charge = 64 * (2 * nlines + 2 * nfields) + 8 * k + 16 * nfields
            b.charge(charge, "a block's fields")
            self.block_charge = charge
            return text, k

    def batch(self):
        """(rows, numbers) of the next block, or None at the end."""
        while True:
            if self.error is not None:
                raise self.error
            text, k = self._refill()
            if text is None:
                return None
            rows, nums, pos = self._records(text, k)
            self.pending = text[pos:]
            self.base += pos
            cuts = self.cuts
            if len(cuts) > 64 and cuts[32] <= self.base:
                del cuts[:bisect.bisect_right(cuts, self.base) - 1]
            if rows:
                return rows, nums

    def _records(self, text, k):
        """The records of text that begin before k (one may end after it):
        (rows, numbers, where the first record not taken begins)."""
        q, sep = self.q, self.sep
        lone = text.count("\r", 0, k) != text.count("\r\n", 0, k)
        cut = self._cut_lines(text, k)
        skipping = self.skip_n > self.rec or self.skip_max >= self.rec
        if (not cut and text.find(q, 0, k) < 0
                and not (lone and (skipping or text.find("\r" + sep, 0, k + 1) >= 0))):
            # (no quote, no line a read begins in the leading blanks of, and every lone \r a line end as \n is)
            lines = _LINE_RE.split(text[:k])
            if lines and lines[-1] == "":
                lines.pop()
            first = self.rec + 1
            self.rec += len(lines)
            rows = [line.split(sep) for line in lines]
            if self.total and lines and max(map(len, lines)) > _FIELD_CAP:
                for r in rows:
                    _check_fields(r)
            rows, nums = self._keep(rows, range(first, first + len(lines)))
            return rows, nums, k
        rows, nums = [], []
        n = len(text)
        parts = _LINE_END_RE.split(text[:k])
        if parts[-1] == "":
            parts.pop()
        nparts = len(parts)
        same = self.same
        pos = 0
        t = 0
        while t < nparts:
            line = parts[t]
            end = parts[t + 1] if t + 1 < nparts else ""
            nxt = pos + len(line) + len(end)
            rec = self.rec
            skipped = skipping and self._skipped(rec)
            if (end == "\r" and ((nxt < n and text[nxt] == sep) or (skipped and not line))) or (cut and pos in cut):
                # (a lone \r with sep after it: after a blank or skipped line, tokenizer.c's EAT_CRNL_NOP eats the
                # sep; after a record, EAT_CRNL starts the next one at a field, past skip_this_line; a skipped line
                # beginning with a lone \r runs on to the next line end; and a line whose leading blanks a read
                # begins in loses those before the read)
                r = None
            elif q not in line:
                self.rec = rec + 1
                pos = nxt
                t += 2
                if not skipped:
                    r = line.split(sep)
                    if len(line) > _FIELD_CAP:
                        _check_fields(r)
                    if len(r) > 1 or r[0].strip(" \t"):
                        rows.append(r)
                        nums.append(rec + 1)
                        self.kept += 1
                continue
            else:
                # (a skipped line's first character is in a field, sep too, so a quote after it is no field's start:
                # the state machine's)
                r = None if same or (skipped and line.startswith(sep)) else self._match(line)
            if r is not None:
                self.rec = rec + 1
                pos = nxt
                t += 2
                if not skipped:
                    rows.append(r)
                    nums.append(rec + 1)
                    self.kept += 1
                continue
            got = self._machine(text, pos)
            if got is None:
                # (the record continues past the text read)
                self.more = True
                break
            rows += got[0]
            nums += got[1]
            self.kept += len(got[0])
            if self.error is not None:
                pos = got[2]
                break
            # (on to the line the machine stopped at: it stops after a line end)
            while t < nparts and pos < got[2]:
                pos += len(parts[t]) + (len(parts[t + 1]) if t + 1 < nparts else 0)
                t += 2
            if pos != got[2]:
                pos = got[2]
                break
        return rows, nums, pos

    def _read_start(self, j):
        # (where the read holding text[j] begins, in the text; 0 before it)
        cuts = self.cuts
        t = bisect.bisect_right(cuts, self.base + j) - 1
        return max(cuts[t] - self.base, 0) if t >= 0 else 0

    def _cut_lines(self, text, k):
        """The starts of the lines before k whose leading blanks (not sep) a
        read begins in, before a character that isn't a line end: tokenizer.c
        reads them from the read's start."""
        cuts = self.cuts
        base = self.base
        t = bisect.bisect_right(cuts, base)
        out = None
        blank = " \t".replace(self.sep, "")
        n = len(text)
        while t < len(cuts) and cuts[t] < base + k:
            c = cuts[t] - base
            t += 1
            start = max(text.rfind("\n", 0, c), text.rfind("\r", 0, c)) + 1
            if start == c or text[start:c].strip(blank):
                continue
            j = c
            while j < n and text[j] in blank:
                j += 1
            if j >= n or text[j] not in "\r\n":
                if out is None:
                    out = set()
                out.add(start)
        return out

    def _keep(self, rows, nums):
        # (the rows not skipped or blank)
        skip, skip_n = self.skip, self.skip_n
        first = nums[0] - 1 if len(nums) else 0
        nums = list(nums)
        if isinstance(skip, _SkipCall):
            # (a callable: called record by record, in order, while pandas would read on)
            out, onums = [], []
            for r, num in zip(rows, nums):
                if self._skipped(num - 1) or _is_blank_row(r):
                    continue
                out.append(r)
                onums.append(num)
                self.kept += 1
            return out, onums
        if (skip_n and first < skip_n) or (skip and self.skip_max >= first):
            keep = [i for i in range(len(rows)) if first + i >= skip_n and (first + i) not in skip]
            if len(keep) != len(rows):
                rows, nums = [rows[i] for i in keep], [nums[i] for i in keep]
        if rows and min(map(len, rows)) == 1:
            keep = [i for i, r in enumerate(rows) if not _is_blank_row(r)]
            if len(keep) != len(rows):
                rows, nums = [rows[i] for i in keep], [nums[i] for i in keep]
        return rows, nums

    def _match(self, line):
        """The fields of a line whose quoted fields all close on it, by
        regex; None for the state machine."""
        q = self.q
        out = []
        pos = 0
        n = len(line)
        m = self.field_re
        while True:
            r = m.match(line, pos)
            if r is None:
                return None
            quoted, after, plain = r.group(1), r.group(2), r.group(3)
            if quoted is not None:
                out.append(quoted.replace(q + q, q) + after)
            else:
                if plain.startswith(q):
                    return None
                out.append(plain)
            pos = r.end()
            if pos >= n:
                # (a separator ending the line: one more, empty field)
                if r.group(0).endswith(self.sep):
                    out.append("")
                break
        for f in out:
            if len(f) > _FIELD_CAP:
                _check_fields(out)
        return out

    def _machine(self, text, pos):
        """tokenizer.c's state machine from the start of a record at pos
        until it is back at the start of one (past a lone \\r with sep after
        it, on into the next record): (rows, numbers, the position), or None
        when the text ends first and more may come."""
        q, sep, eof = self.q, self.sep, self.eof
        stop = self.stop_re
        n = len(text)
        rec = self.rec
        rows, nums = [], []
        fields, cur = [], []
        size = 0
        i = pos
        state = _S_RECORD
        started = chained = False
        while True:
            if state == _S_RECORD and started and not chained:
                break
            if i >= n:
                if not eof:
                    return None
                # (parser_handle_eof)
                if state == _S_QUOTED:
                    self.error = ParserError("Error tokenizing data. C error: EOF inside string starting at row %d" % rec)
                elif state in (_S_FIELD, _S_IN, _S_QQ, _S_CRNL):
                    if state != _S_CRNL:
                        fields.append("" if state == _S_FIELD else "".join(cur))
                    rec += 1
                    rows.append(fields)
                    nums.append(rec)
                elif state >= _S_SKIP_FIELD:
                    rec += 1
                break
            c = text[i]
            if state == _S_RECORD:
                started = True
                chained = False
                if self._skipped(rec):
                    i += 1
                    if c == q:
                        state = _S_SKIP_QUOTED
                    elif c == "\n":
                        rec += 1
                    else:
                        # (a lone \r too: skip_this_line's line runs on to the next line end)
                        state = _S_SKIP_IN
                    continue
                if c == "\n":
                    rec += 1
                    i += 1
                    continue
                if c == "\r":
                    rec += 1
                    i += 1
                    state = _S_CRNL_NOP
                    continue
                if (c == " " or c == "\t") and c != sep:
                    # (WHITESPACE_LINE: a blank line, or back to the line's start as a record)
                    j = i
                    while j < n and (text[j] == " " or text[j] == "\t") and text[j] != sep:
                        j += 1
                    if j >= n:
                        if not eof:
                            return None
                        i = n
                        break
                    if text[j] == "\n":
                        rec += 1
                        i = j + 1
                        continue
                    if text[j] == "\r":
                        rec += 1
                        i = j + 1
                        state = _S_CRNL_NOP
                        continue
                    # (not past the start of the read j is in)
                    i = max(text.rfind("\n", 0, j) + 1, text.rfind("\r", 0, j) + 1, self._read_start(j))
                state = _S_FIELD
                continue
            if state == _S_FIELD:
                i += 1
                if c == "\n":
                    fields.append("")
                    rec += 1
                    rows.append(fields)
                    nums.append(rec)
                    fields = []
                    state = _S_RECORD
                elif c == "\r":
                    fields.append("")
                    state = _S_CRNL
                elif c == q:
                    cur = []
                    size = 0
                    state = _S_QUOTED
                elif c == sep:
                    fields.append("")
                else:
                    i -= 1
                    cur = []
                    size = 0
                    state = _S_IN
                continue
            if state == _S_QUOTED:
                j = text.find(q, i)
                if j < 0:
                    j = n
                size += j - i
                if size > _FIELD_CAP:
                    raise ValueError("read_csv: a field is longer than %d characters, Sagebrush's field cap" % _FIELD_CAP)
                cur.append(text[i:j])
                i = j
                if j < n:
                    i += 1
                    state = _S_QQ
                continue
            if state == _S_IN:
                m = stop.search(text, i)
                j = m.start() if m is not None else n
                size += j - i
                if size > _FIELD_CAP:
                    raise ValueError("read_csv: a field is longer than %d characters, Sagebrush's field cap" % _FIELD_CAP)
                cur.append(text[i:j])
                i = j
                if j >= n:
                    continue
                c = text[j]
                i += 1
                fields.append("".join(cur))
                if c == "\n":
                    rec += 1
                    rows.append(fields)
                    nums.append(rec)
                    fields = []
                    state = _S_RECORD
                elif c == "\r":
                    state = _S_CRNL
                else:
                    state = _S_FIELD
                continue
            if state == _S_QQ:
                i += 1
                if c == q:
                    cur.append(q)
                    size += 1
                    state = _S_QUOTED
                elif c == sep:
                    fields.append("".join(cur))
                    state = _S_FIELD
                elif c == "\n":
                    fields.append("".join(cur))
                    rec += 1
                    rows.append(fields)
                    nums.append(rec)
                    fields = []
                    state = _S_RECORD
                elif c == "\r":
                    fields.append("".join(cur))
                    state = _S_CRNL
                else:
                    i -= 1
                    state = _S_IN
                continue
            if state == _S_CRNL:
                # (the record ends; a sep after the \r begins the next at a field, an empty one ended)
                rec += 1
                rows.append(fields)
                nums.append(rec)
                fields = []
                state = _S_RECORD
                if c == "\n":
                    i += 1
                elif c == sep:
                    i += 1
                    fields = [""]
                    state = _S_FIELD
                continue
            if state == _S_CRNL_NOP:
                # (after a blank or skipped line's \r: a \n or sep is eaten)
                state = _S_RECORD
                if c == "\n":
                    i += 1
                elif c == sep:
                    i += 1
                    chained = True
                continue
            # (a skipped line: its quotes still pair, as tokenizer.c's *_IN_SKIP_LINE states)
            if state == _S_SKIP_QUOTED:
                j = text.find(q, i)
                if j < 0:
                    i = n
                else:
                    i = j + 1
                    state = _S_SKIP_QQ
                continue
            if state == _S_SKIP_IN:
                # (to its next sep or line end, the quote character ordinary)
                m = stop.search(text, i)
                if m is None:
                    i = n
                    continue
                i = m.start()
                c = text[i]
            i += 1
            if c == "\n":
                rec += 1
                state = _S_RECORD
            elif c == "\r":
                rec += 1
                state = _S_CRNL_NOP
            elif c == q and state != _S_SKIP_IN:
                state = _S_SKIP_QUOTED
            elif c == sep:
                state = _S_SKIP_FIELD
            else:
                state = _S_SKIP_IN
        self.rec = rec
        return rows, nums, i

    def close(self):
        self.budget.release(self.block_charge + self.pending_charge)
        self.block_charge = self.pending_charge = 0


def _check_fields(fields):
    for f in fields:
        if len(f) > _FIELD_CAP:
            raise ValueError("read_csv: a field is longer than %d characters, Sagebrush's field cap" % _FIELD_CAP)


def _is_blank_row(r):
    return len(r) == 1 and not r[0].strip(" \t")


# --- read_csv --------------------------------------------------------------

def _digits(k):
    # (len(str(k)) for k >= 0, without making the string)
    n = 1
    while k >= 10:
        k //= 10
        n += 1
    return n


def _mangle(labels, budget, renamed=None):
    """The header's labels, an empty one named 'Unnamed: i' and a repeated
    one 'x.1', 'x.2', ... as pandas 3.1's mangle_dupe_names: the named
    columns first, then the unnamed, and a candidate already among the
    labels skipped, so a,a,a.1 is a, a.2, a.1 and ,Unnamed: 0 is
    Unnamed: 0.1, Unnamed: 0.  Every growth is preflighted (the review's
    #626 finding): the output list's slots first, then each new label
    string before it is made and each entry of the names seen before it is
    added; a refusal returns everything charged here.  The seen names'
    entries are returned at the end, the output's stay (the labels are kept).
    With renamed (a dict), each renamed position's label before it, charged
    and kept: a dict dtype's entry for it is the renamed column's too."""
    charged = 0
    seen_charge = 0
    try:
        c = _list_charge(len(labels))
        budget.charge(c, "the column labels")
        charged += c
        out = []
        unnamed = []
        for i, lab in enumerate(labels):
            if lab == "" or lab is None:
                c = _string_charge(9 + _digits(i))
                budget.charge(c, "a column label")
                charged += c
                lab = "Unnamed: %d" % i
                unnamed.append(i)
            out.append(lab)
        # (the labels as they stand, with their multiplicities: pandas' `col in names`; and pandas' counts)
        c = _RAW_ENTRY * len(out)
        budget.charge(c, "the column labels")
        charged += c
        seen_charge += c
        present = {}
        for lab in out:
            present[lab] = present.get(lab, 0) + 1
        counts = {}
        first = set(unnamed)
        for i in [i for i in range(len(out)) if i not in first] + unnamed:
            lab = out[i]
            k = counts.get(lab, 0)
            new = lab
            if k > 0:
                while k > 0:
                    counts[lab] = k + 1
                    c = _string_charge(len(lab) + 1 + _digits(k))
                    budget.charge(c, "a column label")
                    charged += c
                    new = "%s.%d" % (lab, k)
                    if new in present:
                        k += 1
                    else:
                        k = counts.get(new, 0)
                    if k > 0:
                        # (a name already taken: dropped, its reference first,
                        # then its charge; the r2 review's note)
                        new = None
                        budget.release(c)
                        charged -= c
                if present[lab] == 1:
                    del present[lab]
                else:
                    present[lab] -= 1
                present[new] = present.get(new, 0) + 1
                if renamed is not None:
                    budget.charge(_RAW_ENTRY, "the column labels")
                    charged += _RAW_ENTRY
                    renamed[i] = lab
                out[i] = new
            if new not in counts:
                budget.charge(_RAW_ENTRY, "the column labels")
                charged += _RAW_ENTRY
                seen_charge += _RAW_ENTRY
            counts[new] = k + 1
    except BaseException:
        budget.release(charged)
        raise
    budget.release(seen_charge)
    return out


def _open(src):
    if isinstance(src, str):
        if re.match(r"(?i)(https?|ftp|s3|gs)://", src):
            raise NotImplementedError("read_csv from a URL isn't supported; download the file into the project first")
        f = open(src, "r", encoding="utf-8", newline="")
        return f.read, f.close
    try:
        read = src.read
    except AttributeError:
        raise _unsupported("filepath_or_buffer of type %s" % type(src).__name__) from None
    return read, None


def read_csv(filepath_or_buffer, *, sep=",", header="infer", names=None, index_col=None, usecols=None,
             na_values=None, keep_default_na=True, dtype=None, nrows=None, skiprows=None,
             quotechar='"', parse_dates=False, **kwargs):
    for k in kwargs:
        raise _unsupported(k + "=")
    if not isinstance(sep, str) or len(sep) != 1 or sep in ("\n", "\r"):
        raise _unsupported("sep=%r (only a one-character separator)" % (sep,))
    if not isinstance(quotechar, str) or len(quotechar) != 1:
        raise _unsupported("quotechar=%r" % (quotechar,))
    if ord(sep) > 127 or ord(quotechar) > 127:
        # (more than one byte in UTF-8: pandas falls back to its python engine, with a ParserWarning, and the csv
        # module's rules (a \r in a StringIO's line is its error), not tokenizer.c's)
        raise _unsupported("%s=%r (a character outside ASCII: pandas reads it with its python engine)"
                           % ("sep" if ord(sep) > 127 else "quotechar", sep if ord(sep) > 127 else quotechar))
    if parse_dates is not False:
        raise _unsupported("parse_dates=%r" % (parse_dates,))
    if names is not None:
        # (pandas' _validate_names: len() first, so names=5 is Python's TypeError)
        if len(names) != len(set(names)):
            raise ValueError("Duplicate names are not allowed.")
        if isinstance(names, (str, bytes, set, frozenset)):
            raise ValueError("Names should be an ordered collection.")
        names = list(names)
    if header == "infer":
        header = None if names is not None else 0
    elif header is not None:
        # (pandas' validate_header_arg)
        if isinstance(header, (bool, np.bool_)):
            raise TypeError("Passing a bool to header is invalid. Use header=None for no header or header=int or "
                            "list-like of ints to specify the row(s) making up the column names")
        if isinstance(header, (int, np.integer)):
            if header < 0:
                raise ValueError("Passing negative integer to header is invalid. For no header, use header=None instead")
            header = int(header)
        elif isinstance(header, (list, tuple)):
            raise _unsupported("header=%r" % (header,))
        else:
            raise ValueError("header must be integer or list of integers")
    if usecols is not None:
        usecols = _usecols_arg(usecols)
    if nrows is not None:
        # (pandas' validate_integer: an integral float is its int (int(inf) is Python's OverflowError, int(nan) its
        # ValueError), a bool or any other non-integer is refused)
        if isinstance(nrows, (float, np.floating)):
            if int(nrows) != nrows:
                raise ValueError("'nrows' must be an integer >=0")
            nrows = int(nrows)
        if isinstance(nrows, (bool, np.bool_)) or not isinstance(nrows, (int, np.integer)) or nrows < 0:
            raise ValueError("'nrows' must be an integer >=0")
        nrows = int(nrows)
    if skiprows is None:
        skip = frozenset()
        skip_n = 0
    elif isinstance(skiprows, int) and not isinstance(skiprows, bool):
        skip, skip_n = frozenset(), skiprows
    elif isinstance(skiprows, (list, tuple, set, range)):
        skip, skip_n = frozenset(skiprows), 0
    elif callable(skiprows):
        # (called with each record's number, as pandas' skip_this_line: a true result skips the record)
        skip, skip_n = _SkipCall(skiprows), 0
    else:
        raise _unsupported("skiprows=%r" % (skiprows,))
    na = set(_DEFAULT_NA) if keep_default_na else set()
    if na_values is not None:
        if isinstance(na_values, (str, bytes, int, float, np.number, np.bool_)):
            # (one marker, as pandas takes a scalar)
            na.update(_na_texts([na_values]))
        elif isinstance(na_values, (list, tuple, set)):
            na.update(_na_texts(na_values))
        elif isinstance(na_values, np.ndarray) and na_values.ndim == 1:
            # (its elements as numpy scalars: a float32 one's str is its own shortest text)
            na.update(_na_texts([na_values[i] for i in range(len(na_values))]))
        else:
            raise _unsupported("na_values of type %s" % type(na_values).__name__)
    if index_col is not None and index_col is not False and (isinstance(index_col, bool) or not isinstance(index_col, (int, str))):
        raise _unsupported("index_col=%r (only one column)" % (index_col,))
    if isinstance(dtype, dict):
        # (pandas reads every entry's dtype, a column's or not)
        for d in dtype.values():
            _dtype_arg(d)
        if index_col is not None and index_col is not False and usecols is not None and \
                any(isinstance(k, int) and _narrowing(v) for k, v in dtype.items()):
            # (a dtype by position for float32 or a smaller integer, with usecols and an index column: which column
            # pandas narrows there is not followed here; refused rather than left wide)
            raise _unsupported("dtype={position: float32 or a smaller integer} with usecols= and index_col=")
    elif dtype is not None:
        _dtype_arg(dtype)

    budget = _make_budget()
    read, close = _open(filepath_or_buffer)
    try:
        return _parse(read, sep, quotechar, header, names, index_col, usecols, na, dtype, nrows,
                      skip, skip_n, budget)
    finally:
        if close is not None:
            close()


_USECOLS_MSG = "'usecols' must either be list-like of all strings, all unicode, all integers or a callable."


class _SkipCall(object):
    """A callable skiprows as the set of the records it skips: called once
    per record, as pandas (the reader may look at a record twice)."""

    __slots__ = ("f", "seen")

    def __init__(self, f):
        self.f = f
        self.seen = {}

    def __contains__(self, rec):
        seen = self.seen
        if rec not in seen:
            if len(seen) > 64:
                # (records come in order: only the latest can be looked at again)
                for r in [r for r in seen if r < rec - 32]:
                    del seen[r]
            seen[rec] = bool(self.f(rec))
        return seen[rec]

    def __bool__(self):
        return True


def _usecols_arg(usecols):
    """usecols as pandas' _validate_usecols_arg: list-like, all strings or all integers (no bools), as a list without
    repeats; a callable as it is (called with each column's label once the labels are known, _parse_rows)."""
    if callable(usecols):
        return usecols
    if isinstance(usecols, Index):
        # (an Index: its labels, if integers, strings or objects; pandas infers the others' kind from the dtype, so
        # an empty bool or float Index is refused as a non-empty one is)
        if str(usecols.dtype) not in ("int64", "int32", "int16", "int8", "uint32", "uint16", "uint8", "str", "object"):
            raise ValueError(_USECOLS_MSG)
        usecols = usecols.tolist()
    if isinstance(usecols, (str, bytes)) or not isinstance(usecols, (list, tuple, set, frozenset, range, dict, np.ndarray)):
        raise ValueError(_USECOLS_MSG)
    if isinstance(usecols, np.ndarray) and usecols.dtype.kind not in "iuUSO":
        # (pandas infers the array's kind: an empty float array is 'floating', not 'empty')
        raise ValueError(_USECOLS_MSG)
    out = []
    for u in usecols:
        if isinstance(u, np.integer):
            u = int(u)
        elif isinstance(u, np.str_):
            u = str(u)
        if u not in out:
            out.append(u)
    if not (all(isinstance(u, int) and not isinstance(u, bool) for u in out) or all(isinstance(u, str) for u in out)):
        raise ValueError(_USECOLS_MSG)
    return out


# (dtype names pandas understands that the parser doesn't build: numpy's and pandas' extension dtypes; any other
# string is pandas' TypeError, as numpy's)
_NP_DTYPE_RE = re.compile(
    r"[<>=|]?(?:[?bBhHiIlLqQpPefdgFDGSUVOMmac][0-9]*|(?:u?int|float|complex|bool|object|str|bytes|void|datetime64|"
    r"timedelta64|longlong|ulonglong|short|ushort|intc|uintc|intp|uintp|byte|ubyte|half|single|double|longdouble|"
    r"csingle|cdouble|clongdouble|str_|bytes_|object_|bool_)[0-9]*)(?:\[[^\]]*\])?")
_PD_DTYPE_RE = re.compile(
    r"U?Int(?:8|16|32|64)|Float(?:32|64)|boolean|string(?:\[[a-z]+\])?|category|[Pp]eriod\[[^\]]*\]|"
    r"[Ii]nterval(?:\[.*\])?|Sparse(?:\[.*\])?|(?:datetime64|M8)\[[^\]]*\]|.+\[pyarrow\]")


def _dtype_arg(d):
    """A dtype argument's validity, as pandas_dtype's: an unknown name or a number is its TypeError (the dtypes
    the parser doesn't build are refused where a column has them)."""
    try:
        resolve_dtype(d)
        return
    except NotImplementedError:
        pass
    if isinstance(d, str):
        if not (_NP_DTYPE_RE.fullmatch(d) or _PD_DTYPE_RE.fullmatch(d)):
            raise TypeError("data type %r not understood" % (d,))
    elif isinstance(d, (int, float)) and not isinstance(d, bool):
        raise TypeError("Cannot interpret '%r' as a data type" % (d,))


def _invalid_cast():
    """numpy's invalid value in a float-to-int64 cast, as its error state (np.errstate, np.seterr) has it: a
    RuntimeWarning, nothing, or FloatingPointError."""
    mode = np.geterr()["invalid"]
    if mode == "raise":
        raise FloatingPointError("invalid value encountered in cast")
    if mode == "warn":
        warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=3)


def _big_float(v):
    # (a value of a column of integers outside int64 (its text, or NaN for a missing one) as float64)
    try:
        return float(v)
    except (OverflowError, ValueError):
        return float("nan")


def _no_rows_label_error(dtype, n):
    """A missing index_col label with no rows: pandas' empty-frame path reads a dict dtype's integer keys as
    positions among the n columns (the kept ones, or all with no usecols or usecols=[]) first, one out of range its
    IndexError; then it takes the label as a position, its TypeError."""
    if isinstance(dtype, dict) and any(isinstance(k, int) and not isinstance(k, bool) and not -n <= k < n
                                       for k in dtype):
        return IndexError("list index out of range")
    return TypeError("unsupported operand type(s) for -: 'str' and 'int'")


def _index_column(col, convert=True, na_f=None, budget=None):
    """An index column as pandas' index conversion leaves it: with convert,
    an object column of numbers (booleans with missing values, or blocks of
    different dtypes) is numeric, as pandas' maybe_convert_numeric: float64
    with a float among them, else int64, True 1; then with na_f, a number
    equal to a numeric missing-value marker is missing, and a boolean equal
    to one True (pandas puts NaN into the bool array).  Each new array is
    charged before it is made."""
    b = budget if budget is not None else _NoBudget()
    n = len(col)
    if convert and col.dtype == "object" and n:
        v = col._pd_values
        if not any(isinstance(x, str) for x in v):
            # (the list of numbers on the way charged with the array, returned after)
            tmp = _list_charge(n) + 32 * n
            b.charge(8 * n + tmp, "the index's conversion")
            if any(isinstance(x, float) for x in v):
                col = Column("float64", np.array([float(x) for x in v], dtype=np.float64))
            else:
                col = Column("int64", np.array([int(x) for x in v], dtype=np.int64))
            b.release(tmp)
    if na_f and col.dtype in ("int64", "float64", "bool"):
        arr = col._pd_values
        # (each label looked up in the markers' set itself, as isin's set lookup was (True equal to 1.0, NaN never
        # equal): nothing made in proportion to the markers.  Charged before they are made: the labels as a list of
        # Python numbers and the list of hits, returned after the check; the mask, returned when the index is made)
        tmp = 2 * _list_charge(n) + 32 * n
        b.charge(tmp + n, "the index's missing-value check")
        hit = np.array([v in na_f for v in np.asarray(arr).tolist()], dtype=np.bool_)
        b.release(tmp)
        try:
            if hit.any():
                if col.dtype == "bool":
                    b.charge(n, "the index's missing values")
                    arr = arr.copy()
                    arr[hit] = True
                    return Column("bool", arr)
                b.charge(8 * n, "the index's missing values")
                arr = _f64(arr)
                arr[hit] = np.nan
                col = Column("float64", arr)
        finally:
            hit = None
            b.release(n)
    return col


def _cast_index(col, d, budget):
    """The index column cast to a dict dtype's entry, as pandas' astype of the index (strings converted as Python
    converts them), its output and the lists made on the way charged before they are made."""
    v = col._pd_values
    n = len(v)
    if d is STR or d == "object":
        # (the values as a list: an array's Python numbers too)
        tmp = _list_charge(n) + (32 * n if isinstance(v, np.ndarray) else 0)
        if d == "object" or col.dtype is STR:
            budget.charge(tmp, "the index's cast")
            return Column(d, v.tolist() if isinstance(v, np.ndarray) else list(v))
        # (charged before the strings are made: at most 24 characters each, a number's repr; the excess and the
        # list of numbers returned)
        bound = _list_charge(n) + n * _string_charge(24)
        budget.charge(tmp + bound, "the index's cast")
        vals = v.tolist() if isinstance(v, np.ndarray) else v
        texts = [x if isinstance(x, str) or (isinstance(x, float) and x != x) else str(x) for x in vals]
        vals = None
        budget.release(tmp + bound - _list_charge(n) - sum(_string_charge(len(t)) for t in texts if isinstance(t, str)))
        return Column(STR, texts)
    if col.dtype in ("int64", "float64", "bool"):
        arr = np.asarray(v)
        budget.charge((1 if d == "bool" else 8) * n, "the index's cast")
        if d == "float64":
            return Column("float64", _f64(arr))
        if d == "bool":
            return Column("bool", arr.astype(bool))
        if d == "int64":
            if col.dtype == "float64":
                if not np.isfinite(arr).all():
                    # (a label made missing by a numeric marker ('-0' with na_values='0'), or an infinite one: pandas'
                    # astype refuses it)
                    from .errors import IntCastingNaNError
                    raise IntCastingNaNError("Cannot convert non-finite values (NA or inf) to integer")
                if not bool(((arr == np.floor(arr)) & (arr >= -2.0 ** 63) & (arr < 2.0 ** 63)).all()):
                    raise ValueError("Trying to coerce float values to integers")
            return Column("int64", arr.astype(np.int64))
    if col.dtype is STR or col.dtype == "object":
        # (strings, read in place: Python's int() and float() of each, a missing value NaN; bool() is a non-empty
        # string's truth; the list of results charged with the output, returned after)
        if d == "bool":
            budget.charge(n + _list_charge(n), "the index's cast")
            out = Column("bool", np.array([True if isinstance(x, float) else bool(x) for x in v], dtype=bool))
            budget.release(_list_charge(n))
            return out
        if d == "float64":
            budget.charge(8 * n + _list_charge(n) + 24 * n, "the index's cast")
            out = Column("float64", np.array([float(x) for x in v], dtype=np.float64))
            budget.release(_list_charge(n) + 24 * n)
            return out
        if d == "int64" and not any(isinstance(x, float) for x in v):
            # (an integer of a long text is about half its length in bytes)
            tmp = _list_charge(n) + sum(32 + (len(x) // 2 if isinstance(x, str) else 0) for x in v)
            budget.charge(8 * n + tmp, "the index's cast")
            out = [int(x) for x in v]
            if min(out) < _I64_MIN or max(out) > _I64_MAX:
                raise _unsupported("an index of integers outside int64")
            col = Column("int64", np.array(out, dtype=np.int64))
            out = None
            budget.release(tmp)
            return col
    if col.dtype == d:
        return col
    raise _unsupported("an index of %s cast to %s by a dict dtype" % (col.dtype, d))


def _range_or_index(col, name, convert=True, na_f=None, budget=None, rng=True):
    """The index from an index_col column: a RangeIndex for at least two
    evenly spaced int64 labels (pandas' maybe_sequence_to_range), the column
    first converted as _index_column."""
    col = _index_column(col, convert, na_f, budget)
    if rng and col.dtype == "int64" and len(col) >= 2:
        # (read in place, one label at a time: no uncharged copy of the
        # column; astra's PD626-3)
        v = col._pd_values
        n = len(v)
        step = int(v[1]) - int(v[0])
        if step != 0 and all(int(v[i + 1]) - int(v[i]) == step for i in range(n - 1)):
            return RangeIndex(int(v[0]), int(v[n - 1]) + step, step, name=name)
    index = Index(None, name=name)
    index._pd_col = col
    return index


def _parse(read, sep, quotechar, header, names, index_col, usecols, na, dtype, nrows, skip, skip_n, budget):
    reader = _Reader(read, sep, quotechar, budget)
    try:
        return _parse_rows(reader, header, names, index_col, usecols, na, dtype, nrows, skip, skip_n, budget)
    finally:
        reader.close()


class _Rows(object):
    """The rows that aren't skipped or blank, a batch at a time, with their
    line numbers; next_row() takes one.  The reader leaves out the skipped
    rows (skiprows counts records, as tokenizer.c's skip_this_line: a quoted
    newline inside one doesn't count, a blank line does)."""

    def __init__(self, reader, skip, skip_n):
        self.reader = reader
        reader.skipping(skip, skip_n)
        self.rows = []
        self.nums = []
        self.pos = 0

    def batch(self):
        """The rest of the current batch, or the next one; None at the end."""
        if self.pos < len(self.rows):
            rows, nums = self.rows[self.pos:], self.nums[self.pos:]
            self.rows, self.nums, self.pos = [], [], 0
            return rows, nums
        b = self.reader.batch()
        if b is None:
            return None
        return b[0], list(b[1])

    def next_row(self):
        if self.pos >= len(self.rows):
            b = self.batch()
            if b is None:
                return None, None
            self.rows, self.nums, self.pos = b[0], b[1], 0
        r, n = self.rows[self.pos], self.nums[self.pos]
        self.pos += 1
        return r, n

    def peek(self):
        """Tokenize the next row, kept for batch(): pandas tokenizes the row
        after the header with it (nrows=0 still sees its errors)."""
        if self.pos >= len(self.rows):
            b = self.batch()
            if b is not None:
                self.rows, self.nums, self.pos = b[0], b[1], 0


def _negative_zeros(arr, raw, chunks):
    # (the zeros among arr whose original text is negative made -0.0)
    zeros = set(np.flatnonzero(arr == 0).tolist())
    if not zeros:
        return
    for pos, text in (raw or {}).items():
        if pos in zeros and text.strip().startswith("-"):
            arr[pos] = -0.0
    for start, joined in chunks or ():
        for k, text in enumerate(joined.split("\n")):
            if start + k in zeros and text.strip().startswith("-"):
                arr[start + k] = -0.0


def _na_texts(values):
    # (pandas' _stringify_na_values, as the C parser matches its set: each marker's str (a bytes marker its UTF-8 text
    # too); for a text Python's float() reads ('1.50', b'1.50', '1_0.5', ' 1.5'), that float's str; for an integral
    # one its integer and float texts too: na_values=['1.50'] makes '1.5' missing, na_values=[0.0] '0', na_values=['-0']
    # '0' and '0.0'; and a marker's int() text, so that na_values=[1.5] makes '1' missing, as pandas 3.1. A number's
    # own float equals it, so it adds no text of its own (np.float32(0.1) makes '0.1' missing, not
    # '0.10000000149011612'): it is in the set as a float, which only a float column's value matches (_na_floats).
    # An infinity or NaN adds no text of its float)
    for x in values:
        yield str(x)
        y = x
        if isinstance(x, bytes):
            try:
                y = x.decode("utf-8")
            except UnicodeDecodeError:
                continue
            yield y
        try:
            v = float(y)
            if v == int(v):
                v = int(v)
                yield "%d.0" % v
                yield "%d" % v
            elif isinstance(y, str):
                yield str(v)
            else:
                yield v
        except (ValueError, OverflowError, TypeError):
            pass
        try:
            yield "%d" % int(y)
        except (ValueError, OverflowError, TypeError):
            pass


def _na_floats(na):
    # (pandas' _floatify_na_values: every marker Python's float() reads, as a float (NaN itself left out): a float
    # column's value equal to one is missing, so na_values=['1_0.5'] makes 10.5 missing)
    for t in na:
        try:
            v = float(t)
        except (ValueError, OverflowError, TypeError):
            continue
        if v == v:
            yield v


def _empty_column(d):
    if d is None or d is STR or d == "object":
        return Column("object" if d is None else d, [])
    # (a narrowed dtype's empty column is already the dtype asked for: nothing to cast)
    t = str(_named(d))
    return Column(t, np.array([], dtype=t))


def _f64(arr):
    """An int64, bool or float64 array as float64: an integer beyond 2**53 rounds as Python's float() (numpy's
    astype here refuses it)."""
    if arr.dtype == np.int64 and arr.size and (int(arr.max()) > _EXACT or int(arr.min()) < -_EXACT):
        return np.array([float(x) for x in arr.tolist()], dtype=np.float64)
    return arr.astype(np.float64)


def _block_rows(width):
    # (pandas' C parser converts a column a block of rows at a time (low_memory): the largest power of two below
    # 2**20 // the table's width, as its buffer_lines)
    h = (1 << 20) // max(width, 1)
    n = 1
    while n * 2 < h:
        n *= 2
    return n


def _join_blocks(parts, budget):
    """One column from its blocks' columns, as pandas' _concatenate_chunks: one dtype stays, int64 with float64 is
    float64, any other mix object (each value as its block parsed it), then str when every value is a string or
    missing; and whether the blocks' dtypes, as the parser's numpy dtypes, differed into object or str (pandas'
    DtypeWarning)."""
    dts = []
    for c in parts:
        if c.dtype not in dts:
            dts.append(c.dtype)
    n = sum(len(c) for c in parts)
    if len(dts) == 1 or all(d in ("int64", "float64") for d in dts):
        d = dts[0] if len(dts) == 1 else "float64"
        if d in _ITEMSIZE:
            # (blocks cast to float32 or a smaller integer: one dtype, joined as it is)
            budget.charge(_ITEMSIZE[d] * n, "a column's blocks joined")
            col = Column(d, np.concatenate([np.asarray(c._pd_values) for c in parts]))
            budget.release(sum(_ITEMSIZE[d] * len(c) for c in parts))
            return col, False
        if d in ("int64", "float64", "bool"):
            budget.charge((1 if d == "bool" else 8) * n, "a column's blocks joined")
            col = Column(d, np.concatenate([_f64(np.asarray(c._pd_values)) if d == "float64" else np.asarray(c._pd_values).astype(d) for c in parts]))
            budget.release(sum((1 if c.dtype == "bool" else 8) * len(c) for c in parts))
            return col, False
        budget.charge(_list_charge(n), "a column's blocks joined")
        out = []
        for c in parts:
            out.extend(c._pd_values)
        return Column(d, out), False
    budget.charge(_list_charge(n) + 32 * n, "a column's blocks joined")
    out = []
    for c in parts:
        v = c._pd_values
        out.extend(v.tolist() if isinstance(v, np.ndarray) else v)
    # (pandas compares the parser's numpy dtypes: strings and booleans with missing values are both object there, so
    # those blocks alone join without the warning)
    mixed = len(set("object" if d is STR else d for d in dts)) > 1
    if all(isinstance(x, str) or (isinstance(x, float) and x != x) for x in out):
        return Column(STR, out), mixed
    return Column("object", out), mixed


def _reinfer(col, budget, na, na_f):
    """An index column read as object (a scalar dtype='object'): pandas' index conversion infers it again from its
    strings, as the parser does but with three spellings of a boolean."""
    b = _Builder(budget, None, 0, na_f, ci=False)
    for x in col._pd_values:
        if isinstance(x, str):
            b.add(x, x in na)
        else:
            b.add("", True)
    out = b.finish()
    if out.dtype == "float64":
        # (maybe_convert_numeric parses '-0' as -0.0, missing values or not)
        arr = out._pd_values
        for i, x in enumerate(col._pd_values):
            if isinstance(x, str) and arr[i] == 0 and x.strip().startswith("-"):
                arr[i] = -0.0
    return out


def _reinferred_na_f(col, na_f):
    """The numeric missing-value markers for an index column _reinfer made: pandas' maybe_convert_numeric masks a
    number equal to one, but booleans come after it (maybe_convert_bool), so a boolean is never masked."""
    return None if col.dtype in ("bool", "object") else na_f


class _BigBlock(object):
    """A dropped field's block of integers outside int64, not built: pandas' parser dtype for it, uint64 when every
    value is a non-negative integer and none is missing, else object."""

    def __init__(self, dtype):
        self.dtype = dtype


def _big_block(b):
    lst = b.lst or []
    neg = any(isinstance(v, str) and v.strip().startswith("-") for v in lst)
    na = any(not isinstance(v, str) for v in lst)
    return _BigBlock("object" if b.bigs & 6 or b.fl or neg or na else "uint64")


def _missing_or_empty(col):
    """Whether every value of a dropped field's converted column is missing or '' (pandas' _check_data_length, on
    the parser's arrays: strings are an object array there); a _BigBlock has integers, never all missing."""
    if isinstance(col, _BigBlock):
        return False
    v = col._pd_values
    if isinstance(v, np.ndarray):
        return v.dtype.kind == "f" and bool(np.isnan(v).all())
    return all(x is None or (isinstance(x, float) and x != x) or (isinstance(x, str) and x == "") for x in v)


def _index_cast(dtype, names, label):
    """The dtype pandas casts an index to from a dict dtype: its integer keys positions among names (Python's
    indexing), a later entry replacing an earlier; None without an entry."""
    clean = _by_label(dtype, names)
    if label in clean:
        return _parsed_dtype(resolve_dtype(clean[label]))
    return None


def _by_label(dtype, names):
    # (a dict dtype by label as pandas' _get_empty_meta and index cast read it: an integer key the label at that
    # position among names, Python's indexing, a later entry replacing an earlier)
    clean = {}
    for key, d in dtype.items():
        if isinstance(key, int) and not isinstance(key, bool) and key not in names:
            key = names[key]
        clean[key] = d
    return clean


def _charge_columns(labels, budget):
    for lab in labels:
        budget.charge(1024 + (_string_charge(len(lab)) if isinstance(lab, str) else 0), "a column")


def _parse_rows(reader, header, names, index_col, usecols, na, dtype, nrows, skip, skip_n, budget):
    src = _Rows(reader, skip, skip_n)
    if isinstance(skip, _SkipCall) and nrows is not None:
        # (pandas tokenizes the header's rows and nrows rows, at least one: a callable skiprows isn't called after)
        reader.need = (0 if header is None else header + 1) + max(nrows, 1)
    no_index = index_col is False
    if no_index:
        index_col = None

    # the header, and the first data row: pandas' table width is the widest of the header row, the names and the
    # first data row (pandas' _get_header)
    renamed = {} if isinstance(dtype, dict) else None
    hdr_len = 0
    unnamed = frozenset()
    labels = None
    if header is not None:
        seen = 0
        for _ in range(header):
            f, _l = src.next_row()
            if f is None:
                break
            seen += 1
        hdr, hline = src.next_row()
        if hdr is None:
            if header and seen:
                raise ParserError("Passed header=%d but only %d lines in file" % (header, seen))
            if names is None:
                raise EmptyDataError("No columns to parse from file")
            # (no header row, but names: pandas' empty frame of them)
            hdr = []
        hdr_len = len(hdr)
        if names is None:
            # (an index column whose header is empty has no name, as pandas' unnamed_cols)
            unnamed = frozenset(i for i, lab in enumerate(hdr) if lab == "")
            labels = _mangle(hdr, budget, renamed)
        else:
            labels = list(names)
        _charge_columns(labels, budget)
    first, fline = src.next_row()
    if labels is None:
        if first is None:
            if names is None:
                raise EmptyDataError("No columns to parse from file")
            labels = list(names)
        else:
            labels = list(names) if names is not None else list(range(len(first)))
        _charge_columns(labels, budget)
    passed = len(labels)
    if callable(usecols):
        # (pandas' _evaluate_usecols: the positions of the labels the callable keeps)
        if names is None and header is None:
            raise _unsupported("usecols=<a callable> with header=None and no names (pandas calls it with other labels)")
        if first is not None and len(first) > passed and not no_index:
            raise _unsupported("usecols=<a callable> with an implicit index column (a first row with more fields than the header)")
        usecols = [i for i, lab in enumerate(labels) if usecols(lab)]
        if not usecols and index_col is not None and not no_index:
            # (no column kept, but an index asked for: pandas' own errors, where it takes the index from the columns)
            if isinstance(index_col, str):
                raise TypeError("unsupported operand type(s) for -: 'str' and 'int'")
            raise IndexError("pop from empty list")
    if first is None:
        width = passed
    else:
        width = max(hdr_len, len(first), len(names) if names is not None else 0)

    # an implicit index: a table wider than its labels makes the first field the index (pandas' leading_cols),
    # unless index_col=False (the extra fields dropped) or usecols
    leading = 0
    if usecols is not None:
        if not no_index and len(usecols) != passed:
            if names is None and len(usecols) < passed and width > passed:
                if nrows == 0:
                    # (no rows read: pandas' empty frame of the columns kept, index_col ignored)
                    index_col = None
                elif width == passed + 1 and index_col in (None, 0) and not isinstance(index_col, bool) \
                        and usecols and all(isinstance(u, str) for u in usecols):
                    # (labels kept, one more field than labels: pandas' implicit index, the first field, each label
                    # its field after it, as without usecols.  By position pandas pairs a label with the field before
                    # its own, refused below)
                    leading = 1
                else:
                    raise _unsupported("usecols with an implicit index column (a first row with more fields than the header)")
            elif passed != width:
                raise ValueError("Number of passed names did not match number of header fields in the file")
    elif width > passed and not no_index and nrows != 0:
        leading = width - passed
        if leading > 1:
            raise _unsupported("an implicit index of %d columns (a first row with %d more fields than the header)" % (leading, leading))
    idx_pos = None
    if leading:
        if index_col is None:
            idx_pos = 0
        elif isinstance(index_col, int) and 0 <= index_col <= passed:
            idx_pos = index_col
            if idx_pos and isinstance(dtype, dict) and any(lab in dtype for lab in labels):
                # (pandas applies a label's entry to the field after the implicit index's place, not to the field
                # the label ends up on)
                raise _unsupported("a dict dtype by label with an implicit index column not first (index_col=%d)" % idx_pos)
        else:
            raise _unsupported("index_col=%r with an implicit index column (a first row with one more field than the header)" % (index_col,))
        pos = [p for p in range(width) if p != idx_pos]
    else:
        pos = list(range(passed))

    # usecols: which labels to keep (pandas: positions past the labels are out of bounds past the widest row)
    oob = []
    if usecols is None:
        keep = list(range(passed))
    elif usecols and isinstance(usecols[0], int):
        if passed < len(usecols):
            missing = [u for u in sorted(usecols) if u not in labels]
            if missing:
                raise ValueError("Usecols do not match columns, columns expected but not found: %r" % (missing,))
        if [u for u in usecols if u < 0]:
            raise _unsupported("usecols with a negative position")
        oob = sorted(u for u in usecols if u >= passed)
        keep = sorted(u for u in usecols if u < passed)
    else:
        missing = [u for u in usecols if u not in labels]
        if missing:
            raise ValueError("Usecols do not match columns, columns expected but not found: %r" % (missing,))
        keep = sorted(labels.index(u) for u in usecols)
    kept_labels = [labels[j] for j in keep]

    def forced_for(j, carry=True):
        if dtype is None:
            return None
        if isinstance(dtype, dict):
            # (a renamed column takes its original label's dtype unless its own name has one, as pandas' when rows
            # are read; its frame of no rows doesn't carry it; then a column's position, as pandas')
            lab = labels[j]
            if carry and lab not in dtype and j in renamed:
                # (an object entry carried to a renamed column is str: pandas keeps object only for a column its
                # dtype names)
                d = _parsed_dtype(resolve_dtype(dtype[renamed[j]])) if renamed[j] in dtype else None
                if d is not None:
                    return STR if d == "object" else d
            if lab in dtype:
                return _parsed_dtype(resolve_dtype(dtype[lab]))
            if pos[j] in dtype:
                # (an object column by position is str: pandas keeps object only for a column its dtype names)
                d = _parsed_dtype(resolve_dtype(dtype[pos[j]]))
                return STR if d == "object" else d
            return None
        return _parsed_dtype(resolve_dtype(dtype))

    scalar = None if dtype is None or isinstance(dtype, dict) else _parsed_dtype(resolve_dtype(dtype))
    na_f = frozenset(_na_floats(na))
    # (index_col=False and extra fields: pandas parses them, its dtype's errors included, then drops them with a
    # warning, unless there is one extra field and it is always empty or missing)
    lost = no_index and width > passed and usecols is None
    extra = list(range(passed, width)) if lost else []
    reads = [pos[j] for j in keep] + ([idx_pos] if leading else []) + extra
    last = max(reads) if reads else -1
    # (the warning names: a column's position and label, the implicit index's position alone)
    names_of = [(pos[j], labels[j]) for j in keep] + ([(idx_pos, None)] if leading else []) + [(p, None) for p in extra]

    if isinstance(dtype, dict):
        # (the implicit index has no label: its position's entry, as pandas')
        idx_forced = _parsed_dtype(resolve_dtype(dtype[idx_pos])) if leading and idx_pos in dtype else None
    else:
        idx_forced = scalar

    def new_builders():
        return ([_Builder(budget, forced_for(j), pos[j], na_f) for j in keep]
                + ([_Builder(budget, idx_forced, idx_pos, na_f)] if leading else [])
                + [_Builder(budget, extra_forced(p), p, na_f) for p in extra])

    def extra_forced(p):
        # (a dropped field's dtype: the scalar dtype, or a dict's entry for its position)
        if isinstance(dtype, dict):
            if p not in dtype:
                return None
            d = _parsed_dtype(resolve_dtype(dtype[p]))
            return STR if d == "object" else d
        return scalar

    def finish_all(bs):
        # (a dropped field's column that Sagebrush can't build (pandas' uint64 or object) is dropped all the same:
        # its parser dtype alone is kept, for the warnings)
        # (converted in the order of their fields, as pandas': an implicit index's first, its error first)
        out = [None] * len(bs)
        for i in sorted(range(len(bs)), key=lambda i: reads[i]):
            b = bs[i]
            if i < len(bs) - len(extra):
                out[i] = b.finish()
            else:
                try:
                    out[i] = b.finish()
                except NotImplementedError:
                    out[i] = _big_block(b)
        return out

    builders = new_builders()
    blocks = []
    block = _block_rows(width)
    in_block = 0
    count = 0
    widest = max(hdr_len, len(first)) if first is not None else hdr_len
    # (more than one extra field always warns; one warns unless its column, converted, is all missing or '')
    tail = lost and width > passed + 1

    def add_rows(rows, nums):
        nonlocal widest
        lens = set(map(len, rows))
        top = max(lens)
        if top > widest:
            widest = top
        if top > width and usecols is None:
            for i, r in enumerate(rows):
                if len(r) > width:
                    raise ParserError("Error tokenizing data. C error: Expected %d fields in line %d, saw %d\n" % (width, nums[i], len(r)))
        if not reads:
            return
        if min(lens) > last:
            # (every field read is in every row: zip stops at the shortest)
            cols = list(zip(*rows))
            for b, p in zip(builders, reads):
                b.add_many(cols[p], na)
            return
        # (short rows: a missing field is an empty one, a missing value unless '' isn't one)
        for b, p in zip(builders, reads):
            for r in rows:
                t = r[p] if p < len(r) else ""
                b.add(t, t in na)

    def feed(rows, nums):
        nonlocal builders, in_block, count
        while rows:
            if in_block == block:
                blocks.append(finish_all(builders))
                builders = new_builders()
                in_block = 0
            room = block - in_block
            if len(rows) > room:
                part, pnums, rows, nums = rows[:room], nums[:room], rows[room:], nums[room:]
            else:
                part, pnums, rows = rows, nums, None
            add_rows(part, pnums)
            in_block += len(part)
            count += len(part)

    if first is not None and (nrows is None or nrows > 0):
        feed([first], [fline])
    while nrows is None or count < nrows:
        b = src.batch()
        if b is None:
            break
        rows, nums = b
        if nrows is not None and count + len(rows) > nrows:
            rows, nums = rows[:nrows - count], nums[:nrows - count]
        feed(rows, nums)

    if usecols is not None and width > widest and count:
        # (with usecols the rows aren't padded: pandas compares its width with the widest row)
        raise ParserError("Too many columns specified: expected %d and found %d" % (width, widest))
    if oob:
        if not count:
            raise _unsupported("usecols positions past the labels, with no rows")
        out = [u for u in oob if u >= widest]
        if len(out) != len(oob):
            raise _unsupported("usecols positions past the labels, within the data's fields")
        raise ParserError("Defining usecols with out-of-bounds indices is not allowed. %r are out of bounds." % (out,))
    cols = finish_all(builders)
    builders = None
    if blocks:
        blocks.append(cols)
        cols = []
        mixed = []
        for k in range(len(blocks[0])):
            parts = [blk[k] for blk in blocks]
            if any(isinstance(c, _BigBlock) for c in parts):
                # (a dropped field's blocks, one of integers outside int64 that Sagebrush doesn't build: pandas'
                # parser makes it uint64 (non-negative, none missing) or object, and warns when the blocks' numpy
                # dtypes differ and join into object, as for any column: probed, uint64 with int64 is silent, with
                # str it warns, object with int64 warns, with str it is silent)
                dts = set("object" if c.dtype is STR else c.dtype for c in parts)
                # (the joined column holds the integers: never all missing, so the dropped field warns)
                col = next(c for c in parts if isinstance(c, _BigBlock))
                mix = len(dts) > 1 and not dts <= {"int64", "uint64", "float64"}
            else:
                col, mix = _join_blocks(parts, budget)
            cols.append(col)
            # (a dropped field's mixed blocks warn too, by its position)
            if mix:
                mixed.append(names_of[k])
        blocks = None
        if mixed:
            mixed.sort(key=lambda m: m[0])
            warnings.warn("Columns (%s) have mixed types. Specify dtype option on import or set low_memory=False."
                          % ", ".join("%d" % p if lab is None else "%d: %s" % (p, lab) for p, lab in mixed),
                          DtypeWarning, stacklevel=4)
    if extra:
        if not tail and count:
            tail = not _missing_or_empty(cols[-1])
        del cols[len(cols) - len(extra):]
    if not keep:
        # (no columns kept: no rows either, as pandas': usecols=[] is (0, 0), an index_col's index empty)
        count = 0
        if index_col is not None:
            # (the index's label, None for an unnamed header, and its dtype's empty column)
            if isinstance(index_col, int):
                labels[index_col]
                j = index_col % passed
            elif index_col in labels:
                j = labels.index(index_col)
            else:
                raise _no_rows_label_error(dtype, passed)
            name = None if j in unnamed else labels[j]
            if isinstance(dtype, dict):
                # (looked up by the index's name: an unnamed one, None, takes no entry)
                icol = _empty_column(_index_cast(dtype, labels, name))
            else:
                icol = _empty_column(scalar)
            index = Index(None, name=name)
            index._pd_col = icol
            from ._pd_frame import DataFrame
            return DataFrame._pd_new([], Index([], dtype="object"), index)
    if count == 0 and (leading or (usecols is None and width > passed and not no_index)):
        # (no rows read: pandas' empty frame has the labels, and no index)
        leading = 0
        index_col = None
        kept_labels = list(labels)
        keep = list(range(passed))
    empty_dt = None
    if count == 0:
        # (no rows: each column empty, of its forced dtype if it has one, else object, as pandas'; a dict dtype read
        # by label as _get_empty_meta reads it, its integer keys positions among the columns kept, the index's
        # included (usecols=[]: among the labels); a column's own label's object entry stays object, as pandas 3.1
        # gives it, whatever a later position's entry)
        if isinstance(dtype, dict):
            clean = _by_label(dtype, kept_labels if keep else labels)
            empty_dt = lambda lab: _parsed_dtype(resolve_dtype(clean[lab])) if lab in clean else None

            def empty_col_dt(lab):
                if lab in dtype and _parsed_dtype(resolve_dtype(dtype[lab])) == "object":
                    return "object"
                return empty_dt(lab)

            cols = [_empty_column(empty_col_dt(labels[j])) for j in keep]
        else:
            cols = [_empty_column(forced_for(j, False)) for j in keep]
        cols += [_empty_column(idx_forced)] if leading else []
    if tail and count:
        warnings.warn("Length of header or names does not match length of data. This leads to a loss of data with "
                      "index_col=False.", ParserWarning, stacklevel=4)

    index = None
    cast = None
    if leading:
        icol, name = cols.pop(), None
        if idx_forced == "object":
            # (an implicit index of strings read as object is str, as pandas' Index of them)
            v = icol._pd_values
            if any(isinstance(x, str) for x in v) and all(isinstance(x, str) or x != x for x in v):
                icol = Column(STR, v)
    elif index_col is not None:
        if isinstance(index_col, int):
            if not -len(kept_labels) <= index_col < len(kept_labels):
                raise IndexError("list index out of range")
            k = index_col % len(kept_labels)
        else:
            if index_col not in kept_labels:
                if not count:
                    raise _no_rows_label_error(dtype, len(kept_labels) if usecols else passed)
                raise ValueError("Index %s invalid" % index_col)
            k = kept_labels.index(index_col)
        if isinstance(dtype, dict):
            # (pandas casts the index with a dict dtype whose integer keys are positions among the columns kept,
            # Python's indexing, a later entry replacing an earlier: so {-1: 'str'} with index_col=-1 is a str
            # index, and {'a': 'float64', 0: 'str'} an index of '1.0')
            cast = _index_cast(dtype, kept_labels, kept_labels[k])
            if _narrowing(cast):
                raise _unsupported("dtype=%s for an index column" % (_named(cast),))
        icol = cols.pop(k)
        name = None if keep[k] in unnamed else kept_labels[k]
        if empty_dt is not None:
            # (no rows: the index's dtype looked up by its name, None for an unnamed one, as _get_empty_meta)
            icol = _empty_column(empty_dt(name))
        del kept_labels[k]
    if leading or index_col is not None:
        idx_na_f = na_f
        if scalar == "object" and count and not leading:
            # (pandas converts the index column itself: '1' is the integer 1 when dtype='object')
            icol = _reinfer(icol, budget, na, na_f)
            idx_na_f = _reinferred_na_f(icol, na_f)
        # (an explicit index column's numbers equal to a numeric missing-value marker are missing, an integer's
        # too, as pandas' index conversion; an implicit index isn't converted)
        if leading:
            index = _range_or_index(icol, name, False)
        else:
            obj = False
            if (cast is not None and cast is not STR and cast != "object" and count and icol.dtype == "object"
                    and scalar != "object"
                    and all(isinstance(x, str) or (isinstance(x, float) and x != x) for x in icol._pd_values)):
                # (an index of strings read as object, cast to a non-string dtype: pandas' index conversion infers
                # it again first, so '000' is 0 (False as bool); strings left are its object-to-int refusal)
                icol = _reinfer(icol, budget, na, na_f)
                idx_na_f = _reinferred_na_f(icol, na_f)
                obj = icol.dtype is STR
            icol = _index_column(icol, not (scalar == "object" and count), idx_na_f, budget)
            if cast is not None and count:
                if obj and cast == "int64":
                    # (pandas' maybe_cast_to_integer_array: numpy's astype calls int() on each value, its error first
                    # ('False'); when every one converts, the strings aren't equal to the integers)
                    for x in icol._pd_values:
                        int(x)
                    raise ValueError("Trying to coerce object values to integers")
                icol = _cast_index(icol, cast, budget)
            # (an index a dict dtype casts is never a RangeIndex: pandas' astype makes an Index)
            index = _range_or_index(icol, name, False, rng=cast is None)
        index._pd_budget = budget
    else:
        index = default_index(count)
    from ._pd_frame import DataFrame
    columns = Index(kept_labels) if kept_labels else Index([], dtype="object")
    if str(index.dtype) in _ITEMSIZE:
        # (an index column cast to float32 or a smaller integer: pandas then makes the index its own way (an int64
        # RangeIndex for consecutive integers, numeric missing markers applied after the cast), which is not followed
        # here; refused rather than mis-built)
        raise _unsupported("dtype=%s for an index column" % index.dtype)
    # (pandas' parser builds the frame without consolidating it: each column a block of its own, which decides how its
    # values are exported, a float32 one's strings among them)
    return DataFrame._pd_new(cols, columns, index)._pd_set_groups(range(len(cols)))
