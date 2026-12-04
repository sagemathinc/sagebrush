# Elliptic-curve points as Sage's group elements: truth value, parent, the
# integer 0 as the identity in sums and differences, torsion-group
# elements and their zero, a rational curve's base ring, and the Frobenius
# polynomial and point counts over extensions from the trace, against Sage.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

E = EllipticCurve('37a1')
D = EllipticCurve('11a1')
P = E(0, 0)

# the identity is false, every other point true
print(bool(E(0)), bool(P), bool(D(0)), bool(D(5, 5)), [Q for Q in [E(0), P, 2 * P, P - P] if Q])

# each curve's own group of points
print(parent(P))
print(parent(E(0)) == parent(D(0)), parent(P) == E(0).parent(), parent(P) == parent(2 * P), P.parent() == parent(P))
print(parent(P)(0), parent(P)(0, 0), parent(P)(1, 0), parent(D(5, 5))(0))

# the integer 0 is the identity
print(P + 0, 0 + P, P - 0, 0 - P, sum([P, P]), sum([P, P, -P]), P + ZZ(0), P + False, sum([E(0)]))
show(lambda: P + 1)
show(lambda: P + QQ(0))
show(lambda: 1 - P)

# torsion: the group's elements, and its zero
T = D.torsion_subgroup()
g = T.gens()[0]
print(T(0), bool(T(0)), parent(T(0)) == T, parent(g) == T, parent(T.points()[1]) == D(0).parent())
print(2 * g, parent(2 * g) == T, parent(g + g) == T, parent(-g) == T, parent(g + D(5, 5)) == T, parent(g.element()) == T)
print(g == D(5, 5), T(D(5, 5)), parent(T(D(5, 5))) == T, g.order())
for lab in ['14a1', '15a1', '37a1', '11a3']:
    U = EllipticCurve(lab).torsion_subgroup()
    print(lab, U(0), len(U.points()), [parent(h) == U for h in U.gens()])
show(lambda: EllipticCurve('37a1').torsion_subgroup()(EllipticCurve('37a1')(0, 0)))
# (a trivial torsion group takes the integer 0 but refuses the point E(0))
show(lambda: EllipticCurve('37a1').torsion_subgroup()(EllipticCurve('37a1')(0)))
print(D.torsion_subgroup()(D(0)), EllipticCurve('37a1').torsion_subgroup()(0))

# a rational curve's base ring
print(E.base_ring(), EllipticCurve([1, 2]).base_ring(), E.base_field())

# finite fields: the Frobenius polynomial and the counts over GF(p^k)
for p, a in [(5, [1, 1]), (7, [0, 1]), (11, [1, 0]), (13, [2, 3]), (101, [1, 7]), (2, [1, 1, 0, 0, 1]), (3, [0, 1, 0, 1, 1])]:
    F = EllipticCurve(GF(p), a)
    print(p, a, F.frobenius_polynomial(), F.count_points(), F.count_points(1), F.count_points(5), F.trace_of_frobenius())
show(lambda: EllipticCurve(GF(5), [1, 1]).count_points(0))
F = EllipticCurve(GF(5), [1, 1])
Q = F(0, 1)
print(Q - 0, 0 - Q, Q + 0, 0 + Q, sum([Q, Q]), bool(F(0)))

# torsion elements in the group's basis: tuple(g), building from the
# generators' coefficients, iteration, membership; no xy() or len()
for lab in ['11a1', '15a1', '14a1', '37a1']:
    U = EllipticCurve(lab).torsion_subgroup()
    print(lab, [tuple(h) for h in U.gens()], [tuple(x) for x in U], all(parent(x) == U for x in U))
U = EllipticCurve('15a1').torsion_subgroup()
print(U([1, 0]), U([0, 1]), U([1, 3]), U([5, 6]), U((1, 1)), parent(U([1, 3])) == U)
show(lambda: U([1]))
V = EllipticCurve('37a1').torsion_subgroup()
print(V(V(0)), V([]), tuple(V(0)), parent(next(iter(T))) == T)
show(lambda: g.xy())
print(g[0], list(g), g in g.parent(), g.element().xy())
show(lambda: len(g))
print(P in parent(P), P in D(0).parent(), 0 in parent(P), P.parent().base_ring(), F(0).parent().base_ring())
for n in [True, QQ(2), 2.0, Mod(2, 7)]:
    print(F.count_points(n))
show(lambda: F.count_points(QQ(3) / 2))

# a torsion element converted into its curve's group is its own point;
# membership of torsion elements, points and 0; one point group per curve;
# torsion elements in group-coordinate order; rational multipliers and text
# coefficients; float(0) as the identity; no curve() or height() on a
# torsion element; point counts from text and non-finite floats
A = EllipticCurve([-1, 0]); H = A.torsion_subgroup(); h = H.gen(0); G = A(0).parent()
T = EllipticCurve('11a1').torsion_subgroup(); g = T.gen(0); P = EllipticCurve('37a1')(0, 0)
F5 = EllipticCurve(GF(5), [1, 1]); Q = F5(0, 1)
print(G(h), A(h), G(H.gen(1)), A(h) == h.element())
print((h in G, h.element() in H, 0 in T, T(0) in T, g in T, g.element() in T, A(0) in H, P in T))
print(P.parent() is P.parent(), Q.parent() is Q.parent(), P.parent() == EllipticCurve('37a1')(0).parent())
print([tuple(x) for x in sorted(T)], [tuple(x) for x in T], g < 2*g, T(0) < g)
for f in [lambda: g * QQ(2), lambda: QQ(2) * g, lambda: T(["2.5"])]:
    show(f)
print(T(["2"]), T([QQ(2)]), g * 2, 2 * g)
print(P + float(0), float(0) - Q, float(0) + P, Q - float(0))
for f in [lambda: P + float(1), lambda: P - 0.0, lambda: g.curve(), lambda: g.height()]:
    show(f)
print(F5.count_points("2"), F5.count_points(2.0))
for n in [float("inf"), float("nan"), "2.5"]:
    show(lambda: F5.count_points(n))
# conversion onto the curve asked; a torsion element ordered against the
# point it equals as points; membership as Sage answers it; integer text as
# ZZ reads it; the torsion element's missing attributes; RR's infinities
D = EllipticCurve('11a1'); D2 = EllipticCurve(D.a_invariants()); p = D(5, 5)
TD = D.torsion_subgroup(); gd = TD.gen(0); U = EllipticCurve('37a1').torsion_subgroup(); E37 = EllipticCurve('37a1')
print(D2(p).curve() is D2, D(gd).curve() is D, D2(gd) == p, D(p) == p)
print((gd == p, gd < p, gd >= p, gd > p, gd <= p, p < gd, p >= gd), (2*gd < p, p < 2*gd, gd < 2*gd))
print((E37(0) in U, E37(0) in TD, False in TD, QQ(0) in TD, 0.0 in TD, True in TD, 1 in TD, '0' in TD, None in TD))
print((D(0) in U, U(0) in U, U(0) in TD, gd in U, [] in U, [0] in TD, [] in TD, ['0x2'] in TD, [1/2] in TD, E37(0, 0) in TD, 2*p in TD))
print(F5.count_points('0x2'), F5.count_points(b'2'), F5.count_points('_2'), TD(['0x2']), TD([b'2']), TD(['0o2']))
for n in ['0 x2', '2/1', RR('inf'), RR('nan'), RR('-inf'), RealField(100)('inf'), RDF('inf'), RDF('nan')]:
    show(lambda: F5.count_points(n))
print([hasattr(gd, n) for n in ['curve', 'height', 'xy', 'has_finite_order', 'order', 'element', 'parent', 'is_zero']], [hasattr(p, n) for n in ['curve', 'height', 'xy', 'has_finite_order']])
# a long blank text is read in one pass
for f in [lambda: F5.count_points(' ' * 20000 + '!'), lambda: F5.count_points(' ' * 20000 + '2'), lambda: TD([' ' * 20000 + '!'])]:
    show(f)
# another torsion group's element converts by its coordinates; another
# curve's identity into a trivial group; bytes up to a NUL, no bytearrays;
# a float subclass's infinity; a non-finite coefficient in a membership test
S4 = EllipticCurve([2, 0]).torsion_subgroup(); T4 = EllipticCurve([4, 0]).torsion_subgroup(); q4 = S4.gen(0)
print((q4 in T4, T4(q4), T4(list(q4))), (TD.gen(0) in TD, TD(TD.gen(0)) == TD.gen(0)))
z11 = D(0)
print(z11 in U, U(z11))
print(F5.count_points(b'2\x00\xff'), TD([b'2\x00\xff']))
for f in [lambda: F5.count_points(bytearray(b'2')), lambda: TD([bytearray(b'2')])]:
    show(f)
class MyFloat(float):
    pass
for f in [lambda: F5.count_points(MyFloat('inf')), lambda: F5.count_points(MyFloat('nan')), lambda: [float('inf')] in TD, lambda: [float('nan')] in TD]:
    show(f)
# RR's infinities by their class: no coefficient; a float subclass named as RR's is a float
for x in [RR('inf'), RR('-inf')]:
    show(lambda: [x] in TD)
    show(lambda: TD([x]))
class RealNumber(float):
    pass
for f in [lambda: F5.count_points(RealNumber('inf')), lambda: F5.count_points(RealNumber('nan'))]:
    show(f)
