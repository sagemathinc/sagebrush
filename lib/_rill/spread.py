"""var(), sd(), cov() and cor() for Rill, from the public help pages (see BASIS.md, DESIGN.md).

Finite doubles are integers times powers of two, so everything up to the last step is integer
arithmetic without error; each number of a result is rounded once.
"""
import bisect
import collections
import itertools
import math

from .eval import NotSupported, RError
from .statjoin import as_double, has_class
from .values import NULL, RList, RVector, chr_, dbl, int_


# ---- one rounding ----

def nearest_ratio(num, den):
    """The double nearest to num/den, for integers with den > 0."""
    try:
        return num / den
    except OverflowError:
        return math.inf if num > 0 else -math.inf


def nearest_root(num, den):
    """The double nearest to sqrt(num/den), for integers num >= 0, den > 0."""
    if num == 0:
        return 0.0
    k = max(0, (132 - num.bit_length() + den.bit_length()) // 2)
    whole, rest = divmod(num << 2 * k, den)
    root = math.isqrt(whole)
    between = rest != 0 or root * root != whole
    return nearest_ratio(2 * root + between, 1 << k + 1)


# ---- columns: each kind knows its exact covariance with another ----

class Column:
    """Observations of one variable, None where missing.

    joint(other) / divisor(other) is the exact covariance; own() is joint(self)."""

    def __init__(self, values):
        self.values = values
        self.n = len(values)
        self.missing = None in values
        self.infinite = False
        self._own = None

    def own(self):
        if self._own is None:
            self._own = self.joint(self)
        return self._own

    def constant(self):
        return not self.missing and not self.infinite and self.own() == 0


class Amounts(Column):
    """Pearson: the numbers themselves, as integers over a common power of two."""

    def __init__(self, values):
        super().__init__(values)
        self.infinite = any(v is not None and v in (math.inf, -math.inf) for v in values)
        if not (self.missing or self.infinite):
            self.scale_up(values)

    def scale_up(self, values):
        ratios = [v.as_integer_ratio() for v in values]
        self.unit = max((q for _, q in ratios), default=1)
        self.whole = [p * (self.unit // q) for p, q in ratios]
        self.total = sum(self.whole)

    def joint(self, other):
        products = sum(a * b for a, b in zip(self.whole, other.whole))
        return self.n * products - self.total * other.total

    def divisor(self, other):
        return self.n * (self.n - 1) * self.unit * other.unit


class Standings(Amounts):
    """Spearman: observations below less observations above, twice the centred mean rank."""

    def __init__(self, values):
        Column.__init__(self, values)
        if not self.missing:
            line = sorted(values)
            self.whole = [bisect.bisect_left(line, v) - (self.n - bisect.bisect_right(line, v))
                          for v in values]
            self.unit = 2
            self.total = 0


class Orders(Column):
    """Kendall: products of the signs of differences, summed over ordered pairs."""

    def joint(self, other):
        if other is self:
            return self.n ** 2 - sum(t * t for t in collections.Counter(self.values).values())
        place = {v: i for i, v in enumerate(sorted(set(other.values)), 1)}
        tree = [0] * (len(place) + 1)

        def entered_up_to(i):
            count = 0
            while i:
                count += tree[i]
                i &= i - 1
            return count

        balance = entered = 0
        by_first = sorted(zip(self.values, other.values), key=lambda pair: pair[0])
        for _, tied in itertools.groupby(by_first, key=lambda pair: pair[0]):
            places = [place[b] for _, b in tied]
            for i in places:
                balance += entered_up_to(i - 1) + entered_up_to(i) - entered
            for i in places:
                while i < len(tree):
                    tree[i] += 1
                    i += i & -i
            entered += len(places)
        return 2 * balance

    def divisor(self, other):
        return 1


KINDS = {"pearson": Amounts, "kendall": Orders, "spearman": Standings}


# ---- one cell of the result ----

class Correlating:
    """Cells of a correlation. A constant column calls for a warning, one for the whole call (BASIS 95, 156)."""

    def __init__(self):
        self.flat = False

    def itself(self, a):
        """The diagonal when y is left out and all columns have the same rows."""
        return None if a.n < 2 else 1.0

    def cell(self, a, b, alone):
        """alone: both are columns of x, a not after b, and y is left out."""
        if a.n < 2:
            return None
        if a.missing or b.missing:
            self.flat |= alone and b.constant()
            return None
        if a.constant() or b.constant():
            self.flat = True
            return None
        if a.infinite or b.infinite:
            return math.nan
        joint = a.joint(b)
        size = nearest_root(joint * joint, a.own() * b.own())
        return -size if joint < 0 else size

    def close(self, sess, call):
        if self.flat:
            sess.warn("the standard deviation is zero", call)


class Covarying:
    def itself(self, a):
        return self.cell(a, a, True)

    def cell(self, a, b, alone):
        if a.n < 2 or a.missing or b.missing:
            return None
        if a.infinite or b.infinite:
            return math.nan
        return nearest_ratio(a.own() if a is b else a.joint(b), a.divisor(b))

    def close(self, sess, call):
        pass


# ---- what `use` means, as facts ----

Use = collections.namedtuple("Use", "missing none_complete_is_error empty_is_error")
USES = {
    "everything": Use("keep", False, False),
    "all.obs": Use("error", False, True),
    "complete.obs": Use("drop row", True, False),
    "na.or.complete": Use("drop row", False, False),
    "pairwise.complete.obs": Use("drop pair", False, True),
}


def spelled_out(value, choices):
    """The choice that a string begins, or None."""
    if isinstance(value, RVector) and value.type == "character" and len(value.data) == 1:
        text = value.data[0]
        if text:
            return next((c for c in choices if c.startswith(text)), None)
    return None


def use_named(value, call):
    if isinstance(value, RList) and len(value.data) == 1:
        value = value.data[0]
    elif is_factor(value) and len(value.data) == 1:
        value = chr_(labels_of(value, call))
    name = spelled_out(value, USES)
    if name is None:
        raise RError("invalid 'use' argument", call)
    return USES[name]


def method_named(value, call):
    every = list(KINDS)
    if value is NULL or (isinstance(value, RVector) and value.type == "character"
                         and value.data == every and not value.attrs):
        return every[0]
    name = spelled_out(value, KINDS)
    if name is None:
        raise RError("method has to be one of pearson, kendall and spearman", call)
    return name


TRUTH = {text: truth for truth in (True, False)
         for text in (str(truth), str(truth).lower(), str(truth).upper(), str(truth)[0])}


def flag(value, call):
    """na.rm, read as one truth value."""
    one = value.data[0] if isinstance(value, RVector) and len(value.data) == 1 else None
    if isinstance(one, str):
        one = TRUTH.get(one)
    if one is None or one != one:
        raise RError("na.rm has to be TRUE or FALSE", call)
    return bool(one)


# ---- reading arguments ----

Table = collections.namedtuple("Table", "columns rows names plain times", defaults=[None])
# a column of a data frame; own: the class, if it writes values in a form of its own
Part = collections.namedtuple("Part", "name kind data own", defaults=[None])
OWN_FORM = ("roman", "hexmode", "octmode", "object_size")

NUMBERS = ("logical", "integer", "double")
# the bound of DESIGN.md, Memory, and the most that a call may need by it (BASIS 149)
COLUMN_BYTES, CELL_BYTES, MOST_BYTES = 1350, 80, 10 ** 10


def tidy(data):
    """None for every missing value, NaN included."""
    return [None if v is None or v != v else v for v in data]


def is_factor(value):
    return isinstance(value, RVector) and has_class(value, "factor")


def is_frame(value):
    """Whether it is a data frame; one that is no list is refused (BASIS 142)."""
    if not isinstance(value, (RVector, RList)) or not has_class(value, "data.frame"):
        return False
    if not isinstance(value, RList):
        raise NotSupported("an object of class data.frame that is no list")
    return True


def extents(value):
    """(rows, columns) of a matrix, else None."""
    dim = (getattr(value, "attrs", None) or {}).get("dim")
    return tuple(dim.data) if dim is not None and len(dim.data) == 2 else None


def column_names(value):
    """The column names of a matrix, else None."""
    dimnames = (value.attrs or {}).get("dimnames", NULL)
    return None if dimnames is NULL or dimnames.data[1] is NULL else dimnames.data[1].data


def labels_of(factor, call):
    """The levels its codes stand for, None for a code beyond the last one (BASIS 136)."""
    levels = factor.attrs.get("levels", NULL)
    if levels is NULL:
        raise RError("a factor without levels", call)
    fits = factor.type == "integer" and getattr(levels, "type", None) == "character"
    if not fits or any(code is not None and code < 1 for code in factor.data):   # type first (BASIS 170)
        raise NotSupported("a factor whose codes or levels aren't those of a factor")
    last = len(levels.data)     # only the levels that are named are read (BASIS 169)
    return [None if code is None or code > last else levels.data[code - 1] for code in factor.data]


def kind_of(vector):
    """The type of a vector, or "factor", "time" or "list". Only numbers can be times (BASIS 143)."""
    if not isinstance(vector, RVector):
        return "list"
    if is_factor(vector):
        return "factor"
    if vector.type in ("integer", "double") and any(
            has_class(vector, c) for c in ("Date", "POSIXct", "difftime")):
        return "time"
    return vector.type


def own_form(column):
    return next((c for c in (*OWN_FORM, "difftime") if has_class(column, c)), None)


def one_type(parts):
    """The columns of an inner frame, which becomes a matrix of one type before the outer one."""
    order = [*NUMBERS, "complex"]
    kinds = {p.kind for p in parts}
    if not kinds <= set(order):
        return parts
    widest = max(kinds, key=order.index, default=None)
    return [p._replace(kind=widest, own=None, data=[None if v is None else v + 0 for v in p.data])
            for p in parts]


def moments(times, rows):
    """A POSIXlt column as text that reads as no number, None where the time is missing; None as a
    whole if this can't be told (BASIS 125)."""
    names = (times.attrs or {}).get("names", NULL)
    fields = {} if names is NULL else dict(zip(names.data, times.data))
    year, sec = (tidy(getattr(fields.get(k), "data", ()) or ()) for k in ("year", "sec"))
    if len(year) != rows or len(sec) != rows or any(
            y is None and s is not None for y, s in zip(year, sec)):
        return None
    return [None if y is None else "a time" for y in year]


def fit_together(groups, call):
    """Whether columns, each a list of Parts, can stand beside each other in one frame (BASIS 163)."""
    several = [{(p.kind, p.own) for p in g} for g in groups if len(g) > 1]
    kinds = {p.kind for g in groups for p in g}
    if not kinds <= {*NUMBERS, "complex"} and any(
            set(dict(g)) == {"logical"} or g == {("complex", "difftime")} for g in several):
        raise NotSupported("a data frame with text or times beside a column that itself holds several "
                           "columns of logical values or of complex time differences")


def holds_list(frame):
    """Whether a column of the data frame, or of a frame inside it, is a list (BASIS 161)."""
    return any(holds_list(c) if is_frame(c) else not has_class(c, "POSIXlt")
               for c in frame.data if isinstance(c, RList))


def lacks_units(value):
    """Whether it is a difftime that doesn't say in what unit it counts."""
    return has_class(value, "difftime") and "units" not in value.attrs


def refuse_odd_times(column):
    """Columns with the class of a time whose data are none, or none that R could name (BASIS 145, 147, 155)."""
    if not isinstance(column, RVector):
        return
    if column.type != "character" and lacks_units(column):
        raise NotSupported("a data frame with a column of class difftime without units")
    if has_class(column, "POSIXlt") or column.type in ("logical", "complex") and any(
            has_class(column, c) for c in ("Date", "POSIXct")):
        raise NotSupported("a data frame with a column of a time class whose data are no times")


def refuse_own_elements(value, use):
    """Ranks of objects whose class has its own way of taking elements (BASIS 154)."""
    if not isinstance(value, RVector):
        return
    version = has_class(value, "numeric_version")
    if extents(value) is None:
        odd = version
    else:
        odd = use.missing.startswith("drop") and (
            version or any(has_class(value, c) for c in ("roman", "hexmode", "octmode")))
    if odd or value.type == "logical" and lacks_units(value):
        raise NotSupported("ranks of an object of this class")


def parts_of(frame, call, rows):
    """The columns of a data frame, those of matrices and frames inside it one by one; without
    rows they stay together."""
    groups = []
    names = (frame.attrs or {}).get("names", NULL)
    for i, column in enumerate(frame.data):
        if not isinstance(column, (RVector, RList)) and column is not NULL:
            raise NotSupported("a data frame with a column that is no vector")
        name = None if names is NULL else names.data[i]
        if not rows:
            groups.append([Part(name, None, [])])
            continue
        refuse_odd_times(column)
        if isinstance(column, RList) and has_class(column, "POSIXlt"):
            groups.append([Part(name, "POSIXlt", moments(column, rows))])
            continue
        if is_frame(column) and frame_rows(column, call) != rows or (extents(column) or [rows])[0] != rows:
            raise NotSupported("a data frame with columns of different lengths")
        if is_frame(column):
            inner = one_type(parts_of(column, call, rows))
        elif extents(column) and isinstance(column, RVector):
            _, cols = extents(column)
            if kind_of(column) == "time" and cols != 1:
                raise NotSupported("a data frame with a matrix of times that has several columns")
            texts = column_names(column) or [str(j + 1) for j in range(cols)]
            inner = [Part(texts[j], kind_of(column), column.data[rows * j:rows * (j + 1)],
                          own_form(column))
                     for j in range(cols)]
        else:
            kind = kind_of(column)
            groups.append([Part(name, kind, labels_of(column, call) if kind == "factor" else column.data,
                                own_form(column))])
            continue
        if names is NULL:
            raise RError("a matrix as a column of a data frame without names", call)
        groups.append([p._replace(name=name if len(inner) == 1 else "%s.%s" % tuple(
            "NA" if t is None else t for t in (name, p.name))) for p in inner])
    fit_together(groups, call)
    parts = [p for g in groups for p in g]
    if any(p.data is not None and len(p.data) != rows for p in parts):
        raise NotSupported("a data frame with columns of different lengths")
    return parts


def frame_rows(frame, call):
    """The number of rows, which only the row names tell (BASIS 135, 139 to 141)."""
    names = (frame.attrs or {}).get("row.names", NULL)
    if names is NULL:       # no rows, whatever the columns hold
        return 0
    kind = names.type if isinstance(names, RVector) else None
    if kind in ("integer", "double") and len(names.data) == 2:
        first, count = tidy(names.data)
        if first is None:   # the short form
            if count is None or abs(count) >= 2 ** 31:
                raise RError("a data frame whose number of rows is missing", call)
            return abs(int(count))
    if kind not in ("integer", "character") or is_factor(names):
        raise NotSupported("a data frame whose row names are neither text nor whole numbers")
    return len(names.data)


def times_of(value):
    """The tsp of a time series as three numbers, () if it has none that can be used; None if the
    value is no time series (BASIS 160)."""
    if not has_class(value, "ts"):
        return None
    tsp = value.attrs.get("tsp")
    if not isinstance(tsp, RVector) or tsp.type not in ("integer", "double") or len(tsp.data) != 3:
        return ()
    usable = all(v is not None and math.isfinite(v) for v in tsp.data) and tsp.data[2] > 0
    return tuple(tsp.data) if usable else ()


def refuse_other_times(x, y):
    """Rows of two series belong together only if their times are the same (BASIS 160)."""
    if x.times is None or y is None or y.times is None:
        return
    if not x.times or x.times != y.times:
        raise NotSupported("ranks of complete rows of two time series with different or unknown times "
                           "(line them up with ts.intersect(), or hand over plain vectors)")


def affordable(p, q):
    """Refuses a result of p by q cells that would take too much memory (BASIS 149)."""
    if COLUMN_BYTES * (p + q) + CELL_BYTES * p * q > MOST_BYTES:
        raise NotSupported("so many columns (the result would not fit into memory)")


def as_table(value, call, convert):
    """A Table of a vector, matrix or data frame.

    convert gets the Parts of the columns and returns their numbers, column by column."""
    if is_frame(value):
        rows = frame_rows(value, call)
        parts = parts_of(value, call, rows)
        if not rows:
            columns = [[] for _ in parts]
        else:
            columns = convert(parts)
        names = None if any(p.name is None for p in parts) and value.attrs.get(
            "names", NULL) is NULL else [p.name for p in parts]
        return Table([tidy(c) for c in columns], rows, names or None, False)
    [data] = convert([Part(None, kind_of(value), value.data)])
    data = tidy(data)
    if extents(value) is None:
        return Table([data], len(data), None, True, times_of(value))
    rows, cols = extents(value)
    affordable(cols, 0)
    return Table([data[rows * j:rows * (j + 1)] for j in range(cols)], rows, column_names(value),
                 False, times_of(value))


def vector_kind(kind):
    """Dates and time differences alone are the numbers behind them."""
    return "double" if kind == "time" else kind


def text_to_numbers(texts):
    """(numbers, whether a text was lost)."""
    numbers, _ = as_double(chr_(texts))
    return numbers, any(n is None and t is not None and t.strip()
                        for n, t in zip(numbers, texts))


# ---- rows, then cells, then the R value ----

def keep_complete(columns):
    """The columns without the rows in which one of them is missing."""
    rows = [i for i, row in enumerate(zip(*columns)) if None not in row]
    return [[c[i] for i in rows] for c in columns]


def cells(x, y, use, make, measure, call):
    """The result by columns of y, each a list over the columns of x."""
    columns = x.columns + (y.columns if y else [])
    split = len(x.columns)
    nothing = not x.rows or not x.columns
    if nothing and use.empty_is_error:
        raise RError("'x' is empty", call)
    if nothing and use.none_complete_is_error:
        raise RError("no complete element pairs", call)
    if use.missing == "error" and any(None in c for c in columns):
        raise RError("missing observations in cov/cor", call)
    if use.missing == "drop row":
        columns = keep_complete(columns)
        if use.none_complete_is_error and not columns[0]:
            raise RError("no complete element pairs", call)

    if use.missing == "drop pair":
        def cell(i, j):
            if i == j:
                a = b = make(keep_complete([columns[i]])[0])
            else:
                a, b = map(make, keep_complete([columns[i], columns[j]]))
            return measure.cell(a, b, y is None)
    else:
        made = [make(c) for c in columns]

        def cell(i, j):
            return measure.itself(made[i]) if i == j else measure.cell(made[i], made[j], y is None)

    if y:
        return [[cell(i, j) for i in range(split)] for j in range(split, len(columns))]
    half = [[cell(i, j) for i in range(j + 1)] for j in range(split)]
    return [[half[max(i, j)][min(i, j)] for i in range(split)] for j in range(split)]


def refuse_unequal(x, y, call):
    """The first thing to look at once x and y are tables (BASIS 159)."""
    if y and x.rows != y.rows:
        raise RError("incompatible dimensions", call)


def associate(sess, call, x, y, use, method, measure):
    """x and y have equal numbers of rows here."""
    affordable(len(x.columns), len((y or x).columns))
    empty = False
    if method != "pearson":
        if use.missing == "drop row":
            refuse_other_times(x, y)
        elif use.missing == "drop pair":        # BASIS 104
            if y and not (x.rows and x.columns and y.columns):
                raise RError("both 'x' and 'y' must be non-empty", call)
            empty = not x.rows and bool(x.columns)
    how = measure()
    if empty:
        table = [[None] * len(x.columns) for _ in x.columns]
    else:
        table = cells(x, y, use, KINDS[method], how, call)
    how.close(sess, call)
    other = y or x
    result = dbl([v for column in table for v in column])
    if x.plain and other.plain:
        return result
    result.attrs = {"dim": int_([len(x.columns), len(other.columns)])}
    if x.names or other.names:
        result.attrs["dimnames"] = RList([chr_(t.names) if t.names else NULL for t in (x, other)])
    return result


# ---- the four functions ----

FACTOR = ("Calling var(x) on a factor x is defunct.\n  Use something like "
          "'all(duplicated(x)[-1L])' to test for a constant vector.")


def given(args):
    """Arguments by formal name; y = NULL counts as y left out."""
    return {name: value for name, value in args if name != "y" or value is not NULL}


class Losses:
    """Turns data into numbers; close() gives one warning for each kind of loss."""

    def __init__(self):
        self.texts = self.imaginary = False

    def close(self, sess, call):
        if self.texts:
            sess.warn("NAs introduced by coercion", call)
        if self.imaginary:
            sess.warn("imaginary parts discarded in coercion", call)

    def from_text(self, texts):
        numbers, lost = text_to_numbers(texts)
        self.texts |= lost
        return numbers

    def plainly(self, kind, data):
        """The numbers of one vector, as as.double gives them."""
        if kind in ("character", "factor"):
            return self.from_text(data)
        if kind == "complex":
            data = tidy(data)       # nan in either part makes the element missing (BASIS 166, 167)
            self.imaginary |= any(v is not None and v.imag != 0 for v in data)
            return [None if v is None else v.real for v in data]
        return data

    def by_way_of_text(self, kind, data):
        """The numbers of a column beside text; those that are numbers stay as they are (BASIS 102, 162)."""
        if kind == "POSIXlt" and data is None:
            raise NotSupported("var() of a data frame with these times of class POSIXlt")
        if kind in ("logical", "time", "complex", "POSIXlt"):
            self.texts |= any(v is not None and v == v for v in data)
            return [None] * len(data)
        return self.plainly(kind, data)


def for_var(call, value):
    """x or y of var as a Table, and what was lost on the way."""
    if is_factor(value):
        raise RError(FACTOR, call)
    if is_frame(value) and holds_list(value):
        raise NotSupported("var() of a data frame with a list as a column")
    losses = Losses()

    def convert(parts):
        kinds = {p.kind for p in parts}
        if not is_frame(value) or kinds <= {*NUMBERS, "complex"}:
            return [losses.plainly(vector_kind(p.kind), p.data) for p in parts]
        if any(p.own in OWN_FORM for p in parts):
            raise NotSupported("var() of a data frame with text beside a class that writes numbers its own way")
        return [losses.by_way_of_text(p.kind, p.data) for p in parts]

    return as_table(value, call, convert), losses


def r_var(sess, call, args):
    a = given(args)
    x, y = a["x"], a.get("y")
    if "use" in a:
        use = use_named(a["use"], call)
    else:
        use = USES["na.or.complete" if "na.rm" in a and flag(a["na.rm"], call) else "everything"]
    if x is NULL:
        raise RError("'x' is NULL", call)
    for value in (x, y):
        if value is not None and not isinstance(value, RVector) and not is_frame(value):
            raise RError("var() needs numbers, or what can be turned into numbers", call)
    read = [for_var(call, value) for value in (x, y) if value is not None]
    x, y = read[0][0], read[1][0] if len(read) == 2 else None
    refuse_unequal(x, y, call)
    for _, losses in read:
        losses.close(sess, call)
    return associate(sess, call, x, y, use, "pearson", Covarying)


def r_sd(sess, call, args):
    a = given(args)
    x = a["x"]
    drop = "na.rm" in a and flag(a["na.rm"], call)
    if is_factor(x):
        raise RError("the levels of a factor are not numbers, so they have no standard deviation", call)
    if isinstance(x, RList):
        raise NotSupported("sd() of a list or a data frame")
    losses, values = Losses(), []       # NULL has no observations
    if isinstance(x, RVector):
        if has_class(x, "POSIXlt"):
            raise NotSupported("sd() of an object of class POSIXlt that is no list")
        values = losses.plainly(vector_kind(kind_of(x)), x.data)
    elif x is not NULL:
        raise RError("sd() needs numbers, or what can be turned into numbers", call)
    losses.close(sess, call)
    values = tidy(values)
    column = Amounts(keep_complete([values])[0] if drop else values)
    if column.n < 2 or column.missing:
        return dbl([None])
    if column.infinite:
        return dbl([math.nan])
    return dbl([nearest_root(column.own(), column.divisor(column))])


def two_way(name, measure):
    """cov() or cor(): they differ in the measure and in what pairwise allows."""

    def function(sess, call, args):
        a = given(args)
        use = use_named(a["use"], call) if "use" in a else USES["everything"]
        method = method_named(a["method"], call) if "method" in a else "pearson"
        def read(which):
            value = a[which]

            def convert(parts):
                if any(p.kind not in NUMBERS for p in parts):
                    raise RError("'%s' must be numeric" % which, call)
                return [p.data for p in parts]

            if value is NULL:
                raise RError("%s is NULL and holds no observations" % which, call)
            if not isinstance(value, (RVector, RList)):
                raise RError("'%s' must be numeric" % which, call)
            return as_table(value, call, convert)

        x = read("x")
        y = read("y") if "y" in a else None
        if y is None and x.plain:
            raise RError("supply both 'x' and 'y' or a matrix-like 'x'", call)
        refuse_unequal(x, y, call)
        if method != "pearson":
            if name == "cov" and use.missing == "drop pair":
                raise RError("cannot handle 'pairwise.complete.obs'", call)
            for value in (a["x"], a.get("y")):
                refuse_own_elements(value, use)
        return associate(sess, call, x, y, use, method, measure)

    return function


r_cov = two_way("cov", Covarying)
r_cor = two_way("cor", Correlating)
