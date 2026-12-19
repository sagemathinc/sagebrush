"""Order conversion, triangular systems and primary components of polynomial ideals."""

from _sage_mpoly import MPolynomial, PolynomialSequence, _divide, _monic, _primitive_int, _sa


def _field(I, method):
    R = I.ring()
    if R._base is not _sa().QQ and R._dom.p is None:
        raise NotImplementedError("%s is implemented over QQ and prime fields" % method)
    return R


def _primitive(g):
    return _primitive_int(g) if g._ring._base is _sa().QQ else g


def _leader(e):
    return next(i for i, d in enumerate(e) if d)


def triangular(I, algorithm):
    R = _field(I, "triangular_decomposition")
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
        # Lazard splitting at a nonconstant initial h.  The equations
        # below x_i generate the elimination ideal E. On its variety
        # either h vanishes or all of E:h vanish. Split the lowest
        # such variable first, so E is already triangular.
        for g in reversed(G):
            e = g._leading()[0]
            i = _leader(e)
            if any(e[i+1:]):
                h = g.coefficient({S.gen(i): e[i]})
                H = S.ideal(h)
                E = S.ideal([f for f in G if _leader(f._leading()[0]) > i])
                K = J.quotient(H) if algorithm == "singular:triangM" else J + E.quotient(H)
                pending.extend([(J + H, True), (K, True)])
                break
        else:
            if algorithm == "singular:triangLfak":
                for g in reversed(G):
                    factors = list(g.factor())
                    if len(factors) > 1 or factors[0][1] > 1:
                        pending.extend((J + S.ideal(f), True) for f, m in factors)
                        break
                else:
                    out.append([_primitive(g) for g in reversed(G)])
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

    out.sort(key=cmp_to_key(compare) if S._base is _sa().QQ else None)
    if algorithm == "singular:triangLfak":
        out = [row for i, row in enumerate(out) if not i or out[i-1] != row]
    return [S.ideal(row) for row in out]


def transformed(I, algorithm, other_ring):
    R = _field(I, "transformed_basis")
    S = R.change_ring(order="lex")
    if algorithm == "fglm":
        if I.dimension() > 0:
            raise TypeError("The ideal has to be 0-dimensional")
        if other_ring is not None:
            S = other_ring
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
        # Clearing denominators on the walk's faces leaves the pure
        # univariate eliminant monic.
        if f == R(g) and any(sum(t) >= sum(e) and any(t[i+1:]) for t in f._d):
            f = R(_primitive(g))
        if f._leading()[0] == e:
            fixed.append(f)
        else:
            moved.append(f)
    return PolynomialSequence(R, sorted(fixed, reverse=True) + sorted(moved))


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
    return (sorted((t for t in factors if not t[0].is_term()), reverse=True)
            + sorted(t for t in factors if t[0].is_term()))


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
        q = R.ideal([scales.get(g, g) for g in q._gens])
        return [(q, prime)]
    return pairs


def _components(I, R, method):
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
    raise NotImplementedError("%s for this positive-dimensional ideal is not implemented" % method)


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

    _admit_terms(1 + max(max(e) for e in f._d), "A slice of the implicit curve")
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
    if R._base is not _sa().QQ and R._base is not _sa().RR:
        raise NotImplementedError("plot of an ideal is implemented over QQ and RR")
    if len(args) > 2:
        raise TypeError("Expected up to 2 optional parameters but got %s." % len(args))
    ranges = {}
    for arg in args:
        if not isinstance(arg, (list, tuple)) or len(arg) != 3:
            raise TypeError("Optional parameter must be list or tuple or length 3.")
        var, a, b = arg
        if not isinstance(var, MPolynomial) or var not in R.gens():
            raise TypeError("Optional parameter must contain variable of ideal generator.")
        if a == b:
            raise ValueError("plot start point and end point must be different")
        ranges[R._var_index(var)] = (b, a) if a > b else (a, b)
    f = I.gen(0)
    if not f:
        if R._base is _sa().QQ:
            raise AttributeError("'sage.rings.rational.Rational' object has no attribute 'univariate_polynomial'")
        raise NotImplementedError("plot of the zero ideal is not implemented")
    for i in range(2):
        if i not in ranges:
            ranges[i] = _plot_range(f, i)
    # Evaluate the polynomial on the floating-point grid without a
    # conversion from the base field at every sample.
    terms = [(e[0], e[1], float(c)) for e, c in f._d.items()]

    def curve(x, y):
        return sum(c*x**a*y**b for a, b, c in terms)

    kwds.setdefault("plot_points", 200)
    return implicit_plot(curve, ranges[0], ranges[1], **kwds)
