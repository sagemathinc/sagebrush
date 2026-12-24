"""median(): the middle value in order, or the mean of the two middle ones.

Numbers in brackets are the steps of BASIS.md; DESIGN.md says why it is arranged this way.
"""
import math

from . import collate
from .eval import NotSupported, RError
from .statjoin import element, has_class
from .values import NULL, RVector

NUMBERS = ("integer", "double")
LABELS = {"names", "dim", "dimnames"}  # names and extents

# [6-9] class -> (types of x, attributes x may carry, attributes the result keeps);
# a missing result also allows any of LABELS, see missing_result
SOURCED = {
    (): (("logical", "integer", "double", "complex", "character"),
         {"names", "dim", "dimnames"}, ()),
    ("table",): (("logical",) + NUMBERS, {"class", "dim", "dimnames"}, ()),
    ("Date",): (NUMBERS, {"class"}, ("class",)),
    ("difftime",): (NUMBERS, {"class", "units"}, ("class", "units")),
}


def kept_attributes(x, call):
    """[6-9] What the result carries over from x; refuses an x no source covers."""
    if not isinstance(x, RVector):
        raise NotSupported("median() of a list, data frame or other object that isn't a vector")
    attrs = x.attrs or {}
    names_of_class = tuple(attrs["class"].data) if "class" in attrs else ()
    if has_class(x, "factor") and not has_class(x, "ordered"):
        raise RError("a factor has no median: its levels are not in any order", call)
    if names_of_class not in SOURCED:
        raise NotSupported("median() of class " + "/".join(names_of_class))
    types, allowed, kept = SOURCED[names_of_class]
    if x.type not in types:
        raise NotSupported(f"median() of type {x.type}" + (" with a class" if names_of_class else ""))
    unknown = sorted(set(attrs) - allowed - LABELS)
    if unknown:
        raise NotSupported("median() of a vector with the attribute " + ", ".join(unknown))
    if any(name not in attrs for name in kept):
        raise NotSupported("median() of a time difference without units")
    return {name: attrs[name] for name in kept} or None


def refuse_labels_without_source(x):
    """[7-9] Names or extents on x for which no source says what a found median does with them."""
    attrs = x.attrs or {}
    if "class" in attrs and not has_class(x, "table") and LABELS & set(attrs):
        raise NotSupported("median() of dates or time differences with names or extents")
    if has_class(x, "table") and "names" in attrs:  # [33]
        raise NotSupported("median() of a table with names")
    if len(x.data) == 1 and "dim" in attrs:
        raise NotSupported("median() of a single value with extents")


def asks_to_strip(flag):
    """[4] na.rm as a Python truth value."""
    if isinstance(flag, RVector) and flag.type == "logical" and len(flag.data) == 1 \
            and flag.data[0] is not None:
        return bool(flag.data[0])
    raise NotSupported("median() with an na.rm that isn't a single TRUE or FALSE")


def is_gap(value, type):
    """[10, 11] Whether one element counts as missing."""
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


def missing_result(x, kept, all_stripped):
    """[12, 13, 13a] NA of the type of x: x[NA], where names or extents make that more than a bare NA."""
    attrs = x.attrs or {}
    if not all_stripped and LABELS & set(attrs):
        return element(x, None)
    if "names" in attrs or "dimnames" in attrs or has_class(x, "table") \
            or ("dim" in attrs and len(x.data) == 1):
        raise NotSupported("median() with na.rm = TRUE of only missing values with names or extents")
    return RVector(x.type, [None], kept)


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


def shows_minus_zero(number):
    return number == 0 and math.copysign(1.0, number) < 0


def elements_at(values, keys, low, high):
    """[17] The elements that belong to the middle keys: one for odd n, two for even n."""
    def group(key):
        members = [v for v, k in zip(values, keys) if k == key]
        # repr tells 0 from -0, also inside a complex value
        return members, len(set(map(repr, members))) == 1

    odd = len(values) % 2 == 1
    first, first_uniform = group(low)
    if not odd and low == high and len(first) == 2:
        return first
    second, second_uniform = group(high)
    if not (first_uniform and second_uniform):
        raise NotSupported("median() where different values share the middle place in the order")
    return first[:1] if odd else [first[0], second[0]]


def middle_elements(values, type):
    """[16-19] The one or two elements of values in the middle of the order."""
    odd = len(values) % 2 == 1
    if type in ("character", "complex"):
        keys = [v.real for v in values] if type == "complex" else list(map(collate.key, values))
        chosen = elements_at(values, keys, *at_middle_ranks(keys))
        if odd and type == "complex" and \
                (shows_minus_zero(chosen[0].real) or shows_minus_zero(chosen[0].imag)):
            raise NotSupported("median() whose middle value has a zero with a minus sign")
        return chosen
    low, high = at_middle_ranks(values)
    if odd:
        return [0.0 if type == "double" and low == 0 else low]  # [19] never -0
    return [low, high]


def mean_of_two(a, b):
    """[21-23] (a + b) / 2 for doubles, rounded once."""
    if math.isinf(a) or math.isinf(b):
        return a + b
    p, q = a.as_integer_ratio()
    r, s = b.as_integer_ratio()
    return (p * s + r * q) / (2 * q * s)  # integers: Python rounds this quotient correctly


def mean_of_two_complex(z, w):
    """[24, 25] The mean of each part."""
    parts = []
    for a, b in ((z.real, w.real), (z.imag, w.imag)):
        if shows_minus_zero(a) and shows_minus_zero(b):
            raise NotSupported("median() of complex values with two zeros with a minus sign in the middle")
        parts.append(mean_of_two(a, b))
    return complex(*parts)


def median(sess, call, args):
    """median(x, na.rm = FALSE, ...)"""
    given = {name: value for name, value in args if name in ("x", "na.rm")}  # [2]
    if "x" not in given:  # [3]
        raise RError("median() needs a value for x", call)
    strip = asks_to_strip(given["na.rm"]) if "na.rm" in given else False
    x = given["x"]
    if x is NULL:  # [5]
        return NULL
    kept = kept_attributes(x, call)
    values = usable_values(x)
    gaps = len(values) < len(x.data)
    if not values or (gaps and not strip):
        return missing_result(x, kept, all_stripped=gaps and strip)
    refuse_labels_without_source(x)
    if x.type == "complex" and any(math.isinf(v.real) or math.isinf(v.imag) for v in values):
        raise NotSupported("median() of complex values with an infinite part")  # [25]
    if x.type == "character" and len(values) % 2 == 0:  # [26, 27]
        sess.warn("argument is not numeric or logical: returning NA", None)
        return RVector("character", [None], kept)
    middle = middle_elements(values, x.type)
    if len(middle) == 1:  # [18]
        return RVector(x.type, middle, kept)
    if x.type == "complex":
        return RVector("complex", [mean_of_two_complex(*middle)], kept)
    if x.type == "double":
        return RVector("double", [mean_of_two(*middle)], kept)
    return RVector("double", [(middle[0] + middle[1]) / 2], kept)  # [20]
