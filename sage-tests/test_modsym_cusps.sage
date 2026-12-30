# Cusps and curve symbols at decimals, cusps a/b with rational a, coordinates, and the
# coefficient field of a character's space (audit B4345; outputs from Sage 10.10)
def answer(f, *args):
    try:
        return f(*args)
    except (TypeError, ValueError) as e:
        return type(e).__name__
# a decimal is the rational number it is written as
f, g = EllipticCurve('37a1').modular_symbol(), EllipticCurve('11a1').modular_symbol()
print((f(0.1), f(1/10), f(float(0.1)), f(0.3), f(0.3333333333), f(0.2), f(-0.7)))
print((g(0.1), g(0.3), g(0.123456), g(1/0.3), g(RDF(0.1)), g(RealField(100)(1/3)), g(0.25*1)))
for label in ['11a1', '14a1', '15a1', '26b1', '37a1', '37b1', '43a1', '57a1']:
    s = EllipticCurve(label).modular_symbol()
    decimals = [0.1, 0.7, 1.3, -2.9, 0.01, 0.37, 3.14159, -0.007]
    rationals = [1/10, 7/10, 13/10, -29/10, 1/100, 37/100, 314159/100000, -7/1000]
    print((label, [s(x) for x in decimals], [s(x) for x in decimals] == [s(x) for x in rationals]))
# cusps as arguments
print((g(Cusp(1, 3)), g(Cusp(Infinity)), g(Cusp(0)), g(oo), g(-oo), g((1, 3)), g("1/3"), g(Mod(3, 5))))
print([answer(g, x) for x in [pi, sqrt(2), CC(0.1)]])
# Cusp(a, b) is a/b, for a rational a
print([Cusp(1/2, 2), Cusp(0.1, 2), Cusp(7/3, 14), Cusp(-1/2, -2), Cusp(1/2, -2), Cusp("1/2", 2), Cusp(Cusp(1/2), 2), Cusp(1/2, 0)])
print([Cusp(a/b, c) for a in [-5, 2, 3] for b in [1, 4, 7] for c in [-3, 2, 6]])
print([Cusp(0.1), Cusp(0.3333333333), Cusp(1/0.3), Cusp(1.23456789), Cusp((1, 2)), Cusp(AA(1/2), 3), Cusp(Mod(3, 5), 2)])
print([Cusp(oo, 2), Cusp(2, oo), Cusp(-oo), Cusp(oo, 0), Cusp(oo) == -oo])
print([answer(Cusp, *x) for x in [(2, 1/3), (2, 1/2), (1, 2.5), (1, sqrt(2)), (sqrt(2), 1), (0, 0), (oo, oo), (CC(1/2),), ("0.5",), ("Infinity",)]])
print((Cusp(1/2) == 0.5, Cusp(1) == 1.0, Cusp(1/2) == 1/2, Cusp(1) == 1, Cusp(oo) == oo))
print((Gamma0(2).cusp_width(Cusp(1/2, 2)), Gamma0(12).cusp_width(0.1), Gamma0(12).cusp_width(1/10), Gamma0(12).cusp_width((1, 4))))
print([Gamma0(N).cusp_width(Cusp(1/d, 3)) for N in [9, 12, 18, 36] for d in [1, 2, 3]])
# coordinates
S, M = CuspForms(11), ModularForms(37)
print((S.linear_combination_of_basis([0.1])[1], S.linear_combination_of_basis([float(0.1)]), S.linear_combination_of_basis([0.25*1])))
print(M.linear_combination_of_basis([0.1, 0.2, 0.3]))
print((S.linear_combination_of_basis([1.23456789])[1], S.linear_combination_of_basis([RealField(100)(0.1)])[1], S.linear_combination_of_basis([QQbar(1/2)])[1]))
print([answer(S.linear_combination_of_basis, [x]) for x in [pi, sqrt(2), None]])
# characters in a finite field: the space is in characteristic p
for N, F in [(3, GF(5)), (3, GF(7)), (7, GF(5)), (5, GF(5)), (3, GF(9, 'a')), (5, GF(9, 'a')), (7, GF(4, 'a'))]:
    m = ModularSymbols(DirichletGroup(N, F).gen(), 3)
    print((N, m.base_ring(), m.base_ring().characteristic(), m == ModularSymbols(kronecker_character(-3), 3), m == ModularSymbols(kronecker_character(-7), 3)))
# characters with a given root of unity
K = CyclotomicField(12)
for N, z in [(5, K.gen()), (5, K.gen()^3), (7, K.gen()), (7, K.gen()^2), (13, K.gen())]:
    G = DirichletGroup(N, K, zeta=z)
    for c in G.list()[1:6]:
        k = 3 if c.is_odd() else 2
        m = ModularSymbols(c, k)
        print((N, c.order(), m.base_ring(), ModularForms(c, k).base_ring() == m.base_ring(), m.hecke_polynomial(2)))
c, d = DirichletGroup(5, K, zeta=K.gen()).gen(), DirichletGroup(5).gen()
print(ModularSymbols(c, 3))
print((ModularSymbols(c, 3).base_ring().degree(), ModularSymbols(c, 3) == ModularSymbols(d, 3), CuspForms(c, 3) == CuspForms(d, 3)))
def kind(f):
    try:
        return f()
    except (TypeError, ValueError, NotImplementedError) as e:
        return type(e).__name__
F = GF(9, 'a'); u = F.multiplicative_generator(); S = CuspForms(11); f = EllipticCurve('11a1').modular_symbol()
A = ModularSymbols(DirichletGroup(3, F, zeta=u).gen(), 3); B = ModularSymbols(DirichletGroup(3, F).gen(), 3)
print(A.base_ring(), "|", B.base_ring(), "|", A == B)
F = GF(81, 'c'); u = F.multiplicative_generator()
for z in (u, u^10, u^20, u^40): print(ModularSymbols(DirichletGroup(3, F, zeta=z).gen(), 3).base_ring())
F = GF(25, 'b'); u = F.multiplicative_generator()
for z in (u, u^4, u^6, u^12): print(ModularSymbols(DirichletGroup(3, F, zeta=z).gen(), 3).base_ring())
print(kind(lambda: ModularForms(DirichletGroup(5, GF(5)).gen(), 3).base_ring()))
print(S.linear_combination_of_basis([1e-400])[1] == 0, S.linear_combination_of_basis([1e400])[1] == QQ(1e400))
print(S.linear_combination_of_basis([1e23])[1], S.linear_combination_of_basis([SR(0.1)])[1])
print([kind(lambda: S.linear_combination_of_basis([c])) for c in ((1, 2), [1, 2], GF(7)(3), GF(9, 'a')(2), SR(pi))])
print(Cusp(SR(0.1)), Cusp(SR(1/2), 2), Gamma0(12).cusp_width(SR(0.1)), f(SR(1/2)))
print([kind(lambda: f(c)) for c in ([1, 2], (1, 2), (1, 0), (0, 0), (1/2, 2), GF(9, 'a')(2), GF(7)(3), oo)])
x = GF(9, 'a')(2)
print([kind(lambda: Cusp(*c)) for c in ((x,), (x, 2), (GF(7)(3), 2), (Mod(3, 8),), (1, GF(7)(3)))])
print([kind(lambda: Cusp(*c)) for c in ((1/2, Cusp(oo)), (1/2, Cusp(2)), (1/2, Cusp(1/2)), (1/2, oo), (oo, oo))])
