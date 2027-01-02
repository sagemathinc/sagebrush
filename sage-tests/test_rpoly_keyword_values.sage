# Values of real and complex polynomials at the variable's keyword, by position and by subs; and at a rational number near 1
t = RR['t'].gen()
print((t^2 + 2^53*t - 2^53)(1 + 1/2^54), (t^3 - RR(11/10)^3)(t=RR(11)/10), (t^5 + t^4 + 1)(t=RR(11)/10))
for K in (CC, ComplexField(53)):
    x = K['x'].gen(); X = K['x,y'].gen(0)
    for a in (K(11)/10, K(7)):
        f = x^8 - a^8; g = X^8 - a^8
        print(f(x=a), f(a), f.subs(x=a), f.subs({x: a}), g(x=a), g.subs(x=a), g(a, 0))
