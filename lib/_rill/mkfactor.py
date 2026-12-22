"""factor() and ordered() (design/rill.md §4), as R 4.5.3 behaves (rill-tests/fac/); what a factor is, and the rest of
its functions, are factors.py's.  Imported at the first call (base._lazy); the whole peak is reserved before anything
is built (§8.5)."""

from . import collate, mem
from .eval import NotSupported, RError
from .factors import _arg, _class, _flag, _sorted_unique, _strings, is_factor, levels_of, make
from .strings import CHAR_BYTES
from .values import MISSING, NULL, RVector, has_class

_NUMERIC = ("integer", "double", "logical")


def _value_key(v):
    """A number's or logical's key for matching by value, the value itself (Python's 1, 1.0 and True are one key, and
    -0.0 is 0), but NaN, which matches NaN in R's match."""
    return "NaN" if v != v else v


def _index_bytes(n):
    """The peak bytes of a dict of n entries built one at a time, with a new number for each entry's place: a table
    of a power of two slots, at most two thirds full, takes 4 bytes a slot and 24 an entry it has room for, and the
    table before it, half its size, is held while it grows into it.  (Its keys are strings or numbers the string
    allowance beside it covers.)"""
    slots = 8
    while slots * 2 // 3 < n:
        slots *= 2
    return 30 * slots + 32 * n


def _first_places(keys):
    """Each key's first place, from 1."""
    where = {}
    for k, key in enumerate(keys, 1):
        where.setdefault(key, k)
    return where


def factor(sess, call, args, force_ordered=False):
    """factor(x = character(), levels, labels = levels, exclude = NA, ordered = is.ordered(x)); ordered() is
    factor() with ordered TRUE, whatever x is (R 4.5.3: ordered(factor("x")) is ordered)."""
    x = _arg(args, "x")
    if x is MISSING or x is NULL:
        x = RVector("character", [])
    if not isinstance(x, RVector) or x.type == "complex":
        raise NotSupported("factor() of this kind of value")
    was_factor = is_factor(x)
    if x.attrs and has_class(x, "difftime"):
        from .dates import numbers
        x = numbers(x)
    if x.attrs and not was_factor and set(x.attrs) != {"names"}:
        raise NotSupported("factor() of a vector with attributes other than names")
    n = len(x.data)
    names = x.attrs.get("names") if x.attrs else None
    o = _arg(args, "ordered")
    if force_ordered:
        ordered = True
    else:
        ordered = "ordered" in _class(x) if o is MISSING else _flag(o, "ordered =")
    if _arg(args, "nmax") is not MISSING:
        raise NotSupported("factor(nmax =)")
    # (the codes, the values as strings, the levels, and when they are sorted the levels' collation keys, at most
    # one a value)
    sorting = x.type == "character" and _arg(args, "levels") is MISSING and not was_factor
    # (the values' text and the levels': the values' own when levels = isn't given, else the given ones in their
    # place; numbers' text is long at a large scipen, mem.text_extra)
    lv0 = _arg(args, "levels")
    lv_src = lv0 if isinstance(lv0, RVector) else x
    nlev = len(lv_src.data)
    text = mem.text_extra(x) + mem.text_extra(lv_src)
    # (the index of given levels, or of the values' own, which are at most as many; what exclude = names, as strings
    # and as an index; the labels as strings, and the index that merges them)
    ex = _arg(args, "exclude")
    lab = _arg(args, "labels")
    more, extra_bytes = [], text + (_index_bytes(nlev) if lv_src is lv0 else 0)
    for v in (ex, lab):
        if isinstance(v, RVector):
            if v.type != "character":
                more.append((len(v.data), "character"))
            extra_bytes += mem.text_extra(v) + (_index_bytes(len(v.data)) if len(v.data) > 1 else 0)
    with collate.Sorting(lambda extra: mem.reserve(n, "integer", (n, "character"), (nlev, "character"), *more,
                                                   extra_bytes=extra + extra_bytes),
                         x.data if sorting else []) as skey:
        values = _strings(x, "factor()")
        lv = _arg(args, "levels")
        if lv is MISSING:
            if was_factor:
                used = {c for c in x.data if c is not None}
                levels = [l for k, l in enumerate(levels_of(x)) if k + 1 in used]
            else:
                # (the sorted values' text, each text once: distinct doubles whose 15-digit text coincides share a
                # level, R 4.5.3, factor(c(1/3, 1/3 + 1e-16)) has one level "0.333333333333333" and codes 1 1)
                levels = list(dict.fromkeys(_sorted_unique(x, skey)))
        else:
            levels = _strings(lv, "factor(levels =)")
            if any(l is None for l in levels):
                raise NotSupported("factor() with NA among the levels")
        # (integers and logicals meet numeric and logical levels by value, not by their text: R 4.5.3,
        # factor(100000L, levels = 100000) is code 1 though the level's text is "1e+05", factor(1L, levels =
        # c(1 + 1e-15, 2)) is NA though both read "1", and FALSE is 0; doubles, strings and mixed kinds meet by
        # their text, factor(0.1 + 0.2, levels = 0.3) is code 1 and factor(100000, levels = 100000L) is NA)
        x_whole = x.type in ("integer", "logical") and not was_factor
        lv_numeric = isinstance(lv, RVector) and lv.type in _NUMERIC and not is_factor(lv)
        values_of_levels = lv.data if lv_numeric else None
        if ex is not MISSING and not (isinstance(ex, RVector) and ex.type == "logical" and (
                len(ex.data) == 1 and list(ex.data) == [None])):
            excluded = _strings(ex, "factor(exclude =)")
            if lv is MISSING and None not in excluded and any(s is None for s in values):
                # (R: an exclude without NA makes NA a level of its own, sorted last, which Rill doesn't model yet;
                # refused, never a level lost)
                raise NotSupported("factor() whose exclude = keeps NA as a level")
            ex_numeric = isinstance(ex, RVector) and ex.type in _NUMERIC and not is_factor(ex)
            if ex_numeric and (lv_numeric or (lv is MISSING and x_whole)):
                # (numeric or logical levels are excluded by value, whatever the values: R 4.5.3, factor(c(0, 1, 2),
                # levels = 0:2, exclude = FALSE) and factor(0:2, exclude = FALSE) drop the level 0, factor(1:2,
                # levels = 1:2, exclude = 1 + 1e-15) drops nothing; a double's own levels keep the text,
                # factor(c(1e5, 2), exclude = 100000L) keeps 1e+05)
                drop = dict.fromkeys(_value_key(v) for v in ex.data if v is not None)
                keys = map(_value_key, values_of_levels) if lv_numeric else (
                    1 if l == "TRUE" else 0 if l == "FALSE" else int(l) for l in levels)
            else:
                drop = dict.fromkeys(s for s in excluded if s is not None)
                keys = levels
            keep = [k not in drop for k in keys]
            levels = [l for l, kept in zip(levels, keep) if kept]
            if lv_numeric:
                values_of_levels = [v for v, kept in zip(values_of_levels, keep) if kept]
        # (dict.fromkeys, not a set: a set of 40,000 strings grows into four times the room)
        if len(dict.fromkeys(levels)) != len(levels):
            if lab is MISSING:
                # (without labels, an error at the first level given again, R 4.5.3: factor(1:3, levels = c(1, 2, 2))
                # is "factor level [3] is duplicated")
                where = _first_places(levels)
                raise RError("factor level [%d] is duplicated"
                             % next(k for k, l in enumerate(levels, 1) if where[l] != k), call)
            if was_factor or not isinstance(lv, RVector) or lv.attrs:
                raise NotSupported("factor() with duplicated levels of this kind")
        # (a value takes its level's first place; a level given again matches nothing, R 4.5.3:
        # factor(1:3, levels = c(1, 2, 2), labels = c("a", "b", "c")) has levels "a" "b" "c" and codes 1 2 NA, and
        # factor(1L, levels = c(1 + 1e-15, 1 + 1e-15, 1), labels = c("a", "b", "c")) is "c", by value; one index is
        # built, of the values or of the texts)
        if x_whole and lv_numeric:
            where = _first_places(map(_value_key, values_of_levels))
            codes = [None if v is None else where.get(_value_key(v)) for v in x.data]
        else:
            where = _first_places(levels)
            codes = [None if s is None else where.get(s) for s in values]
        if lab is not MISSING:
            labels = _strings(lab, "factor(labels =)")
            k = len(levels)
            if len(labels) == k:
                if any(l is None for l in labels):
                    raise NotSupported("factor() with NA labels")
                # (a label given twice merges its levels into one, at the first's place, R 4.5.3:
                # factor(1:3, labels = c("a", "b", "a")) has levels "a" "b" and codes 1 2 1)
                merged = list(dict.fromkeys(labels))
                if len(merged) != k:
                    at = {l: i + 1 for i, l in enumerate(merged)}
                    codes = [None if c is None else at[labels[c - 1]] for c in codes]
                levels = merged
            elif len(labels) == 1 and k == 0:
                # (one label and no levels: that label is the factor's one level, R 4.5.3)
                if labels[0] is None:
                    raise NotSupported("factor() with an NA label")
                levels = labels
            elif len(labels) == 1:
                # (one prefix, pasted to each level's position: an NA prefix is "NA", R 4.5.3)
                # (a long prefix is written k times: reserved now that k is known, and held while they are built)
                prefix = "NA" if labels[0] is None else labels[0]
                with mem.reserve(k, "character", extra_bytes=CHAR_BYTES * len(prefix) * k):
                    levels = ["%s%d" % (prefix, i + 1) for i in range(k)]
            else:
                raise RError("invalid 'labels'; length %d should be 1 or %d" % (len(labels), k), call)
        return make(codes, levels, ordered, RVector("character", list(names.data)) if names is not None else None)


def ordered(sess, call, args):
    return factor(sess, call, args, force_ordered=True)


ENTRIES = {"factor": factor, "ordered": ordered}
