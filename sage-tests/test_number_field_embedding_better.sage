# Values Sage 10.10 rounds away from the nearest, or can't give (embedding=sqrt(2) is a RecursionError there): each is
# checked against the defining equation.
x = polygen(QQ, 'x')
R = RealField(200)
def nearest(v, f, ulp):
    """Whether no neighbour of the double v is nearer to the root of f (exact values, in 200 bits)"""
    v = R(float(v)); return all(abs(f(v)) < abs(f(v + s*ulp)) for s in (-1, 1))
K.<a> = NumberField(x^3 - 2, embedding=1.25)
print(float(a), nearest(float(a), lambda t: t^3 - 2, R(2)^-52), a.n(), nearest(a.n(), lambda t: t^3 - 2, R(2)^-52))
L.<b> = NumberField(x^2 - 2, embedding=sqrt(2)); print(b.n(), nearest(b, lambda t: t^2 - 2, R(2)^-52), AA(b)^2 == 2, b > 1, b in AA)
H.<h> = NumberField(x^2 - 1/2, embedding=0.7); print(h.n(), nearest(h, lambda t: t^2 - 1/2, R(2)^-53))
# two roots that print alike are two embeddings
f = (x^2 - 2)*(10^20*x^2 - 2*10^20 - 1) - 1/10^30
r = f.roots(AA, multiplicities=False)
P, Q = [NumberField(f, 'c', embedding=t) for t in r[-2:]]
print(str(P) == str(Q), P == Q, P is Q, AA(P.gen()) == r[-2], AA(Q.gen()) == r[-1])
try:
    QuadraticField(-3).gen() > 1
except TypeError:
    print("no order in a complex field")
