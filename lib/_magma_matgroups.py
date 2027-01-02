"""Matrix groups over finite fields in Magma mode: GL(n, q), SL(n, q), MatrixGroup< n, K | ... > and sub< G | ... >.
Loaded at the first use.

The computing is lib/_sage_groups.py's.  How groups, elements and errors print follows a recording of Magma 2.18-5.  GL's
and SL's generators are R. Steinberg's as D. E. Taylor tabulates them (see lib/_sage_groups.py), the same as in all of its
recorded cases.  A group prints its order once Magma knows it: after #G.  Which other questions make it known isn't
recorded, so after one of those printing asks for #G first.  The generators of a computed subgroup, and the order in which
the elements are listed, are Magma's choice and refused in words."""

import _magma as _m
import _magma_constructors as _c
import _sage_groups as _s
from _magma import MagmaError, MSeq, MSet, MRange, _MFFMat, _MFinField, _bad_types, _int


def _yet(what, name=None, pos=None):
    where = None if name is None else name if "<" in name else "'%s'" % name
    return MagmaError("%s is not supported yet" % what, where, pos is not None, pos)


class MMatGroup:
    """A group of invertible n x n matrices over the finite field F (GrpMat); S is the group of lib/_sage_groups.py."""

    _lazy_magma_type = "GrpMat"
    _lazy_ext_type = "GrpMat[FldFin]"

    def __init__(self, F, S, given=None, known=False):
        # (given: the generators as matrices, in Magma's order; None where the choice of them is Sagebrush's.
        # known: whether Magma knows the order, and prints it; None where that isn't recorded)
        self.F, self.S, self.n, self.given, self.known = F, S, S._n, given, known

    def asked(self):
        """A question was answered that may have made Magma compute the order."""
        if not self.known:
            self.known = None
            if type(self.S) is _s.SL:
                _special[self.n, id(self.F)] = self.F

    def heading(self):
        # (whether SL(n, F) made twice is one group, so that both know the order, isn't recorded)
        if self.known is None or not self.known and type(self.S) is _s.SL and (self.n, id(self.F)) in _special:
            raise _yet("printing this matrix group before its order is asked for (#G, then print it)")
        F = self.F
        if F.tower_base is not None:
            raise _yet("printing a matrix group over a field made by ext< ... >")
        K = "GF(%d)" % F.p if F.n == 1 else "GF(%d, %d)" % (F.p, F.n)
        if not self.known and type(self.S) is _s.GL:
            return "GL(%d, %s)" % (self.n, K)
        return "MatrixGroup(%d, %s)" % (self.n, K) + (" of order %s" % _m._order_factors(self._order()) if self.known else "")

    def __repr__(self):
        head = self.heading()
        if not self.known and type(self.S) is _s.GL:
            return head
        blocks = [repr(MMatElt(self, g)).split("\n") for g in self.gens("")]
        if any(len(line) + 4 >= _m.WIDTH for b in blocks for line in b):
            raise _yet("printing a matrix group whose generators are wider than a line")
        return head + ("\nGenerators:\n" if blocks else "") + "\n\n".join("\n".join("    " + line for line in b) for b in blocks)

    def __hash__(self):
        return hash(("GrpMat", self.n, self.F.q))

    def __eq__(self, other):
        return isinstance(other, MMatGroup) and _comparable(self, other) and _equal(self, other)

    def __iter__(self):
        raise _yet("the order in which Magma lists the elements of a matrix group (Set(G) has them in an order of Sagebrush's own)")

    def unordered(self):
        """The elements, for a set or a question about all of them."""
        self.asked()
        return (MMatElt(self, x.matrix()) for x in self.S)

    def _order(self):
        return int(self.S.order())

    def _magma_card(self):
        n = self._order()
        self.asked()
        self.known = True
        return n

    def gens(self, name):
        """The generators, in Magma's order."""
        one = self.S.one().matrix()
        if self.given is None and self._order() <= 2:  # (there is no choice)
            return [x.matrix() for x in self.S if x.matrix() != one]
        if self.given is None or one in self.given:
            what = "a computed subgroup" if self.given is None else "a matrix group with the identity among them"
            raise _yet("%s the generators of %s, which are Magma's choice," % ("using" if name else "printing", what), name or None)
        return self.given

    def _magma_gen(self, i):
        if not _int(i):
            raise _bad_types(".", (self, i))
        if i == 0:
            return MMatElt(self, self.S.one().matrix())
        g = self.gens(".")
        if i < 0:
            raise _yet("a negative generator number of a matrix group", ".")
        if i > len(g):
            raise _m._Fault("Argument 2, the number of a generator, must be at most %d, not %d" % (len(g), i), "'.'", True)
        return MMatElt(self, g[i - 1])

    def _gen_count(self):
        return len(self.gens("."))

    def holds(self, M):
        """Whether the matrix M is in the group."""
        if type(self.S) in (_s.GL, _s.SL):
            return M.is_invertible() and (type(self.S) is _s.GL or M.det() == 1)
        return M in self.S

    def matrix(self, x):
        """x, an element, a matrix, the sequence of its entries or 1, as a matrix over F; None if it is none."""
        if _int(x):
            return self.S.one().matrix() if x == 1 else None
        if isinstance(x, MMatElt):
            x = _MFFMat(x.G.F, x.M)
        elif isinstance(x, (MSeq, MRange)):
            if len(x) != self.n * self.n:
                return None
            x = _m._ffm_matrix(self.F, (self.n, self.n, x))
        if isinstance(x, _m._MATRICES) and x.nrows() == x.ncols() == self.n:
            y = _m._ffm_like(_MFFMat(self.F, self.S.one().matrix()), x)
            return None if y is None else y.M
        return None

    def _magma_coerce(self, x):
        if isinstance(x, MMatElt) and x.G is self:
            return x
        M = self.matrix(x)
        if M is None and not (isinstance(x, (MSeq, MRange)) and len(x) != self.n ** 2):
            raise _yet("this argument of '!' for a matrix group", "!")
        self.asked()
        if isinstance(x, MSeq) and any(isinstance(r, (MSeq, MRange)) for r in x):
            raise _yet("a sequence of rows as the argument of '!' for a matrix group", "!")
        if M is None or not self.holds(M):
            why = ("must have %d entries, not %d" % (self.n ** 2, len(x)) if M is None else
                   "is not in the matrix group" if M.is_invertible() else "a singular matrix, is not in the matrix group")
            raise _m._Fault("Argument 2%s %s" % ("" if M is None or M.is_invertible() else ",", why), "'!'", False)
        return MMatElt(self, M)

    def _magma_contains(self, x):
        if isinstance(x, (MSeq, MRange)):
            raise MagmaError("Bad argument types", "'in'", True)
        if not isinstance(x, (MMatElt,) + _m._MATRICES):
            raise _yet("'in' for a matrix group and a value that is no matrix", "in")
        if isinstance(x, MMatElt) and (x.G.n != self.n or x.G.F is not self.F):
            raise _yet("'in' for matrices of two sizes or over two fields", "in")
        M = self.matrix(x)
        if M is None:
            raise _yet("'in' for matrices of two sizes or over two fields", "in")
        self.asked()
        return self.holds(M)

    def _magma_binary(self, op, a, b, pos):
        return _binary(op, a, b, pos)


class MMatElt:
    """An element of a matrix group (GrpMatElt)."""

    __slots__ = ("G", "M")
    _lazy_magma_type = "GrpMatElt"
    _lazy_ext_type = "GrpMatElt[FldFin]"
    _magma_block = _prints_rows = True  # (printed on lines of its own, as a matrix)

    def __init__(self, G, M):
        self.G, self.M = G, M

    def __repr__(self):
        return repr(_MFFMat(self.G.F, self.M))

    @property
    def _magma_desc(self):
        """What it meets in a set or sequence: the matrices of its size over its field."""
        return "elt", "GrpMatElt", self.G.n, id(self.G.F)

    def _magma_parent(self):
        return self.G

    parent = _magma_parent

    def __hash__(self):
        return hash(tuple(map(int, self.M.dimensions()))) ^ hash(tuple(map(str, self.M.list())))

    def __eq__(self, other):
        return isinstance(other, MMatElt) and _comparable(self.G, other.G) and self.M == other.M

    def _magma_binary(self, op, a, b, pos):
        return _binary(op, a, b, pos)

    def _magma_commutator(self, h, pos):
        """(g, h) = g^-1 h^-1 g h."""
        return _binary("*", _binary("^", self, -1, pos), _binary("^", self, h, pos), pos)

    def order(self):
        return int(self.M.multiplicative_order())


def _comparable(G, H):
    return G.n == H.n and G.F is H.F


def _within(H, G):
    """Whether H, of G's size and field, is a subgroup of G."""
    G.asked()
    return all(G.holds(g) for g in H.S._generators())


def _equal(G, H):
    return G is H or (G.asked() or H.asked() or G._order() == H._order()) and _within(H, G)


def _over(a, b):
    """The group a product lies in: the one that holds the other's elements, or GL(n, F)."""
    if a is b or _within(b, a):
        return a
    return b if _within(a, b) else general(a.n, a.F)


def _binary(op, a, b, pos):
    o = op.removeprefix("&").removesuffix(":=")
    elements = isinstance(a, MMatElt), isinstance(b, MMatElt)
    if o == "^" and elements[0] and _int(b):
        return MMatElt(a.G, _power(a.M, b))
    if all(elements) or isinstance(a, MMatGroup) and isinstance(b, MMatGroup):
        G, H = (a.G, b.G) if all(elements) else (a, b)
        if not _comparable(G, H):
            if o == "*" and all(elements):
                raise _m._Fault("The two elements must be matrices of one size over one field, not %d by %d over GF(%d) and %d by %d over GF(%d)"
                                 % (G.n, G.n, G.F.q, H.n, H.n, H.F.q), "'%s'" % op, True, pos)
            raise _yet("'%s' for matrix groups of two sizes or over two fields" % o, o, pos)
        if o == "eq":
            return a == b
        if all(elements) and o in ("*", "/", "^"):
            M = a.M * b.M if o == "*" else a.M * ~b.M if o == "/" else ~b.M * a.M * b.M
            return MMatElt(_over(G, H), M)
        if o == "subset" and not any(elements):
            return _within(a, b)
    raise _yet("'%s' of a %s and a %s" % (o, _m._type_of(a), _m._type_of(b)), o, pos)


def _power(M, n):
    if n < 0:
        M, n = ~M, -n
    # (the exponent reduced first, so that a huge one costs nothing)
    return M ** (n % int(M.multiplicative_order()) if n.bit_length() > 64 else n)


_m._MADE += (MMatGroup, MMatElt)


# ---- making them

_general = {}


def general(n, F):
    """GL(n, F): one group, however often it is made, as in Magma."""
    G = _general.get((n, id(F)))
    if G is None:
        G = _general[n, id(F)] = _classical(_s.GL, n, F)  # (G holds F, so that no other field gets its id)
    return G


def _classical(kind, n, F):
    S = kind(n, F.K)
    one = S.one().matrix()
    # (GL(1, q) has one generator in Magma, and SL(1, q) none)
    return MMatGroup(F, S, None if F.tower_base is not None else [g for g in S._generators() if g != one])


def classical(name, args):
    """GL(n, q), SL(n, q), q also a finite field."""
    if len(args) != 2 or not _int(args[0]) or not (_int(args[1]) or _m._is_ring(args[1])):
        raise _bad_types(name, args, _m._call_pos(name))
    n, K = args
    if n < 1:
        raise _m._Fault("Argument 1, the degree, must be at least 1, not %d" % n, "'%s'" % name, True, _m._call_pos(name))
    if _int(K):
        if K < 2 or not _m._sa.is_prime_power(K):
            raise _m._Fault("Argument 2 must be a prime power, not %d" % K, "'%s'" % name, True, _m._call_pos(name))
        K = _m.GF(K)
    if not isinstance(K, _MFinField):
        raise _yet("%s over a ring that is no finite field" % name, name)
    if name in ("GL", "GeneralLinearGroup"):
        return general(n, K)
    return _classical(_s.SL, n, K)


_special = {}  # (the n, F of each SL(n, F) that was asked something; F is kept, so that no other field gets its id)


def _generators(G, gens, where, pos):
    out = []
    if len(gens) == 1 and isinstance(gens[0], (MSeq, MSet)) and len(gens[0]) \
            and all(isinstance(x, (MMatElt, MSeq) + _m._MATRICES) for x in gens[0]):
        gens = list(gens[0])
    for i, g in enumerate(gens, 1):
        if isinstance(g, MMatGroup):
            if not _comparable(G, g):
                raise _yet("%s with a group of another size or over another field" % where, where, pos)
            own = list(g.S._generators())
        else:
            own = [G.matrix(g)]
        for M in own:
            if M is None or not M.is_invertible() or not G.holds(M):
                raise _m._Refusal("a generator (here number %d) that is no element of the group, an invertible %d by %d matrix over GF(%d) or "
                                  "the sequence of its entries, is not supported yet" % (i, G.n, G.n, G.F.q), where, True, pos)
        out.extend(own)
    return out


class _Inclusion(_m._MNaturalMap):
    """The second value of sub< G | ... > and MatrixGroup< ... >."""

    def __init__(self, H, G):
        _m._MNaturalMap.__init__(self, H, G, rule=lambda x: MMatElt(G, H._magma_coerce(x).M))

    def __repr__(self):
        name = _m._global_name
        if name(self.cod) is None or name(self.dom) is not None:
            raise _yet("printing this map (the second value of sub< ... > or MatrixGroup< ... >, which assign the group alone "
                       "leaves out: H := sub< G | ... >)")
        return "Mapping from: %s to GrpMat: %s" % (self.dom.heading(), name(self.cod))


def sub(G, gens, pos=None, where="sub< ... >"):
    G.asked()
    own = _generators(G, gens, where, pos)
    given = None if any(isinstance(g, MMatGroup) and g.given is None for g in gens) else [
        g for i, g in enumerate(own) if g not in own[:i]]
    H = MMatGroup(G.F, _s._MatrixSubgroup(G.S, [G.S._matrix(M.list()) for M in own] or [G.S.one().matrix()]), given, known=not own)
    return _m._multi([H, _Inclusion(H, G)])


def construct(n, K, gens, pos=None):
    """MatrixGroup< n, K | gens >."""
    where = "MatrixGroup< ... >"
    if not _int(n) or not _m._is_ring(K):
        raise _bad_types(where, (n, K), pos)
    if n < 1:
        raise _m._Refusal("a matrix group of degree %d, below 1, is not supported yet" % n, where, True, pos)
    if not isinstance(K, _MFinField):
        raise _yet("MatrixGroup< ... > over a ring that is no finite field", where, pos)
    return sub(general(n, K), gens, pos, where)


# ---- the intrinsics

def _one(name, f):
    def intrinsic(*args):
        if len(args) != 1:
            raise _yet("%s of these arguments" % name, name)
        return f(args[0])
    return intrinsic


def _index(*args):
    if len(args) != 2 or not all(isinstance(x, MMatGroup) for x in args) or not _comparable(*args):
        raise _yet("Index of these arguments", "Index")
    G, H = args
    if not _within(H, G):
        raise _m._Refusal("Index of a group that is not a subgroup of argument 1 is not supported yet", "'Index'", True, _m._call_pos("Index"))
    H.asked()
    return G._order() // H._order()


def _sylow(name):
    def intrinsic(*args):
        if len(args) != 2 or not _int(args[1]):
            raise _yet("%s of these arguments" % name, name)
        G, p = args
        if not _m._sa.is_prime(p):
            raise _m._Refusal("%s with %d, which is not prime, is not supported yet" % (name, p), "'%s'" % name, True, _m._call_pos(name))
        G.asked()
        return MMatGroup(G.F, G.S.sylow_subgroup(p), known=True)
    return intrinsic


def _made(f):
    return lambda G: (G.asked(), MMatGroup(G.F, f(G.S), known=True))[1]


def _derived(S):
    if S._n == 1:
        return _s._MatrixSubgroup(S, [S.one().matrix()])
    small = S._n == 2 and int(S._K.order())
    if type(S) is _s.GL and small != 2 or type(S) is _s.SL and small not in (2, 3):
        return _s.SL(S._n, S._K)  # (SL is perfect but for n = 2 and q = 2, 3: Taylor, The Geometry of the Classical Groups, 1992)
    found, chain = S._derived(S._pairs())
    return _s._MatrixSubgroup(S, [S._matrix(chain.c.entries(x)) for x, _ in found] or [S.one().matrix()])


def _nilpotent(S):
    """Whether the lower central series ends in the trivial group."""
    if S.is_abelian():
        return True
    if S._all_of() is not None:
        return False  # (the two kinds of transvections don't commute, and generate SL(2, q): perfect, Sym(3) or SL(2, 3))
    p, all_ = S._chain().c.p, S._pairs()
    gens, order = all_, int(S.order())
    while order > 1:
        gens, chain = S._normal_closure([_s._times(_s._times(h, k, p), _s._times(g, x, p), p) for g, h in gens for x, k in all_], all_)
        if int(chain.order()) == order:
            return False
        order = int(chain.order())
    return True


def _generator_set(G):
    gens = G.gens("Generators")
    if len(gens) > 1:
        raise _yet("the order in which Magma lists the set of generators ([G.i : i in [1..Ngens(G)]] has them)", "Generators")
    return MSet([MMatElt(G, g) for g in gens], universe=G)


def _quiet(f):
    """A question that may make Magma compute the order."""
    return lambda G: (G.asked(), f(G.S))[1]


_identity = lambda G: MMatElt(G, G.S.one().matrix())
MMatGroup._own_intrinsics = {name: _one(name, f) for name, f in {
    "Order": MMatGroup._magma_card,
    "Degree": lambda G: G.n,
    "Dimension": lambda G: G.n,
    "BaseRing": lambda G: G.F,
    "CoefficientRing": lambda G: G.F,
    "Ngens": lambda G: len(G.gens("Ngens")),
    "Identity": _identity,
    "Id": _identity,
    "Random": lambda G: (G.asked(), MMatElt(G, G.S.random_element().matrix()))[1],
    "Set": lambda G: MSet(G.unordered(), universe=G),
    "Generators": _generator_set,
    "FactoredOrder": _quiet(lambda S: _m.Factorization(int(S.order()))),
    "NumberOfClasses": _quiet(lambda S: len(S.conjugacy_classes())),
    "Center": _made(lambda S: S.center()),
    "Centre": _made(lambda S: S.center()),
    "DerivedSubgroup": _made(_derived),
    "Exponent": _quiet(lambda S: int(S.exponent())),
    "IsAbelian": _quiet(lambda S: bool(S.is_abelian())),
    "IsCyclic": _quiet(lambda S: bool(S.is_abelian()) and S.exponent() == S.order()),
    "IsSolvable": _quiet(lambda S: bool(S.is_solvable())),
    "IsSoluble": _quiet(lambda S: bool(S.is_solvable())),
    "IsNilpotent": _quiet(_nilpotent),
    "IsPerfect": _quiet(lambda S: bool(S.is_perfect())),
    "IsSimple": _quiet(lambda S: bool(S.is_simple())),
    "IsTrivial": _quiet(lambda S: S.order() == 1),
}.items()}
MMatGroup._own_intrinsics["Index"] = _index
for _name in ("Sylow", "SylowSubgroup"):
    MMatGroup._own_intrinsics[_name] = _sylow(_name)
MMatElt._own_intrinsics = {name: _one(name, f) for name, f in {
    "Order": MMatElt.order,
    "Parent": lambda g: g.G,
    "Determinant": lambda g: g.M.det(),
    "Trace": lambda g: g.M.trace(),
    "Eltseq": lambda g: MSeq(g.M.list(), g.G.F),
    "ElementToSequence": lambda g: MSeq(g.M.list(), g.G.F),
    "Matrix": lambda g: _MFFMat(g.G.F, g.M),
    "IsIdentity": lambda g: g.M == g.G.S.one().matrix(),
    "IsId": lambda g: g.M == g.G.S.one().matrix(),
}.items()}


def _said_missing(name):
    def intrinsic(*args):
        raise _yet("%s of a %s" % (name, _m._type_of(args[0])), name)
    return intrinsic


# (what these do for such an argument in Magma isn't recorded)
for _name in "Transpose Nrows Ncols NumberOfRows NumberOfColumns".split():
    MMatElt._own_intrinsics[_name] = _said_missing(_name)
MMatGroup._own_intrinsics["IsIrreducible"] = _said_missing("IsIrreducible")
