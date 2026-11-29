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
_FIELD_CAP = 1 << 20
_INPUT_CAP = 32 << 20
_LIMIT_KEY = "pandas.decoded_bytes"

_DEFAULT_NA = frozenset([
    "", "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NaN", "-nan",
    "1.#IND", "1.#QNAN", "<NA>", "N/A", "NA", "NULL", "NaN", "None", "n/a",
    "nan", "null",
])
# (pandas' C parser: a boolean is true or false in any case, nothing around it; its numbers may have ASCII spaces, tabs,
# vertical tabs and form feeds around them, but not inf and infinity, which are matched as words)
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


_WS = r"[ \t\v\f]*"
_INT = _WS + r"[+-]?[0-9]+" + _WS
_FLOAT = (r"(?:" + _WS + r"[+-]?(?:[0-9]+\.?[0-9]*(?:[eE][+-]?[0-9]+)?|\.[0-9]+(?:[eE][+-]?[0-9]+)?)" + _WS
          + r"|[+-]?(?:inf|infinity))")
_INT_RE = re.compile(_INT)
_FLOAT_RE = re.compile(_FLOAT, re.I)
_INTS_RE = re.compile(_INT + r"(?:\n" + _INT + r")*")
_FLOATS_RE = re.compile(_FLOAT + r"(?:\n" + _FLOAT + r")*", re.I)
_LINE_RE = re.compile(r"\r\n|\r|\n")
_LINE_END_RE = re.compile(r"(\r\n|\r|\n)")

_I64_MIN, _I64_MAX = -(2 ** 63), 2 ** 63 - 1
_U64_MAX = 2 ** 64 - 1
_EXACT = 2 ** 53

_SUPPORTED = frozenset(["sep", "header", "names", "index_col", "usecols", "na_values",
                        "keep_default_na", "dtype", "nrows", "skiprows", "quotechar", "parse_dates"])


def _parsed_dtype(d):
    # (the dtypes the parser fills: str, object, float64, int64 and bool; datetime64[us] is pandas' TypeError, and
    # any other dtype (the smaller integers, float32), which pandas parses into, is refused rather than mis-built)
    if d is not None and d is not STR and d not in ("object", "float64", "int64", "bool"):
        if d is DT:
            raise TypeError("the dtype %s is not supported for parsing, pass this column using parse_dates instead" % (d,))
        raise _unsupported("dtype=%s" % (d,))
    return d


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

class _Builder(object):
    """One column's values while parsing: 'empty' (only missing so far),
    'int', 'float', 'bool' or 'str'; or a forced dtype."""

    __slots__ = ("state", "n", "nums", "cap", "charged", "raw", "widen_at", "lst", "lcap",
                 "lcharged", "has_na", "na_before", "budget", "forced", "j", "big", "chunks", "cast", "na_f", "fl", "ci")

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
        self.chunks = None      # [(position, joined original texts)] of non-canonical chunks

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
                elif not self.fl and not _INT_RE.fullmatch(text):
                    self.fl = True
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
        self._list_append(self._new_str(text))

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
                if self.fl:
                    raise ValueError("cannot safely convert passed user dtype of int64 for float64 dtyped data in column %d" % j)
                if self.big.startswith("-") or int(self.big) > _U64_MAX:
                    raise OverflowError("Overflow")
                if any(isinstance(v, float) for v in self.lst):
                    raise ValueError("Cannot convert to numerical dtype")
                raise ValueError("cannot safely convert passed user dtype of int64 for uint64 dtyped data in column %d" % j)
            vals = [v if isinstance(v, float) else float(v) for v in self.lst]
            self.lst = None
            return self._masked(Column("float64", np.array(vals, dtype=np.float64)))
        raw, chunks = self.raw, self.chunks
        col = self._finish_inferred()
        dt, v = col.dtype, col._pd_values
        if dt == d:
            if d == "float64" and self.widen_at:
                _negative_zeros(v[:self.widen_at], raw, chunks)
            return self._masked(col) if d == "float64" else col
        if dt in ("int64", "bool") and d == "float64":
            arr = np.asarray(v).astype(np.float64)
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
                if np.isnan(arr).any():
                    raise ValueError("cannot safely convert passed user dtype of int64 for float64 dtyped data in column %d" % j)
            if not (np.all(arr == np.floor(arr)) and np.all((arr >= -2.0 ** 63) & (arr < 2.0 ** 63))):
                raise ValueError("cannot safely convert passed user dtype of int64 for float64 dtyped data in column %d" % j)
            return Column("int64", arr.astype(np.int64))
        if dt == "object":
            # (bools with missing values)
            if d == "int64":
                raise ValueError("cannot safely convert passed user dtype of int64 for <class 'numpy.bool'> dtyped "
                                 "data in column %d due to NA values" % j)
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
        raise ValueError("cannot safely convert passed user dtype of %s for object dtyped data in column %d" % (d, j))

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
            if any(isinstance(v, float) for v in self.lst) or self.big.startswith("-") or int(self.big) > _U64_MAX:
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
        if self.na_f and col.dtype == "float64":
            arr = col._pd_values
            hit = np.isin(arr, np.array(sorted(self.na_f), dtype=np.float64))
            if hit.any():
                arr[hit] = np.nan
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
            col = Column(dt, np.frombuffer(memoryview(self.nums), dtype=dt).copy())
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
            if self.big is not None:
                raise NotImplementedError("pandas.read_csv: the integer %s is outside int64 (pandas makes uint64 or object), not in Sagebrush's pandas 0.x subset" % self.big)
            return self._finish_list(STR)
        d = self.forced
        if d in ("float64", "int64", "bool"):
            item = 1 if d == "bool" else 8
            b.charge(2 * item * n, "a column's output")
            col = Column(d, np.array(self.lst, dtype=d))
            b.release(self.lcharged + item * n)
            self.lst = None
            return col
        return self._finish_list(d)

    def _finish_list(self, dtype):
        # (the list itself becomes the column: no copy)
        return Column(dtype, self.lst)


# --- the tokenizer ---------------------------------------------------------

class _Reader(object):
    """Rows of field texts, a block of lines at a time.

    A line without the quote character is split on sep; a line with it is
    matched by a regex of quoted and unquoted fields, and a quoted field that
    continues on the next line goes through tokenizer.c's state machine.
    batch() returns (rows, line numbers), the numbers 1-based physical
    lines."""

    def __init__(self, read, sep, quotechar, budget):
        self.read = read
        self.sep = sep
        self.q = quotechar
        self.budget = budget
        self.pending = ""
        self.pending_charge = 0
        self.eof = False
        self.lines = []
        self.pos = 0
        self.line = 0          # (physical lines consumed)
        self.total = 0
        self.first = True
        self.block_charge = 0
        self.quoted_block = False
        self.ends = []
        qe, se = re.escape(quotechar), re.escape(sep)
        self.field_re = re.compile(
            "(?:%s((?:[^%s]|%s%s)*)%s([^%s]*)|([^%s]*))(?:%s|$)" % (qe, qe, qe, qe, qe, se, se, se))
        budget.charge(_BLOCK * 4 + _FIELD_CAP * 4, "the parser's buffers")

    def _block(self):
        s = self.read(_BLOCK)
        if not isinstance(s, str):
            raise _unsupported("a binary file object")
        if not s:
            self.eof = True
            return ""
        if self.first:
            self.first = False
            if s.startswith("﻿"):
                s = s[1:]
        self.total += len(s)
        if self.budget.finite and self.total > _INPUT_CAP:
            raise ValueError("read_csv: the input is larger than %d bytes, the cap under Sagebrush's limits (%r is finite)" % (_INPUT_CAP, _LIMIT_KEY))
        return s

    def _refill(self):
        """The next block's complete lines; False at the end."""
        b = self.budget
        b.release(self.block_charge)
        self.block_charge = 0
        self.lines = []
        self.pos = 0
        while True:
            if self.eof and not self.pending:
                return False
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
                complete, rest = text, ""
            else:
                # (up to the last line end, but not a final \r: a \n may
                # follow it in the next block)
                end = len(text) - 1 if text.endswith("\r") else len(text)
                k = max(text.rfind("\n", 0, end), text.rfind("\r", 0, end))
                if k < 0:
                    continue
                complete, rest = text[:k + 1], text[k + 1:]
            # (the block's tokens, before they are created: its lines, its
            # fields and their lists, bounded by its separators and length)
            nlines = complete.count("\n") + complete.count("\r") + 1
            nfields = complete.count(self.sep) + nlines
            charge = 64 * (2 * nlines + 2 * nfields) + 8 * len(complete) + 16 * nfields
            b.charge(charge, "a block's fields")
            self.block_charge = charge
            self.quoted_block = self.q in complete
            if self.quoted_block:
                # (with each line's end: a quoted field keeps the ends it spans)
                parts = _LINE_END_RE.split(complete)
                lines, ends = parts[0::2], parts[1::2]
                if len(lines) > len(ends) and lines[-1] == "":
                    lines.pop()
                self.ends = ends
            else:
                lines = _LINE_RE.split(complete)
                if lines and lines[-1] == "":
                    lines.pop()
            self.pending = rest
            self.lines = lines
            if lines:
                return True
            if self.eof:
                return False

    def _next_line(self):
        if self.pos >= len(self.lines):
            # (a quoted field continues past the block)
            if not self._refill():
                return None
        line = self.lines[self.pos]
        self.pos += 1
        self.line += 1
        return line

    def batch(self):
        """(rows, line numbers) of the next block, or None at the end."""
        if self.pos >= len(self.lines) and not self._refill():
            return None
        sep = self.sep
        if not self.quoted_block:
            seg = self.lines[self.pos:] if self.pos else self.lines
            self.pos = len(self.lines)
            first = self.line + 1
            self.line += len(seg)
            rows = [line.split(sep) for line in seg]
            if self.total and len(seg) and max(map(len, seg)) > _FIELD_CAP:
                for r in rows:
                    _check_fields(r)
            return rows, range(first, first + len(seg))
        rows, nums = [], []
        q = self.q
        while self.pos < len(self.lines):
            line = self.lines[self.pos]
            self.pos += 1
            self.line += 1
            nums.append(self.line)
            if q in line:
                r = self._quoted(line)
                # (one field from a line with a quote: "" is an empty record, not a blank line, as pandas')
                rows.append(_QuotedRow(r) if len(r) == 1 else r)
            else:
                r = line.split(sep)
                if len(line) > _FIELD_CAP:
                    _check_fields(r)
                rows.append(r)
        return rows, nums

    def _quoted(self, line):
        fields = self._match(line)
        if fields is not None:
            return fields
        return self._machine(line)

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

    def _machine(self, line):
        """tokenizer.c's state machine, for a line with a quoted field that
        may continue on the next lines."""
        q, sep = self.q, self.sep
        start_row = self.line - 1
        fields = []
        cur = []
        size = 0
        state = 0        # 0 start of field, 1 in field, 2 in quotes, 3 quote in quotes
        while True:
            for c in line:
                if state == 0:
                    if c == q:
                        state = 2
                    elif c == sep:
                        fields.append("")
                    else:
                        cur.append(c)
                        size += 1
                        state = 1
                elif state == 1:
                    if c == sep:
                        fields.append("".join(cur))
                        cur = []
                        size = 0
                        state = 0
                    else:
                        cur.append(c)
                        size += 1
                elif state == 2:
                    if c == q:
                        state = 3
                    else:
                        cur.append(c)
                        size += 1
                else:
                    if c == q:
                        cur.append(q)
                        size += 1
                        state = 2
                    elif c == sep:
                        fields.append("".join(cur))
                        cur = []
                        size = 0
                        state = 0
                    else:
                        cur.append(c)
                        size += 1
                        state = 1
                if size > _FIELD_CAP:
                    raise ValueError("read_csv: a field is longer than %d characters, Sagebrush's field cap" % _FIELD_CAP)
            if state != 2:
                break
            # (a quoted field continues on the next line, with the line end)
            end = self.ends[self.pos - 1] if self.pos - 1 < len(self.ends) else ""
            line = self._next_line()
            if line is None:
                raise ParserError("Error tokenizing data. C error: EOF inside string starting at row %d" % start_row)
            cur.append(end)
            size += len(end)
        fields.append("".join(cur))
        return fields

    def close(self):
        self.budget.release(self.block_charge + self.pending_charge)
        self.block_charge = self.pending_charge = 0


def _check_fields(fields):
    for f in fields:
        if len(f) > _FIELD_CAP:
            raise ValueError("read_csv: a field is longer than %d characters, Sagebrush's field cap" % _FIELD_CAP)


class _QuotedRow(list):
    """A one-field row read from a quoted line: never a blank line."""
    __slots__ = ()


def _is_blank_row(r):
    return len(r) == 1 and not isinstance(r, _QuotedRow) and not r[0].strip(" \t")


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
    if not isinstance(sep, str) or len(sep) != 1 or sep in ('"', "\n", "\r"):
        raise _unsupported("sep=%r (only a one-character separator)" % (sep,))
    if not isinstance(quotechar, str) or len(quotechar) != 1 or quotechar == sep:
        raise _unsupported("quotechar=%r" % (quotechar,))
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
    else:
        raise _unsupported("skiprows=%r" % (skiprows,))
    na = set(_DEFAULT_NA) if keep_default_na else set()
    if na_values is not None:
        if isinstance(na_values, str):
            na.update(_na_texts([na_values]))
        elif isinstance(na_values, (list, tuple, set)):
            na.update(_na_texts(na_values))
        else:
            raise _unsupported("na_values of type %s" % type(na_values).__name__)
    if index_col is not None and index_col is not False and (isinstance(index_col, bool) or not isinstance(index_col, (int, str))):
        raise _unsupported("index_col=%r (only one column)" % (index_col,))
    if isinstance(dtype, dict):
        # (pandas reads every entry's dtype, a column's or not)
        for d in dtype.values():
            _dtype_arg(d)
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


def _usecols_arg(usecols):
    """usecols as pandas' _validate_usecols_arg: list-like, all strings or all integers (no bools), as a list without
    repeats; a callable is refused."""
    if callable(usecols):
        raise _unsupported("usecols=<a callable>")
    if isinstance(usecols, (str, bytes)) or not isinstance(usecols, (list, tuple, set, frozenset, range, dict, np.ndarray)):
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


def _range_or_index(col, name, convert=True):
    """The index from an index_col column: a RangeIndex for at least two
    evenly spaced int64 labels (pandas' maybe_sequence_to_range)."""
    if col.dtype == "int64" and len(col) >= 2:
        # (read in place, one label at a time: no uncharged copy of the
        # column; astra's PD626-3)
        v = col._pd_values
        n = len(v)
        step = int(v[1]) - int(v[0])
        if step != 0 and all(int(v[i + 1]) - int(v[i]) == step for i in range(n - 1)):
            return RangeIndex(int(v[0]), int(v[n - 1]) + step, step, name=name)
    if convert and col.dtype == "object" and any(isinstance(x, bool) for x in col._pd_values):
        # (bools with missing labels: pandas' index conversion makes them float64, True 1.0)
        if all(isinstance(x, bool) or x != x for x in col._pd_values):
            col = Column("float64", np.array([float(x) for x in col._pd_values], dtype=np.float64))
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
    line numbers; next_row() takes one."""

    def __init__(self, reader, skip, skip_n):
        self.reader = reader
        self.skip = skip
        self.skip_n = skip_n
        self.rows = []
        self.nums = []
        self.pos = 0
        self.records = 0       # (records read: skiprows counts them, a quoted newline inside one included, as pandas)

    def _filter(self, rows, nums):
        skip, skip_n = self.skip, self.skip_n
        first = self.records
        self.records += len(rows)
        if (skip_n and first < skip_n) or skip:
            keep = [i for i in range(len(rows)) if first + i >= skip_n and (first + i) not in skip]
            if len(keep) != len(rows):
                rows, nums = [rows[i] for i in keep], [nums[i] for i in keep]
        if rows and min(map(len, rows)) == 1:
            keep = [i for i, r in enumerate(rows) if not _is_blank_row(r)]
            if len(keep) != len(rows):
                rows, nums = [rows[i] for i in keep], [nums[i] for i in keep]
        return rows, nums

    def batch(self):
        """The rest of the current batch, or the next one; None at the end."""
        if self.pos < len(self.rows):
            rows, nums = self.rows[self.pos:], self.nums[self.pos:]
            self.rows, self.nums, self.pos = [], [], 0
            return rows, nums
        while True:
            b = self.reader.batch()
            if b is None:
                return None
            rows, nums = self._filter(b[0], list(b[1]))
            if rows:
                return rows, nums

    def next_row(self):
        if self.pos >= len(self.rows):
            b = self.batch()
            if b is None:
                return None, None
            self.rows, self.nums, self.pos = b[0], b[1], 0
        r, n = self.rows[self.pos], self.nums[self.pos]
        self.pos += 1
        return r, n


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
    # (pandas' _stringify_na_values: each marker's str, and an integral number's integer and float texts too:
    # na_values=[0.0] makes '0' missing, na_values=['-0'] '0' and '0.0'; and a number's int() text, so that
    # na_values=[1.5] makes '1' missing, as pandas 3.1)
    for x in values:
        yield str(x)
        try:
            v = float(x)
            if v == int(v):
                yield "%d.0" % int(v)
                yield "%d" % int(v)
        except (ValueError, OverflowError, TypeError):
            pass
        try:
            yield "%d" % int(x)
        except (ValueError, OverflowError, TypeError):
            pass


def _na_floats(na):
    # (the missing-value markers that are numbers, as floats; NaN itself left out)
    for t in na:
        if _INT_RE.fullmatch(t) or _FLOAT_RE.fullmatch(t):
            v = float(t)
            if v == v:
                yield v


def _empty_column(d):
    if d is None or d is STR or d == "object":
        return Column("object" if d is None else d, [])
    return Column(d, np.array([], dtype=d))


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
    missing; and whether the blocks' dtypes differed into object or str (pandas' DtypeWarning)."""
    dts = []
    for c in parts:
        if c.dtype not in dts:
            dts.append(c.dtype)
    n = sum(len(c) for c in parts)
    if len(dts) == 1 or all(d in ("int64", "float64") for d in dts):
        d = dts[0] if len(dts) == 1 else "float64"
        if d in ("int64", "float64", "bool"):
            budget.charge((1 if d == "bool" else 8) * n, "a column's blocks joined")
            col = Column(d, np.concatenate([np.asarray(c._pd_values).astype(d) for c in parts]))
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
    if all(isinstance(x, str) or (isinstance(x, float) and x != x) for x in out):
        return Column(STR, out), True
    return Column("object", out), True


def _reinfer(col, budget, na, na_f):
    """An index column read as object (a scalar dtype='object'): pandas' index conversion infers it again from its
    strings, as the parser does but with three spellings of a boolean."""
    b = _Builder(budget, None, 0, na_f, ci=False)
    for x in col._pd_values:
        if isinstance(x, str):
            b.add(x, x in na)
        else:
            b.add("", True)
    return b.finish()


def _charge_columns(labels, budget):
    for lab in labels:
        budget.charge(1024 + (_string_charge(len(lab)) if isinstance(lab, str) else 0), "a column")


def _parse_rows(reader, header, names, index_col, usecols, na, dtype, nrows, skip, skip_n, budget):
    src = _Rows(reader, skip, skip_n)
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
            raise EmptyDataError("No columns to parse from file")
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
    if first is None:
        width = passed
    else:
        width = max(hdr_len, len(first), len(names) if names is not None else 0)

    # an implicit index: a table wider than its labels makes the first field the index (pandas' leading_cols),
    # unless index_col=False (the extra fields dropped) or usecols
    leading = 0
    if usecols is not None:
        if not no_index and len(usecols) != passed:
            if names is None and len(usecols) < passed:
                if width > passed:
                    raise _unsupported("usecols with an implicit index column (a first row with more fields than the header)")
            elif passed != width:
                raise ValueError("Number of passed names did not match number of header fields in the file")
    elif width > passed and not no_index:
        leading = width - passed
        if leading > 1:
            raise _unsupported("an implicit index of %d columns (a first row with %d more fields than the header)" % (leading, leading))
    idx_pos = None
    if leading:
        if index_col is None:
            idx_pos = 0
        elif isinstance(index_col, int) and 0 <= index_col <= passed:
            idx_pos = index_col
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
                lab = renamed[j]
            if lab in dtype:
                return _parsed_dtype(resolve_dtype(dtype[lab]))
            if pos[j] in dtype:
                return _parsed_dtype(resolve_dtype(dtype[pos[j]]))
            return None
        return _parsed_dtype(resolve_dtype(dtype))

    scalar = None if dtype is None or isinstance(dtype, dict) else _parsed_dtype(resolve_dtype(dtype))
    na_f = frozenset(_na_floats(na))
    reads = [pos[j] for j in keep] + ([idx_pos] if leading else [])
    last = max(reads) if reads else -1
    # (the warning names: a column's position and label, the implicit index's position alone)
    names_of = [(pos[j], labels[j]) for j in keep] + ([(idx_pos, None)] if leading else [])

    if isinstance(dtype, dict):
        # (the implicit index has no label: its position's entry, as pandas')
        idx_forced = _parsed_dtype(resolve_dtype(dtype[idx_pos])) if leading and idx_pos in dtype else None
    else:
        idx_forced = scalar

    def new_builders():
        return ([_Builder(budget, forced_for(j), pos[j], na_f) for j in keep]
                + ([_Builder(budget, idx_forced, idx_pos, na_f)] if leading else []))

    builders = new_builders()
    blocks = []
    block = _block_rows(width)
    in_block = 0
    count = 0
    widest = max(hdr_len, len(first)) if first is not None else hdr_len
    # (index_col=False and extra fields: pandas warns of their loss, unless there is one extra field and it is
    # always empty or missing)
    lost = no_index and width > passed and usecols is None
    tail = [lost and width > passed + 1]
    check_tail = lost and width == passed + 1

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
        if check_tail and not tail[0] and top == width:
            for r in rows:
                if len(r) == width and r[-1] != "" and r[-1] not in na:
                    tail[0] = True
                    break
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
                blocks.append([b.finish() for b in builders])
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

    if usecols is not None and width > widest:
        # (with usecols the rows aren't padded: pandas compares its width with the widest row)
        raise ParserError("Too many columns specified: expected %d and found %d" % (width, widest))
    if oob:
        if not count:
            raise _unsupported("usecols positions past the labels, with no rows")
        out = [u for u in oob if u >= widest]
        if len(out) != len(oob):
            raise _unsupported("usecols positions past the labels, within the data's fields")
        raise ParserError("Defining usecols with out-of-bounds indices is not allowed. %r are out of bounds." % (out,))
    cols = [b.finish() for b in builders]
    builders = None
    if blocks:
        blocks.append(cols)
        cols = []
        mixed = []
        for k in range(len(blocks[0])):
            col, mix = _join_blocks([blk[k] for blk in blocks], budget)
            cols.append(col)
            if mix:
                mixed.append(names_of[k])
        blocks = None
        if mixed:
            mixed.sort(key=lambda m: m[0])
            warnings.warn("Columns (%s) have mixed types. Specify dtype option on import or set low_memory=False."
                          % ", ".join("%d" % p if lab is None else "%d: %s" % (p, lab) for p, lab in mixed),
                          DtypeWarning, stacklevel=4)
    if not keep:
        # (no columns kept: no rows either, as pandas': usecols=[] is (0, 0))
        count = 0
    if count == 0 and leading:
        # (no rows read: pandas' empty frame has the labels, and no index)
        leading = 0
        index_col = None
        kept_labels = list(labels)
        keep = list(range(passed))
    if count == 0:
        # (no rows: each column empty, of its forced dtype if it has one, else object, as pandas')
        cols = [_empty_column(forced_for(j, False)) for j in keep] + ([_empty_column(idx_forced)] if leading else [])
    if tail[0]:
        warnings.warn("Length of header or names does not match length of data. This leads to a loss of data with "
                      "index_col=False.", ParserWarning, stacklevel=4)

    index = None
    if leading:
        icol, name = cols.pop(), None
        if scalar == "object":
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
                raise ValueError("Index %s invalid" % index_col)
            k = kept_labels.index(index_col)
        j = keep[k]
        if isinstance(dtype, dict) and labels[j] in dtype and pos[j] != labels[j] and pos[j] in dtype:
            # (pandas applies the label's entry to the column and the position's to the index made of it)
            raise _unsupported("dtype with entries for both a column's label and its position")
        icol = cols.pop(k)
        name = None if keep[k] in unnamed else kept_labels[k]
        del kept_labels[k]
    if leading or index_col is not None:
        if scalar == "object" and count and not leading:
            # (pandas converts the index column itself: '1' is the integer 1 when dtype='object')
            icol = _reinfer(icol, budget, na, na_f)
            if icol.dtype == "int64" and na_f:
                # (and a number equal to a numeric missing-value marker is missing, an integer's too)
                hit = np.isin(icol._pd_values, np.array(sorted(na_f), dtype=np.float64))
                if hit.any():
                    arr = icol._pd_values.astype(np.float64)
                    arr[hit] = np.nan
                    icol = Column("float64", arr)
        if scalar == "object" and count and not leading:
            index = _range_or_index(icol, name, False)
        else:
            index = _range_or_index(icol, name)
        index._pd_budget = budget
    else:
        index = default_index(count)
    from ._pd_frame import DataFrame
    columns = Index(kept_labels) if kept_labels else Index([], dtype="object")
    return DataFrame._pd_new(cols, columns, index)
