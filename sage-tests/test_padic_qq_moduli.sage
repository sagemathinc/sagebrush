# Sage 10.10. Moduli of unramified extensions: rational p-integral
# coefficients, reducible moduli refused, large p and large q, and the
# modulus' variable as part of the parent.
def run(i, f):
    try:
        v = f()
    except Exception as e:
        v = type(e).__name__
    print(i, "|", v)
R.<y> = QQ[]
x = polygen(QQ)
def ext(p, f):
    E = Qp(p, 4).extension(f, names='w'); w = E.gen()
    return (E, w.norm(), w.trace(), w^2, w^-1, w.frobenius(), sum(E(c)*w^i for i, c in enumerate(f.list())) == 0)
run("ext 1/2", lambda: ext(5, y^2 - 1/2))
run("ext 1/3", lambda: ext(2, y^2 + y/3 + 1))
run("ext 1/4", lambda: ext(3, y^2 + 1/4))
run("ext 2/7 deg 3", lambda: ext(2, y^3 + 2/7*y^2 + y/5 + 3))
run("ext not integral", lambda: ext(5, y^2 + 1/5))
run("ext 2y^2-1", lambda: ext(5, 2*y^2 - 1))
run("ext 3y^2+y+1/7", lambda: ext(2, 3*y^2 + y + 1/7))
run("ext 5y^2+y+1", lambda: ext(5, 5*y^2 + y + 1))
run("ext reducible", lambda: ext(5, y^2 - 1))
run("Zp ext", lambda: Zp(5, 4).extension(y^2 - 1/2, names='w'))
E = Qq(25, 4, modulus=y^2 - 1/2, names='w')
run("Qq 1/2", lambda: (E, E.gen().norm(), E.modulus(), E.integer_ring(), E.integer_ring().fraction_field() is E))
run("Qq 1/2 pickle", lambda: (lambda pickle: pickle.loads(pickle.dumps(E)) is E and pickle.loads(pickle.dumps(E.gen())) == E.gen())(__import__("pickle")))
run("Qq padic modulus", lambda: Qq(25, 4, modulus=PolynomialRing(Qp(5,4),'z')([-2,0,1]), names='w'))
for f in [y^2 - 1, y^2 - 5, y^2 + y + 5, y^2 + 1, 2*y^2 - 1, 5*y^2 + y + 1]:
    run("Qq %s" % f, lambda: Qq(25, 4, modulus=f, names='w'))
    run("Zq %s" % f, lambda: Zq(25, 4, modulus=f, names='w'))
run("Qq reducible quartic", lambda: Qq(16, 4, modulus=(y^2+y+1)^2, names='w'))
p = next_prime(10^11)
run("large p", lambda: (Qq(p, 3), Zq(p, 2)))
run("not a prime power", lambda: Qq(p*next_prime(p), 3, names='c'))
run("q 12", lambda: Qq(12, 3, names='c'))
run("q 1", lambda: Qq(1, 3, names='c'))
run("q 0", lambda: Qq(0, 3, names='c'))
def big():
    E = Qp(p, 4).extension(y^2 + 4, names='w'); w = E.gen()
    return (E, w^-1, w.frobenius(), w.norm(), E.teichmuller(w + p), (w+3).residue(), E.residue_field())
run("large p extension", big)
run("large p terse", lambda: (lambda K: (K, K.gen()^3, K.modulus(), (K.gen()*p^-2+1).trace()))(Qq(p^2, 3, names='c', modulus=y^2 + 4, print_mode='terse')))
run("large p cubic", lambda: Qq(p^3, 3, modulus=y^3 + y^2 - 4*y + 1, names='c').gen().frobenius())
def q40():
    f = y^40 + 2*y^23 + y^19 + 2*y^17 + y^16 + y^15 + 2*y^13 + 2*y^11 + y^10 + y^8 + 2*y^7 + 2*y^6 + y^5 + y^4 + 2*y^3 + y^2 + 2
    K = Qq(3^40, 3, modulus=f, names='c'); c = K.gen()
    return (K, c.norm(), c.trace(), (c+1)*(c+1)^-1 == 1, c.frobenius().residue() == c.residue()^3, K.teichmuller(c)^(3^40) == K.teichmuller(c), c^41)
run("3^40", q40)
def names():
    A = Qp(5,4).extension(y^2 - 2, names='w'); a = repr(A)
    B = Qp(5,4).extension(x^2 - 2, names='w')
    return (a, B is A, A == B, repr(A), repr(B), A.modulus(), B.modulus(), A is Qp(5,4).extension(y^2 - 2, names='w'))
run("variable", names)
run("variable Zq", lambda: (Zq(25, 4, modulus=y^2 - 2, names='w'), Zq(25, 4, modulus=x^2 - 2, names='w'), Zq(25, 4, modulus=y^2 - 2, names='w').fraction_field()))
