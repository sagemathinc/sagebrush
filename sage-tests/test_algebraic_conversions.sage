# Conversions and comparisons of algebraic numbers, symbolic constants and
# quotient ring elements that gave wrong answers or crashed (#19427, #19420,
# #20556, #20559, #21821, #21323, #21334, #19649, #20519, #20744, #19875, #20475)
from decimal import Decimal
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# #19427: Integer of a symbolic expression is exact or an error
row("Integer(SR(3/2))", lambda: Integer(SR(3/2)))
row("Integer(pi)", lambda: Integer(pi))
row("ZZ(sqrt(2))", lambda: ZZ(sqrt(2)))
row("Integer(-e)", lambda: Integer(-e))
row("Integer(SR(7))", lambda: Integer(SR(7)))
row("Integer(SR(2.0))", lambda: Integer(SR(2.0)))
row("Integer(SR(2.5))", lambda: Integer(SR(2.5)))
row("Integer(log(8)/log(2))", lambda: Integer(log(8)/log(2)))
row("Integer, large", lambda: (Integer(10^20*log(8)/log(2)), Integer((log(8)/log(2))^60)))
row("Integer, larger", lambda: Integer(SR(10)^400*log(4)/log(2)) == 2*10^400)
row("Integer, large, not equal", lambda: Integer(10^20*log(8)/log(2) + pi/10^9))
row("Integer(SR.var('x'))", lambda: Integer(SR.var('x')))
row("Integer(oo)", lambda: Integer(oo))
row("Integer(float('inf'))", lambda: Integer(float('inf')) is None)
row("Integer(2.0), ZZ(float(3))", lambda: (Integer(2.0), ZZ(float(3))))
row("Integer(2.5)", lambda: Integer(2.5))
# #19420: nor is a Decimal truncated
row("ZZ(Decimal('2.5'))", lambda: ZZ(Decimal('2.5')))
row("is_power_of Decimal", lambda: ZZ(4).is_power_of(Decimal('2.5')))
# #20556, #20559
for F in (AA, QQbar):
    t = F['t'].gen()
    row("squarefree", lambda: ((t - 1)^2).squarefree_decomposition())
    row("squarefree 2", lambda: (3*(t - 1)^2*(t^2 + 1)).squarefree_decomposition())
    row("is_one", lambda: (F(1).is_one(), F(2).is_one(), (F(2).sqrt()^2/2).is_one()))
    row("is_unit", lambda: (F(2).sqrt().is_unit(), F(0).is_unit()))
    row("inverse series", lambda: (t + 1).inverse_series_trunc(4))
# #21821: F[['t']] is a power series ring
for F in (AA, QQbar, RR, CC, RDF, CDF, RealField(100), ComplexField(100), QQ, NumberField(polygen(QQ, 'x')^2 - 2, 'a')):
    row("F[['t']]", lambda: F[['t']])
    row("F['t']", lambda: F['t'])
    row("1/(1 - t)", lambda: 1/(1 - F[['t']].gen() + O(F[['t']].gen()^3)))
# #21323: equality with the inexact fields
row("gens", lambda: (AA['t'].gen() == RR['t'].gen(), QQbar['t'].gen() == CC['t'].gen(), AA['t'].gen() == RR['s'].gen()))
row("constants", lambda: (AA['t'](2) == RR(2), QQbar['t'](2) == CC(2), AA['t'](2) == 2.0, 2.0 == AA['t'](2), AA['t'](2) == RDF(2)))
row("unequal", lambda: (AA['t'](2) == RR(3), AA['t'](2) != RR(2), AA['t'].gen() == RR(2), AA['t'](0) == RR(0), AA['t'](0) == RR(1)))
row("thirds", lambda: AA['t'](AA(1)/3) == RR['t'](1/3))
# #21334: a zero base has no negative power, with a modulus or without
for F in (AA, QQbar):
    t = F['t'].gen()
    row("pow(0, -1, m)", lambda: pow(t - t, -1, t^2 + 1))
    row("pow(0, -1)", lambda: (t - t)^-1)
    row("pow(t, 5, m)", lambda: pow(t, 5, t^2 + 1))
# #19649, #20744
latex.extra_preamble('')
latex.add_to_preamble('P'); latex.add_to_preamble('P'); latex.add_to_preamble('Q')
print(latex.extra_preamble())
latex.extra_preamble('')
v = var('al', n=2, latex_name='A')
print(latex(v[0] - v[1])); print(latex(v[0]^2*v[1] + sin(v[1])))
print(latex(1/v[0])); print(latex(sqrt(v[0]))); print(latex(x^v[1])); print(latex(v[0]/v[1]))
a = var('a', n=3, latex_name='B')
print(latex(1/a[0] + a[1])); print(latex(sqrt(a[2]))); print(latex(x^a[0]))
# #20519
A = matrix(SR, 1, 1); A[:, :] = [['2golden_ratio']]
row("golden_ratio", lambda: (A[0, 0].variables(), A[0, 0].n()))
row("log2", lambda: (SR('log2').variables(), SR('log2').n(), bool(SR('log2') == log(2))))
row("golden_ratio identity", lambda: bool(SR('golden_ratio')^2 == SR('golden_ratio') + 1))
row("golden_ratio digits", lambda: SR('golden_ratio').n(100))
catalan = var('catalan'); row("declared", lambda: SR('catalan + 1').variables())
# #19875, #20475
X = QQ['X'].gen(); K = NumberField(X^2 - 2, 'u'); Q = X.parent().quotient(X^2 - 2, 'u'); w = Q.gen()
row("quotient hash", lambda: (w^2 in {2}, w^2 == 2, hash(w^2) == hash(2), len({w, w + 0, w^2, 2})))
row("is_zero, is_one", lambda: ((w^2 - 2).is_zero(), w.is_zero(), (w^2 - 1).is_one(), w.is_one()))
row("Q(K.gen())", lambda: (Q(K.gen()), Q(K.gen() + 1/2), Q(K.gen()).parent() is Q))
row("K(Q.gen())", lambda: (K(w), K(w + 1/2)*K.gen(), K(w).parent() is K))
Y = K['Y'].gen(); L = K.extension(Y^2 - 3, 'v')
row("K(L.gen()^2)", lambda: (K(L.gen()^2), K(L.gen()^2).parent() is K))
row("K(L.gen())", lambda: K(L.gen()))
row("relative is_zero", lambda: (L.zero().is_zero(), L.one().is_one(), L.gen().is_zero()))
