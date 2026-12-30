"""Collections over a matrix algebra in Magma mode: literals, sets and sequences
that mix integers (or rationals, or finite field elements) with square matrices.
_magma imports this module when a collection first holds a matrix, so a session
without one does not hold it."""

import math

import _magma as _m
import _sage_ffsub as _ffsub
from _magma import (MRange, MReal, _FFRefusal, _MModSpace, _check_ff_presentation, _eq, MSeq, MSet, MTuple, MagmaError, Parent, _FFLIN, _Fraction, _MFFMat, _MFFMatSpace, _MFFPoly, _MFFVec, _MFinField,
                    _MMatrix, _MModMat, _MVector, _NOINF, _QQ, _UNDEF, _UNIVERSE_FAIL, _ZZ, _admit_matrix_lifts,
                    _as_inferred, _cmpeq, _collection_universe, _common_algebra, _ff_into, _ff_norm, _ff_unrelated, _ffm_like, _ffm_matrix, _ffm_scalar,
                    _ffwrap, _first_defined, _fixed_universe, _int, _is_ff, _is_matrix_algebra, _key, _m_num,
                    _matrix_algebra, _matrix_coerce, _matrix_space_data, _members, _provenance, _sa,
                    _set_kind, _smat, _unified, _universe)

_COLLECTIONS = (MSet, MSeq, MRange)


def _apart(F, K):
    """Whether no field holds both F and K: another characteristic, or two presentations not on one tower."""
    return F.p != K.p or _ff_unrelated(F, K)


def ff_meet(c, x):
    """An element of the universe that the elements c and x, one of them a matrix or a vector over a finite field, have
    in common (up to the field, which _ff_norm finds), as Magma 2.18-5 has it, or None: matrices of one shape in one
    characteristic, in the algebra when one of them is; an integer, a field's element or an integer matrix with one of an
    algebra, the last with a square one of a module too."""
    if not isinstance(c, _FFLIN):
        c, x = x, c
    if isinstance(x, _FFLIN):
        if isinstance(x, _MFFVec) != isinstance(c, _MFFVec) or _apart(x.F, c.F):
            return None
        if isinstance(c, _MFFVec):
            # (two of one subspace are in it, any others in the full space, as Magma's)
            S = _m._space_of(c)
            return None if len(x.v) != len(c.v) else c if S is None or _m._space_of(x) is S else _MFFVec(c.F, c.v)
        if (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()):
            return None
        return x if x.is_algebra() else c
    if isinstance(c, _MFFVec):
        return None
    if isinstance(x, _smat.Matrix):
        if isinstance(x, _MModMat) or x.base_ring() is not _sa.ZZ or not c.is_square() or (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()):
            return None
        return c if c.is_algebra() else _MFFMat(c.F, c.M)
    if not c.is_algebra():
        return None
    if isinstance(x, _MFFPoly) and x.R.F.p == c.F.p:
        raise MagmaError("a collection of matrices and polynomials over a finite field is not supported yet")
    return c if _int(x) or _is_ff(x) and not _apart(_ffwrap(x.parent()), c.F) else None


def ff_unify(items, NoUniverse):
    """The items, a matrix or a vector over a finite field among them, in the universe Magma finds for them, items itself
    when they are of one already; NoUniverse at the first with none."""
    c, before, last = None, {}, None
    for k, x in enumerate(items):
        if x is _UNDEF or x is last:
            continue
        last = x
        if c is not None:
            c = ff_meet(c, x)
        elif isinstance(x, _FFLIN):
            c = x
            # (the integer matrices first: with one, a square matrix of a module is in the algebra, where a scalar goes)
            for y in sorted(before.values(), key=lambda y: not isinstance(y, _smat.Matrix)):
                c = c and ff_meet(c, y)
        else:
            before[_kind_of(x)] = x
            continue
        if c is None:
            raise NoUniverse(k)
    where = "[ ... ]"
    out = _ff_norm(items, "a collection", where, None, "No valid universe containing all elements") or items
    w = next(x for x in out if isinstance(x, _FFLIN))
    if isinstance(w, _MFFVec):
        return out if _m._space_of(c) is not None else [
            x if x is _UNDEF or _m._space_of(x) is None else _MFFVec(x.F, x.v) for x in out]
    w = _MFFMat(w.F, w.M, not c.is_algebra())
    alike = lambda x: x is _UNDEF or isinstance(x, _MFFMat) and x.mod == w.mod
    made = sum(1 for x in out if not alike(x))
    if made:
        _admit_matrix_lifts(sum(1 for x in out if x is not _UNDEF and not isinstance(x, _MFFMat)), w.nrows(), w.ncols())
        out = [x if alike(x) else _ffm_like(w, x) for x in out]
    return out


def ff_literal(items, kind):
    """The items of a literal, matrices or vectors over a finite field among them, or integer matrices and a field's
    elements, in one universe (_unified's errors)."""
    if not any(isinstance(x, _FFLIN) for x in items):
        try:
            items = ff_ready(items, _Apart)
        except _Apart as e:
            raise MagmaError("No valid universe containing all elements" if kind == "seq" else
                             "Cannot coerce argument %d into the universe" % (e.k + 1), _UNIVERSE_FAIL[kind])
    return _unified(items, kind)


class _Apart(Exception):
    def __init__(self, k):
        self.k = k


def ff_ready(items, NoUniverse):
    """The items, matrices over the integers or the rationals and a finite field's elements, for ff_unify: the first
    square integer matrix is in the algebra over the field; NoUniverse at the first with none."""
    if any(isinstance(x, _FFLIN) for x in items):
        return items
    k = next(k for k, x in enumerate(items) if isinstance(x, _smat.Matrix))
    x = items[k]
    if x.base_ring() is not _sa.ZZ and x.base_ring() is not _sa.QQ:
        return items
    if isinstance(x, _MModMat) or x.base_ring() is _sa.QQ or not x.is_square():
        raise NoUniverse(max(k, next(j for j, y in enumerate(items) if _is_ff(y))))
    F = _ffwrap(next(y for y in items if _is_ff(y)).parent())
    return [y if y is not x else _ffm_matrix(F, (x._rows,)) for y in items]


def apart(items):
    """The first of the items, matrices among them, that has no universe with those before it, or None: matrices of two
    shapes, two of a module over two rings, a number, a polynomial or a vector beside a module's; a string, a boolean
    or a vector beside any.  (Matrices over other rings, and integers beside a module's, are not decided here.)"""
    plain = lambda x: isinstance(x, _smat.Matrix) and (x.base_ring() is _sa.ZZ or x.base_ring() is _sa.QQ)
    j, c = next(((j, x) for j, x in enumerate(items) if plain(x)), (None, None))
    if c is None:
        return None
    module = isinstance(c, _MModMat) or not c.is_square()
    for k, x in enumerate(items):
        if x is _UNDEF or x is c or _int(x):
            continue
        if isinstance(x, _smat.Matrix):
            off = (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()) or module and plain(x) and x.base_ring() is not c.base_ring()
        else:
            off = module or isinstance(x, (str, bool, _MVector, _MFFVec))
        if off:
            return max(j, k)
    return None


def _kind_of(x):
    """A key for x's parent: ff_unify asks once for each."""
    if isinstance(x, _smat.Matrix):
        return type(x), id(x.base_ring()), x.nrows(), x.ncols()
    return (type(x), id(x.parent())) if _is_ff(x) else type(x)


def _pairs(x, y):
    """The elements that stand for the universes of x and y, two values being compared, side by side (each coordinate's of
    tuples); None in place of a pair of two shapes."""
    todo = [(x, y)]
    while todo:
        x, y = todo.pop()
        if isinstance(x, MTuple) and isinstance(y, MTuple) and len(x) == len(y):
            todo.extend(zip(x, y))
        elif isinstance(x, _COLLECTIONS) and isinstance(y, _COLLECTIONS):
            x, y = (_stands(s) for s in (x, y))
            if x is not None and y is not None:
                todo.append((x, y))
        else:
            yield x, y


_OTHER_KINDS = (MTuple, str, bool)


def _stands(s):
    w = _universe(s)
    return w[1] if w is not None and w[0] == "elt" else None


def ff_compares(x, y):
    """Whether Magma compares the collection x with the element y of another, some of whose elements are matrices or
    vectors over finite fields: where they have a common universe, or x's go in by value (1/2 is in the algebra over
    GF(5), and [ 1 2 ] in the matrices of its shape)."""
    for u, v in _pairs(x, y):
        if not isinstance(u, _FFLIN) and not isinstance(v, _FFLIN):
            # (tuples of two lengths, a tuple with a sequence: no universe has both)
            if any(isinstance(u, t) != isinstance(v, t) for t in _OTHER_KINDS) or isinstance(u, MTuple) and len(u) != len(v):
                return False
            continue
        if ff_meet(u, v) is not None:
            continue
        if not isinstance(v, _MFFMat):
            if isinstance(v, _smat.Matrix) and v.base_ring() is _sa.ZZ and isinstance(u, _MFFMat) and (u.nrows(), u.ncols()) == (v.nrows(), v.ncols()):
                continue  # (an integer matrix's collection: u's entries by value)
            return False
        if isinstance(u, _smat.Matrix):
            vals = [c for r in u._rows for c in r] if (u.nrows(), u.ncols()) == (v.nrows(), v.ncols()) and u.base_ring() in (_sa.ZZ, _sa.QQ) else None
        else:
            vals = [u] if isinstance(u, _Fraction) and v.is_algebra() else None
        if vals is None or any(c.denominator % v.F.p == 0 for c in vals):
            return False
    return True


def ff_made_like(y, x):
    """x with the elements that stand beside y's matrices over a finite field put into their parent, all the way down;
    None where one doesn't go in."""
    if isinstance(y, _MFFMat):
        return _ffm_like(y, x)
    if isinstance(x, _MFFMat):
        z = _by_value(x, Parent(y)) if isinstance(y, _smat.Matrix) else None  # (a matrix is no scalar: D is not in {3})
        return z if isinstance(z, _smat.Matrix) else None
    if isinstance(y, MTuple):
        out = [ff_made_like(v, u) for v, u in zip(y, x)]
        return None if None in map(_absent, out) else MTuple(out)
    if _is_ff(y) and (_int(x) or isinstance(x, _Fraction)):
        return _ff_into(_ffwrap(y.parent()), x)
    if isinstance(y, _COLLECTIONS) and isinstance(x, _COLLECTIONS):
        v = _stands(y)
        if v is None or isinstance(x, MRange) and not isinstance(v, _MFFMat) and not _is_ff(v):
            return x
        if isinstance(x, MRange):
            x = MSeq(range_items(x, y))
        out = [u if u is _UNDEF else ff_made_like(v, u) for u in (x if isinstance(x, MSeq) or x.kind == "multi" else x.items)]
        if None in map(_absent, out):
            return None
        return MSeq(out) if isinstance(x, MSeq) else MSet(out, x.kind)
    return x


def unordered(s, op):
    """The elements of the set s, matrices over a finite field, for &+ or &*, a multiset's as often as it has them.
    Magma's order of them isn't known: a sum has the same value in each, a product where they commute."""
    if s.kind == "indexed":
        return list(s.items)
    items = list(s.items)
    if op == "*" and any(x.is_square() and x.M * y.M != y.M * x.M for i, x in enumerate(items) for y in items[:i]):
        s._check_order()
    return [x for x in items for _ in range(s.keys[s._item_key(x)][1] if s.kind == "multi" else 1)]


def range_items(x, y):
    """The integers of the range x, which become matrices or a field's elements beside y's, admitted for that."""
    v = _stands(y)
    _admit_matrix_lifts(x.size(), *(v.nrows(), v.ncols()) if isinstance(v, _MFFMat) else (1, 1))
    return list(x)


def _absent(x):
    return None if x is None else 0


def ff_lift_words(x, e):
    """Magma's words for x not going into a set of e's parent, one of them a matrix over a finite field."""
    if not isinstance(x, (_smat.Matrix, _MFFMat)) or not isinstance(e, (_smat.Matrix, _MFFMat)):
        return "Illegal coercion"
    if (x.nrows(), x.ncols()) != (e.nrows(), e.ncols()):
        return "Arguments have incompatible degrees"
    return "Cannot coerce element from source coefficent ring into the destination coefficient ring"


def literal_parent(items, kind, pos):
    """The universe of a literal's items, some of them matrices, or _NOINF."""
    c = next((x for x in items if isinstance(x, _MFFMat)), None)
    if c is not None:  # (all of one parent already: ff_unify)
        return Parent(c) if c.is_algebra() else _NOINF
    c = next((x for x in items if isinstance(x, _smat.Matrix)), None)
    where = _UNIVERSE_FAIL[kind]
    k = apart(items)
    if k is not None:
        raise MagmaError("No valid universe containing all elements" if kind == "seq" else
                         "Cannot coerce argument %d into the universe" % (k + 1), where, True, pos)
    if kind == "set" and not (c.is_square() and not isinstance(c, _MModMat)):
        first = next((i for i, x in enumerate(items) if _int(x)), None)
        if first is not None:
            other = next(i for i, x in enumerate(items) if x is c)
            raise MagmaError("Cannot coerce argument %d into the universe" % (max(first, other) + 1), where, True, pos)
    if c.is_square() and not isinstance(c, _MModMat):
        U = Parent(c)
        for x in items:
            if x is _UNDEF or _int(x):
                continue
            if isinstance(x, _smat.Matrix) and x.is_square() and x.nrows() == c.nrows() and not isinstance(x, _MModMat):
                if x.base_ring() is _sa.QQ:
                    U = Parent(x)
            elif isinstance(x, _Fraction):
                U = _smat.MatrixSpace(_sa.QQ, c.nrows(), c.ncols())
            else:
                break
        else:
            return U
    if any(_int(x) for x in items):
        raise MagmaError("this mixture of integers and matrices is not supported yet", where, True, pos)
    return _NOINF


def _unfixed(s):
    """Whether the collection s is empty with no universe yet: written []
    or {}."""
    return not isinstance(s, MRange) and not len(s) and getattr(s, "_wit", None) is None and _provenance(s) == "null"


def common_algebra(a, b, u, v):
    """The matrix algebra the collections a and b meet in, over u and v (one
    may be None): the integers go into every algebra, the rationals into
    those over the rationals, a prime field's elements and integer matrices
    into those over it.  None where Sagebrush knows no common one (the
    operation's own errors then)."""
    if u is None or v is None:
        u, s = (u, b) if v is None else (v, a)
        v = _collection_universe(s)
        if v is None and not isinstance(s, MRange):
            if not len(s):
                return u if _unfixed(s) else None
            x = s.items[0] if isinstance(s, MSet) else _first_defined(s)
            if _is_ff(x) and all(y is _UNDEF or _is_ff(y) and y.parent() is x.parent() for y in (s.items if isinstance(s, MSet) else s)):
                v = _ffwrap(x.parent())
        if v is _ZZ:
            return u
        k = v if isinstance(v, _MFinField) else _sa.QQ if v is _QQ else None
        j, n, _ = _matrix_space_data(u)
    else:
        j, n, _ = _matrix_space_data(u)
        k, m, _ = _matrix_space_data(v)
        if n != m:
            return None
    J, K = residues_of(u), residues_of(v)
    if J or K:
        return u if J == K or J and k is _sa.ZZ else v if K and j is _sa.ZZ else None
    if k is None:
        return None
    if k is j or isinstance(k, _MFinField) and isinstance(j, _MFinField) and k.K is j.K or k is _sa.ZZ and (j is _sa.QQ or isinstance(j, _MFinField)):
        return u
    if j is _sa.ZZ and k is _sa.QQ:
        return _smat.MatrixSpace(k, n, n)
    if j is _sa.ZZ and isinstance(k, _MFinField):
        return _MFFMatSpace(k, n, n)
    return None


def _into_algebra(s, U, kind=None):
    """The elements of the collection s made matrices of U, for a result of
    that kind."""
    if isinstance(s, MRange):
        _admit_matrix_lifts(s.size(), *_matrix_space_data(U)[1:])
    out = _as_inferred(_members(s, kind) if isinstance(s, MSet) else list(s), U)
    if isinstance(s, MSet) and s.kind == "multi" and len({_key(x) for x in out}) != len(s.items):
        raise MagmaError("a multiset operation where different elements coincide in the universe is not supported yet")
    return out


def _put_in_algebra(s, U, kind=None):
    """The set s over U: s itself where its matrices already are."""
    base, n, _ = _matrix_space_data(U)
    u = _fixed_universe(s)
    if _is_matrix_algebra(u) and _matrix_space_data(u)[:2] == (base, n) and not any(_outside(x, base) for x in s.items):
        return s
    return over_algebra(MSet(_into_algebra(s, U, kind), s.kind), U, s)


def over_algebra(t, U, *srcs):
    """The collection t over U: declared if one of its sources is, else
    inferred."""
    if any(_is_matrix_algebra(getattr(s, "universe", None)) for s in srcs):
        t.universe = U
    else:
        t._inf = U
    return t


def _outside(x, base):
    """Whether x, going into matrices over base, isn't one already."""
    return not (isinstance(x, _MFFMat) or isinstance(x, _smat.Matrix) and x.base_ring() is base)


def inferred(items, inf):
    """The items as elements of the matrix space inf."""
    base, m, n = _matrix_space_data(inf)
    made = sum(1 for x in items if x is not _UNDEF and _outside(x, base))
    _admit_matrix_lifts(made, m, n)
    if made:
        return [x if x is _UNDEF else _matrix_coerce(inf, x) for x in items]
    return items


def multiset_items(given, items, inf, pos):
    """The elements items of a multiset literal over the matrix space inf,
    made of the ones given."""
    # Different elements that become one matrix: Magma 2.18-5 counts them
    # all when a matrix of the algebra comes first, an integer and then
    # its matrix once ({* 1, A^0 *} has one element), and longer
    # mixtures in ways not modelled.
    base = _matrix_space_data(inf)[0]
    if _outside(given[0], base) and any(_int(x) or isinstance(inf, _MFFMatSpace) and isinstance(x, _smat.Matrix) for x in given):
        if len({(_outside(x, base), isinstance(x, _Fraction), _key(x)) for x in given}) != len({_key(x) for x in items}):
            if not (len(given) == 2 and _int(given[0]) and isinstance(inf, _smat.MatrixSpace_) and inf.base_ring() is _sa.ZZ):
                raise MagmaError("this mixture of integers and matrices in a multiset is not supported yet", "{* ... *}", True, pos)
            items = items[1:]
    return items


def equal(kind, a, b, U):
    """a eq b, collections of that kind which meet in the algebra U."""
    # (the lengths first, as Magma has it: {J} eq {1, 4} is false,
    # though 1 and 4 are both J modulo 3)
    if (a.size() if isinstance(a, MRange) else len(a)) != (b.size() if isinstance(b, MRange) else len(b)):
        return False
    if kind == "seq":
        return all(_cmpeq(x, y) for x, y in zip(_into_algebra(a, U), _into_algebra(b, U)))
    if kind == "set":
        return _put_in_algebra(a, U) == _put_in_algebra(b, U)
    return MSet(_as_inferred(_members(a, "multi"), U), "multi") == MSet(_as_inferred(_members(b, "multi"), U), "multi")


def order(a, b):
    """a against b, matrices over the integers or the rationals (one may be
    the scalar of a scalar matrix): by their entries, row by row, as Magma
    2.18-5 orders them.  None for others."""
    m = a if isinstance(a, _smat.Matrix) else b
    if not isinstance(m, _smat.Matrix):
        return None
    sides = []
    for x in (a, b):
        if isinstance(x, _smat.Matrix):
            if x.base_ring() is not _sa.ZZ and x.base_ring() is not _sa.QQ:
                return None
            sides.append([_m_num(v) for row in x._rows for v in row])
        elif isinstance(x, (int, _Fraction)) and not isinstance(m, _MModMat):
            sides.append([x if i == j else 0 for i in range(m.nrows()) for j in range(m.ncols())])
        else:
            return None
    u, v = sides
    return (u > v) - (u < v)


def _shape_ring(y):
    return y.nrows(), y.ncols(), y.F if isinstance(y, _MFFMat) else residues_of(y) or y.base_ring()


def space_of(x, s):
    """The matrix space of the elements of s, a sequence or set without a fixed universe, for x in s; None where x is
    compared as it is: x is of the first element's space, or the elements are of several (Magma makes no such
    collection, but for finite fields of one characteristic) or no matrices."""
    items = s.items if isinstance(s, MSet) else s  # (a set's elements in no order)
    y = next((z for z in items if z is not _UNDEF), None)
    if not isinstance(y, (_smat.Matrix, _MFFMat)):
        return None
    k = _shape_ring(y)
    if not _int(x) and type(x) is type(y) and _shape_ring(x) == k:
        return None
    if any(z is not _UNDEF and (type(z) is not type(y) or _shape_ring(z) != k) for z in items):
        return None
    return Parent(y)


def not_square(U, y):
    """Whether a collection with the universe U, or None, and the element y holds matrices that aren't square."""
    if isinstance(U, (_smat.MatrixSpace_, _MFFMatSpace)):
        _, m, n = _matrix_space_data(U)
        return m != n
    return isinstance(y, (_smat.Matrix, _MFFMat)) and not y.is_square()


def _by_value(x, U):
    """The matrix x over the ring of U's matrices, where one of the two rings is a finite field or x is rational and
    U's matrices are integral: each entry goes over by value (one of GF(p) becomes an integer 0 .. p - 1, so 2 over
    GF(3) is in {2} and not in {-1}).  None where x is compared as it is, _NOINF where Magma has no common universe,
    and False where an entry doesn't go over in square matrices, which are in one algebra (Magma's error in others)."""
    base, m, n = _matrix_space_data(U)
    if isinstance(x, _MFFMat):
        if isinstance(U, _MFFMatSpace):
            return None
        rows, field = x.M._rows, True
    else:
        if x.base_ring() is not _sa.ZZ and x.base_ring() is not _sa.QQ:
            return None
        rows, field = x._rows, False
        if not isinstance(U, _MFFMatSpace) and (base is not _sa.ZZ or x.base_ring() is _sa.ZZ):
            return None
    if (x.nrows(), x.ncols()) != (m, n) or field and base is not _sa.ZZ:
        return _NOINF
    if isinstance(U, _MFFMatSpace):
        if any(v.denominator % base.p == 0 for row in rows for v in row):
            return _NOINF
        return _ffm_matrix(base, (rows,))
    try:
        return _MMatrix(base, [[_ZZ(v) for v in row] for row in rows], n)
    except MagmaError:  # (an entry outside the prime field, or not an integer)
        return False if m == n else _NOINF


def scalar_eq(c, A):
    """c eq A, c an element of a finite field and A a square matrix of an algebra over one, or over the integers, as
    Magma 2.18-5 compares them: the scalar matrix of c, over the least field with both.  None where they don't meet."""
    if isinstance(A, _MFFMat):
        if not A.is_algebra() or _apart(_ffwrap(c.parent()), A.F):
            return None
        if c.parent() is not A.F.K:
            c, A = _ff_norm([c, A], "this operation", "'eq'", None, "Bad argument types") or (c, A)
        rows, F = A.M._rows, A.F
    else:
        if isinstance(A, _MModMat) or A.base_ring() is not _sa.ZZ or not A.is_square():
            return None
        rows, F = A._rows, _ffwrap(c.parent())
    c = _ffm_scalar(F, c)
    return all((_ffm_scalar(F, v) if isinstance(v, int) else v) == (c if i == j else 0) for i, r in enumerate(rows) for j, v in enumerate(r))


def contains(x, s, U, op="in", pos=None):
    """x in s, a sequence or set over the matrix space U: x a scalar or a
    matrix.  None where the elements are compared as they are."""
    K = getattr(U, "_magma_ring", None)
    if K is not None and K[0] == "M" and (_int(x) or isinstance(x, _smat.Matrix)):
        c = next((z for z in s if z is not _UNDEF), None)
        if c is None:
            return False
        c = into_ring(U, c)  # (one made over the integers: of U from here on)
        # (the integer 0 alone goes into a module of matrices, as Magma's)
        y = c - c if _int(x) and not x else _beside_residues(c, K[1], x)
        S = _residue_ring(x) if y is None and isinstance(x, _smat.Matrix) and (x.nrows(), x.ncols()) == (c.nrows(), c.ncols()) else None
        if S is not None and (S.m % K[1].m == 0 or K[1].m % S.m == 0):
            y = into_ring(Parent(c), lifted(x))  # (where one modulus divides the other, by the integers 0 .. m - 1: Magma's)
        if y is None:
            if isinstance(x, _smat.Matrix) and x._base is _sa.QQ and (x.nrows(), x.ncols()) == (c.nrows(), c.ncols()):
                return False  # (its algebra and this one meet nowhere: not there, as Magma's)
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        return y in s if isinstance(s, MSet) else any(_cmpeq(y, z) for z in s)
    if _residue_ring(x) is not None and _matrix_space_data(U) == (_sa.ZZ, x.nrows(), x.ncols()):
        y = lifted(x)
        return y in s if isinstance(s, MSet) else any(_cmpeq(y, z) for z in s)
    if (_int(x) and x != 0 or _is_ff(x)) and isinstance(U, _MFFMatSpace) and (U.m != U.n or U.mod):
        raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    if _int(x) or _is_ff(x):
        # Use the same scalar matrix as the collection constructor.
        base, m, n = _matrix_space_data(U)
        if _is_ff(x) and m == n and x.parent() is not getattr(base, "K", None):
            # (by value into the field, or the integers, of the matrices; one that doesn't go in is not there: GF(8)!1
            # is in no collection over GF(4))
            if base is _sa.ZZ:
                x = _ffsub.prime_value(x)
            elif isinstance(U, _MFFMatSpace) and not _apart(_ffwrap(x.parent()), base):
                x = _ff_into(base, x)
            if x is None:
                return False
        if m == n and not getattr(U, "mod", False) and (_int(x) or isinstance(U, _MFFMatSpace) and _ffm_scalar(base, x) is not None):
            x = _matrix_coerce(U, x)
            return x in s if isinstance(s, MSet) else any(_cmpeq(x, y) for y in s)
        if type(x) is int and x == 0:  # (the zero matrix; no other number is one that isn't square)
            return any(z is not _UNDEF and not any(map(any, z.M._rows if isinstance(z, _MFFMat) else z._rows))
                       for z in (s.items if isinstance(s, MSet) else s))
    elif not (_is_matrix_algebra(U) and isinstance(x, _MModMat)):
        y = _by_value(x, U)
        if y is _NOINF:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        if y is not None:
            return y is not False and (y in s if isinstance(s, MSet) else any(_cmpeq(y, z) for z in s))
    if isinstance(U, _MFFMatSpace) and isinstance(x, _MFFMat):
        # (over two fields of one characteristic: x's entries go into the
        # collection's field by value, and a matrix that doesn't go in is not
        # there, as Magma: F.1 of GF(9) is in no collection over GF(3))
        F, m, n = _matrix_space_data(U)
        if (x.nrows(), x.ncols()) != (m, n) or _apart(x.F, F):
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        if x.F is not F:
            rows, paid = [], []  # (paid from the first entry on that needs an embedding)
            for row in x.M._rows:
                rows.append([_ff_into(F, v, paid) for v in row])
                if any(v is None for v in rows[-1]):
                    return False
            y = _MFFMat(F, type(x.M)(F.K, rows))
            return y in s if isinstance(s, MSet) else any(_cmpeq(y, z) for z in s)
    return None


def set_operands(op, a, b, pos, message):
    """The sets of a set operation, one of them over a matrix algebra, in
    the algebra they meet in; None where there is none to put them in."""
    U = _common_algebra(a, b)
    if U is None:
        F, E = (_matrix_space_data(u)[0] if u is not None else None for u in map(_matrix_algebra, (a, b)))
        if isinstance(F, _MFinField) and isinstance(E, _MFinField) and F.p != E.p:
            raise MagmaError(message, "'%s'" % op, True, pos)
    if U is not None and (op == "meet" and (_unfixed(a) or _unfixed(b)) or op == "diff" and _unfixed(a)):
        U = None  # (a written empty set gives a result with no universe: _carry)
    if U is None:
        return None
    kind = _set_kind(a, b) if op == "join" else None
    try:
        return _put_in_algebra(a, U, kind), _put_in_algebra(b, U, kind)
    except MagmaError as e:
        if e.where is None:
            e.where, e.pos = "'%s'" % op, pos
        raise


def cat(a, b, U):
    """a cat b, sequences which meet in the algebra U."""
    return over_algebra(MSeq(_into_algebra(a, U) + _into_algebra(b, U)), U, a, b)


def slots_equal(a, b, mats, apart):
    """Whether the entries of the tuples a and b agree where mats says that one is a matrix over a finite field; the
    error apart where two of them don't meet."""
    same = True
    for x, y, mat in zip(a, b, mats):
        if mat:
            try:
                if any(isinstance(v, _smat.Matrix) and v.base_ring() is _sa.QQ for v in (x, y)) and x.is_square() and y.is_square():
                    # (`eq` has an error for a rational matrix beside one of a module; in a tuple they are compared)
                    x, y = (_MFFMat(v.F, v.M) if isinstance(v, _MFFMat) else v for v in (x, y))
                same &= bool(_eq(x, y))
            except _FFRefusal:
                raise
            except MagmaError:
                raise apart
    return same


def _scalar_in(x, base, K):
    """Whether the scalar x is in the ring of a matrix algebra (base, of the kind K), by its value; None where Magma has no
    common structure.  The pairs of rings are those of two algebras (_BY_VALUE)."""
    if _int(x):
        return True
    if isinstance(base, _MFinField):
        return _ff_into(base, x) is not None if _is_ff(x) and _ffwrap(x.parent()).p == base.p else None
    if _is_ff(x):
        return _ffsub.prime_value(x) is not None if base is _sa.ZZ else None
    J = _value_kind(x)
    if J and K and (_same_kind(J, K) or (J[0], K[0]) in _BY_VALUE):
        return _in_ring(x, K) is not None
    return None


def _whole(x):
    from _magma_universe import whole
    return whole(x)


def _entries_in(x, ring, base):
    """Whether the entries of the matrix x over ring are in base, by value; None where Magma has no common structure
    for the two."""
    if ring is base or ring is _sa.ZZ:
        return True
    if isinstance(ring, _MFinField):
        rows = x.M._rows
        if base is _sa.ZZ:
            return all(_ffsub.prime_value(v) is not None for r in rows for v in r)
        if not isinstance(base, _MFinField) or ring.p != base.p:
            return None
        _check_ff_presentation(ring, base, "in")
        paid = [_ffsub.WORK]
        return all(_ff_into(base, v, paid) is not None for r in rows for v in r)
    return None


def in_space(x, s, pos, op="in"):
    """x in s, a space of matrices or a matrix algebra: by the values of the entries where one of the two is of an
    algebra, else in the same ring only."""
    error = lambda text: MagmaError(text, "'%s'" % op, True, pos)
    base, m, n = _matrix_space_data(s)
    algebra = m == n and not getattr(s, "mod", False) and not isinstance(s, _MModSpace)
    if not isinstance(x, (_smat.Matrix, _MFFMat)):
        r = _scalar_in(x, base, getattr(s, "_magma_ring", None) or _base_kind(base)) if algebra else None
        if r is None:
            raise error("Bad argument types")
        return r
    ring = x.F if isinstance(x, _MFFMat) else x.base_ring()
    own = x.is_algebra() if isinstance(x, _MFFMat) else x.is_square() and not isinstance(x, _MModMat)
    apart = "Arguments have no covering structure" if own and algebra else "Bad argument types" if own or algebra else "Arguments are not compatible"
    if (x.nrows(), x.ncols()) != (m, n):
        raise error(apart)
    if isinstance(x, _MFFMat) or isinstance(base, _MFinField):
        if ring is base:
            return True
        r = _entries_in(x, ring, base) if own or algebra else None
    else:
        J, K = kind_of(x), getattr(s, "_magma_ring", None) or _base_kind(base)
        if _same_kind(J, K):
            return True
        r = None
        if (own or algebra) and J and K and (J[0] == "Z" or (J[0], K[0]) in _BY_VALUE):
            r = all(_in_ring(v, K) is not None for row in x._rows for v in row)
    if r is None:
        raise error(apart)
    return r


def _over_field(M, F):
    """The matrix M over the integers or the rationals as one of the algebra over the finite field F, or None (a
    denominator is 0 there)."""
    if any(v.denominator % F.p == 0 for r in M._rows for v in r):
        return None
    return _m._MFFMat(F, _m._ffm_matrix(F, (M._rows,)).M)


# A matrix's coefficient ring, or a scalar's, as a pair of its kind and itself: the integers Z, the rationals Q, the
# reals R (with their precision), a number field N, the session's polynomials PZ and PQ over Z and Q, Integers(m) M.
# _UP: the kinds that a ring goes into without being asked; _BY_VALUE: the pairs of algebras for which Magma's `in`
# looks at the entries' values (it has "no covering structure" for the others, the integers' matrices apart, which are
# in all).
_UP = {"Z": ("Q", "N", "R", "PZ", "PQ", "M"), "Q": ("N", "R", "PQ"), "PZ": ("PQ",)}
_BY_VALUE = {(a, b) for a, bs in {"Q": "Z R N PQ", "R": "Z Q PZ PQ", "PZ": "Z R PQ", "PQ": "Z Q R PZ", "N": "Z Q", "M": "Z"}.items()
             for b in bs.split()}


def _value_kind(v):
    """The kind of the ring of the scalar v, or None for one of another ring."""
    if isinstance(v, bool):
        return None
    if isinstance(v, int):
        return "Z", _sa.ZZ
    if isinstance(v, _Fraction):
        return "Q", _sa.QQ
    if isinstance(v, MReal):
        return "R", v.prec
    if isinstance(v, _m._MResElt):
        return "M", v.parent()
    if isinstance(v, _m._NFElt):
        return None if _m._cyc_elt(v) else ("N", v.parent())
    return _base_kind(v.parent()) if isinstance(v, _m._sp.Polynomial) else None


def _base_kind(R):
    if R is _sa.ZZ or R is _sa.QQ:
        return ("Z" if R is _sa.ZZ else "Q"), R
    if isinstance(R, _m._MPolyRingZQ):
        return ("PZ" if R._base is _m._sp.ZZ else "PQ"), R
    return ("N", R) if isinstance(R, _m._MNumberField) and not isinstance(R, _m._MCycField) else None


def kind_of(M):
    """The kind of the matrix M's coefficient ring, by its entries: one of real numbers says no ring of its own."""
    K = None
    for r in M._rows:
        for v in r:
            if not isinstance(v, (int, _Fraction)):
                K = _value_kind(v)
                if K is None or K[0] != "R":
                    return K
                break  # (one precision a row is enough)
        else:
            if K is None:
                continue
        if K is not None:
            return K
    return _base_kind(M.base_ring())


def _same_kind(J, K):
    return bool(J and K) and J[0] == K[0] and (J[0] not in "NM" or J[1] is K[1] or J[1] == K[1])


def _join(J, K):
    """The ring that J and K meet in, None if there is none; "PR" for the polynomials over the reals."""
    if _same_kind(J, K):
        return J
    if K[0] in _UP.get(J[0], ()):
        return K
    if J[0] in _UP.get(K[0], ()):
        return J
    return "PR" if {J[0], K[0]} in ({"R", "PZ"}, {"R", "PQ"}) else None


def _number(v):
    """The integer or the fraction that v is, in whatever ring, else v itself: a constant polynomial, a rational element
    of a number field; a residue or a prime field's element is the integer it lifts to."""
    if isinstance(v, _m._MResElt):
        return v.v
    if _is_ff(v):
        v = _ffsub.prime_value(v)
        return v if v is None else int(v)
    if isinstance(v, _m._sp.Polynomial) and v.degree() <= 0:
        v = v.list()[0] if v else 0
    if isinstance(v, _m._NFElt):
        v = _m._rational(v)
    if isinstance(v, (_m._NFElt, _m._sp.Polynomial, MReal)):
        return v
    v = _Fraction(v)
    return int(v) if v.denominator == 1 else v


def _up(v, K):
    """v in the ring K, which its own ring goes into."""
    k, R = K
    if k == "R":
        return MReal.of(v, R)
    if k == "M":
        return v if isinstance(v, _m._MResElt) else _m._MResElt(int(v), R)
    if isinstance(v, _m._sp.Polynomial):
        return R(v.list())
    return v if isinstance(v, (_m._NFElt, _m._MResElt)) else R(v)


def _in_ring(v, K):
    """v in the ring K by its value, as Magma puts a scalar into a matrix algebra, or None. A real number is in Z and
    Z[x] when it is whole, in no other ring; a residue lifts to the integers only."""
    k, R = K
    if _same_kind(_value_kind(v), K):
        return v
    lifted = isinstance(v, _m._MResElt) or _is_ff(v)
    if lifted and (k not in ("Z", "PZ", "M") or k == "M" and _is_ff(v)):
        return None
    if isinstance(v, MReal):
        v = _whole(v) if k in ("Z", "PZ") else None
    v = _number(v) if v is not None else None
    if v is None:
        return None
    if isinstance(v, _m._sp.Polynomial):
        if k == "PQ" or k == "PZ" and all(_Fraction(a).denominator == 1 for a in v.list()):
            return R([int(a) if k == "PZ" else a for a in v.list()])
        return None
    if k == "M" and isinstance(v, _Fraction) and math.gcd(v.denominator, R.m) == 1:
        v = int(v.numerator) * pow(int(v.denominator), -1, R.m)
    if isinstance(v, _m._NFElt) or k in ("Z", "PZ", "M") and not isinstance(v, int):
        return None
    return _up(v, K)


def _entry(v, K):
    """v as an entry of a matrix over the ring K of residues or real numbers, as Magma coerces it, or None."""
    if K[0] == "M":
        if isinstance(v, (bool, str, MReal)):
            return None
        try:
            return K[1]._magma_coerce(v)
        except MagmaError as e:
            if "not supported" in str(e):
                raise
            return None
    if K[0] == "R" and not isinstance(v, bool) and (isinstance(v, (int, _Fraction, MReal))):
        return MReal.of(v, K[1])
    return None


def entry_into(M, v, pos):
    """The value of A[i, j] := v for a matrix M of residues or of real numbers: v in their ring."""
    K = kind_of(M)
    if K is not None and K[0] in ("M", "R"):
        v = _entry(v, K)
    else:
        x = v
        v = _m._coerce_struct(v, M._base if isinstance(M._base, _m._NFField) else K[1]) if K is not None else None
        if v is None and (type(x) is int or isinstance(x, _Fraction)):
            return M._base(x)
        if v is None:
            raise MagmaError("assigning an entry of a matrix over this ring is not supported yet", ":=", False, pos)
        v = None if v is _m._NOCOERCE else v
    if v is None:
        raise MagmaError("RHS cannot be coerced into the coefficient ring", ":=", False, pos)
    return v


def _all_of(x, K):
    """Whether every entry of the matrix x is of the ring K, of residues or of real numbers, already."""
    if x._base is not _sa.SR:
        return False
    if K[0] == "R":
        return all(type(v) is MReal and v.prec == K[1] for r in x._rows for v in r)
    R = K[1]
    return all(type(v) is _m._MResElt and (v.R is R or v.R == R) for r in x._rows for v in r)


def into_ring(s, x):
    """s!x for the space s of matrices of residues or of real numbers: a scalar on the diagonal, or a matrix's entries."""
    K, m, n = s._magma_ring, s.nrows(), s.ncols()
    if K[0] not in ("M", "R"):
        raise MagmaError("coercion into matrices over this ring is not supported yet", "'!'")
    if isinstance(x, (_smat.Matrix, _MFFMat)):
        if (x.nrows(), x.ncols()) != (m, n):
            raise MagmaError("Illegal coercion", "'!'")
        if type(x) is (_MModMat if isinstance(s, _MModSpace) else _MMatrix) and _all_of(x, K):
            return x  # (matrices are values: one that is there already is taken as it is)
        rows = [[_entry(v, K) for v in r] for r in (x.M._rows if isinstance(x, _MFFMat) else x._rows)]
    else:
        c = _entry(x, K) if m == n else None
        rows = [[c if i == j or c is None else _entry(0, K) for j in range(n)] for i in range(m)]
    if any(v is None for r in rows for v in r):
        raise MagmaError("Illegal coercion", "'!'")
    return (_MModMat if isinstance(s, _MModSpace) else _MMatrix)(_sa.SR, rows, n)


def from_entries(s, x, pos):
    """s![c1, c2, ...] or s![row1, row2, ...] for the space s of matrices of residues or of real numbers, with Magma's
    errors."""
    m, n = s.nrows(), s.ncols()
    rows = len(x) > 0 and all(isinstance(r, (MSeq, MRange)) for r in x)
    # (as many members as entries: rows only if the matrix has one column, and each of them one entry)
    rows = rows and (len(x) != m * n or n == 1 and all(len(r) == 1 for r in x))
    if len(x) != (m if rows else m * n):
        raise MagmaError("Sequence argument length (%d) should be %d to be coerced into a matrix or vector" % (len(x), m if rows else m * n), "'!'", True, pos)
    if rows and any(len(r) != n for r in x):
        raise MagmaError("All sequences in sequence must have %d elements for coercion into this matrix" % n, "'!'", True, pos)
    out = []
    for i, r in enumerate(x if rows else [x]):
        for k, c in enumerate(r):
            # (a collection is no entry, not even [2], which Integers(m)!x takes)
            c = None if isinstance(c, (MSeq, MRange, MSet, MTuple, _m.MList)) else _entry(c, s._magma_ring)
            if c is None:
                where = "element %d of sequence %d" % (k + 1, i + 1) if rows else "sequence element %d" % (k + 1)
                raise MagmaError("Cannot coerce %s into the coefficient ring" % where, "'!'", True, pos)
            out.append(c)
    return (_MModMat if isinstance(s, _MModSpace) else _MMatrix)(_sa.SR, [out[i * n:(i + 1) * n] for i in range(m)], n)


def into_space(s, x):
    """s!x for the space s of matrices of residues or of real numbers, or _NOCOERCE; None for a space of others."""
    K = getattr(s, "_magma_ring", None)
    if K is None or K[0] not in ("M", "R"):
        return None
    if isinstance(s, _MModSpace) or getattr(s, "mod", False) or not isinstance(x, (_smat.Matrix, _MFFMat)) and s.nrows() != s.ncols():
        if type(x) is int and not x:
            # (the integer 0 alone goes into a module of matrices, as Magma's)
            return (_MModMat if isinstance(s, _MModSpace) else _MMatrix)(_sa.SR, [[_entry(0, K)] * s.ncols() for _ in range(s.nrows())], s.ncols())
        if not isinstance(x, (_smat.Matrix, _MFFMat)):
            return _m._NOCOERCE
    try:
        return into_ring(s, x)
    except MagmaError as e:
        if "not supported" in str(e):
            raise
        return _m._NOCOERCE


def lifted(x):
    """The matrix x of residues as one of the integers 0 .. m - 1."""
    return _MMatrix(_sa.ZZ, [[v.v for v in r] for r in x._rows], x.ncols())


def beside_element(e, x):
    """x like the matrix e, an element of a collection, where one of the two is of residues or of real numbers, or
    _NOCOERCE; None for other rings."""
    if not isinstance(e, _smat.Matrix):
        return None
    if e._base is _sa.SR:
        return into_space(Parent(e), x)
    if _residue_ring(x) is None:
        return None
    return lifted(x) if e._base is _sa.ZZ and (x.nrows(), x.ncols()) == (e.nrows(), e.ncols()) else _m._NOCOERCE


def residues_of(x):
    """Integers(m) for a matrix or a space of matrices over it, else None."""
    K = getattr(x, "_magma_ring", None) if isinstance(x, _smat.MatrixSpace_) else None
    return K[1] if K is not None and K[0] == "M" else _residue_ring(x)


def residue_inverse(A, R, op, pos):
    """The inverse of the square matrix A over R = Integers(m): that of the integers its entries lift to, whose
    determinant d is prime to m when A has one; the rational inverse's denominators divide d."""
    n = A.nrows()
    L = _MMatrix(_sa.QQ, [[_sa.QQ(v.v) for v in r] for r in A._rows], n)
    if math.gcd(int(L.det()), R.m) != 1:
        raise MagmaError("Argument 1 is not invertible", "'%s'" % op, True, pos)
    return _MMatrix(_sa.SR, [[R._magma_coerce(_Fraction(v)) for v in r] for r in L.inverse()._rows], n)


def _residue_ring(x):
    """Integers(m) for a matrix of its residues, else None."""
    if not isinstance(x, _smat.Matrix) or x._base is not _sa.SR:
        return None
    K = kind_of(x)
    return K[1] if K is not None and K[0] == "M" else None


def _beside_residues(c, R, x):
    """x as a matrix like c, one over R = Integers(m), where the two meet, as Magma 2.18-5: another matrix of c's shape
    over R or over the integers, or an integer beside a square one; else None."""
    if isinstance(x, _smat.Matrix):
        if (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()):
            return None
        S = _residue_ring(x)
        if S is not None:
            return x if S == R else None
        return into_ring(Parent(c), x) if x._base is _sa.ZZ else None
    return into_ring(Parent(c), x) if _int(x) and c.is_square() and not isinstance(c, _MModMat) else None


def residue_literal(items, kind):
    """The items of a literal, a matrix over Integers(m) among them, in its universe, or Magma's error."""
    c = next((x for x in items if _residue_ring(x) is not None), None)
    if c is None:
        return items
    R, out, first = _residue_ring(c), [], next(k for k, x in enumerate(items) if x is c)
    _admit_matrix_lifts(sum(1 for x in items if _int(x)), c.nrows(), c.ncols())
    for k, x in enumerate(items):
        y = x if x is _UNDEF or x is c else _beside_residues(c, R, x)
        if y is None:
            raise MagmaError("No valid universe containing all elements" if kind == "seq" else
                             "Cannot coerce argument %d into the universe" % (max(k, first) + 1), _UNIVERSE_FAIL[kind])
        out.append(y)
    return out


def residue_eq(a, b, op, pos):
    """a eq b, one of them a matrix over Integers(m) and the other one of its shape or an integer; None for others."""
    c, x = (a, b) if _residue_ring(a) is not None else (b, a)
    R = _residue_ring(c)
    if R is None or isinstance(x, _smat.Matrix) and (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()):
        return None
    y = _beside_residues(c, R, x)
    if y is None:
        if isinstance(x, _smat.Matrix):
            raise _m._incompatible("C", op, a, b, pos)
        return None
    return all(u == v for r, t in zip(c._rows, y._rows) for u, v in zip(r, t))


def _beside(op, M, c, first, algebra, J, pos, a, b):
    """The matrix M over the ring J beside the scalar c, by Magma's rules (2.18-5): c goes into J by value, else both go
    into the ring where the two meet, if M is of an algebra and nothing is divided. An algebra's +:= and the like go by
    the two rings alone."""
    o, L = op[0], _value_kind(c)
    mutate = op.endswith(":=") and algebra
    K, k = J, None if mutate else _in_ring(c, J)
    if k is None:
        if "R" in (J[0], L and L[0]) and "N" in (J[0], L and L[0]) and J[0] == "R" and not mutate:
            raise MagmaError("arithmetic of a matrix of real numbers and an irrational element of a number field is not supported yet",
                             "'%s'" % o, True, pos)
        K = _join(J, L) if L and (mutate or algebra and o != "/") else None
        if K == "PR":
            raise MagmaError("a matrix of polynomials over the real numbers is not supported yet", "'%s'" % o, True, pos)
        if K is None:
            raise _m._bad_types(op, (a, b), pos) if mutate else _m._incompatible("C", o, a, b, pos)
        k = _up(c, K)
    rows = M._rows if K is J else [[_up(v, K) for v in r] for r in M._rows]
    if o in "*/":
        if o == "/":
            k = _inverse(k, K, mutate, pos)
        rows = [[k * v for v in r] for r in rows]
    else:
        if o == "-" and first:
            k = -k
        elif o == "-":
            rows = [[-v for v in r] for r in rows]
        rows = [[v + k if i == j else v for j, v in enumerate(r)] for i, r in enumerate(rows)]
    R = K[1] if K[0] in "ZQN" else _sa.SR  # (what Matrix(...) gives those of the other rings)
    return (_MModMat if isinstance(M, _MModMat) else _MMatrix)(R, rows, M.ncols())


def over_matrix(c, M, op, pos):
    """c /:= M for a square matrix M over Z, Q or a finite field and a number, a residue or an element of a finite field c:
    c times M's inverse over the ring where the two meet, as Magma's (2.18-5), though it refuses c / M.  None for what the
    shared operations refuse, a matrix c among it (Magma's A /:= B is B^-1 * A)."""
    n, over_ff, ff, residue = M.nrows(), isinstance(M, _MFFMat), _is_ff(c), isinstance(c, _m._MResElt)
    if n != M.ncols() or isinstance(M, _MModMat) or over_ff and not M.is_algebra() or not (ff or residue or _m._num(c) and not isinstance(c, bool)):
        return None
    R = None if over_ff else M.base_ring()
    if residue and R is not _sa.ZZ or not (over_ff or R is _sa.ZZ or R is _sa.QQ):
        return None
    bad = MagmaError("Argument 1 is not invertible", "'%s'" % op, True, pos)
    if over_ff:
        try:
            N = _m._pow(M, -1, pos)
        except (MagmaError, ZeroDivisionError) as e:
            if "not supported" in str(e):
                raise
            raise bad
        return _m._mul(c, N, pos)
    F = _ffwrap(c.parent()) if ff else None
    N = _MMatrix(_sa.QQ, [[_sa.QQ(v) for v in r] for r in M._rows], n)
    m, d = F.p if F else c.R.m if residue else 0, _Fraction(N.det())
    if m and any(math.gcd(_Fraction(v).denominator, m) != 1 for r in N._rows for v in r):
        return None
    whole = type(c) is int and R is _sa.ZZ
    if d == 0 or m and math.gcd(d.numerator, m) != 1 or whole and d not in (1, -1):
        raise bad
    rows = N.inverse()._rows
    if not m:
        return _MMatrix(_sa.ZZ, [[c * int(v) for v in r] for r in rows], n) if whole else _MMatrix(_sa.QQ, [[_sa.QQ(c) * v for v in r] for r in rows], n)
    # (the entries' denominators divide a unit modulo m)
    lift = lambda v: int(_Fraction(v).numerator) * pow(int(_Fraction(v).denominator), -1, m) % m
    if F:
        return _MFFMat(F, _m._ffm_new(F, [[c * F.K(lift(v)) for v in r] for r in rows]).M)
    return _MMatrix(_sa.SR, [[c * _m._MResElt(lift(v), c.R) for v in r] for r in rows], n)


def _inverse(k, K, mutate, pos):
    n = _number(k)
    if K[0] in ("Z", "PZ"):
        r = k if n in (1, -1) else None
    elif K[0] == "M":
        r = _m._MResElt(pow(int(n), -1, K[1].m), K[1]) if math.gcd(int(n), K[1].m) == 1 else None
    else:
        r = None if n == 0 or isinstance(n, _m._sp.Polynomial) else 1 / k if K[0] in "RN" else _up(_Fraction(1) / n, K)
    if r is None:
        raise MagmaError("Argument 1 is not invertible" if mutate else "Argument 2 is not a unit", "'/%s'" % (":=" if mutate else ""), True, pos)
    return r


def beside_scalar(op, a, b, pos):
    """The matrix and the scalar a and b (one of each, in any order) under op, one of + - / and, for an element of a
    finite field, *, as Magma: the scalar goes into the matrix algebra by value, else both go where their rings meet;
    a module of matrices takes only products and units.  An algebra's +:= and the like go by the scalar's ring.
    None for what the shared operations do."""
    o, first = op[0], isinstance(a, _m._MATRICES)
    M, c = (a, b) if first else (b, a)
    ff, over_ff = _is_ff(c), isinstance(M, _MFFMat)
    if over_ff:
        algebra = M.is_algebra()
        if o == "/" and (ff or _m._num(c) and not isinstance(c, (bool, MReal))):
            if not first and algebra:
                raise _no_quotient("FldFin", pos)
            if first and c == 0:
                raise no_unit(op, algebra, pos)
        if not ff or _ffwrap(c.parent()) is M.F:
            return None
    else:
        R = M.base_ring()
        J, algebra = kind_of(M), M.is_square() and not isinstance(M, _MModMat)
        if not (ff or _value_kind(c)):
            return None
        if J is None or J[0] not in "ZQ":
            if J is None or not first and o == "/":
                return None
            if not algebra and o in "+-":
                return _bad(op, a, b, pos)
            return _beside(op, M, c, first, algebra, J, pos, a, b)
        R = M.base_ring()
        if op.endswith(":=") and algebra and (isinstance(c, MReal) or isinstance(c, _m._MResElt) and R is _sa.ZZ):
            return _beside(op, M, c, first, algebra, J, pos, a, b)
        if o == "*" and not (ff or isinstance(c, (MReal, _m._NFElt)) or isinstance(_number(c), _m._sp.Polynomial)):
            return None
        ring = isinstance(c, (_m._sp.Polynomial, _m._NFElt))
        if not (ff or ring or isinstance(c, (_m._MResElt, MReal)) or _m._num(c) and not isinstance(c, bool)):
            return None
    if not algebra and (o in "+-" or not first and o == "/"):
        return _bad(op, a, b, pos)
    apart = _m._incompatible("C", o, a, b, pos)
    if over_ff:
        K = _ffwrap(c.parent())
        if op.endswith(":=") and algebra:
            # (into the least common field, whatever the scalar's value is: A +:= GF(4)!1 is over GF(4))
            if K.p != M.F.p or _m._ff_unrelated(M.F, K):
                return _bad(op, a, b, pos)
            if M.F.n % K.n:
                M = _over(M, K, pos)
                return _combine(o, M, _ff_into(M.F, c), first, pos)
        k = _ff_into(M.F, c) if K.p == M.F.p else None
        if K.p != M.F.p:
            raise apart
        if k is None:
            if not algebra or _m._ff_unrelated(M.F, K):
                raise apart
            if o == "/":
                raise _no_quotient("FldFin", pos)
            M = _over(M, K, pos)
            k = _ff_into(M.F, c)
        c = k
        return _combine(o, M, c, first, pos)
    mutate = op.endswith(":=") and algebra
    if not first and o == "/":
        if R is _sa.QQ and isinstance(c, _m._MResElt):
            return _bad(op, a, b, pos)
        if R is _sa.QQ and _m._ext_type(c) == "RngUPolElt[RngInt]":
            raise apart
        raise _no_quotient("FldRat" if type(c) is int and R is _sa.QQ else _m._ext_type(c).replace("Elt", "", 1), pos)
    if isinstance(c, MReal):
        k = _whole(c) if R is _sa.ZZ else None
    else:
        v = _m._rational(c)  # (a number field's element that is one)
        k = None if mutate and ff or isinstance(v, _m._NFElt) else _m._into_zq(R, v)
    if k is not None and (not mutate or type(c) is int or R is _sa.QQ):
        if o == "*":
            return _m._scaled(M, _m._qelt(k), pos) if isinstance(c, (MReal, _m._NFElt)) else None
        if o == "/":
            if not k or R is _sa.ZZ and k not in (1, -1):
                raise no_unit(op, algebra, pos)
            return _m._scaled(M, _sa.QQ(1) / k if R is _sa.QQ else _m._qelt(k), pos) if k != 1 else M
        return _diagonal(R, M._rows, M, k, o, first)
    if ff and algebra:
        F = _ffwrap(c.parent())
        N = _over_field(M, F)
        if N is None:
            raise apart
        if o == "/" and not mutate:
            raise _no_quotient("FldFin", pos)
        return _combine(o, N, c, first, pos)
    if isinstance(c, _m._MResElt) or not algebra or R is _sa.QQ and _m._ext_type(c) == "RngUPolElt[RngInt]":
        raise apart
    if o == "*" and isinstance(c, _Fraction):
        return None
    if o == "/" and not (mutate and isinstance(c, _Fraction)):
        raise _no_quotient(_m._ext_type(c).replace("Elt", "", 1), pos)
    if isinstance(c, _Fraction):
        rows = [[_sa.QQ(v) for v in r] for r in M._rows]
        N = _m._MMatrix(_sa.QQ, rows, M.ncols())
        if o == "/":
            return beside_scalar("/", N, c, pos)
        return _diagonal(_sa.QQ, rows, M, _sa.QQ(c), o, first)
    return _beside(op, M, c, first, algebra, J, pos, a, b)


def _bad(op, a, b, pos):
    raise _m._bad_types(op, (a, b), pos)


def no_unit(op, algebra, pos):
    """Magma's error for a matrix divided by a scalar that has no inverse in its ring; an algebra's own for A /:= c."""
    if algebra and op == "/:=":
        return MagmaError("Argument 1 is not invertible", "'/:='", True, pos)
    return MagmaError("Argument 2 is not a unit", "'/'", True, pos)


def _no_quotient(ring, pos):
    return MagmaError("Arguments are not compatible\nArgument types given: AlgMatElt[%s], AlgMatElt[%s]" % (ring, ring), "'/'", True, pos)


def _diagonal(R, rows, M, k, o, first):
    """M + k, M - k or, with the scalar first, k - M, over the ring R."""
    if o == "-":
        if first:
            k = -k
        else:
            rows = [[-v for v in r] for r in rows]
    return _m._MMatrix(R, [[v + k if i == j else v for j, v in enumerate(r)] for i, r in enumerate(rows)], M.ncols())


def _over(M, K, pos):
    """The matrix M over the least field that holds its own and the field K."""
    return _m._add(M, _m._ffm_new(K, [[K.K(0)] * M.ncols() for _ in range(M.nrows())]), pos)


def _combine(o, M, c, first, pos):
    if o == "/":
        if c == 0:
            raise MagmaError("Argument 2 is not a unit", "'/'", True, pos)
        return _m._mul(M, 1 / c, pos)
    return {"+": _m._add, "-": _m._sub, "*": _m._mul}[o](*((M, c) if first else (c, M)), pos)


def text(M):
    """The matrix M, not over the integers or the rationals alone, as Magma prints it: the columns all of one width; real
    entries one space apart."""
    rows = [[(_m._inline(v), v) for v in r] for r in M._rows]
    if any(isinstance(v, MReal) for r in M._rows for v in r):
        return "\n".join("[" + " ".join(t for t, _ in r) + "]" for r in rows)
    long = lambda t, v: _long(v) if isinstance(v, _m._NFElt) else len(t)
    rows = [[(t, long(t, v)) for t, v in r] for r in rows]
    width = max(n for r in rows for _, n in r)
    return "\n".join("[" + " ".join(" " * (width - n) + t for t, n in r) + "]" for r in rows)


def _long(x):
    """The room Magma gives the number field element x in a matrix: that of 1/d*(...), d its denominator, though it
    prints 1/2*i and 3/2."""
    d = math.lcm(*(int(_Fraction(v).denominator) for v in x.list()))
    return len(_m._inline(x)) if d == 1 else len("1/%d*(%s)" % (d, _m._inline(x * d)))
