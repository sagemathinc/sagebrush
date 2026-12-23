"""all.equal() of lists, data frames, factors, Dates, matrices and tables (R 4.5.3 as a black box, rill-tests/equal/): the
messages of each part under what it is a part of, "Component \u201cx\u201d: " (by position where the two names differ)
and "Attributes: < ... >".  A first-use module.  Refused: values of different kinds, whose messages read R's own
attribute lists, and an argument that isn't a vector or a list."""

from .equal import _plural, _string_mismatches, atomic_differences
from .eval import NotSupported
from .factors import is_factor, labels_of, levels_of
from .frames import is_df
from .values import NULL, RList, RVector


def _tagged(lead, msgs, end=""):
    return [lead + m + end for m in msgs]


def _strings(a, b):
    return atomic_differences(RVector("character", list(a)), RVector("character", list(b)), 0.0, None)


def _names_of(v):
    return v.attrs["names"].data if v.attrs and "names" in v.attrs else None


def _bare(v, *kept):
    """v with only these attributes."""
    return RVector(v.type, v.data, {k: a for k, a in (v.attrs or {}).items() if k in kept} or None)


def _component(names, k):
    return "Component \u201c%s\u201d: " % names[k] if names is not None else "Component %d: " % (k + 1)


def differences(t, c, tol, scale):
    """all.equal(t, c)'s messages, none for equal values; nested lists are walked with a stack of their own."""
    out, todo = [], [(t, c, [])]
    while todo:
        t, c, leads = todo.pop()
        if isinstance(t, str):
            out.append(t)
            continue
        msgs, parts = _own(t, c, tol, scale)
        lead = "".join(leads)
        out.extend(_tagged(lead, msgs))
        todo.extend((a, b, leads + [label]) for a, b, label in reversed(parts))
    return out


def _own(t, c, tol, scale):
    """The messages of t and c themselves, then the pairs of parts to compare with their labels."""
    if type(t) is RList and type(c) is RList:
        return _lists(t, c, tol, scale)
    if t is NULL and (type(c) is RList and not is_df(c)):
        return ["target is NULL, current is list"], []
    if not all(v is NULL or isinstance(v, RVector) for v in (t, c)):
        raise NotSupported("all.equal() of these two kinds of values")
    if is_factor(t):
        return _factors(t, c), []
    if any(v is not NULL and v.attrs and "class" in v.attrs for v in (t, c)):
        return _classed(t, c, tol, scale), []
    if any(v is not NULL and v.attrs and "dim" in v.attrs for v in (t, c)):
        return _arrays(t, c, tol, scale), []
    if any(v is not NULL and v.attrs and set(v.attrs) != {"names"} or v is not NULL and v.type == "complex" for v in (t, c)):
        raise NotSupported("all.equal() of values with these attributes")
    return atomic_differences(t, c, tol, scale), []


def _lists(t, c, tol, scale):
    framed = is_df(t)
    if framed is not is_df(c) or not framed and any(v.attrs and set(v.attrs) != {"names"} for v in (t, c)):
        raise NotSupported("all.equal() of these two kinds of lists")
    msgs, tn, cn = [], _names_of(t), _names_of(c)
    if framed:
        # (a frame of no columns counts as one without names, R 4.5.3)
        tn, cn = tn or None, cn or None
    n = min(len(t.data), len(c.data))
    if (tn is None) is not (cn is None):
        msgs.append("names for %s but not for %s" % (("current", "target") if tn is None else ("target", "current")))
    elif tn is not None:
        k = _string_mismatches(tn, cn)
        if k:
            msgs.append("Names: " + _plural(k, "string mismatch", "string mismatches"))
    if framed:
        if any(set(v.attrs) != {"names", "class", "row.names"} for v in (t, c)):
            raise NotSupported("all.equal() of data frames with other attributes")
        for k in ("class", "row.names"):
            a, b = t.attrs[k], c.attrs[k]
            if a is not b:
                if (a.type == "character") is not (b.type == "character") and (not a.data or not b.data):
                    raise NotSupported("all.equal() of row names that are strings and none")
                # (row names are compared as numbers when they are, with the tolerance given, R 4.5.3)
                own = atomic_differences(RVector(a.type, list(a.data)), RVector(b.type, list(b.data)), tol, scale)
                msgs += _tagged("Attributes: < Component \u201c%s\u201d: " % k, own, " >")
    if len(t.data) != len(c.data):
        msgs.append("Length mismatch: comparison on first %d components" % n)
    parts = [(t.data[k], c.data[k], _component(tn if tn is not None and cn is not None and tn[k] == cn[k] else None, k))
             for k in range(n)]
    return msgs, parts


def _factors(t, c):
    """Two factors by their levels, then their labels."""
    if not is_factor(c):
        return ["'current' is not a factor"]
    if set(t.attrs) != {"levels", "class"} or set(c.attrs) != {"levels", "class"}:
        raise NotSupported("all.equal() of factors with other attributes")
    if len(t.data) != len(c.data):
        # (R warns of the lengths itself, too)
        raise NotSupported("all.equal() of factors of different lengths")
    # (R lists the attributes in the order of their names: class, then levels)
    msgs = _tagged("Attributes: < Component \u201cclass\u201d: ", _strings(t.attrs["class"].data, c.attrs["class"].data), " >")
    msgs += _tagged("Attributes: < Component \u201clevels\u201d: ", _strings(levels_of(t), levels_of(c)), " >")
    a, b = labels_of(t), labels_of(c)
    if any((x is None) is not (y is None) for x, y in zip(a, b)):
        raise NotSupported("all.equal() of factors with NA in different places")
    return msgs + _strings(a, b)


def _classed(t, c, tol, scale):
    """Two Dates or two tables, by their numbers."""
    kinds = [list(v.attrs["class"].data) if v is not NULL and v.attrs and "class" in v.attrs else None for v in (t, c)]
    if t is NULL or c is NULL or kinds[0] != kinds[1] or kinds[0] not in (["Date"], ["table"]):
        raise NotSupported("all.equal() of values of these classes")
    if kinds[0] == ["table"]:
        return _arrays(_bare(t, "dim", "dimnames"), _bare(c, "dim", "dimnames"), tol, scale)
    if set(t.attrs) != {"class"} or set(c.attrs) != {"class"}:
        raise NotSupported("all.equal() of Dates with names")
    return atomic_differences(_bare(t), _bare(c), tol, scale)


def _arrays(t, c, tol, scale):
    """Two matrices or arrays: their dims, their dimnames, then their elements."""
    if t is NULL or c is NULL or not all(v.attrs and set(v.attrs) <= {"dim", "dimnames"} and "dim" in v.attrs for v in (t, c)):
        raise NotSupported("all.equal() of an array and another kind of value")
    if t.type == "complex" or c.type == "complex" or (t.type == "character") is not (c.type == "character") or \
            (t.type == "logical") is not (c.type == "logical"):
        raise NotSupported("all.equal() of arrays of these types")
    msgs = _tagged("Attributes: < Component \u201cdim\u201d: ", atomic_differences(t.attrs["dim"], c.attrs["dim"], tol, scale), " >")
    a, b = t.attrs.get("dimnames"), c.attrs.get("dimnames")
    if (a is None) is not (b is None):
        msgs.append("Attributes: < Length mismatch: comparison on first 1 components >")
    elif a is not None:
        msgs += _tagged("Attributes: < Component \u201cdimnames\u201d: ", differences(a, b, tol, scale), " >")
    return msgs + atomic_differences(RVector(t.type, t.data), RVector(c.type, c.data), tol, scale)
