# a vector over a quotient ring in one variable beside QQ['X,Y'] and the like: constants don't make the two rings meet
def t(f):
    try: return str(f())
    except TypeError: return 'TypeError'
P = QQ['x']; G = GF(5)['x']; Z = ZZ['x']
for R in (P.quotient(P.gen()^2 - 1), G.quotient(G.gen()^2 - 2), Z.quotient(Z.gen()^2 + 1)):
    for S in (QQ['X,Y'], ZZ['X,Y'], GF(7)['X,Y'], RR['X,Y'], SR['X,Y'], QQ['X,Y'].fraction_field()):
        v, w = vector(R, [1, 1]), vector(S, [1, 1])
        print(t(lambda: v == w), t(lambda: w == v), t(lambda: v + w), t(lambda: w - v), t(lambda: v*w), t(lambda: S(2)*v), t(lambda: v*S(2)), t(lambda: w*R(2)), t(lambda: R(2)*w))
# a constant beside a polynomial over the quotient ring, and beside one over a number field
U = P.quotient(P.gen()^2 + 2, 'i'); V = U['w']; K = QuadraticField(2, 'k')
print(U(2) == V(2), V(2) == U(2), U(2) == V(3), U(2) != V(2), U(3) == K['x'](3), K['x'](3) == U(3), U(3) == K['x'](2))
