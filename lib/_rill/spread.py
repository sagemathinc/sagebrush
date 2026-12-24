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


# ---- one rounding (BASIS 31, 37) ----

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


# ---- columns: each kind knows its exact covariance with another (BASIS 24-29) ----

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


# ---- one cell of the result (BASIS 14, 23, 30, 32, 35, 48, 55-66, 78-81, 89) ----

class Correlating:
    """Cells of a correlation; what calls for the warning is gathered for the whole call."""

    def __init__(self):
        self.flat = 0           # pairs that call for "the standard deviation is zero"
        self.shared = None      # the constant columns that all these pairs have in common
        self.unsettled = False  # a pair for which no source says whether it does
        self.warns, self.silent = set(), set()  # constants after, before a column with missing values
        self.sure = set()       # constants beside a complete column: a warning in any case

    def itself(self, a, by_pairs):
        """The diagonal when y is left out."""
        if a.n < 2:
            return None
        if a.missing or a.infinite or a.constant():
            if by_pairs or isinstance(a, Orders):
                raise NotSupported("cor() of a variable with itself, by pairs or with kendall, when "
                                   "it is constant or has missing or infinite values")
            if all(v is None for v in a.values):
                raise NotSupported("cor() of a variable that has no value at all with itself")
        return 1.0

    def met_constant(self, a, b, alone):
        constants = {c for c in (a, b) if alone and c.constant()}
        self.shared = constants if self.shared is None else self.shared & constants
        self.flat += 1

    def cell(self, a, b, alone):
        """alone: both are columns of x, a before b, and y is left out."""
        if a.n < 2:
            return None
        if a.missing or b.missing:
            if alone and not isinstance(a, Orders):
                if b.constant():
                    self.met_constant(a, b, alone)
                    self.warns.add(b)
                elif a.constant():
                    self.silent.add(a)
            else:
                self.unsettled |= a.constant() or b.constant()
            return None
        if a.infinite or b.infinite:
            if a.constant() or b.constant():
                raise NotSupported("cor() of a constant with infinite values")
            return math.nan
        if a.constant() or b.constant():
            self.met_constant(a, b, alone)
            if not (a.constant() and b.constant()):
                self.sure |= {a, b}
            return None
        joint = a.joint(b)
        size = nearest_root(joint * joint, a.own() * b.own())
        return -size if joint < 0 else size

    def close(self, sess, call):
        if self.warns & self.silent - self.sure:
            raise NotSupported("cor() of a constant between variables that have missing values")
        if self.unsettled:
            raise NotSupported("cor() of a constant with a variable that has missing values")
        if self.flat > 1 and not self.shared:
            raise NotSupported("cor() with several constants, or with a constant in several pairs "
                               "when y is given or pairs have their own rows")
        if self.flat:
            sess.warn("the standard deviation is zero", call)


class Covarying:
    def itself(self, a, by_pairs):
        return self.cell(a, a, True)

    def cell(self, a, b, alone):
        if a.n < 2 or a.missing or b.missing:
            return None
        if a.infinite or b.infinite:
            return math.nan
        return nearest_ratio(a.own() if a is b else a.joint(b), a.divisor(b))

    def close(self, sess, call):
        pass


# ---- what `use` means, as facts (BASIS 3, 14-20, 72) ----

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
    name = spelled_out(value, USES)
    if name is None:
        raise RError("invalid 'use' argument", call)
    return USES[name]


def flag(value, call):
    if isinstance(value, RVector) and value.type == "logical" and value.data in ([True], [False]):
        return value.data[0]
    if isinstance(value, RVector) and value.type == "logical" and value.data == [None]:
        raise RError("na.rm has to be TRUE or FALSE", call)
    raise NotSupported("na.rm that is neither TRUE nor FALSE")


# ---- reading arguments (BASIS 6-10, 38, 39, 44, 45, 49, 51, 70, 71) ----

Table = collections.namedtuple("Table", "columns rows names plain")


def tidy(data):
    """None for every missing value, NaN included."""
    return [None if v is None or v != v else v for v in data]


def plain_type(vector, where):
    """The type of a vector without a class; "factor" for a factor."""
    if not isinstance(vector, RVector):
        return "list"
    if has_class(vector, "factor"):
        return "factor"
    if (vector.attrs or {}).get("class") is not None:
        raise NotSupported("an object with a class in " + where)
    return vector.type


def read_table(value, where, not_numeric):
    """A Table from a vector, matrix or data frame. not_numeric() is the exception for other data."""
    numeric = ("logical", "integer", "double")
    attrs = getattr(value, "attrs", None) or {}
    if isinstance(value, RList) and has_class(value, "data.frame"):
        rows = len(value.data[0].data) if value.data else 0
        if any(len(column.data) != rows for column in value.data):
            raise NotSupported("a data frame with columns of different lengths in " + where)
        for column in value.data:
            kind = plain_type(column, where)
            if isinstance(column, RVector) and "dim" in (column.attrs or {}):
                raise NotSupported("a data frame with a matrix as a column in " + where)
            if kind not in numeric:
                if rows:
                    raise not_numeric()
                if kind != "character":
                    raise NotSupported("a data frame without rows and with a column that isn't "
                                       "numeric in " + where)
        return Table([tidy(c.data) for c in value.data], rows, attrs.get("names"), False)
    if plain_type(value, where) not in numeric:
        raise not_numeric()
    data = tidy(value.data)
    if "dim" not in attrs:
        return Table([data], len(data), None, True)
    dim = attrs["dim"].data
    if len(dim) != 2:
        raise NotSupported("an array that isn't a matrix in " + where)
    names = None
    if attrs.get("dimnames", NULL) is not NULL:
        if (attrs["dimnames"].attrs or {}).get("names") is not None:
            raise NotSupported("dimnames that have names in " + where)
        if attrs["dimnames"].data[1] is not NULL:
            names = attrs["dimnames"].data[1]
    rows, cols = dim
    return Table([data[rows * j:rows * (j + 1)] for j in range(cols)], rows, names, False)


# ---- rows, then cells, then the R value (BASIS 12, 15-21, 27, 38-40, 54, 67, 74, 75) ----

def keep_complete(columns):
    """The columns without the rows in which one of them is missing."""
    rows = [i for i, row in enumerate(zip(*columns)) if None not in row]
    return [[c[i] for i in rows] for c in columns]


def cells(x, y, use, make, measure, call):
    """The result by columns of y, each a list over the columns of x."""
    columns = x.columns + (y.columns if y else [])
    split = len(x.columns)
    if not x.columns or (y and not y.columns):
        if y is None and use.missing == "error":
            raise RError("'x' is empty", call)
        if y is None and use.none_complete_is_error:
            raise RError("no complete element pairs", call)
        raise NotSupported("the covariance or correlation of no columns")
    if x.rows == 0 and use.empty_is_error:
        raise RError("'x' is empty", call)
    if use.missing == "error" and any(None in c for c in columns):
        raise RError("missing observations in cov/cor", call)
    if use.missing == "drop row":
        columns = keep_complete(columns)
        if use.none_complete_is_error and not columns[0]:
            raise RError("no complete element pairs", call)

    if use.missing == "drop pair":
        def cell(i, j):
            if i == j:
                return measure.itself(make(keep_complete([columns[i]])[0]), True)
            a, b = map(make, keep_complete([columns[i], columns[j]]))
            return measure.cell(a, b, y is None)
    else:
        made = [make(c) for c in columns]

        def cell(i, j):
            if i == j:
                return measure.itself(made[i], False)
            return measure.cell(made[i], made[j], y is None)

    if y:
        return [[cell(i, j) for i in range(split)] for j in range(split, len(columns))]
    half = [[cell(i, j) for i in range(j + 1)] for j in range(split)]
    return [[half[max(i, j)][min(i, j)] for i in range(split)] for j in range(split)]


def associate(sess, call, x, y, use, method, measure):
    if y and x.rows != y.rows:
        raise RError("incompatible dimensions", call)
    table = cells(x, y, use, KINDS[method], measure, call)
    measure.close(sess, call)
    other = y or x
    result = dbl([v for column in table for v in column])
    if x.plain and other.plain:
        return result
    result.attrs = {"dim": int_([len(x.columns), len(other.columns)])}
    if x.names is not None or other.names is not None:
        result.attrs["dimnames"] = RList([NULL if t.names is None else chr_(t.names.data)
                                          for t in (x, other)])
    return result


# ---- the four functions (BASIS 1, 2, 4-11, 19, 21, 33, 41-45, 50, 68, 69, 77, 82-88, 90-92) ----

def given(args):
    """Arguments by formal name; y = NULL counts as y left out."""
    return {name: value for name, value in args if name != "y" or value is not NULL}


def real_parts(sess, call, x):
    """The numbers left of a complex vector, with the warning about what is lost."""
    if not any(v is not None and v.imag != 0 for v in x.data):
        raise NotSupported("complex numbers without an imaginary part in var() or sd()")
    sess.warn("imaginary parts discarded in coercion", call)
    return [None if v is None else v.real for v in x.data]


def numbers_in_strings(sess, call, x):
    data, lost = as_double(x)
    if lost:
        if getattr(x, "type", None) != "character":
            raise NotSupported("strings that aren't numbers inside another object")
        sess.warn("NAs introduced by coercion", call)
    return data


def column_as_numbers(column):
    """A string or factor column of a data frame given to var, as numbers; others unchanged."""
    if has_class(column, "factor"):
        used = {code for code in column.data if code is not None}
        labels, _ = as_double(chr_(column.attrs["levels"].data))
        if any(labels[code - 1] != code for code in used):
            raise NotSupported("var() of a factor column whose levels aren't the numbers of its codes")
        return int_(column.data)
    if isinstance(column, RVector) and column.type == "character" and not {"dim", "class"} & set(
            column.attrs or ()):
        data, lost = as_double(column)
        if lost:
            raise NotSupported("var() of a string column that isn't all numbers")
        return dbl(data)
    return column


def r_var(sess, call, args):
    a = given(args)
    x, y = a["x"], a.get("y")
    if has_class(x, "factor"):
        raise RError("Calling var(x) on a factor x is defunct.\n  Use something like "
                     "'all(duplicated(x)[-1L])' to test for a constant vector.", call)
    if x is NULL:
        raise RError("'x' is NULL", call)
    if "use" in a:
        use = use_named(a["use"], call)
    else:
        use = USES["na.or.complete" if "na.rm" in a and flag(a["na.rm"], call) else "everything"]
    if isinstance(x, RVector) and not {"dim", "class"} & set(x.attrs or ()):
        if x.type == "character":
            x = dbl(numbers_in_strings(sess, call, x))
        elif x.type == "complex" and y is None:
            x = dbl(real_parts(sess, call, x))
    if isinstance(x, RList) and has_class(x, "data.frame") and any(len(c.data) for c in x.data):
        textual = [has_class(c, "factor") or getattr(c, "type", None) == "character" for c in x.data]
        if any(textual):
            if not all(textual):
                raise NotSupported("var() of a data frame with string or factor columns beside others")
            x = RList([column_as_numbers(c) for c in x.data], x.attrs)

    def refuse():
        return NotSupported("var() of data that isn't numeric")

    x = read_table(x, "var()", refuse)
    y = None if y is None else read_table(y, "var()", refuse)
    return associate(sess, call, x, y, use, "pearson", Covarying())


def r_sd(sess, call, args):
    a = given(args)
    x = a["x"]
    if has_class(x, "factor"):
        raise RError("the levels of a factor are not numbers, so they have no standard deviation", call)
    drop = "na.rm" in a and flag(a["na.rm"], call)
    complex_numbers = isinstance(x, RVector) and x.type == "complex"
    values = tidy((real_parts if complex_numbers else numbers_in_strings)(sess, call, x))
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
        several = a.get("method")
        if isinstance(several, RVector) and several.type == "character" and len(several.data) > 1:
            raise NotSupported("more than one method")
        method = spelled_out(a["method"], KINDS) if "method" in a else "pearson"
        if method is None:
            raise RError("method has to be one of pearson, kendall and spearman", call)
        if name == "cov" and use.missing == "drop pair" and method != "pearson":
            raise RError("cannot handle 'pairwise.complete.obs'", call)

        def read(which):
            if a[which] is NULL:
                raise RError("%s is NULL and holds no observations" % which, call)
            return read_table(a[which], name + "()",
                              lambda: RError("'%s' must be numeric" % which, call))

        x = read("x")
        y = read("y") if "y" in a else None
        if y is None and x.plain:
            raise RError("supply both 'x' and 'y' or a matrix-like 'x'", call)
        if method == "kendall" and use.missing == "drop pair" and y and x.rows == y.rows == 0:
            raise RError("both 'x' and 'y' must be non-empty", call)
        return associate(sess, call, x, y, use, method, measure())

    return function


r_cov = two_way("cov", Covarying)
r_cor = two_way("cor", Correlating)
