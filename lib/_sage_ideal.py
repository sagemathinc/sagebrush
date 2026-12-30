"""Order conversion, triangular systems and primary components of polynomial ideals."""

from _sage_mpoly import MPolynomial, MPolynomialRing_, PolynomialSequence, _divide, _monic, _primitive_int, _sa


def _field(I, method):
    from _sage_mpoly import _ring_kind
    R = I.ring()
    if not R._base.is_field() or _ring_kind(R._base) not in ("QQ", "mod", "ff", "nf"):
        raise NotImplementedError("%s is implemented over QQ, number fields and finite fields" % method)
    return R


def _plain(R):
    """Whether the coefficients are the rational numbers or a prime field."""
    return R._base is _sa().QQ or R._dom.p is not None


def _primitive(g):
    return _primitive_int(g) if g._ring._base is _sa().QQ else g


def _leader(e):
    return next(i for i, d in enumerate(e) if d)


def _initials(S, G, nested=False):
    """Nonconstant initials, starting with the least lex monomial."""
    for g in reversed(G):
        chain = []
        while True:
            e = g._leading()[0]
            i = _leader(e)
            if not any(e[i+1:]):
                break
            g = g.coefficient({S.gen(i): e[i]})
            chain.append((i, g))
            if not nested:
                break
        # Lazard splits a coefficient's own initial first, e.g. at
        # z for the equation x*y*z.
        yield from reversed(chain)


def _lazard(S, G):
    """Split the triangular part below each leader before lifting."""
    pending = [list(G)]
    while pending:
        rows = pending.pop()
        for i, h in _initials(S, rows, nested=True):
            # Lower splits can already have made h zero or a unit.
            cut = next(j for j, g in enumerate(rows) if _leader(g._leading()[0]) > i)
            E = S.ideal(rows[cut:])
            if not E.reduce(h):
                continue
            H = S.ideal(h)
            A = E + H
            if A.is_one():
                continue
            # Specialize only the elimination ideal. Reducing higher
            # equations now can shorten a repeated fibre before its
            # own initial has split it. Keep both branches even when
            # they coincide (e.g. splitting y^2 at y).
            for K in (A, E.quotient(H)):
                pending.append(rows[:cut] + list(K._groebner()))
            break
        else:
            yield S.ideal(rows)


def _factor_generator(g):
    """Primitive factor in the variable order of the triangular system."""
    f = _primitive(g)
    if g._ring._base is _sa().QQ and not f.is_homogeneous():
        # An inhomogeneous factor is oriented by its last variable
        # first, whereas homogeneous factors retain the lex sign.
        e = max(f._d, key=lambda t: t[::-1])
        if f._d[e] < 0:
            return -f
    return f


def _global(R, method):
    # The answer lies in a ring with a global order, where the ideal has
    # components away from the origin that a local order doesn't see.
    if not R._order.is_global():
        raise TypeError("%s needs a global term order such as 'degrevlex', not %s" % (method, R._order))


def triangular(I, algorithm):
    R = _field(I, "triangular_decomposition")
    _global(R, "triangular_decomposition")
    if algorithm not in (None, "singular:triangL", "singular:triangM", "singular:triangLfak"):
        raise TypeError("algorithm '%s' unknown" % algorithm)
    S = R.change_ring(order="lex")
    dim = I.dimension()
    if dim > 0 and R != S:
        raise TypeError("The ideal has to be 0-dimensional")
    if dim != 0:
        raise TypeError("dimension must be zero")
    # The direct conversion of an input basis clears denominators. A
    # freshly computed reduced lex basis is monic until a split.
    integral = R != S and I.basis_is_groebner()
    pending = [(I.change_ring(S), integral)]
    out = []
    while pending:
        J, integral = pending.pop()
        G = J._groebner()
        if G[0].is_constant():
            continue
        if len(G) > S._n:
            if algorithm == "singular:triangM":
                # Moeller splits the entire ideal at the least leading
                # monomial involving the first non-triangular variable.
                _, h = min(_initials(S, G), key=lambda pair: pair[0])
                H = S.ideal(h)
                pending.extend([(J + H, True), (J.quotient(H), True)])
            else:
                pending.extend((K, True) for K in _lazard(S, G))
        else:
            if algorithm == "singular:triangLfak":
                for g in reversed(G):
                    factors = list(g.factor())
                    if len(factors) > 1 or factors[0][1] > 1:
                        pending.extend((J + S.ideal(f), True) for f, m in factors)
                        break
                else:
                    out.append([_factor_generator(g) for g in reversed(G)])
                continue
            out.append([_primitive(g) if integral else g for g in reversed(G)])
    # Compare the leading coefficient of the difference, including
    # when just one polynomial has a constant term.
    from functools import cmp_to_key

    def compare(a, b):
        for f, g in zip(a, b):
            if f != g:
                return -1 if S._dom._is_negative((f - g)._leading()[1]) else 1
        return 0

    out.sort(key=cmp_to_key(compare) if S._base is _sa().QQ else lambda row: [_leading_first(f) for f in row])
    if algorithm == "singular:triangLfak":
        out = [row for i, row in enumerate(out) if not i or out[i-1] != row]
    return [S.ideal(row) for row in out]


def transformed(I, algorithm, other_ring):
    R = _field(I, "transformed_basis")
    _global(R, "transformed_basis")
    S = R.change_ring(order="lex")
    if algorithm == "fglm":
        if other_ring is not None:
            S = other_ring
            # A general ring conversion can rename variables by position
            # or change coefficients. FGLM changes only the term order
            # and permits a permutation of the same variables.
            if not isinstance(S, MPolynomialRing_) or S._n != R._n:
                raise TypeError("rings must have same number of variables")
            if set(S._names) != set(R._names):
                raise TypeError("variable names do not agree")
            if S._base != R._base:
                raise TypeError("source ring and current ring are incompatible")
        if I.dimension() > 0:
            raise TypeError("The ideal has to be 0-dimensional")
        # The engine's zero-dimensional lex conversion uses FGLM.
        return PolynomialSequence(S, [_primitive(g) if g else g
                                      for g in I.change_ring(S).groebner_basis()])
    if algorithm in ("awalk1", "awalk2", "twalk", "fwalk"):
        raise NotImplementedError("transformed_basis with %s is not implemented" % algorithm)
    if algorithm != "gwalk":
        raise TypeError("cannot convert basis with given algorithm")
    if I.dimension() < 0 or I.is_zero():
        return I.groebner_basis()
    # The default walk returns polynomials in the original ring. A
    # relation for x_i may still use x_{i+1}, ... even after those
    # variables acquire new leading powers. Reduce its tail in the
    # source order modulo the later variables' elimination ideal.
    fixed, moved = [], []
    eliminants = {}
    for g in I.change_ring(S)._groebner():
        e = g._leading()[0]
        i = _leader(e)
        f = R(g)
        if not any(e[i+1:]) and i + 2 < R._n and any(any(t[i+1:]) for t in g._d):
            if i not in eliminants:
                eliminants[i] = I.elimination_ideal(R.gens()[:i+1])._groebner()
            lead = R.monomial(*e)
            f = lead + _divide(f - lead, list(eliminants[i]))[1]
        # Only a tail term can tie or overtake the leading term on
        # the degree face. A mixed leading term itself does not count.
        if f == R(g) and any(t != e and sum(t) >= sum(e) and any(t[i+1:]) for t in f._d):
            f = R(_primitive(g))
        if f._leading()[0] == e:
            fixed.append(f)
        else:
            moved.append(f)
    return PolynomialSequence(R, sorted(fixed, key=_leading_first, reverse=True) + sorted(moved, key=_leading_first))


def _component(I):
    """Generators of a component in increasing leading term order."""
    return I.ring().ideal([_primitive(g) for g in reversed(I._groebner())])


def _monomial_components(R, G):
    # Distribute sums over intersections of pure powers (the irreducible
    # decomposition of a monomial ideal). Each tuple describes one box
    # of standard monomials, with 0 for an unbounded coordinate.
    def inside(a, b):
        return all(not y or (x and x <= y) for x, y in zip(a, b))

    boxes = [(0,) * R._n]
    for g in G:
        e = g._leading()[0]
        new = []
        for a in boxes:
            if any(x and x <= y for x, y in zip(a, e)):
                new.append(a)
                continue
            for i in reversed(range(R._n)):
                if e[i]:
                    new.append(a[:i] + (e[i],) + a[i+1:])
        boxes = []
        for a in new:
            if not any(inside(a, b) for b in boxes):
                boxes = [b for b in boxes if not inside(b, a)]
                boxes.append(a)

    # Intersect exactly those irreducible ideals with the same radical.
    groups = {}
    for a in boxes:
        support = tuple(i for i, d in enumerate(a) if d)
        Q = R.ideal([R.gen(i)**a[i] for i in support])
        if support in groups:
            Q = groups[support].intersection(Q)
        groups[support] = Q
    # Properly embedded supports come after the isolated ones. Keep
    # the splitting order for distinct supports of the generators.
    # When all variables have pure powers in the same embedded box,
    # take them in decreasing order of those powers.
    supports = list(groups)
    full = tuple(sorted(set().union(*supports)))
    mixed = sum(sum(d > 0 for d in g._leading()[0]) > 1 for g in G)
    if mixed > 1 and (full in groups or len(set(map(len, supports))) == 1):
        powers = [max(a[i] for a in boxes) for i in range(R._n)]
        supports.sort(key=lambda s: tuple((-powers[i], i) for i in s))
    for support in sorted(supports, key=lambda s: sum(set(t) < set(s) for t in groups)):
        yield _component(groups[support]), _component(R.ideal([R.gen(i) for i in support]))


def _factors(f):
    """Coprime primary powers, with coordinate factors last."""
    factors = list(f.factor())
    key = lambda t: (_leading_first(t[0]), t[1])
    return (sorted((t for t in factors if not t[0].is_term()), key=key, reverse=True)
            + sorted((t for t in factors if t[0].is_term()), key=key))


def _leading_first(f):
    """A sort key: the monomials from the leading one, each before its coefficient (not the order f < g)."""
    return f._cmp_key()


def _projection(I, f):
    """Minimal polynomial of f modulo I by eliminating the original variables."""
    R = I.ring()
    name = "_projection"
    while name in R._names:
        name += "_"
    S = R.change_ring(names=R._names + (name,), order="lex")
    t = S.gen(R._n)
    J = S.ideal([S(h) for h in I._groebner()] + [t - S(f)])
    g = J._groebner()[-1]
    return [(h(*R.gens(), f), m) for h, m in _factors(g)]


def _trace(b, p, degree, P):
    """Field trace in each factor of the reduced finite algebra."""
    trace = b
    for _ in range(1, degree):
        a = P.ring().one()
        for bit in bin(p)[2:]:
            a = P.reduce(a*a)
            if bit == "1":
                a = P.reduce(a*b)
        b = a
        trace += b
    return P.reduce(trace)


def _zero_components(I):
    """Zero-dimensional GTZ splitting, retaining the powers in the eliminants."""
    import math
    R = I.ring()
    pending = [I]
    while pending:
        Q = pending.pop()
        # Split on coordinates first. After adjoining their squarefree
        # parts the quotient is reduced (the base field is perfect).
        roots = []
        degree = 1
        univariate = {g.variables()[0]: g for g in Q._groebner() if len(g.variables()) == 1}
        # For a coupled system without any univariate relations,
        # begin with the lex elimination variable.
        variables = R.gens() if univariate else reversed(R.gens())
        for x in variables:
            g = univariate.get(x)
            if g is None:
                g = Q.elimination_ideal([y for y in R.gens() if y != x]).gen(0)
            factors = _factors(g)
            if len(factors) > 1:
                # A binary split of a later independent coordinate over
                # QQ takes the smaller rational root first. A projection
                # onto the first coordinate uses the usual factor order.
                if (R._base is _sa().QQ and roots and len(factors) == 2
                        and all(h.degree() == 1 for h, m in factors)):
                    factors.sort(key=lambda hm: -hm[0].constant_coefficient() / hm[0].lc())
                break
            h, m = factors[0]
            roots.append(h)
            degree = math.lcm(degree, int(h.degree()))
        else:
            P = Q + R.ideal(roots)
            B = P.normal_basis()
            # Each residue field contains every coordinate field. Its
            # degree is a multiple of their lcm, exactly the lcm over GF(p).
            if len(B) == degree:
                yield _component(Q), _component(P)
                continue
            if R._dom.p:
                # Traces of a basis span the product of the prime fields,
                # so one of them separates two components.
                t = next(t for t in (_trace(b, R._dom.p, degree, P) for b in B)
                         if not t.is_constant())
                factors = _projection(Q, t)
            else:
                # A primitive element separates the geometric points.
                # Each pair rules out only finitely many values of k.
                k = -1
                while True:
                    t = sum(k**i * x for i, x in enumerate(R.gens()))
                    factors = _projection(Q, t)
                    if len(factors) > 1 or factors[0][0].degree() == len(B):
                        break
                    k -= 1
                if len(factors) == 1:
                    yield _component(Q), _component(P)
                    continue
        # CRT: mod Q the factors are pairwise comaximal and their
        # product with multiplicities is zero.
        pending.extend(Q + R.ideal(h**m) for h, m in reversed(factors))


def primary(I, algorithm, method):
    R = _field(I, method)
    if algorithm not in ("sy", "gtz"):
        raise UnboundLocalError("cannot access local variable 'P' where it is not associated with a value")
    pairs = _components(I, R, method)
    if R._dom.p is None:
        return pairs
    # An unsplit primary component retains the scales of the input
    # relations over GF(p). Its associated prime is monic.
    pairs = list(pairs)
    if len(pairs) == 1:
        q, prime = pairs[0]
        scales = {_monic(f): (-f if R._dom._is_negative(f._leading()[1]) else f)
                  for f in I._gens if f}
        # Back substitute linear pivots without dividing by their
        # leading coefficients. Only use a scale for the corresponding
        # monic generator, leaving the associated prime unchanged.
        pivots = {}
        linear = (g for g in I._gens if g and g.degree() == 1)
        for f in sorted(linear, key=lambda g: R._key(g._leading()[0])):
            for e, pivot in pivots.items():
                if e in f._d:
                    f = f*pivot._leading()[1] - pivot*f._d[e]
            if f and f.degree() == 1:
                e, c = f._leading()
                pivots[e] = f
                scales[_monic(f)] = -f if R._dom._is_negative(c) else f
        q = R.ideal([scales.get(g, g) for g in q._gens])
        return [(q, prime)]
    return pairs


def _components(I, R, method):
    if not R._order.is_global():
        return _local_components(I, R, method)
    return _global_components(I, R, method)


def _local_components(I, R, method):
    """Primary components in the localization at the origin.

    They are the components of the ideal without localization whose
    associated prime lies in the ideal of the variables: any other one
    contains a polynomial with a nonzero constant term, a unit here.
    """
    try:
        G = I._groebner()
    except NotImplementedError:
        # (a reduced basis can need infinite tails)
        G = [g for g in I._gens if g]
    if not G:
        return [(R.ideal(0), R.ideal(0))]
    if I.is_one():
        return []
    # The components are written as their bases in a global order.
    S = R.change_ring(order="degrevlex")
    if len(G) == 1:
        return [(R.ideal(_primitive(h**m)), R.ideal(_primitive(h))) for h, m in _factors(S(G[0]))
                if not h.constant_coefficient()]
    J = S.ideal([S(g) for g in G])
    powers = {i for e in I._local_exponents() for i, d in enumerate(e) if d and d == sum(e)}
    active = [x for i, x in enumerate(S.gens()) if any(g.degree(x) for g in J._gens)]
    if all(S._var_index(x) in powers for x in active):
        # The leading ideal has a power of every active variable, so the
        # quotient (over the free variables) has only one prime. Powers
        # of the variables in the ideal remove the other components.
        for x in active:
            k = 1
            while R(x**k) not in I:
                k *= 2
            J += S.ideal(x**k)
        pairs = [(_component(J), _component(S.ideal(active)))]
    elif all(g.is_monomial() for g in G):
        pairs = _global_components(J, S, method)
    else:
        try:
            pairs = list(_global_components(S.ideal([S(g) for g in I._gens]), S, method))
        except NotImplementedError:
            # The local basis may have lost components away from the origin.
            pairs = list(_global_components(J, S, method))
    return [(R.ideal([R(g) for g in q._gens]), R.ideal([R(g) for g in p._gens])) for q, p in pairs
            if not any(g.constant_coefficient() for g in p._gens)]


def _global_components(I, R, method):
    G = I._groebner()
    if not G:
        return [(R.ideal(0), R.ideal(0))]
    if G[0].is_constant():
        return []
    if all(g.is_monomial() for g in G):
        # A pure power of every active variable already certifies
        # primariness, including after adjoining free variables.
        active = {x for g in G for x in g.variables()}
        pure = {g.variables()[0] for g in G if len(g.variables()) == 1}
        if active == pure:
            return [(_component(I), _component(R.ideal(list(pure))))]
        return _monomial_components(R, G)
    if len(G) == 1:
        return [(R.ideal(_primitive(h**m)), R.ideal(_primitive(h))) for h, m in _factors(G[0])]
    if not _plain(R):
        return _general_components(I)
    if I.dimension() == 0:
        return _zero_components(I)
    # A polynomial extension of a primary ideal is primary. Drop free
    # variables before applying the zero-dimensional algorithm.
    active = [x for x in R.gens() if any(g.degree(x) for g in G)]
    if len(active) < R._n:
        S = R.change_ring(names=[str(x) for x in active])
        J = S.ideal([S(g) for g in G])
        if J.dimension() == 0:
            return [(q.change_ring(R), p.change_ring(R)) for q, p in _zero_components(J)]
    return _general_components(I)


# ---- any dimension: design/primary-decomposition.md has the steps with their proofs

def _here_in(R, J):
    """The ideal J of the degrevlex ring, by its reduced basis in R."""
    I = _component(R.ideal([MPolynomial(R, g._d) for g in J._groebner()]))
    if _plain(R):
        return I
    from _sage_mpoly import _ring_kind
    if _ring_kind(R._base) == "nf":
        return R.ideal([g * _sa().lcm([c.denominator() for c in g.coefficients()]) for g in I._gens if g._d])
    return I


def _degrevlex(I):
    from _sage_mpoly import MPolynomialIdeal, MPolynomialRing
    R = I._ring
    S = R if R._order._name == "degrevlex" else MPolynomialRing(R._base, None, R._names, "degrevlex")
    return MPolynomialIdeal(S, [MPolynomial(S, g._d) for g in I._gens if g._d])


def _inside(A, B):
    """Whether the ideal A lies in the ideal B."""
    return not any(B.reduce(g)._d for g in A._gens)


def _others(P, A):
    """The intersection of the primes over the radical ideal P that don't
    contain A, an ideal above P."""
    from _sage_nthroot import _saturated
    S = P._ring
    out = None
    for a in A._groebner():
        if not P.reduce(a)._d or (out is not None and all(not P.reduce(a * g)._d for g in out._groebner())):
            continue
        Q = _saturated(P._groebner(), a, S)
        out = Q if out is None else out.intersection(Q)
    return out


def _parted(P, f):
    """The radical ideal P in two: the primes without f, and those with it.
    f isn't in P, and a product of it with another such polynomial is."""
    from _sage_nthroot import _saturated
    A = _saturated(P._groebner(), f, P._ring)
    return [A, _others(P, A)]


def _at(h, i, t, P):
    """h, a polynomial in x_i and in variables that t doesn't replace, with t for x_i, modulo P."""
    S = P._ring
    parts = {}
    for e, c in h._d.items():
        parts.setdefault(e[i], {})[e[:i] + (0,) + e[i+1:]] = c
    out = S.zero()
    for k in range(max(parts), -1, -1):
        out = P.reduce(out * t + MPolynomial(S, parts.get(k, {})))
    return out


def _distinct(h, i):
    """The distinct irreducible factors of h with x_i in them."""
    from _sage_mpoly import _deg
    return [g for g, _ in h.factor() if _deg(g, i) > 0]


def _finite_split(P):
    """A radical ideal of dimension 0 in two, None if it is prime."""
    import random
    from _sage_nthroot import _minimal_polynomial
    S = P._ring
    n = S._n
    B = P.normal_basis()
    finite = S.characteristic() != 0
    chance = random.Random(1)
    k = 0
    while True:
        # (the coordinates first; then a combination, which has as many
        # different values as there are points for all but a few)
        if k < n:
            t = S.gen(k)
        elif finite:
            K = S._base
            t = sum((S(K.gen())**chance.randrange(int(K.order())) * chance.randrange(int(K.characteristic())) * b for b in B), S.zero())
        else:
            t = sum(((k - n + 1)**j * x for j, x in enumerate(S.gens())), S.zero())
        k += 1
        if P.reduce(t).is_constant():
            if len(B) == 1:
                return None
            continue
        h = _minimal_polynomial(P, 0, t)
        factors = _distinct(h, 0)
        if len(factors) > 1:
            return _parted(P, _at(factors[0], 0, t, P))
        if h.degree() == len(B):
            return None


def _split(P):
    """A radical ideal, proper and not 0, in two, or None if it is prime."""
    import itertools
    from _sage_mpoly import _count_standard, _deg, _primitive_part
    from _sage_nthroot import _least_alone, _leading_denominator, _lex_basis, _saturated
    S = P._ring
    n = S._n
    G = list(P._groebner())
    if G[0].is_constant() or all(g.degree() == 1 for g in G):
        return None
    for g in G:
        factors = [h for h, _ in g.factor()]
        if len(factors) > 1:
            return _parted(P, factors[0])
    if len(G) == 1:
        return None
    d = int(P.dimension())
    if not d:
        return _finite_split(P)
    p = int(S.characteristic())
    lms = [frozenset(i for i, k in enumerate(g._leading()[0]) if k) for g in G]
    sets = sorted(itertools.combinations(range(n), d), key=lambda u: any(m <= set(u) for m in lms))
    known = {}
    k = 0
    while True:
        for u in sets:
            rest = [i for i in range(n) if i not in u]
            if u not in known:
                B = _lex_basis(G, rest + list(u), S)
                if any(all(e[i] == 0 for i in rest) for g in B for e in [max(g._d, key=lambda e: tuple(e[i] for i in rest))]):
                    known[u] = None  # (a relation between them)
                    continue
                E = _saturated(G, _leading_denominator(B, rest), S)
                if E != P:
                    return [E, _others(P, E)]
                known[u] = _count_standard([max(tuple(e[i] for i in rest) for e in g._d) for g in B], len(rest))
            size = known[u]
            if size is None:
                continue
            if size == 1:
                return None
            if k:
                lam = S(k) if not p or k < p else S.gen(u[0])**(k - p + 1)
                tries = [(rest[-1], sum((lam**j * S.gen(i) for j, i in enumerate(reversed(rest)) if j), S.zero()))]
            else:
                tries = [(i, S.zero()) for i in rest]
            for i, more in tries:
                # (x_i - more for x_i: then x_i is what x_i + more was)
                H = G if not k else [g(*[S.gen(j) - more if j == i else S.gen(j) for j in range(n)]) for g in G]
                others = [j for j in rest if j != i]
                h = _least_alone(_lex_basis(H, others + [i] + list(u), S), i, others)
                factors = _distinct(_primitive_part(h, i), i)
                if len(factors) > 1:
                    return _parted(P, _at(factors[0], i, S.gen(i) + more, P))
                if _deg(h, i) == size:
                    return None
        k += 1


def _minimal_primes(J):
    """The minimal primes of an ideal of a ring in degrevlex order."""
    from _sage_nthroot import _radical
    pending = [_radical(J._groebner(), J._ring)]
    out = []
    while pending:
        P = pending.pop()
        if not P._groebner():
            return [P]
        if P._groebner()[0].is_constant():
            continue
        parts = _split(P)
        if parts is None:
            out.append(P)
        else:
            pending.extend(parts)
    return out


def _least_power(f, Q, J):
    """The least power of f that takes the ideal Q into J."""
    s, k = J._ring.one(), 0
    while any(J.reduce(s * g)._d for g in Q._groebner()):
        s, k = J.reduce(s * f), k + 1
    return f**k


def _general_components(I):
    from _sage_nthroot import _cover, _leading_denominator, _lex_basis, _saturated
    R = I._ring
    J = _degrevlex(I)
    S = J._ring
    found = []
    have = None
    pending = [J]
    while pending:
        Q = pending.pop(0)
        if Q.is_one() or (have is not None and _inside(have, Q)):
            continue
        primes = _minimal_primes(Q)
        rest = []
        for P in primes:
            # a polynomial in all the other primes and not in P
            s = S.one()
            for P2 in primes:
                if P2 is not P and P2.reduce(s)._d:
                    s = s * min((g for g in P2._groebner() if P.reduce(g)._d), key=lambda g: (g.degree(), len(g._d)))
            E = _saturated(Q._groebner(), s, S)
            if len(primes) > 1:
                rest.append((s, _least_power(s, E, Q)))
            # E has only the minimal prime P: its component there
            lms = [frozenset(i for i, k in enumerate(g._leading()[0]) if k) for g in P._groebner()]
            u = sorted(_cover(lms, S._n - int(P.dimension())))
            f = _leading_denominator(_lex_basis(E._groebner(), u + [i for i in range(S._n) if i not in u], S), u)
            C = _saturated(E._groebner(), f, S)
            if not _inside(C, E):
                pending.append(E + S.ideal(_least_power(f, C, E)))
            if have is None or not _inside(have, C):
                found.append((C, P))
                have = C if have is None else have.intersection(C)
        if rest:
            # (the powers high enough for the product of two to be in Q)
            low = [t for _, t in rest]
            while any(Q.reduce(a * b)._d for i, a in enumerate(low) for b in low[:i]):
                low = [t * s for t, (s, _) in zip(low, rest)]
            pending.append(Q + S.ideal(low))
    if have != J:
        raise ArithmeticError("the primary components don't intersect in the ideal: please report this")
    # one component for a prime, and none that the others make superfluous
    parts = []
    for C, P in found:
        for t in parts:
            if t[1] == P:
                t[0] = t[0].intersection(C)
                break
        else:
            parts.append([C, P])
    for t in list(reversed(parts)):
        if any(s is not t and _inside(s[1], t[1]) for s in parts):
            have = None
            for s in parts:
                if s is not t:
                    have = s[0] if have is None else have.intersection(s[0])
            if _inside(have, t[0]):
                parts.remove(t)
    depth = lambda t: sum(s is not t and _inside(s[1], t[1]) for s in parts)
    parts.sort(key=lambda t: (depth(t), -int(t[1].dimension()), len(t[1]._groebner())))
    return [(_here_in(R, C), _here_in(R, P)) for C, P in parts]


def minimal_primes(I, method):
    """The minimal associated primes."""
    R = _field(I, method)
    if not R._order.is_global():
        pairs = [p for q, p in _local_components(I, R, method)]
        return [p for p in pairs if not any(q is not p and _inside(q, p) for q in pairs)]
    return [_here_in(R, P) for P in _minimal_primes(_degrevlex(I))]


def is_prime(I):
    R = _field(I, "is_prime")
    if I.is_one():
        return False
    if not R._order.is_global():
        pairs = list(_local_components(I, R, "is_prime"))
        return len(pairs) == 1 and pairs[0][0] == pairs[0][1]
    J = _degrevlex(I)
    if not J._groebner():
        return True
    from _sage_nthroot import _radical
    return _inside(_radical(J._groebner(), J._ring), J) and _split(J) is None


def _plot_range(f, i):
    """Pad the integer slices with real points by one on each side."""
    from fractions import Fraction
    from _sage_ec import _sturm_real_roots
    from _sage_poly import _admit_terms

    def meets(t):
        sums = {}
        for e, c in terms:
            k = e[1-i]
            sums[k] = sums.get(k, 0) + c*t**e[i]
        if not sums.get(0):
            return True
        degree = max(k for k, c in sums.items() if c)
        if degree % 2 or sums[0] * sums[degree] < 0:
            return True
        if not degree:
            return False
        return _sturm_real_roots([sums.get(k, Fraction(0)) for k in range(degree+1)]) > 0

    if not f and not (f._ring._base is _sa().RR and i == 1):
        base = f._ring._base
        kind = ("integer.Integer" if base is _sa().ZZ else
                "real_mpfr.RealNumber" if base is _sa().RR else "rational.Rational")
        raise AttributeError("'sage.rings.%s' object has no attribute 'univariate_polynomial'" % kind)
    _admit_terms(1 + max((max(e) for e in f._d), default=0), "A slice of the implicit curve")
    terms = [(e, Fraction(float(c)) if f._ring._dom.generic else c) for e, c in f._d.items()]
    lo = next((t for t in range(-10, 10) if meets(t)), -9)
    hi = next((t for t in range(10, -11, -1) if meets(t)), 9)
    return lo-1, hi+1


def plot_ideal(I, args, kwds):
    from sage_plot_fields import implicit_plot
    R = I.ring()
    if I.ngens() != 1:
        raise NotImplementedError
    if R._n != 2:
        raise TypeError("ideal generator does not have two variables")
    if R._base not in (_sa().ZZ, _sa().QQ, _sa().RR):
        raise NotImplementedError("plot of an ideal is implemented over ZZ, QQ and RR")
    if len(args) > 2:
        raise TypeError("Expected up to 2 optional parameters but got %s." % len(args))
    ranges = {}
    for arg in args:
        if not isinstance(arg, (list, tuple)) or len(arg) != 3:
            raise TypeError("Optional parameter must be list or tuple or length 3.")
        var, a, b = arg
        if not isinstance(var, MPolynomial) or var not in R.gens():
            raise TypeError("Optional parameter must contain variable of ideal generator.")
        ranges[R._var_index(var)] = (a, b)
    f = I.gen(0)
    for i in range(2):
        if i in ranges:
            a, b = ranges[i]
            if a == b:
                raise ValueError("plot start point and end point must be different")
            ranges[i] = (b, a) if a > b else (a, b)
        else:
            ranges[i] = _plot_range(f, i)
    # Evaluate the polynomial on the floating-point grid without a
    # conversion from the base field at every sample.
    terms = [(e[0], e[1], float(c)) for e, c in f._d.items()]

    def curve(x, y):
        return sum(c*x**a*y**b for a, b, c in terms)

    kwds.setdefault("plot_points", 200)
    return implicit_plot(curve, ranges[0], ranges[1], **kwds)
