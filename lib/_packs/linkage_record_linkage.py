"""Duplicate and matching records, over the kernels of engine/algo-linkage-record-linkage (its SPEC.md has the definitions).

A table is a dictionary of columns of equal length, or a pandas DataFrame.  A column holds texts, numbers or dates; None,
NaN and NaT are missing.  Dates are whole days: one with a time of day other than midnight is refused.  With one table the pairs are its duplicates, i < j; with two, i is a row of the first and j of
the second, and the columns that are used have the same names in both.  Rows count from 0.

    people = {"name": ["PETROVA", "PETORVA", "LINDEN"], "zip": ["20301", "20301", "74002"]}
    block = [Exact("zip"), Sorted("name", window=3)]             # which pairs are looked at: the union
    fields = {"name": jaro_winkler_levels(0.85, 0.95), "zip": exact_levels()}
    found = fit(compare(people, block=block, fields=fields))     # the Fellegi-Sunter model, by EM
    s = score(people, model=found.model, block=block, fields=fields, min_weight=0)
    greedy(s.i, s.j, s.weight)                                   # or one_to_one, clusters

Nothing is normalised: case, blanks and accents count.  Whole numbers beyond 2**53 must come as text, since a float64
would make different ones equal.
"""

import datetime
from collections import namedtuple
from fractions import Fraction
from operator import index

import numpy as np
import _algos

_MISSING = 2**32 - 1
_TEXT, _NUMBER, _DATE = 0, 1, 2

# (after the first four: WORDS in engine/algos-linkage/src/record_linkage.rs, in its order)
_ERRORS = (
    "a pair is given twice",
    "a comparison vector has probability 0 among matches and among non-matches; smooth the model",
    "one of the two classes has no pairs",
    "a check of the result failed",
    "the columns of a table must have the same length",
    "too many records",
    "there is no such column",
    "a pass needs at least one key",
    "a key's columns must be of one type in both tables",
    "Soundex and Prefix need a column of texts",
    "a prefix must have at least 1 character",
    "window must be at least 2",
    "too many records for a sorted pass",
    "Tokens needs a column of texts",
    "a pair is outside the tables, or not i < j within one table",
    "the comparison doesn't fit the type of the column",
    "thresholds must increase in (0, 1]; tolerances must decrease, be finite and not negative, those in days at least 1",
    "a comparison needs at least one threshold or tolerance",
    "a field may have at most 255 levels",
    "there are no fields to compare",
    "a compared column must be of one type in both tables",
    "every field needs at least 2 levels, and there must be a field",
    "the product of (levels + 1) over the fields must be below 2**63",
    "prefix_weight must be in [0, 0.25]",
    "max_prefix must be at most 4",
    "the threshold must not be NaN",
    "the weights must not be NaN",
    "floor must be in [0, 1]",
    "the model and the fields have different levels",
    "the model's probabilities must be in [0, 1], and sum to 1 for each field",
    "counts must be finite and not negative",
    "a comparison vector is given twice",
    "there are no pairs",
    "the counts are too far apart",
    "a weight is infinite; smooth the model",
    "the total weight is too large for a float64",
    "error rates must be in [0, 1]",
    "m and u must not be negative, with a positive finite sum",
    "too many comparisons",
    "fix_u needs an entry for each field",
    "what is held fixed needs a start model",
    "the model's m and u have different levels",
    "m and u must have the same length, at least 1",
    "the pairs of one table need i < j",
    "too many pairs",
    "the start model and the patterns have different levels",
    "the sum of the counts must be finite",
    "term frequencies need a field of texts",
    "a field has term frequencies twice",
    "a text is too long",
    "too many different texts",
    "the likelihood is too large for a float64",
    "too many tokens",
    "tol must not be negative",
)


def _call(kernel, arrays, numbers, functions=()):
    got = _algos.call("linkage", kernel, arrays, numbers, functions)
    if type(got) is int:
        k = -10 - got
        raise ValueError(_ERRORS[k] if k < len(_ERRORS) else "the kernel refused its arguments")
    return got


# ---- the plan: which pairs are looked at, and how they are compared

Soundex = namedtuple("Soundex", "column")
Soundex.__doc__ = "A key: the Soundex code of a column of texts."
Prefix = namedtuple("Prefix", "column length")
Prefix.__doc__ = "A key: the first characters of a column of texts."


class _Pass:
    def __init__(self, kind, size, keys):
        self.kind, self.size, self.keys = kind, size, keys


def Full():
    """All pairs."""
    return _Pass(0, 0, ())


def Exact(*keys):
    """The pairs whose keys all agree.  A key is a column's name, Soundex(name) or Prefix(name, length)."""
    return _Pass(1, 0, keys)


def Sorted(*keys, window):
    """The pairs at most window - 1 places apart when the records, of both tables together, are sorted by the keys."""
    return _Pass(2, _whole(window, "window"), keys)


def Tokens(column, *, max_block):
    """The pairs that share a word (letters and digits) that at most max_block records have."""
    return _Pass(3, _whole(max_block, "max_block"), (column,))


_Levels = namedtuple("_Levels", "kind parameters")


def exact_levels():
    """Level 1 if both entries are equal, else 0."""
    return _Levels(0, ())


def jaro_winkler_levels(*thresholds, prefix_weight=0.1, max_prefix=4):
    """The number of thresholds, increasing in (0, 1], that the Jaro-Winkler similarity reaches."""
    return _Levels(1, (float(prefix_weight), _whole(max_prefix, "max_prefix"), *map(float, thresholds)))


def levenshtein_levels(*thresholds):
    """The number of thresholds, increasing in (0, 1], that the Levenshtein similarity reaches."""
    return _Levels(2, tuple(map(float, thresholds)))


def numeric_levels(*tolerances):
    """The number of tolerances, decreasing, that the difference of two numbers is within."""
    return _Levels(3, tuple(map(float, tolerances)))


def date_levels(*days, swapped=False):
    """The number of tolerances in days, decreasing, that two dates are within; above these a level for the same date with
    day and month exchanged, if `swapped`, and one for equal dates."""
    return _Levels(4, (float(bool(swapped)), *(_whole(d, "a tolerance in days") for d in days)))


def _whole(x, what):
    x = index(x)
    if x < 0:
        raise ValueError(f"{what} must not be negative")
    # (more than any table has: the same as no limit)
    return min(x, 2**32 - 1)


# ---- tables

def _missing(x):
    return x is None or type(x).__name__ in ("NAType", "NaTType") or x != x


def _with_time(name, d):
    return ValueError(f"column {name!r} has a time of day, {d}, and dates are compared by whole days: give the day "
                      "alone, as a date, or the time as text")


def _days(d, name):
    """NumPy's dates, one or an array, in days"""
    days = d.astype("datetime64[D]")
    # (NaT differs from itself)
    late = (days != d) & (d == d)
    if late.any():
        raise _with_time(name, d[late][0] if d.ndim else d)
    return days.tolist()


def _dates(values, name):
    out = []
    for d in values:
        if d is None:
            out.append(0)
        elif isinstance(d, datetime.date):
            if isinstance(d, datetime.datetime) and d.time() != datetime.time():
                raise _with_time(name, d)
            out.append(d.year * 512 + d.month * 32 + d.day)
        else:
            raise ValueError("dates must be in the years 1 to 9999")
    return np.array(out, dtype=np.uint32)


def _exact_floats(a):
    r = a.astype(np.float64)
    if a.dtype.kind in "iu" and a.size and (int(a.max()) > 2**53 or int(a.min()) < -2**53):
        raise ValueError("whole numbers beyond 2**53 must be given as text: as float64, different ones could be equal")
    return r


def _column(values, name):
    """(kind, or None if all is missing; entries)"""
    if isinstance(values, (str, bytes)):
        raise TypeError(f"column {name!r} must be a sequence, not a {type(values).__name__}")
    if hasattr(values, "to_numpy"):
        # (a pandas column with something missing may have no array: its entries then)
        values = values.to_numpy() if getattr(getattr(values, "dtype", None), "kind", "O") in "biuf" else list(values)
    if isinstance(values, np.ndarray):
        if values.ndim != 1:
            raise ValueError(f"column {name!r} must have one dimension")
        if values.dtype.kind in "biuf":
            return _NUMBER, _exact_floats(values)
        if values.dtype.kind == "M":
            return _DATE, _dates(_days(values, name), name)
        if values.dtype.kind not in "UO":
            raise TypeError(f"column {name!r} must hold texts, numbers or dates, not {values.dtype}")
        values = values.tolist()
    values = [None if _missing(x) else x for x in values]
    present = [x for x in values if x is not None]
    if not present:
        return None, values
    if all(isinstance(x, str) for x in present):
        return _TEXT, values
    if all(isinstance(x, (int, float, np.number, np.bool_)) for x in present):
        for x in present:
            if isinstance(x, (int, np.integer)) and abs(int(x)) > 2**53:
                raise ValueError("whole numbers beyond 2**53 must be given as text: as float64, different ones could be equal")
        return _NUMBER, np.array([np.nan if x is None else float(x) for x in values], dtype=np.float64)
    # (NumPy's own dates by their name: Sagebrush's NumPy hasn't the type; pandas' Timestamp is no datetime here)
    for x in values:
        if getattr(x, "nanosecond", 0):  # (a Timestamp's, which a datetime hasn't)
            raise _with_time(name, x)
    values = [_days(x, name) if type(x).__name__ == "datetime64" else
              x.to_pydatetime() if hasattr(x, "to_pydatetime") else x for x in values]
    if all(x is None or isinstance(x, datetime.date) for x in values):
        return _DATE, _dates(values, name)
    raise TypeError(f"column {name!r} must hold texts, numbers or dates, one kind only")


class _Tables:
    """The columns that a call uses, as the kernels take them."""

    def __init__(self, a, b):
        self.given = [a] if b is None else [a, b]
        for t in self.given:
            if not hasattr(t, "keys"):
                raise TypeError("a table must be a dictionary of columns or a DataFrame")
        self.rows = []
        for t in self.given:
            lengths = {len(t[k]) for k in t.keys()}
            if len(lengths) > 1:
                raise ValueError(_ERRORS[4])
            self.rows.append(lengths.pop() if lengths else 0)
        self.names, self.columns = [], []

    def add(self, name, wanted=None):
        """The number of a column; `wanted`: its kind if all its entries are missing."""
        if name in self.names:
            k = self.names.index(name)
        else:
            for t in self.given:
                if name not in t.keys():
                    raise KeyError(name)
            k = len(self.names)
            self.names.append(name)
            self.columns.append([_column(t[name], name) for t in self.given])
        kinds = {kind for kind, _ in self.columns[k]} - {None}
        if len(kinds) > 1:
            raise ValueError(f"column {name!r} must be of one type in both tables")
        kind = kinds.pop() if kinds else wanted
        if kind is not None:
            empty = {_TEXT: list, _NUMBER: lambda v: np.full(len(v), np.nan), _DATE: lambda v: np.zeros(len(v), dtype=np.uint32)}[kind]
            self.columns[k] = [(kind, empty(v) if was is None else v) for was, v in self.columns[k]]
        return k

    def arrays(self):
        """Nine arrays, and by column the bytes and the characters of the longest text of both tables."""
        for k in range(len(self.names)):
            self.add(self.names[k], _TEXT)
        out, self.bytes, self.longest = [], [0] * len(self.names), [0] * len(self.names)
        for side in range(len(self.given)):
            texts, lengths, numbers, dates = [], [np.empty(0, np.uint32)], [np.empty(0)], [np.empty(0, np.uint32)]
            for k, column in enumerate(self.columns):
                kind, v = column[side]
                if kind == _TEXT:
                    texts.append("".join(x for x in v if x is not None).encode())
                    size = np.array([_MISSING if x is None else len(x) for x in v], dtype=np.uint32)
                    lengths.append(size)
                    self.bytes[k] += len(texts[-1])
                    self.longest[k] = max(self.longest[k], max((len(x) for x in v if x is not None), default=0))
                else:
                    (numbers if kind == _NUMBER else dates).append(v)
            out += [np.frombuffer(b"".join(texts), dtype=np.uint8) if any(texts) else np.empty(0, np.uint8),
                    np.concatenate(lengths), np.ascontiguousarray(np.concatenate(numbers)), np.concatenate(dates)]
        kinds = np.array([c[0][0] for c in self.columns], dtype=np.uint32)
        return out + [None] * (8 - len(out)) + [kinds]

    def passes(self, block):
        if isinstance(block, _Pass):
            block = [block]
        numbers, self.plan = [], []
        for p in block:
            if not isinstance(p, _Pass):
                raise TypeError("block must be a list of Full(), Exact(), Sorted() and Tokens()")
            numbers += [p.kind, p.size, len(p.keys)]
            columns = []
            for key in p.keys:
                if isinstance(key, Soundex):
                    numbers += [1, self.add(key.column, _TEXT), 0]
                elif isinstance(key, Prefix):
                    numbers += [2, self.add(key.column, _TEXT), _whole(key.length, "a prefix's length")]
                else:
                    numbers += [0, self.add(key, _TEXT if p.kind == 3 else None), 0]
                columns.append(int(numbers[-2]))
            self.plan.append((p.kind, columns))
        return np.array(numbers, dtype=np.float64)

    def fields(self, fields):
        if not hasattr(fields, "items"):
            raise TypeError("fields must be a dictionary: a column's name and its levels")
        numbers, self.compared = [], []
        for name, c in fields.items():
            if not isinstance(c, _Levels):
                raise TypeError("a field needs exact_levels(), jaro_winkler_levels(), levenshtein_levels(), numeric_levels() or date_levels()")
            k = self.add(name, {1: _TEXT, 2: _TEXT, 3: _NUMBER, 4: _DATE}.get(c.kind))
            numbers += [k, c.kind, len(c.parameters), *c.parameters]
            self.compared.append(k)
        return np.array(numbers, dtype=np.float64)

    def numbers(self):
        """The rows and the sizes that the kernels' need counts with (SIZES in the Rust file); after `arrays`."""
        plan, compared = getattr(self, "plan", []), getattr(self, "compared", [])
        text = [k for k in compared if self.columns[k][0][0] == _TEXT]
        rows = sum(self.rows)
        return [self.rows[0], self.rows[1] if len(self.rows) > 1 else -1,
                len(plan), max((len(c) for _, c in plan), default=0),
                max((self.bytes[c[0]] + 1 for kind, c in plan if kind == 3), default=0),
                len(text), sum(self.bytes[k] for k in text), rows * len(text), len(compared), max((self.longest[k] for k in text), default=0)]


class _Blocks:
    """Takes the blocks of rows that a kernel hands out."""

    def __init__(self, columns):
        self.rows = [np.empty((0, columns))]

    def __call__(self, x):
        self.rows.append(x.copy())
        return np.zeros(1)

    def columns(self, *types):
        a = np.concatenate(self.rows)
        return [a[:, k].astype(t) for k, t in enumerate(types)]


def pairs(a, b=None, *, block):
    """The pairs (i, j) that a blocking plan looks at, each once, in increasing order, as two arrays."""
    t = _Tables(a, b)
    plan, out = t.passes(block), _Blocks(2)
    arrays = t.arrays()
    _call("linkage-pairs", (*arrays, plan), (*t.numbers(), 0), (out,))
    return tuple(out.columns(np.int64, np.int64))


def count_pairs(a, b=None, *, block):
    """How many pairs a blocking plan looks at.  They are not stored."""
    t = _Tables(a, b)
    plan = t.passes(block)
    arrays = t.arrays()
    return int(_call("linkage-pairs", (*arrays, plan), (*t.numbers(), 1), (_Blocks(2),))[0][0])


BlockingStats = namedtuple("BlockingStats", "pairs possible reduction_ratio found pairs_completeness")


def blocking_stats(i, j, rows, other_rows=None, *, truth):
    """How good a list of pairs is: the share of all possible pairs that it spares, and the share of the true pairs
    (`truth`, their i and j) that it has.  NaN for 0/0."""
    i, j, (ti, tj) = _rows(i), _rows(j), map(_rows, truth)
    a, b = _whole(rows, "rows"), None if other_rows is None else _whole(other_rows, "other_rows")
    _same_length(i, j)
    _same_length(ti, tj)
    found = int(_call("linkage-found", (i, j, ti, tj), (a, -1 if b is None else b))[0][0])
    possible = a * (a - 1) // 2 if b is None else a * b
    return BlockingStats(len(i), possible, _ratio(possible - len(i), possible), found, _ratio(found, len(ti)))


def _ratio(a, b):
    return a / b if b else float("nan")


# ---- comparison vectors and the model

Patterns = namedtuple("Patterns", "levels vectors counts")
Patterns.__doc__ = """How often each comparison vector occurs: a row of `vectors` has a level for each field, -1 where an
entry is missing."""
Model = namedtuple("Model", "p m u")
Model.__doc__ = """The Fellegi-Sunter model: the share p of matches among the pairs, and for each field the probabilities of
its levels among matches (m) and non-matches (u), the lowest level first."""
Fit = namedtuple("Fit", "model log_likelihood iterations converged change warnings")
Scores = namedtuple("Scores", "i j weight probability")


def compare(a, b=None, *, block, fields):
    """The Patterns of all pairs of a blocking plan.  `fields`: for each column that is compared, its levels."""
    t = _Tables(a, b)
    plan, specs = t.passes(block), t.fields(fields)
    arrays, k = t.arrays(), len(t.compared)
    held, grown = [], 0

    def take(x):
        nonlocal held, grown
        held.append(x.copy())
        grown += len(x)
        # (a vector comes again in each block that has it)
        if len(held) > 1 and grown > 2 * len(held[0]) + 100_000:
            held, grown = [_merged(held)], 0
        return np.zeros(1)

    levels, = _call("linkage-patterns", (*arrays, plan, specs), t.numbers(), (take,))
    rows = _merged(held) if held else np.empty((0, 3 + k))
    return Patterns(tuple(levels.tolist()), rows[:, 3:].astype(np.int64) - 1, rows[:, 2].copy())


def _merged(blocks):
    """Rows (code in two halves, count, digits), each code once, in increasing order."""
    a = np.concatenate(blocks)
    a = a[np.lexsort((a[:, 1], a[:, 0]))]
    new = np.ones(len(a), dtype=bool)
    new[1:] = (a[1:, 0] != a[:-1, 0]) | (a[1:, 1] != a[:-1, 1])
    counts = np.bincount(np.cumsum(new) - 1, weights=a[:, 2])
    a = a[new]
    a[:, 2] = counts
    return a


def _levels(levels):
    out = [index(n) for n in levels]
    if not out or min(out) < 2:
        raise ValueError(_ERRORS[21])
    if max(out) > 255:
        raise ValueError(_ERRORS[18])
    return np.array(out, dtype=np.uint32)


def _digits(vectors, levels):
    v = np.asarray(vectors)
    if v.size == 0:
        return np.empty(0, np.uint8)
    if v.dtype.kind not in "iu":
        raise TypeError("comparison vectors must be whole numbers, -1 for a missing entry")
    if v.ndim != 2 or v.shape[1] != len(levels):
        raise ValueError("comparison vectors must be rows with a level for each field")
    if v.min() < -1 or np.any(v >= levels.astype(np.int64)):
        raise ValueError("a comparison vector has a level that its field doesn't have")
    return np.ascontiguousarray((v + 1).astype(np.uint8))


def _patterns(patterns):
    levels, vectors, counts = patterns
    levels = _levels(levels)
    d, c = _digits(vectors, levels), _floats(counts)
    if d.size != c.size * len(levels):
        raise ValueError("there must be a count for each comparison vector")
    return d, c, levels


def _model(model):
    """(numbers, levels)"""
    p, m, u = model
    m, u = [_floats(x) for x in m], [_floats(x) for x in u]
    if [len(x) for x in m] != [len(x) for x in u]:
        raise ValueError(_ERRORS[41])
    levels = _levels([len(x) for x in m])
    return np.concatenate([np.array([float(p)]), *(x for pair in zip(m, u) for x in pair)]), levels


def _to_model(x, levels):
    m, u, at = [], [], 1
    for n in levels.tolist():
        m.append(x[at:at + n].copy())
        u.append(x[at + n:at + 2 * n].copy())
        at += 2 * n
    return Model(float(x[0]), m, u)


def start_model(levels, *, p=0.1, u=None):
    """A model to start `fit` from: probabilities 9 times as large (m) or as small (u) from level to level, or the u given."""
    m = []
    for n in _levels(levels).tolist():
        x = np.array([9.0 ** (l + 1 - n) for l in range(n)])
        m.append(x / x.sum())
    return Model(float(p), m, [x[::-1].copy() for x in m] if u is None else [np.array(x, dtype=np.float64) for x in u])


def smoothed(model, e):
    """The model with each distribution x replaced by (1 - e) x + e / levels, so that no weight is infinite."""
    if not 0 <= e <= 1:
        raise ValueError("e must be in [0, 1]")
    return Model(model.p, *([(1 - e) * np.asarray(x) + e / len(x) for x in side] for side in (model.m, model.u)))


_WARNINGS = ("only {} fields tell matches from non-matches: other models fit as well",
             "one class of pairs explains the counts as well as two",
             "field {}: its highest level is no more frequent among matches than among non-matches",
             "field {} is always missing")


def fit(patterns, *, start=None, fix_p=False, fix_u=False, tol=1e-8, max_iter=10_000):
    """The Fellegi-Sunter model of the largest likelihood that the EM algorithm finds.

    `start`: a model to begin with; p, or the u of all fields or of those where `fix_u` (a list) is true, can stay as in it.
    The run ends when no parameter changes by more than `tol` in a step (a small step is not a small error), or after
    `max_iter` steps, and then `converged` is false.  `warnings` says in words where the model isn't to be trusted."""
    d, c, levels = _patterns(patterns)
    fixed = [bool(fix_u)] * len(levels) if isinstance(fix_u, (bool, np.bool_)) else [bool(x) for x in fix_u]
    if len(fixed) != len(levels):
        raise ValueError(_ERRORS[39])
    begin = None
    if start is not None:
        begin, own_levels = _model(start)
        if own_levels.tolist() != levels.tolist():
            raise ValueError(_ERRORS[45])
    x, numbers, said = _call("linkage-em", (d, c, levels, begin, np.array(fixed, dtype=np.uint8)),
                             (float(tol), _whole(max_iter, "max_iter"), bool(fix_p)))
    ll, steps, converged, change = numbers.tolist()
    return Fit(_to_model(x, levels), ll, int(steps), converged == 1, change, [_WARNINGS[k].format(n) for k, n in said.tolist()])


def score(a, b=None, *, model, block, fields, min_weight=float("-inf"), term_frequency=None):
    """The pairs of a blocking plan whose weight, the sum of log2(m/u) over the fields, is at least `min_weight`, in
    increasing (i, j), with the probability of a match.

    `term_frequency`: {column: floor}; two equal texts of the column then count by the text's own share, or by `floor` if
    that is more: agreement on a rare name says more than on a frequent one."""
    t = _Tables(a, b)
    plan, specs = t.passes(block), t.fields(fields)
    numbers, levels = _model(model)
    names, terms = list(fields), []
    for name, floor in (term_frequency or {}).items():
        if name not in names:
            raise ValueError(f"term_frequency: {name!r} is not a compared column")
        terms += [names.index(name), float(floor)]
    arrays, out = t.arrays(), _Blocks(4)
    _call("linkage-scores", (*arrays, plan, specs, numbers, levels, np.array(terms, dtype=np.float64)),
          (*t.numbers(), float(min_weight)), (out,))
    return Scores(*out.columns(np.int64, np.int64, np.float64, np.float64))


def weights(model, vectors):
    """Weight and probability of a match of comparison vectors, one a row."""
    numbers, levels = _model(model)
    return tuple(_call("linkage-weights", (_digits(vectors, levels), levels, numbers), ()))


def all_vectors(model):
    """Every comparison vector without missing entries, and its probabilities among matches and non-matches."""
    numbers, levels = _model(model)
    count = 1
    for n in levels.tolist():
        count *= n
    digits, m, u = _call("linkage-space", (numbers, levels), (count,))
    return digits.astype(np.int64) - 1, m, u


def shares(patterns, model):
    """The comparison vectors seen, with their estimated shares of the matches and of the non-matches: what `decide` needs."""
    d, c, levels = _patterns(patterns)
    numbers, own_levels = _model(model)
    if own_levels.tolist() != levels.tolist():
        raise ValueError(_ERRORS[28])
    digits, m, u = _call("linkage-masses", (d, c, levels, numbers), ())
    return digits.astype(np.int64) - 1, m, u


Decision = namedtuple("Decision", "actions false_links missed review_matches review_nonmatches upper lower overlap")


def decide(m, u, *, false_links, missed, randomised=False):
    """The rule of Fellegi and Sunter for the error rates wanted: P(link | non-match) and P(non-link | match).

    `actions` has a row for each pattern, the probabilities of link, review and non-link.  `upper` is the least weight of a
    link and `lower` the largest of a non-link, NaN if there is none.  With `randomised` the patterns at the borders are
    split so that the rates are met exactly; without, they go to review."""
    actions, x = _call("linkage-rule", (_floats(m), _floats(u)), (float(false_links), float(missed), bool(randomised)))
    *x, overlap = x.tolist()
    return Decision(actions, *x, overlap == 1)


def random_agreement(a, b=None):
    """The probability that two random entries of a column are equal, exactly: one of each column, or two different ones of
    `a`.  None if there are no two entries."""
    return _chances(a, b, None)[0]


def random_levels(a, b=None, *, levels):
    """The probability of each level for two random entries: estimates of u.  Compares every two different values."""
    return _chances(a, b, {"": levels})


def _chances(a, b, fields):
    t = _Tables({"": a}, None if b is None else {"": b})
    specs = None if fields is None else t.fields(fields)
    if fields is None:
        t.add("")
    arrays = t.arrays()
    rows, = _call("linkage-chances", (*arrays, None, specs), t.numbers())
    *over, under = [sum(x << 32 * k for k, x in enumerate(r)) for r in rows.tolist()]
    return [Fraction(x, under) if under else None for x in over]


# ---- from pairs to matches

def _rows(x):
    a = np.asarray(x)
    if a.ndim != 1:
        raise ValueError("row numbers must be a list")
    if a.size == 0:
        return np.empty(0, np.uint32)
    if a.dtype.kind not in "iu":
        raise TypeError("row numbers must be whole numbers")
    if a.min() < 0 or a.max() >= _MISSING:
        raise ValueError("row numbers must be from 0 to 2**32 - 2")
    return np.ascontiguousarray(a.astype(np.uint32))


def _floats(x):
    a = np.asarray(x)
    if a.dtype.kind not in "biuf":
        a = np.asarray(x, dtype=np.float64)
    if a.ndim != 1:
        raise ValueError("expected a list of numbers")
    return np.ascontiguousarray(a.astype(np.float64))


def _same_length(*lists):
    if len({len(x) for x in lists}) > 1:
        raise ValueError("the lists that describe the pairs must have the same length")


def _scored(i, j, weight):
    i, j, w = _rows(i), _rows(j), _floats(weight)
    _same_length(i, j, w)
    return i, j, w


def _different(x):
    return int(x.max()) - int(x.min()) + 1 if x.size else 0


Assignment = namedtuple("Assignment", "i j weight total gap_bound left_duals right_duals")


def one_to_one(i, j, weight, *, threshold=0.0):
    """Of the pairs of two tables with weight > 0 and >= threshold, those with the largest total weight in which no record
    comes twice.

    The duals, {row: number}, prove it: none is negative, and for every pair used left + right >= weight; `total` is within
    `gap_bound` of the largest (weights are rounded to about 2**-50 of the largest one)."""
    i, j, w = _scored(i, j, weight)
    gi, gj, gw, x, li, ld, ri, rd = _call("linkage-assign", (i, j, w), (float(threshold), _different(i), _different(j)))
    total, gap, scale = x.tolist()
    duals = (dict(zip(r.tolist(), (d * 2.0 ** -int(scale)).tolist())) for r, d in ((li, ld), (ri, rd)))
    return Assignment(gi.astype(np.int64), gj.astype(np.int64), gw, total, gap, *duals)


def greedy(i, j, weight, *, threshold=0.0, one_table=True):
    """Pairs in which no record comes twice, the heaviest first, ties by (i, j).  Returns i, j, weight in increasing (i, j)."""
    i, j, w = _scored(i, j, weight)
    gi, gj, gw = _call("linkage-greedy", (i, j, w), (float(threshold), bool(one_table), _different(i), _different(j)))
    return gi.astype(np.int64), gj.astype(np.int64), gw


Clusters = namedtuple("Clusters", "left right sizes not_one_to_one")


def clusters(i, j, weight, rows, other_rows=None, *, threshold=0.0):
    """The connected components of the pairs with weight >= threshold: the cluster of each record of the first table and of
    the second, numbered by their first records, their sizes, and how many are more than a pair or a single record."""
    i, j, w = _scored(i, j, weight)
    a, b = _whole(rows, "rows"), -1 if other_rows is None else _whole(other_rows, "other_rows")
    left, right, sizes, several = _call("linkage-clusters", (i, j, w), (a, b, float(threshold)))
    return Clusters(left.astype(np.int64), None if b < 0 else right.astype(np.int64), sizes.astype(np.int64), int(several[0]))


def components(n, indptr, indices):
    """(number, labels) of the weak components of a graph of n vertices, given by its rows as in a CSR matrix: for
    scipy.sparse.csgraph.connected_components.  Vertices are labelled in the order of the components' first ones."""
    i, j = np.repeat(np.arange(n), np.diff(indptr)), np.asarray(indices)
    i, j = np.minimum(i, j), np.maximum(i, j)
    other = i != j
    i, j = i[other], j[other]
    # (each edge once, i < j: below 2**26 vertices a pair is one whole number that a float64 holds)
    if n < 2**26:
        both = np.unique(i * n + j)
        i, j = both // n, both % n
    else:
        order = np.lexsort((j, i))
        i, j = i[order], j[order]
        new = np.ones(len(i), dtype=bool)
        new[1:] = (i[1:] != i[:-1]) | (j[1:] != j[:-1])
        i, j = i[new], j[new]
    left, _, sizes, _ = _call("linkage-clusters", (i.astype(np.uint32), j.astype(np.uint32), np.ones(len(i))), (n, -1, 0))
    return len(sizes), left.astype(np.int32)


Evaluation = namedtuple("Evaluation", "threshold true_positives false_positives false_negatives precision recall f")


def evaluate(i, j, weight, truth, *, threshold=0.0):
    """Precision, recall and F of the pairs with weight >= threshold against the true pairs (`truth`: their i and j).  True
    pairs that aren't in the list count as missed.  NaN for 0/0."""
    rows, _ = _evaluated(i, j, weight, truth, float(threshold), False)
    return Evaluation(*(x[0].item() for x in rows))


def sweep(i, j, weight, truth):
    """`evaluate` for each different weight as threshold, decreasing, as arrays; and the place of the largest F, ties to the
    higher threshold (None without pairs)."""
    rows, best = _evaluated(i, j, weight, truth, 0.0, True)
    return Evaluation(*rows), int(best[0]) if len(best) else None


def _evaluated(i, j, weight, truth, threshold, every):
    ti, tj = map(_rows, truth)
    _same_length(ti, tj)
    t, tp, predicted, best = _call("linkage-evaluate", (*_scored(i, j, weight), ti, tj), (threshold, every))
    true = float(len(ti))
    with np.errstate(divide="ignore", invalid="ignore"):
        rates = tp / predicted, tp / np.full(len(tp), true), 2 * tp / (predicted + true)
    return (t, tp.astype(np.int64), (predicted - tp).astype(np.int64), (true - tp).astype(np.int64), *rates), best


# ---- texts

def _texts(x):
    """(characters, lengths, the longest, whether it is one text)"""
    one = x is None or isinstance(x, str)
    kind, v = _column([x] if one else x, "of texts")
    if kind not in (None, _TEXT):
        raise TypeError("expected texts")
    size = np.array([_MISSING if s is None else len(s) for s in v], dtype=np.uint32)
    data = "".join(s for s in v if s is not None).encode()
    return np.frombuffer(data, dtype=np.uint8) if data else np.empty(0, np.uint8), size, max((len(s) for s in v if s is not None), default=0), one


def _similar(a, b, measure, prefix_weight=0.1, max_prefix=4):
    a, n, la, one = _texts(a)
    b, m, lb, other = _texts(b)
    if len(n) != len(m) and not one and not other:
        raise ValueError("the lists of texts must have the same length")
    if (one or other) and 0 in (len(n), len(m)):
        return np.empty(0)
    r, = _call("linkage-texts", (a, n, b, m), (measure, float(prefix_weight), _whole(max_prefix, "max_prefix"), max(la, lb)))
    return float(r[0]) if one and other else r


def jaro(a, b):
    """Jaro's similarity of two texts, or of two lists text by text (one text goes with a whole list); NaN for a missing
    one.  Half transpositions count, as in Winkler (1990): programs that round them down give larger values."""
    return _similar(a, b, 0)


def jaro_winkler(a, b, *, prefix_weight=0.1, max_prefix=4):
    """Jaro's similarity, raised for equal first characters, up to `max_prefix` (at most 4)."""
    return _similar(a, b, 1, prefix_weight, max_prefix)


def levenshtein(a, b):
    """The least number of insertions, deletions and substitutions that make one text the other: an int for two texts, for
    lists an array (float64, NaN for a missing text)."""
    r = _similar(a, b, 2)
    return int(r) if type(r) is float and r == r else r


def levenshtein_similarity(a, b):
    """1 - distance / length of the longer text; 1 for two empty ones."""
    return _similar(a, b, 3)


def soundex(x):
    """The American Soundex code of a text, or of each of a list; None for a text without a letter A-Z."""
    a, n, _, one = _texts(x)
    codes, = _call("linkage-soundex", (a, n), ())
    out = [bytes(c).decode() if c[0] else None for c in codes.tolist()]
    return out[0] if one else out
