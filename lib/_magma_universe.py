"""One universe for a collection's elements of several parents, as Magma's: loaded only when a literal, a
comprehension or a set operation mixes them ({1, 1.5}, {GF(2)!1, 3}, {<1, 2>, <1/2, 3>}, {1} join {1/2}); and the
slower ways of lib/_magma.py's coercions, memberships and map images (_more there)."""

import _magma as _m
from _magma import (MRange, MReal, MSeq, MSet, MTuple, MagmaError, Parent, RealField_, _DEEP, _Fraction, _IntegerRing,
                    _MFFPoly, _MFinField, _MFunRat, _MFunRatElt, _MPairUniverse, _MPolyRingZQ, _MResElt,
                    _MResRing, _NFElt, _NFField, _NOCOERCE, _QQ, _RANGE_DIGITS, _RationalField, _UNDEF,
                    _UNIVERSE_FAIL, _ZZ, _coerce, _coerce_struct, _collect_refusal, _desc,
                    _elt_into, _elt_type, _eq_kind, _ext_type, _ff_norm, _ff_sets, _ffwrap, _fixed_universe,
                    _image_universe, _in, _int, _is_ff, _m_num, _member_of, _num, _provenance, _qelt, _ring_into, _sa,
                    _scalar, _seq, _smat, _sp, _type_of, _udesc, _universe, _usig)


class NoUniverse(Exception):
    """The item k (from 0) has no universe with those before it."""

    def __init__(self, k):
        self.k = k


# The parents whose elements all go into the one named first (the characteristic, the modulus and the number field's
# identity compared too, and the function fields': _wider); any other two of these kinds have no universe
_TAKES = {"Q": ("Z",), "R": ("Z", "Q"), "C": ("Z", "Q", "R"), "ZX": ("Z",), "QX": ("Z", "Q", "ZX"), "NF": ("Z", "Q"), "FF": ("Z",), "Res": ("Z",)}
# kinds that meet no other: strings, booleans, categories, collections and structures (of one category)
_ALONE = ("Str", "Bool", "Cat", "tup", "seq", "set", "struct")
# pairs that meet in a ring Sagebrush doesn't make, polynomials over a real field: such a collection is left as it was
_REAL_POLY = {("R", "ZX"), ("R", "QX"), ("ZX", "R"), ("QX", "R"), ("C", "ZX"), ("C", "QX"), ("ZX", "C"), ("QX", "C")}


_Z, _Q = ("Z",), ("Q",)


def token(x):
    """What x's parent is, or None for one not modelled here (then its collection is left as it was)."""
    if type(x) is int:
        return _Z
    if isinstance(x, _Fraction):
        return _Q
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
    if isinstance(x, (_MFFPoly, _m._MCoeffPoly)):
        return None
    if isinstance(x, _m._FFLIN):
        return ("Lin",)  # (a matrix or a vector over a finite field: lib/_magma_matalg.py knows what it meets)
    if isinstance(x, MReal):
        return ("R", x.prec)
    if isinstance(x, _m._MComplex):
        return ("C", x.R.prec)
    d = _desc(x)
    if d is not None and d[0] == "NF":
        # (the field's own element, 2, its order's fraction field's, 1, or its order's, 0: each has its own coordinates)
        return d + (_m._cyc_elt(x), 0 if isinstance(x, _m._MOrderElt) else 1 if isinstance(x, _m._MOrderFraction) else 2)
    return d if d is not None and d[0] in ("Z", "Q", "ZX", "QX", "NF", "Str", "Bool") else None


def modelled(ws):
    """Whether unify knows what the parents of the elements ws have in common: each one's is modelled, or one is a
    matrix or a vector over a finite field."""
    toks = [w is not None and token(w) for w in ws]
    return False not in toks and (None not in toks or ("Lin",) in toks)


def _wider(t, u):
    """Which of the parents t and u takes the other's elements: 1 (t), -1 (u), 0 (none), None (not modelled)."""
    if t == u:
        return 1
    a, b = t[0], u[0]
    if a in _ALONE or b in _ALONE:
        return 0
    if a == b and a in "RC":
        return 1 if t[1] <= u[1] else -1  # (reals meet at the lower precision)
    if a == b == "NF" and t[1] == u[1]:
        return 1 if t[3] > u[3] else -1
    if a == b == "NF" and t[2] and u[2]:
        return None  # (two cyclotomic fields meet in a third)
    if a == b == "FF" and _ffwrap(t[1]).p == _ffwrap(u[1]).p:
        return None  # (they meet in a common field, where _ff_norm puts them)
    for p, q, r in ((t, u, 1), (u, t, -1)):
        if q[0] in _TAKES.get(p[0], ()) or p[0] == "Fun" and _fun_takes(p[1], q):
            return r
    return None if (a, b) in _REAL_POLY else 0


def _fun_takes(F, q):
    """Whether the elements of the parent q go into the rational function field F: numbers, polynomials over its ground
    ring, the ground field's elements, a function field over the integers."""
    if q[0] == "Fun":
        if F._char and q[1]._ground is _ZZ:
            raise MagmaError("elements of function fields over the integers and over a finite field in one collection are not supported yet")
        return F._ground is _QQ and q[1]._ground is _ZZ
    if F._char:
        return q[0] == "Z" or q[0] == "FF" and q[1] is F._ground.K
    return q[0] in ("Z", "Q") or q[0] == ("QX" if F._ground is _QQ else "ZX")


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
    if t[0] == "C":
        return _m.ComplexField(t[1])._magma_coerce(x)
    return _elt_into(x, w)


def _scalars(items, toks):
    k0 = next(i for i, t in enumerate(toks) if t is not False)
    w, t = items[k0], toks[k0]
    if all(u is False or u is t or u == t for u in toks):
        return items
    last = t  # (runs of one parent are compared once)
    for k, u in enumerate(toks):
        if u is False or u is last:
            continue
        last = u
        r = _wider(t, u)
        if r is None:
            return items
        if r == 0:
            raise NoUniverse(k)
        if r < 0:
            w, t = items[k], u
    if t and t[0] == "NF" and not t[3] and _Q in toks:
        # (an order's element and a rational meet in its field of fractions)
        w, t = w.parent()._fractions._magma_coerce(w), t[:3] + (1,)
    if t[0] == "C":
        # (at the lowest precision among them, a real number's too)
        t = ("C", min(u[1] for u in toks if u and u[0] in "RC"))
    if t is _Q and all(u is _Z or u is _Q or u is False for u in toks):
        return [_qelt(x) if u is _Z else x for x, u in zip(items, toks)]
    out = []
    for k, x in enumerate(items):
        if toks[k] is not False and toks[k] is not t and toks[k] != t:
            x = _into(x, w, t)
            if x is None or x is _NOCOERCE:
                raise NoUniverse(k)
        out.append(x)
    return out


def _vectors(items):
    """The items, vectors over the integers or the rationals among them, in the one space they have in common: a
    subspace when all are of it, else the full space, as Magma's."""
    w = next(x for x in items if isinstance(x, _m._MVector))
    S = _m._space_of(w)
    for k, x in enumerate(items):
        if x is _UNDEF:
            continue
        if not isinstance(x, _m._MVector) or x._base is not w._base or len(x) != len(w):
            raise NoUniverse(max(k, next(i for i, y in enumerate(items) if y is w)))
        if _m._space_of(x) is not S:
            S = None
    if S is not None:
        return items
    return [x if x is _UNDEF or _m._space_of(x) is None else _m._MVector(x, x._base) for x in items]


def cat_vectors(a, b, ua, ub, pos):
    """a cat b, one of them of vectors (ua and ub say of which spaces: _universe): over their one subspace when both are
    of it, else over the full space, as Magma's."""
    vectors = (_m._MVector, _m._MFFVec)
    spaces = (_m._MVectorSpace, _m._MFFVecSpace, _m._MSubspace)
    sides = [None if w is None else w[1] if w[0] == "struct" else Parent(w[1]) if isinstance(w[1], vectors) else _NOCOERCE for w in (ua, ub)]
    known = [U for U in sides if U is not None]
    full = [U.A if isinstance(U, _m._MSubspace) else U for U in known]
    ring = lambda A: A.F if isinstance(A, _m._MFFVecSpace) else A.base
    if not all(isinstance(A, spaces) for A in full) or type(full[0]) is not type(full[-1]) or full[0].n != full[-1].n:
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    if ring(full[0]) is not ring(full[-1]):
        if isinstance(full[0], _m._MFFVecSpace) and ring(full[0]).p == ring(full[-1]).p:
            raise MagmaError("concatenating vectors over two finite fields is not supported yet", "'cat'", True, pos)
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    items = list(a) + list(b)
    U = known[0] if known[0] is known[-1] else full[0]
    if not isinstance(U, _m._MSubspace):
        items = [x if x is _UNDEF or _m._space_of(x) is None else
                 _m._MVector(x, x._base) if isinstance(x, _m._MVector) else _m._MFFVec(x.F, x.v) for x in items]
    declared = any(getattr(s, "universe", None) is not None for s in (a, b))
    if declared and not isinstance(U, _m._MFFVecSpace):
        _m._vspace_admit(U, len(items), "'cat'")
        return MSeq(items, U)
    t = MSeq(items)
    if U is known[0]:
        t = _m._carry(t, a, b)
    if U.n and all(x is _UNDEF for x in items):
        t._wit = U._magma_coerce(0)  # (none to say it: [H.1][[]] cat [K.1][[]] is over the full space)
    return t


def _part(items):
    """unify for one place of tuples or of sequences: the numbers beside a square matrix are its algebra's too, as they
    are in a literal of such elements themselves."""
    if any(isinstance(x, _smat.Matrix) for x in items) and any(_is_ff(x) for x in items):
        items = _m._matalg().ff_ready(items, NoUniverse)  # (an integer matrix is one over the field)
    out = unify(items)
    if out is not items or not any(isinstance(x, _smat.Matrix) for x in items) or one_parent(items):
        return out
    k = _m._matalg().apart(items)
    if k is not None:
        raise NoUniverse(k)
    try:
        inf = _m._matalg().literal_parent(items, "seq", None)
    except MagmaError as e:
        if "mixture" not in str(e):
            raise
        raise NoUniverse(next(k for k, x in enumerate(items) if x is not _UNDEF and _num(x) != _num(items[0])))
    if inf is not _m._NOINF:
        return _m._matalg().inferred(items, inf)
    if not all(x is _UNDEF or isinstance(x, _smat.Matrix) for x in items):
        raise MagmaError("a collection of matrices and these elements is not supported yet")
    return items


def _tuples(items):
    n = len(next(x for x in items if x is not _UNDEF))
    for k, x in enumerate(items):
        if x is not _UNDEF and len(x) != n:
            raise NoUniverse(k)
    cols, changed = [], False
    for j in range(n):
        c = [x if x is _UNDEF else x[j] for x in items]
        d = _part(c)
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
    if not len(x):
        y = _kept(x)
        return [] if y is None else [y]
    ys = x.items if isinstance(x, MSet) else x
    y = next((y for y in ys if y is not _UNDEF), None)
    return [] if y is None else ys if isinstance(y, (MSeq, MRange, MSet, MTuple)) else [y]


def _kept(x):
    """An element of the universe an empty sequence or set has (from its declaration, or kept when it was emptied), or
    None."""
    u = _m._fixed_universe(x)
    y = None if u is None else 0 if u is _ZZ else _coerce_struct(0, u)
    if u is not None and y is not _NOCOERCE:
        return y
    return getattr(x, "_wit", None) if isinstance(x, MSet) else _m._stands_for(x)


def _typical(items):
    """An element that says as much of the universe of items, which are of one already, as all of them do: the rows
    [], [1] are of one universe, and only the second says which."""
    xs = [x for x in items if x is not _UNDEF]
    if not isinstance(xs[0], (MTuple, MSeq, MRange, MSet)):
        return xs[0]
    if isinstance(xs[0], MTuple):
        return MTuple(_typical(c) for c in zip(*xs))
    ys = [y for x in xs for y in _stands(x) if y is not _UNDEF]
    if not ys:
        return xs[0]
    return MSet([_typical(ys)], xs[0].kind) if isinstance(xs[0], MSet) else MSeq([_typical(ys)])


def _tells(x):
    """Whether the value x says all of its universe by its first elements."""
    while isinstance(x, (MSeq, MRange, MSet)):
        if not len(x):
            return False
        x = x.a if isinstance(x, MRange) else next((y for y in (x.items if isinstance(x, MSet) else x) if y is not _UNDEF), None)
    return all(_tells(y) for y in x) if isinstance(x, MTuple) else x is not None


def telling(s, y, x):
    """y, or where it doesn't say all of its universe a value like the elements of s that says as much as they do.
    (y where x, which is to be made like it, has no elements to be made.)"""
    if _tells(y) or not _tells(x):
        return y
    ys = s.items if isinstance(s, MSet) else s
    # (the last one first, without a pass over ys: of many empty sets with {1}, {2}, ... put after them)
    z = ys[-1] if len(ys) else None
    if z is None or z is _UNDEF or not _tells(z):
        z = next((z for z in ys if z is not _UNDEF and _tells(z)), None)
    return z if z is not None else _typical([y, *ys])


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
    if one_parent(flat):
        return items
    try:
        one = _part(flat)
    except NoUniverse as e:
        raise NoUniverse(owner[e.k])
    if one is flat:
        return items
    w = _typical(one)
    out, made, memo = [], 0, {}
    for x in items:
        if x is _UNDEF or not len(x):
            y = None if x is _UNDEF else _kept(x)
            if y is not None:
                old = [w, y]
                ys = unify(old)[::-1]
                if ys[0] is not y:
                    if isinstance(x, MSet):
                        x = MSet((), x.kind)
                        x._wit = ys[0]
                    else:
                        x = MSeq([], None, ys[0])
                    x._inf = _m._infer_from(ys[:1])
            out.append(x)
            continue
        t = memo.get(id(x))
        if t is None:
            made += x.size() if isinstance(x, MRange) else len(x)
            if made > _m._COLLECT_MAX:
                raise _m._collect_refusal()
            old = [w, *x]  # (w first: of polynomials the first one's ring is taken)
            ys = _part(old)
            if ys is old:
                t = x
            else:
                ys = ys[1:]
                t = MSet(ys, x.kind) if isinstance(x, MSet) else MSeq(ys)
                if isinstance(x, MSet) and x.kind == "multi" and len(t.items) != len(x.items):
                    raise MagmaError("a multiset whose different elements coincide in the universe is not supported yet")
                _m._settle(t)
            memo[id(x)] = t
        out.append(t)
    return out


def filled(items, rep=None):
    """The rows of a sequence of sequences, those that know less of their universe given the row rep's (one that knows
    most), all the way down; a row held many times is made once.  The items as they are when some are no sequences."""
    if rep is None:
        n = -1
        for x in items:
            if x is not _UNDEF:
                if not isinstance(x, (MSeq, MRange)):
                    return items
                if x is not rep and _m._row_depth(x) > n:
                    rep, n = x, _m._row_depth(x)
        if rep is None:
            return items
    n = _m._row_depth(rep)
    memo = {}
    out = []
    for x in items:
        if x is not _UNDEF:
            y = memo.get(id(x))
            if y is None:
                y = memo[id(x)] = _filled(x, rep) if _m._row_depth(x) < n else x
            x = y
        out.append(x)
    return out


def _filled(x, rep):
    e = _ZZ if isinstance(rep, MRange) else rep.universe
    y = None if isinstance(rep, MRange) else _m._stands_for(rep)
    if not len(x):
        t = MSeq([], None if isinstance(rep, MRange) else e, y)
        t._inf = _ZZ if e is _ZZ else getattr(rep, "_inf", None)
        if t._inf is None and y is not None:
            t._inf = _m._infer_from([y])
        return t
    if not isinstance(y, (MSeq, MRange)):
        return x
    return MSeq(filled(x, y), None, y)


def unify(items):
    """The items with their common universe's elements, items itself when they are of one already (or of parents not
    modelled here); NoUniverse at the first with none."""
    toks = [False if x is _UNDEF else token(x) for x in items]
    known = [t for t in toks if t is not False]
    if not known:
        return items
    if ("Lin",) in known:
        return _m._matalg().ff_unify(items, NoUniverse)
    if None in known and any(isinstance(x, _m._MVector) for x in items):
        return _vectors(items)
    if None in known and any(isinstance(x, _m._MCoeffPoly) for x in items):
        return items if one_parent(items) else _coeff_polys(items)
    if None in known and any(isinstance(x, _m.MMap) for x in items):
        first = next(x for x in items if x is not _UNDEF)
        for k, x in enumerate(items):
            if x is not _UNDEF and isinstance(x, _m.MMap) != isinstance(first, _m.MMap):
                raise NoUniverse(k)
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
        if s.kind != "multi" and isinstance(new[-1], _Fraction):
            # (integers made rationals keep their keys, _key: nothing coincides, and nothing is looked up again)
            t.items, t.keys = list(ys), dict(zip(s.keys, ys))
            out.append(t)
            continue
        for x, y in zip(s.items, ys):
            for _ in range(s.keys[s._item_key(x)][1] if s.kind == "multi" else 1):
                t.add(y)
        if s.kind == "multi" and len(t.items) != len(s.items):
            raise MagmaError("a multiset operation where different elements coincide in the universe is not supported yet")
        out.append(t)
    return out[0], out[1], new[len(old) - 1] if extra else None


# ---- lib/_magma.py's slower ways, by the function they serve

def into_universe(items, universe, fail):
    """A collection's items in its declared universe, a ring, a matrix space or another collection (whose elements
    only go in); fail(k) is the error for the item k."""
    if isinstance(universe, (MSet, MSeq, MRange)):
        # ({U | 1, 3} for a set U: its elements only, in U's own universe)
        out = [x if x is _UNDEF else _member_of(universe, x) for x in items]
        for k, y in enumerate(out):
            if y is _NOCOERCE:
                raise fail(k)
        return out
    if isinstance(universe, (_smat.MatrixSpace_, _m._MModSpace)):
        # (a number in a square matrix space is the scalar matrix; a non-square one takes none, WA-014; a matrix is made
        # one over the space's ring, whose units and quotients are other ones: 2 over the integers and the rationals)
        spent, out = [0], []
        for k, x in enumerate(items):
            y = x if x is _UNDEF else _m._matalg().into_space(universe, x) if isinstance(universe, _m._MModSpace) else part_into(universe, x, spent)
            if y is _NOCOERCE:
                raise fail(k)
            out.append(x if y is None else y)
        return out
    if universe is _ZZ or universe is _QQ or isinstance(universe, (_sp.PolynomialRing_, RealField_, _NFField, _MFunRat)):
        # (each item coerced, as Magma's: {Integers() | 1/2} is its error, [P | [1, 2]] is [ 2*x + 1 ])
        out = []
        for k, x in enumerate(items):
            y = x if x is _UNDEF else _ring_into(universe, x)
            if y is _NOCOERCE:
                raise fail(k)
            out.append(y)
        return out
    return items


def ring_into(R, x):
    """x as an element of the ring R, as R!x makes it, or _NOCOERCE; a string or a boolean never goes in, though
    Integers()!"5" would (a refusal of Sagebrush's stays one)."""
    if isinstance(x, (bool, str)):
        return _NOCOERCE
    if R is _ZZ and type(x) is int:
        return x
    if isinstance(R, _MPolyRingZQ) and (_num(x) or isinstance(x, _sp.Polynomial)):
        return _m._into(x, _udesc(R), R)  # (1/2 doesn't go into Z[x])
    if isinstance(R, _NFField) and isinstance(x, (MSeq, MRange)) and (
            size(x) != R.degree() or not all(_num(c) for c in x)):
        return _NOCOERCE  # (a sequence is an element's coefficients, one for each power of the generator)
    if isinstance(R, _MFunRat):
        return fun_elt_into(R, x)
    try:
        y = _coerce(R, x)
        return _qelt(y) if R is _QQ else y
    except MagmaError as e:
        if _m._refuses(e):
            raise
        return _NOCOERCE
    except (TypeError, ValueError):
        return _NOCOERCE


def member_of(S, x):
    """x as the element of the set or sequence S it is (in S's universe), or _NOCOERCE."""
    points = _m._points_space(S)
    if points is not None:  # (a point of S's curve, also when given by coordinates or as another curve's)
        x = points._map_element(x)
        return x if x is not None and _in(x, S) else _NOCOERCE
    w = _universe(S, True)
    u = None if w is None else w[1] if w[0] == "struct" else _ZZ if type(w[1]) is int else _QQ if isinstance(w[1], _Fraction) else None
    numbers = u is _ZZ or u is _QQ
    if numbers:
        # (a residue, a constant polynomial, F!1, [1]: the number it is, as Integers()!x)
        x = ring_into(u, x)
        if x is _NOCOERCE:
            return x
    try:
        if not _in(x, S):
            return _NOCOERCE
    except MagmaError as e:
        if _m._refuses(e):
            raise
        return _NOCOERCE
    if w is None or numbers:
        return x
    y = _coerce_struct(x, u) if u is not None else _elt_into(x, w[1])
    return x if y is None or y is _NOCOERCE else y


def psig(x):
    """What x's parent is, as far as telling that a collection's elements are all of one needs it; None unknown."""
    t = type(x)
    if t is MReal:
        return (t, x.prec)
    if t is _m._MComplex:
        return (t, x.R.prec)
    if t is MTuple:
        s = tuple(psig(y) for y in x)
        return None if None in s else (t, s)
    if t is MRange:
        return (MSeq, ("seq", ("n", _ZZ)))
    if t is MSeq:
        # (a sequence of sequences of numbers too, its universe found once and kept: _usig)
        u = _usig(x)
        v = u
        while v is not None and v[0] == "seq":
            v = v[1]
        return None if v is None or v is _DEEP or v[0] == "o" else (t, u)
    if t is MSet:
        u = getattr(x, "_inf", None)
        return (t, u) if len(x) and x.universe is None and (u is _ZZ or u is _QQ) else None
    if isinstance(x, (_sp.Polynomial, _NFElt)) or _is_ff(x):
        return (t, id(x.parent()))
    if t is _m._MCoeffPoly:
        return (t, id(x.R))
    if isinstance(x, _m._MFFMat):
        return (t, id(x.F), x.nrows(), x.ncols(), x.mod)
    if isinstance(x, _m._MFFVec):
        return (t, id(x.F), len(x.v), id(_m._space_of(x)))
    if t is _m._MVector:
        return (t, id(x._base), len(x), id(_m._space_of(x)))
    if isinstance(x, _smat.Matrix):
        return (t, id(x.base_ring()), x.nrows(), x.ncols())
    if t is _MResElt:
        return (t, x.R.m)
    return (t, id(x.F)) if t is _MFunRatElt else t


def one_parent(items):
    first = None
    for x in items:
        if x is not _UNDEF:
            s = psig(x)
            if s is None or first is not None and s != first:
                return False
            first = s
    return True


def unified(items, kind):
    """The items of a literal or comprehension with no declared universe, in the one Magma finds for them all
    ({1, 1.5} holds two reals, {GF(2)!1, 3} one element), or its error."""
    if one_parent(items):
        return items
    try:
        return unify(items)
    except NoUniverse as e:
        raise MagmaError("No valid universe containing all elements" if kind == "seq" else
                         "Cannot coerce argument %d into the universe" % (e.k + 1), _UNIVERSE_FAIL[kind])


def fun_elt_into(F, x):
    try:
        return _NOCOERCE if isinstance(x, (bool, str, MReal)) else fun_into(F, x)
    except MagmaError as e:
        if "Illegal coercion" not in str(e):
            raise
        return _NOCOERCE


def size(s):
    """len(s), for a range of more than a machine word's elements too."""
    return s.size() if isinstance(s, MRange) else len(s)


def seq_image(f, s):
    """The sequence of the images of s's elements under the map f, over the codomain."""
    at = _m._CALLPOS[-1][0] if _m._CALLPOS else None
    if size(s) > _m._COLLECT_MAX:
        raise _collect_refusal()
    if isinstance(s, MSeq) and any(x is _UNDEF for x in s):
        raise MagmaError("Undefined sequence element", "map application", True, at)
    images = [f._element_image(x) for x in s]
    if images:
        return _seq(images, _image_universe(f.cod, False))
    # (no images: over the codomain itself, a set or sequence too)
    u = f.cod if isinstance(f.cod, _COLLECTIONS) else _image_universe(f.cod, True)
    if u is None:
        raise MagmaError("the image of an empty sequence under a map to this codomain is not supported yet", "map application", True, at)
    return MSeq((), u)


def whole(x):
    """The integer that the element x is, or None."""
    v = real_int(x) if isinstance(x, MReal) else constant(x)
    return int(v) if _num(v) and (not isinstance(v, _Fraction) or v.denominator == 1) else None


_COLLECTIONS = (MSet, MSeq, MRange)
# the rings whose elements token() models
_RINGS = (_IntegerRing, _RationalField, RealField_, _MResRing, _MFinField, _MPolyRingZQ, _MFunRat, _NFField)


def witness(s):
    """An element of the universe of the sequence or set s, for unify, or None where it has none or is not modelled."""
    u = _fixed_universe(s)
    if isinstance(u, _COLLECTIONS):
        return witness(u)  # (a collection as a universe: its elements are of its own)
    if isinstance(u, _RINGS):
        return ring_into(u, 0)
    w = _universe(s)
    return w[1] if w is not None and w[0] == "elt" else None


def _blank(s):
    """Whether s is empty with no universe, as [] and {} are written."""
    return not isinstance(s, MRange) and not len(s) and _universe(s) is None and _provenance(s) == "null"


def _matrix_or_map(items):
    """Whether a matrix over the integers or the rationals, or a map, is among the items, or in their tuples and sequences."""
    todo = list(items)
    while todo:
        x = todo.pop()
        if isinstance(x, (_smat.Matrix, _m.MMap)):
            return True
        if isinstance(x, MTuple):
            todo.extend(x)
        elif isinstance(x, (MSeq, MSet)):
            todo.extend(_stands(x)[:1])
    return False


def cat(a, b, pos):
    """a cat b over the universe the sequences' own meet in, as Magma's: [1, 2] cat [1.5] is three reals, [Integers() |
    1] cat [Rationals() | 1/2] over the rationals, [Integers(6) | ] cat [8] is [ 2 ].  None where one of the universes
    is not modelled."""
    us = [getattr(s, "universe", None) for s in (a, b)]
    if all(isinstance(u, _COLLECTIONS) for u in us) and (
            us[0] is us[1] or type(us[0]) is type(us[1]) and one_parent([witness(u) for u in us]) and _m._cmpeq(*us)):
        # (one set as the universe of both; {0, 1} equals GF(2)'s elements, and is not their universe)
        return MSeq(list(a) + list(b), us[0])
    ws = [witness(s) for s in (a, b) if not _blank(s)]
    if len(ws) == 2 and all(w is not None for w in ws) and _matrix_or_map(ws):
        try:
            _part(ws)
        except NoUniverse:
            raise MagmaError("Incompatible sequences", "'cat'", True, pos)
        except MagmaError:
            pass  # (not decided there: _cat's own rules below)
    if not ws or not modelled(ws) or len({_eq_kind(w) for w in ws}) == 2 and all(
            isinstance(w, MSet) for w in ws):
        return None  # (sets with multisets: _cat's own rule)
    r = None
    if not one_parent(ws):
        # (the fields of each slot first: [[a]] cat [[b^5]] is over the larger)
        r = _ff_norm([a, b] + ws, "a concatenation", "'cat'", pos, "Incompatible sequences")
        if r is not None:
            a, b, *ws = r
            us = [getattr(s, "universe", None) for s in (a, b)]
    old = list(a) + list(b) + ws
    try:
        new = unify(old)
    except NoUniverse:
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    if new is old and r is None and not one_parent(old):
        return None
    w = new.pop()
    if len(ws) == 2:
        new.pop()
    return _in_universe_of(MSeq(new), w, [u for u in us if not isinstance(u, _COLLECTIONS)])


def _in_universe_of(t, w, declared):
    """The collection t, its elements of the parent of w: declared when one of the universes it is made from is, else
    inferred, and kept by w when t is empty."""
    if any(u is not None for u in declared) and token(w)[0] not in _ALONE:
        t.universe = _QQ if isinstance(w, _Fraction) else Parent(w)
    elif _num(w):
        t._inf = _QQ if isinstance(w, _Fraction) else _ZZ
    elif not len(t):
        t._wit = w
    return t


def over(t, w, a, b):
    """The result t of a set operation on a and b, whose elements were put into the universe of w."""
    return _in_universe_of(t, w, [u for u in (a.universe, b.universe) if not isinstance(u, _COLLECTIONS)])


_APART = {"seq": "Incompatible sequences", "set": "Arguments 1 and 2 have incompatible universal sets",
          "mset": "Arguments 1 and 2 have incompatible universes"}


def equal(kind, a, b, op, pos):
    """a eq b, two sequences, sets or multisets, in the universe theirs meet in: {6} eq {GF(5)!1}, {F!1} eq {1}; Magma's
    error when there is none.  None when they are of one universe already, or one's is not modelled."""
    ws = [witness(s) for s in (a, b)]
    if not modelled(ws) or one_parent(ws) or _is_ff(ws[0]) and _is_ff(ws[1]) and not any(
            isinstance(getattr(s, "universe", None), _COLLECTIONS) for s in (a, b)):
        return None
    apart = _APART["mset" if kind == "set" and a.kind == b.kind == "indexed" else kind]
    try:
        unify(ws)
        if size(a) != size(b):
            return False  # (the lengths first, as Magma has it: {1, 6} eq {GF(5)!1} is false)
        xs, ys = (s.items if isinstance(s, MSet) else list(s) for s in (a, b))
        old = xs + ys + ws
        new = unify(old)
        if new is not old or kind == "mset" or _is_ff(ws[0]) and _is_ff(ws[1]):
            # (the fields of each slot too: {<a, 0>} eq {<b^5, E!0>}; with nothing else to convert _cmpeq does it, but for
            # multisets)
            new = _ff_norm(new, "a comparison", "'%s'" % op, pos, apart) or new
    except NoUniverse:
        raise MagmaError(apart, "'%s'" % op, True, pos)
    if new is old and not one_parent(old):
        return None
    xs, ys = new[:len(xs)], new[len(xs):len(xs) + len(ys)]
    if kind == "seq":
        return all(_m._cmpeq(x, y) for x, y in zip(xs, ys))
    return _counts(a, xs) == _counts(b, ys)


def _counts(s, items):
    """The keys of the set or multiset s's items, converted to those given, with how often each is there."""
    out = {}
    for x, y in zip(s.items, items):
        k = _m._key(y)
        out[k] = out.get(k, 0) + s.keys[s._item_key(x)][1] if s.kind == "multi" else 1
    return out


def meet(x, y):
    """Whether the collections (or tuples) x and y can be elements of one set: {[1]} join {[GF(3)!1]}, but not {[1]}
    join {["a"]}."""
    old = [x, y]
    try:
        return unify(old) is not old
    except NoUniverse:
        return False


def cat_rows(items, rows, pos):
    """The rows of a cat of sequences of sequences over their one universe, rows those that stand for each side (an
    emptied one's too), and one of them for the sample."""
    n = len(items)
    try:
        items = _one_rows(items + rows)
    except (_m._UserErrorAt, NoUniverse):
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    return items[:n], items[n]


def _one_rows(items):
    items = _m._nested_universe(items, "sequence")
    return _m._share_universe(items if one_parent(items) else unify(items))


def rows_set_result(t, a, b, wits, op, pos, message, mode):
    """t, the set a op b, one of them an emptied set of sequences, wits the rows kept for the universe of those: over
    the one universe of all the rows, as Magma's.  None where the result has no universe (S meet {}, {} diff S)."""
    if mode == "meet" and (_blank(a) or _blank(b)) or mode == "first" and _blank(a):
        return None
    out = list(t)
    n = len(out)
    rows = out + wits + a.items + b.items
    try:
        if not all(isinstance(x, (MSeq, MRange)) for x in rows):
            raise NoUniverse(0)
        rows = _one_rows(_m._ff_universe(rows, "'%s'" % op))
    except (_m._UserErrorAt, NoUniverse):
        raise MagmaError(message, "'%s'" % op, True, pos)
    if n:
        return MSet(rows[:n], t.kind)
    t._wit = rows[0]
    return t


def ff_set_sides(a, b, op, pos, message):
    """_ff_sets, multisets too."""
    if a.kind == "multi":
        return _ff_norm([a, b], "a set operation", "'%s'" % op, pos, message) or (a, b)
    return _ff_sets(a, b, op, pos, message)


def set_sides(a, b, op, pos, message):
    """The operands of a set operation over one universe, as Magma combines them there: {1} diff {1/2} is over the
    rationals, {1, 4} join {GF(3)!1} is { 1 }; Magma's error `message` when there is none.  Third, an element of that
    universe where it is known (else None): (a, b, A, B, w), a and b after ff_set_sides."""
    a, b = ff_set_sides(a, b, op, pos, message)
    ws = [witness(s) for s in (a, b)]
    lin = any(isinstance(w, _m._FFLIN) for w in ws)
    known = all(w is not None and (lin or token(w) is not None) or _blank(s) for s, w in zip((a, b), ws))
    if op == "meet" and (_blank(a) or _blank(b)) or op == "diff" and _blank(a):
        known = False  # (S meet {} and {} diff S have no universe, as Magma's)
    if ws[0] is not None and ws[1] is not None and _is_ff(ws[0]) and _is_ff(ws[1]):
        # (two fields: _pair_universe, or ff_set_sides above, has it)
        extra, w = [], ws[0] if ws[0].parent() is ws[1].parent() else None
    else:
        extra = [w for w in ws if w is not None and (lin or token(w) is not None)]
        w = extra[-1] if extra else None
    if all(type(x) is int for x in a.items + b.items + extra) or one_parent(a.items + b.items + extra):
        return a, b, a, b, w if known else None
    try:
        A, B, w = sides(a, b, extra)
    except NoUniverse:
        raise MagmaError(message, "'%s'" % op, True, pos)
    except MagmaError as e:
        raise MagmaError(str(e), "'%s'" % op, True, pos)
    return a, b, A, B, w if known else None


def sided(t, w):
    """The empty result t of a set operation, whose universe w (an element of it) stands for."""
    if w is not None and not len(t) and t.universe is None and getattr(t, "_wit", None) is None:
        if _num(w):
            t._inf = _QQ if isinstance(w, _Fraction) else _ZZ
        else:
            t._wit = w
    return t


def real_of(x):
    """The number that the element x is, for a real field."""
    v = constant(x)
    if v is None or isinstance(v, (bool, str)) or not isinstance(v, (int, _Fraction, float, MReal)):
        raise lift_error("FldRe", x)
    return v


def in_reals(x):
    if isinstance(x, _sp.Polynomial):
        return constant(x) is not None
    if isinstance(x, _smat.Matrix):
        return False
    raise MagmaError("Bad argument types", "'in'", True)


def lift_error(R, x):
    """Magma's error for R!x, with what it was given."""
    rhs = _ext_type(x).split("[")[0]
    if isinstance(x, (MSeq, MRange)):
        rhs = "[%s]" % _elt_type(x) if size(x) or getattr(x, "universe", None) is not None else "[]"
    elif isinstance(x, MSet):
        rhs = "{%s}" % _elt_type(x)
    elif isinstance(x, MTuple):
        rhs = "<>"
    return MagmaError("Illegal coercion\nLHS: %s\nRHS: %s" % (R, rhs), "'!'", False)


def real_int(x):
    """The integer the real x is, or None (_range_int's bound on its digits)."""
    m, e = x.m, x.e
    if e < 0:
        return m >> -e if not m or -e < abs(m).bit_length() and not abs(m) & ((1 << -e) - 1) else None
    if m and abs(m).bit_length() + e > 4 * _RANGE_DIGITS:
        raise MagmaError("an integer of more than %d digits from a real is not supported yet" % _RANGE_DIGITS)
    return m << e


def constant(x):
    """The number that a constant polynomial, a rational element of a number field or a constant rational function
    is; None for any other element of those, x itself for anything else."""
    if isinstance(x, _MFunRatElt):
        n, d = x.v.numerator(), x.v.denominator()
        if x.F._char or n.degree() > 0 or d.degree() > 0:
            return None
        c = [_Fraction(v) for v in n.list()]
        return _m_num(c[0] / _Fraction(d.list()[0])) if c else 0
    if isinstance(x, (_sp.Polynomial, _NFElt)):
        return _scalar(x)
    return x


# the elements that can be in Integers(), Rationals() or a real field: a value of another kind is Magma's error there
def ring_element(x):
    return _num(x) or isinstance(x, (MReal, _MResElt, _MFunRatElt, _sp.Polynomial, _NFElt, _smat.Matrix)) or isinstance(x, _m._MComplex) or _is_ff(x)


def _fun_constant_over(x):
    """x, a rational function, has a constant numerator over a denominator that isn't: Magma's error then names no types."""
    if len(x.v._num._c) == 1 and len(x.v._den._c) > 1:
        raise MagmaError("Illegal coercion", "'!'", False)


def integer_of(x):
    """The number that x is, for Integers()!x."""
    if isinstance(x, _MFunRatElt):
        _fun_constant_over(x)
        c = _m._fun_constant(x)
        if c is not None:
            return int(c)
    if isinstance(x, MReal):
        v = real_int(x)
    elif isinstance(x, (MSeq, MRange)) and size(x) == 1 and x[0] is not _UNDEF:
        return _ZZ(x[0])  # (Integers()![5] is 5)
    else:
        v = constant(x)
    if v is None or isinstance(v, (MSeq, MRange, MSet, MTuple, _smat.Matrix)):
        raise lift_error("RngInt", x)
    return v


def in_zq(x, integers):
    """x in Integers(), else x in Rationals(), as Magma's."""
    r = _zq_value(x, integers)
    if r is None:
        raise MagmaError("Bad argument types", "'in'", True)
    return r


def _zq_value(x, integers):
    """Whether x is in the integers, else in the rationals, or None where Magma has no such membership ("Bad argument
    types"): x's value decides, whatever ring it is in, a constant polynomial of Q[x] or a residue; but only rings that
    Q contains or that contain Q compare with it, and no real is one of its elements (checked against Magma 2.18-5)."""
    if _int(x):
        return True
    if isinstance(x, _Fraction):
        return not integers or x.denominator == 1
    if isinstance(x, MReal):
        return integers and (x.e >= 0 or real_int(x) is not None)
    if _m._zq_poly(x):
        if not integers and x._ring._base is _sp.ZZ:
            return None
        return x.degree() < 1 and (x.is_zero() or _zq_value(x._c[0], integers))
    if isinstance(x, _MFFPoly) or _is_ff(x) or isinstance(x, _MResElt):
        if not integers:
            return None
        if isinstance(x, _MFFPoly):
            return x.p.degree() < 1 and (not x.p._c or _zq_value(x.p._c[0], True))
        return isinstance(x, _MResElt) or _m._ffsub.prime_value(x) is not None
    if isinstance(x, _m._MMPoly):
        if not integers and x.R.base is not _QQ:
            return None
        return x.p.is_constant() and _zq_value(x.p.constant_coefficient(), integers)
    if isinstance(x, _m._MNFElt):
        c = x.list()
        return not any(c[1:]) and _zq_value(c[0], integers)
    if isinstance(x, (_MFunRatElt, _m._sfrac.FractionFieldElement)):
        # (a FractionFieldElement: a quotient of two polynomials over Z or Q)
        v, ground = (x.v, x.F._ground) if isinstance(x, _MFunRatElt) else (x, _QQ)
        if ground is not _ZZ and ground is not _QQ and not integers:
            return None
        n, d = v.numerator(), v.denominator()
        if not v:
            return True
        if n.degree() > 0 or d.degree() > 0:
            return False
        return True if isinstance(ground, _MFinField) else _zq_value(_Fraction(n.leading_coefficient()) / _Fraction(d.leading_coefficient()), integers)
    if isinstance(x, (_smat.Matrix, _m._MFFMat)):
        return False
    return None


def rational_of(x):
    """Rationals()!x."""
    if isinstance(x, (MSeq, MRange)):
        # Q ! [n, d] is n/d (Magma's words for the rest), Q ! [n] is n
        rhs = "[%s]" % _elt_type(x)
        v = [x.a, x.b] if isinstance(x, MRange) and size(x) == 2 else list(x) if size(x) <= 2 else ()
        if len(v) == 1 and v[0] is not _UNDEF:
            return _QQ(v[0])
        if len(v) != 2:
            raise MagmaError("Sequence must have length 2 to lift into this field\nLHS: FldRat\nRHS: %s" % rhs, "'!'", False)
        try:
            v = [c if _int(c) else _ZZ(c) if ring_element(c) else None for c in v]
        except MagmaError:
            v = [None, None]
        if None in v:
            raise MagmaError("Should be a sequence of integers\nLHS: FldRat\nRHS: %s" % rhs, "'!'", False)
        if v[1] == 0:
            raise MagmaError("Division by zero\nLHS: FldRat\nRHS: %s" % rhs, "'!'", False)
        return _qelt(_Fraction(v[0], v[1]))
    if isinstance(x, _MFunRatElt):
        _fun_constant_over(x)
        if _m._fun_constant(x) is not None:
            raise MagmaError("Illegal coercion", "'!'", False)
    v = constant(x)
    if v is None or isinstance(v, (MReal, _MResElt, MSet, MTuple)) or _is_ff(v):
        raise lift_error("FldRat", x)
    try:
        return _sa._q(_Fraction(v))
    except (TypeError, ValueError):
        raise MagmaError("coercion of a %s into the rationals is not supported yet" % _type_of(x), "'!'", False)


def residue_of(x, R):
    """R!x for an element x of a finite field."""
    W = _ffwrap(x.parent())
    if W.n == 1 and W.p == R.m:
        return _MResElt(int(x), R)  # (GF(m)'s element for a prime m, as Magma's; no other field's)
    raise MagmaError("Illegal coercion\nLHS: RngIntRes\nRHS: FldFinElt", "'!'", True)


def in_functions(x, F):
    """x in F, a rational function field."""
    if isinstance(x, _MFunRatElt):
        # (the field over the integers is the one over the rationals to Magma's `in`, either way)
        if x.F._char != F._char:
            raise MagmaError("Arguments have no covering structure", "'in'", True)
        return True
    if _int(x) or not F._char and (isinstance(x, _Fraction) or isinstance(x, _sp.Polynomial) and F._accepts(x)):
        return True
    if F._char and _is_ff(x) and _ffwrap(x.parent()).n == 1 and _ffwrap(x.parent()).p == F._char:
        return True
    if isinstance(x, _MFFPoly) and x.R.F is F._ground:
        return True
    if F._char and (_is_ff(x) or isinstance(x, _MFFPoly)):
        raise MagmaError("membership of this element in a rational function field is not supported yet", "'in'", True)
    raise MagmaError("Bad argument types", "'in'", True)


def is_polynomial(x, P, op, pos):
    """Whether the rational function x is a polynomial of P, F!1 or t; Magma's error for a field over another ring than
    P's (t in PolynomialRing(Integers()) for t over the rationals, or the other way round)."""
    if (x.F._ground is _QQ) != (P._base is _sp.QQ):
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    d = x.F._parts(x.v)[1]
    return d == 1 or P._base is _sp.QQ and d.degree() == 0


def universe_of(x, s):
    """The universe of the collection s, x one of its elements, where x's parent says it; else None."""
    if one_parent([x]) and one_parent(s):
        # (the elements are of one universe since the collection was made: _unified)
        if isinstance(x, (MReal, _MResElt, _MFunRatElt, _NFElt)) or isinstance(x, _m._MComplex) or _is_ff(x) or isinstance(x, _sp.Polynomial) and isinstance(x.parent(), _MPolyRingZQ):
            return Parent(x)
        if isinstance(x, MTuple) and all(ring_element(y) for y in x):
            return _MPairUniverse(tuple(Parent(y) for y in x))
    return None


def in_product(x, P):
    """Whether the tuple x is in the product: each part by value; Magma's error where a part's parent and the
    factor have none in common (1/2 beside GF(7), a tuple of another length)."""
    if not isinstance(x, MTuple):
        raise MagmaError("Bad argument types", "'in'", True)
    apart = MagmaError("Arguments have no covering structure", "'in'", True)
    if len(x) != len(P.rings):
        raise apart
    # (a module of matrices takes the algebra's of its shape by value, but no scalar)
    plain = lambda S: _smat.MatrixSpace(S.base, S.n, S.n) if isinstance(S, _m._MModSpace) else S
    inside, budget = True, [_m._ffsub.WORK]
    for R, v in zip(P.rings, x):
        one = _MPairUniverse((R,))
        if isinstance(R, _m._MModSpace) and not isinstance(v, _smat.Matrix) or isinstance(v, _m._MModMat) and not isinstance(R, _m._MATRIX_SPACES):
            raise apart
        if ring_element(v) or isinstance(v, _MFFPoly):
            try:
                common = _m._product_ring(plain(R), plain(Parent(v)), None)
            except MagmaError:
                common = None  # (finite fields of two characteristics)
            if common is None:
                raise apart
            inside = one.coerce(MTuple((v,)), budget) is not _NOCOERCE and inside
        elif one.coerce(MTuple((v,)), budget) is _NOCOERCE:
            raise apart
    return inside


def tuple_component(old, val, pos):
    """val as the component of a tuple it replaces: in the structure of the one there (t[1] := 3 in <1/2, 1> is a
    rational, 1/2 doesn't go into <1, 2>), as Magma's, whose tuple keeps its product."""
    refuse = lambda: MagmaError("New component not in cartesian product", ":=", False, pos)
    if _m._struct_cat(old) is not None and _m._struct_cat(val) != _m._struct_cat(old):
        raise refuse()
    if fills_null(old, val):
        raise refuse()
    if isinstance(old, _m.MMap) and isinstance(val, _m.MMap):
        if val is not old and not (_m._cmpeq(val.dom, old.dom) and _m._cmpeq(val.cod, old.cod)):
            raise refuse()
        return val
    if isinstance(val, MRange) and (isinstance(old, MRange) or isinstance(old, MSeq) and _fixed_universe(old) is _ZZ):
        return val  # (a range stays one)
    try:
        return _m._fact_like(old, _m._like(old, val, refuse))
    except MagmaError as e:
        # (of a structure not modelled: a value of the same type as it is)
        if "not supported yet" in str(e) and type(old) is type(val) and not isinstance(val, (MSeq, MSet, MTuple, _m._MVector, _smat.Matrix)):
            R, S = (getattr(x, "R", None) for x in (old, val))
            if R is S or R is None or S is None:
                return val
            # (of two rings: never one's element in the other's place)
            if isinstance(old, _m._MMPoly) and (R.n != S.n or getattr(R.base, "p", 0) != getattr(S.base, "p", 0)):
                raise refuse()
        raise


def fills_null(old, val, depth=0):
    """Whether val has elements where old has a null sequence or set (no elements, no universe), which takes none in a
    tuple: <[], 1>, <[[]], 1>, <<[], 1>, 2>."""
    if isinstance(old, MTuple):
        return (isinstance(val, MTuple) and len(val) == len(old) and depth <= _m._LIKE_DEPTH_MAX
                and any(fills_null(p, q, depth + 1) for p, q in zip(old, val)))
    if not isinstance(old, (MSeq, MSet)) or not isinstance(val, (MSeq, MRange, MSet)) or _fixed_universe(old) is not None:
        return False
    if not len(old):
        return getattr(old, "sample", None) is None and size(val) > 0
    if not isinstance(old, MSeq) or not isinstance(val, MSeq) or depth > _m._LIKE_DEPTH_MAX:
        return False
    # (the rows have one universe: null only when every one is)
    null = MSeq([])
    return all(fills_null(p, MSeq([0])) for p in old if p is not _UNDEF) and any(fills_null(null, q) for q in val)


def admit_product(P, val, spent):
    """Bound the matrices that scalars become in tuples put in a sequence over the product P."""
    for i, R in enumerate(P.rings):
        if isinstance(R, (_smat.MatrixSpace_, _m._MFFMatSpace)):
            _, m, n = _m._matrix_space_data(R)
            spent[0] += m * n * sum(1 for x in val if isinstance(x, MTuple) and len(x) == len(P.rings)
                                    and not isinstance(x[i], (_smat.Matrix, _m._MFFMat)))
            _m._admit_matrix_lifts(spent[0], 1, 1)


def mapped_set(x, f):
    """The set x with f(y) for each element y, in a multiset as often as y."""
    out = MSet(kind=x.kind)
    for y in x.items:
        z = f(y)
        out.add(z)
        if x.kind == "multi":
            out.keys[out._item_key(z)][1] += x.keys[x._item_key(y)][1] - 1
    return out


class Elsewhere(Exception):
    """The value looked up is in no collection of this kind, though the two have a universe in common."""


def number_places(x, w, seen=None):
    """x, a tuple, sequence or set to be looked up among ones like w: each number in it that stands where w has an element
    of a finite field or a residue ring, or a square matrix, is taken into that one's ring (3 beside GF(2)!1 is 1, and 1
    beside a matrix the identity).  A residue or a finite field's element beside a number or another residue is taken as
    it is alone (residue_like).  Elsewhere for 1/2 beside an integral matrix and for a matrix beside a number;
    NoUniverse for 1/5 beside an element of GF(5), for a string or a truth value beside any of them, and for a residue
    or a finite field's element beside a real number, a tuple or a collection.

    rewritten from public sources: Magma 2.18's printed answers (test/magma/universe-parents.ts).
    """
    if _residue(x) and isinstance(w, _NOT_NUMBERS) or _residue(w) and isinstance(x, (MReal, MSet, MTuple)):
        raise NoUniverse(0)
    seen = {} if seen is None else seen  # (ring_witness's)
    if isinstance(w, MTuple):
        if not isinstance(x, MTuple) or len(x) != len(w):
            return x  # (not of w's kind: for the comparison that follows)
        placed = [number_places(*pair, seen) for pair in zip(x, w)]
        return MTuple(placed) if any(p is not c for p, c in zip(placed, x)) else x
    if isinstance(w, (MSeq, MRange, MSet)):
        # An indexed set isn't taken into an enumerated one's ring: {@6@} in {{GF(5)|1}} is false, {6} in {{@GF(5)|1@}} true.
        alike = isinstance(x, MSet) and (x.kind, w.kind) in _MEET if isinstance(w, MSet) else isinstance(x, (MSeq, MRange))
        inner, own = (ring_witness(w, seen), ring_witness(x, seen)) if alike else (None, None)
        if isinstance(getattr(w, "universe", None), _m._MCoeffPolyRing) and alike:
            inner = coeff_poly_into(w.universe, 0)
        if inner is None or not _m._takes_numbers(inner) and not isinstance(own, _smat.Matrix) and not has_residue(own, seen) and not (
                _m._MCoeffPoly and (_m._coeff_poly_in(inner) or _m._coeff_poly_in(own))):
            return x
        if isinstance(x, MSet):
            return mapped_set(x, lambda c: number_places(c, inner, seen))
        placed = [c if c is _UNDEF else number_places(c, inner, seen) for c in x]
        return MSeq(placed) if any(p is not c for p, c in zip(placed, x)) else x
    if _m._MCoeffPoly and isinstance(x, _m._MCoeffPoly) and (_num(w) or isinstance(w, _sp.Polynomial) or isinstance(w, _NFElt) and w.parent() is x.R.base):
        y = coeff_poly_out(x, w)
        if y is _NOCOERCE:
            raise Elsewhere
        return y
    if _m._MCoeffPoly and isinstance(w, _m._MCoeffPoly) and not isinstance(x, (MTuple, MSeq, MRange, MSet)):
        y = coeff_poly_into(w.R, x)
        if y is _NOCOERCE:
            raise NoUniverse(0)
        return y
    if residue_beside(x, w):
        return residue_like(x, w)
    if _num(w):
        if isinstance(x, _smat.Matrix):
            raise Elsewhere
        return x
    if not isinstance(x, (bool, str)) and not _num(x) or not _m._takes_numbers(w):
        return x
    if isinstance(x, (bool, str)):
        raise NoUniverse(0)
    y = part_into(Parent(w), x) if isinstance(w, _smat.Matrix) else _elt_into(x, w)
    if y is _NOCOERCE:
        raise Elsewhere if isinstance(w, _smat.Matrix) else NoUniverse(0)
    return y


_MEET = {("set", "set"), ("indexed", "indexed"), ("multi", "multi"), ("set", "indexed")}  # (kinds of x and w)
_NOT_NUMBERS = (MReal, bool, str, MTuple, MSeq, MRange, MSet)


def ring_witness(s, seen=None):
    """An element of the collection s, also when it was made over a finite field, a residue ring or the numbers. Where it
    is or holds an empty collection, a later element's is taken for that one: {3} for {{}, {3}}. seen: the collections
    looked at before, by id, so that each is walked once."""
    return _looked(s, {} if seen is None else seen, _m._NEST_MAX)[1]


def _looked(s, seen, depth):
    """(s, its ring_witness, whether that is or holds an empty collection, or there is none)"""
    if id(s) not in seen:
        y = first = first_witness(s)
        empty = not len(s) or _hollow(y, seen, depth)
        if empty and len(s):
            for z in s.items if isinstance(s, MSet) else s:
                if z is not first:
                    y, empty = _unhollowed(y, z, seen, depth)
                    if not empty:
                        break
        seen[id(s)] = s, y, empty
    return seen[id(s)]


def _hollow(y, seen, depth):
    """Whether y is or holds an empty collection, as far as its ring_witness tells, and no deeper than depth."""
    if isinstance(y, MTuple):
        return depth > 0 and any([_hollow(c, seen, depth - 1) for c in y])
    return isinstance(y, (MSeq, MSet)) and depth > 0 and _looked(y, seen, depth - 1)[2]


def _unhollowed(y, z, seen, depth):
    """y with its empty collections replaced by those that z, an element of the same universe, has in their places, and
    whether empty ones are left."""
    if isinstance(y, MTuple) and isinstance(z, MTuple) and len(y) == len(z) and depth > 0:
        pairs = [_unhollowed(*pair, seen, depth - 1) for pair in zip(y, z)]
        return MTuple([c for c, _ in pairs]), any(empty for _, empty in pairs)
    if not _hollow(y, seen, depth):
        return y, False
    if isinstance(z, (MSeq, MRange, MSet)) and len(z):
        empty = _hollow(z, seen, depth)
        if not empty or isinstance(y, (MSeq, MSet)) and not len(y):
            return z, empty
    return y, True


def first_witness(s):
    y = _m._witness_elt(s)
    if y is None and len(s):
        U = _m._fixed_universe(s)
        if U in (_ZZ, _QQ) or isinstance(U, (_MFinField, _MResRing)):
            y = next((x for x in (s.items if isinstance(s, MSet) else s) if x is not _UNDEF), None)
    return y


def has_residue(x, seen=None):
    """Whether x is, or a tuple or collection x holds, a residue or an element of a finite field."""
    seen = {} if seen is None else seen
    if isinstance(x, MTuple):
        return any([has_residue(c, seen) for c in x])
    if isinstance(x, (MSeq, MRange, MSet)):
        return has_residue(ring_witness(x, seen), seen)
    return _residue(x)


def _residue(x):
    return isinstance(x, _MResElt) or _m._is_ff(x)


def residue_beside(x, w):
    """Whether x is a residue beside another residue, a finite field's element or a number w, or such an element beside a
    residue or a number."""
    number = type(w) is int or isinstance(w, _Fraction) or isinstance(w, _MResElt)
    return isinstance(x, _MResElt) and (number or _m._is_ff(w)) or number and _m._is_ff(x)


def residue_like(x, w):
    """x, as residue_beside has it, looked up among those like w (checked against Magma 2.18): among integers the integer
    it lifts to; a residue mod m in a field of characteristic p dividing m, or mod n where one of m and n divides the
    other, by that integer; an element of GF(p) among the residues mod p.  Elsewhere for one that isn't there,
    NoUniverse when the two have no common universe."""
    if type(w) is int:
        try:
            return _ZZ(x)
        except MagmaError:
            raise Elsewhere
    if isinstance(x, _MResElt):
        if isinstance(w, _MResElt):
            if x.R.m % w.R.m == 0 or w.R.m % x.R.m == 0:
                return x if x.R == w.R else _MResElt(x.v, w.R)
        elif _m._is_ff(w):
            U = _m._ffwrap(w.parent())
            if x.R.m % U.p == 0:
                return _m._ff_into(U, x.v)
    elif isinstance(w, _MResElt):
        U = _m._ffwrap(x.parent())
        if U.n == 1 and U.p == w.R.m:
            return _MResElt(_ZZ(x), w.R)
    raise NoUniverse(0)


def part_into(R, x, spent=None):
    """x coerced into the structure R, by value: a constant polynomial is its number in a ring of numbers, a matrix
    goes into the space of its shape, a scalar into an algebra of matrices (whose entries spent counts) but into no
    module.  _NOCOERCE where it can't, None where R's elements are not known."""
    if isinstance(R, _m._MATRIX_SPACES):
        base, m, n = _m._matrix_space_data(R)
        if not isinstance(x, (_smat.Matrix, _m._MFFMat)):
            if isinstance(R, _m._MModSpace) or m != n:
                return _NOCOERCE
            x = _m._rational(x)
            if spent is not None:
                spent[0] += m * n
                _m._admit_matrix_lifts(spent[0], 1, 1)
        try:
            return _m._matrix_coerce(R, x)
        except MagmaError as e:
            if _m._refuses(e):
                raise
            return _NOCOERCE
    if R is _ZZ and isinstance(x, _MResElt):
        return _ZZ(x)
    if _m._is_poly(x) and (R is _ZZ or R is _QQ or isinstance(R, (_MFinField, RealField_, _MResRing))):
        if isinstance(x, _sp.Polynomial):
            x = _scalar(x)
        elif isinstance(x, _MFFPoly):
            x = None if x.p.degree() > 0 else x.p[0]
        else:
            x = x.p.constant_coefficient() if x.p.is_constant() else None
        if x is None:
            return _NOCOERCE
    return _coerce_struct(x, R)


class Undecided(MagmaError):
    """An element of another field that Magma puts into a cyclotomic field, where Sagebrush doesn't know which one it is."""


def _coefficients_into(K, cs):
    """The coefficients cs, elements of another number field, in the number field K, as K!c: rational ones, those of a
    cyclotomic field in K; None where one isn't in K."""
    out = []
    for c in cs:
        c = _m._rational(c)
        if not _num(c) and isinstance(K, _m._MCycField):
            F = Parent(c)
            if _m._cyc_elt(c):
                y = _m._cyc_embed(c, K)
                if y is None:
                    raise Undecided("an element of this cyclotomic field in another one is not supported yet")
                c = y
            elif not F._quadratic or K._cyclotomic_order % _discriminant(F):
                return None  # (Q(sqrt(d)) is in the field of the n-th roots of unity when its discriminant divides n)
            else:
                raise Undecided("a quadratic field's element in a cyclotomic field is not supported yet")
        out.append(c)
    return out


def _discriminant(F):
    """The absolute value of the discriminant of the quadratic field F."""
    return abs(int(F.discriminant()))


def coeff_poly_into(R, x):
    """x in the ring R of polynomials over a number field or a polynomial ring: its own elements, its coefficients',
    and the polynomials over a number field, the integers or the rationals by their coefficients.  Undecided where it goes
    into a cyclotomic field's in a way not known here."""
    if isinstance(x, _m._MCoeffPoly) and x.R is R:
        return x
    field = isinstance(R.base, _NFField)
    if isinstance(x, _m._MCoeffPoly) and (x.R.base is R.base or field and isinstance(x.R.base, _NFField)):
        cs = x.cs if x.R.base is R.base else _coefficients_into(R.base, x.cs)
    elif field and isinstance(x, _sp.Polynomial):
        cs = list(x)
    elif field and isinstance(x, _NFElt) and Parent(x) is not R.base:
        cs = _coefficients_into(R.base, [x])
    elif isinstance(x, (bool, str)) or field and (isinstance(x, (MReal, _MResElt, _MFFPoly)) or _is_ff(x)):
        return _NOCOERCE
    elif _num(x) or isinstance(x, (_NFElt, _sp.Polynomial, _MFFPoly)) and Parent(x) is R.base:
        cs = [x]
    else:
        raise MagmaError("putting this among polynomials of another ring is not supported yet")
    if cs is None:
        return _NOCOERCE
    try:
        return R._magma_coerce(MSeq(cs))
    except MagmaError as e:
        if _m._refuses(e):
            raise
        return _NOCOERCE


def coeff_lift(R, x):
    """x as an element of a collection of polynomials in R, for Append and the like: a sequence is one's coefficients."""
    if isinstance(x, (MSeq, MRange)):
        try:
            return R._magma_coerce(x)
        except MagmaError as e:
            if _m._refuses(e):
                raise
            return _NOCOERCE
    return _NOCOERCE if isinstance(x, (MSet, MTuple, _smat.Matrix)) else coeff_poly_into(R, x)


def none_equal(x, s, e):
    """x in s, a sequence or a set, where x couldn't be put in s's universe for the error e: False when x is Undecided
    but equals no element of s whichever of the possible ones it is; else e."""
    if isinstance(e, Undecided) and all(v is _UNDEF or _alike(x, v) is False for v in s):
        return False
    raise e


def _alike(x, v):
    """False when x equals v in no way of putting their number fields into one; True when they are the same; else None."""
    if isinstance(x, (MTuple, MSeq, MRange)) and isinstance(v, (MTuple, MSeq, MRange)):
        if len(x) != len(v):
            return False
        rs = [None if _UNDEF in (a, b) else _alike(a, b) for a, b in zip(x, v)]
        return False if False in rs else None if None in rs else True
    if isinstance(x, (MTuple, MSeq, MRange, MSet)) or isinstance(v, (MTuple, MSeq, MRange, MSet)):
        return None
    cs = [list(y.cs) if isinstance(y, _m._MCoeffPoly) else list(y) if isinstance(y, _sp.Polynomial) else [y] if y else [] for y in (x, v)]
    if not all(_num(c) or isinstance(c, _NFElt) for c in cs[0] + cs[1]):
        return True if _m._cmpeq(x, v) else False if type(x) is type(v) else None
    if len(cs[0]) != len(cs[1]):
        return False
    rs = [_alike_numbers(_m._rational(a), _m._rational(b)) for a, b in zip(*cs)]
    return False if False in rs else None if None in rs else True


def _alike_numbers(a, b):
    """_alike for two numbers or number field elements, a rational one given as a number."""
    if _num(a) or _num(b):
        return _num(a) and _num(b) and a == b
    if Parent(a) is Parent(b):
        return a == b
    if Parent(b)._quadratic:
        a, b = b, a
    if not Parent(a)._quadratic or not _m._cyc_elt(b):
        return None
    # (a is p + q*g for the field's generator g, whose square is rational: b is one of the two when (b - p)^2 = (q*g)^2)
    F, p = Parent(a), list(a._c)[0]
    if F._f[1]:
        return None
    square = _m._rational((a - F(p)) ** 2)
    return None if _m._rational((b - Parent(b)(p)) ** 2) == square else False


def coeff_poly_out(x, w):
    """x, a polynomial over a number field or a polynomial ring, as the element that it equals of w's parent, a ring of
    numbers, its own coefficients' field or a ring of polynomials over the rationals or the integers; else _NOCOERCE."""
    if not isinstance(x.R.base, _NFField):
        return x
    cs = list(x.cs) if isinstance(w, _NFElt) else [_m._rational(c) for c in x.cs]
    if isinstance(w, _NFElt):
        return _NOCOERCE if len(cs) > 1 else cs[0] if cs else Parent(w)(0)
    if not all(_num(c) for c in cs):
        return _NOCOERCE
    if not isinstance(w, _sp.Polynomial):
        return _NOCOERCE if len(cs) > 1 else cs[0] if cs else 0
    try:
        return _coerce(Parent(w), MSeq(cs))
    except MagmaError:
        return _NOCOERCE  # (1/2 among polynomials over the integers)


def coeff_cat(a, b, pos):
    """a cat b, two sequences with polynomials over a number field or a polynomial ring in one of them."""
    ws = [coeff_poly_into(s.universe, 0) for s in (a, b) if isinstance(getattr(s, "universe", None), _m._MCoeffPolyRing)]
    ws += [_kept(s) for s in (a, b) if not len(s) and _kept(s) is not None]
    try:
        out = unify([*ws, *a, *b])
    except NoUniverse:
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    c = out[0]
    t = MSeq(filled(out[len(ws):]), c.R if isinstance(c, _m._MCoeffPoly) else None, c)  # (an empty row knows the ring too)
    _m._settle(t)
    return t


def _coeff_polys(items):
    """The items, polynomials over a number field or a polynomial ring among them, in the ring of the first of those.
    Polynomials over two number fields have no universe where the fields' elements have none (Magma 2.18-5), though
    each goes into the other's declared ring by its coefficients."""
    c = next(x for x in items if isinstance(x, _m._MCoeffPoly))
    out = []
    for k, x in enumerate(items):
        F = x.R.base if isinstance(x, _m._MCoeffPoly) else Parent(x) if isinstance(x, _NFElt) else None
        if F is not c.R.base and isinstance(F, _NFField) and isinstance(c.R.base, _NFField):
            try:
                unify([_coerce(c.R.base, 0), _coerce(F, 0)])
            except NoUniverse:
                raise NoUniverse(k)
            raise MagmaError("a collection of polynomials over these two fields is not supported yet")
        y = x if x is _UNDEF else coeff_poly_into(c.R, x)
        if y is _NOCOERCE:
            raise NoUniverse(k)
        out.append(y)
    return out


def element_like(c, x, spent):
    """x as an element of the parent of c, which is no collection: _NOCOERCE where it can't, None where not known."""
    if isinstance(c, _smat.Matrix) and (c.base_ring() is _sa.ZZ or c.base_ring() is _sa.QQ):
        if type(x) is int and not x and (isinstance(c, _m._MModMat) or not c.is_square()):
            return c * 0  # (0 alone of the numbers goes into a module of matrices)
        R = (_m.Parent(c) if isinstance(c, _m._MModMat)
             else _smat.MatrixSpace(c.base_ring(), c.nrows(), c.ncols()))
        return part_into(R, x, spent)
    if isinstance(c, _m._MFFMat) and c.is_algebra() and not isinstance(x, (_smat.Matrix, _m._MFFMat)):
        spent[0] += c.nrows() ** 2
        _m._admit_matrix_lifts(spent[0], 1, 1)
    elif isinstance(c, (_m._MVector, _m._MFFVec)):
        return _m._space_takes(Parent(c), x)  # (a subspace's vector: into the subspace)
    elif isinstance(c, _m._MPerm):
        return _coerce_struct(x, c.G)
    elif (_m._is_poly(x) or isinstance(x, _MResElt)) and (_num(c) or isinstance(c, (MReal, _MResElt)) or _is_ff(c)):
        return part_into(Parent(c), x)
    return _elt_into(x, c)


def modules_equal(a, b, op, pos):
    """a eq b, one of them a module of square matrices."""
    # (a module of matrices, never the algebra of the same matrices; one of another shape or ring is Magma's error)
    shape = lambda x: _m._matrix_space_data(x) if isinstance(x, _m._MModSpace) or isinstance(x, _smat.MatrixSpace_) and x.nrows() != x.ncols() else None
    p, q = shape(a), shape(b)
    if p is None or q is None:
        raise _m._bad_types(op, (a, b), pos)
    if p == q and getattr(a, "_magma_ring", None) == getattr(b, "_magma_ring", None):
        return True
    names = tuple("ModMatFld" if x[0] is _sa.QQ else "ModMatRng" for x in (p, q))
    raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % names, "'%s'" % op, True, pos)


def _elements_of(s):
    """What the sequence or set s says its elements are, as _desc of one of them; None where that isn't known."""
    w = _m._universe(s)
    if w is None:
        return None
    if w[0] == "elt":
        return _m._desc(w[1])
    return _m._udesc(w[1])


def same_slots(x, y):
    """Whether x and y are of one structure, as cmpeq asks of the parts of two tuples: False only where the two are
    known to differ (a sequence or a set by one element's structure)."""
    if isinstance(x, _m.MTuple) and isinstance(y, _m.MTuple):
        return len(x) == len(y) and _m._nested(x, lambda: all(same_slots(a, b) for a, b in zip(x, y)))
    if isinstance(x, _COLLECTIONS) and isinstance(y, _COLLECTIONS):
        if isinstance(x, _m.MSet) != isinstance(y, _m.MSet) or getattr(x, "kind", None) != getattr(y, "kind", None):
            return False
        u, w = _elements_of(x), _elements_of(y)
        if u is not None and w is not None and u != w:
            return False  # (a declared universe is the structure, whatever the elements' values: [Rationals()|1])
        a, b = _m._witness_elt(x), _m._witness_elt(y)
        return a is None or b is None or _m._nested(x, same_slots, a, b)
    if _m._is_ff(x) or _m._is_ff(y):
        return _m._is_ff(x) and _m._is_ff(y) and _m._ffwrap(x.parent()) is _m._ffwrap(y.parent())
    if isinstance(x, _m._MResElt) or isinstance(y, _m._MResElt):
        return type(x) is type(y) and x.parent() == y.parent()
    if isinstance(x, _m._MFFMat) or isinstance(y, _m._MFFMat):
        return type(x) is type(y) and x.F is y.F and (not isinstance(x, _m._MFFMat) or x.is_algebra() == y.is_algebra())
    if isinstance(x, _m._smat.Matrix) and isinstance(y, _m._smat.Matrix) and isinstance(x, _m._MModMat) != isinstance(y, _m._MModMat):
        return False  # (of a module and of the algebra)
    if isinstance(x, _m.MReal) and isinstance(y, _m.MReal):
        return x.prec == y.prec
    d, e = _m._desc(x), _m._desc(y)
    return d is None or e is None or d == e


def number_apart(x, s):
    """Whether x is in no collection with the universe of s, a sequence or set, since a real or complex number of x has no
    place in it, as Magma 2.18-5 has it: 1.0 is in {1} and not in {1/1}, a complex 1 in neither."""
    return _no_place(x, lambda: _slot([s]))


def _as_element(v):
    """An element v of a collection for _slot: a ring that is itself the element, [Rationals()], isn't the elements' ring."""
    return _HELD_RING if v is _ZZ or v is _QQ or isinstance(v, (RealField_, _m._MComplexField, _MPolyRingZQ)) else v


_HELD_RING = object()


def _slot(ss):
    """The elements of the collections ss, or the declared universe of one."""
    for s in ss:
        u = _ZZ if isinstance(s, MRange) else getattr(s, "universe", None)
        inf = getattr(s, "_inf", None)
        if u is not None and not isinstance(u, (MSeq, MSet)):
            yield u
        elif inf is _ZZ or inf is _QQ:
            yield inf  # (the ring its numbers were found to be of when it was made)
        else:
            vs = s.items if isinstance(s, MSet) else s
            kinds = set(map(type, vs))
            if kinds and kinds <= {int, _Fraction}:
                yield _QQ if _Fraction in kinds else _ZZ  # (numbers alone: their ring is enough)
            else:
                yield from (_as_element(v) for v in vs if v is not _UNDEF)


def _no_place(x, slot):
    """number_apart for the part x of an element, slot() the parts of the collection's elements at its place."""
    if isinstance(x, (MReal, _m._MComplex)):
        # (elements not made of one ring yet, [x, 0, 1.0]: all of them count, in any order, and with a real or complex one
        # there x has a place.  A polynomial says nothing without a declared ring: 1.0 may have been among them and be
        # gone, taken out or dropped for an equal 1, and their ring is over the reals still)
        no = False
        for y in slot():
            if isinstance(y, (MReal, _m._MComplex, RealField_, _m._MComplexField, _sp.Polynomial)):
                return False
            no = no or _not_among(x, y)
        return no
    if isinstance(x, MTuple):
        def part(i):
            # (or the rings of the tuples' places)
            ys = lambda: ((y.rings, True) if isinstance(y, _MPairUniverse) else (y, False) for y in slot() if isinstance(y, (MTuple, _MPairUniverse)))
            return lambda: (y[i] if rings else _as_element(y[i]) for y, rings in ys() if len(y) == len(x))
        return any(_no_place(v, part(i)) for i, v in enumerate(x) if isinstance(v, (MReal, _m._MComplex, MTuple, MSeq, MSet)))
    if isinstance(x, (MSeq, MSet)):
        kind = (MSeq, MRange) if isinstance(x, MSeq) else MSet
        v = next((v for v in (x.items if isinstance(x, MSet) else x) if _holds_real(v)), None)
        return v is not None and _no_place(v, lambda: _slot(y for y in slot() if isinstance(y, kind)))
    return False


def number_place(x, s):
    """x to be looked for in s, or _NOCOERCE when a number of x has no place there (number_apart).  Among real numbers and
    polynomials that aren't made of one ring yet, [x, 0, 1.0], a complex number is the real one it equals, or in none."""
    if number_apart(x, s):
        return _NOCOERCE
    if getattr(s, "universe", None) is None and _holds(x, _m._MComplex):
        kinds = _part_types(s)
        if any(issubclass(t, _sp.Polynomial) for t in kinds) and any(issubclass(t, MReal) for t in kinds) \
                and not any(issubclass(t, _m._MComplex) for t in kinds):
            return _as_real(x)
    return x


def real_places(x, w):
    """x, a tuple, sequence or set to be looked up among ones like w: a fraction in it that stands where w has a real or
    complex number as the real one it is there, since the elements' own fractions became real numbers with them."""
    if isinstance(w, _m._MComplex):
        return MReal.of(x, w.R.prec) if isinstance(x, _Fraction) and x.denominator != 1 else x
    if isinstance(w, MReal):
        return MReal.of(x, w.prec) if isinstance(x, _Fraction) and x.denominator != 1 else x
    if isinstance(x, MTuple) and isinstance(w, MTuple) and len(x) == len(w):
        ys = [real_places(*p) for p in zip(x, w)]
        return MTuple(ys) if any(y is not v for y, v in zip(ys, x)) else x
    if isinstance(x, MSeq) and isinstance(w, MSeq) or isinstance(x, MSet) and isinstance(w, MSet) and x.kind != "multi":
        w = _m._witness_elt(w)
        vs = x.items if isinstance(x, MSet) else x
        ys = [v if v is _UNDEF else real_places(v, w) for v in vs]
        if any(y is not v for y, v in zip(ys, vs)):
            return MSet(ys, x.kind) if isinstance(x, MSet) else _m._seq(ys)
    return x


def real_and_poly(s, n):
    """Whether s holds n-tuples alone, with polynomials beside real or complex numbers, whose ring isn't modelled."""
    if not len(s) or not all(isinstance(x, MTuple) and len(x) == n for x in s):
        return False
    kinds = _part_types(s)
    return any(issubclass(t, _sp.Polynomial) for t in kinds) and any(issubclass(t, MReal) or issubclass(t, _m._MComplex) for t in kinds)


def _part_types(*xs):
    """The types of xs and of all that they hold, however deep."""
    out, left = set(map(type, xs)), list(xs)
    while left:
        x = left.pop()
        if isinstance(x, (MTuple, MSeq, MSet)):
            vs = x.items if isinstance(x, MSet) else x
            kinds = set(map(type, vs))
            out |= kinds
            if any(issubclass(t, (MTuple, MSeq, MSet)) for t in kinds):
                left += (v for v in vs if isinstance(v, (MTuple, MSeq, MSet)))
    return out


def _as_real(x):
    """x with its complex numbers as real ones, or _NOCOERCE when one isn't real."""
    if isinstance(x, _m._MComplex):
        return _m.Real(x) if _m.Imaginary(x).m == 0 else _NOCOERCE
    if not isinstance(x, (MTuple, MSeq, MSet)):
        return x
    many = isinstance(x, MSet) and x.kind == "multi"
    ys = [_as_real(v) for v in (x.items if isinstance(x, MSet) else x) for _ in range(x.keys[x._item_key(v)][1] if many else 1)]
    if any(y is _NOCOERCE for y in ys):
        return _NOCOERCE
    return MTuple(ys) if isinstance(x, MTuple) else _m._seq(ys) if isinstance(x, MSeq) else MSet(ys, x.kind)


def _holds_real(v):
    """Whether v is or holds a real or complex number."""
    return isinstance(v, (MReal, _m._MComplex)) or isinstance(v, (MTuple, MSeq, MSet)) and _holds(v, MReal, _m._MComplex)


def _holds(v, *kinds):
    return any(issubclass(t, kinds) for t in _part_types(v))


def _not_among(x, y):
    """Whether the real or complex number x is never among elements like y, an element or the ring of all of them."""
    # (among polynomials as among their coefficients)
    if isinstance(y, _MPolyRingZQ):
        y = y.base_ring()
        y = _QQ if y is _sa.QQ else _ZZ if y is _sa.ZZ else y
    return y is _QQ or isinstance(y, _Fraction) or not isinstance(x, MReal) and (y is _ZZ or type(y) is int)


def graph_keys(xs):
    """(kind, keys) of the elements xs of a map's graph: keys that are equal just when the elements are, or None where
    that isn't certain.  The elements must be of one kind (graph_kind): numbers alone, strings alone, booleans alone,
    elements of one finite field, one ring of residues or one permutation group, or tuples and sequences of these, all
    built alike.  Then a graph is made and applied by looking keys up, and compared element by element otherwise."""
    keys, kind = [], None
    for x in xs:
        k = graph_kind(x)
        if k is None or kind is not None and k != kind:
            return None, None
        kind = k
        keys.append(_m._key(x))
    return kind, keys


def graph_covers(sources, elements):
    """Whether each of a domain's elements is among sources; the first that isn't ends it (the domain can be [1..10^9])."""
    kind, keys = graph_keys(sources)
    have = None if keys is None else set(keys)
    for x in elements:
        if not (_m._key(x) in have if have and graph_kind(x) == kind else any(_m._eq(y, x) for y in sources)):
            return False
    return True


def held_as_is(S):
    """A test of x: whether the set or sequence S surely holds x itself, of the same parent.  It says so only of
    elements of a finite field or a ring of residues, and of tuples and sequences of such; False tells nothing.  S's
    order isn't asked for (a set of vectors has none here), nor more of S than it takes to find x."""
    if type(S) is MSet:
        def kind_of(k):  # (a set has its elements by their keys)
            y = S.keys.get(k)
            return None if y is None else graph_kind(y[0] if S.kind == "multi" else y)
    elif type(S) is MSeq:
        kinds, rest = {}, iter(S)

        def kind_of(k):
            while k not in kinds:
                y = next(rest, None)
                if y is None:
                    return None
                q = graph_kind(y)
                if _one_ring(q):
                    kinds.setdefault(_m._key(y), q)
            return kinds[k]
    else:
        return lambda x: False

    def held(x):
        kind = graph_kind(x)
        return _one_ring(kind) and kind_of(_m._key(x)) == kind
    return held


def _one_ring(kind):
    if kind is None or kind[0] in "bnsg":
        return False
    return all(map(_one_ring, kind[1])) if kind[0] == "t" else _one_ring(kind[1]) if kind[0] == "q" else True


def graph_kind(x):
    """What x is, for graph_keys: None where its key may equal another element's."""
    if isinstance(x, bool):
        return "b"
    if isinstance(x, (int, _Fraction)):
        return "n"
    if type(x) is str:  # (not a type, Type(1), which prints as a string and equals none)
        return "s"
    if _is_ff(x):
        return ("p", id(x.parent()))
    if type(x) is _MResElt:
        return ("r", x.R.m)
    if type(x) is _m._MPerm:
        return ("g", id(x.G))
    if type(x) is MTuple:
        parts = tuple(map(graph_kind, x))
        return None if None in parts else ("t", parts)
    if type(x) is MSeq:  # (a range can be long: it is compared by its ends, _eq)
        parts = set(map(graph_kind, x))
        return ("q", parts.pop()) if len(parts) == 1 and None not in parts else None
    return None
