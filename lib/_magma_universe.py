"""One universe for a collection's elements of several parents, as Magma's: loaded only when a literal, a
comprehension or a set operation mixes them ({1, 1.5}, {GF(2)!1, 3}, {<1, 2>, <1/2, 3>}, {1} join {1/2})."""

import _magma as _m
from _magma import (MRange, MReal, MSeq, MSet, MTuple, MagmaError, Parent, _MCoeffPoly, _MFFPoly, _MFunRatElt, _MResElt,
                    _NOCOERCE, _QQ, _UNDEF, _ZZ, _desc, _elt_into, _is_ff, _qelt, _coerce_struct)


class NoUniverse(Exception):
    """The item k (from 0) has no universe with those before it."""

    def __init__(self, k):
        self.k = k


# The parents whose elements all go into the one named first (the characteristic, the modulus and the number field's
# identity compared too: _wider)
_TAKES = {"Q": ("Z",), "R": ("Z", "Q"), "ZX": ("Z",), "QX": ("Z", "Q", "ZX"), "NF": ("Z", "Q"), "FF": ("Z",),
          "Res": ("Z",), "Fun": ("Z", "Q", "ZX", "QX")}
# kinds that meet no other: strings, booleans, categories, collections and structures (of one category)
_ALONE = ("Str", "Bool", "Cat", "tup", "seq", "set", "struct")
# pairs Magma has no universe for (the others are not modelled: such a collection is left as it was)
_APART = {("Q", "ZX"), ("Q", "FF"), ("R", "FF"), ("R", "NF"), ("ZX", "FF"), ("QX", "FF"), ("NF", "FF"),
          ("Q", "Res"), ("R", "Res"), ("R", "Fun"), ("FF", "Fun"), ("FF", "FF"), ("NF", "NF"), ("Fun", "Fun")}


def token(x):
    """What x's parent is, or None for one not modelled here (then its collection is left as it was)."""
    if isinstance(x, (MSeq, MRange)):
        return ("seq",)
    if isinstance(x, MTuple):
        return ("tup",)
    if isinstance(x, MSet):
        return ("set",)
    if isinstance(x, _m._Cat):
        return ("Cat",)
    c = _m._struct_cat(x)
    if c is not None:
        return ("struct", c)
    if isinstance(x, _MFunRatElt):
        return ("Fun", x.F)
    if isinstance(x, _MResElt):
        return ("Res", x.R.m)
    if _is_ff(x):
        return ("FF", x.parent())
    if isinstance(x, (_MFFPoly, _MCoeffPoly)):
        return None
    if isinstance(x, MReal):
        return ("R", x.prec)
    d = _desc(x)
    return d if d is not None and d[0] in ("Z", "Q", "ZX", "QX", "NF", "Str", "Bool") else None


def _wider(t, u):
    """Which of the parents t and u takes the other's elements: 1 (t), -1 (u), 0 (none), None (not modelled)."""
    if t == u:
        return 1
    a, b = t[0], u[0]
    if a in _ALONE or b in _ALONE:
        return 0
    if a == b == "R":
        return 1 if t[1] <= u[1] else -1  # (reals meet at the lower precision)
    for p, q, r in ((t, u, 1), (u, t, -1)):
        if q[0] in _TAKES.get(p[0], ()) and not (p[0] == "Fun" and (p[1]._char and q[0] != "Z" or p[1]._ground is _ZZ and q[0] != "Z")):
            return r
        if p[0] == q[0] == "Fun" and p[1]._ground is _QQ and q[1]._ground is _ZZ:
            return r
    return 0 if (a, b) in _APART or (b, a) in _APART else None


def fun_into(F, x):
    """x in the rational function field F, one over the integers' elements in the rationals' too."""
    if isinstance(x, _MFunRatElt) and x.F is not F:
        n, d = x.F._parts(x.v)
        return F._magma_coerce(n) / F._magma_coerce(d)
    return F._magma_coerce(x)


def _into(x, w, t):
    if t[0] == "Fun":
        return fun_into(t[1], x)
    if t[0] == "Res":
        return _coerce_struct(x, w.R)
    if t[0] == "R":
        return x if isinstance(x, MReal) and x.prec == t[1] else MReal.of(x, t[1])
    return _elt_into(x, w)


def _scalars(items, toks):
    k0 = next(i for i, t in enumerate(toks) if t is not False)
    w, t = items[k0], toks[k0]
    if all(u is False or u == t for u in toks):
        return items
    for k, u in enumerate(toks):
        if u is False:
            continue
        r = _wider(t, u)
        if r is None:
            return items
        if r == 0:
            raise NoUniverse(k)
        if r < 0:
            w, t = items[k], u
    out = []
    for k, x in enumerate(items):
        if toks[k] is not False and toks[k] != t:
            x = _into(x, w, t)
            if x is None or x is _NOCOERCE:
                raise NoUniverse(k)
        out.append(x)
    return out


def _tuples(items):
    n = len(next(x for x in items if x is not _UNDEF))
    for k, x in enumerate(items):
        if x is not _UNDEF and len(x) != n:
            raise NoUniverse(k)
    cols, changed = [], False
    for j in range(n):
        c = [x if x is _UNDEF else x[j] for x in items]
        d = unify(c)
        changed = changed or d is not c
        cols.append(d)
    if not changed:
        return items
    return [x if x is _UNDEF else MTuple(c[k] for c in cols) for k, x in enumerate(items)]


def _stands(x):
    """Elements that stand for the universe of the sequence or set x: its first defined one (its elements are of one
    universe since it was made), or all of them when they are collections, whose first can be empty."""
    if isinstance(x, MRange):
        return [x.a] if len(x) else []
    ys = x.items if isinstance(x, MSet) else x
    y = next((y for y in ys if y is not _UNDEF), None)
    return [] if y is None else ys if isinstance(y, (MSeq, MRange, MSet, MTuple)) else [y]


def _nested(items):
    """Sequences (or sets) in a collection: their elements' one universe.  A value held many times is read, and made,
    once."""
    flat, owner, seen = [], [], set()
    for k, x in enumerate(items):
        if x is _UNDEF or id(x) in seen:
            continue
        seen.add(id(x))
        ys = _stands(x)
        flat.extend(ys)
        owner.extend([k] * len(ys))
    if _m._one_parent(flat):
        return items
    try:
        one = unify(flat)
    except NoUniverse as e:
        raise NoUniverse(owner[e.k])
    if one is flat:
        return items
    w = next(y for y in one if y is not _UNDEF)
    out, made, memo = [], 0, {}
    for x in items:
        if x is _UNDEF or not len(x):
            out.append(x)
            continue
        t = memo.get(id(x))
        if t is None:
            made += x.size() if isinstance(x, MRange) else len(x)
            if made > _m._COLLECT_MAX:
                raise _m._collect_refusal()
            old = list(x) + [w]
            ys = unify(old)
            if ys is old:
                t = x
            else:
                ys.pop()
                t = MSet(ys, x.kind) if isinstance(x, MSet) else MSeq(ys)
                if isinstance(x, MSet) and x.kind == "multi" and len(t.items) != len(x.items):
                    raise MagmaError("a multiset whose different elements coincide in the universe is not supported yet")
                _m._settle(t)
            memo[id(x)] = t
        out.append(t)
    return out


def unify(items):
    """The items with their common universe's elements, items itself when they are of one already (or of parents not
    modelled here); NoUniverse at the first with none."""
    toks = [False if x is _UNDEF else token(x) for x in items]
    known = [t for t in toks if t is not False]
    if not known:
        return items
    if None in known:
        # (a record, a map or a matrix: with a string, a boolean, a tuple, a sequence or a structure it has no
        # universe; other mixtures are left as they were)
        first = known[0]
        for k, t in enumerate(toks):
            if t is not False and (t is None) != (first is None) and (t or first)[0] in _ALONE:
                raise NoUniverse(k)
        return items
    t = known[0][0]
    if all(u[0] == t for u in known):
        if t == "tup":
            return _tuples(items)
        if t in ("seq", "set"):
            return _nested(items)
    return _scalars(items, toks)


def sides(a, b, extra):
    """The sets a and b over one universe, extra being elements of the universes they were made or emptied with; a and
    b themselves when they are over one already; and the last of extra, converted."""
    old = a.items + b.items + extra
    new = unify(old)
    if new is old:
        return a, b, None
    out = []
    for s, ys in ((a, new[:len(a.items)]), (b, new[len(a.items):len(a.items) + len(b.items)])):
        t = MSet((), s.kind)
        for x, y in zip(s.items, ys):
            for _ in range(s.keys[s._item_key(x)][1] if s.kind == "multi" else 1):
                t.add(y)
        if s.kind == "multi" and len(t.items) != len(s.items):
            raise MagmaError("a multiset operation where different elements coincide in the universe is not supported yet")
        out.append(t)
    return out[0], out[1], new[len(old) - 1] if extra else None
