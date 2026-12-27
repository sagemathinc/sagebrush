"""Reading a part of a vector, matrix, array or one-way table with `[`.

Written for Rill from the help pages Extract, drop, attributes, array and table, the
R Language Definition 3.4, for quiet values noquote and AsIs, for what isn't done here ts,
and observed results. The numbers in brackets are the rows of BASIS.md; the design stands
in DESIGN.md.

Every subscript first becomes a list of places, counted from 0, with None for a missing
one. Then the values are picked, and last `kept` says which attributes the result has.
"""
import itertools

from ...adapt import (MISSING, NULL, NotSupported, RError, RList, RVector, array_part, chr_,
                      has_class, int_, is_df, is_factor, reserve, type_of)
from ...mem import Held

TOO_WIDE = 2 ** 31                     # the first whole number R's integers don't hold
FAR = 2.0 ** 53                        # beyond every place; a larger double is read as this one
FEW = 4                                # up to so many names are looked up one by one
NO_WORDS = ("FALSE", "false", "False", "F")
NUMBERS = ("integer", "double")

# Types without parts (39).
NO_PARTS = ("closure", "builtin", "special", "environment", "symbol")

# Classes for which the name of a subscript can matter (41).
NAMES_COUNT = ("ts", "noquote", "AsIs")

# Classes whose own way of reading isn't the general one (7, 40, 52).
OWN_WAY = {
    "Date": "dates", "POSIXct": "date-times", "POSIXlt": "date-times",
    "difftime": "time differences", "formula": "formulas", "getAnywhere": "search results",
    "octmode": "octal numbers", "hexmode": "hexadecimal numbers", "roman": "Roman numbers",
    "numeric_version": "version numbers", "listof": "values of class listof",
    "simple.list": "values of class simple.list", "warnings": "lists of warnings",
    "DLLInfoList": "lists of libraries", "Dlist": "values of class Dlist",
    "bibentry": "bibliography entries", "person": "persons", "acf": "autocorrelations",
    "tskernel": "smoothing kernels", "raster": "raster images", "terms": "terms objects",
    "data.frame": "data frames", "Surv": "survival times", "shingle": "shingles",
}


def attribute(v, name):
    """An attribute, or None if there is none."""
    found = v.attrs.get(name) if v.attrs else None
    return None if found is NULL else found


def class_names(v):
    """The names in the class attribute; empty without one."""
    classes = attribute(v, "class")
    return list(classes.data) if isinstance(classes, RVector) else []


def extents(v):
    """The extents as Python numbers; an empty list for a plain vector."""
    dim = attribute(v, "dim")
    return [int(d) for d in dim.data] if dim is not None else []


# ---------------------------------------------------------------- arguments

def wants_drop(option):
    """The option `drop` as True or False. Only a clear no is a no (3)."""
    if not isinstance(option, RVector) or not option.data:
        return True
    first = option.data[0]
    if first is None:
        return True
    if option.type == "character":
        return first not in NO_WORDS
    return first != 0                  # NaN isn't 0, so it counts as yes


def sort_arguments(args):
    """The object, the subscripts, the option `drop`, and whether `drop` came twice (1, 2)."""
    option, subscripts, twice = MISSING, [], False
    seen = False
    for name, value in args[1:]:
        if name != "drop":
            subscripts.append((name, value))
        elif not seen:
            seen, option = True, value
        else:
            twice = True
            subscripts.append((None, value))
    return args[0][1], subscripts, option, twice


def not_ours(x, dim, subscripts, twice):
    """Refuse by name what belongs to other parts of Rill (6, 7, 41)."""
    if is_df(x):
        raise NotSupported("`[` for data frames")
    if isinstance(x, RList):
        raise NotSupported("`[` for lists")
    if is_factor(x):
        raise NotSupported("`[` for factors")
    names = class_names(x)
    for name in names:
        if name in OWN_WAY:
            raise NotSupported("`[` for %s" % OWN_WAY[name])
    special = [name for name in names if name in NAMES_COUNT + ("table",)]
    if len(special) > 1:
        raise NotSupported("`[` for a value of the classes %s together" % " and ".join(special))
    if special and special[0] != "table":
        if twice:
            raise NotSupported("two arguments called drop for the class " + special[0])
        for place, (name, i) in enumerate(subscripts):
            if name is not None and (i is MISSING or name != "ij"[place:place + 1]):
                raise NotSupported("a named subscript for the class " + special[0])
    if has_class(x, "table"):
        if len(dim) > 1:
            raise NotSupported("`[` for a table with two or more extents")
        if dim and any(name == "x" for name, _ in subscripts):
            raise NotSupported("a subscript with the name x for a table")


def is_places_matrix(i, dim):
    """Whether a single subscript is a matrix with one column per extent of x (26)."""
    if not dim or not isinstance(i, RVector) or i.type not in NUMBERS + ("character",):
        return False
    shape = extents(i)
    return len(shape) == 2 and shape[1] == len(dim)


# ------------------------------------------------- from a subscript to places

def room(n, lists=1):
    """A reservation for lists of n places, each a number and its slot in a list that grew, with an eighth to spare (36)."""
    return reserve(n, "integer", ((lists - 1) * n, "integer"), (lists * (n + n // 8), "list"))


class Extent:
    """What a subscript chooses from: n places, perhaps with labels.

    open: a place beyond the end is a missing one, as for x[i]. Otherwise it is an error,
    as for one subscript of several. bare: the array has no dimnames at all.
    """

    def __init__(self, n, labels, open, bare, sess, call):
        self.n, self.labels, self.open, self.bare = n, labels, open, bare
        self.sess, self.call = sess, call

    def fail(self, message):
        raise RError(message, self.call)

    def beyond(self):
        self.fail("subscript out of bounds")

    def places(self, i):
        """The places a subscript names: a list, counted from 0, None for a missing one."""
        if i is NULL:
            return []                                                   # (24)
        if isinstance(i, RVector):
            if i.type in NUMBERS:
                n = len(i.data)
                with reserve(n, "integer", (n * (2 if i.type == "double" else 1), "integer")):   # (36)
                    return by_number(i, self)
            if i.type == "logical":
                return by_mask(i.data, self)
            if i.type == "character":
                return by_label(i.data, self)
        self.fail("invalid subscript type '%s'" % type_of(i))            # (25)


def whole(values, extent):
    """Doubles as whole numbers, cut towards zero, None for what is no number (11, 12, 17)."""
    try:
        if values and not (-FAR < min(values) and max(values) < FAR):
            raise ValueError
        cut = list(map(int, values))
        if extent.open:
            return cut
    except (TypeError, ValueError, OverflowError):          # NA, NaN, an infinity or a far number is there
        # (a far number as a whole one would take many times the room reserved for it: 1e300 has 300 digits)
        if extent.open:
            return [None if v is None or v - v != 0 else int(max(-FAR, min(FAR, v))) for v in values]
        cut = [None if v is None or v != v else max(-FAR, min(FAR, v)) if abs(v) > FAR else int(v) for v in values]
    fits = [v if v is None or -TOO_WIDE < v < TOO_WIDE else None for v in cut]
    if fits.count(None) > cut.count(None):
        extent.sess.warn("NAs introduced by coercion to integer range", None)
    return fits


def by_number(i, extent):
    """Positive numbers name places, negative ones leave them out, zeros do nothing."""
    numbers = whole(i.data, extent) if i.type == "double" else i.data
    n = extent.n
    missing = None in numbers
    known = [v for v in numbers if v is not None] if missing else numbers
    if not known:
        return [None] * len(numbers)
    low, high = min(known), max(known)
    if high > n and not extent.open:
        extent.beyond()                                                 # (16)
    if low < 0:
        if high > 0 or missing:
            extent.fail("only 0's may be mixed with negative subscripts")   # (14)
        return all_but(known, extent)
    if not missing and low > 0 and high <= n:
        return [v - 1 for v in numbers]
    return [None if v is None or v > n else v - 1 for v in numbers if v != 0]   # (12, 15)


def all_but(numbers, extent):
    """The places that no negative number names (13)."""
    n = extent.n
    with room(n):
        stays = bytearray(b"\1") * n
        for v in numbers:
            if -n <= v < 0:
                stays[-v - 1] = 0
        return list(itertools.compress(range(n), stays))


def by_mask(mask, extent):
    """The places where a logical subscript is TRUE; NA gives a missing one (18, 19)."""
    n, size = extent.n, len(mask)
    if size > n and not extent.open:
        extent.fail("(subscript) logical subscript too long")
    if not size:
        return []
    length = max(n, size)
    with room(length):
        full = mask if size == length else itertools.islice(itertools.cycle(mask), length)
        if None in mask or size > n:
            return [p if m is not None and p < n else None
                    for p, m in enumerate(full) if m is None or m]
        return list(itertools.compress(range(n), full))


def by_label(texts, extent):
    """The first place with the same label. "" and NA are never found (20, 21, 22)."""
    if extent.bare and not extent.open:
        extent.fail("no 'dimnames' attribute for array")
    labels = extent.labels
    if labels is None:
        with room(len(texts)):
            found = [None] * len(texts)
    elif len(texts) <= FEW:
        found = [labels.index(t) if t and t in labels else None for t in texts]
    else:
        with reserve(len(texts), "integer", (6 * len(labels), "integer")):            # (36)
            first = dict(zip(reversed(labels), range(len(labels) - 1, -1, -1)))
            first.pop(None, None)
            first.pop("", None)
            found = [first.get(t) for t in texts]
    if not extent.open and None in found:
        extent.beyond()
    return found


# ------------------------------------------------------ from places to values

def pick(values, places, type):
    """The values at the places, NA for a missing one (27)."""
    with reserve(len(places), type):
        if None in places:
            return [None if p is None else values[p] for p in places]
        return [values[p] for p in places]


def line(x, dim, i, drop, sess, call):
    """The part one subscript names: a bare vector, or one extent again (28 to 30)."""
    dimnames = attribute(x, "dimnames") if len(dim) == 1 else None
    if len(dim) == 1:
        labels = dimnames.data[0] if dimnames is not None else NULL
    else:
        labels = attribute(x, "names")
    labels = labels.data if isinstance(labels, RVector) else None

    places = Extent(len(x.data), labels, True, False, sess, call).places(i)
    with room(len(places)):
        result = RVector(x.type, pick(x.data, places, x.type), {})
        chosen = None if labels is None else chr_(pick(labels, places, "character"))
    if len(dim) == 1 and not (drop and len(places) < 2):
        result.attrs["dim"] = int_([len(places)])
        if dimnames is not None:
            only = chosen if chosen is not None and places else NULL
            result.attrs["dimnames"] = RList([only], dimnames.attrs)
    elif chosen is not None:
        result.attrs["names"] = chosen
    return result


def block(x, dim, subscripts, drop, sess, call):
    """The part one subscript per extent names, from left to right (10, 31)."""
    dimnames = attribute(x, "dimnames")
    clean, size, count, most, largest = [], 1, 0, 0, 0
    with Held() as held:
        for k, (_, i) in enumerate(subscripts):
            before = count
            if i is MISSING:
                clean.append(MISSING)
                count = dim[k]
            else:
                labels = dimnames.data[k] if dimnames is not None else None
                labels = labels.data if isinstance(labels, RVector) else None
                places = Extent(dim[k], labels, False, dimnames is None, sess, call).places(i)
                count = len(places)
                # (the places, the same from 1, and the slots of array_part()'s own list of them, whose numbers it
                # reserves itself, 36)
                held.add(reserve(count, "integer", (count, "integer"), (3 * (count + count // 8), "list")))
                clean.append(int_([None if p is None else p + 1 for p in places]))
            # (it makes a list of offsets for each extent and joins them one extent after the other: these are there too
            # if the part has no values, as in m[, integer(0)])
            most = max(most, size + before + count, size + size * count + count)
            largest = max(largest, size * count)
            size *= count
        plain = RVector(x.type, x.data, {"dim": x.attrs["dim"]})
        if dimnames is not None:
            plain.attrs["dimnames"] = dimnames
        # (all of it has to fit before the first list is made; the offsets of the longest step are then left to
        # array_part(), which reserves them itself, with the values)
        with reserve(size, x.type, (most - size, "integer"), (most, "list")) if size else room(most):
            pass
        held.add(reserve(size, x.type, (most - largest, "integer"), (most if size else most + most // 8, "list")))
        return array_part(plain, clean, drop)


# ------------------------------------------------------------- what is kept

def everything(x, dim, drop):
    """x[]: all values and attributes, in the order R leaves them in (8, 35, 49)."""
    attrs = dict(x.attrs or {})
    if "dimnames" in attrs and len(dim) == 1 and (len(x.data) > 1 or not drop):
        attrs["dimnames"] = attrs.pop("dimnames")
    return RVector(x.type, x.data, attrs)


def kept(x, result):
    """The attributes that a part of x has, as a dict in R's order (32 to 35, 47, 48).

    result is what was picked, with names, or dim and dimnames, where it has them; for x[]
    it is all of x. A series comes here only for a part that is a plain value (51).
      - A part has its names, or its extents with their dimnames, and nothing else.
      - All of x, by x[], also keeps every attribute of the program's own, but no class.
      - A table stays a table while it has extents, or if it never had any (as the result
        of summary() for numbers). Further classes go.
      - noquote stays with every other attribute; of I() only that class stays.
    """
    old, classes = result.attrs or {}, class_names(x)
    stays = {name: value for name, value in old.items() if name != "class"}
    if "table" in classes:
        if "dim" in old or attribute(x, "dim") is None:
            stays["class"] = chr_(["table"])
    elif "noquote" in classes:
        for name, value in x.attrs.items():
            if name not in ("names", "dim", "dimnames"):
                stays.setdefault(name, value)
    elif "AsIs" in classes:
        stays["class"] = chr_(["AsIs"])
    return stays


# ------------------------------------------------------------------ the entry

def subset(sess, call, args):
    """x[i], x[i, j, k], x[] with `drop`."""
    if not args or args[0][1] is MISSING:
        raise NotSupported("`[` without an object")                       # (38)
    x, subscripts, option, twice = sort_arguments(args)
    if x is NULL:
        return NULL                                                     # (4)
    if not isinstance(x, (RVector, RList)):
        if type_of(x) in NO_PARTS:                                       # (5, 39)
            raise RError("object of type '%s' is not subsettable" % type_of(x), call)
        raise NotSupported("`[` for a value of type %s" % type_of(x))
    dim = extents(x)
    not_ours(x, dim, subscripts, twice)
    if twice and has_class(x, "table"):
        raise RError('formal argument "drop" matched by multiple actual arguments', call)   # (2)

    drop, count = wants_drop(option), len(subscripts)
    if count > 1 and count != len(dim):
        raise RError("incorrect number of dimensions", call)            # (9)
    if has_class(x, "ts"):                                              # (51)
        if count > 2:
            raise NotSupported("three or more subscripts for a time series")
        if not count or subscripts[0][1] is MISSING:
            raise NotSupported("a part of a time series that is a series again, as x[, j]")
    if count > 1:
        result = block(x, dim, subscripts, drop, sess, call)
    elif not count or subscripts[0][1] is MISSING:
        result = everything(x, dim, drop)
    else:
        i = subscripts[0][1]
        if is_places_matrix(i, dim):
            raise NotSupported("a matrix of places as a subscript")
        result = line(x, dim, i, drop, sess, call)
    return RVector(x.type, result.data, kept(x, result) or None)
