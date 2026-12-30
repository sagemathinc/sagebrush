"""Matrices and vectors over finite fields (and Z/nZ for the arithmetic), as
in Sage: matrix(GF(p), rows), MatrixSpace(GF(q), m, n), VectorSpace(GF(q),
n), vector(GF(q), entries); arithmetic, echelon form, rank, determinant,
inverse, kernels (left: kernel(), and right), solving, characteristic
polynomials, multiplicative orders, subspaces.  Gaussian elimination over
the field; printed as Sage prints them."""

import functools as _functools
import itertools
import json as _json
import sys as _sys
import random as _random
from math import gcd as _gcd

import _sage_ff as _ff
from fractions import Fraction as _F
from _parents import _is_expression
from _sage_matrix import _HEAP_SHARE, _frozen, _is_sr, _meet_symbolic, _symbolic_entry, _symbolic_equal, _integer_order, _integer_orders, _not_equal, _numpy_array, _ToNumPy, _of_numpy


def _sa():
    import sage_all
    return sage_all


def _is_ff(base):
    # finite fields, Z/nZ, and other exact fields with elements of their own
    # (QQbar, AA: _is_generic_field) whose matrices are Gaussian elimination
    return isinstance(base, (_ff.IntegerModRing_, _ff.FiniteField_ext)) or getattr(base, "_is_generic_field", False)


def _field_elements(base):
    """The elements of a finite field, for iterating over its vector
    spaces (refused beyond the entry limit rather than listed)."""
    q = int(base.order())
    if q > 1 << 22:
        raise NotImplementedError("iterating over a vector space over a field of %d elements is not available in sagebrush yet" % q)
    return list(base)


def _rdf_loaded():
    """The RDF/CDF module when it is loaded, else None: RDF and CDF live
    there, so a base or an element can be neither until it is (a matrix over
    GF(p) doesn't fetch mod-sage-rdf in the browser)."""
    return _sys.modules.get("_sage_rdf")


def _double_field(base):
    """Whether base is a numerical field of at most 53 bits (RDF, CDF, RR,
    CC, RealField(p) or ComplexField(p) for p <= 53), whose matrices' linear
    algebra numpy does in doubles.  A higher precision is done in the
    field's own arithmetic: numpy's doubles padded to 200 bits were a
    plausible wrong answer (RealField(200) 4 x 4 determinants, inverses,
    solutions and eigenvalues)."""
    if not getattr(base, "_numeric", False):
        return False
    prec = getattr(base, "precision", None)
    return not callable(prec) or int(prec()) <= 53


def _mpfr_field(base):
    """RealField(p) or ComplexField(p), RR and CC among them: _sage_realmat's."""
    return getattr(base, "_numeric", False) and type(base).__name__ in ("_RealField", "RealField_", "ComplexField_")


_EIGEN = frozenset(["eigenvalues", "eigenvectors_right", "eigenvectors_left", "right_eigenvectors", "left_eigenvectors"])


def _mp_field(base):
    """A numerical field of more than 53 bits (RealField(p), ComplexField(p))."""
    return getattr(base, "_numeric", False) and not _double_field(base)


def _directed(base):
    """A RealField with a directed rounding (rnd='RNDU', 'RNDD', 'RNDZ', 'RNDA')."""
    return getattr(base, "_numeric", False) and getattr(base, "_rnd", "RNDN") != "RNDN"


def _numpy_solve_field(base):
    """Whether det, inverse and solve_right go to numpy's doubles: a field of
    at most 53 bits rounding to nearest.  A directed rounding goes to the
    core and the field's own elimination, rounding as the field does:
    numpy's quotients rounded to nearest, so RealField(53, rnd='RNDU')'s
    solution of 3 x = 1 was below 1/3."""
    return _double_field(base) and not _directed(base)


def _field(base):
    return isinstance(base, _ff.FiniteField_ext) or getattr(base, "_is_generic_field", False) or (isinstance(base, _ff.IntegerModRing_) and base.is_field())


# ------------------------------------------------------------------ memory

def _heap_limit():
    # (pyjs: its heap limit; CPython: the machine's total; _capacity, D0)
    import _capacity
    return _capacity.heap_figure()


def _refusal(text, need, cap):
    """A guard's refusal: its text, with the enforced cap of this operation
    (limit_bytes), the need when known (need_bytes, else None) and the
    memory observed free (capacity: an observation, which decided
    nothing).  Item D0; D1 gives it its type and wording."""
    import _capacity
    e = NotImplementedError(text)
    e.need_bytes, e.limit_bytes, e.capacity = need, cap, _capacity.capacity()
    return e


def _entry_cost(base):
    """A conservative estimate of the heap one entry over base takes, in
    bytes, with its share of the working copies of an elementwise
    operation: measured in a 96 MiB heap as the largest n for which an n x
    n matrix of distinct entries and its sum with itself fit."""
    # (bytes: about 39 * 10^6 / n^2 for the largest such n, so that the
    # budget admits 0.8 n there; measured on sagebrush-3, Oct 16 2026: GF(p)
    # 512, GF(4) 314, GF(2^8) 245, RR 362, RealField(1000) 285, CDF 256,
    # ComplexField(1000) 221, QQ(sqrt2) 232, degree 4 199, degree 8 161,
    # AA with rational entries 210, with sqrt(2) 167, with 2^(1/5) + sqrt(3)
    # 162, QQbar 185; GF(2^127 - 1) 484, Zmod(2^400 + 1) 358, GF(2^16) 268,
    # GF(2^32) 221, GF(1009^6) 275)
    # (a ring of a module that isn't loaded can't be base: the checks below load none, so a matrix over GF(p) doesn't
    # fetch the number fields', QQbar's and RDF's parts of the library in the browser)
    import sys
    _sage_nf = sys.modules.get("_sage_nf")
    qb = sys.modules.get("_sage_qqbar")
    _sage_rdf = sys.modules.get("_sage_rdf")
    if isinstance(base, _ff.IntegerModRing_):
        return 150 + 2 * int(base.order()).bit_length() // 5
    if isinstance(base, _ff.FiniteField_ext):
        k = int(base.degree())
        c = 450 + 12 * k + 2 * int(base.characteristic()).bit_length() * k // 5
        return c if c > 660 else 660
    if _sage_rdf is not None and base is _sage_rdf.RDF:
        return 300
    if _sage_rdf is not None and base is _sage_rdf.CDF:
        return 610
    if _sage_nf is not None and isinstance(base, _sage_nf.NumberField_absolute):
        return 470 + 130 * int(base.degree())
    if qb is not None and (base is qb.QQbar or base is qb.AA):
        return 1500
    prec = getattr(base, "precision", None)
    if callable(prec):
        # (RealField(p) and ComplexField(p), RR and CC among them)
        bits = int(prec())
        return (590 + bits // 4) if "Complex" in type(base).__name__ else (290 + bits // 5)
    # (another field: the costliest above)
    return 1500


def _common_field(a, b):
    """The field where matrices over a and b meet, as Sage's coercion has
    it: a itself when b is the same field, QQbar for AA with QQbar, the
    numerical field for AA with one (its complex one for QQbar); None
    otherwise (refused, never computed over one of them)."""
    if a is b or a == b:
        return a
    import _sage_qqbar as qb
    if (a is qb.AA and b is qb.QQbar) or (a is qb.QQbar and b is qb.AA):
        return qb.QQbar
    if _num_kind(a) is not None and _num_kind(b) is not None:
        # (two numerical fields: their pushout, as Sage's: the lower
        # precision, the left one of RDF and RR or CDF and CC, complex when
        # either is; matrix(RDF)*matrix(CDF) is over CDF)
        return _num_pushout(a, b)
    if (a is qb.AA or a is qb.QQbar) and _num_kind(b) is not None or (b is qb.AA or b is qb.QQbar) and _num_kind(a) is not None:
        return _vector_pushout(a, b)
    return _cyclo_meet(a, b)


def _cyclo_meet(a, b):
    """The one of two cyclotomic fields that the other maps into, a when each does (Q(zeta_3) and
    Q(zeta_6)), as Sage, and the same for the fields of a chain of changed generators; None otherwise, and
    for other rings."""
    import sys
    nf = sys.modules.get("_sage_nf")
    if nf is None:
        return None
    maps = lambda S, K: nf._cyclo_maps(S, K) or nf._more()._chained(S, K)
    return a if maps(b, a) else b if maps(a, b) else None


def _never_meets(P, B):
    """Whether Sage's coercion finds no common parent for a scalar over P
    and a matrix over the finite ring B (GF(q) or Z/n), as observed in Sage
    10.10: a Z/m coprime to B's order (Z/1 too), an extension field that
    _mod_pushout does not meet with B, a real or complex
    numerical field, the symbolic ring, and polynomials over QQ or over a
    finite ring of order coprime to B's.  Integers, ZZ[x], and the rings
    that do meet B are not among them."""
    import _sage_poly
    n = int(B.order())
    if isinstance(P, _ff.IntegerModRing_):
        return _gcd(P._n, n) == 1
    if isinstance(P, _ff.FiniteField_ext):
        return _mod_pushout(P, B) is None
    if _ring_class(P) == "num" or _is_sr(P):
        return True
    if type(P) is _sage_poly.PolynomialRing_:
        return P.base_ring() is _sa().QQ
    if isinstance(P, _ff.PolynomialRing_ff_):
        return _rel_base(P.base_ring()) or _gcd(int(P.base_ring().order()), n) == 1
    return False


_NOT_GIVEN = object()


def _own_poly(f):
    """The polynomial f over an inexact field as an element of Sage's
    polynomial ring there, whose elements have roots and compare."""
    K = f.parent().base_ring()
    if not getattr(K, "_numeric", False):
        return f
    return _sa().PolynomialRing(K, f.parent().variable_name())(f.list())


def _mod_ring(R):
    """Whether R is GF(q) or Z/nZ: the rings whose meeting matrix and
    scalar arithmetic models (_meet, _pushout, _mod_pushout)."""
    return isinstance(R, (_ff.IntegerModRing_, _ff.FiniteField_ext))


def _meet(a, b):
    """Where matrices over a and b meet for arithmetic: _common_field, and
    for two rings of GF(q) and Z/nZ their common ring as Sage's coercion
    has it (_mod_pushout: Z/m and Z/n in Z/gcd(m, n), the smaller one when
    one order divides the other, GF(p) over Z/p, GF(p^k) over Z/n when p
    divides n); None otherwise (FFMatrix's examples).
    """
    F = _common_field(a, b)
    if F is None and _mod_ring(a) and _mod_ring(b):
        F = _mod_pushout(a, b)
    if F is None and _nf_base(a if _num_kind(b) else b) and _num_kind(b if _num_kind(b) else a):
        F = _embedded_field(a, b) if _num_kind(b) else _embedded_field(b, a)
    return F


def _embedded_field(K, P):
    """The numerical field P, or its complex one for a field that is not real, where the number field K meets it
    by its embedding; None without one."""
    from _sage_nf_numeric import meeting_field
    return meeting_field(K, P)


def _numerical_pair(a, b):
    """Whether a and b are two different numerical fields (RDF, CDF, RR, CC,
    RealField(p), ComplexField(p))."""
    return a is not b and _num_kind(a) is not None and _num_kind(b) is not None


def _check_field_work(R, products, what):
    # Products in the elimination loop are sequential. Only one multiply
    # and subtraction are live in addition to the admitted augmented matrix.
    if products:
        from _sage_matrix import _check_allocation
        _check_allocation(what, 3 * _entry_cost(R), _heap_limit() // _HEAP_SHARE, "field arithmetic")


def _admit_size(base, m, n, factor=1):
    """(m, n) after checking that an m x n matrix over base, times factor
    for an operation's larger working matrix, fits this process's budget
    for one matrix: the memory guard's SagebrushMemoryError (item D), before
    anything is built, if not; its allowance is the budget, 1/_HEAP_SHARE
    of the heap."""
    from _sage_matrix import _dimensions, _ROW_BYTES
    m, n = _dimensions(m, n)
    need = m * (n * _entry_cost(base) if n else _ROW_BYTES) * factor
    limit = _heap_limit()
    if need > limit // _HEAP_SHARE:
        import _capacity, _memguard
        e = _memguard.memory_guard("A %d x %d matrix over %r%s" % (m, n, base, " with its working space" if factor > 1 else ""),
                                   need, limit // _HEAP_SHARE, "one matrix")
        # (D0's record beside D1's fields: the memory observed free, which decided nothing)
        e.capacity = _capacity.capacity()
        raise e
    return m, n


def _alg_base(base):
    # (QQbar and AA are _sage_qqbar's: if it isn't loaded, base is neither, and it isn't loaded for the question)
    import sys
    qb = sys.modules.get("_sage_qqbar")
    return qb is not None and (base is qb.QQbar or base is qb.AA)


class _AlgCharge:
    """The running charge of a matrix's entries over QQbar or AA: each
    entry, and each distinct number field once (_sage_qqbar._heap_units),
    against the budget for one matrix.  A charge per entry alone admitted
    100 x 100 entries sqrt(k) + sqrt(3), each in its own degree-4 field,
    which ran a 96 MiB heap out (2290 to 9300 units an entry where 1500
    was charged).  Rows are charged as they are made, so a refusal comes
    within one row of the budget and nothing is kept."""

    def __init__(self, base):
        self.base, self.seen, self.total = base, set(), 0
        self.limit = _heap_limit() // _HEAP_SHARE

    def row(self, r):
        import _sage_qqbar as qb
        for x in r:
            self.total += qb._heap_units(x, self.seen)
        if self.total > self.limit:
            mib = 1 << 20
            raise _refusal("a matrix over %r of these algebraic numbers needs more than sagebrush's budget of %d MiB for one matrix (1/%d of this process's %d MiB heap): each entry, and each of their number fields, counts" % (
                self.base, self.limit // mib, _HEAP_SHARE, _heap_limit() // mib), None, self.limit)
        return r


def _nf_base(base):
    # (a number field is _sage_nf's: if it isn't loaded, base is none)
    import sys
    nf = sys.modules.get("_sage_nf")
    return nf is not None and isinstance(base, nf.NumberField_absolute)


def _rel_base(base):
    """Whether base is a relative number field (K.extension(f), _sage_nf_relative's)."""
    import sys
    rel = sys.modules.get("_sage_nf_relative")
    return rel is not None and isinstance(base, rel.NumberField_relative)


def _tower_over(L, K):
    """Whether K is a base field of L, at any depth."""
    rel = _sys.modules.get("_sage_nf_relative")
    return rel is not None and rel._below(L, K)


def _nf_ring(base):
    return _nf_base(base) or _rel_base(base)


def _nf():
    """lib/_sage_ffmat_nf.py, loaded on first use: vectors and matrices over
    number fields beside other rings, and slice assignment."""
    import _sage_ffmat_nf
    return _sage_ffmat_nf


def _matrix_ring(R, S, op):
    """_nf's _matrix_ring, which only number fields and rings not modelled here need."""
    if R is S or R == S:
        return R
    return _nf()._matrix_ring(R, S, op) if {"nf", None} & {_ring_class(R), _ring_class(S)} else _vector_pushout(R, S)


def _in_matrix_ring(P, x):
    return _nf()._in_matrix_ring(P, x) if type(x).__name__ == "NumberFieldElement" else P(x)


def _sr_entry(x):
    """x in SR when it is an element of a number field with an embedding, else x."""
    nf = _sys.modules.get("_sage_nf")
    return _sa().SR(x) if nf is not None and isinstance(x, nf.NumberFieldElement) and nf._nf_embedded(x._K) else x


def _over(K, entries):
    """The vector over K of entries: an FFVector, or a Vector over SR."""
    return FFVector(K, entries) if not _is_sr(K) else _nf()._sr_vector(entries)


def _matrix_times_vector(M, v, left):
    """M * v (v * M when left) for a matrix M over ZZ, QQ or SR and an
    FFVector v, in the ring where they meet, as Sage; TypeError where there
    is none or the sizes differ."""
    # (over ZZ in every ring, GF(q) too; over QQ in characteristic 0)
    B = v._base
    if (M._base is _sa().ZZ or M._base is _sa().QQ and B.characteristic() == 0) and (M.nrows() if left else M.ncols()) == len(v._e):
        # (by shape: a matrix with no rows keeps its columns)
        A = matrix(B, M.nrows(), M.ncols(), [x for r in M._rows for x in r])
        return A._vecmat(v) if left else A * v
    return _nf()._matrix_times_vector(M, v, left)


def _residue_product(A, scalar, divide=False):
    if not isinstance(A, (FFVector, FFMatrix)) or not _nf_base(A._base):
        return None
    from _sage_nf_more import _residue_action
    if isinstance(scalar, (_ff.IntegerMod, _ff.FiniteFieldElement)):
        Q, scale = _residue_action(A._base, scalar, divide)
    elif type(scalar).__name__ in ("Polynomial_ff", "MPolynomial", "Series") and _mod_ring(scalar.base_ring()):
        from _sage_nf_more import _module_residue_action
        Q, scale = _module_residue_action(A._base, scalar, divide, isinstance(A, FFMatrix))
    else:
        return None
    if isinstance(A, FFVector):
        return FFVector(Q, map(scale, A._e))
    return FFMatrix(Q, (map(scale, row) for row in A._rows), A._ncols)


def _nf_divide(A, B):
    """A / B for a matrix B (A a matrix or a vector) when one of them, over
    SR, is read over the number field of its entries (_nf_view); else None."""
    from _sage_matrix import Matrix
    if not isinstance(B, (FFMatrix, Matrix)):
        return _residue_product(A, B, True)
    if _sa().SR not in (A.base_ring(), B.base_ring()):
        return None
    C, D = _nf()._nf_view(A), _nf()._nf_view(B)
    return None if C is A and D is B else C / D


def _immutable(f):
    """The method f with the vector it returns, or each of a list of them,
    immutable, as Sage hands them out (a space's basis and zero)."""
    @_functools.wraps(f)
    def g(self):
        v = f(self)
        for x in v if isinstance(v, list) else (v,):
            _frozen(x)
        return v
    return g


def _int_heap(v):
    # (a Python int's bytes: a header and 30-bit digits in CPython, about the
    # same in pyjs's BigInts)
    return 32 + v.bit_length() // 7


def _nf_texts():
    """A function that gives the text of a number field's element, each of the
    first few thousand different ones written out once: matrices repeat theirs."""
    same, known = {}, {}

    def text(x):
        s = same.get(id(x))
        if s is not None:
            return s[1]
        # (the slots of a Fraction: its properties take three times as long)
        cs = x._c
        key, d = tuple([c._numerator for c in cs]), [c._denominator for c in cs]
        old = known.get(key)
        s = old[1] if old is not None and old[0] == d else repr(x)
        if old is None and len(known) < 4096:
            known[key] = d, s
        if len(same) < 4096:
            same[id(x)] = x, s  # (with x, so that no other object gets its id)
        return s
    return text


def _algebraic_texts(render=repr):
    """The same for the numbers of AA and QQbar, whose text by render depends on their field, their coordinates in it
    and the interval they are printed from.  (The matrix keeps the numbers alive, so that an id stays theirs.)"""
    from _sage_qqbar import AlgebraicNumber
    same, known = {}, {}

    def text(x):
        s = same.get(id(x))
        if s is None:
            if not isinstance(x, AlgebraicNumber) or hasattr(x, "_isolation"):
                return render(x)
            c = x._interval
            key = id(x._gen), x._gauss, x._explicit_unit, tuple(x._c), c and (c.re.lo, c.re.hi, c.im.lo, c.im.hi)
            s = known.get(key)
            if s is None:
                s = render(x)
                if len(known) < 4096:
                    known[key] = s
            if len(same) < 4096:
                same[id(x)] = s
        return s
    return text


class _NFCharge:
    """The running charge of a matrix's entries over a number field: each
    entry's share by degree (_entry_cost), and the numerators and
    denominators of its coordinates, twice (the entry and an elementwise
    operation's working copy), against the budget for one matrix.  The
    charge by degree alone admitted a 32 x 32 matrix over QQ(sqrt 2) of
    32769-bit coordinates at 747,520 bytes, whose numerators alone retain
    4.5 MB.  Rows are charged as they are made, so a refusal comes within
    one row of the budget and nothing is kept."""

    def __init__(self, base):
        self.base, self.total = base, 0
        self.unit = _entry_cost(base)
        self.limit = _heap_limit() // _HEAP_SHARE

    def row(self, r):
        sizes = {}  # (one object at many places in a row is measured once, and charged at each)
        for x in r:
            kept = sizes.get(id(x))
            if kept is not None and kept[0] is x:
                t = kept[1]
            else:
                t = self.unit
                for c in x._c:
                    t += 2 * (_int_heap(c.numerator) + _int_heap(c.denominator))
                sizes[id(x)] = x, t  # (with x: see str())
            self.total += t
        if self.total > self.limit:
            # (the memory guard's refusal, as _admit_size's: the charge so far
            # is the need it names, a lower bound of the whole matrix's)
            import _capacity, _memguard
            e = _memguard.memory_guard("A matrix over %r of these entries (each entry's coordinates count, by their size)" % (self.base,),
                                       self.total, self.limit, "one matrix")
            e.capacity = _capacity.capacity()
            raise e
        return r


def _entry_charge(base):
    """The running charge of a matrix's entries over base, row by row, where
    the entries' sizes vary beyond what base alone says (AA and QQbar: their
    fields; a number field: its coordinates' heights); None otherwise."""
    if _alg_base(base):
        return _AlgCharge(base)
    if _nf_base(base):
        return _NFCharge(base)
    return None


def _admit_vector(base, n, factor=1, allowance=None):
    """Check the size of a vector and its working copies before allocation."""
    from _sage_matrix import _vector_dim
    n = _vector_dim(n)
    need = n * factor * _entry_cost(base)
    if allowance is None:
        allowance = _heap_limit() // _HEAP_SHARE
    if need > allowance:
        import _capacity, _memguard
        what = "A vector of %d entries over %r%s" % (
            n, base, " with its working space" if factor > 1 else "")
        e = _memguard.memory_guard(what, need, allowance, "one vector")
        e.capacity = _capacity.capacity()
        raise e
    return n


def _admitted_entries(base, entries):
    """Read the entries within the heap budget, including the working copy."""
    from _sage_matrix import _bounded_list
    if type(entries) in (list, tuple, range) or isinstance(entries, FFVector):
        n = _admit_vector(base, len(entries))
        return _bounded_list(entries, n)
    allowance = _heap_limit() // _HEAP_SHARE
    cap = allowance // (2 * _entry_cost(base))
    try:
        return _bounded_list(entries, cap)
    except ValueError as e:
        if str(e) != "more than %d entries" % cap:
            raise
        _admit_vector(base, cap + 1, 2, allowance)


def _admitted_rows(base, rows, ncols=None, loose=False, structural=True):
    """The rows of a matrix over base, each a list (_read_rows; loose:
    _bounded_rows, whose rows may be vectors or single entries), read no
    further than the budget for one matrix allows.  When the rows are
    lists or tuples their lengths are known without reading anything, so
    Sage's structural error for ragged rows comes before the budget (astra's
    CORR-21A-1); other rows (an iterator, vectors) are counted as they are
    read, so that an iterator cannot make more than the budget first
    (daybreak2's HARD-21A-1).  structural=False: always counted as read,
    with no check of the lengths (a subspace's generators)."""
    from _sage_matrix import _read_rows, _bounded_rows
    reader = _bounded_rows if loose else _read_rows
    if structural and type(rows) in (list, tuple) and all(type(r) in (list, tuple) for r in rows):
        n = ncols if ncols is not None else (len(rows[0]) if rows else 0)
        for r in rows:
            if len(r) != n:
                raise ValueError("the rows of a matrix must all have %d entries" % n)
        _admit_size(base, len(rows), n)
        return reader(rows, max(len(rows) * n, len(rows)))
    # (the rows as read and the matrix converted from them live together:
    # factor 2.  The readers above take up to limit rows before counting
    # their entries, so 83887 rows of 512 floats were read for a budget of
    # 83886 entries and ran V8 out of memory: the hardening review's HARD-5B6-1.  Here
    # each row is counted as it is read, an empty row as one entry.)
    cap = _heap_limit() // _HEAP_SHARE // (2 * _entry_cost(base))
    from _sage_matrix import _bounded_list
    if isinstance(rows, (str, bytes)):
        raise TypeError("%r is not a list of rows" % (rows,))
    def refuse():
        mib, limit = 1 << 20, _heap_limit()
        return _refusal("a matrix over %r of more than %d entries, as they are read, needs more than sagebrush's budget of %d MiB for one matrix (1/%d of this process's %d MiB heap)" % (
            base, cap, limit // _HEAP_SHARE // mib, _HEAP_SHARE, limit // mib), None, limit // _HEAP_SHARE)
    out, used = [], 0
    for r in iter(rows):
        if loose and not (isinstance(r, (list, tuple)) or (hasattr(r, "__iter__") and not isinstance(r, str) and not getattr(r, "_sb_ring_element", False)) or type(r).__name__ in ("Vector", "FFVector")):
            r = [r]
        elif isinstance(r, str):
            raise TypeError("a row of a matrix must be a list, not a string")
        else:
            try:
                r = _bounded_list(r, cap - used, total=cap)
            except ValueError as e:
                # (the row itself is past the budget: refused at once, the
                # row, a generator perhaps, not touched again: the correctness review's
                # CORR-03D-1)
                if str(e).startswith("more than %d " % cap):
                    raise refuse()
                raise
        used += len(r) or 1
        if used > cap:
            raise refuse()
        out.append(r)
    return out


# ------------------------------------------------------------------ vectors

def _strict_base(B):
    """Whether scalars meet matrices over B by Sage's canonical coercion
    (finite fields, Z/nZ, number fields, QQbar, AA) rather than by
    conversion (RDF, RR, CC, ...)."""
    import _sage_qqbar as qb
    if isinstance(B, (_ff.IntegerModRing_, _ff.FiniteField_ext)) or B is qb.QQbar or B is qb.AA:
        return True
    return _nf_ring(B)


def _is_residue(o):
    """Whether o is an element of a finite field or Z/n (_sage_ff is loaded if there is one)."""
    ff = _sys.modules.get("_sage_ff")
    return ff is not None and isinstance(o, (ff.IntegerMod, ff.FiniteFieldElement))


def _admit(B, o):
    """o as an element of B when Sage coerces it into B, else None.  Over
    the strict bases (_strict_base) that is an integer, a rational in
    characteristic 0, an element of B, or an AA element for QQbar: a float
    is never admitted (identity_matrix(GF(7), 2) == 1.5 was True and + 1.5
    added 1, the float truncated) nor an element of another field (GF(5)
    in GF(7)), astra's CORR-BD3-1.  Other bases convert as before."""
    # (None first: isinstance(None, Fraction) below raised, so A == None was
    # a TypeError: the correctness review's CORR-8F9-2)
    if o is None or isinstance(o, (list, tuple, str, dict)) or getattr(o, "_is_ffmatrix", False) or isinstance(o, FFVector):
        return None
    if not _strict_base(B):
        k = _num_kind(B)
        if _inexact_field(B, o) is not B:
            return None  # (they meet in another field: _pushout)
        P = _scalar_parent(o) if k is not None and not isinstance(o, int) else None
        if _mod_ring(P):
            # (an element of GF(q) or Z/n meets no real or complex field in
            # Sage: vector(RR, [1, 0]) * GF(5)(2) is its TypeError; B(o) made
            # it the real number 2.0)
            return None
        if _nf_ring(P):
            return None  # _pushout checks the place even for rational elements
        if k is not None and not k[0] and _complex_kind(o) is not None:
            # (a complex number meets a real numerical matrix in the complex
            # field, CDF(0)*matrix(RDF, ...) over CDF as Sage: _pushout; not
            # converted into the real field, which dropped a zero imaginary part)
            return None
        if k is not None and _is_residue(o):
            return None  # (a residue is no real number: matrix(RR, [[1]])*GF(11)(3) was over RR)
        try:
            return B(o)
        except (TypeError, ValueError):
            return None
    if isinstance(o, int):
        return B(int(o))
    if isinstance(o, (float, complex)):
        return None
    if isinstance(o, _F) or type(o).__name__ == "Rational":
        return B(o) if B.characteristic() == 0 else None
    par = getattr(o, "parent", None)
    if callable(par):
        try:
            P = par()
        except Exception:
            return None
        import _sage_qqbar as qb
        if P is B or P == B or (B is qb.QQbar and P is qb.AA):
            return B(o)
        if type(P).__name__ == "Order" and P.number_field() is B:
            # (an element of one of the field's orders)
            return B(o)
        if _nf_ring(B) and _nf_ring(P) and _nf()._nf_pushout(B, P) is B:
            return B(o)
    return None


def _inexact_field(B, o):
    """The field where a matrix or vector over B, a real or complex field,
    meets the number o of another such field: B when o's field coerces into
    B (its precision is at least B's, and it is real or B is complex), else
    the one of the lower precision, complex when either is, and RDF or CDF
    only for two doubles; of two roundings the first in the order RNDN,
    RNDZ, RNDU, RNDD.  B for every other o.

    EXAMPLES::

        sage: A = matrix(RealField(80), [[2**54 + 1]]); B = A*RR(1); B.base_ring(), B[0, 0] - 2**54
        (Real Field with 53 bits of precision, 0.000000000000000)
        sage: (A/RealField(20)(1)).base_ring(), (A + RealField(100)(1)).base_ring()
        (Real Field with 20 bits of precision, Real Field with 80 bits of precision)
        sage: (matrix(RealField(80, rnd='RNDU'), [[1]])*RealField(60, rnd='RNDD')(1)).base_ring()
        Real Field with 60 bits of precision and rounding RNDU
    """
    sa, P = _sa(), _scalar_parent(o)
    kb, kp = _inexact_kind(B), None if P is None else _inexact_kind(P)
    if kb is None or kp is None:
        return B
    (cb, db, pb), (cp, dp, pp) = kb, kp
    if pp >= pb and (cb or not cp):
        return B
    c, p = cb or cp, min(pb, pp)
    if db and dp:
        return sa.CDF if c else sa.RDF
    if c:
        return sa.ComplexField(p)
    rnd = min((getattr(F, "_rnd", "RNDN") for F in (B, P)), key=("RNDN", "RNDZ", "RNDU", "RNDD").index)
    return sa.RealField(p) if rnd == "RNDN" else sa.RealField(p, rnd=rnd)


def _pushout(B, o):
    """The field where a matrix over QQbar or AA and the scalar o meet when
    o is not admitted into B (as Sage: a float with AA gives RDF and with
    QQbar CDF, RR gives RR or CC, a QQbar element with AA gives QQbar),
    else None."""
    import _sage_qqbar as qb
    if isinstance(o, int):
        return None
    if _mod_ring(B):
        # (a scalar over another GF(q) or Z/m: the common ring, as Sage's
        # coercion has it, _mod_pushout; GF(3)(2) * matrix(Zmod(12), ...) is
        # over GF(3), Zmod(9)(2) * matrix(Zmod(12), ...) over Z/3)
        # (but Sage refuses a scalar over Z/1 with a matrix over any other
        # ring, though the matrices meet in Z/1: Zmod(1)(0) * matrix(Zmod(12),
        # ...) is its TypeError, Zmod(12)(5) * matrix(Zmod(1), ...) is over Z/1)
        P = _scalar_parent(o)
        if P is None or P is B or not _mod_ring(P) or (isinstance(P, _ff.IntegerModRing_) and P._n == 1) or _other_prefix(B, P):
            return None
        return _mod_pushout(B, P)
    if B is not qb.QQbar and B is not qb.AA:
        # a real numerical field and a complex number: the complex field, a
        # double one when both are doubles (RDF with CDF or a Python complex
        # is CDF, as Sage), else ComplexField of the lower precision (RR or
        # RDF with CC is CC)
        if _nf_ring(B):
            # (a scalar of a larger number field, or of AA or QQbar: that field)
            import _sage_matrix
            P = _sage_matrix._inexact_parent(o)
            if P is not None:
                return _embedded_field(B, P)
            P = _scalar_parent(o)
            if P is None or P is B or not (_nf_ring(P) or P is qb.QQbar or P is qb.AA):
                return None
            return _vector_pushout(B, P)
        k, c = _num_kind(B), _complex_kind(o)
        if k is not None and _nf_ring(P := _scalar_parent(o)):
            return _embedded_field(P, B)
        F = _inexact_field(B, o)
        if F is not B:
            return F
        if k is None or k[0] or c is None:
            return None
        import _sage_rdf
        if k[1] and c[0]:
            return _sage_rdf.CDF
        return _sa().ComplexField(min(k[2], c[1]))
    par = getattr(o, "parent", None)
    P = None
    if callable(par):
        try:
            P = par()
        except Exception:
            return None
    if B is qb.AA and P is qb.QQbar:
        return qb.QQbar
    name = type(o).__name__
    is_c = isinstance(o, complex) or name in ("ComplexDoubleElement", "ComplexNumber", "ComplexNumberMP")
    is_r = not is_c and (isinstance(o, float) or name in ("RealNumberMP", "_RealLiteralMP"))
    if not (is_c or is_r):
        return None
    import _sage_rdf
    F = P if P is not None else (_sage_rdf.CDF if is_c else _sage_rdf.RDF)
    if B is qb.QQbar and is_r:
        F = _sage_rdf.CDF if F is _sage_rdf.RDF else _sa().ComplexField(F.prec())
    return F


def _complex_kind(o):
    """(double, bits) when o is a complex number (a Python complex, or an
    element of CDF, CC or ComplexField(p)), else None; by its exact type."""
    import _sage_real, _sage_matrix
    t = type(o)
    R = _rdf_loaded()
    if t is complex or (R is not None and t is R.ComplexDoubleElement):
        return (True, 53)
    if t is _sage_matrix.ComplexNumber:
        return (False, 53)
    if t is _sage_real.ComplexNumberMP:
        return (False, o.prec())
    return None


# ------------------------------------------------------------------ vector parents

def _num_kind(R):
    """(complex, double, bits) for the numerical fields (RDF, CDF, RR, CC,
    RealField(p) and ComplexField(p) rounding to nearest), else None."""
    import _sage_real
    sa = _sa()
    D = _rdf_loaded()
    if D is not None and (R is D.RDF or R is D.CDF):
        return (R is D.CDF, True, 53)
    if R is sa.RR or R is sa.CC:
        return (R is sa.CC, False, 53)
    if isinstance(R, _sage_real.RealField_) and R._rnd == "RNDN" and not R._rr_internal:
        return (False, False, R._prec)
    if isinstance(R, _sage_real.ComplexField_):
        return (True, False, R._prec)
    return None


def _real_numeric_kind(R):
    """The precision of a real numerical field (RDF, RR, RealField(p) with
    any rounding), else None."""
    import _sage_real
    D = _rdf_loaded()
    if (D is not None and R is D.RDF) or R is _sa().RR:
        return 53
    if isinstance(R, _sage_real.RealField_) and not R._rr_internal:
        return R._prec
    return None


def _exactly_consistent(aug, base, n):
    """Whether [A | b] (rows aug, A's n columns) over a real numerical field
    is a consistent system of its entries' exact values: Sage returns a
    solution unchecked there; Sagebrush raises only for an inconsistent
    system (sage-tests/test_realfield_matrix.deviations.md)."""
    if not getattr(base, "_numeric", False) or not all(hasattr(x, "exact_rational") for r in aug for x in r):
        return False
    sa = _sa()
    q = [[x.exact_rational() for x in r] for r in aug]
    return sa.matrix(sa.QQ, q).rank() == sa.matrix(sa.QQ, [r[:n] for r in q]).rank()


def _real_part_field(C):
    """The real field under a complex numerical one: RDF under CDF, RR under
    CC, RealField(p) under ComplexField(p)."""
    D = _rdf_loaded()
    sa = _sa()
    if D is not None and C is D.CDF:
        return D.RDF
    if C is sa.CC:
        return sa.RR
    return sa.RealField(_num_kind(C)[2])


def _algebraic(R):
    """Whether R is AA or QQbar."""
    q = _sys.modules.get("_sage_qqbar")
    return q is not None and (R is q.AA or R is q.QQbar)


def _ring_class(R):
    """What sagebrush models of R's coercions into other rings: "ZZ", "QQ",
    "mod" (GF(q), Z/nZ), "AA", "QQbar", "num", "nf", "rel" (a relative number field), "SR", else None."""
    import _sage_qqbar as qb, _sage_nf
    sa = _sa()
    if R is sa.ZZ:
        return "ZZ"
    if R is sa.QQ:
        return "QQ"
    if isinstance(R, (_ff.IntegerModRing_, _ff.FiniteField_ext)):
        return "mod"
    if R is qb.AA:
        return "AA"
    if R is qb.QQbar:
        return "QQbar"
    if _num_kind(R) is not None:
        return "num"
    if isinstance(R, _sage_nf.NumberField_absolute):
        return "nf"
    if _rel_base(R):
        return "rel"
    if _is_sr(R):
        return "SR"
    return None


def _mod_pushout(R, S):
    """The common ring of GF(q) or Z/nZ R and S: Z/mZ and Z/nZ meet in
    Z/gcd(m, n)Z (GF(p) when either is GF(p) of that size), a prime field
    in its extension; None (Sage's TypeError) otherwise."""
    import math
    ext = [isinstance(X, _ff.FiniteField_ext) for X in (R, S)]
    if ext[0] and ext[1]:
        # (GF(4) and GF(16), by their default generators: the larger one, as
        # Sage, GF(4) and GF(8): GF(64); not GF(4, 'b') and GF(16, 'c'))
        return _ff._ff_common(R, S)
    if ext[0] or ext[1]:
        E, Z = (R, S) if ext[0] else (S, R)
        # (Z/1 meets no extension field in Sage, nor any Z/n not divisible
        # by its characteristic)
        return E if Z._n % E._p == 0 else None
    g = math.gcd(R._n, S._n)
    if g == 1:
        # (Z/1Z meets every Z/nZ, but not GF(p); GF(5) and GF(7) do not meet)
        if R._is_gf or S._is_gf:
            return None
        return R if R._n == 1 else S if S._n == 1 else None
    for X in (R, S):
        if X._n == g and X._is_gf:
            return X
    for X in (R, S):
        if X._n == g:
            return X
    return _ff.IntegerModRing(g)


def _other_prefix(R, S):
    """Whether a scalar over the field S meets no matrix over the smaller field
    R, though matrices over the two meet: Sage finds the matrices over a larger
    field only for fields made with one prefix.

    EXAMPLES::

        sage: A = matrix(GF(4, prefix='t'), [[1]]); B = matrix(GF(4), [[1]]); c = GF(16)(1)
        sage: A == c, B == c, A == matrix([[c]])
        (False, True, True)
    """
    return isinstance(R, _ff.FiniteField_ext) and isinstance(S, _ff.FiniteField_ext) and S is not R and S._prefix != R._prefix and not _ff._ff_embeds(S, R)


def _num_pushout(R, S):
    """Where two numerical fields meet, as Sage's coercion finds it: the
    lower precision (of RDF and RR, or CDF and CC, the left one), and
    complex when either is (CDF with a real field of at least 53 bits,
    else ComplexField of the lower precision: RDF and ComplexField(100)
    give CC, CDF and RealField(24) ComplexField(24))."""
    (cr, dr, pr), (cs, ds, ps) = _num_kind(R), _num_kind(S)
    if cr == cs:
        return R if pr <= ps else S
    C = R if cr else S
    if (dr if cr else ds) and min(pr, ps) >= 53:
        return C
    return _sa().ComplexField(min(pr, ps))


def _complexified(R):
    D = _rdf_loaded()
    sa = _sa()
    if D is not None and R is D.RDF:
        return D.CDF
    if R is sa.RR:
        return sa.CC
    k = _num_kind(R)
    return R if k[0] else sa.ComplexField(k[2])


def _entries_equal(rows, others):
    """Whether two vectors agree entry by entry in the entries' own comparison, a fraction with denominator 1 as
    its numerator.  A Laurent series takes the other side's entry, whichever side it is on."""
    flat = lambda x: x.numerator() if type(x).__name__ == "FractionFieldElement" and x.denominator() == 1 else x
    return all(bool(flat(v) == flat(u) if getattr(_sa().parent(v), "_laurent", False) else flat(u) == flat(v))
               for u, v in zip(_entries(rows), _entries(others)))


def _without_common_vectors(B, S):
    """Whether Sage has no vectors over a ring that takes Laurent series over B and elements of S, for the real
    algebraic numbers beside a ring that needs an extension of the series' coefficients."""
    sa = _sa()
    AA = sa.AA
    if (B is AA) == (S is AA) or type(S).__name__ == "SeriesRing_":
        return False
    if S is AA:
        return B is not sa.QQbar and B.is_exact()
    C = S.base_ring() if type(S).__name__.startswith("PolynomialRing") else S
    return C is sa.QQbar or not C.is_exact()


def _never_meet(R, S):
    """Whether no ring takes both R and S: 1 would have two characteristics without a common factor there, or a
    prime of the one is invertible in the other.

    EXAMPLES::

        sage: vector([QQ[['s']].gen(), 1]) + vector(GF(7), [1, 2])
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Ambient free module of rank 2 over the principal ideal domain Power Series Ring in s over Rational Field' and 'Vector space of dimension 2 over Finite Field of size 7'
    """
    def characteristic(P):
        # (a quotient of polynomials has no such method and is asked by its coefficients; nor has RIF: 0)
        while not hasattr(P, "characteristic"):
            C = getattr(P, "base_ring", lambda: P)()
            if C is P:
                return 0
            P = C
        try:
            return int(P.characteristic())
        except AttributeError:
            return 0  # (series of intervals)

    m, n = characteristic(R), characteristic(S)
    if m and n:
        return _gcd(m, n) == 1
    if m or n:
        C = R if n else S
        while getattr(C, "base_ring", lambda: C)() is not C:
            C = C.base_ring()
        return C is not _sa().ZZ and getattr(C, "is_field", lambda: True)()
    return False


def _over_series(R, S):
    """Whether R and S meet in polynomials over a ring of series, or one of
    them is such a ring (or its fractions)."""
    names = {type(_numerators(X)).__name__ for X in (R, S)}
    if "_SeriesPolynomialRing" not in names and names != {"_TowerRing", "SeriesRing_"}:
        return False
    import _sage_series_poly
    return _sage_series_poly.involved(R, S)


def _vector_pushout(R, S):
    """The ring in which vectors over R and over S meet (their sum, product
    and cross product lie over it), as Sage's coercion finds it; None when
    Sage has none (TypeError); NotImplementedError for rings whose meeting
    sagebrush does not model (number fields with other fields: their
    embeddings).

    EXAMPLES::

        sage: K = QuadraticField(2)
        sage: (vector(QQ, [1, 2]) + vector(K, [1, 1])).parent()
        Vector space of dimension 2 over Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?
        sage: vector(RDF, [1, 2]) + vector(K, [1, 1])
        (2.0, 3.0)
    """
    if R is S or R == S:
        return R
    if _over_series(R, S):
        return _sys.modules["_sage_series_poly"].meeting(R, S)
    import _sage_matrix
    if _sage_matrix._poly_base(R) or _sage_matrix._poly_base(S):
        from _sage_frac import _FractionField
        if not _sage_matrix._poly_base(R):
            R, S = S, R
        A = R.ring() if isinstance(R, _FractionField) else R
        if _sage_matrix._poly_base(S):
            B = S.ring() if isinstance(S, _FractionField) else S
            if A.variable_name() != B.variable_name():
                return None
            C = B.base_ring()
        elif _is_sr(S):
            return S
        else:
            C = S
        base = _vector_pushout(A.base_ring(), C)
        if base is None:
            return None
        P = base[A.variable_name()]
        return P.fraction_field() if isinstance(R, _FractionField) or isinstance(S, _FractionField) else P
    a, b = _ring_class(R), _ring_class(S)
    if a is None or b is None:
        if _never_meet(R, S):
            return None
        series = _sys.modules.get("_sage_series")
        if series is not None and (series._series_base(R) or series._series_base(S)):
            from _sage_series_coerce import _bottom_kind, beside_tower, common_ring
            if {_bottom_kind(R), _bottom_kind(S)} <= {"rational", "nf", "tower"}:
                return common_ring(R, S) if beside_tower(R, S) else None
        raise NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))
    if a == "ZZ":
        return S
    if b == "ZZ":
        return R
    if "mod" in (a, b):
        return _mod_pushout(R, S) if a == b else None
    if "nf" in (a, b) or "rel" in (a, b):
        if a == "QQ" or b == "QQ":
            return S if a == "QQ" else R
        return _nf()._nf_meet(R, S, a, b)
    if "SR" in (a, b):
        return _sa().SR
    if a == "QQ":
        return S
    if b == "QQ":
        return R
    import _sage_qqbar as qb
    if a == "num" and b == "num":
        return _num_pushout(R, S)
    if a == "num" or b == "num":
        N, E = (R, S) if a == "num" else (S, R)
        return _complexified(N) if E is qb.QQbar else N
    return qb.QQbar  # (AA and QQbar)


def _order_field(R):
    """R, or its field when R is an order of a number field: vectors and
    matrices are over the field (Sage keeps the order where it can)."""
    m = _sys.modules.get("_sage_nf_ideal")
    return R._K if m is not None and isinstance(R, m.Order) else R


def _embedded(K):
    """Whether the number field K comes with an embedding into the numbers."""
    return getattr(K, "_emb", None) is not None


def _poly_ring(R):
    """Whether R is a univariate polynomial ring or its fraction field."""
    m = {n: _sys.modules.get(n) for n in ("_sage_poly", "_sage_nfpoly", "_sage_frac", "_sage_ff", "_sage_rpoly")}
    return any(m[n] is not None and isinstance(R, getattr(m[n], c)) for n, c in
               (("_sage_poly", "PolynomialRing_"), ("_sage_nfpoly", "PolynomialRing_nf_"),
                ("_sage_frac", "_FractionField"), ("_sage_ff", "PolynomialRing_ff_"),
                ("_sage_rpoly", "PolynomialRingInexact")))


def _numerators(R):
    """The ring of the numerators of a field of fractions of polynomials; any
    other ring as it is."""
    return R if type(R).__name__ != "_FractionField" else R.ring() if hasattr(R, "ring") else R._R


def _symbolic_several(R):
    """Whether R is a ring of polynomials over SR, in one variable or in
    several, or its fractions."""
    N = _numerators(R)
    return type(N).__name__ in ("MPolynomialRing_", "_TowerRing") and _is_sr(N.base_ring())


def _meet_rings_over_sr(R, S):
    """The ring where R and S, rings of polynomials over SR and one of them
    in one variable, meet: SR['t'] lies in SR['t, u']; None when neither has
    the variables of the other."""
    A, B = _numerators(R), _numerators(S)
    if len(A.gens()) < len(B.gens()):
        R, S, A, B = S, R, B, A
    names = list(map(str, A.gens()))
    if str(B.gen(0)) not in names:
        return None
    if B is not S and A is R and len(names) > 1 and str(B.gen(0)) != names[-1]:
        # (Sage: the polynomials in the others over the fractions in this one)
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
    return A if A is R and B is S else A.fraction_field()


def _meet_nested(R, S):
    """The ring where R and S meet, one of them polynomials over another ring
    of polynomials, QQ['x']['y'], or their fractions: the coefficients meet
    in one ring; beside QQ['x, y'] it is that ring.

    EXAMPLES::

        sage: x = QQ['x'].gen(); y = QQ['x']['y'].gen(); v = vector([y, 1])*x; v, v.base_ring()
        ((x*y, x), Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field)
        sage: (v - v), vector([y, 1])/x, vector([y, 1]) == vector([QQ['y'].gen(), 1])
        ((0, 0), (1/x*y, 1/x), True)
        sage: v = vector([1/y, 1])*(1/x); v.base_ring()
        Fraction Field of Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over Rational Field
    """
    if _is_sr(R) or _is_sr(S):
        return _sa().SR
    N, U = _numerators(R), _numerators(S)
    if type(N).__name__ != "_TowerRing":
        R, S, N, U = S, R, U, N
    B, y = N.base_ring(), N.variable_name()
    inner = _numerators(B)
    names = {str(g) for g in inner.gens()}
    if type(U).__name__ == "MPolynomialRing_" and y in map(str, U.gens()):
        base = _coefficients_meet(inner.base_ring(), U.base_ring()) if names <= set(map(str, U.gens())) else None
        if base is None:
            return None
        if N is not R or inner is not B:
            raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
        P = U if base == U.base_ring() else U.change_ring(base)
        return P if U is S else P.fraction_field()
    same = (_poly_ring(U) or type(U).__name__ == "_TowerRing") and U.variable_name() == y
    if y in names or type(U).__name__ == "_TowerRing" and not same:
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
    # (the fractions of QQ['x']['y'] beside those of QQ['x'] stay fractions of QQ['x']['y'])
    base = _meet_ring(B, U.base_ring() if same else S if N is R else U)
    if base is None:
        return None
    if N is R and (U is S or not same):
        return base[y]
    try:
        return base[y].fraction_field()
    except TypeError:
        # (over RR['x'])
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))


def _beside_constants(R, S):
    """The ring of the coefficients of polynomials over R beside constants
    of S: as _coefficients_meet, but RR or CC, not RDF or CDF, where only
    the constants are in one of those, as Sage (RR['x'] and CDF: CC['x'])."""
    P = _coefficients_meet(R, S)
    r, s = _num_kind(R), _num_kind(S)
    if r and s and s[1] and not r[1] and _num_kind(P)[1]:
        return _sa().CC if _num_kind(P)[0] else _sa().RR
    return P


def _coefficients_meet(R, S):
    """The ring where the coefficients of polynomials over R and S meet: as
    _meet_ring, and a number field with an embedding meets the numbers of a
    precision in them, or in the complex ones when its embedding isn't real."""
    classes = _ring_class(R), _ring_class(S)
    if set(classes) != {"nf", "num"}:
        return _meet_ring(R, S)
    K, N = (R, S) if classes[0] == "nf" else (S, R)
    return _embedded_field(K, N)


def _poly_meet(R, S):
    """The polynomial ring (or fraction field) where R and S, one of them
    such a ring, meet: over the ring where their coefficients meet, in the
    same variable; SR with SR; None when there is none."""
    from _sage_frac import _FractionField
    if _is_sr(S) or _is_sr(R):
        return _sa().SR
    if _sa().QQ in (R, S) and any(isinstance(X, _FractionField) and X.ring().base_ring() is _sa().ZZ for X in (R, S)):
        # (the fractions of ZZ[x] hold the rationals)
        return R if S is _sa().QQ else S
    if _sa().QQ in (R, S) and any(isinstance(X, _FractionField) and _is_ff(X.ring().base_ring()) for X in (R, S)):
        # (a field of characteristic p reads the rationals without p in the denominator, as Sage; polynomials over GF(p) don't)
        return R if S is _sa().QQ else S
    rings = [_numerators(X) for X in (R, S)]
    names = {X.variable_name() for X in rings if _poly_ring(X)}
    if len(names) > 1:
        return None
    several = [X for X in rings if type(X).__name__ == "MPolynomialRing_"]
    if several and names <= set(map(str, several[0].gens())):
        # (QQ['x'] lies in QQ['x, y'])
        N, U = several[0], next(X for X in rings if X is not several[0])
        base = _coefficients_meet(N.base_ring(), U.base_ring())
        if base is None:
            return None
        P = N if base == N.base_ring() else N.change_ring(base)
        if U not in (R, S) and N in (R, S) and U.variable_name() != str(N.gens()[-1]):
            # (Sage: QQ(x)[y] for fractions in x beside QQ['x, y'])
            raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
        return P.fraction_field() if U not in (R, S) or N not in (R, S) else P
    bases = [X.base_ring() if _poly_ring(X) else X for X in rings]
    if any(_tower(B) for B in bases):
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
    whole = [_poly_ring(X) for X in rings]
    base = _coefficients_meet(*bases) if all(whole) else _beside_constants(*(bases if whole[0] else reversed(bases)))
    if base is None:
        return None
    # (a ring in other variables, QQ['y,w'], goes into the coefficients only
    # where it maps into them: QQ['x'] and QQ['y,w'] don't meet, as in Sage)
    if any(not _poly_ring(X) and _ring_class(X) is None and not _tower(X) and B != base
           for X, B in zip(rings, reversed(bases))):
        return None
    # (sparse polynomials meet one another and numbers in sparse ones)
    thin = all(getattr(X, "_sparse", False) for X in rings if _poly_ring(X))
    P = _sa().PolynomialRing(base, names.pop(), sparse=True) if thin else base[names.pop()]
    if not any(isinstance(X, _FractionField) for X in (R, S)):
        return P
    if type(base).__name__ == "IntegerModRing_" and not base.is_field():
        return None  # (Zmod(6)['x'] has zero divisors)
    if not hasattr(P, "fraction_field"):
        raise NotImplementedError("matrices over %r and %r are not available together in sagebrush yet" % (R, S))
    return P.fraction_field()


def _unrecorded(M):
    """Whether M is a matrix whose ring isn't recorded: its base is SR, but
    its entries are polynomials, series, intervals, elements of a tower of
    fields or the like.  False when an entry is symbolic, and when all but the
    rational ones are algebraic numbers.

    EXAMPLES::

        sage: from _sage_ffmat import _unrecorded  # sagebrush only
        sage: _unrecorded(matrix([[polygen(QQ)]])), _unrecorded(matrix(SR, [[1, pi]])), _unrecorded(matrix(ZZ, [[1]]))  # sagebrush only
        (True, False, False)
    """
    if getattr(M, "_is_ffmatrix", False):  # (first: it is quick for both classes)
        return False
    if getattr(M, "_poly", None) is not None:
        return True
    if not _is_sr(getattr(M, "_base", None)):
        return False
    kinds = set()
    for r in M._rows:
        kinds.update(map(type, r))
    kinds.discard(int)
    odd = False
    for t in kinds:
        if t.__name__ == "Expression":
            return False
        if not issubclass(t, (int, float, complex, _F)) and t.__name__ not in ("AlgebraicReal", "AlgebraicNumber"):
            odd = True
    return odd


def _entries_meet(entries):
    """The ring where the elements that aren't rational numbers meet, with QQ beside a fraction; None when there is none."""
    P = None
    for x in entries:
        S = _scalar_parent(x)
        if S is None:
            return None
        if P is not None and S is not P:
            try:
                S = (P(1) + S(1)).parent()
            except (TypeError, ValueError, AttributeError, NotImplementedError):
                return None
        P = S
    return P


def _beside_loose(A, B):
    """The matrices A and B, one over a finite field or Z/n and the other of
    polynomials over it (_unrecorded), over the ring where their entries meet;
    None for any others.

    EXAMPLES::

        sage: R.<z> = GF(7)[]; W = matrix([[z, 1], [0, z]]); A = matrix(GF(7), [[1, 2], [3, 4]])
        sage: (GF(7)(3)*identity_matrix(2) - W).det(), (W - A).det(), W*A
        (
                                   [z + 3     2*z + 4]
        z^2 + z + 2, z^2 + 2*z + 1, [  3*z       4*z]
        )
    """
    from _sage_matrix import Matrix, _loose_matrix
    F, W = (A, B) if isinstance(A, FFMatrix) else (B, A)
    if not isinstance(F, FFMatrix) or not _is_ff(F._base) or not isinstance(W, Matrix) or not _unrecorded(W):
        return None
    P = _meet_ring(F._base, _entry_ring(W))
    if P is None or _is_ff(P):
        return None
    return tuple(_loose_matrix([[P(x) for x in r] for r in M._rows], M.ncols()) for M in (A, B))


def _entry_ring(M):
    """The base ring of the matrix M; for a _unrecorded one the ring where its
    entries meet (Sage's TypeError when they don't)."""
    if not _unrecorded(M) or M._poly is not None:
        return M.base_ring()
    P = _sa().ZZ
    for x in (x for r in M._rows for x in r):
        S = _sa().QQ if isinstance(x, _F) else _sa().ZZ if isinstance(x, int) else x.parent()
        if S is not P:
            P = _meet_ring(P, S)
            if P is None:
                raise TypeError("unable to find a common ring for all elements")
    return P


def _tower(R):
    m = _sys.modules.get("_sage_nf_relative")
    return m is not None and isinstance(R, m.NumberField_relative)


def _keeps_reals(P, M):
    """The ring P of the products of polynomials of M and a series over fractions, for matrices over M: over RR and CC
    they keep these numbers beside a series over RDF and CDF, where the polynomials themselves take the latter.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x, z = RR['x,z'].gens(); t = PowerSeriesRing(Frac(RDF['x,z']), 't').gen()
        sage: (x*t).parent().base_ring().base_ring(), (matrix([[x, z]])*t).base_ring().base_ring().base_ring()
        (Real Double Field, Real Field with 53 bits of precision)
    """
    B, sa = getattr(P, "_base", None), _sa()
    if type(P).__name__ != "SeriesRing_" or type(B).__name__ != "_FractionField" or type(B.ring()).__name__ != "MPolynomialRing_":
        return P
    if (M.base_ring(), B.ring().base_ring()) not in ((sa.RR, sa.RDF), (sa.CC, sa.CDF)):
        return P
    ring = sa.LaurentSeriesRing if P._laurent else sa.PowerSeriesRing
    return ring(B.ring().change_ring(M.base_ring()).fraction_field(), P._name, P._dp, sparse=P._sparse)


def _meet_ring(R, S):
    """The ring where R and S meet, as _vector_pushout, towers of number
    fields included; None when there is none."""
    R, S = _order_field(R), _order_field(S)
    if R is S or R == S:
        return R
    if _over_series(R, S):
        return _sys.modules["_sage_series_poly"].meeting(R, S)
    P = _beside_polynomials(R, S)
    if P is not NotImplemented:
        return P
    if _symbolic_several(R) and _symbolic_several(S) and "_TowerRing" in (type(_numerators(R)).__name__, type(_numerators(S)).__name__):
        return _meet_rings_over_sr(R, S)
    if _symbolic_several(R) != _symbolic_several(S):
        # (SR['x, y']: anything SR takes is a constant of it, as Sage)
        P, K = (R, S) if _symbolic_several(R) else (S, R)
        return P if _characteristic(K) == 0 and not (_ring_class(K) == "nf" and not _embedded(K)) else None
    if "_TowerRing" in (type(_numerators(R)).__name__, type(_numerators(S)).__name__):
        return _meet_nested(R, S)
    if _poly_ring(R) or _poly_ring(S):
        return _poly_meet(R, S)
    if not (_tower(R) or _tower(S)):
        classes = _ring_class(R), _ring_class(S)
        if "SR" in classes and "nf" in classes and not any(_embedded(X) for X in (R, S)):
            return None
        if S in (_sa().ZZ, _sa().QQ) or _is_sr(S):
            R, S = S, R
        if _ring_class(S) is None and _is_sr(R):
            return R
        if _ring_class(S) is None and R in (_sa().ZZ, _sa().QQ):
            # (multivariate polynomials and other rings: where their ones add)
            try:
                return (R(1) + S(1)).parent()
            except (AttributeError, TypeError):
                pass
        M, K = (R, S) if classes[0] is None else (S, R)
        N = getattr(M, "_R", None) if type(M).__name__ == "_FractionField" else M
        if type(N).__name__ == "MPolynomialRing_" and (_ring_class(K) in ("num", "AA", "QQbar") or _ring_class(K) == "nf" and (N is not M or _ring_class(N.base_ring()) == "num")
                                                       or N is not M and _ring_class(K) == "mod"):
            # (polynomials in several variables, or fractions of them, beside numbers: over the ring where the coefficients meet)
            B = _beside_constants(N.base_ring(), K)
            if B is None or N is not M and type(B).__name__ == "IntegerModRing_" and not B.is_field():
                return None
            P = N.change_ring(B)
            return P if N is M else P.fraction_field()
        if any(type(X).__name__ == "MPolynomialRing_" for X in (R, S)) and not {"SR", "num", "AA", "QQbar"} & set(classes):
            # (polynomials in several variables beside a number field, a finite field or one another)
            if type(M).__name__ == "MPolynomialRing_" and _is_ff(K):
                # (the scalars alone meet QQ['g, h'] and GF(7) in GF(7)['g, h'], not vectors or matrices)
                B = _meet_ring(M.base_ring(), K)
                return None if B is None else M.change_ring(B)
            try:
                return _keeps_reals((R.gen(0) * S.gen(0)).parent(), M)
            except TypeError:
                return None  # (GF(7) and QQ['g, h'])
            except AttributeError:
                pass  # (an interval field has no generator)
        return _vector_pushout(R, S)
    if not _tower(R):
        R, S = S, R
    if S is _sa().ZZ or S is _sa().QQ:
        return R
    if _ring_class(S) not in ("nf", None):
        return None  # (a tower comes without an embedding into the numbers)
    try:
        return (R.gen() + S.gen()).parent()
    except TypeError:
        return None


def _vector_matrix(v, column=False):
    """The vector v as a matrix of one row, or of one column."""
    from _sage_matrix import Matrix, _loose_matrix, _plain_base
    rows, n = ([[x] for x in v], 1) if column else ([list(v)], len(v))
    S = _vec_base(v)
    if _is_ff(S):
        return FFMatrix(S, rows, n)
    if _is_sr(S) or not _plain_base(S):
        # (polynomials beside elements of a number field stay as they are)
        M = _loose_matrix(rows, n)
        return M if _unrecorded(M) else Matrix(_sa().SR, rows, n)
    return Matrix(S, rows, n)


def _prime_residue(x):
    """The element x of a finite field as one of its prime field (Sage's
    TypeError for another), an integer mod n as it is."""
    if not isinstance(x, _ff.FiniteFieldElement):
        return x
    c = x.list()
    if any(c[1:]):
        raise TypeError("not in prime subfield")
    return c[0]


def _matrix_divide(A, B):
    """A / B for a matrix B (A a matrix or a vector): X with X*B = A, as
    Sage's B.solve_left(A), over the ring where A and B meet (Sage's
    TypeError where there is none).

    EXAMPLES::

        sage: matrix(QQ, [[1, 2], [3, 4]]) / matrix(QQ, [[2, 1], [1, 1]])
        [-1  3]
        [-1  5]
        sage: vector(QQ, [1, 2]) / matrix(QQ, [[2, 1], [1, 1]])
        (-1, 3)
    """
    RA, RB = A.base_ring(), B.base_ring()
    # (B's ring first: of RDF and RR, or CDF and CC, B's, as Sage's
    # B.solve_left(A): matrix(RR, ...)/matrix(RDF, ...) is over RDF)
    R = RA if RA is RB else _vector_pushout(RB, RA)
    if R is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (RB, RA))
    from _sage_matrix import Matrix
    is_mat = isinstance(A, (Matrix, FFMatrix))
    kr, kb = _num_kind(R), _num_kind(RB)
    if kr is not None and kr[0] and kb is not None and not kb[0]:
        # (a complex numerator over a real numerical matrix: its real and
        # imaginary parts solved apart over B's field, as a complex solve of
        # a real matrix does; numpy here has no complex solve)
        def part(f):
            if is_mat:
                return FFMatrix(RB, [[RB(f(R(x))) for x in r] for r in A.rows()], A.ncols())
            return _sa().vector(RB, [RB(f(R(x))) for x in A])
        Xr, Xi = B.solve_left(part(lambda z: z.real())), B.solve_left(part(lambda z: z.imag()))
        if is_mat:
            return FFMatrix(R, [[R(a, b) for a, b in zip(r, s)] for r, s in zip(Xr.rows(), Xi.rows())], Xr.ncols())
        return _sa().vector(R, [R(a, b) for a, b in zip(Xr, Xi)])
    if RB is not R:
        B = B.change_ring(R)
    if RA is not R:
        A = A.change_ring(R) if is_mat else _sa().vector(R, list(A))
    return B.solve_left(A)


# ------------------------------------------------------------------ equality through coercion
#
# Sage's x == y (William, who designed it: "it uses the coercion model to
# find a common parent, and if possible then compares the image under
# coercion of the two objects"): the common parent of x's and y's parents
# by coercion (the pushout); where there is one, the images of x and y in
# it are compared; where there is none, x != y (False, not an error).
# _coerced_eq does this for Sage-mode matrices and vectors, with the
# pushout of their base rings (_vector_pushout):
# - matrix and matrix of the same dimensions: MatrixSpace(pushout(R, S),
#   n, m); vector and vector of the same degree: likewise; other shapes
#   have no common parent;
# - a square matrix (0 x 0 too) and a scalar s: MatrixSpace(pushout(R,
#   parent(s)), n), where s's image is s times the identity;
# - a non-square matrix or a vector and a scalar: Sage embeds no scalar
#   into such a space by coercion, except that an integral zero (a Python
#   int, bool or float, or an element of ZZ) is converted to its zero:
#   QQ(0), RR(0) or GF(3)(0) are not equal to the zero vector.  (Sage
#   10.10's answers, sage-tests/test_matrix_scalar_eq; one more deviation
#   from the model there: Sage's matrix(GF(p), 0, 0) == SR(0) is True,
#   though GF(p) and SR have no pushout; here it is False.)
# Where sagebrush does not model the pushout (a number field with RR or
# RDF, say), _vector_pushout raises NotImplementedError and so does ==:
# an unsupported domain is refused, never reported as unequal.  Hashing
# keeps Sage's own inconsistencies (_matrix_hash).
# The comparison is entry by entry, with no converted copy of either
# operand (HARD-F4E-1).  Magma mode has its own rules (lib/_magma.py's eq).

def _scalar_parent(s):
    """The parent of s as Sage's coercion sees it when s is a scalar (a
    Python int or bool: ZZ; float: RDF; complex: CDF; a Fraction: QQ; an
    element: its parent); None for anything else (matrices, vectors,
    lists, strings, None)."""
    if s is None or isinstance(s, (list, tuple, str, dict, set)) or getattr(s, "_is_ffmatrix", False) or _vec_base(s) is not None:
        return None
    import _sage_matrix
    if isinstance(s, _sage_matrix.Matrix):
        return None
    sa = _sa()
    if _is_expression(s) and type(s) is sa._Expr:
        # (I too, whose parent is a field of its own: beside a matrix or a
        # vector it is in SR, but over a number field, _i_scalar)
        return sa.SR
    par = getattr(s, "parent", None)
    if callable(par) and not isinstance(s, type):
        if type(s).__name__ == "NumberFieldElement":
            return s._K  # (an element of an order too)
        try:
            return par()
        except Exception:
            return None
    if isinstance(s, (bool, int)):
        return sa.ZZ
    if isinstance(s, float):
        import _sage_rdf
        return _sage_rdf.RDF
    if isinstance(s, complex):
        import _sage_rdf
        return _sage_rdf.CDF
    if isinstance(s, _F):
        return sa.QQ
    return None


def _integral_zero(s):
    """Whether s is a zero that a vector or a non-square matrix equals (a
    Python int, bool or float, or an element of ZZ): see above."""
    if isinstance(s, bool):
        return not s
    if type(s) is float:
        return s == 0
    if isinstance(s, int):
        par = getattr(s, "parent", None)
        return (not callable(par) or par() is _sa().ZZ) and s == 0
    par = getattr(s, "parent", None)
    if callable(par) and not isinstance(s, type):
        try:
            return par() is _sa().ZZ and s == 0
        except Exception:
            return False
    return False


def _shape(x):
    """(kind, base ring, rows, ncols) of a value _coerced_eq compares:
    ("matrix", R, its rows, ncols), ("vector", R, (its entries,), degree)
    (one row, not copied), ("scalar", parent, None, None); else None."""
    import _sage_matrix
    if getattr(x, "_is_ffmatrix", False):
        return ("matrix", x._base, x._rows, x._ncols)
    if isinstance(x, _sage_matrix.Matrix):
        return ("matrix", x._poly or x._held() or _padic_polynomials(x) or x._base, x._rows, x.ncols())
    if isinstance(x, FFVector):
        return ("vector", x._base, (x._e,), len(x._e))
    if isinstance(x, _sage_matrix.Vector):
        return ("vector", x.base_ring(), (x,), list.__len__(x))
    S = _scalar_parent(x)
    if S is not None or type(x) is float:
        return ("scalar", S, None, None)
    return None


def _padic_polynomials(M):
    """The ring of a matrix of polynomials over Zp or Qp, which it doesn't record; else None."""
    if "_sage_padic_ext" not in _sys.modules or not _is_sr(M._base):
        return None
    return next((x.parent() for r in M._rows for x in r if type(x).__name__ == "Polynomial_padic"), None)


def _entries(rows):
    """The stored entries of rows (lists, or a Vector: its raw entries, an
    integral one of QQ stored as an int), in order, without a copy."""
    for r in rows:
        yield from list.__iter__(r)


def _characteristic(R):
    """R's characteristic, or 0 when R has none to tell."""
    f = getattr(R, "characteristic", None)
    try:
        return int(f()) if callable(f) else 0
    except Exception:
        return 0


def _sr_equal(u, v):
    """Whether u and v are equal in SR."""
    SR, f = _sa().SR, _nf()._symbolic
    return bool(SR(f(u)) == SR(f(v)))


_POLYNOMIAL_RINGS = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "MPolynomialRing_", "_FractionField", "_TowerRing", "_SeriesPolynomialRing"))


def _fractions_equal(P, u, v):
    """Whether u and v, fractions of polynomials or elements of P, are equal
    as fractions of P."""
    (a, b), (c, d) = ((P(x._num), P(x._den)) if hasattr(x, "_den") else (P(x), P(1)) for x in (u, v))
    return bool(a * d == c * b)


def _degrees_differ(R, S, x, y):
    """Whether two entries of the vectors or matrices x and y, over R and S,
    have different degrees as polynomials: they are then unequal over every
    ring where R and S meet, also one that isn't available."""
    names = ("Polynomial", "Polynomial_nf", "PolynomialInexact", "MPolynomial", "_TowerPolynomial", "_SeriesPolynomial")

    def deg(e):
        # (0 for a constant and for 0; a fraction's is the same for every form of it)
        if hasattr(e, "_den"):
            a, b = e._num, e._den
            return a.degree() - b.degree() if a and type(a).__name__ in names and type(b).__name__ in names else 0
        return max(e.degree(), 0) if type(e).__name__ in names else 0
    return any(deg(u) != deg(v) for u, v in zip(x, y))


def _beside_polynomials(R, S):
    """Where a ring of residues of polynomials, of Laurent series or of intervals meets one of polynomials or their
    fractions, as Sage: that ring, over larger coefficients where needed, None when they don't meet; NotImplemented
    for any other two rings; a ring that sagebrush doesn't have is refused.

    EXAMPLES::

        sage: P.<x> = QQ[]; v = vector(P.quotient(x^2 - 1), [1, 0]); w = vector(ZZ['x'], [1, 0])
        sage: v == w, w == v, v + w, v == vector(QQ['y'], [1, 0])
        (True, True, (2, 0), False)
        sage: vector(LaurentSeriesRing(QQ, 't'), [1, 0]) == vector(QQ['t'], [1, 0])
        True
    """
    kinds = ("QuotientRing_", "SeriesRing_", "RealIntervalField_")
    mine = [type(X).__name__ in kinds and getattr(X, "_laurent", True) for X in (R, S)]
    if not any(mine):
        return NotImplemented
    X, S = (R, S) if mine[0] else (S, R)
    kind = type(X).__name__
    series = type(S).__name__ == "SeriesRing_" and kind != "SeriesRing_"
    if kind == "QuotientRing_" and series:
        return None
    N, field = _numerators(S), type(S).__name__ == "_FractionField"
    if type(S).__name__ not in _POLYNOMIAL_RINGS and not series:
        return NotImplemented
    missing = NotImplementedError("vectors over %r and %r are not available together in sagebrush yet" % (R, S))
    B = N.base_ring()
    if kind == "RealIntervalField_":
        # (Sage: polynomials over the intervals)
        if _is_sr(B):
            return NotImplemented
        if _characteristic(N) or _characteristic(B) or _ring_class(B) == "num":
            return None
        raise missing
    A = X.base_ring()
    if _is_sr(B) and (kind == "QuotientRing_" or type(N).__name__ == "_TowerRing" and N.variable_name() != X.variable_name()):
        return None
    if type(N).__name__ == "_TowerRing":
        if _never_meet(A, B):
            return None
        raise missing
    several = type(N).__name__ == "MPolynomialRing_"
    names = set(map(str, N.gens())) if several else {N.variable_name()}
    if kind == "SeriesRing_":
        if several or names != {X.variable_name()}:
            return None
        D = _coefficients_meet(A, B)
        if D is not None and field:
            if _characteristic(N):
                raise missing
            D = _sa().QQ if D is _sa().ZZ else D
        if D is None or D == A:
            return None if D is None else X
        if _ring_class(D) in ("ZZ", "QQ", "mod"):
            return type(X)(D, X.variable_name(), X.default_prec(), True)
        raise missing
    C = X.cover_ring()
    of = set(map(str, C.gens())) if type(C).__name__ == "MPolynomialRing_" else {C.variable_name()}
    if not names & of:
        return None
    D = _coefficients_meet(A, B)
    if D is None or field and len(of) == 1:
        return None
    if field or not names <= of:
        raise missing
    if D == A:
        return X
    if len(of) > 1 or not hasattr(P := D[C.variable_name()], "quotient"):
        raise missing
    return P.quotient(P(X.modulus()), X._name)


def _beside_other(C, X):
    """Where C, one of ZZ, QQ, GF(q) and Z/n, meets the ring X of Laurent
    series, of residues of polynomials or of intervals: X, None when they
    don't meet, NotImplemented when that is not modelled."""
    B = X
    while _ring_class(B) is None and callable(getattr(B, "base_ring", None)) and B.base_ring() is not B:
        B = B.base_ring()
    c, b = _ring_class(C), _ring_class(B)
    if c == "ZZ":
        return X
    if type(X).__module__ == "_sage_mpoly":
        # (residues of polynomials in several variables: Sage has vector([1]) over QQ unequal to them)
        return NotImplemented
    if C is B:
        return X
    if c == "QQ":
        if b == "ZZ" and type(X).__name__ == "SeriesRing_" and X._base is B:
            return type(X)(C, X.variable_name(), X.default_prec(), X._laurent)
        # (QQ is in a ring over a field of characteristic 0, and meets none over GF(q) or Z/n)
        return None if b == "mod" else X if b in ("QQ", "nf", "num", "AA", "QQbar") or b is None and getattr(B, "is_field", bool)() else NotImplemented
    return None if b == "QQ" else NotImplemented


def _compare_over(R, S):
    """(P, field): the ring P where elements of R and S are compared, None
    when they don't meet; with field true they are fractions of elements of
    P, whose fraction field isn't available (over RDF, say).

    EXAMPLES::

        sage: x = polygen(QQ); g = QQ['g, h'].gen(0)
        sage: vector([g, 1]) == vector(RR, [1, 1]), vector([x, 1]) == vector([x, 1.0])
        (False, True)
        sage: vector([1/x, 1]) == vector(RDF, [1, 1])
        False
    """
    for B, P in ((R, S), (S, R)):
        if isinstance(P, _ff.PolynomialRing_ff_) and (
                _rel_base(B) and _mod_ring(P.base_ring()) or _mod_ring(B) and _rel_base(P.base_ring())):
            return None, False
    if not {type(R).__name__, type(S).__name__} & _POLYNOMIAL_RINGS:
        for C, X in ((R, S), (S, R)):
            if _ring_class(X) is None and _ring_class(C) in ("ZZ", "QQ", "mod"):
                P = _beside_other(C, X)
                if P is not NotImplemented:
                    return P, False
        return _vector_pushout(R, S), False
    if _is_sr(R) or _is_sr(S):
        return _sa().SR, False
    try:
        return _meet_ring(R, S), False
    except NotImplementedError:
        A, B = _numerators(R), _numerators(S)
        if A is R and B is S:
            raise
        if hasattr(R, "cover_ring") or hasattr(S, "cover_ring"):
            return None, False  # (classes of polynomials meet no fractions)
        return _meet_ring(A, B), True


# (into which QQ doesn't map when p is 0 there; Sage maps it into the fractions over GF(p))
_NOT_OVER_QQ = frozenset(("SeriesRing_", "QuotientRing_", "_QuadraticQuotient"))


def _variables(R):
    """The names of the variables of R, a ring of polynomials, of their
    fractions or of series."""
    N = _numerators(R)
    return {str(g) for g in N.gens()} if type(N).__name__ == "MPolynomialRing_" else {N.variable_name()} if hasattr(N, "variable_name") else set()


def _coerced_eq(x, y):
    """Sage's x == y for a Sage-mode matrix or vector x (see above): True
    or False, or NotImplemented when y is nothing it compares with.  Entry
    by entry, without a copy of either operand."""
    try:
        return _coerced(x, y)
    except NotImplementedError as e:
        import _sage_entries
        return _sage_entries.equal_apart(x, y, e)


def _coerced(x, y):
    groups = _sys.modules.get("_sage_groups")
    if getattr(type(y), "_no_scalar", False) or groups is not None and isinstance(y, groups._MatrixGroupElement):
        return y == x
    import _sage_matrix
    if isinstance(x, _sage_matrix.SeriesVector) or isinstance(y, _sage_matrix.SeriesVector):
        if all(isinstance(w, (_sage_matrix.Vector, FFVector)) for w in (x, y)):
            # (beside classes and p-adic polynomials: below, where the two rings meet)
            if not {type(w.base_ring()).__name__ for w in (x, y)} & {"QuotientRing_", "PolynomialRing_padic_"}:
                return _sage_matrix._series_op(x, y, "==")
        elif _integral_zero(y):
            return not any(x)
    for a, b in ((x, y), (y, x)):
        if isinstance(a, _sage_matrix.Matrix) and a._over is not None:
            # (made by a join, which records its ring)
            r = a._equal(b)
            if r is not None:
                return r
    x, y = _sage_matrix._typed(x), _sage_matrix._typed(y)
    # A nonconstant polynomial cannot equal a matrix of constants.
    # Compare constant polynomials by their scalar coefficients.
    if _sage_matrix._poly_scalar(y) and (not hasattr(x, "nrows") or x.nrows() != x.ncols()):
        # (no coercion of a polynomial into a free module or a space of
        # matrices that are not square, as Sage: its zero is unequal to theirs)
        return False
    if _sage_matrix._poly_scalar(y) and _sage_matrix._polynomials_ring(x) is None:
        frac = _sys.modules.get("_sage_frac")
        if frac is not None and isinstance(y, frac.FractionFieldElement):
            if y._num.degree() > 0 or y._den.degree() > 0:
                return False
            y = y._num[0] / y._den[0]
        else:
            if y.degree() > 0:
                return False
            y = y[0]
    if type(x) is _sage_matrix.Matrix and _unrecorded(x):
        import _sage_join
        r = _sage_join._equal_scalar(x, None, y)
        if r is not None:
            return r
    a, b = _shape(x), _shape(y)
    # Python has no reflected equality operator. Pass the original order
    # to a linear tensor when a vector is the left side of its equation.
    if a is not None and a[0] == "vector" and getattr(type(y), "_milp_vector", False):
        return y._left_equality(x)
    if type(y) is float and not y and a is not None and _characteristic(a[1]):
        return not any(_entries(a[2]))
    if a is not None and (b is None or b[0] == "scalar") and _of_numpy(y):
        truth = type(y).__name__ in ("bool", "bool_")
        if truth or a[0] == "vector" or len(a[2]) != a[3] or type(y).__name__[0] in "cf" and _characteristic(a[1]):
            # (no element of a ring of Sage's: the array of NumPy's comparisons; a number 0 is the zero of x's space)
            return not any(_entries(a[2])) if not truth and not y else _numpy_array(x) == y
        y = _sage_matrix._own_number(y)
        b = _shape(y)
    if a is None or b is None:
        return NotImplemented
    kind, R, rows, ncols = a
    if b[0] == "scalar":
        if _nf_ring(R) and _is_sr(b[1]):
            i = _nf()._i_scalar(R, y)
            if y is _sa().I and type(i) is _sa()._Expr:
                return False  # (Q(I) and a field without I: no common parent, as Sage)
            y, b = i, _shape(i)
        if kind == "vector" or len(rows) != ncols:
            # (no coercion of a scalar into a free module or a non-square
            # matrix space; an integral zero converts to its zero)
            return _integral_zero(y) and not any(_entries(rows))
        if _sage_matrix._polynomials_ring(x) is not None and _sage_matrix._is_padic(b[1]):
            raise NotImplementedError("comparing a matrix over %r with an element of %r is not available in sagebrush yet" % (R, b[1]))
        if _sage_matrix._polynomials_ring(x) is not None or _symbolic_several(b[1]):
            return _sage_matrix._mp()._equals_scalar(R, rows, y, b[1])
        P, field = (None, False) if _other_prefix(R, b[1]) else _compare_over(R, b[1])
        if P is None:
            # (Sage meets a ring of positive characteristic and the symbolic
            # ring in SR, where sagebrush has no images of its elements; the
            # empty matrix has none to compare, so it equals every symbolic
            # scalar, as in Sage: matrix(GF(5), 0, 0) == SR(1))
            return not rows and _is_sr(b[1]) and _characteristic(R) > 0
        if _is_sr(P):
            return all(_symbolic_equal(e, y if i == j else 0) for i, r in enumerate(rows) for j, e in enumerate(list.__iter__(r)))
        if field:
            return all(_fractions_equal(P, e, y if i == j else 0) for i, r in enumerate(rows) for j, e in enumerate(list.__iter__(r)))
        c, zero = P(y), P(0)  # (the image of the scalar: c times the identity)
        for i, r in enumerate(rows):
            for j, e in enumerate(list.__iter__(r)):
                if not bool(P(e) == (c if i == j else zero)):
                    return False
        return True
    # (a matrix and a vector, or different shapes: no common parent)
    if kind != b[0] or len(rows) != len(b[2]) or ncols != b[3]:
        return False
    if R is b[1] or R == b[1]:
        # (over SR, an algebraic number that SR doesn't take beside an
        # expression; polynomials and the like compare as they are)
        q = _sys.modules.get("_sage_qqbar") if _is_sr(R) else None
        return all(_symbolic_equal(u, v) if q is not None and isinstance(u, q.AlgebraicNumber) != isinstance(v, q.AlgebraicNumber)
                   and "Expression" in (type(u).__name__, type(v).__name__) else bool(u == v)
                   for u, v in zip(_entries(rows), _entries(b[2])))
    if _nf_ring(R) or _nf_ring(b[1]):
        r = _nf()._nf_eq(x, y, R, b[1], rows, b[2])
        if r is not None:
            return r
    if _symbolic_several(R) != _symbolic_several(b[1]) and _beside_polynomials(R, b[1]) is not None:
        return all(_sage_matrix._mp()._equal_beside_symbolic(u, v) for u, v in zip(_entries(rows), _entries(b[2])))
    if _symbolic_several(R) and "_TowerRing" in (type(_numerators(R)).__name__, type(_numerators(b[1])).__name__):
        return _sage_matrix._mp()._equal_over_symbolic(R, b[1], zip(_entries(rows), _entries(b[2])))
    if kind == "vector" and "PolynomialRing_padic_" in (N := {type(_numerators(S)).__name__ for S in (R, b[1])}) and "MPolynomialRing_" not in N:
        # (p-adic polynomials, which _compare_over doesn't model)
        return _entries_equal(rows, b[2])
    if kind == "matrix" and "PolynomialRing_padic_" in {type(_numerators(S)).__name__ for S in (R, b[1])}:
        raise NotImplementedError("comparing a matrix over %r with one over %r is not available in sagebrush yet" % (R, b[1]))
    names, padic = {type(R).__name__, type(b[1]).__name__}, any(map(_sage_matrix._is_padic, (R, b[1])))
    laurent = getattr(R, "_laurent", False) or getattr(b[1], "_laurent", False)
    if names & _POLYNOMIAL_RINGS and (padic or "SeriesRing_" in names and _variables(R) & _variables(b[1]) and not (laurent and kind == "vector")):
        if not padic and _beside_polynomials(R, b[1]) is None:
            return False
        if padic or kind == "matrix":
            raise NotImplementedError("comparing a %s over %r with one over %r is not available in sagebrush yet" % (kind, R, b[1]))
        return _entries_equal(rows, b[2])
    if _sa().QQ in (R, b[1]) and names & _NOT_OVER_QQ and _characteristic(b[1] if R is _sa().QQ else R):
        return False  # (QQ doesn't map into GF(5)[['t']], though 1/2 is in it)
    try:
        P, field = _compare_over(R, b[1])
        if P is None and (_tower(R) and _ring_class(b[1]) is None or _tower(b[1]) and _ring_class(R) is None):
            raise NotImplementedError("comparing a %s over %r with one over %r is not available in sagebrush yet" % (kind, R, b[1]))
    except NotImplementedError:
        # (a residue or a Laurent series may equal a polynomial of another degree)
        if not {type(R).__name__, type(b[1]).__name__} & {"QuotientRing_", "SeriesRing_"} and _degrees_differ(R, b[1], _entries(rows), _entries(b[2])):
            return False
        if kind == "vector" and laurent:
            L, S = (R, b[1]) if getattr(R, "_laurent", False) else (b[1], R)
            tower = type(S).__name__ == "_TowerRing"
            if _is_sr(S) or tower and S.variable_name() == L.variable_name() or _without_common_vectors(L.base_ring(), S):
                return False  # (no ring takes both)
            if not tower and not (type(S).__name__ == "QuotientRing_" and type(L.base_ring()).__name__ in ("IntegerModRing_", "FiniteField_ext")):
                return _entries_equal(rows, b[2])
        if "SeriesRing_" not in names or padic:
            raise
        if kind == "vector" and _sa().AA in (R, b[1]):
            return False  # (Sage has no vectors over AA[[t]], but matrices)
        import _sage_entries
        P, field = _sage_entries.common(R, b[1]), False
        if P is None:
            raise
    if P is None:
        return False
    if field:
        return all(_fractions_equal(P, u, v) for u, v in zip(_entries(rows), _entries(b[2])))
    if _is_sr(P):
        if _nf_ring(R) or _nf_ring(b[1]):
            # (an algebraic number may have no symbolic form here)
            return _nf()._unequal(zip(_entries(rows), _entries(b[2])), _sr_equal)
        return all(_symbolic_equal(u, v) for u, v in zip(_entries(rows), _entries(b[2])))
    return all(bool(P(u) == P(v)) for u, v in zip(_entries(rows), _entries(b[2])))


def _matrix_hash(rows, ncols):
    """The hash of a matrix, in one streaming pass over its stored entries
    (no copy of them, LIMIT-EQ89-1): as Sage's, a zero matrix of any shape
    (empty and rectangular too) hashes as 0 and c times the identity as c,
    which they equal; any other matrix hashes by its shape and entries.

    Equality through coercion cannot always agree with hashing (as in
    Sage, whose quirks are kept, not hidden): the empty matrix equals every
    scalar but hashes as 0; matrix(ZZ, [[4]]) == GF(3)(1) holds though the
    hashes of 4 and GF(3)(1) differ; a zero vector equals 0 but vectors
    hash by their entries.

    EXAMPLES::

        sage: from _sage_ffmat import _matrix_hash  # sagebrush only
        sage: _matrix_hash([[0, 0, 0], [0, 0, 0]], 3) == hash(0), _matrix_hash([], 0) == hash(0)  # sagebrush only
        (True, True)
        sage: _matrix_hash([[3, 0], [0, 3]], 2) == hash(3), _matrix_hash([[1, 1], [0, 1]], 2) == hash(1)  # sagebrush only
        (True, False)
    """
    n = len(rows)
    scalar = n > 0 and n == ncols
    c = rows[0][0] if scalar and ncols else None
    zero = True
    h = hash((n, ncols))
    for i, r in enumerate(rows):
        for j, x in enumerate(r):
            h = hash((h, x))
            if x:
                zero = False
            if scalar and (not (x == c) if i == j else bool(x)):
                scalar = False
    if zero:
        return hash(0)
    if scalar:
        return hash(c)
    return h


def _vec_base(v):
    """The base ring of a vector (FFVector or a ZZ, QQ or symbolic Vector),
    else None."""
    if isinstance(v, FFVector):
        return v._base
    import _sage_matrix
    if isinstance(v, _sage_matrix.Vector) and not isinstance(v, _sage_matrix.SeriesVector):
        return v.base_ring()
    return None


def _vector_op(u, v, op):
    """u op v for vectors u and v, one of them an FFVector: "+", "-", "*"
    (the dot product), "dot" (dot_product) or "cross" (cross_product), in
    the ring where their base rings meet.  The dimensions and the rings are
    checked before any entry is computed, with Sage's errors: TypeError
    "unsupported operand parent(s)" naming the vector spaces (the base
    rings for dot and cross products), ArithmeticError for dot products of
    different degrees."""
    if _nf_ring(_vec_base(u)) or _nf_ring(_vec_base(v)):
        u, v, r = _nf()._nf_vector_op(u, v, op)
        if r is not None:
            return r
    R, S = _vec_base(u), _vec_base(v)
    n, m = len(u), len(v)
    sym = "*" if op in ("dot", "cross") else op
    if op == "dot" and n != m:
        raise ArithmeticError("degrees (%d and %d) must be the same" % (n, m))
    if op in ("+", "-", "*") and n != m:
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (sym, u.parent(), v.parent()))
    P = _vector_pushout(R, S)
    if P is None:
        if op in ("dot", "cross"):
            raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (R, S))
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (sym, u.parent(), v.parent()))
    if op == "cross" and not (n == m and n in (3, 7)):
        raise TypeError("Cross product only defined for vectors of length three or seven, not (%d and %d)" % (n, m))
    if _is_sr(P):
        # (a symbolic vector and one over a field of characteristic 0: the
        # entries meet in SR themselves, a number field's by its embedding)
        a, b = [_sr_entry(x) for x in u], [_sr_entry(x) for x in v]
    else:
        a, b = _in_ring(P, u, R), _in_ring(P, v, S)
    if op == "+":
        r = [x + y for x, y in zip(a, b)]
    elif op == "-":
        r = [x - y for x, y in zip(a, b)]
    elif op == "cross":
        r = _cross(a, b)
    else:
        s = P.zero() if not _is_sr(P) else 0
        for x, y in zip(a, b):
            s = s + x * y
        return _symbolic(s) if _is_sr(P) else s
    return _over(P, r)


def _symbolic(s):
    """s in SR; refused when sagebrush's SR cannot hold it."""
    try:
        return _sa().SR(s)
    except TypeError:
        raise NotImplementedError("%r as a symbolic expression is not available in sagebrush yet" % (s,))


def _in_ring(P, v, R):
    """The entries of the vector v over R, as elements of P (from Z/mZ to
    Z/nZ or GF(p^k) by their integer representatives: Z/6Z -> GF(3))."""
    if R is P:
        return list(v)
    if isinstance(R, _ff.IntegerModRing_):
        return [P(int(x)) for x in v]
    return [P(x) for x in v]


def _cross(a, b):
    """The cross product of two lists of 3 or of 7 entries (7: e_i x e_(i+1)
    = e_(i+3), indices mod 7, as Sage)."""
    if len(a) == 3:
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    r = [a[0] * 0 for _ in range(7)]
    for i in range(7):
        j, k = (i + 1) % 7, (i + 3) % 7
        # e_i x e_j = e_k, e_j x e_k = e_i, e_k x e_i = e_j
        r[k] = r[k] + a[i] * b[j] - a[j] * b[i]
        r[i] = r[i] + a[j] * b[k] - a[k] * b[j]
        r[j] = r[j] + a[k] * b[i] - a[i] * b[k]
    return r


# ------------------------------------------------------------------ norms

# exact p-norms (over AA and QQbar) for integer p up to this; and over ZZ
# and QQ while the p-th powers have at most _EXACT_NORM_BITS bits
_EXACT_NORM_P = 64
_EXACT_NORM_BITS = 1 << 22


def _inf_sign(p):
    """1 for +Infinity (Sage's, a float or a real), -1 for -Infinity, else 0."""
    if isinstance(p, (int, str, _F)) or type(p).__name__ in ("Integer", "Rational"):
        return 0
    try:
        f = float(p)
    except Exception:
        return 0
    return 1 if f == float("inf") else -1 if f == float("-inf") else 0


def _exact_exponent(p):
    return isinstance(p, (int, _F)) or type(p).__name__ in ("Integer", "Rational")


def _real_exponent(p):
    """Whether p is an element of RR or of RealField(prec) (not a Python
    float, not NaN)."""
    if type(p) is float or isinstance(p, (int, str, _F)):
        return False
    par = getattr(p, "parent", None)
    try:
        k = _num_kind(par()) if callable(par) else None
    except Exception:
        return False
    return k is not None and not k[0] and not k[1] and p == p


def _p_norm(vals, p, root, check=None, R=None):
    """Sage's p-norm of the absolute values vals: the largest for p =
    Infinity (ValueError when there are none), else (p >= 1, else
    ValueError) root(sum of their p-th powers, p); when there are none, 0
    in QQ for an integer or rational p, 0 in p's field for a real p.  An
    exponent in RR or RealField(prec) is admitted only over a real field R
    (the powers in R: Sage keeps the vector's precision); other exponents
    (a Python float, RDF, ...) are refused, empty vectors included.
    check(vals, p) runs first, to refuse powers too large to compute."""
    if _inf_sign(p) > 0:
        return max(vals)
    if p < 1:
        raise ValueError("%s is not greater than or equal to 1" % (p,))
    real = _real_exponent(p)
    if not _exact_exponent(p) and not (real and R is not None):
        raise NotImplementedError("the norm with exponent %r (%s) is not available in sagebrush yet" % (p, type(p).__name__))
    if not vals:
        return p.parent()(0) if real else _sa().QQ(0)
    if check is not None:
        check(vals, p)
    q = R(p) if real else p
    s = vals[0] ** q
    for t in vals[1:]:
        s = s + t ** q
    return root(s, p)


def _double_norm(vals, p):
    """The p-norm of the doubles vals, as RDF and CDF vectors (IEEE double
    arithmetic: no scaling, so squares overflow and underflow): any real p,
    -Infinity the smallest, 0 the number of nonzero values."""
    inf = float("inf")
    nan = any(t != t for t in vals)
    s = _inf_sign(p)
    if s > 0:
        return float("nan") if nan else max(vals, default=0.0)
    if s < 0:
        if not vals:
            raise ValueError("zero-size array to reduction operation minimum which has no identity")
        return float("nan") if nan else min(vals)
    try:
        q = float(p)
    except (TypeError, ValueError):
        raise ValueError("vector norm 'p' must be +/- infinity or a real number, not %s" % (p,))
    if q != q:
        return q  # (a NaN exponent: NaN, empty vectors included)
    if q == 0:
        return float(sum(1 for t in vals if t != 0))
    if q == 2:
        import math
        return math.sqrt(sum(t * t for t in vals))

    def pw(t, e):
        if t == 0:
            return inf if e < 0 else 0.0
        if t == inf:
            return 0.0 if e < 0 else inf
        return t ** e
    return pw(sum(pw(t, q) for t in vals), 1.0 / q)


def _real_field(R):
    """The real field of the absolute values of a numerical field's
    elements (RR for CC, RealField(p) for ComplexField(p))."""
    k = _num_kind(R)
    if not k[0]:
        return R
    return _sa().RealField(k[2])


def _inexact_kind(F):
    """(complex, double, precision) of RDF, CDF, RR, CC, RealField(p) or
    ComplexField(p), by identity and class, never by its name; None for
    any other parent (test/inexact-kind.test.ts).
    """
    S = _sa()
    if F is S.RDF:
        return (False, True, 53)
    if F is S.CDF:
        return (True, True, 53)
    import _sage_lang
    import _sage_matrix
    import _sage_real
    if isinstance(F, (_sage_lang._RealField, _sage_real.RealField_)):
        return (False, False, int(F.prec()))
    if isinstance(F, (_sage_matrix.ComplexField_, _sage_real.ComplexField_)):
        return (True, False, int(F.prec()))
    return None


@_meet_symbolic
class FFVector(_ToNumPy):
    """A vector over a finite field.

    EXAMPLES::

        sage: v = vector(GF(5), [1, 2, 3]); v, 2*v, v*v
        ((1, 2, 3), (2, 4, 1), 4)
    """

    __slots__ = ("_base", "_e", "_space", "_immutable")
    _is_vector = True  # (marks the vector classes, subclasses too, for modules that don't import them)


    def __init__(self, base, entries):
        self._base = base
        self._immutable = False
        self._space = None  # (an element of a subspace: that subspace, its parent)
        # Read and admit the entries within the heap budget before converting.
        self._e = [base(x) for x in _admitted_entries(base, entries)]

    def __repr__(self):
        return "(" + ", ".join(repr(x) for x in self._e) + ")"

    def _latex_(self):
        from _sage_expr import _latex_vector
        return _latex_vector(self._e)

    def dict(self):
        """The nonzero entries, by position.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); vector(K, [a, 0, 3]).dict()
            {0: a, 2: 3}
        """
        return {i: x for i, x in enumerate(self._e) if x}

    def __len__(self):
        return len(self._e)

    def __iter__(self):
        return iter(self._e)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return FFVector(self._base, self._e[i])
        return self._e[i]

    def __setitem__(self, i, v):
        """Set an entry, or a slice, which keeps the vector's degree.

        EXAMPLES::

            sage: v = vector(GF(7), [1, 2, 3]); v[0] = 8; v[1:] = [4, 5]; v
            (1, 4, 5)
            sage: v[1:] = [4]
            Traceback (most recent call last):
            ...
            IndexError: slice assignment would change dimension
        """
        if self._immutable:
            raise ValueError("vector is immutable; please change a copy instead (use copy())")
        if isinstance(i, slice):
            _nf()._set_slice(self, i, v)
            return
        self._e[i] = self._entry(v)

    def __delitem__(self, i):
        raise NotImplementedError("Subscript deletion not supported by FFVector")

    def _entry(self, x):
        # (None is 0 in a number field, as Sage; elsewhere the ring decides)
        return self._base(0) if x is None and _nf_ring(self._base) else self._base(x)

    def set_immutable(self):
        """Prevent changes to the entries of this vector, which makes it hashable.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); v = vector(K, [a, 1]); v.set_immutable(); len({v, v})
            1
            sage: w = copy(v); w[0] = 0; v, w, w.is_mutable()
            ((a, 1), (0, 1), True)
        """
        self._immutable = True

    def is_immutable(self):
        """Whether changes to this vector's entries are prohibited."""
        return self._immutable

    def is_mutable(self):
        """Whether this vector's entries can be changed."""
        return not self._immutable

    def cross_product(self, other):
        """The cross product of vectors of length 3.

        EXAMPLES::

            sage: vector(GF(7), [1, 2, 3]).cross_product(vector(GF(7), [4, 5, 6]))
            (4, 6, 4)
        """
        if _vec_base(other) is None:
            raise TypeError("right must be a free module element")
        return _vector_op(self, other, "cross")

    def list(self):
        """The entries.

        EXAMPLES::

            sage: vector(GF(5), [1, 7]).list()
            [1, 2]
        """
        return list(self._e)

    def parent(self):
        """The ambient vector space (or, for an element got from a subspace, that subspace).

        EXAMPLES::

            sage: vector(GF(5), [1, 2, 3]).parent()
            Vector space of dimension 3 over Finite Field of size 5
        """
        if self._space is not None:
            return self._space
        return VectorSpace(self._base, len(self._e))

    def base_ring(self):
        """The field.

        EXAMPLES::

            sage: vector(GF(5), [1, 2]).base_ring()
            Finite Field of size 5
        """
        return self._base

    def degree(self):
        """The number of entries.

        EXAMPLES::

            sage: vector(GF(5), [1, 2, 3]).degree()
            3
        """
        return len(self._e)

    def __eq__(self, o):
        # (through coercion, as Sage: the common parent's images, _coerced_eq;
        # a Sage vector, also a list, goes there first (CORR-EQ89-1); a list
        # or tuple, of any subclass, is not a vector and is unequal, as in Sage)
        r = _coerced_eq(self, o)
        if r is not NotImplemented:
            return r
        if isinstance(o, (list, tuple)):
            return False
        return NotImplemented

    def __ne__(self, o):
        return _not_equal(self.__eq__(o))

    def __hash__(self):
        # (of an immutable vector only, as Sage: a mutable one changed after
        # it went into a dict or a set was lost in it)
        if not self._immutable:
            raise TypeError("mutable vectors are unhashable")
        return hash(tuple(self._e))

    def _order(self, o, op):
        """Compare with integral zero or a vector over a number field."""
        if _of_numpy(o) and not o and type(o).__name__ not in ("bool", "bool_"):
            o = 0
        if type(o) in (int, bool):
            from _sage_order import _relations
            return _integer_order(self, o, _relations[op])
        S = _vec_base(o)
        if S is None or not (_nf_ring(self._base) or _nf_ring(S)) or len(o) != len(self._e):
            return NotImplemented
        return _nf()._vector_order(self, o, op)

    def __lt__(self, o):
        return self._order(o, "<")

    def __le__(self, o):
        return self._order(o, "<=")

    def __gt__(self, o):
        return self._order(o, ">")

    def __ge__(self, o):
        return self._order(o, ">=")

    # (with another vector: in the ring where their base rings meet, the
    # dimensions and rings checked first, _vector_op; a list or tuple is not
    # a vector, as in Sage; the integer 0 is every vector space's zero)
    def __add__(self, o):
        if isinstance(o, int) and o == 0:
            return self.__copy__()
        if _vec_base(o) is None:
            return self.__copy__() if isinstance(o, int) and not o else NotImplemented
        return self._kept(_vector_op(self, o, "+"), o)

    def _kept(self, v, o=None):
        """v, a combination of self (and of the vector o): in the subspace
        they are both elements of, if they are."""
        S = self._space
        if S is None:
            return v
        T = S if o is None else getattr(o, "_space", None)
        if T is S:
            if v._base is self._base:
                v._space = S
        elif isinstance(S, FFSubspace) and isinstance(T, FFSubspace) and (S._base is T._base is v._base or _mod_ring(v._base)):
            # (over two fields: in the sum of the two subspaces over the field where they meet)
            v._space = S._over(v._base)._with(T._over(v._base))
        return v

    def __radd__(self, o):
        """o + self, of sum([v, w]) too, which begins with 0.

        EXAMPLES::

            sage: v = vector(GF(5), [1, 3]); sum([v, v]), 0 + v, v - 0, 0 - v
            ((2, 1), (1, 3), (1, 3), (4, 2))
        """
        if _vec_base(o) is None:
            return self.__copy__() if isinstance(o, int) and not o else NotImplemented
        return _vector_op(o, self, "+")

    def __neg__(self):
        return self._kept(FFVector(self._base, [-a for a in self._e]))

    def __sub__(self, o):
        if _vec_base(o) is None:
            return self.__copy__() if isinstance(o, int) and not o else NotImplemented
        return self._kept(_vector_op(self, o, "-"), o)

    def __rsub__(self, o):
        if _vec_base(o) is None:
            return -self if isinstance(o, int) and not o else NotImplemented
        return _vector_op(o, self, "-")

    def _inexact_meet(self, o):
        """(K, self over K, o in K) where this vector over a real or complex
        field meets a number o of another such field, as Sage: o's field
        coerces into self's (o's precision at least self's, and a complex o
        only into a complex field), so K is self's field; otherwise K has the
        lower precision, is complex when either is, and is RDF or CDF only
        for two doubles (a double counting as 53 bits; vector(RealField(80))
        times RDF(3) is over RR, vector(RDF) times CC(3) over CC).  None
        when either field is not one of these, or K is self's field and o
        already in it."""
        P, B = _scalar_parent(o), self._base
        kb, kp = _inexact_kind(B), None if P is None else _inexact_kind(P)
        if kb is not None and P is not None and _nf_ring(P):
            K = _embedded_field(P, B)
            if K is None:
                raise TypeError("the vector scalar needs a numerical embedding")
            return K, (self if K is B else FFVector(K, self._e)), K(o)
        if kb is None or kp is None:
            return None
        K = _inexact_field(B, o)
        if K is B and P == B:
            return None
        try:
            c = K(o)
        except TypeError:
            # (ComplexField(20) takes a CDF number by its parts)
            c = K(o.real(), o.imag())
        return K, (self if K is B else FFVector(K, [K(a) for a in self._e])), c

    def _finite_meet(self, o):
        """(the ring, this vector over it, o in it) when this vector is over
        GF(q) or Z/n and o is a scalar over another such ring that Sage's
        coercion meets with it (_pushout: Z/m and Z/n in Z/gcd(m, n), GF(p^k)
        with Z/n when p divides n), or over a number field and o is in a
        larger one, SR, AA or QQbar (_vector_pushout), or over AA or QQbar
        and o in QQbar or a numerical field, else None.

        TESTS::

            sage: v = vector([AA(2).sqrt()]); (v*QQbar(I)).base_ring(), QQbar(I)*v, v/QQbar(I)
            (Algebraic Field, (1.414213562373095?*I), (-1.414213562373095?*I))
        """
        B = self._base
        nf = _nf_ring(B)
        if not (nf or _mod_ring(B) or _algebraic(B)) or _vec_base(o) is not None:
            return None
        if nf:
            return _nf()._scalar_meet(self, o)
        K = _pushout(B, o)
        if K is None:
            return None
        return K, (self if K is B else FFVector(K, [K(a) for a in self._e])), K(o)

    def _in_tower(self, o):
        """This vector over the relative field of o, an extension of its base field, else None."""
        import _sage_nf
        if not _sage_nf._is_tower_element(o) or not _tower_over(o.parent(), self._base):
            return None
        T = o.parent()
        return FFVector(T, [T(a) for a in self._e])

    def _beside(self, o):
        """Whether this vector is over a number field and o an element of a
        ring _vector_pushout does not know: a polynomial, a fraction, a series."""
        if not _nf_ring(self._base):
            return False
        P = _scalar_parent(o)
        return P is not None and _ring_class(P) is None

    def __mul__(self, o):
        if getattr(o, "_gaussian", False) and _nf_ring(self._base):
            o = _nf()._i_scalar(self._base, o)
        if type(o).__name__ == "Series":
            from _sage_matrix import Vector
            return Vector._series_multiple(self, o, False)
        if _nf_base(self._base):
            product = _residue_product(self, o)
            if product is not None:
                return product
            import _sage_matrix
            if _sage_matrix._poly_scalar(o):
                return _sage_matrix.Vector.__mul__(self, o)
            v = self._in_tower(o)
            if v is not None:
                return v * o
        if _vec_base(o) is not None:
            return _vector_op(self, o, "*")
        m = self._inexact_meet(o) or self._finite_meet(o)
        if m is not None:
            K, v, c = m
            r = [a * c for a in v]
            return v._kept(FFVector(v._base, r)) if isinstance(v, FFVector) else _over(K, r)
        if isinstance(o, FFMatrix):
            return o._vecmat(self)
        import _sage_matrix
        if isinstance(o, _sage_matrix.Matrix):
            return _matrix_times_vector(o, self, True)
        if type(o).__name__ == "ndarray":
            return NotImplemented  # (the array's product, a 0-d one's too)
        c = _admit(self._base, o)
        if c is None:
            if isinstance(o, _F) or type(o).__name__ == "Rational" or _mod_ring(_scalar_parent(o)):
                # (no coercion of QQ into GF(q), nor of GF(q) into RR, as Sage)
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), _sa().parent(o)))
            if self._beside(o):
                # (in the entries' and o's common ring, K[x] or its fraction
                # field, where Sage has the vector over that)
                return _nf()._plain([a * o for a in self._e])
            return NotImplemented
        return self._kept(FFVector(self._base, [a * c for a in self._e]))

    def __rmul__(self, o):
        """o * self for a scalar o of the base ring (an integer).

        EXAMPLES::

            sage: 3 * vector(GF(5), [1, 2])
            (3, 1)
            sage: 1/2 * vector(GF(5), [1, 2])
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Rational Field' and 'Vector space of dimension 2 over Finite Field of size 5'
        """
        if getattr(o, "_gaussian", False) and _nf_ring(self._base):
            o = _nf()._i_scalar(self._base, o)
        if type(o).__name__ == "Series":
            from _sage_matrix import Vector
            return Vector._series_multiple(self, o, True)
        if _nf_base(self._base):
            product = _residue_product(self, o)
            if product is not None:
                return product
            import _sage_matrix
            if _sage_matrix._poly_scalar(o):
                return _sage_matrix.Vector.__mul__(self, o)
            v = self._in_tower(o)
            if v is not None:
                return v * o
        if _vec_base(o) is not None:
            return _vector_op(o, self, "*")
        m = self._inexact_meet(o) or self._finite_meet(o)
        if m is not None:
            K, v, c = m
            r = [c * a for a in v]
            return v._kept(FFVector(v._base, r)) if isinstance(v, FFVector) else _over(K, r)
        c = _admit(self._base, o)
        if c is None:
            if isinstance(o, _F) or type(o).__name__ == "Rational" or _mod_ring(_scalar_parent(o)):
                # (no coercion of QQ into GF(q), nor of GF(q) into RR, as Sage)
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (_sa().parent(o), self.parent()))
            if self._beside(o):
                # (in the entries' and o's common ring, K[x] or its fraction
                # field, where Sage has the vector over that)
                return _nf()._plain([o * a for a in self._e])
            return NotImplemented
        return self._kept(FFVector(self._base, [c * a for a in self._e]))

    def __truediv__(self, o):
        """self / c, as Sage: self * (1/c), the inverse in c's own ring (an
        integer's in QQ, which a vector over GF(q) refuses as a product).

        EXAMPLES::

            sage: vector(RDF, [49, 49])/RDF(49), vector(GF(5), [1, 2])/GF(5)(3)
            ((0.9999999999999999, 0.9999999999999999), (2, 4))
            sage: vector(GF(5), [1, 2])/2
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Vector space of dimension 2 over Finite Field of size 5' and 'Rational Field'
        """
        if getattr(o, "_gaussian", False) and _nf_ring(self._base):
            o = _nf()._i_scalar(self._base, o)
        if type(o).__name__ == "Series":
            from _sage_matrix import Vector
            return Vector._series_multiple(self, ~o, False)
        r = _nf_divide(self, o)
        if r is not None:
            return r
        from _sage_matrix import Matrix
        if _nf_base(self._base):
            import _sage_matrix
            if _sage_matrix._poly_scalar(o):
                return _sage_matrix.Vector.__truediv__(self, o)
        if isinstance(o, (FFMatrix, Matrix)):
            # (by a matrix: X with X*M = v, as Sage)
            from _sage_ffmat_more import _matrix_divide
            return _matrix_divide(self, o)
        if isinstance(o, (FFVector, FFMatrix)) or _vec_base(o) is not None:
            return NotImplemented
        m = self._inexact_meet(o)
        if m is not None:
            # (over the field where the two meet, as for a product:
            # vector(RDF, [2, 4])/CDF(2) is over CDF, vector(ComplexField(100),
            # [2, 4])/RealField(80)(2) over ComplexField(80))
            K, v, c = m
            inv = 1 / c
            return FFVector(K, [a * inv for a in v._e])
        if isinstance(o, int) and not isinstance(o, bool):
            # (1/o in QQ: rational division by zero for 0, as Sage)
            inv = _sa()._QQ(1, o)
        else:
            try:
                if type(o).__name__ == "ndarray":
                    raise TypeError
                inv = 1 / o
            except TypeError:
                # (Sage's refusal, naming the vector's parent and o's class, whether
                # or not o's class has its own __rtruediv__: Sage 10.10 never calls it)
                raise TypeError("unsupported operand parent(s) for /: '%r' and '%r'" % (self.parent(), type(o)))
        return self * inv

    def __rtruediv__(self, o):
        if isinstance(o, int) and o == 0:
            from _sage_matrix import _zero_over
            return _zero_over(self)
        return NotImplemented

    def dot_product(self, o):
        """The dot product, in the ring where the two base rings meet.

        EXAMPLES::

            sage: vector(GF(5), [1, 2]).dot_product(vector(GF(5), [3, 4]))
            1
            sage: vector(GF(7), [1, 2]).dot_product(vector(ZZ, [3, 4])).parent()
            Finite Field of size 7
            sage: vector(GF(7), [1, 2]).dot_product(vector(GF(7), [3]))
            Traceback (most recent call last):
            ...
            ArithmeticError: degrees (2 and 1) must be the same
        """
        import _sage_matrix
        if isinstance(o, _sage_matrix.SeriesVector):
            return _sage_matrix._series_op(self, o, "dot")
        if _vec_base(o) is None:
            raise TypeError("Cannot convert %s to sage.modules.free_module_element.FreeModuleElement" % type(o).__name__)
        return _vector_op(self, o, "dot")

    def _dot(self, o):
        # (the dot product with entries o over this field, of this length)
        s = self._base.zero()
        for a, b in zip(self._e, o):
            s = s + a * b
        return s

    def norm(self, p=2):
        """The p-norm: over RDF and CDF in double arithmetic (any real p;
        -Infinity the smallest entry, 0 the number of nonzero entries);
        over RR, CC and the real and complex fields of other precisions in
        the real field of that precision (p >= 1 or Infinity); exactly in AA
        over AA and QQbar (an integer p >= 1, or Infinity).  Finite fields
        and Z/nZ have no absolute value: ArithmeticError.

        EXAMPLES::

            sage: vector(RDF, [3, 4]).norm(), vector(RDF, [3, 4]).norm(Infinity)
            (5.0, 4.0)
            sage: vector(RealField(100), [1, 1]).norm()
            1.4142135623730950488016887242
            sage: vector(RR, [RR('1e200'), RR('1e200')]).norm()
            1.41421356237310e200
            sage: v = vector(QQbar, [I, 1]).norm(); v, v.parent()
            (1.414213562373095?, Algebraic Real Field)
            sage: vector(GF(7), [3, 4]).norm()
            Traceback (most recent call last):
            ...
            ArithmeticError: absolute value not defined on integers modulo n.
        """
        import _sage_qqbar as qb
        B = self._base
        D = _rdf_loaded()
        if D is not None and (B is D.RDF or B is D.CDF):
            return D.RealDoubleElement(_double_norm([abs(complex(x)) for x in self._e], p))
        if isinstance(B, (_ff.IntegerModRing_, _ff.FiniteField_ext)):
            if self._e and isinstance(B, _ff.FiniteField_ext):
                raise TypeError("bad operand type for abs(): '%s'" % type(self._e[0]).__name__)
            if self._e:
                raise ArithmeticError("absolute value not defined on integers modulo n.")
            return _p_norm([], p, None)
        if B is qb.AA or B is qb.QQbar:
            vals = [qb.AA(abs(x)) for x in self._e]

            def check(vals, q):
                # (exact powers grow with q: an integer q up to _EXACT_NORM_P)
                if not (isinstance(q, int) or type(q).__name__ == "Integer") or q > _EXACT_NORM_P:
                    raise NotImplementedError("the %s-norm of a vector over %r is not available in sagebrush yet" % (q, B))
            return _p_norm(vals, p, lambda s, q: s if q == 1 else s.nth_root(int(q)), check)
        import _sage_nf
        if isinstance(B, _sage_nf.NumberField_absolute):
            # (Sage's checks of p; the norm itself, an element of K, QQ or
            # SR by the embedding, is not modelled)
            if self._e and (_inf_sign(p) > 0 or not p < 1):
                raise NotImplementedError("the norm of a vector over %r is not available in sagebrush yet" % (B,))
            return _p_norm([], p, None)
        if _num_kind(B) is not None:
            R = _real_field(B)
            vals = [R(abs(x)) for x in self._e]

            def root(s, q):
                if q == 1:
                    return s
                if q == 2:
                    return s.sqrt()
                # (1/q as Sage: exact for an integer or rational q, then
                # rounded into R; for a real q, in q's own field)
                e = R(1) / R(q) if isinstance(q, int) or type(q).__name__ == "Integer" else R(1 / q)
                return s ** e
            return _p_norm(vals, p, root, R=R)
        raise NotImplementedError("the norm of a vector over %r is not available in sagebrush yet" % (B,))

    def is_zero(self):
        """Whether all entries are 0.

        EXAMPLES::

            sage: vector(GF(5), [5, 10]).is_zero()
            True
        """
        return not any(self._e)

    def __bool__(self):
        return any(self._e)

    def hamming_weight(self):
        """The number of nonzero entries.

        EXAMPLES::

            sage: vector(GF(2), [1, 0, 1, 1]).hamming_weight()
            3
        """
        return _sa().Integer(sum(1 for a in self._e if a))

    def nonzero_positions(self):
        """The positions of the nonzero entries.

        EXAMPLES::

            sage: vector(GF(2), [1, 0, 1, 1]).nonzero_positions()
            [0, 2, 3]
        """
        return [i for i, a in enumerate(self._e) if a]

    def support(self):
        """The positions of the nonzero entries.

        EXAMPLES::

            sage: vector(GF(2), [1, 0, 1, 1]).support()
            [0, 2, 3]
        """
        return [i for i, a in enumerate(self._e) if a]


    def __copy__(self):
        v = FFVector(self._base, self._e)
        v._space = self._space
        return v

    def __deepcopy__(self, memo):
        # Preserve the parent: rebuilding field elements can produce a
        # different extension field with the same defining polynomial.
        v = self.__copy__()
        v._immutable, v._space = self._immutable, self._space
        return v

    def __getattr__(self, name):
        if name in _MORE_VECTOR and _load_more():
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | _MORE_VECTOR)


def _rhs_entries(b, n, what):
    """The entries of a right-hand side that must have n: read boundedly
    (at most n + 1), and the number actually read checked, not only the
    length b declares (a list subclass may iterate more or fewer entries
    than its len), with Sage's ValueError."""
    from _sage_matrix import _bounded_list
    msg = "number of %s of self must equal degree of right-hand side" % what
    if hasattr(b, "__len__") and len(b) != n:
        raise ValueError(msg)
    try:
        b = _bounded_list(b, n + 1)
    except ValueError:
        raise ValueError(msg)
    if len(b) != n:
        raise ValueError(msg)
    return b


# ------------------------------------------------------------------ elimination

def _echelon(rows, base, ncols, want_rows=True, lim=None):
    """(reduced row echelon form, pivot columns, determinant factor) by
    Gauss-Jordan elimination over the field; the form is None when
    want_rows is false and the engine computed the rest.  lim (a numerical
    field's) takes pivots only in the first lim columns."""
    nrows = len(rows)
    if not nrows:
        return [], [], base.one()
    if lim is None:
        X, p = _ext_route(base, nrows, min(nrows, ncols), ncols)
        if p:
            # (no determinant factor: det has its own way there)
            return X.echelon(rows, base, p, ncols, want_rows) + (None,)
    B = _ech_bin(base, nrows, ncols)
    p = B._ech_bin_route(base, nrows, ncols, want_rows, B._ech_out_cost(base, nrows, ncols) if want_rows else 0) if B else None
    if p:
        box = B._ech_bin_call(rows, base, nrows, ncols, p, want_rows)
        if box is not None:
            rd = box.pop()
            piv, d = box
            del box
            m = B._ech_rows(rd, base, nrows, ncols) if want_rows else None
            del rd
            return m, piv, _ff._elt(base, d)
    p = _engine_echelon_route(base, len(rows), ncols)
    if p:
        return _engine_echelon(rows, base, ncols, p, want_rows)
    if type(base).__name__ in ("_AlgebraicField", "_AlgebraicRealField") and lim is None and len(
            {id(x._gen) for r in rows for x in r if x._gen is not None}) > 1:
        import _sage_eigen
        box = _sage_eigen.closed_echelon(rows, base, ncols, want_rows)
        if box is not None:
            return box
    m = [list(r) for r in rows]
    one = base.one()
    pivots = []
    det = one
    r = 0
    nrows = len(m)
    # (a numerical field: Sage's scaled partial pivoting.  The pivot is the
    # nonzero entry of the column whose |a| over the largest |a| of its row
    # as given (that scale moves with the row) is largest, the first on
    # ties; the row is scaled by the pivot's reciprocal from the column on
    # and x + (-f) y is added to each other row, from the column on, so a
    # residue left in an earlier column stays, as in Sage.  The first
    # nonzero entry lost a whole equation, as in [[2^-110, 1], [2^-80,
    # 2^-80]] x = (1, 0) over RealField(64), solved as (0, 1) for Sage's
    # (-1, 1); the largest one made [[1, 1], [41, 41]] over RealField(64)
    # rank 2, where its scaled rows tie and the first is exact)
    numeric = getattr(base, "_numeric", False)
    if numeric:
        scale = [max([abs(x) for x in row], default=None) for row in m]
        # (over ComplexField(p) only in the columns that are pivots of the
        # entries as stored: a column that depends on earlier ones is exactly
        # 0 from here down, and a residue there was taken as a pivot, rank 4
        # for a matrix whose last row doubles the first.  Where rounding
        # loses such a pivot, a later column may stand in for it)
        exact = None
        if type(base).__name__ == "ComplexField_":
            import _sage_realmat
            exact = _sage_realmat.pivots(rows, ncols if lim is None else lim, base)
    for c in range(ncols if lim is None else lim):
        piv = None
        if numeric:
            if exact is not None and r >= sum(j <= c for j in exact):
                for i in range(r, nrows):
                    m[i][c] = base.zero()
                continue
            big = None
            for i in range(r, nrows):
                x = m[i][c]
                if x:
                    a = abs(x) / scale[i]
                    if big is None or a > big:
                        piv, big = i, a
            if piv is None:
                continue
            if piv != r:
                m[r], m[piv] = m[piv], m[r]
                scale[r], scale[piv] = scale[piv], scale[r]
                det = -det
            inv = 1 / m[r][c]
            det = det * m[r][c]
            m[r][c:] = [x * inv for x in m[r][c:]]
            pr = m[r]
            for i in range(nrows):
                if i != r and m[i][c]:
                    mf = -m[i][c]
                    m[i][c:] = [x + mf * y for x, y in zip(m[i][c:], pr[c:])]
            pivots.append(c)
            r += 1
            if r == nrows:
                break
            continue
        else:
            for i in range(r, nrows):
                if m[i][c]:
                    piv = i
                    break
        if piv is None:
            continue
        if piv != r:
            m[r], m[piv] = m[piv], m[r]
            det = -det
        inv = 1 / m[r][c]
        det = det * m[r][c]
        m[r] = [x * inv for x in m[r]]
        for i in range(nrows):
            if i != r and m[i][c]:
                f = m[i][c]
                m[i] = [x - f * y for x, y in zip(m[i], m[r])]
        pivots.append(c)
        r += 1
        if r == nrows:
            break
    if numeric and exact is not None and len(pivots) == len(exact) and lim is None:
        m[r:] = [[base.zero()] * ncols for _ in m[r:]]  # (rows that are 0, their residues in the pivot columns too)
    if hasattr(one, "_exactified"):
        # (over QQbar and AA: rational entries exact, as Sage's are after
        # its elimination's zero tests, so that they print as rationals)
        m = [[x._exactified() for x in row] for row in m]
    return m, pivots, det


# ------------------------------------------------------------------ matrices

def _ff_index(k, n):
    """a finite-field matrix's row or column index as Sage reads it: a slice as it is, else an integer (a float
    is "index must be an integer"), in range"""
    if isinstance(k, slice):
        # (a zero step is refused here, before the other index is read, as Sage's)
        if k.step == 0:
            raise ValueError("slice step cannot be zero")
        return k
    if isinstance(k, (list, tuple, range)):
        # (a list of indices, as before: an empty one selects nothing)
        return k
    import operator
    try:
        k = operator.index(k)
    except TypeError:
        raise TypeError("index must be an integer") from None
    if not -n <= k < n:
        raise IndexError("matrix index out of range")
    return k


def _binary_extension(base):
    # The dense binary-extension matrix class has distinct copy and
    # empty echelon conventions. Larger degrees use generic matrices.
    return isinstance(base, _ff.FiniteField_ext) and base.characteristic() == 2 and 1 < base.degree() <= 16


def _cells_text(cells, w, rc, cc):
    """The rows of strings cells, each entry w wide, as a matrix prints, with
    its lines before the rows rc and the columns cc."""
    if not rc and not cc:
        return "\n".join("[" + " ".join(c.rjust(w) for c in r) + "]" for r in cells)
    # (subdivided: | between column blocks, a -+- line between row blocks)
    cuts = [0] + list(cc) + [len(cells[0]) if cells else 0]
    segs = [(cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1)]
    # (a line before row i for each time i is listed, so also at the
    # bottom edge and twice for a repeated index, as Sage prints them)
    sep = "[" + "+".join("-" * max(0, (b - a) * (w + 1) - 1) for a, b in segs) + "]"
    lines = []
    for i, r in enumerate(cells):
        lines.extend([sep] * rc.count(i))
        lines.append("[" + "|".join(" ".join(c.rjust(w) for c in r[a:b]) for a, b in segs) + "]")
    lines.extend([sep] * rc.count(len(cells)))
    return "\n".join(lines)


@_meet_symbolic
class FFMatrix(_ToNumPy):
    """A dense matrix over a finite field.

    EXAMPLES::

        sage: A = matrix(GF(7), [[1, 2], [3, 4]]); A
        [1 2]
        [3 4]
        sage: A^-1, A.det(), A.charpoly(), A.multiplicative_order()
        (
        [5 1]
        [5 3], 5, x^2 + 2*x + 5, 48
        )

    With an operand over another GF(q) or Z/n, where Sage's coercion meets
    the two rings (_meet): a Z/n element enters GF(p^k) through its integer
    lift when p divides n::

        sage: matrix(Zmod(12), [[1, 2]]) * matrix(Zmod(9), [[1], [1]])
        [0]
        sage: (GF(3)(2) * matrix(Zmod(12), [[1, 2]])).parent()
        Full MatrixSpace of 1 by 2 dense matrices over Finite Field of size 3
        sage: (GF(4, 'a')(1) * matrix(Zmod(6), [[1]])).parent()
        Full MatrixSpace of 1 by 1 dense matrices over Finite Field in a of size 2^2
        sage: matrix(GF(4, 'a'), [[1]]) * matrix(Zmod(6), [[3]])
        [1]

    A Python complex (or float) keeps Python's refusal, as Sage's names
    types too, though Sage's names its own matrix class::

        sage: complex(1, 2) * matrix(GF(5), [[1]])  # sagebrush only (Sage: ... 'complex' and 'sage.matrix.matrix_modn_dense_flint.Matrix_modn_dense_flint')
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand type(s) for *: 'complex' and 'FFMatrix'
    """

    __slots__ = ("_base", "_rows_", "_ncols", "_subdiv", "_immutable", "_w", "_nr", "_bits", "_held")

    # (the entries: rows of elements in _rows_, or, for a matrix over a
    # prime field the engine takes built from plain ints or returned by the
    # engine, one array('Q') in _w (row-major, each in [0, p)) with _rows_
    # None until the rows are first read; then the rows are made once and
    # _w is dropped, so the two forms never coexist. The words are never
    # written after the matrix is made: setting an entry reads the rows
    # first, as before). A GF(2) product can instead hold immutable bit
    # rows in _w. A multiplication caches those rows on a factor in _bits,
    # which counts only until the rows of elements are first handed out:
    # from then on their holder can write at any time (in a second thread,
    # or from an entry whose conversion multiplies this matrix). _held says
    # so. It is never cleared, so a product racing with a write can't leave
    # old entries behind for a later one.
    @property
    def _rows(self):
        self._held = True
        self._bits = None
        r = self._rows_
        if r is None:
            r = _materialize(self)
        return r

    @_rows.setter
    def _rows(self, v):
        self._held = True
        self._rows_ = v
        self._w = None
        self._bits = None

    def __init__(self, base, rows, ncols=None):
        # read boundedly, within the heap budget, and check the shape and
        # the heap its entries take before converting anything
        rows = _admitted_rows(base, rows, ncols)
        ncols = ncols if ncols is not None else (len(rows[0]) if rows else 0)
        if any(len(r) != ncols for r in rows):
            raise ValueError("the rows of a matrix must all have %d entries" % ncols)
        _admit_size(base, len(rows), ncols)
        self._base = base
        charge = _entry_charge(base)
        if charge is not None:
            # (charged by what the entries hold, row by row as converted)
            self._rows = [charge.row([base(x) for x in r]) for r in rows]
        else:
            self._rows = [[base(x) for x in r] for r in rows]
        self._held = False  # (the lists were made here)
        self._ncols = ncols
        self._subdiv = None

    # ---- data
    def parent(self):
        """The matrix space.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).parent()
            Full MatrixSpace of 2 by 2 dense matrices over Finite Field of size 7
        """
        return MatrixSpace(self._base, self.nrows(), self.ncols())

    def base_ring(self):
        """The field.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2]]).base_ring()
            Finite Field of size 7
        """
        return self._base

    def __getstate__(self):
        # (a packed matrix pickles as its rows, as any other: the state never
        # holds the words)
        self._rows
        return None, {k: getattr(self, k) for k in FFMatrix.__slots__ if k not in ("_nr", "_bits", "_held") and hasattr(self, k)}

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: matrix(GF(7), 2, 3).nrows(), matrix(GF(7), 2, 3).ncols()
            (2, 3)
        """
        if self._rows_ is None:
            return self._nr
        return len(self._rows_)

    def ncols(self):
        """The number of columns.

        EXAMPLES::

            sage: matrix(GF(7), 2, 3).ncols()
            3
        """
        return self._ncols

    def dimensions(self):
        """(rows, columns).

        EXAMPLES::

            sage: matrix(GF(7), 2, 3).dimensions()
            (2, 3)
        """
        return (self.nrows(), self.ncols())

    def is_square(self):
        """Whether square.

        EXAMPLES::

            sage: matrix(GF(7), 2, 2).is_square()
            True
        """
        return self.nrows() == self.ncols()

    def __repr__(self):
        return self.str()

    def str(self, rep_mapping=None, zero=None, plus_one=None, minus_one=None):
        """The entries, as the matrix is printed, also of a large matrix.  The
        text of an element is its value in the dictionary rep_mapping, or that
        of the function rep_mapping; zero, plus_one and minus_one are the texts
        of 0, 1 and -1.

        EXAMPLES::

            sage: A = matrix(GF(5), [[0, 1], [4, 3]]); print(A.str(lambda x: '<%s>' % x))
            [<0> <1>]
            [<4> <3>]
            sage: print(A.str({3: 'three'}, zero='.', minus_one='-'))
            [    .     1]
            [    - three]
        """
        m, n = self.nrows(), self.ncols()
        if not m or not n:
            return "[]"
        from _sage_matrix import _shape, _check_allocation, _allocation_allowance
        _shape(m, n)

        R, sa = self._base, _sa()
        # (the entries of a Matrix over ZZ and QQ are Python's numbers)
        own = getattr(self, "_poly", None) or (R if R is sa.ZZ or R is sa.QQ else lambda x: x)
        if isinstance(R, _ff.IntegerModRing_) and R.order() == 2:
            minus_one = None  # (as in Sage: modulo 2 the 1 is written as 1)
        marks = [(c, t) for c, t in ((0, zero), (1, plus_one), (-1, minus_one)) if t is not None]
        if marks and not callable(rep_mapping):
            rep_mapping = {**(rep_mapping or {}), **{self._entry(c): t for c, t in marks}}
        if rep_mapping is None:
            render = _nf_texts() if _nf_base(R) else repr
        elif callable(rep_mapping):
            render = lambda x: rep_mapping(own(x))
        else:
            render = lambda x: rep_mapping[x] if x in rep_mapping else repr(x)
        if type(R).__name__ in ("_AlgebraicField", "_AlgebraicRealField") and not callable(rep_mapping):
            render = _algebraic_texts(render)

        horizontal, vertical = self._subdiv or ([], [])
        allowance, width, cells = _allocation_allowance(), 1, []
        for row in self._rows:
            # (the text has at least this size: asked before a row more is written)
            size = (m + len(horizontal)) * (n * (width + 1) + len(vertical) + 3)
            _check_allocation("Matrix text", 4 * size, allowance, "one matrix")
            cells.append([render(x) for x in row])
            width = max(width, max(map(len, cells[-1])))
        size = (m + len(horizontal)) * (n * (width + 1) + len(vertical) + 3)
        _check_allocation("Matrix text", 4 * size, allowance, "one matrix")
        cuts = [0] * (n + 1)
        breaks = [0] * (m + 1)
        for j in vertical:
            if 0 <= j <= n:
                cuts[j] += 1
        for i in horizontal:
            if 0 <= i <= m:
                breaks[i] += 1
        sep = ["|" * count if count or j == 0 else " " for j, count in enumerate(cuts[:-1])]
        end = "|" * cuts[n] + "]"
        divider = "[" + "".join(s.replace("|", "+").replace(" ", "-") + "-" * width
                                for s in sep) + "+" * cuts[n] + "]" if horizontal else ""
        lines = []
        for i, row in enumerate(cells):
            lines.extend([divider] * breaks[i])
            lines.append("[" + "".join(s + x.rjust(width) for s, x in zip(sep, row)) + end)
        lines.extend([divider] * breaks[m])
        return "\n".join(lines)


    def _latex_(self):
        import _sage_expr
        return _sage_expr._latex_matrix(self._rows, self._ncols)

    def __getitem__(self, ij):
        # (one entry of a packed matrix, by a pair of plain ints in range:
        # read from the words, which are never written)
        w = self._w
        if type(ij) is tuple and len(ij) == 2 and type(ij[0]) is int and type(ij[1]) is int:
            r, c = (self._nr if w is not None else len(self._rows_)), self._ncols
            i, j = ij
            if -r <= i < r and -c <= j < c:
                if w is None:
                    return self._rows_[i][j]
                if i < 0:
                    i += r
                if j < 0:
                    j += c
                if type(w) is _BitRows:
                    at = i * w.stride + (j >> 3)
                    byte = w.pieces[0][at] if at < w.size else w.pieces[at // w.size][at % w.size]
                    return w.values[(byte >> (j & 7)) & 1]
                v = w[i * c + j]
                bits = self._bits
                return bits.values[v] if bits else _ff._elt(self._base, v)
        from _sage_matrix import _count, _read_key
        if isinstance(ij, tuple):
            # (a pair, then the row read, its type and its range checked, before the column, as Sage: B[3, h] is
            # an IndexError, B[1.5, 2] a TypeError)
            if len(ij) != 2:
                raise IndexError("index must be an integer or pair of integers")
            i = _ff_index(_read_key(ij[0]), len(self._rows))
            j = _ff_index(_read_key(ij[1]), self._ncols)
            if isinstance(i, int) and isinstance(j, int):
                return self._rows[i][j]
            return self._block(i, j)
        if isinstance(ij, (slice, list, tuple)):
            return self._block(ij, slice(None))
        return _frozen(FFVector(self._base, self._rows[_read_key(ij)]))

    def _block(self, i, j):
        # (rows and columns each by an index, a slice or a list of indices, as Matrix.__getitem__; the
        # block's shape is checked before its indices are read, and kept when it has no rows)
        from _sage_matrix import _count, _select, _shape
        asked = (i, len(self._rows)), (j, self._ncols)
        _shape(*(len(k) if isinstance(k, range) else _count(k, n) for k, n in asked))
        # (the entries of a range differ, and only -n, ..., n - 1 are indices: a longer one is not listed)
        if any(isinstance(k, range) and len(k) > 2 * n for k, n in asked):
            raise IndexError("matrix index out of range")
        i, j = (list(k) if isinstance(k, range) else k for k in (i, j))
        rs, cs = _select(i, len(self._rows))[0], _select(j, self._ncols)[0]
        rows = self._rows
        return FFMatrix(self._base, [[rows[r][c] for c in cs] for r in rs], len(cs))

    def __iter__(self):
        """The rows, one after the other, as vectors that may be changed (M[i] and M.rows() are immutable)."""
        return (FFVector(self._base, self._rows[i]) for i in range(len(self._rows)))

    def __setitem__(self, ij, v):
        from _sage_matrix import _set_matrix_entries
        _set_matrix_entries(self, ij, v, self._entry)

    def _entry(self, x):
        R = self._base
        if x is None and (isinstance(R, _ff.IntegerModRing_) or _nf_ring(R) or
                          isinstance(R, _ff.FiniteField_ext) and R.order() < 2**16 or
                          getattr(R, "_numeric", False) and (_num_kind(R) or (False,))[0]):
            return R(0)
        if type(x).__name__ in ("Polynomial", "MPolynomial", "Polynomial_ff") and (
                getattr(R, "_numeric", False) or _alg_base(R) or type(x).__name__ == "MPolynomial" and isinstance(R, _ff.IntegerModRing_)):
            if x.degree() > 0:
                raise TypeError("cannot convert nonconstant polynomial")
            return R(x[0] if type(x).__name__ == "Polynomial_ff" else x.constant_coefficient())
        if type(x) is str and _num_kind(R) == (True, True, 53):
            try:
                return R(x)
            except ValueError as e:
                # (an expression, as Sage reads it: '2/3', '1 + 2*I')
                try:
                    return R(_sa().SR(x))
                except (TypeError, ValueError, SyntaxError, NameError):
                    raise e from None
        return R(x)

    def set_immutable(self):
        """Make the matrix immutable (an entry can no longer be set), as Sage's.

        EXAMPLES::

            sage: M = matrix(GF(2), [[1]]); M.set_immutable(); M.is_immutable()
            True
        """
        self._immutable = True

    def is_immutable(self):
        """Whether the matrix is immutable.

        EXAMPLES::

            sage: matrix(GF(2), [[1]]).is_immutable()
            False
        """
        return getattr(self, "_immutable", False)

    def rows(self):
        """The rows, as vectors.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).rows()
            [(1, 2), (3, 4)]
        """
        return [_frozen(FFVector(self._base, r)) for r in self._rows]

    def set_column(self, col, v):
        """Replace column col by the entries of v.

        EXAMPLES::

            sage: M = matrix(RDF, 2); M.set_column(col=1, v=[-1, 3]); M.column(1)
            (-1.0, 3.0)
        """
        from _sage_matrix import _set_column
        _set_column(self, col, v)

    def columns(self):
        """The columns, as vectors.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).columns()
            [(1, 3), (2, 4)]
        """
        _admit_size(self._base, self._ncols, len(self._rows))
        return [_frozen(FFVector(self._base, [r[j] for r in self._rows])) for j in range(self._ncols)]

    def row(self, i):
        """Row i, a vector.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).row(1)
            (3, 4)
        """
        return FFVector(self._base, self._rows[i])

    def column(self, j):
        """Column j, a vector.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).column(1)
            (2, 4)
        """
        return FFVector(self._base, [r[j] for r in self._rows])

    def list(self):
        """The entries, row by row.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).list()
            [1, 2, 3, 4]
        """
        return [x for r in self._rows for x in r]

    __lt__, __le__, __gt__, __ge__ = _integer_orders()

    def __eq__(self, o):
        # through coercion, as Sage: the images in the common parent
        # (_coerced_eq: c times the identity for a scalar c and a square
        # matrix); it was NotImplemented for a scalar, so A * A.inverse()
        # == 1 was False
        if isinstance(o, FFMatrix) and self._base is o._base:
            a, b = self._bits, o._bits
            if a and b and not self._held and not o._held:
                return self.dimensions() == o.dimensions() and a.pieces == b.pieces
        return _coerced_eq(self, o)

    def __ne__(self, o):
        return _not_equal(self.__eq__(o))

    def _scalar_identity(self, o, op, left):
        """o as o times the identity, for A + o, A - o and o - A (a square
        A), or None when o is not a scalar; a non-square A is Sage's
        TypeError."""
        if isinstance(o, (list, tuple, str)):
            return None
        c = self._scalar(o)
        if c is None:
            return None
        n = len(self._rows)
        if n != self._ncols and c == self._base.zero():
            # (A + 0 is A for any shape, as in Sage)
            return FFMatrix(self._base, [[c] * self._ncols for _ in self._rows], self._ncols)
        if n != self._ncols:
            op_parent = o.parent() if callable(getattr(o, "parent", None)) else _sa().ZZ
            pair = (op_parent, self.parent()) if left else (self.parent(), op_parent)
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op,) + pair))
        zero = self._base.zero()
        return FFMatrix(self._base, [[c if i == j else zero for j in range(n)] for i in range(n)], n)

    def __hash__(self):
        # (a zero matrix hashes as 0 and c times the identity as c, which
        # they equal, as in Sage; one pass, no copy: _matrix_hash)
        return _matrix_hash(self._rows, self._ncols)

    def __copy__(self):
        """A copy whose entries can be set, also of an immutable matrix.

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2]]); A.set_immutable(); B = copy(A); B[0, 0] = 5; A, B
            ([1 2], [5 2])
        """
        # (the subdivisions kept or not as by Sage's matrix class for the
        # base: dropped over Z/n, n != 2 (GF(p), p odd, among them) and over
        # GF(2^k), 1 < k <= 16; kept over GF(2) and the other fields)
        m = self._unshared()
        sd = getattr(self, "_subdiv", None)
        B = self._base
        drop = (isinstance(B, _ff.IntegerModRing_) and B._n != 2) or _binary_extension(B)
        if sd is not None and not drop:
            m._subdiv = (list(sd[0]), list(sd[1]))
        return m

    def __deepcopy__(self, memo):
        """A copy without subdivisions, immutable when self is, but over a
        field with 2^k elements, k > 1 (both as Sage).

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2]]); A.set_immutable(); deepcopy(A).is_immutable()
            True
            sage: A = matrix(GF(4), [[1, 0]]); A.set_immutable(); deepcopy(A).is_immutable()
            False
        """
        m = self._unshared()
        if self.is_immutable() and not _binary_extension(self._base):
            m.set_immutable()
        memo[id(self)] = m
        return m

    def _unshared(self):
        w = self._w
        if type(w) is _BitRows:
            # Both copies materialize their own rows before a write.
            _admit_size(self._base, self._nr, self._ncols)
            return _packed(self._base, self._nr, self._ncols, w)
        return FFMatrix(self._base, self._rows, self._ncols)

    def copy(self):
        """A copy (mutable independently).

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2]]); B = A.copy(); B[0, 0] = 5; A, B  # sagebrush only
            ([1 2], [5 2])
        """
        return self.__copy__()

    def transpose(self):
        """The transpose.

        EXAMPLES::

            sage: matrix(GF(5), 2, 3, range(6)).transpose()
            [0 3]
            [1 4]
            [2 0]
        """
        _admit_size(self._base, self._ncols, len(self._rows))
        m = FFMatrix(self._base, [[r[j] for r in self._rows] for j in range(self._ncols)], len(self._rows))
        sd = getattr(self, "_subdiv", None)
        if sd is not None:
            m._subdiv = (list(sd[1]), list(sd[0]))
        return m

    T = property(transpose)

    # ---- arithmetic
    _is_ffmatrix = True

    def _scalar(self, c):
        if getattr(c, "_gaussian", False) and _nf_ring(self._base):
            c = _nf()._i_scalar(self._base, c)
        return _admit(self._base, c)

    def _numeric_eq(self, o):
        """self == o in the field where they meet when o is not admitted
        (_pushout), else None.  Entry by entry: a converted copy of the
        matrix ran out of heap for zero_matrix(AA, 512) == 1.0 in 96 MB
        (daybreak2's HARD-F4E-1)."""
        F = _pushout(self._base, o)
        if F is None:
            return None
        c, zero = F(o), F.zero()
        if not c == zero and len(self._rows) != self._ncols:
            return False
        for i, r in enumerate(self._rows):
            for j, x in enumerate(r):
                if not F(x) == (c if i == j else zero):
                    return False
        return True

    def _numeric_op(self, o, op, left=False):
        """self op o (o op self when left) in the field where they meet when
        o is not admitted (_pushout), else None: each entry is converted
        into the result as it is built, with no converted copy of the
        matrix (HARD-F4E-1).  For + and -, o is o times the identity (0
        for any shape, as in Sage)."""
        F = _pushout(self._base, o)
        if F is None:
            A = _nf()._beside_scalar(self, o) if _ring_class(self._base) in ("nf", "rel", "AA", "QQbar") else None
            if A is None:
                return None
            if left:
                return o + A if op == "+" else o - A if op == "-" else o * A
            return A + o if op == "+" else A - o if op == "-" else A * o if op == "*" else A / o
        c, zero = F(o), F.zero()
        n, m = len(self._rows), self._ncols
        _admit_size(F, n, m)  # (the result is over F, whose entries can cost more)
        if op in "+-":
            # (a zero from another GF(p) or Z/m still needs a square matrix:
            # Sage coerces it into the matrix space first)
            # (so does one of a lower precision)
            if n != m and (not c == zero or _mod_ring(F) or _inexact_kind(self._base) is not None and _inexact_kind(F)[2] < _inexact_kind(self._base)[2]):
                op_parent = o.parent() if callable(getattr(o, "parent", None)) else type(o)
                pair = (op_parent, self.parent()) if left else (self.parent(), op_parent)
                raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op,) + pair))
            if op == "+":
                f = lambda x, d: F(x) + d
            elif left:
                f = lambda x, d: d - F(x)
            else:
                f = lambda x, d: F(x) - d
            return FFMatrix(F, [[f(x, c if i == j else zero) for j, x in enumerate(r)] for i, r in enumerate(self._rows)], m)
        if op == "/":
            c = 1 / c
        return FFMatrix(F, [[F(x) * c for x in r] for r in self._rows], m)

    def _coerced(self, o, op):
        """self and the matrix o over their common field, as Sage's
        coercion has it: the same field, or QQbar for AA with QQbar.  Any
        other pair is Sage's TypeError, before any entry is read: a zero,
        non-overlapping or empty product of matrices over QQ(sqrt2) and
        QQ(sqrt3) was a zero matrix, and AA + QQbar was over AA, the left
        operand's field (astra's CORR-ABC-1/2)."""
        F = _meet(self._base, o._base)
        if F is None and _ring_class(self._base) is not None and _ring_class(o._base) is not None:
            return _nf()._matrices_meet(self, o, op)
        if F is None:
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, self.parent(), o.parent()))
        return (self if self._base is F else FFMatrix(F, self._rows, self._ncols)), (o if o._base is F else FFMatrix(F, o._rows, o._ncols))

    def _beside_sr(self, o, op):
        """This matrix and the matrix o over SR over the ring where they
        meet, or None for any other o or a finite field."""
        from _sage_matrix import Matrix
        if isinstance(o, Matrix) and _is_sr(o._base) and getattr(self._base, "_is_generic_field", False):
            return _nf()._matrices_meet(self, o, op)
        return _beside_loose(self, o)

    def _solve_meet(self, b):
        """This matrix and the right-hand side b (a matrix or vector) over
        the ring where they meet, when that is not where solve_right takes
        them itself: b was converted into this matrix's field, 1.5 to the
        rational 3/2 of a number field.  Else None."""
        from _sage_matrix import Matrix, Vector, SeriesVector
        mat = isinstance(b, (Matrix, FFMatrix))
        if not mat and not (isinstance(b, (Vector, FFVector)) and not isinstance(b, SeriesVector)):
            return None
        R, S = self._base, b.base_ring()
        if R is S or S is _sa().ZZ or "mod" in (_ring_class(R), _ring_class(S)) or _ring_class(R) is None or _ring_class(S) is None or _ring_class(R) == _ring_class(S) == "num" \
                or not mat and _shape(b)[3] != self.nrows() or mat and b.nrows() != self.nrows():
            return None
        if S is _sa().QQ:
            return None
        P = _matrix_ring(R, S, "solve")
        if P is R and _ring_class(S) not in ("SR", "nf"):
            return None
        if P is None:
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self.parent(), b.parent()))
        if mat:
            return _nf()._matrices_meet(self, b, "solve")
        if _ring_class(P) in ("num", None):
            conv = lambda x: _in_matrix_ring(P, x)
            return FFMatrix(P, [[conv(x) for x in r] for r in self._rows], self._ncols), FFVector(P, [conv(x) for x in b])
        A = _nf()._matrices_meet(self, FFMatrix(S, [list(b)], len(b)) if isinstance(b, FFVector) else _vector_matrix(b), "solve")
        return A[0], (_sa().vector(P, A[1]._rows[0]) if _is_sr(P) else FFVector(A[0]._base, A[1]._rows[0]))

    def _from_qq(self, o, op=None, left=False):
        """A QQ or ZZ matrix o as a matrix over this (QQbar) field; a ZZ
        matrix as one over this finite field, as Sage coerces ZZ into every
        ring (o was taken as a scalar, entry by entry: a matrix of
        matrices).  With op (self op o, or o op self when left), Sage's
        TypeError for operands of the wrong shapes, and, over a finite
        field, for a matrix over QQ or another ring; o itself otherwise."""
        import _sage_matrix
        if not isinstance(o, _sage_matrix.Matrix):
            return o
        generic = getattr(self._base, "_is_generic_field", False)
        if op is not None:
            a, b = (o, self) if left else (self, o)
            bad = a.ncols() != b.nrows() if op == "*" else a.dimensions() != b.dimensions()
            if bad or not (generic or o._base is _sa().ZZ):
                raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, a.parent(), b.parent()))
        if generic or o._base is _sa().ZZ:
            return FFMatrix(self._base, o._rows, o.ncols())
        return o

    def _beside(self, o):
        """This matrix over a number field as a plain Matrix of its entries when o, a matrix or a vector,
        has entries that are not numbers (polynomials), else None: the field's conversion reads a
        polynomial at the generator, matrix(K, 1, 1, [1]) + matrix(1, 1, [x]) was [a + 1]."""
        if not _nf_ring(self._base) or isinstance(o, FFMatrix) or not _nf()._loose(o):
            return None
        from _sage_matrix import _loose_matrix
        return _loose_matrix(self._rows, self._ncols)

    def __add__(self, o):
        p = self._beside_sr(o, "+")
        if p is not None:
            return p[0] + p[1]
        o = self._from_qq(o, "+")
        if not isinstance(o, FFMatrix):
            q = self._scalar_identity(o, "+", False)
            if q is None:
                p = self._numeric_op(o, "+")
                return self._uncoerced(o, "+", False) if p is None else p
            o = q
        A, o = self._coerced(o, "+")
        if o.dimensions() != A.dimensions():
            return NotImplemented
        return FFMatrix(A._base, [[a + b for a, b in zip(r, s)] for r, s in zip(A._rows, o._rows)], A._ncols)

    def __radd__(self, o):
        if not isinstance(o, FFMatrix) and self._from_qq(o) is o:
            q = self._scalar_identity(o, "+", True)
            if q is None:
                p = self._numeric_op(o, "+", True)
                return self._uncoerced(o, "+", True) if p is None else p
            o = q
        return self.__add__(o)

    def __neg__(self):
        return FFMatrix(self._base, [[-a for a in r] for r in self._rows], self._ncols)

    def __sub__(self, o):
        p = self._beside_sr(o, "-")
        if p is not None:
            return p[0] - p[1]
        o = self._from_qq(o, "-")
        if not isinstance(o, FFMatrix):
            q = self._scalar_identity(o, "-", False)
            if q is None:
                p = self._numeric_op(o, "-")
                return self._uncoerced(o, "-", False) if p is None else p
            o = q
        A, o = self._coerced(o, "-")
        if o.dimensions() != A.dimensions():
            return NotImplemented
        return A + (-o)

    def __rsub__(self, o):
        # o - A for a scalar o (a QQ matrix o goes through _from_qq)
        q = self._from_qq(o, "-", True)
        if isinstance(q, FFMatrix):
            return q + (-self)
        q = self._scalar_identity(o, "-", True)
        if q is None:
            p = self._numeric_op(o, "-", True)
            return self._uncoerced(o, "-", True) if p is None else p
        return q + (-self)

    def __mul__(self, o):
        """self * o.  Over GF(q) and Z/n, an operand over another of these
        rings meets this one where Sage's coercion meets them (_meet,
        FFMatrix's examples).
        """
        product = _residue_product(self, o)
        if product is not None:
            return product
        p = self._beside_sr(o, "*")
        if p is not None:
            return p[0] * p[1]
        p = self._beside(o)
        if p is not None:
            return p * (o if hasattr(o, "nrows") else _nf()._plain(o))
        o = self._from_qq(o, "*")
        if isinstance(o, FFMatrix):
            if self._ncols != o.nrows():
                raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (self.parent(), o.parent()))
            # (the common field first: the entry loop below skips zeros, so
            # it cannot be what refuses incompatible fields)
            A, o = self._coerced(o, "*")
            _admit_size(A._base, A.nrows(), o.ncols())  # (the product's size before it is built)
            # (over a prime field, from the product's shape alone: the
            # engine's nmod_mat_mul, or its memory error, never this loop;
            # over Z/n past 2^63, n prime or not, the engine's
            # nmod_mat_mul_wide where the shape and n fit it)
            r, k, c = A.nrows(), A._ncols, o.ncols()
            if not r:
                return FFMatrix(A._base, [], c)
            B = _mul_bin(A._base, r, k, c)
            p = B._mul_bin_route(A._base, r, k, c) if B else None
            if p:
                a, b = (A, o) if p == 2 else (A._rows, o._rows)
                rows = B._mul_bin_call(a, b, A._base, r, k, c, p)
                if rows is not None:
                    if p == 2:
                        return _packed(A._base, r, c, rows)
                    return FFMatrix(A._base, rows, c)
            X, p = _ext_route(A._base, r, k, c)
            if p:
                return FFMatrix(A._base, X.product(A._rows, o._rows, A._base, p, r, k, c), c)
            cols = o.columns()
            z = A._base.zero()
            out = []
            for r in A._rows:
                row = []
                for c in cols:
                    s = z
                    for a, b in zip(r, c._e):
                        if a and b:
                            s = s + a * b
                    row.append(s)
                out.append(row)
            return FFMatrix(A._base, out, o.ncols())
        if _vec_base(o) is not None:
            # (an FFVector, or a plain ZZ/QQ vector: one was multiplied as a
            # scalar, entry by entry, into a vector of matrices)
            A, o = self._vector_operand(o, False)
            if _is_sr(A._base):
                return A * o
            return FFVector(A._base, [FFVector(A._base, r)._dot(o._e) for r in A._rows])
        c = self._scalar(o)
        if c is None:
            p = self._numeric_op(o, "*")
            return self._uncoerced(o, "*", False) if p is None else p
        return FFMatrix(self._base, [[a * c for a in r] for r in self._rows], self._ncols)

    def __rmul__(self, o):
        product = _residue_product(self, o)
        if product is not None:
            return product
        c = self._scalar(o)
        if c is None:
            p = self._numeric_op(o, "*")
            return self._uncoerced(o, "*", True) if p is None else p
        return FFMatrix(self._base, [[c * a for a in r] for r in self._rows], self._ncols)

    def _vector_operand(self, v, left):
        """(the matrix, the vector v) over their common field, as Sage
        multiplies them (v * self when left, else self * v): TypeError
        (unsupported operand parents) when v's entries are not as many as
        the matrix's rows (or columns) or the two fields do not meet."""
        n = len(self._rows) if left else self._ncols
        if _nf_ring(self._base):
            v = _nf()._nf_view(v)
        B = _vec_base(v)
        P = _matrix_ring(self._base, B, "*") if len(v) == n else None
        if P is None:
            raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % ((v.parent(), self.parent()) if left else (self.parent(), v.parent())))
        if _is_sr(P):
            return _nf()._sr_matrix(self), _over(P, [_nf()._symbolic(x) for x in v])
        conv = lambda x: _in_matrix_ring(P, x)
        A = self
        if P is not self._base:
            A = FFMatrix(P, [[conv(x) for x in r] for r in self._rows], self._ncols)
        if isinstance(v, FFVector) and B is P:
            return A, v
        return A, FFVector(P, [conv(x) for x in v] if _ring_class(B) in ("nf", "AA", "QQbar") else _in_ring(P, v, B))

    def _vecmat(self, v):
        p = self._beside(v)
        if p is not None:
            return _nf()._plain(v) * p
        A, v = self._vector_operand(v, True)
        if _is_sr(A._base):
            return v * A
        return FFVector(A._base, [v._dot(c) for c in A.columns()])

    def __pow__(self, e):
        nf = _sys.modules.get("_sage_nf")
        if nf is not None and isinstance(e, nf.NumberFieldElement):
            if _mod_ring(self._base):
                e = e._integer_()
            elif self.is_square() and e:
                raise NotImplementedError("non-integral exponents not supported")
            else:
                e = 0
        e = 0 if e is None else _ff._exponent(e)
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        if e < 0:
            return self.inverse() ** (-e)
        r = identity_matrix(self._base, self.nrows())
        b = self
        while e:
            if e & 1:
                r = r * b
            b = b * b
            e >>= 1
        return r

    def __invert__(self):
        return self.inverse()

    # ---- linear algebra
    def echelon_form(self, transformation=False):
        """The reduced row echelon form.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1, 0], [0, 1, 1], [1, 0, 1]]).echelon_form()
            [1 0 1]
            [0 1 1]
            [0 0 0]
        """
        B = self._base
        if transformation and not all(self.dimensions()):
            if (isinstance(B, _ff.IntegerModRing_) and B.order() == 2) or _binary_extension(B):
                E = self.copy(), self.copy()
                E[0].set_immutable()
                E[1].set_immutable()
                return E
        if transformation and isinstance(B, _ff.IntegerModRing_) and B.order() != 2 and B.is_field():
            m, n = self.dimensions()
            _check_field_work(self._base, m * m * (m + n), "echelon form")
            _admit_size(self._base, m, n + m)
            aug = self.augment(identity_matrix(self._base, m)).echelon_form()
            E = aug[:, :n]
            E.set_immutable()
            return E, aug[:, n:]
        res = _echelon_packed(self, True) if _packed_words(self) is not None else None
        if res is not None:
            E = _packed(self._base, self._nr, self._ncols, res[0])
        else:
            m, piv, d = _echelon(self._rows, self._base, self._ncols)
            E = FFMatrix(self._base, m, self._ncols)
        E.set_immutable()   # (as Sage's: a change needs a copy)
        return E

    rref = echelon_form

    def echelonize(self):
        """Put self in reduced row echelon form, in place.

        EXAMPLES::

            sage: A = matrix(GF(7), [[2, 4], [1, 3]]); A.echelonize(); A
            [1 0]
            [0 1]
        """
        if self.is_immutable():
            raise ValueError("matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M).")
        self._rows = [list(r) for r in self.echelon_form()._rows]

    def pivots(self):
        """The pivot columns.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1, 0], [0, 1, 1], [1, 0, 1]]).pivots()
            (0, 1)
        """
        res = _echelon_packed(self, False) if _packed_words(self) is not None else None
        if res is not None:
            return tuple(res[1])
        return tuple(_echelon(self._rows, self._base, self._ncols, want_rows=False)[1])

    def rank(self):
        """The rank.  Over ComplexField(p) a column that depends on earlier
        ones exactly, as the entries are stored, never counts.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2, 3], [2, 4, 6]]).rank()
            1
            sage: matrix(ComplexField(80), [[-2, 0, -4, 0], [4, 4, -2, 3], [-3, 4, -1, 0], [-4, 0, -8, 0]]).rank()
            3
        """
        D = _rdf_loaded()
        if D is not None and (self._base is D.RDF or self._base is D.CDF):
            return D._rank(self)
        res = _echelon_packed(self, False) if _packed_words(self) is not None else None
        if res is not None:
            return _sa().Integer(len(res[1]))
        # (RR and RealField(p) of any precision: the pivots of Sage's
        # elimination, a residue counted, as Sage's; numpy's tolerance gave
        # RealField(53, rnd='RNDU')'s [[7, 7], [7, 7]] rank 1 for Sage's 2.
        # Over ComplexField(p) _echelon takes only exact pivots)
        return _sa().Integer(len(_echelon(self._rows, self._base, self._ncols, want_rows=False)[1]))

    def nullity(self):
        """The left nullity: nrows - rank (Sage's nullity).

        EXAMPLES::

            sage: matrix(GF(5), [[1, 2], [3, 4]]).nullity()
            0
            sage: matrix(GF(2), [[1, 1, 0, 1, 3], [2, 5, 1, 0, 1], [3, 0, 1, 0, 2], [1, 1, 3, 2, 0]]).nullity()
            0
        """
        return int(self.nrows() - self.rank())

    left_nullity = nullity

    def right_nullity(self):
        """ncols - rank."""
        return int(self.ncols() - self.rank())

    def __getattr__(self, name):
        if name == "_bits":  # pickles hold only the rows
            return None
        if name == "_held":
            return True
        # numerical matrices (RDF, CDF, RR, CC): eigenvalues, SVD, ... by numpy
        base = object.__getattribute__(self, "_base")
        if name in _EIGEN and _mpfr_field(base) and _load_more():
            return getattr(self, name)
        if name in ("eigenmatrix_right", "eigenmatrix_left") and _mpfr_field(base):
            import _sage_eigen
            return lambda other=None: _sage_eigen.eigenmatrix(self, name[12:], other)
        if getattr(base, "_numeric", False):
            import _sage_rdf
            f = _sage_rdf.NUMERIC.get(name)
            if f is not None and not _double_field(base):
                if name == "is_symmetric":
                    # (exactly, in the field: numpy compared doubles)
                    return lambda tol=0: self.is_square() and all(
                        (self._rows[i][j] == self._rows[j][i]) if not tol else abs(self._rows[i][j] - self._rows[j][i]) <= tol
                        for i in range(self.nrows()) for j in range(i))
                def refuse(*a, **k):
                    raise NotImplementedError("%s of a matrix over %r is not available in sagebrush yet (numpy works in 53 bits)" % (name, base))
                return refuse
            if f is not None:
                return lambda *a, **k: f(self, *a, **k)
        elif name == "norm":
            import _sage_rdf
            return lambda p=2: _sage_rdf._matrix_norm(self, p)
        if name in _MORE_MATRIX and _load_more():
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | _MORE_MATRIX)

    def diagonal(self):
        """The diagonal entries.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).diagonal()
            [1, 4]
        """
        return [self._rows[i][i] for i in range(min(len(self._rows), self._ncols))]

    def det(self, algorithm=_NOT_GIVEN):
        """The determinant. The algorithm changes nothing. As in Sage only
        ZZ/nZ checks its name, and there is none over RDF, CDF and GF(2^k).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).det()
            5
            sage: matrix(RR, [[1, 2], [3, 4]]).det(algorithm='hessenberg')
            -2.00000000000000
        """
        if algorithm is not _NOT_GIVEN:
            K = self._base
            if type(K).__name__ in ("RealDoubleField_", "ComplexDoubleField_") or K.characteristic() == 2 and _field(K):
                raise TypeError("det() got an unexpected keyword argument: algorithm=%r" % (algorithm,))
            if algorithm not in (None, "flint", "linbox", "charpoly") and isinstance(K, _ff.IntegerModRing_):
                raise ValueError("no algorithm '%s'" % (algorithm,))
        if _mpfr_field(self._base):
            import _sage_realmat
            return _sage_realmat.determinant(self)
        if _numpy_solve_field(self._base):
            import _sage_rdf
            return _sage_rdf._det(self)
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        if isinstance(self._base, _ff.IntegerModRing_) and not _field(self._base):
            return _ff._elt(self._base, _det_mod(self._rows, self._base._n))
        res = _echelon_packed(self, False) if _packed_words(self) is not None else None
        if res is not None:
            return res[2] if len(res[1]) == self._nr else self._base.zero()
        X, p = _ext_route(self._base, self._ncols, self._ncols, self._ncols)
        if p:
            return X.det(self._rows, self._base)
        if isinstance(self._base, _ff.FiniteField_ext):
            return _small_det(self._rows, self._base, self._ncols)
        m, piv, d = _echelon(self._rows, self._base, self._ncols, want_rows=False)
        return d if len(piv) == self.nrows() else self._base.zero()

    determinant = det

    def is_invertible(self):
        """Whether invertible.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).is_invertible(), matrix(GF(7), [[1, 2], [2, 4]]).is_invertible()
            (True, False)
        """
        if not self.is_square():
            return False
        d = self.det()
        # (over Z/n with zero divisors, a nonzero determinant need not be a
        # unit: invertible exactly when it is coprime to n)
        if isinstance(self._base, _ff.IntegerModRing_) and not _field(self._base):
            return _gcd(int(d), self._base._n) == 1
        return bool(d)

    is_unit = is_invertible

    def inverse(self):
        """The inverse (ZeroDivisionError if singular).

        EXAMPLES::

            sage: ~matrix(GF(7), [[1, 2], [3, 4]])
            [5 1]
            [5 3]
        """
        if _mpfr_field(self._base):
            import _sage_realmat
            return _sage_realmat.inverse(self)
        n = self.nrows()
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        if _numpy_solve_field(self._base):
            import _sage_rdf
            return _sage_rdf._inverse(self)
        _admit_size(self._base, n, n, 3)  # ([self | I] and its echelon form, n x 2n)
        one, zero = self._base.one(), self._base.zero()
        base = self._base
        if isinstance(base, _ff.IntegerModRing_) and not _field(base):
            x = _inverse_mod(self._rows, base._n)
            if x is None:
                raise ZeroDivisionError("input matrix must be nonsingular")
            return FFMatrix(base, [[_ff._elt(base, v) for v in r] for r in x], n)
        B = _ech_bin(base, n, 2 * n)
        p = B._ech_bin_route(base, n, 2 * n, True, B._ech_out_cost(base, n, n), lambda m: B._ech_out_cost(base, m, m)) if B else None
        box = B._ech_bin_call((itertools.chain(r, (1 if i == j else 0 for j in range(n))) for i, r in enumerate(self._rows)), base, n, 2 * n, p, True) if p else None
        if box is not None:
            rd = box.pop()
            piv = box[0]
            del box
            if piv[:n] != list(range(n)) if len(piv) >= n else True:
                raise ZeroDivisionError(_singular_text(base))
            x = B._ech_rows(rd, base, n, 2 * n, n, 2 * n)
            del rd
            return FFMatrix(base, x, n)
        aug = [r + [one if i == j else zero for j in range(n)] for i, r in enumerate(self._rows)]
        m, piv, d = _echelon(aug, self._base, 2 * n)
        if piv[:n] != list(range(n)) if len(piv) >= n else True:
            raise ZeroDivisionError(_singular_text(base))
        return FFMatrix(self._base, [r[n:] for r in m], n)

    def _kernel_basis(self):
        """A basis of {x : self x = 0} (echelonized), as lists."""
        r, c, base = self.nrows(), self._ncols, self._base
        B = _ech_bin(base, r, c)
        p = B._ech_bin_route(base, r, c, True, B._ech_kernel_out(r, c), lambda n: B._ech_kernel_out(n, n)) if B else None
        box = B._ech_bin_call(self._rows, base, r, c, p, True) if p else None
        if box is not None:
            # (the box is the reply's only owner: the helper takes it out)
            return self._kernel_basis_words(box)
        m, piv, d = _echelon(self._rows, self._base, self._ncols)
        free = [j for j in range(self._ncols) if j not in piv]
        # (a kernel basis can be bigger than the matrix: 1 x n has n - 1
        # vectors of n entries)
        _admit_size(self._base, len(free), self._ncols)
        one, zero = self._base.one(), self._base.zero()
        basis = []
        for f in free:
            v = [zero] * self._ncols
            v[f] = one
            for i, p in enumerate(piv):
                v[p] = -m[i][f]
            basis.append(v)
        if not basis:
            return []
        em, _, _ = _echelon(basis, self._base, self._ncols)
        return [r for r in em if any(r)]

    def _kernel_basis_words(self, box):
        """_kernel_basis from the binary echelon's reply, taken out of box
        (which the caller keeps no other reference to): the coefficient block
        W (m[i][f] for the k pivot rows i and the free columns f) is streamed
        from the reply's runs into chunks of words, with a bytearray of the
        pivot columns (no whole row, int list or free list is made); the
        reply is freed as read.  Then an exact check of W and the basis
        together, before the basis is built a row at a time; then its own
        echelon."""
        import _sage_ffmat_bin as B
        c, base = self._ncols, self._base
        rd = box.pop()
        piv = box.pop(0)
        del box[:]
        k = len(piv)
        nf = c - k
        is_piv = bytearray(c)
        for col in piv:
            is_piv[col] = 1
        w = B._ech_chunked()
        for i, j, v in B._ech_row_runs(rd, self.nrows(), c):
            if i < k:
                for t in range(len(v)):
                    if not is_piv[j + t]:
                        B._ech_append(w, v[t])
        del rd
        need = B._ech_kernel_need2(base, k, c)
        bound = B._ech_bound()
        if need > bound:
            raise B._ech_refuse(base, nf, c, need, bound, True, lambda n: B._ech_out_cost(base, n, n),
                              "A kernel basis of %d vectors of %d entries over %r" % (nf, c, base))
        _admit_size(base, nf, c)
        if not nf:
            return []
        one, zero = base.one(), base.zero()
        elt = _ff._elt
        basis = []
        t = 0
        for f in range(c):
            if is_piv[f]:
                continue
            v = [zero] * c
            v[f] = one
            for i, col in enumerate(piv):
                v[col] = -elt(base, B._ech_word(w, i * nf + t))
            basis.append(v)
            t += 1
        del w, is_piv
        em, _, _ = _echelon(basis, base, c)
        return [r for r in em if any(r)]

    def right_kernel(self, basis="echelon"):
        """{x : self x = 0}, with its echelonized basis (basis="pivot": the
        one of right_kernel_matrix).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2, 3], [2, 4, 6]]).right_kernel()
            Vector space of degree 3 and dimension 2 over Finite Field of size 7
            Basis matrix:
            [1 0 2]
            [0 1 4]
        """
        from _sage_matrix import _kernel_format
        if _kernel_format(basis, self._base) != "echelon":
            from _sage_ffmat_more import _UserSubspace
            return _UserSubspace(self._base, self._ncols, self._pivot_kernel())
        return FFSubspace(self._base, self._ncols, self._kernel_basis())

    def right_kernel_matrix(self, basis="echelon"):
        """A matrix whose rows are a basis of the right kernel: the echelon
        one, or with basis="pivot" the one that is the identity in the
        columns without a pivot ("computed": the same here).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2, 3], [2, 4, 6]]).right_kernel_matrix()
            [1 0 2]
            [0 1 4]
            sage: matrix(GF(7), [[1, 2, 3], [2, 4, 6]]).right_kernel_matrix(basis="pivot")
            [5 1 0]
            [4 0 1]
        """
        from _sage_matrix import _kernel_format
        B = self._kernel_basis() if _kernel_format(basis, self._base) == "echelon" else self._pivot_kernel()
        return FFMatrix(self._base, B, self._ncols)

    def left_kernel(self):
        """{x : x self = 0} (Sage's kernel()).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2, 3], [2, 4, 6]]).left_kernel()
            Vector space of degree 2 and dimension 1 over Finite Field of size 7
            Basis matrix:
            [1 3]
        """
        return self.transpose().right_kernel()

    kernel = left_kernel

    def image(self, base_ring=None):
        """The row space (over base_ring, the entries converted into it).

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1, 0], [0, 1, 1], [1, 0, 1]]).row_space().dimension()
            2
            sage: matrix(GF(4), [[1, 1]]).row_space(base_ring=GF(2)).base_ring()
            Finite Field of size 2
            sage: matrix(GF(5), [[2]]).row_space(base_ring=Zmod(6))  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: this row space over Ring of integers modulo 6, which is not a field, is not available in sagebrush yet
        """
        if base_ring is not None and base_ring is not self._base:
            return self.change_ring(base_ring).image()
        try:
            return FFSubspace(self._base, self._ncols, self._rows)
        except ZeroDivisionError:
            # (a pivot that isn't a unit: a submodule that needs no basis)
            raise NotImplementedError("this row space over %r, which is not a field, is not available in sagebrush yet"
                                      % (self._base,)) from None

    row_space = image

    def column_space(self):
        """The column space.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1], [0, 0]]).column_space()
            Vector space of degree 2 and dimension 1 over Finite Field of size 2
            Basis matrix:
            [1 0]
        """
        return self.transpose().row_space()

    def solve_right(self, b, check=True, *, extend=True):
        """x with self x = b (a vector, or a matrix of right-hand sides),
        over the ring where self and b meet (Sage's TypeError where there is
        none).  With check=False a system without a solution is solved in its
        first independent rows.  Over a ring that isn't a field, a solution
        in that ring; extend changes nothing over these rings.

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2, 3], [2, 4, 6]]); A.solve_right(vector(GF(7), [1, 2]))
            (1, 0, 0)
            sage: matrix(GF(2), [[1]]).solve_right(vector(GF(4), [GF(4).gen()]))
            (z2)
            sage: matrix(GF(5), [[2]]).solve_right(vector(GF(3), [1]))
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Finite Field of size 5' and 'Finite Field of size 3'
            sage: matrix(Zmod(6), [[2]]).solve_right(vector(Zmod(6), [4]))
            (2)
            sage: matrix(GF(5), [[1], [1]]).solve_right(vector(GF(5), [1, 2]), check=False)
            (1)
        """
        if _mpfr_field(self._base):
            import _sage_realmat
            x = _sage_realmat.solve_right(self, b, check)
            if x is not None:
                return x
        from _sage_matrix import Matrix
        p = self._solve_meet(b)
        if p is not None:
            return p[0].solve_right(p[1], check)
        S = b.base_ring() if isinstance(b, (FFMatrix, Matrix)) else _vec_base(b)
        # (the right-hand side's size first, as Sage: zip dropped equations,
        # so a short b was solved as if the missing entries did not exist)
        if isinstance(b, (FFMatrix, Matrix)):
            if b.nrows() != self.nrows():
                raise ValueError("number of rows of self must equal number of rows of right-hand side")
        elif S is None:
            b = _rhs_entries(b, self.nrows(), "rows")
        elif len(b) != self.nrows():
            raise ValueError("number of rows of self must equal degree of right-hand side")
        if S is not None and S is not self._base:
            import _sage_ffmat_more as more
            P = more._solve_ring(self._base, S)
            if P is not self._base:
                return more._solve_over(self, b, P, check)
            b = more._over(P, b)
        if not check:
            import _sage_ffmat_more as more
            return more._solve_unchecked(self, b)
        if _mod_ring(self._base) and not _field(self._base):
            import _sage_ffmat_more as more
            return more._solve_modular(self, b)
        return self._solve_field(b)

    def _solve_field(self, b):
        """solve_right for b over self's ring by elimination, which needs
        each pivot to be a unit (else ZeroDivisionError)."""
        if isinstance(b, FFMatrix) and not b.ncols() and _double_field(self._base):
            # (no right-hand sides: the ncols x 0 solution, as Sage's; numpy
            # called a square one singular)
            return FFMatrix(self._base, [[] for _ in range(self._ncols)], 0)
        if _num_kind(self._base) is not None and _num_kind(self._base)[0] and self.is_square() and self._ncols:
            return _nf()._complex_solve(self, b)
        if _numpy_solve_field(self._base) and self.is_square():
            import _sage_rdf
            return _sage_rdf._solve_right(self, b)
        if isinstance(b, FFMatrix):
            _admit_size(self._base, self._ncols, b.ncols())
            n, k = self._ncols, b.ncols()
            base = self._base
            B = _ech_bin(base, self.nrows(), n + k) if k else None
            out_of = lambda m: B._ech_out_cost(base, m, k)
            p = B._ech_bin_route(base, self.nrows(), n + k, True, B._ech_out_cost(base, n, k), out_of) if B else None
            box = B._ech_bin_call((itertools.chain(r, br) for r, br in zip(self._rows, b._rows)), base, self.nrows(), n + k, p, True) if p else None
            if box is not None:
                # all right-hand sides in one [A | B], packed a row at a
                # time: a pivot in any of B's columns means that column has
                # no solution; X is read from the pivot rows' B words only
                rd = box.pop()
                piv = box[0]
                del box
                if piv and piv[-1] >= n:
                    raise ValueError("matrix equation has no solutions")
                zero = base.zero()
                x = [[zero] * k for _ in range(n)]
                got = B._ech_rows(rd, base, self.nrows(), n + k, n, n + k, lambda i: i < len(piv))
                del rd
                for i, col in enumerate(piv):
                    x[col] = got[i]
                del got
                return FFMatrix(base, x, k)
            if k and (_engine_echelon_route(self._base, self.nrows(), n + k) or _ext_route(self._base, self.nrows(), min(self.nrows(), n + k), n + k)[1]):
                # all right-hand sides in one [A | B] (in Rust): a pivot in
                # any of B's columns means that column has no solution
                aug = [list(r) + [self._base(x) for x in br] for r, br in zip(self._rows, b._rows)]
                m, piv, d = _echelon(aug, self._base, n + k)
                if piv and piv[-1] >= n:
                    raise ValueError("matrix equation has no solutions")
                zero = self._base.zero()
                x = [[zero] * k for _ in range(n)]
                for i, c in enumerate(piv):
                    x[c] = m[i][n:]
                return FFMatrix(self._base, x, k)
            cols = [self._solve_field(c) for c in b.columns()]
            return FFMatrix(self._base, [[c[i] for c in cols] for i in range(self._ncols)], len(cols))
        b = [self._base(x) for x in b]
        n = self._ncols
        B = _ech_bin(self._base, self.nrows(), n + 1)
        p = B._ech_bin_route(self._base, self.nrows(), n + 1, True, B._ech_out_cost(self._base, 1, n), lambda m: B._ech_out_cost(self._base, 1, m)) if B else None
        box = B._ech_bin_call((itertools.chain(r, (bi,)) for r, bi in zip(self._rows, b)), self._base, self.nrows(), n + 1, p, True) if p else None
        if box is not None:
            rd = box.pop()
            piv = box[0]
            del box
            if n in piv:
                raise ValueError("matrix equation has no solutions")
            got = B._ech_rows(rd, self._base, self.nrows(), n + 1, n, n + 1, lambda i: i < len(piv))
            del rd
            x = [self._base.zero()] * n
            for i, col in enumerate(piv):
                x[col] = got[i][0]
            del got
            return FFVector(self._base, x)
        aug = [r + [bi] for r, bi in zip(self._rows, b)]
        m, piv, d = _echelon(aug, self._base, self._ncols + 1)
        if self._ncols in piv:
            if not _exactly_consistent(aug, self._base, self._ncols):
                raise ValueError("matrix equation has no solutions")
            # (a consistent system over a numerical field whose rounding
            # left a residue against b, as RealField(53, rnd='RNDU')'s
            # [[3], [1]] x = (3, 1): Sage's unchecked solution, from pivots
            # in self's columns only)
            m, piv, d = _echelon(aug, self._base, self._ncols + 1, lim=self._ncols)
        x = [self._base.zero()] * self._ncols
        for i, p in enumerate(piv):
            x[p] = m[i][self._ncols]
        return FFVector(self._base, x)

    def __truediv__(self, o):
        r = _nf_divide(self, o)
        if r is not None:
            return r
        from _sage_matrix import Matrix
        if isinstance(o, (FFMatrix, Matrix)):
            # (by a matrix: X with X*o = self, as Sage's o.solve_left(self))
            from _sage_ffmat_more import _matrix_divide
            return _matrix_divide(self, o)
        if isinstance(o, (int, _F)) and o == 0 and (isinstance(o, int) or self._base.characteristic() == 0):
            # (an exact 0, over the inexact fields too, as Sage; RR(0) divides to infinities, and a rational
            # does not divide a matrix over a finite ring)
            raise ZeroDivisionError("rational division by zero")
        c = self._scalar(o)
        if c is None:
            p = self._numeric_op(o, "/")
            return NotImplemented if p is None else p
        return self * (1 / c)

    def __rtruediv__(self, o):
        return self._rdivide(o)

    def _eigenmatrix(self, side, other):
        if getattr(self._base, "_numeric", False):
            return self._numeric_route("eigenmatrix_" + side, (other,), {})
        from _sage_matrix import Matrix, _no_generalized
        _no_generalized(self, other)
        _admit_size(self._base, self.nrows(), self.nrows())
        return Matrix._eigenmatrix(self, side)

    def eigenmatrix_right(self, other=None):
        """(D, P) with D diagonal, the eigenvalues, and self P = P D: the
        columns of P are eigenvectors (zero columns where there are too few).
        A second matrix, for a generalized problem, is refused.

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2], [0, 3]]); D, P = A.eigenmatrix_right(); D, P
            (
            [3 0]  [1 1]
            [0 1], [1 0]
            )
            sage: A*P == P*D
            True
        """
        return self._eigenmatrix("right", other)

    right_eigenmatrix = eigenmatrix_right

    def eigenmatrix_left(self, other=None):
        """(D, P) with D diagonal, the eigenvalues, and P self = D P: the
        rows of P are left eigenvectors (zero rows where there are too few).

        EXAMPLES::

            sage: A = matrix(GF(5), [[1, 2], [0, 3]]); D, P = A.eigenmatrix_left(); D, P
            (
            [3 0]  [0 1]
            [0 1], [1 4]
            )
            sage: P*A == D*P
            True
        """
        return self._eigenmatrix("left", other)

    left_eigenmatrix = eigenmatrix_left

    def elementary_divisors(self, algorithm=None):
        """The elementary divisors, each dividing the next: over a field a 1
        for each unit of the rank, then zeros.  Real and complex matrices with
        an entry other than 0 have none, for rounding hides the rank, and over
        Z/n, n composite, they are refused as in Sage.

        EXAMPLES::

            sage: matrix(GF(5), [[1, 2, 3], [2, 4, 1]]).elementary_divisors()
            [1, 0]
            sage: matrix(Zmod(6), 2).elementary_divisors(), matrix(RDF, 2, 3).elementary_divisors()
            ([0, 0], [0.0, 0.0])
        """
        m, n = self.dimensions()
        R = self._base
        if not m or not n:
            return []
        if m == n == 1 and (getattr(R, "_numeric", False) or not _field(R)):
            # (diagonal as it is; no other entry was chosen for it)
            return [self[0, 0]]
        if not any(map(any, self._rows)):
            return [R(0)] * min(m, n)
        if getattr(R, "_numeric", False):
            raise NotImplementedError("Smith form over non-exact rings not implemented at present")
        if not _field(R):
            raise TypeError("Smith form only defined over Noetherian integral domains")
        r = self.rank()
        return [R(1)] * r + [R(0)] * (min(m, n) - r)

    def smith_form(self, transformation=True):
        """(D, U, V) with U self V = D, the ones of elementary_divisors() on
        the diagonal, U and V invertible; only D with transformation=False.

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2], [2, 4]]); D, U, V = A.smith_form(); D
            [1 0]
            [0 0]
            sage: U * A * V == D, A.smith_form(transformation=False) == D
            (True, True)
        """
        R = self._base
        if getattr(R, "_numeric", False):
            raise NotImplementedError("Smith form over non-exact rings not implemented at present")
        if not _field(R):
            raise TypeError("Smith form only defined over Noetherian integral domains")
        from _sage_matrix_poly import _smith, _diagonal_form
        return _smith(self, R) if transformation else _diagonal_form(self)

    def charpoly(self, var="x", algorithm=None):
        """The characteristic polynomial. The algorithm, one of Sage's names,
        changes nothing.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).charpoly()
            x^2 + 2*x + 5
            sage: matrix(GF(7), [[1, 2], [3, 4]]).charpoly('y', algorithm='df')
            y^2 + 2*y + 5
            sage: f = matrix(RR, [[1, 2], [3, 4]]).charpoly(); f, f.parent() is RR['x']
            (x^2 - 5.00000000000000*x - 2.00000000000000, True)
        """
        K = self._base
        mod_n = isinstance(K, _ff.IntegerModRing_)
        if not (algorithm in (None, "df") or algorithm == "hessenberg" and (not mod_n or _sa().is_prime_power(K.characteristic()))
                or algorithm in ("flint", "linbox", "crt") and mod_n and K.characteristic() != 2):
            raise ValueError("no algorithm '%s'" % (algorithm,))
        if not self.is_square():
            raise ArithmeticError("charpoly of non-square matrix not defined")
        n = self.nrows()
        if _nf_base(self._base):
            from _sage_nfpoly import PolynomialRing_nf
            R = PolynomialRing_nf(self._base, var)
        else:
            R = _ff.PolynomialRing_ff(self._base, var)
        if n and getattr(K, "_numeric", False):
            import _sage_realmat
            c = _sage_realmat.charpoly(self) if _sage_realmat._numeric_field(K) else None
            if c is not None and None not in c:
                return _own_poly(R(c))
            old = self._field_charpoly(R)
            # (the coefficients found exactly, and the others in the field's arithmetic)
            return old if c is None else _own_poly(R([y if x is None else x for x, y in zip(c, old.list())]))
        p = _engine_prime(self._base)
        if p and 0 < n <= _ENGINE_CHARPOLY_MAX_N:
            # in Rust (engine/arith nmod_mat: Krylov or Hessenberg)
            from _sagebrush_lib._engine import call
            rows = ";".join(",".join(str(int(x)) for x in r) for r in self._rows)
            c = call("nmod_charpoly", m=rows, p=str(p), wire="csv").split(",")
            return R([self._base(int(t)) for t in c])
        if isinstance(self._base, _ff.IntegerModRing_) and not _field(self._base):
            # (not every pivot has an inverse)
            from _sagebrush_lib import linalg
            return R([self._base(int(t)) for t in linalg.charpoly([[int(x) for x in r] for r in self._rows])])
        return self._field_charpoly(R)

    def _field_charpoly(self, R):
        """The characteristic polynomial in R, in the arithmetic of the field."""
        n = self.nrows()
        if n == 2 and self._base is _sa().RDF:
            # Evaluate the constant via Cayley-Hamilton in the last
            # diagonal entry, preserving the rounding of the trace.
            (a, b), (c, d) = self._rows
            trace = a + d
            return _own_poly(R([d * trace - (b * c + d * d), -trace, self._base.one()]))
        # (its many calls pay from a size that grows with the square of the
        # field's degree, about here by measurement)
        X, p = _ext_route(self._base, n, n, 2 * n)
        if p and n >= max(8, self._base._n ** 2 // 8):
            blocks = X.charpoly_blocks(self._rows, self._base, p)
            if blocks is not None:
                f = R(1)
                for c in blocks:
                    f = f * R(c)
                return _own_poly(f)
        h = _hessenberg([list(r) for r in self._rows], self._base)
        # p_k(x) = (x - h_kk) p_{k-1} - sum_i h_ik (prod h_{j+1,j}) p_{i-1}
        x = R.gen()
        p = [R(1)]
        for k in range(n):
            t = (x - h[k][k]) * p[k]
            prod = self._base.one()
            for i in range(k - 1, -1, -1):
                prod = prod * h[i + 1][i]
                t = t - h[i][k] * prod * p[i]
            p.append(t)
        return _own_poly(p[n])

    characteristic_polynomial = charpoly

    def trace(self):
        """The trace.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).trace()
            5
        """
        if self.nrows() != self._ncols:
            # (as Sage: no trace for a nonsquare matrix)
            raise ValueError("self must be a square matrix")
        s = self._base.zero()
        for i in range(self._ncols):
            s = s + self._rows[i][i]
        return s

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: matrix(GF(7), 2, 2).is_zero()
            True
        """
        return not any(any(r) for r in self._rows)

    def __bool__(self):
        # (a matrix is true when nonzero, as Sage: the zero matrix was true)
        return not self.is_zero()

    def augment(self, right, subdivide=False):
        """The matrix with right, a matrix or a vector (as one column), on
        its right.  The base ring is the one where the two rings meet.  With
        subdivide=True a line is drawn between the two; the column lines of
        both are kept, the row lines where both have the same.

        EXAMPLES::

            sage: A = matrix(QQ, 2, [0, 2, 4, 6, 8, 10]); A.augment(vector(QQ, [100, 200]))
            [  0   2   4 100]
            [  6   8  10 200]
            sage: matrix(QQ, 3, range(12)).augment(matrix(QQ, 3, range(15)), subdivide=True)
            [ 0  1  2  3| 0  1  2  3  4]
            [ 4  5  6  7| 5  6  7  8  9]
            [ 8  9 10 11|10 11 12 13 14]
            sage: matrix(QQ, 2, [1, 2]).augment(matrix(RR, 2, [1/2, 3])).base_ring()
            Real Field with 53 bits of precision
        """
        import _sage_join
        return _sage_join.join(self, right, "augment", subdivide)

    def stack(self, bottom, subdivide=False):
        """The matrix with bottom, a matrix or a vector (as one row), below
        it.  The base ring is the one where the two rings meet.  With
        subdivide=True a line is drawn between the two; the row lines of both
        are kept, the column lines where both have the same.

        EXAMPLES::

            sage: A = matrix(QQ, 3, 2, [0, 2, 4, 6, 8, 10]); A.stack(vector(QQ, [100, 200]))
            [  0   2]
            [  4   6]
            [  8  10]
            [100 200]
            sage: matrix(ZZ, 1, 3, [1, 2, 3]).stack(matrix(GF(5), 1, 3, [4, 4, 6]), subdivide=True)
            [1 2 3]
            [-----]
            [4 4 1]
        """
        import _sage_join
        return _sage_join.join(self, bottom, "stack", subdivide)

    def base_extend(self, R):
        """Change the base along a canonical map to R."""
        import _sage_entries
        return _sage_entries.base_extend(self, R)

    def maxspin(self, v):
        """The independent initial segment of v, v A, v A^2, ...: independent over this matrix's field, for a
        vector of integers too.

        EXAMPLES::

            sage: matrix(GF(5), 2, [0, 1, 2, 0]).maxspin(vector(GF(5), [1, 0]))
            [(1, 0), (0, 1)]
            sage: matrix(GF(5), 2, [2, 0, 0, 2]).maxspin(vector(ZZ, [1, 3]))
            [(1, 3)]
        """
        from _sage_matrix import _maxspin
        return _maxspin(self, v)

    def integer_kernel(self, ring=None):
        """The integer row vectors v with v self = 0 (over the ring, if one is
        given) for rational entries in a number field.

        EXAMPLES::

            sage: matrix(QuadraticField(2), [[1, 2], [2, 4]]).integer_kernel().basis_matrix()
            [ 2 -1]
            sage: matrix(GF(5), [[1]]).integer_kernel()
            Traceback (most recent call last):
            ...
            TypeError: denominator not defined for elements of the base ring
        """
        if _nf_base(self._base):
            from _sage_matrix_poly import _integer_kernel
            return _integer_kernel(self, ring)
        raise TypeError("denominator not defined for elements of the base ring")

    def change_ring(self, R):
        """The matrix over R.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 6]]).change_ring(ZZ)
            [1 6]
        """
        if not self.nrows():
            return _sa().matrix(R, 0, self._ncols)
        if _is_sr(R) and _ring_class(self._base) != "mod":
            return _nf()._sr_matrix(self)
        if _is_ff(R):
            _admit_size(R, len(self._rows), self._ncols)  # (before converting into R)
        elif _nf_base(self._base) and (_poly_ring(R) or type(R).__name__ in ("MPolynomialRing_", "_FractionField") and not _is_ff(_numerators(R).base_ring())):
            from _sage_matrix_poly import _in_ring, _plain_over
            return _in_ring(R, _plain_over(self))
        elif type(R).__name__ in ("SeriesRing_", "QuotientRing_", "_QuadraticQuotient", "RealIntervalField_"):
            import _sage_join
            return _sage_join.over(R, self)
        return _sa().matrix(R, [[R(x.lift()) if hasattr(x, "lift") and R in (_sa().ZZ, _sa().QQ) else R(x) for x in r] for r in self._rows])

    def lift(self):
        """The matrix over ZZ of the representatives in [0, p).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 6]]).lift().base_ring()
            Integer Ring
        """
        if not self._rows:
            return _sa().matrix(_sa().ZZ, 0, self._ncols)
        return _sa().matrix(_sa().ZZ, [[int(x) for x in r] for r in self._rows])


# engine/web nmod_charpoly's admission (NMOD_MAX_N): larger matrices keep
# the Python path
_ENGINE_CHARPOLY_MAX_N = 512

# engine/web nmod_echelon's admission (nmod_ops.rs ECH_MAX_DIM), for the
# matrix actually eliminated ([A | B] when solving, [A | I] when
# inverting); empty and larger ones keep the Python path
_ENGINE_ECHELON_MAX_DIM = 1024

# The engine call's transport for an nrows x ncols matrix, E = nrows ncols
# (plan F4 r4 §2a): the request, the bridge's copies, the reply and its
# parse.  CPython's is the larger: the Python request (20 E), the Rust
# String copy of it (20 E) and the engine's working memory beyond it
# (28 E + 33 KiB), all in the process's memory; pyjs's heap holds at most
# 40 E (its engine memory is the wasm instance's, outside the heap: at most
# nmod_ops.rs ECH_PEAK).  Plus at most 256 KiB independent of E, per phase.
_ECH_TRANSPORT_PER_ENTRY = 68
_ECH_TRANSPORT_FIXED = 256 * 1024
# (tests: a figure for this predicate alone; None: _heap_budget)
_echelon_transport_figure = None

_engine_prime = _ff._engine_prime


def _heap_budget():
    """The total a memory guard takes its share of: D0's capacity figure
    (lib/_capacity.py) where there is one, else _heap_limit()."""
    try:
        from _capacity import heap_figure
    except ImportError:
        return _heap_limit()
    return heap_figure()


def _engine_echelon_prime(base, nrows, ncols):
    """p when the engine's nmod_echelon admits an nrows x ncols matrix over
    base, else None."""
    if not isinstance(base, _ff.IntegerModRing_) or not (0 < nrows <= _ENGINE_ECHELON_MAX_DIM and 0 < ncols <= _ENGINE_ECHELON_MAX_DIM):
        return None
    return _engine_prime(base)


def _engine_echelon_transport_fits(nrows, ncols):
    """Whether the engine call's transport for an nrows x ncols matrix (the
    request, the bridge's copies, the engine's working memory in CPython,
    the reply) fits this process's budget for one matrix: decided before
    any text is built.  Never raises."""
    need = _ECH_TRANSPORT_PER_ENTRY * nrows * ncols + _ECH_TRANSPORT_FIXED
    return need <= (_echelon_transport_figure or _heap_budget)() // _HEAP_SHARE


def _engine_echelon_route(base, nrows, ncols):
    """p when an nrows x ncols matrix over base goes to the engine: its
    shape and field admitted, then its transport (else the Python path,
    with the rows untouched)."""
    p = _engine_echelon_prime(base, nrows, ncols)
    if p and _engine_echelon_transport_fits(nrows, ncols):
        return p
    return None


def _engine_echelon_transport(rows, ncols, p, want_rows):
    """The engine call (plan F4 r4 §2a, phases P1-P4): (pivots, the
    determinant factor as an int, the reply's rows text or None).  No
    field element is made here; each text is dropped as soon as the next
    one exists."""
    from _sagebrush_lib._engine import call_text, unwrap_reply
    flag = "true" if want_rows else "false"
    # one join: parts is [prefix, row 0, ";", row 1, ..., suffix], so the
    # matrix text is never a separate string (digits only: nothing to
    # escape)
    parts = ['{"fn":"nmod_echelon","p":"%d","rows":%d,"cols":%d,"reduced":%s,"want_rows":%s,"m":"' % (p, len(rows), ncols, flag, flag)]
    for i, r in enumerate(rows):
        if i:
            parts.append(";")
        parts.append(",".join([str(int(x)) for x in r]))
    parts.append('"}')
    req = "".join(parts)
    del parts
    reply = call_text(req)
    del req
    r = _json.loads(reply)
    del reply
    # (every reply shape: a memory refusal is the memory guards' MemoryError)
    r = unwrap_reply(r)
    piv = [int(t) for t in r["pivots"].split(",")] if r["pivots"] else []
    return piv, int(r["det"]), (r.pop("rows") if want_rows else None)


def _echelon_rows(text, base):
    """The reply's rows text ("a,b;c,d") as rows of elements of base, one
    row's substring at a time (phase P5)."""
    m = []
    a = 0
    while True:
        b = text.find(";", a)
        row = text[a:] if b < 0 else text[a:b]
        m.append([_ff._elt(base, int(t)) for t in row.split(",")])
        if b < 0:
            return m
        a = b + 1


def _engine_echelon(rows, base, ncols, p, want_rows):
    """_echelon in Rust (engine/arith nmod_mat: the same pivots, the first
    nonzero entry of each column from the current row down)."""
    piv, d, text = _engine_echelon_transport(rows, ncols, p, want_rows)
    m = _echelon_rows(text, base) if want_rows else None
    del text
    return m, piv, _ff._elt(base, d)


# (tests: False keeps every matrix off the binary route, for the JSON
# route's own cases, test/ffmat_echelon_admission.py)
_ECH_BIN_ENABLED = True


def _ext_route(base, r, k, c):
    """(lib/_sage_ffmat_ext.py, p) when it takes an r x k by k x c product
    over base = GF(p^n), n > 1, or an echelon form of that work, else
    (None, None)."""
    if not isinstance(base, _ff.FiniteField_ext) or r * k * c < _EXT_MIN:
        return None, None
    import _sage_ffmat_ext
    p = _sage_ffmat_ext.admits(base, r, k, c)
    return (_sage_ffmat_ext, p) if p else (None, None)


def _small_det(rows, base, n):
    """The determinant of an n x n matrix over GF(p^n) by the loop (lim: the
    way that gives the determinant's factor too)."""
    m, piv, d = _echelon(rows, base, n, want_rows=False, lim=n)
    return d if len(piv) == n else base.zero()


# the least number of products of elements for which that route is asked
_EXT_MIN = 200


# (tests: False keeps every product on the loop)
_MUL_BIN_ENABLED = True
# the product's work threshold for the binary route, r k c multiply-adds,
# fixed: the route's fixed cost (packing, the call, the rows built from the
# reply) is below the loop's from about 27 multiply-adds in CPython and 64
# in pyjs on square shapes; at 256 every shape measured, thin ones included
# (256 x 1 x 1, 1 x 256 x 1, 1 x 1 x 256, 16 x 1 x 16), took less time on
# the binary route in both runtimes
_MUL_BIN_MIN = 256


def _mul_bin(base, r, k, c):
    """The binary route's module (lib/_sage_ffmat_bin.py) when the product
    of an r x k and a k x c matrix over base may take nmod_mat_mul: a prime
    field the engine takes, the binary entry point present, at least
    _MUL_BIN_MIN multiply-adds; or when it takes nmod_mat_mul_wide: Z/n for
    n past 2^63, prime or not, under that route's own conditions
    (_mul_wide_route).  Else None, below the threshold without importing
    it."""
    if not _MUL_BIN_ENABLED or not isinstance(base, _ff.IntegerModRing_) or min(r, k, c) < 1 or r * k * c < _MUL_BIN_MIN:
        return None
    if not _ff._SBW1_LE:
        return None
    if base._n >> 63:
        import _sage_ffmat_bin
        return _sage_ffmat_bin if _sage_ffmat_bin._mul_wide_route(base, r, k, c) else None
    if not _engine_prime(base):
        return None
    import _sage_ffmat_bin
    return _sage_ffmat_bin


def _ech_bin(base, r, c):
    """The binary route's module (lib/_sage_ffmat_bin.py) when an r x c
    matrix over base may take it (the route's first checks: a prime field
    the engine takes, the binary entry point present), else None.  It is
    imported here, by the first such echelon, not with this module: Magma
    mode imports this one at its start."""
    if not _ECH_BIN_ENABLED or not isinstance(base, _ff.IntegerModRing_) or r < 1 or c < 1:
        return None
    if not _ff._SBW1_LE or not _engine_prime(base):
        return None
    import _sage_ffmat_bin
    return _sage_ffmat_bin


def _det_mod(rows, n):
    """The determinant of the square matrix rows over Z/n, as an int in
    [0, n), without dividing (n may have zero divisors): each column is
    cleared below the diagonal by 2 x 2 row operations of determinant 1,
    [s t; -b/g a/g] on rows (a, b) with s a + t b = g = gcd(a, b), on
    representatives in [0, n); the result is the product of the diagonal.
    Row swaps are such operations too (a = 0), so no sign is kept."""
    m = [[int(x) % n for x in r] for r in rows]
    k = len(m)
    d = 1 % n
    for c in range(k):
        rc = m[c]
        for i in range(c + 1, k):
            ri = m[i]
            b = ri[c]
            if not b:
                continue
            a = rc[c]
            g, s, t = _xgcd(a, b)
            u, v = a // g, b // g
            rc, m[i] = [(s * x + t * y) % n for x, y in zip(rc, ri)], [(u * y - v * x) % n for x, y in zip(rc, ri)]
        m[c] = rc
        d = d * rc[c] % n
        if not d:
            return 0
    return d


def _singular_text(base):
    """The text of Sage's ZeroDivisionError for the inverse of a singular
    matrix over base: its own for the fields of characteristic 2 with at
    most 2^16 elements (GF(2), Z/2, GF(4), ..., GF(2^16)), the generic one
    otherwise (observed in Sage 10.10)."""
    if isinstance(base, (_ff.IntegerModRing_, _ff.FiniteField_ext)) and base.characteristic() == 2 and base.order() <= 1 << 16:
        return "Matrix does not have full rank."
    return "input matrix must be nonsingular"


def _inverse_mod(rows, n):
    """The inverse of the square matrix rows over Z/n, as rows of ints in
    [0, n), or None when it has none (its determinant not a unit), without
    dividing by a non-unit: [rows | I] is brought to upper triangular form
    by _det_mod's row operations of determinant 1, each pivot is then a
    unit exactly when the determinant is; each pivot row is scaled by the
    pivot's inverse and its column cleared from the rows above.  Over Z/1,
    None for any nonempty matrix, as Sage refuses it there."""
    k = len(rows)
    if n == 1 and k:
        return None
    m = [[int(x) % n for x in r] + [1 % n if i == j else 0 for j in range(k)] for i, r in enumerate(rows)]
    for c in range(k):
        rc = m[c]
        for i in range(c + 1, k):
            ri = m[i]
            b = ri[c]
            if not b:
                continue
            a = rc[c]
            g, s, t = _xgcd(a, b)
            u, v = a // g, b // g
            rc, m[i] = [(s * x + t * y) % n for x, y in zip(rc, ri)], [(u * y - v * x) % n for x, y in zip(rc, ri)]
        if _gcd(rc[c], n) != 1:
            return None
        w = pow(rc[c], -1, n)
        rc = [x * w % n for x in rc]
        m[c] = rc
        for i in range(c):
            f = m[i][c]
            if f:
                m[i] = [(x - f * y) % n for x, y in zip(m[i], rc)]
    return [r[k:] for r in m]


def _xgcd(a, b):
    """(g, s, t) with s a + t b = g = gcd(a, b) > 0, for integers a >= 0,
    b > 0."""
    s0, t0, s1, t1 = 1, 0, 0, 1
    while b:
        q = a // b
        a, b = b, a - q * b
        s0, s1 = s1, s0 - q * s1
        t0, t1 = t1, t0 - q * t1
    return a, s0, t0


def _hessenberg(a, base):
    n = len(a)
    for k in range(1, n - 1):
        piv = None
        for i in range(k, n):
            if a[i][k - 1]:
                piv = i
                break
        if piv is None:
            continue
        if piv != k:
            a[k], a[piv] = a[piv], a[k]
            for r in a:
                r[k], r[piv] = r[piv], r[k]
        inv = 1 / a[k][k - 1]
        for i in range(k + 1, n):
            u = a[i][k - 1] * inv
            if u:
                a[i] = [x - u * y for x, y in zip(a[i], a[k])]
                for r in a:
                    r[k] = r[k] + u * r[i]
    return a


# ------------------------------------------------------------------ spaces

# (pyjs runs one thread: no lock, and no threading module fetched for one; elsewhere _thread's own lock,
# a builtin module, so the GF(p) matrix path loads nothing more)
if _sys.implementation.name == "pyjs":
    _MATERIALIZE_LOCK = None
else:
    import _thread
    _MATERIALIZE_LOCK = _thread.allocate_lock()


class _BitRows:
    """Immutable GF(2) rows in SBW1 pieces, low bit first, padded to u64."""
    __slots__ = ("pieces", "head", "stride", "values", "size")

    def __init__(self, base, pieces, head, stride, size):
        self.pieces = pieces
        self.head = head
        self.stride = stride
        self.size = size
        self.values = (_ff._elt(base, 0), _ff._elt(base, 1))

    def rows(self, c):
        # A small lookup table avoids constructing a field element per bit.
        # Only the bytes that hold entries are read, not a row's padding.
        values = self.values
        table = [tuple(values[(x >> j) & 1] for j in range(4)) for x in range(16)]
        used = (c + 7) // 8
        out = []
        row = []
        at = 0  # the next byte's place in its row
        for piece in self.pieces:
            i, n = 0, len(piece)
            while i < n:
                if at < used:
                    part = piece[i:i + used - at]
                    for b in part:
                        row.extend(table[b & 15])
                        row.extend(table[b >> 4])
                    at += len(part)
                    i += len(part)
                    if at < used:
                        break
                    out.append(row[:c])
                    row = []
                step = min(self.stride - at, n - i)
                at += step
                i += step
                if at == self.stride:
                    at = 0
        return out


def _packed(base, nrows, ncols, w):
    """An nrows x ncols FFMatrix over base held as the words w (an
    array('Q') of residues or GF(2) bit rows), never written afterwards."""
    M = FFMatrix.__new__(FFMatrix)
    M._base = base
    M._ncols = ncols
    M._subdiv = None
    M._nr = nrows
    M._rows_ = None
    M._w = w
    M._bits = w if type(w) is _BitRows else None
    M._held = False
    return M


def _materialize(M):
    """M's rows of elements from its words, made once and kept (the words
    dropped in the same step); under a lock where threads exist, rechecked
    inside it, so two readers make them once and no row a caller already
    holds is replaced."""
    lock = _MATERIALIZE_LOCK
    if lock is not None:
        lock.acquire()
    try:
        r = M._rows_
        if r is None:
            w, c, base, elt = M._w, M._ncols, M._base, _ff._elt
            # (the rows' elements checked against the one-matrix budget
            # first, as a matrix built with them is: the words were
            # admitted at their own 8 bytes an entry)
            _admit_size(base, M._nr, c)
            if type(w) is not _BitRows:
                r = [[elt(base, x) for x in w[i * c:(i + 1) * c]] for i in range(M._nr)]
            else:
                r = w.rows(c)
            M._rows_ = r
            M._w = None
            M._bits = None
        return r
    finally:
        if lock is not None:
            lock.release()


def _packed_words(M):
    """M's words when M is packed (an array('Q') or bit rows, not to be stored
    elsewhere), else None."""
    return getattr(M, "_w", None)


def _echelon_packed(M, want_rows):
    """(the reduced echelon form's words or None, pivots, determinant
    factor) of a packed matrix through the binary nmod_echelon, or None
    when the route doesn't take it (the caller's rows path)."""
    w = M._w
    if w is None:
        return None
    base, r, c = M._base, M._nr, M._ncols
    if r < 1 or c < 1:
        return None
    B = _ech_bin(base, r, c)
    if B is None:
        return None
    out = B._ech_packed_out_cost(r, c) if want_rows else 0
    p = B._ech_bin_route(base, r, c, want_rows, out, (lambda n: B._ech_packed_out_cost(n, n)) if want_rows else (lambda n: 0))
    if not p:
        return None
    box = B._ech_bin_call(M._bits or w, base, r, c, p, want_rows)
    if box is None:
        return None
    rd = box.pop()
    piv, d = box
    del box
    mw = B._ech_words(rd, r, c) if want_rows else None
    return mw, piv, _ff._elt(base, d)


def _packed_from_ints(base, rows, m, n):
    """A packed m x n matrix over base from rows of plain ints (the type
    int itself: elements, fractions and other values keep the general path,
    whose conversions they need), or None. The entries are x mod p, as
    base(x) gives for an int x."""
    if m < 1 or n < 1 or not _ff._SBW1_LE or not isinstance(base, _ff.IntegerModRing_):
        return None
    # (the size first: asking a huge modulus whether it is a prime field
    # would test its primality, for nothing)
    if not 1 < getattr(base, "_n", 0) < 1 << 63:
        return None
    p = _engine_prime(base)
    if not p:
        return None
    import array
    import itertools
    flat = list(itertools.chain.from_iterable(rows))
    if len(flat) != m * n or set(map(type, flat)) != {int}:
        return None
    try:
        a = array.array("q", flat)
    except OverflowError:
        a = None
    if a is not None and (not a or (min(a) >= 0 and max(a) < p)):
        w = array.array("Q", a)
    else:
        w = array.array("Q", [x % p for x in flat])
    return _packed(base, m, n, w)


class FFMatrixSpace:
    """The m x n matrices over a finite field.

    EXAMPLES::

        sage: M = MatrixSpace(GF(7), 2); M
        Full MatrixSpace of 2 by 2 dense matrices over Finite Field of size 7
        sage: M([1, 2, 3, 4])
        [1 2]
        [3 4]
    """

    _sparse = False  # (sparse=True changes only how a dict is read)

    def __init__(self, base, nrows, ncols):
        self._base, self._nrows, self._ncols = base, nrows, ncols

    def __contains__(self, x):
        from _parents import matrix_member
        return matrix_member(self, x)

    def __repr__(self):
        return "Full MatrixSpace of %d by %d dense matrices over %r" % (self._nrows, self._ncols, self._base)

    def __call__(self, entries=0):
        """A matrix from entries (row by row), rows, or a scalar.

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2, 3)([1, 0, 1, 1, 1, 0])
            [1 0 1]
            [1 1 0]
            sage: MatrixSpace(GF(5), 2)({(0, 1): 4})
            [0 4]
            [0 0]
            sage: MatrixSpace(GF(5), 2)({(1, 0): 1, (-1, 0): 0}).is_zero()  # the last entry given for a position
            True
        """
        if isinstance(entries, dict):
            # (the entries by position: in a dense space the last one given for a position counts, a zero too)
            return _sa().matrix(self._base, self._nrows, self._ncols, entries, sparse=self._sparse)
        if isinstance(entries, FFMatrix):
            for axis, expected, actual in (("rows", self._nrows, entries.nrows()),
                                           ("columns", self._ncols, entries.ncols())):
                if actual != expected:
                    raise ValueError("inconsistent number of %s: should be %d but got %d" % (axis, expected, actual))
            if entries.base_ring() == self._base:
                return entries
            return matrix(self._base, entries)
        return matrix(self._base, self._nrows, self._ncols, entries)

    def base_ring(self):
        """The field.

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2).base_ring()
            Finite Field of size 2
        """
        return self._base

    def base_extend(self, R):
        """Change the base along a canonical map to R."""
        import _sage_entries
        return _sage_entries.base_extend(self, R)

    def change_ring(self, R):
        """The same dimensions over R."""
        return _sa().MatrixSpace(R, self._nrows, self._ncols)

    def __iter__(self):
        # Use the same ordering and up-front allocation check as list().
        return iter(self.list())

    def list(self):
        from _sage_matrix import _empty_space_list, _check_allocation, _allocation_allowance
        R, m, n = self._base, self._nrows, self._ncols
        k = m * n
        if not k:
            return _empty_space_list(self)
        if not isinstance(R, (_ff.IntegerModRing_, _ff.FiniteField_ext)):
            raise NotImplementedError("cannot list an infinite set")
        q = int(R.order())
        allowance = _allocation_allowance()
        unit = 256 + 64 * m + k * _entry_cost(R)
        # Saturate the count once even the lower bound exceeds the budget.
        count = 1
        if q > 1:
            for _ in range(k):
                count *= q
                if count * unit > allowance:
                    break
        _check_allocation("List of matrices", count * unit, allowance, "one list")
        elements = list(R)
        out = []
        # Bounded compositions. Visit the largest feasible next digit first.
        for weight in range(k * (q - 1) + 1):
            digits = [0] * k
            todo = [(0, weight, min(q - 1, weight))]
            while todo:
                pos, left, d = todo.pop()
                digits[pos] = d
                if d > 0 and left - d < (k - pos - 1) * (q - 1):
                    todo.append((pos, left, d - 1))
                if pos + 1 < k:
                    todo.append((pos + 1, left - d, min(q - 1, left - d)))
                else:
                    out.append(FFMatrix(R, [[elements[d] for d in digits[i:i+n]]
                                            for i in range(0, k, n)], n))
        return out

    def dims(self):
        """(rows, columns).

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2, 3).dims()
            (2, 3)
        """
        return (self._nrows, self._ncols)

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2, 3).nrows()
            2
        """
        return self._nrows

    def ncols(self):
        """The number of columns.

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2, 3).ncols()
            3
        """
        return self._ncols

    def identity_matrix(self):
        """The identity.

        EXAMPLES::

            sage: MatrixSpace(GF(3), 2).identity_matrix()
            [1 0]
            [0 1]
        """
        if self._nrows != self._ncols:
            raise TypeError("identity matrix must be square")
        return identity_matrix(self._base, self._nrows)

    one = identity_matrix

    def zero(self):
        """The zero matrix.

        EXAMPLES::

            sage: MatrixSpace(GF(3), 1, 2).zero()
            [0 0]
        """
        return matrix(self._base, self._nrows, self._ncols, 0)

    def random_element(self, *args, **kwds):
        """A random matrix.

        EXAMPLES::

            sage: MatrixSpace(GF(2), 3, 4).random_element().parent()
            Full MatrixSpace of 3 by 4 dense matrices over Finite Field of size 2
        """
        _admit_size(self._base, self._nrows, self._ncols)
        return FFMatrix(self._base, [[self._base.random_element() for _ in range(self._ncols)] for _ in range(self._nrows)], self._ncols)

    def cardinality(self):
        """q^(m n).

        EXAMPLES::

            sage: MatrixSpace(GF(2), 2).cardinality()
            16
        """
        return _sa().Integer(int(self._base.order()) ** (self._nrows * self._ncols))

    def __eq__(self, o):
        return isinstance(o, FFMatrixSpace) and (o._base, o._nrows, o._ncols) == (self._base, self._nrows, self._ncols)

    def __hash__(self):
        return hash((repr(self._base), self._nrows, self._ncols))


def MatrixSpace(base, nrows, ncols=None, sparse=False):
    """The matrix space over a finite field (dense; sparse=True is accepted).

    EXAMPLES::

        sage: MatrixSpace(GF(2), 20, 40, sparse=True).random_element().rank() <= 20
        True
    """
    from _sage_matrix import _dimensions
    m, n = _dimensions(nrows, nrows if ncols is None else ncols)
    M = FFMatrixSpace(base, m, n)
    M._sparse = bool(sparse)
    return M


def matrix(base, *args, **kwds):
    """matrix(GF(q), rows), matrix(GF(q), m, n, entries or scalar).

    EXAMPLES::

        sage: matrix(GF(5), 2, 3, range(6))
        [0 1 2]
        [3 4 0]
    """
    from _sage_matrix import _dimensions, _dim, _matrix_data
    if not args:
        return FFMatrix(base, [], 0)
    if len(args) == 1 and isinstance(args[0], int):
        args = (args[0], args[0])
    if len(args) == 1:
        rows = args[0]
        if isinstance(rows, FFMatrix):
            return FFMatrix(base, rows._rows, rows.ncols())
        if hasattr(rows, "dimensions") and hasattr(rows, "ncols") and not rows.nrows():
            return FFMatrix(base, [], rows.ncols())  # (no row shows how many columns it has)
        # (a list of entries is one row, as Sage's, not a column of them: read
        # by its first item, which an iterator keeps)
        from _sage_matrix import _is_matrix_row
        if type(rows) in (list, tuple, range):
            flat = len(rows) > 0 and not any(_is_matrix_row(r) for r in rows)
        elif isinstance(rows, (str, bytes)):
            flat = False
        else:
            it = iter(rows)
            first = list(itertools.islice(it, 1))
            flat = bool(first) and not _is_matrix_row(first[0])
            rows = itertools.chain(first, it)
        rows = _admitted_rows(base, [rows] if flat else rows, loose=True)
        return FFMatrix(base, rows, len(rows[0]) if rows else 0)
    if len(args) == 2 and isinstance(args[1], (list, tuple)) and args[1] and (
            isinstance(args[1][0], (list, tuple, range)) or _vec_base(args[1][0]) is not None):
        # (rows, vectors too: a matrix's own list of rows)
        m = _dim(args[0])
        if type(args[1]) in (list, tuple) and len(args[1]) != m:
            raise ValueError("inconsistent number of rows: should be %d but got %d" % (m, len(args[1])))
        rows = _admitted_rows(base, args[1], loose=True)
        if len(rows) != m:
            raise ValueError("entries do not fill a matrix with %d rows" % m)
        return FFMatrix(base, rows, len(rows[0]))
    if len(args) == 2 and type(args[1]) in (list, tuple, range) and len(args[1]):
        # matrix(F, nrows, entries): the number of columns from the entries
        m = _dim(args[0])
        if not m or len(args[1]) % m:
            raise ValueError("entries do not fill a matrix with %d rows" % m)
        args = (m, len(args[1]) // m, args[1])
    m = _dim(args[0])
    n = _dim(args[1], "columns") if len(args) > 1 and not isinstance(args[1], (list, tuple, range)) else m
    m, n = _dimensions(m, n)
    entries = args[2] if len(args) > 2 else (args[1] if len(args) == 2 and isinstance(args[1], (list, tuple, range)) else 0)
    if _nf_ring(base):
        # A symbolic scalar is a diagonal entry, even if callable.
        from _sage_nf import _is_expression, _is_a, _FRACTIONS
        if _is_expression(entries) or _is_a(entries, _FRACTIONS):
            entries = base(entries)
    from _sage_matrix import _is_one_entry
    one = not isinstance(entries, (list, tuple, range)) and _is_one_entry(entries)
    if isinstance(entries, (list, tuple, range)) or hasattr(entries, "__iter__") and not isinstance(entries, (str, bytes)) and not getattr(entries, "_sb_ring_element", False) and not one:
        rows = _matrix_data(entries, m, n, lambda r, c: _admit_size(base, r, c))
        P = _packed_from_ints(base, rows, m, n)
        if P is not None:
            return P
        return FFMatrix(base, rows, n)
    if callable(entries) and not one and not hasattr(entries, "__iter__") and not hasattr(entries, "__len__") and not hasattr(entries, "__getitem__"):
        # matrix(F, m, n, f): the entries f(i, j), as Sage, after the shape
        # is checked; each value converted as it is returned, and over QQbar
        # and AA (and a number field, by its coordinates) each row charged as
        # it is made (was a TypeError: "Illegal initializer for algebraic
        # number")
        _admit_size(base, m, n)
        charge = _entry_charge(base)
        rows = []
        for i in range(m):
            r = [base(entries(i, j)) for j in range(n)]
            rows.append(charge.row(r) if charge is not None else r)
        return FFMatrix(base, rows, n)
    c = base(entries)
    zero = base.zero()
    if c != zero and m != n:
        # (matrix(GF(5), 2, 3, 1) was a 2 x 3 "diagonal" matrix)
        raise TypeError("nonzero scalar matrix must be square")
    _admit_size(base, m, n)
    return FFMatrix(base, [[c if i == j else zero for j in range(n)] for i in range(m)], n)


def identity_matrix(base, n):
    """The n x n identity over base.

    EXAMPLES::

        sage: identity_matrix(GF(3), 2)
        [1 0]
        [0 1]
    """
    return matrix(base, n, n, 1)


def random_matrix(base, nrows, ncols=None, **kwds):
    """A random matrix over a finite field.

    EXAMPLES::

        sage: random_matrix(GF(2), 3, 4).parent()
        Full MatrixSpace of 3 by 4 dense matrices over Finite Field of size 2
    """
    return MatrixSpace(base, nrows, ncols).random_element()


_SPACES = {}


class FFVectorSpace:
    """The vector space F^n.

    EXAMPLES::

        sage: V = VectorSpace(GF(2), 8); V
        Vector space of dimension 8 over Finite Field of size 2
        sage: V([1, 1, 0, 0, 0, 0, 0, 0])
        (1, 1, 0, 0, 0, 0, 0, 0)
    """

    _listed = False  # (whether a slice or list() has listed the elements)

    def __init__(self, base, n):
        self._base, self._n = base, n

    def __bool__(self):
        # (not by the number of elements, which can be infinite or past an index's range)
        return True

    def __repr__(self):
        if not _field(self._base):
            if _poly_ring(self._base) and type(self._base.base_ring()).__name__ != "QuotientRing_":
                from _sage_free_module import _AmbientOther
                return repr(_AmbientOther(self._base, self._n))
            return "Ambient free module of rank %d over %r" % (self._n, self._base)
        return "Vector space of dimension %d over %r" % (self._n, self._base)

    def _wrong_length(self):
        # (Sage's message depends on how it stores the entries: integers modulo n < 2^31 - 1 or not)
        c = self._base.characteristic()
        if 0 < c < 2**31 - 1 and self._base.order() == c:
            return TypeError("x must be a list of the right length")
        return TypeError("entries must be a list of length %d" % self._n)

    def __call__(self, x=0):
        """A vector from entries.

        EXAMPLES::

            sage: VectorSpace(GF(3), 2)([4, 5])
            (1, 2)
        """
        if x is None and _nf_ring(self._base):
            x = 0
        if x == 0 and not isinstance(x, (list, tuple, FFVector)):
            _admit_vector(self._base, self._n)
            return FFVector(self._base, [0] * self._n)
        if _nf_ring(self._base) and (getattr(x, "_sb_ring_element", False) or type(x).__name__ == "_TowerElement"):
            raise TypeError("expected vector entries, not a scalar")
        from _sage_matrix import _bounded_list
        if hasattr(x, "__len__") and not isinstance(x, (str, bytes)):
            # (the length of anything sized is known without reading it:
            # Sage's error for a wrong one first, for a vector over QQ, a
            # range or a list subclass too, the correctness review's CORR-4E2-1)
            if len(x) != self._n:
                raise self._wrong_length()
            _admit_vector(self._base, self._n)
        else:
            _admit_vector(self._base, self._n, 2)
        v = FFVector(self._base, _bounded_list(x, self._n))
        if len(v) != self._n:
            raise self._wrong_length()
        return v

    def _basis_rows(self):
        """The basis as lists of field elements."""
        _admit_size(self._base, self._n, self._n)
        one, zero = self._base.one(), self._base.zero()
        return [[one if i == j else zero for j in range(self._n)] for i in range(self._n)]

    def _echelon_rows(self):
        """The echelonized basis as lists of field elements."""
        return self._basis_rows()

    def _generators(self, gens):
        """gens as lists of field elements: each a vector of this ambient
        space, a list of its entries, or 0; else Sage's TypeError (a
        generator of another length was cut or read past its end)."""
        bad = "each element of basis must be in the ambient vector space"
        if isinstance(gens, FFVectorSpace):
            gens = gens._basis_rows()
        elif hasattr(gens, "nrows"):
            gens = gens.rows()
        elif not hasattr(gens, "__iter__") or isinstance(gens, (str, bytes)):
            raise TypeError(bad)

        def rows():
            for g in gens:
                if isinstance(g, (int, _ff.FiniteFieldElement, _ff.IntegerMod)) and g == 0:
                    yield [0] * self._n
                elif isinstance(g, (str, bytes)) or not hasattr(g, "__iter__") or getattr(g, "_sb_ring_element", False):
                    raise TypeError(bad)
                else:
                    yield g
        out = []
        for g in _admitted_rows(self._base, rows(), structural=False):
            if len(g) != self._n:
                raise TypeError(bad)
            try:
                out.append([self._base(x) for x in g])
            except TypeError:
                # (a ValueError, GF(4)'s z2 in GF(2), is the conversion's own)
                raise TypeError(bad) from None
        return out

    def __getattr__(self, name):
        if name in _MORE_SPACE and _load_more():
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | _MORE_SPACE)

    def __add__(self, other):
        if not isinstance(other, FFVectorSpace):
            return NotImplemented
        if not self._same_ambient(other):
            raise ArithmeticError("self and other must have the same ambient space")
        return FFSubspace(self._base, self._n, self._basis_rows() + other._basis_rows())

    def __and__(self, other):
        return self.intersection(other) if isinstance(other, FFVectorSpace) else NotImplemented

    # (by inclusion)
    def __le__(self, other):
        return self.is_subspace(other) if isinstance(other, FFVectorSpace) else NotImplemented

    def __ge__(self, other):
        return other.is_subspace(self) if isinstance(other, FFVectorSpace) else NotImplemented

    def __lt__(self, other):
        return self != other and self.is_subspace(other) if isinstance(other, FFVectorSpace) else NotImplemented

    def __gt__(self, other):
        return self != other and other.is_subspace(self) if isinstance(other, FFVectorSpace) else NotImplemented

    def _same_ambient(self, other):
        return other._base is self._base and other._n == self._n

    def dimension(self):
        """n.

        EXAMPLES::

            sage: VectorSpace(GF(3), 4).dimension()
            4
        """
        return _sa().Integer(self._n)

    dim = dimension

    def degree(self):
        """n.

        EXAMPLES::

            sage: VectorSpace(GF(3), 4).degree()
            4
        """
        return _sa().Integer(self._n)

    def base_ring(self):
        """The field.

        EXAMPLES::

            sage: VectorSpace(GF(3), 4).base_ring()
            Finite Field of size 3
        """
        return self._base

    base_field = base_ring

    def gen(self, i=0):
        if not 0 <= i < self.dimension():
            raise ValueError("Generator %s not defined." % i)
        _admit_vector(self._base, self._n)
        e = [self._base.zero()] * self._n
        e[i] = self._base.one()
        return _frozen(FFVector(self._base, e))

    @_immutable
    def basis(self):
        """The standard basis.

        EXAMPLES::

            sage: VectorSpace(GF(3), 2).basis()
            [(1, 0), (0, 1)]
            sage: print(VectorSpace(GF(3), 2).basis())
            [
            (1, 0),
            (0, 1)
            ]
        """
        _admit_size(self._base, self._n, self._n)  # (VectorSpace(GF(2), 5000).basis(): 2.5 10^7 entries)
        one, zero = self._base.one(), self._base.zero()
        vs = [FFVector(self._base, [one if i == j else zero for j in range(self._n)]) for i in range(self._n)]
        for v in vs:
            v.set_immutable()
        return _Basis(vs, self)

    def gens(self):
        """The standard basis, as a tuple."""
        return tuple(self.basis())

    def basis_matrix(self):
        """The basis as the rows of a matrix.

        EXAMPLES::

            sage: VectorSpace(GF(3), 2).basis_matrix()
            [1 0]
            [0 1]
        """
        M = FFMatrix(self._base, self._basis_rows(), self._n)
        M.set_immutable()
        return M

    def ambient_vector_space(self):
        """F^n."""
        return self

    @_immutable
    def zero(self):
        """The zero vector.

        EXAMPLES::

            sage: VectorSpace(GF(3), 2).zero()
            (0, 0)
        """
        _admit_vector(self._base, self._n)
        v = FFVector(self._base, [0] * self._n)
        v.set_immutable()
        return v

    def zero_vector(self):
        """The zero vector, one that can be changed."""
        return self(0)

    def subspace(self, gens):
        """The subspace spanned by gens (echelonized basis).

        EXAMPLES::

            sage: V = VectorSpace(GF(2), 8)
            sage: S = V.subspace([V([1,1,0,0,0,0,0,0]), V([1,0,0,0,0,1,1,0])]); S
            Vector space of degree 8 and dimension 2 over Finite Field of size 2
            Basis matrix:
            [1 0 0 0 0 1 1 0]
            [0 1 0 0 0 1 1 0]
        """
        return FFSubspace(self._base, self._n, self._generators(gens))

    span = subspace

    def random_element(self):
        """A random vector.

        EXAMPLES::

            sage: VectorSpace(GF(5), 3).random_element() in VectorSpace(GF(5), 3)
            True
        """
        _admit_vector(self._base, self._n)
        return FFVector(self._base, [self._base.random_element() for _ in range(self._n)])

    def __contains__(self, v):
        if isinstance(v, (int, float)) and not hasattr(v, "parent") or isinstance(v, int):
            return v == 0   # (the integer 0 is the zero vector)
        # (a vector of this degree whose ring coerces into the field, as Sage's: a GF(2) vector is in
        # GF(4)^n and a ZZ vector in GF(5)^n, a QQ or GF(3) one is not; audit B1407)
        if isinstance(v, FFVector):
            if len(v) != self._n:
                return False
            if v._base is self._base:
                return True
            R = v._base
        else:
            br = getattr(v, "base_ring", None)
            if br is None or not hasattr(v, "__len__") or hasattr(v, "basis_matrix"):
                return False  # (a space of vectors has a ring and a length too)
            try:
                if len(v) != self._n:
                    return False
                R = br()
            except (TypeError, ValueError, AttributeError):
                return False
        try:
            K = self._base
            if isinstance(K, _ff.IntegerModRing_) and _mod_ring(R):
                # (by value, one entry after the other: Z/4's are in Z/6's as Z/2 takes both, GF(4)'s 1 is in Z/2)
                # where the characteristics have a common factor, or both are plain residues, one of them modulo 1)
                if _gcd(int(K.characteristic()), int(R.characteristic())) == 1 and (
                        not isinstance(R, _ff.IntegerModRing_) or R._is_gf or K._n != 1 and (R._n != 1 or K._is_gf)):
                    return False
                return all(c in K for c in v)
            if K.has_coerce_map_from(R):
                return True
            if type(R).__name__ == "IntegerModRing_" and K.characteristic() and int(R.order()) % int(K.characteristic()) == 0:
                # (a Zmod(n) vector with p dividing n converts by value, as Sage's: vector(Zmod(2), [0, 1])
                # and Zmod(4)'s are in GF(4)^2, Zmod(3)'s is not (Codex narrow check of #9918))
                return True
            # (down the coercion, by value, as Sage's: a GF(4) vector whose entries lie in GF(2) is in
            # GF(2)^n, one with a generator entry is not; TESTS review of #9918)
            if R.has_coerce_map_from(K):
                for c in v:
                    try:
                        if R(K(c)) != c:
                            return False
                    except (TypeError, ValueError, ArithmeticError):
                        return False
                return True
            return False
        except (TypeError, NotImplementedError, AttributeError):
            return False

    def cardinality(self):
        """q^n.

        EXAMPLES::

            sage: VectorSpace(GF(2), 3).cardinality()
            8
        """
        return _sa().Integer(int(self._base.order()) ** self._n)

    def __iter__(self):
        _admit_vector(self._base, self._n)
        els = _field_elements(self._base)
        q = len(els)
        for idx in range(q ** self._n):
            c = []
            t = idx
            for _ in range(self._n):
                c.append(els[t % q])
                t //= q
            yield FFVector(self._base, c)

    def __len__(self):
        return int(self.cardinality())

    def __getitem__(self, n):
        """The n-th element in iteration order, or a list for a slice.

        EXAMPLES::

            sage: V = VectorSpace(GF(5), 2); V[7], V[-1], V[0:3]
            ((2, 1), (4, 4), [(0, 0), (1, 0), (2, 0)])
            sage: U = V.subspace([[1, 2]]); U[3], U[float(1.5)]
            Traceback (most recent call last):
            ...
            TypeError: cannot convert non-integral float to integer
        """
        return self._item(n)

    def _combination(self, cs):
        """The combination of the basis with coefficients cs (trailing zeros left out)."""
        _admit_vector(self._base, self._n)
        return FFVector(self._base, cs + [self._base.zero()] * (self._n - len(cs)))

    def __eq__(self, o):
        # (a subspace of full dimension is the ambient space)
        if not isinstance(o, FFVectorSpace):
            return NotImplemented
        if not self._same_ambient(o) or self.dimension() != o.dimension():
            return False
        return self.dimension() == self._n or self._echelon_rows() == o._echelon_rows()

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        return hash((repr(self._base), self._n))


def _Basis(vectors, universe=None):
    """A basis: a list, whose str (print) has one vector per line, as
    Sage's sequences of basis vectors, and immutable, as Sage's.

    EXAMPLES::

        sage: B = (QQ^3).basis(); B[0] = B[1]
        Traceback (most recent call last):
        ...
        ValueError: object is immutable; please change a copy instead.
        sage: C = list(B); C[0] = C[1]; C
        [(0, 1, 0), (0, 1, 0), (0, 0, 1)]
    """
    return _sa().Sequence(vectors, universe, check=False, immutable=True, cr=True)


class FFSubspace(FFVectorSpace):
    """A subspace of F^n with an echelonized basis.

    EXAMPLES::

        sage: matrix(GF(2), [[1, 1, 0], [0, 1, 1], [1, 0, 1]]).kernel()
        Vector space of degree 3 and dimension 1 over Finite Field of size 2
        Basis matrix:
        [1 1 1]
    """

    def __init__(self, base, n, gens):
        self._base, self._n = base, n
        if gens:
            # (the generators converted, and their echelon form, before
            # either is built: the hardening review's HARD-21A-1)
            _admit_size(base, len(gens), n, 2)
            m, piv, d = _echelon([[base(x) for x in g] for g in gens], base, n)
            self._basis = [r for r in m if any(r)]
        else:
            self._basis = []

    def __repr__(self):
        s = "Vector space of degree %d and dimension %d over %r\nBasis matrix:\n" % (self._n, len(self._basis), self._base)
        if not self._basis:
            return s + "[]"
        return s + repr(FFMatrix(self._base, self._basis, self._n))

    def zero(self):
        """The zero vector."""
        v = self(0)
        v.set_immutable()
        return v

    def zero_vector(self):
        """The zero vector, one that can be changed."""
        return self(0)

    def _basis_rows(self):
        return [list(r) for r in self._basis]

    def _echelon_rows(self):
        return self._basis

    def dimension(self):
        """The dimension.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1, 0], [0, 1, 1]]).row_space().dimension()
            2
        """
        return _sa().Integer(len(self._basis))

    dim = dimension

    def degree(self):
        """The ambient dimension.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 1, 0]]).row_space().degree()
            3
        """
        return _sa().Integer(self._n)

    @_immutable
    def basis(self):
        """The echelonized basis.

        EXAMPLES::

            sage: V = VectorSpace(GF(2), 3); V.subspace([V([1, 1, 0])]).basis()
            [(1, 1, 0)]
        """
        return _Basis(self.gens(), self)

    def gen(self, i=0):
        if not 0 <= i < self.dimension():
            raise ValueError("Generator %s not defined." % i)
        v = FFVector(self._base, self._basis[i])
        v._space = self
        return _frozen(v)

    def gens(self):
        """The basis, as a tuple of immutable vectors of this subspace.

        EXAMPLES::

            sage: U = VectorSpace(GF(2), 3).subspace([[1, 1, 0]]); U.gens()[0].parent() == U
            True
        """
        vs = tuple(FFVector(self._base, r) for r in self._basis)
        for v in vs:
            v._space = self
            v.set_immutable()
        return vs

    def basis_matrix(self):
        """The basis as the rows of a matrix.

        EXAMPLES::

            sage: V = VectorSpace(GF(2), 3); V.subspace([V([1, 1, 0])]).basis_matrix()
            [1 1 0]
        """
        M = FFMatrix(self._base, self._basis, self._n)
        M.set_immutable()
        return M

    def __call__(self, x=0):
        """The element of the subspace with the entries x; a TypeError for a
        vector outside it.

        EXAMPLES::

            sage: V = VectorSpace(GF(5), 3); W = V.subspace([V([1, 1, 0])]); W([2, 2, 0])
            (2, 2, 0)
            sage: W([1, 0, 0])
            Traceback (most recent call last):
            ...
            TypeError: element [1, 0, 0] is not in free module
        """
        v = FFVectorSpace.__call__(self, x)
        if any(v) and not self._spans([v]):
            raise TypeError("element %r is not in free module" % (list(v),))
        v._space = self
        return v

    def _combinations(self, css):
        """The entries of the combinations of the basis with the rows css of
        coefficients, as lists."""
        F, n, basis = self._base, self._n, self._basis
        B = _mul_bin(F, len(css), len(basis), n)
        if B and B._mul_bin_route(F, len(css), len(basis), n):
            # (the matrix product, whose rows are entries over every field:
            # the engine's reply over GF(2) is packed words)
            m = FFMatrix(F, css, len(basis)) * FFMatrix(F, basis, n)
            return [list(r) for r in m._rows]
        out = []
        for cs in css:
            v = [F.zero()] * n
            for c, r in zip(cs, basis):
                if c:
                    v = [a + c * b if b else a for a, b in zip(v, r)]
            out.append(v)
        return out

    def _over(self, K):
        """This subspace over the larger field K.

        EXAMPLES::

            sage: v = (GF(4)^4).subspace([[1, 0, 0, 0]]).gen(0) + (GF(8)^4).subspace([[0, 1, 0, 0]]).gen(0)
            sage: v.parent().dimension(), v.parent().base_ring()
            (2, Finite Field in z6 of size 2^6)
        """
        if K is self._base:
            return self
        return FFSubspace(K, self._n, [[K(c) for c in r] for r in self._basis])

    def _with(self, T):
        """The parent of a sum of an element of this space and one of the space
        T: the larger of the two, this one when they are equal, and their sum
        when neither contains the other; None for spaces that don't meet here.

        EXAMPLES::

            sage: V = GF(5)^3; L = V.subspace([[1, 0, 0]]); U = V.subspace([[1, 0, 0], [0, 1, 0]]); M = V.subspace([[0, 0, 1]])
            sage: (L.gen(0) + U.gen(1)).parent() == U, (L.gen(0) - M.gen(0)).parent() == L + M, (U.gen(0) + M.gen(0)).parent() == V
            (True, True, True)
        """
        # (the last answer is kept: a loop adds elements of the same two spaces)
        last = self.__dict__.get("_met")
        if last is not None and last[0] is T:
            return last[1]
        if not self._same_ambient(T):
            return None
        if self == T:
            r = self
        elif getattr(self._base, "_numeric", False):
            r = None  # (a rounded basis tells nothing about inclusion)
        elif T._spans(self._basis):
            r = T
        elif self._spans(T._basis):
            r = self
        else:
            r = self._user_space(FFSubspace(self._base, self._n, self._basis + T._basis)._basis)
        self._met = (T, r)
        return r

    def _spans(self, vs):
        """Whether the vectors vs (entries in the field, a basis of their
        span) all lie here. Over an inexact field nothing is refused: the
        basis is rounded, so a rank says nothing about membership."""
        F, k = self._base, len(self._basis)
        if getattr(F, "_numeric", False):
            return True
        if len(vs) > k:
            return False
        if len(vs) <= 8 and isinstance(F, (_ff.IntegerModRing_, _ff.FiniteField_ext)):
            # (the basis is echelonized, except a user's: a vector of the
            # space is the combination with its own entries at the pivots.
            # Only a vector that isn't needs the elimination)
            piv = [next((j for j, x in enumerate(r) if x), 0) for r in self._basis]
            vs = [[x for x in v] for v in vs]
            vs = [v for v, w in zip(vs, self._combinations([[v[j] for j in piv] for v in vs])) if v != w]
        return not vs or len(_echelon(self._basis + [list(v) for v in vs], F, self._n, want_rows=False)[1]) == k

    def subspace(self, gens):
        """The subspace spanned by gens, which must lie in this one.

        EXAMPLES::

            sage: V = VectorSpace(GF(5), 3); W = V.subspace([V([1, 1, 0]), V([0, 0, 1])])
            sage: W.subspace([V([1, 1, 2])])
            Vector space of degree 3 and dimension 1 over Finite Field of size 5
            Basis matrix:
            [1 1 2]
            sage: W.subspace([V([1, 0, 0])])
            Traceback (most recent call last):
            ...
            ArithmeticError: argument gens (= [(1, 0, 0)]) does not generate a submodule of self
        """
        if not isinstance(gens, (list, tuple)):
            gens = _admitted_rows(self._base, gens, loose=True, structural=False)
        S = self.span(gens)
        if not self._spans(S._basis):
            raise ArithmeticError("argument gens (= %r) does not generate a submodule of self" % (list(gens),))
        return S

    def random_element(self):
        """A random vector of the subspace, each one equally likely.

        EXAMPLES::

            sage: K = matrix(GF(5), [[1, 1, 1, 0], [0, 1, 1, 1]]).right_kernel()
            sage: all(K.random_element() in K for _ in range(20))
            True
        """
        _admit_vector(self._base, self._n)
        w = FFVector(self._base, self._combinations([[self._base.random_element() for _ in self._basis]])[0])
        w._space = self
        return w

    def ambient_vector_space(self):
        """F^n.

        EXAMPLES::

            sage: V = VectorSpace(GF(2), 3); V.subspace([V([1, 1, 0])]).ambient_vector_space()
            Vector space of dimension 3 over Finite Field of size 2
        """
        return VectorSpace(self._base, self._n)

    def __contains__(self, v):
        # (0, or a vector of the ambient space, as FFVectorSpace has it: a list
        # or tuple is not a vector, as Sage's)
        if not FFVectorSpace.__contains__(self, v):
            return False
        if isinstance(v, FFVector) and v._space is not None and getattr(self._base, "_numeric", False) and (v._space is self or v._space == self):
            # (the basis is rounded, so the rank below may refuse the space's own elements)
            return True
        if isinstance(v, (int, float)):
            return True
        rows = self._basis + [[self._base(x) for x in v]]
        return len(_echelon(rows, self._base, self._n, want_rows=False)[1]) == len(self._basis)

    def __iter__(self):
        els = _field_elements(self._base)
        q = len(els)
        k = len(self._basis)
        zero = self._base.zero()
        for idx in range(q ** k):
            v = [zero] * self._n
            t = idx
            for r in self._basis:
                c = els[t % q]
                t //= q
                if c:
                    v = [a + c * b for a, b in zip(v, r)]
            w = FFVector(self._base, v)
            w._space = self
            yield w

    def __getitem__(self, n):
        """The n-th element in iteration order, or a list for a slice, as Sage's.

        EXAMPLES::

            sage: K2 = matrix(GF(2), [[1, 1, 0, 0], [0, 0, 1, 1]]).right_kernel(); K2[1:]
            [(1, 1, 0, 0), (0, 0, 1, 1), (1, 1, 1, 1)]
            sage: K2[1:3]
            [(1, 1, 0, 0), (0, 0, 1, 1)]
            sage: K = matrix(GF(2), [[1, 1, 0, 1, 3], [2, 5, 1, 0, 1], [3, 0, 1, 0, 2], [1, 1, 3, 2, 0]]).right_kernel()
            sage: K[-1], len(K)
            ((1, 0, 1, 0, 1), 2)
            sage: K[5]
            Traceback (most recent call last):
            ...
            ValueError: the rank must be in the range from 0 to 1
        """
        return FFVectorSpace.__getitem__(self, n)

    def _combination(self, cs):
        v = [self._base.zero()] * self._n
        for c, r in zip(cs, self._basis):
            if c:
                v = [a + c * b for a, b in zip(v, r)]
        w = FFVector(self._base, v)
        w._space = self
        return w

    def cardinality(self):
        """q^dimension.

        EXAMPLES::

            sage: V = VectorSpace(GF(3), 3); V.subspace([V([1, 1, 0])]).cardinality()
            3
        """
        return _sa().Integer(int(self._base.order()) ** len(self._basis))

    __eq__ = FFVectorSpace.__eq__

    def __hash__(self):
        if len(self._basis) == self._n:
            return FFVectorSpace.__hash__(self)   # (equal to the ambient space)
        return hash((repr(self._base), self._n, tuple(tuple(r) for r in self._echelon_rows())))


def VectorSpace(base, n):
    """The vector space base^n over a finite field.

    EXAMPLES::

        sage: VectorSpace(GF(2), 8)
        Vector space of dimension 8 over Finite Field of size 2
    """
    from _sage_matrix import _vector_dim
    n = _vector_dim(n)
    key = (id(base), n)
    if key not in _SPACES:
        _SPACES[key] = (base, FFVectorSpace(base, n))
    return _SPACES[key][1]


def vector(base, entries):
    """vector(GF(q), entries).

    EXAMPLES::

        sage: vector(GF(5), [1, 2, 3]).parent()
        Vector space of dimension 3 over Finite Field of size 5
    """
    # (FFVector reads the entries within the heap budget)
    return FFVector(base, entries)


# Methods that load on first use, from lib/_sage_ffmat_more.py: a session
# that never calls them (Magma mode's, among others) does not hold them.
# The first lookup of one of these names copies them all onto the classes;
# the numeric route of FFMatrix.__getattr__ keeps its priority.
_MORE_MATRIX = frozenset([
    "add_multiple_of_row", "add_multiple_of_column", "rescale_row", "rescale_col", "swap_rows", "swap_columns",
    "with_added_multiple_of_row", "with_added_multiple_of_column", "with_rescaled_row", "with_rescaled_col",
    "with_swapped_rows", "with_swapped_columns",
    "is_symmetric", "is_diagonal", "is_scalar", "is_one", "is_nilpotent", "is_idempotent", "is_singular", "is_triangular",
    "delete_rows", "delete_columns", "matrix_from_rows", "matrix_from_columns", "matrix_from_rows_and_columns",
    "antitranspose", "elementwise_product", "block_sum", "tensor_product", "subdivide", "subdivisions", "get_subdivisions",
    "nonpivots", "pivot_rows", "nonzero_positions", "nonzero_positions_in_row", "nonzero_positions_in_column", "density",
    "left_kernel_matrix", "adjugate", "permanent", "pfaffian",
    "minimal_polynomial", "eigenvalues", "eigenvectors_right", "eigenvectors_left", "right_eigenvectors", "left_eigenvectors",
    "eigenspaces_right", "eigenspaces_left", "right_eigenspaces", "left_eigenspaces", "LU", "fcp", "jordan_form", "rational_form",
    "_row_index", "_col_index", "_with", "_checked_indices", "_numeric_route", "_split_eigenvalues", "_eigenvectors",
    "_uncoerced", "_eigen_roots", "is_diagonalizable", "diagonalization", "_pivot_kernel",
    "_solve_right_complex", "solve_left", "minpoly", "multiplicative_order", "_rdivide",
    "_jordan_chains", "_invariant_factors", "_square_for",
    "apply_map", "dense_matrix", "dict", "is_mutable",
])
_MORE_SPACE = frozenset([
    "intersection", "is_subspace", "is_submodule", "subspace_with_basis", "span_of_basis", "echelonized_basis",
    "echelonized_basis_matrix", "coordinates", "coordinate_vector", "linear_combination_of_basis", "gen", "ngens",
    "rank", "list", "an_element", "is_full", "is_ambient", "is_finite", "_user_space", "_item",
])
_MORE_VECTOR = frozenset([
    "inner_product", "pairwise_product", "outer_product", "monic", "normalized", "lift", "lift_centered", "concatenate",
    "numerical_approx", "n", "N", "dict", "subs",
])


def _load_more():
    """Copy lib/_sage_ffmat_more.py's methods onto FFMatrix, FFVector and
    FFVectorSpace (once); True when they are there.

    EXAMPLES::

        sage: import _sage_ffmat  # sagebrush only
        sage: _sage_ffmat._load_more(), _sage_ffmat._MORE_MATRIX <= set(dir(_sage_ffmat.FFMatrix)), _sage_ffmat._MORE_VECTOR <= set(dir(_sage_ffmat.FFVector))  # sagebrush only
        (True, True, True)
    """
    if "LU" not in FFMatrix.__dict__:
        import _sage_ffmat_more as m
        for cls, more, names in ((FFMatrix, m.FFMatrixMethods, _MORE_MATRIX), (FFVector, m.FFVectorMethods, _MORE_VECTOR),
                                 (FFVectorSpace, m.FFVectorSpaceMethods, _MORE_SPACE)):
            got = {k for k in vars(more) if not k.startswith("__")}
            if got != names:
                raise AssertionError("_sage_ffmat_more and _MORE_* disagree: %s" % sorted(got ^ names))
            for k in names:
                setattr(cls, k, vars(more)[k])
    return True


def _meet_polynomials():
    from _sage_matrix import _meet_first
    _meet_first(FFVector, FFMatrix)


_meet_polynomials()
