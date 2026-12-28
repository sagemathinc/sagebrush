# Isolated roots, conjugate pairs and factor order. Sage 10.10.
for F in [RealField(10), RR, RealField(79), ComplexField(16), CC]:
    u = polygen(F, 'u')
    h = (u-1/2)*(u^2-7)*(u^2+2)*(u+2)^2
    print(F, h.roots())
    print(h.roots(ring=ComplexField(10), multiplicities=False))
    print(factor(h))
    print((u^3+u+1).factor())
u = polygen(RealField(12), 'u')
print(((u+1)^2*(u-1/4)*(u^2-5)).roots(ring=QQ))
print((u-1/3).roots(QQ, multiplicities=False))
u = polygen(RR, 'u')
h = -3*(u^2-2*u+4)*(u^2+2*u+7)^2*(u^2+1)
print(h.factor(), h.factor().unit(), h.factor().value() == h)
print((u^4+1).factor())
C = ComplexField(88)
v = polygen(C, 'v')
g = C(2,1)*(v-C(1,3))^2*(v+C(2,4))
print(g.roots(), g.factor())
print((v^3-2).roots() == [(C(r),m) for r,m in (polygen(ComplexField(190))^3-2).roots()])
t = polygen(QQ, 't')
print((t^2-3*t+2).change_ring(RDF).factor())
print((t^2-4).change_ring(CDF).factor())
print((t^2-14*t+5).change_ring(RDF).factor())
print((t^2-18*t+3).change_ring(RDF).factor())
print((t^2-48*t-43).change_ring(RDF).factor())  # (a root rounded to 64 bits and then to 53 misses the nearest double)
print(((t+2)*(t-3)).change_ring(ComplexField(33)).roots(RealField(25)))
for B in [RealField(40), ComplexField(35)]:
    try:
        print(B['v'](0).roots())
    except Exception as exc:
        print(type(exc).__name__, str(exc))
    try:
        print(B['v'](0).factor())
    except Exception as exc:
        print(type(exc).__name__, str(exc))
H = RealField(120)
p = H['v']([-H(1)-H(2)^(-76),0,1])
print(p.roots()[1][0].exact_rational())
print(p.roots()[1][0] == H(p.change_ring(RealField(240)).roots()[1][0]))
# The common real part is exactly halfway between two 10-bit numbers.
z = polygen(CC,'z')
pair = ((z-1025-CC(0,1))^2+2).roots(ComplexField(10))
print(pair, [(r.real().exact_rational(),r.imag().exact_rational()) for r,m in pair])
for bits in [8,53,60]:
    for mode in ['RNDU','RNDD','RNDZ']:
        F = RealField(bits,rnd=mode)
        r = (3*polygen(F)-1).roots()[0][0]
        y = (polygen(RR)^2-3).roots(F)[0][0]
        print(r.parent() == F, y.parent() == F, r.prec(), r.parent().rounding_mode(), r.exact_rational(), y.exact_rational())
print((polygen(RealField(62))^2-3).roots()[1][0].exact_rational())
print([(3*polygen(RealField(p))-1).roots()[0][0].exact_rational() for p in [63,64,127]])
for F,G in [(RR,QQ),(CC,QQ),(RDF,RDF),(CDF,CDF),(RDF,CC),(RR,CDF)]:
    try:
        print(F['t'](0).roots(G))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
# A tie even at the intermediate word precision, on either axis.
C = ComplexField(200)
z = polygen(C, 'z')
h = 1+2^(-64)
for f in [(z-C(h,1))^2+2, (z-C(1,h))^2-2]:
    print([(r.real().exact_rational(),r.imag().exact_rational()) for r in f.roots(ComplexField(64),multiplicities=False)])
F = RealField(8,rnd="RNDU")
print((3*polygen(F)-F(1)).roots()[0][0].parent() == F)
