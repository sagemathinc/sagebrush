"""median(): the middle value in order, or the mean of the two middle ones.

Numbers in brackets are the steps of BASIS.md; DESIGN.md says why it is arranged this way.
"""
import math

from . import base, collate
from .eval import NotSupported, RError
from .statjoin import has_class
from .values import NULL, RList, RVector, chr_

# [9-9c] What the result carries over from x, by class. TIMES: these attributes, whatever the
# count. SHOWN_SPECIALLY: the class, but not with a mean of two. NOTHING_KEPT: nothing.
TIMES = {
    ("Date",): ("class",),
    ("difftime",): ("class", "units"),
    ("POSIXct", "POSIXt"): ("class", "tzone"),
}
SHOWN_SPECIALLY = {("octmode",), ("hexmode",), ("roman",)}
NOTHING_KEPT = {(), ("ts",), ("mts", "ts", "matrix", "array"), ("mts", "ts", "matrix"), ("dist",),
                ("numeric",), ("integer",), ("ordered",)}
LABELS = {"names", "dim", "dimnames"}
INSIDE_ASIS = set(TIMES) | {("ts",)}


def class_names(x):
    attrs = getattr(x, "attrs", None) or {}
    return tuple(attrs["class"].data) if "class" in attrs else ()


def shown(names):
    """[9g] Class names for a message; a missing one is shown as NA."""
    return "/".join("NA" if name is None else str(name) for name in names)


def carried_over(x):
    """[9-9c] The attributes for an odd count or a missing result, and those for an even count."""
    attrs, names = x.attrs or {}, class_names(x)

    def pick(wanted, **changed):
        return {**{a: attrs[a] for a in wanted if a in attrs}, **changed}

    if names in TIMES:
        if x.type not in ("logical", "integer", "double"):
            raise NotSupported(f"median() of type {x.type} with a class of times")  # [9f]
        return pick(TIMES[names]), pick(TIMES[names])
    if names in (("noquote",), ("AsIs", "noquote")):  # [9d]
        if "tsp" in attrs:
            raise NotSupported("median() of a time series of class noquote")
        return {a: v for a, v in attrs.items() if a not in LABELS}, {}
    if names[:1] == ("AsIs",) and (len(names) == 1 or names[1:] in INSIDE_ASIS):  # [9b]
        inner = names[1:]
        if inner in TIMES:
            return pick(TIMES[inner]), pick(TIMES[inner], **{"class": chr_(list(inner))})
        return {"class": chr_(["AsIs"])}, {}
    if names == ("AsIs", "table"):  # [9e]
        return {"class": chr_(["AsIs"]) if "dim" in attrs else attrs["class"]}, {}
    if names in (("table",), ("xtabs", "table")) and "dim" in attrs:
        return {}, {}
    if names in SHOWN_SPECIALLY or names == ("table",):
        return pick(("class",)), {}
    if names in NOTHING_KEPT:
        return {}, {}
    raise NotSupported("median() of class " + shown(names))  # [9g]


TRUE_WORDS, FALSE_WORDS = {"T", "TRUE", "true", "True"}, {"F", "FALSE", "false", "False"}


def asks_to_strip(flag, call):
    """[4] na.rm as a Python truth value."""
    if isinstance(flag, (RVector, RList)) and len(flag.data) != 1:
        raise RError(f"na.rm has {len(flag.data)} values; median() needs exactly one", call)
    if isinstance(flag, RVector):
        value = flag.data[0]
        if flag.type == "character":
            if value in TRUE_WORDS or value in FALSE_WORDS:
                return value in TRUE_WORDS
        elif not is_gap(value, flag.type):
            return value != 0
    raise RError("na.rm must be TRUE or FALSE, or a value that can be read as one of them", call)


def is_gap(value, type):
    """[10] Whether one element of a vector counts as missing."""
    if value is None:
        return True
    if type == "double":
        return value != value
    if type == "complex":
        return math.isnan(value.real) or math.isnan(value.imag)
    return False


def usable_values(x):
    """[10] The elements of x that aren't missing."""
    if x.type == "double":  # the same test as is_gap, written for speed
        return [v for v in x.data if v is not None and v == v]
    return [v for v in x.data if not is_gap(v, x.type)]


def name_of_nothing(x):
    """[7a] An x of no elements that has names gives its missing result the name NA."""
    return {"names": chr_([None])} if not x.data and "names" in (x.attrs or {}) else {}


def median_of_list(sess, x, strip, call):
    """[6a] A list has at most a missing median, unless its class says what its elements are."""
    names = class_names(x)
    inner = names[1:] if names[:1] == ("AsIs",) else names
    if inner == ("POSIXlt", "POSIXt"):
        return median_of_broken_down_times(sess, x, strip, call)
    if inner in VERSIONS:
        return median_of_versions(sess, x, strip)
    if names:  # [6c]
        raise NotSupported("median() of a list of class " + shown(names))
    missing = [isinstance(e, RVector) and len(e.data) == 1 and is_gap(e.data[0], e.type) for e in x.data]
    if all(missing) or (any(missing) and not strip):
        return RList([NULL], name_of_nothing(x) or None)
    raise RError("a list has no median; median() needs a vector", call)


VERSIONS = {("numeric_version",), ("package_version", "numeric_version"),
            ("R_system_version", "package_version", "numeric_version")}


def in_order_of_x(values):
    """[33f, 34d] Keys that put equal values in the order they have in x: each value with its place."""
    return [(value, place) for place, value in enumerate(values)]


def without_end_zeros(numbers):
    """[34a] 1.2.0 counts as 1.2 in the order of versions."""
    end = len(numbers)
    while end and numbers[end - 1] == 0:
        end -= 1
    return tuple(numbers[:end])


def median_of_versions(sess, x, strip):
    """[34] Versions: each element holds the numbers of one version, none if it is missing."""
    if not all(isinstance(e, RVector) and e.type == "integer" and None not in e.data for e in x.data):
        raise NotSupported("median() of versions that aren't made of whole numbers")  # [34c]
    versions = [e.data for e in x.data if e.data]
    if not versions or (len(versions) < len(x.data) and not strip):
        middle = ()
    elif len(versions) % 2 == 0:
        return no_mean(sess)
    else:
        _, place = at_middle_ranks(in_order_of_x(map(without_end_zeros, versions)))[0]
        middle = versions[place]
    return RList([RVector("integer", list(middle))], {**name_of_nothing(x), "class": x.attrs["class"]})


# [33b] The eleven parts of a POSIXlt, each with its usual type.
TIME_PARTS = {"sec": "double", "min": "integer", "hour": "integer", "mday": "integer", "mon": "integer",
              "year": "integer", "wday": "integer", "yday": "integer", "isdst": "integer",
              "zone": "character", "gmtoff": "integer"}
LARGEST_WHOLE = 2**31 - 1


def refuse_time(why):
    raise NotSupported(f"median() of a date-time of class POSIXlt {why} (median(as.POSIXct(x)) may work)")


def in_usual_type(part, usual):
    """[33g] The values of one part in its usual type: decimals are cut off toward 0."""
    if part.type == usual:
        return part.data
    if part.type == "character" or part.type not in ("logical", "integer", "double"):  # [33l]
        refuse_time(f"with a part of type {part.type}")
    present = [None if is_gap(v, part.type) else v for v in part.data]
    if any(v is not None and not abs(v) < LARGEST_WHOLE + 1 for v in present):  # [33l]
        refuse_time("with a part too large for a whole number")
    convert = float if usual == "double" else int
    return [None if v is None else convert(v) for v in present]


def filled_up(columns):
    """[33h, 33i] Parts of unequal length repeated up to the longest."""
    sizes = [len(c) for c in columns]
    longest = max(sizes)
    if all(a <= b for a, b in zip(sizes, sizes[1:])) or longest > max(sizes[:6]):
        refuse_time("whose parts have these unequal lengths")
    return [[c[i % len(c)] for i in range(longest)] for c in columns]


def settled_parts(x, call):
    """[33e, 33g-33m] The parts of a POSIXlt in equal lengths, and whether their types are the usual ones."""
    attrs, parts = x.attrs, x.data
    balanced = getattr(attrs["balanced"], "data", "not a vector") if "balanced" in attrs else None
    named = getattr(attrs.get("names"), "data", None)
    if named != list(TIME_PARTS) or len(parts) != len(named) or balanced not in (None, [True], [None]):  # [33e]
        refuse_time("that isn't made of its eleven parts, or isn't balanced")
    wanted = list(TIME_PARTS.values())
    for i, (name, p) in enumerate(zip(named, parts)):
        if name not in ("zone", "gmtoff") and getattr(p, "type", None) not in ("integer", "double"):  # [33k]
            raise RError(f"the part {name} of a POSIXlt must hold numbers", call)
        if not isinstance(p, RVector) or set(p.attrs or {}) - ({"names"} if name == "year" else set()):  # [33m]
            refuse_time(f"whose part {name} has attributes of its own or isn't a vector")
    sizes = {len(p.data) for p in parts}
    if "balanced" in attrs:
        if len(sizes) > 1:  # [33i]
            refuse_time("whose parts have unequal lengths")
        usual = [p.type for p in parts] == wanted
        if not usual and parts[9].type == "character":
            for p, t in zip(parts, wanted):
                in_usual_type(p, t)  # [33l] only for its refusals
        return parts, usual
    if parts[9].type != "character":  # [33k]
        raise RError("the part zone of a POSIXlt must hold strings", call)
    if len(sizes) > 1 and 0 in sizes:  # [33k]
        if not any(p.data for p in parts[:9]):
            refuse_time("that is empty but for its zone or gmtoff")
        raise RError("a part of this POSIXlt is empty and others are not", call)
    columns = [in_usual_type(p, t) for p, t in zip(parts, wanted)]
    if len(sizes) > 1:
        columns = filled_up(columns)
    return [RVector(t, c, p.attrs if len(c) == len(p.data) else None)
            for t, c, p in zip(wanted, columns, parts)], True


def median_of_broken_down_times(sess, x, strip, call):
    """[33] POSIXlt: Rill's as.POSIXct() says which instant each element is."""
    parts, usual = settled_parts(x, call)
    if "as.POSIXct" not in base.BUILTINS or "as.POSIXlt" not in base.BUILTINS:  # [33e]
        refuse_time("before as.POSIXct() and as.POSIXlt() are there")
    attrs = x.attrs
    bare = RList(parts, {**attrs, "class": chr_(["POSIXlt", "POSIXt"])})
    instants = base.BUILTINS["as.POSIXct"](sess, call, [("x", bare)])
    if not isinstance(instants, RVector) or len(instants.data) != len(parts[0].data):  # [33e]
        refuse_time("that as.POSIXct() doesn't turn into one time for each element")
    seconds = usable_values(instants)
    missing = not seconds or (len(seconds) < len(instants.data) and not strip)
    even = not missing and len(seconds) % 2 == 0
    if not usual and (not even or parts[9].type != "character"):  # [33j]
        refuse_time("with a part stored in another type than usual, such as a decimal mon")
    if even:  # [33a]
        middle = median(sess, call, [("x", instants), ("na.rm", RVector("logical", [strip]))])
        return base.BUILTINS["as.POSIXlt"](sess, call, [("x", middle)])
    found = [None] * len(parts)  # [33c]
    if not missing:  # [33b]
        there = [i for i, s in enumerate(instants.data) if not is_gap(s, instants.type)]
        _, place = at_middle_ranks(in_order_of_x(seconds))[0]  # [33f]
        found = [p.data[there[place]] for p in parts]
    names = {}
    if not instants.data and "names" in (parts[5].attrs or {}):
        names = {"names": chr_([None])}  # [7a] the names of the elements stand on the years
    data = [RVector(p.type, [v], names if i == 5 and names else None)
            for i, (p, v) in enumerate(zip(parts, found))]
    kept = {a: attrs[a] for a in ("names", "class", "tzone") if a in attrs}
    whole = "balanced" in attrs and not missing and attrs["balanced"].data[0]  # [33d]
    return RList(data, {**kept, "balanced": RVector("logical", [True if whole else None])})


def no_mean(sess):
    """[26, 27] The answer for an even count of values that have an order but no mean."""
    sess.warn("argument is not numeric or logical: returning NA", None)
    return RVector("double", [None], None)


def refuse_non_vector(sess, call):
    """[6b] Functions, names, calls, formulas, environments."""
    sess.warn("median() can't look for missing values in an object that isn't a vector", call)
    raise RError("median() needs a vector", call)


SHORT = 4000      # up to here one plain sort is quickest
SAMPLE = 4000     # about this many values are looked at to guess the bounds
MARGIN = 100      # places in the sample on each side of the middle: about 3 standard deviations


def at_middle_ranks(keys):
    """[14, 15] The keys at the ranks (n-1)//2 and n//2 of the sorted order."""
    n = len(keys)
    lo, hi = (n - 1) // 2, n // 2
    below, kept = 0, keys
    if n > SHORT:
        sample = sorted(keys[::n // SAMPLE])
        centre = len(sample) // 2
        a, b = sample[centre - MARGIN], sample[centre + MARGIN]
        count = len([None for k in keys if k < a])
        between = [k for k in keys if a <= k <= b]
        if count <= lo and hi < count + len(between):
            below, kept = count, between
    kept = sorted(kept)
    return kept[lo - below], kept[hi - below]


def without_minus_zero(number):
    """[19] 0 for either zero, any other number unchanged."""
    return number if number != 0 else 0.0


def middle_string(values):
    """[16-18] The string in the middle, for an odd count."""
    keys = list(map(collate.key, values))
    middle = at_middle_ranks(keys)[0]
    found = {v for v, k in zip(values, keys) if k == middle}
    if len(found) > 1:  # [17]
        raise NotSupported("median() where different strings share the middle place in the order")
    return found.pop()


def mean_of_two(a, b):
    """[21-23] (a + b) / 2 for doubles, rounded once."""
    if math.isinf(a) or math.isinf(b):
        return a + b
    p, q = a.as_integer_ratio()
    r, s = b.as_integer_ratio()
    return (p * s + r * q) / (2 * q * s)  # integers: Python rounds this quotient correctly


def middle_complex(values):
    """[16, 19, 24, 25] The middle value by real, then imaginary part, or the mean of each part."""
    low, high = at_middle_ranks([(v.real, v.imag) for v in values])
    parts = low if len(values) % 2 == 1 else map(mean_of_two, low, high)
    return complex(*map(without_minus_zero, parts))


def median(sess, call, args):
    """median(x, na.rm = FALSE, ...)"""
    given = {name: value for name, value in args if name in ("x", "na.rm")}  # [2]
    if "x" not in given:  # [3]
        raise RError("median() needs a value for x", call)
    x = given["x"]
    if has_class(x, "factor") or has_class(x, "data.frame"):  # [6]
        raise RError("factors and data frames have no median; median() needs numbers", call)
    strip = asks_to_strip(given["na.rm"], call) if "na.rm" in given else False  # [4a]
    if x is NULL:  # [5]
        return NULL
    if isinstance(x, RList):
        return median_of_list(sess, x, strip, call)
    if not isinstance(x, RVector):
        refuse_non_vector(sess, call)
    kept, kept_even = carried_over(x)
    if x.type == "raw":  # [6b]
        if class_names(x):  # [6d]
            raise NotSupported("median() of raw values with a class")
        if x.data:
            raise RError("raw values have no order, so no median", call)
        return RVector("raw", [0], name_of_nothing(x) or None)
    values = usable_values(x)
    if not values or (len(values) < len(x.data) and not strip):  # [11-13]
        return RVector(x.type, [None], {**name_of_nothing(x), **kept} or None)
    if len(values) % 2 == 0:
        if x.type == "character":  # [26, 27]
            return no_mean(sess)
        if x.type == "complex":
            return RVector("complex", [middle_complex(values)], kept_even or None)
        low, high = at_middle_ranks(values)
        mean = mean_of_two(low, high) if x.type == "double" else (low + high) / 2  # [20]
        return RVector("double", [mean], kept_even or None)
    if x.type == "character":
        middle = middle_string(values)
    elif x.type == "complex":
        middle = middle_complex(values)
    else:
        middle = at_middle_ranks(values)[0]  # [18]
        if x.type == "double":
            middle = without_minus_zero(middle)
    return RVector(x.type, [middle], kept or None)
