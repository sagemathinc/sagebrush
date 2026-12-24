# real_part and imag_part of constants are exact where there is a closed form (they were doubles, so that
# sqrt(2).real_part().n(100) had 16 right digits, #12895).
for s in '''sqrt(2)
-sqrt(2)
pi
e
log(2)
log(-2)
log(1/3)
log(I)
log(1+I)
log(2*I+3)
log(-pi)
sqrt(-2)
sqrt(-pi)
sqrt(I)
sqrt(1+I)
sqrt(3-4*I)
(-2)^(1/3)
(-1)^(1/3)
(-1)^(1/4)
2^(1/3)
2^pi
2^I
(-2)^pi
pi^I
I^I
(1+I)^I
e^I
e^(I*pi/7)
e^(2*pi*I/5)
e^(sqrt(2)*I+pi)
I+sqrt(2)
2*I*pi+1
(1+sqrt(2)*I)^2
(sqrt(2)+I)^3
(1+sqrt(2)*I)^10
1/(1+sqrt(2)*I)
1/(pi+I)
sin(1)
sin(I)
sin(1+I)
cos(1+I)
tan(1+I)
cot(1+I)
sec(1+I)
csc(1+I)
sinh(1+I)
cosh(1+I)
tanh(1+I)
coth(1+I)
cos(sqrt(2))
arctan(2)
arcsinh(2)
arctanh(1/3)
arctanh(2/3)
arctanh(3)
gamma(1/3)
sqrt(2)+sqrt(3)
sqrt(2)*sqrt(-3)
log(log(2))
cos(1)+I*sin(1)
log(-3,2)
binomial(sqrt(2),2)
exp(exp(I))
sqrt(2)*1.5
SR(CC(1,2))
1.5*I*pi
(1+I*sqrt(2))^(-3)
exp(2*pi*I/7)
coth(-1+I)
1/(sqrt(2)+sqrt(-3))'''.split('\n'):
    c = sage_eval(s)
    print(s, '|', c.real_part(), '|', c.imag_part())
# numerical values, to the precision that is asked for
for s in '''arctanh(2/3).real_part()
log(2).real_part()
sqrt(2).real_part()
arccosh(2).real_part()
log(-3).imag_part()
sqrt(1+I).imag_part()
real_part(cot(pi/3+I))
arctan(1+I).real_part()
arcsin(1/3).real_part()
arctan(1+I).imag_part()
arctan(sqrt(2)-3*I).real_part()
arctanh(2+I).real_part()
arctanh(-2-I/3).imag_part()
log(1+I*sqrt(2)).real_part()
log(sqrt(2)-I*sqrt(3)).imag_part()
sqrt(1+I*pi).real_part()
((1+I*sqrt(2))^(1/3)).imag_part()
sqrt(-sqrt(2)).imag_part()
(exp(-2*pi*I/7)+exp(2*pi*I/7)).real_part()
arccos(-1/3).real_part()'''.split('\n'):
    v = sage_eval(s)
    print(s, v.n(), v.n(100), v.n(200))
print(sin(real_part(pi)), real_part(pi) == pi, bool(sqrt(2).imag_part() == 0), real(log(3)), imag(I*pi))
# comparisons, sorting, enclosures; a part that is 0; large arguments; long products
w = exp(2*pi*I/7)
print([bool(t) for t in (log(1+I*sqrt(2)).real_part() > 0, log(sqrt(2)-I*sqrt(3)).real_part() < 2, sqrt(1+I*pi).real_part() > 1, arcsin(2).real_part() > 0, arcsin(2).real_part() < 2, arctan(1+I).real_part() > 1,
       ((sqrt(2)+I)^65).real_part() < 0, (w + 1/w).imag_part() == 0, tanh(360+I).real_part() > 1/2)])
print([k for k in sorted((5, 1, 3), key=lambda k: sqrt(k + I*sqrt(2)).real_part())], RIF(log(1+I*sqrt(2)).real_part()).contains_zero(), abs((w + 1/w).imag_part().n()) < 1e-10)
print([abs(sqrt(2+I)*sqrt(2-I)).n(), abs((sqrt(2+I)*sqrt(2-I)).imag_part().n()) < 1e-12, gamma(1+I).real_part().n(digits=8), arcsin(2).real_part().is_real()])
print(prod(sqrt(k) + I for k in range(1, 14)).real_part().n(40))
# what a double could do, the closed form can too: realness, order, enclosures, float() and comparisons close by
P = [arcsin(1/3).real_part(), arccos(1/3).real_part(), arccosh(2).real_part(), gamma(1/3).real_part(), zeta(3).real_part(),
     (10^16*arctanh(1/10^16)).real_part(), (10^50*sin(1/10^50)).real_part(), cos(1/10^7).real_part(), log(2).real_part(),
     arctan(1+I).imag_part(), arctan(I/2).imag_part(), arctanh(sqrt(2)/2).real_part(), (pi+arcsin(1/3)).real_part(),
     exp(2*pi*I/5).real_part(), exp(800).real_part()]
print([p.is_real() for p in P])
print([RIF(p).contains_zero() for p in (arccosh(2).real_part(), gamma(1/3).real_part(), zeta(3).real_part(), P[6])])
print([(bool(p > 0), bool(p < 0), bool(p == 0), bool(p < oo)) == (True, False, False, True) for p in P])
print(sorted([3, 2, 4], key=lambda k: arccosh(k).real_part()), sorted([5, 3, 4], key=lambda k: arcsin(1/k).real_part()))
print(bool(log(2).real_part() > 693147180559945/10^15), bool(cos(1/10^7).real_part() < 1), bool(arctan(1+I).imag_part() > 402359478108525/10^15), bool(pi.real_part() > 3141592653589793/10^15))
print([(bool(p > QQ(float(p))*(1 - 1/2^48)), bool(p < QQ(float(p))*(1 + 1/2^48))) for p in P[:5] + P[6:-1]])
print([sgn(p) for p in P[:4] + P[5:]], sgn(log(2).real_part() - 1), RealField(100)(coth(SR(2)).real_part()))
# (the work is bounded before it is done: this took minutes)
print((I*(pi-2)^1000).real_part())
# on the axes, and real constants in sums
for s in '''arctan(I/2).imag_part()
arctan(2*I).real_part()
arctan(2*I).imag_part()
arctan(-I*sqrt(2)).imag_part()
arctanh(I/2).imag_part()
arctanh(sqrt(2)/2).real_part()
arcsin(2).real_part()
arcsin(2).imag_part()
arcsin(I/2).imag_part()
arcsinh(I/2).imag_part()
arcsinh(2*I).real_part()
arcsinh(2*I).imag_part()
arccosh(I).real_part()
arccosh(I).imag_part()
arccosh(-2).real_part()
arccosh(-2).imag_part()
(pi+arcsin(1/3)).real_part()
(pi*arccosh(2)-1).real_part()
(sqrt(2)*I*arccos(1/3)+pi).imag_part()
((pi+arcsin(1/3))*(1+I)).imag_part()
(arcsin(1/3)+log(-2)).real_part()'''.split('\n'):
    v = sage_eval(s)
    print(s, v.n(100))
