# Fractions over QQ or ZZ beside real and complex numbers: the parent is over the inexact field, the
# denominator of a result is monic and nothing is cancelled (all as SageMath 10.10 prints them)
y = QQ["y"].gen(); f = 1/y; Y = RR["y"].gen()
def kind(g):
    try: r = g(); return "%r in %r" % (r, parent(r))
    except Exception as e: return type(e).__name__
for g in (lambda: f + RR(2), lambda: f*RR(0), lambda: (f*RR(0)).denominator(), lambda: (f*RR(0))(0), lambda: f/RR(3), lambda: (f/RR(3))(11),
          lambda: RR(0)/((y + 1)/y), lambda: (RR(0)/((y + 1)/y))(-1), lambda: f*RR(3), lambda: RR(2)/f, lambda: f/RR(3) + f, lambda: 1/(3.0*Y),
          lambda: (f/RR(3)).denominator(), lambda: RR(3)*f/RR(3), lambda: f/(3*Y), lambda: Y*0/Y, lambda: (Y + 1)/Y*0.0,
          lambda: (1/ZZ["y"].gen())/RR(3), lambda: (1/ZZ["y"].gen())*RR(0), lambda: 2/(3*y) + RR(1), lambda: (1/(2*y + 1))*RR(1), lambda: f*CC(0), lambda: f/RDF(3)):
    print(kind(g))
