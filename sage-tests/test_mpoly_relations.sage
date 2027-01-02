# An equation of symbolic expressions as a polynomial in several variables, decimals over Z/n, variables of rings over SR,
# rational numbers in two fields, singular matrices over SR and vectors of decimals. Answers of Sage 10.10; those marked
# "by hand" follow from the definitions: an equation is its left side less its right side, and equal numbers are equal.
def show(n, f):
    try: print(n, '|', f())
    except Exception as e: print(n, '|', type(e).__name__)
x, y, z = var('x,y,z')
for B in (QQ, ZZ, GF(3), GF(5), Zmod(6), RR):
    R = B['x,y']
    for e in (x == 2, x == 2*y, x*y == y^2, x == x, x < 2, x != 2, z == 2): show('%s %s' % (B, e), lambda: R(e))
    show('%s in' % B, lambda: ((x == 2) in R, R(x == 2).parent() is R))
# by hand: bases with a variable or a root of their own, and the fractions
for R in (QQ['s']['x,y'], QuadraticField(2, 'b')['x,y'], GF(9, 'a')['x,y'], QQbar['x,y'], Frac(QQ['x,y'])):
    show('base', lambda: R(x == 2*y) == R('x') - 2*R('y')); show('base', lambda: R(x < 2)); show('base', lambda: R(x != 2))
show('ideal', lambda: list(QQ['x,y'].ideal(x == 2*y, x*y == 1).gens()))
# a decimal over Z/n: whole or refused
for n, B in ((4, Zmod(4)), (5, GF(5)), (6, Zmod(6)), (9, Zmod(9))):
    R = B['x,y']
    for e in (x == 1.2*y, x == 2.0*y, 1.2*y, 2.0*y, x == 0.5, (x + 0.5)^2, (x + 1.0)^2): show('%s %s' % (n, e), lambda: R(e))
# over SR the symbol y is a constant, not the variable y
S = SR['x,y']; X, Y = S.gens()
for i, f in enumerate((Y, X*Y, x*X^2 + Y, S(0))):
    for v in (x, y): show('SR %d %s' % (i, v), lambda: (f.subs({v: 2}), f.coefficient({v: 1})))
show('SR variable', lambda: ((X + 2*Y).subs({X: 3}), (X + 2*Y).subs({Y: 3}), (X + 2*Y).coefficient({Y: 1})))
# a rational element of a field without a map to the other side is the number it is; hashes agree
t = QQ['x'].gen(); r = RR['x'].gen(); K = QuadraticField(7, 's'); V = K.extension(polygen(K)^2 - 11, 'v'); v = V.gen(); c = NumberField(t^3 - 2, 'c')
for l, B in (('QQ', QQ), ('ZZ', ZZ), ('K', K), ('V', V), ('GF(7)', GF(7))):
    u = B['x'].gen(); g = u/(u + 1); h = (u + 1)/(u + 1)
    print(l, [h == V(1), V(1) == h, h != V(1), g == V(1), V(1) == g, h == v, v == h, (h - h) == V(0), V(0) == h - h])
show('RR', lambda: (r/r == c(1), c(1) == r/r, r/r != c(1), r/r == c(2), r/r == c.gen()))
q = QQ['x'].quotient(t^2 + 1, 't').gen(); a = q + AA(0)
show('quotient', lambda: (a - a == CC(0), CC(0) == a - a, a == CC(1), a*a == CC(-1)))
# by hand
k = QuadraticField(2, 'k')['x']
show('quotient', lambda: (q - q == CC(0), CC(0) == q - q, q - q != CC(0), q == CC(I), q*q == CC(-1)))
show('quotient', lambda: (q*q == k(-1), k(-1) == q*q, q*q != k(-1), q*q == k(1), q == k.gen()))
show('hash', lambda: (len({(t + 1)/(t + 1), V(1), c(1), 1}), len({q*q + 4, k(3), CC(3), 3})))
# whether a matrix over SR is singular is True or False
for m in ([[2.0, 1], [1, 3]], [[0.5, 1], [1, 2]], [[1, 2], [2, 4]], [[x, 1], [1, x]], [[x, 1], [x, 1]], [[pi, 1], [1, pi]]):
    show('singular', lambda: (matrix(SR, m).is_singular(), matrix(SR, m).is_invertible()))
# the decimals of a vector
for w in (vector(ZZ, [1, 2]), vector(QQ, [1/2, 2])):
    show('n', lambda: (w.n(), w.n().parent())); show('n', lambda: (w.n(30), w.n(30).parent())); show('n', lambda: w.n(digits=5))
show('n', lambda: (2*vector([pi, 1]).n(), vector([1/3, I]).n().base_ring()))
# a polynomial given as the entries is one number times the identity, over every base (by hand: [f 0], [0 f])
for l, B in (('QQ', QQ), ('K', K), ('V', V), ('Cyc', CyclotomicField(5)), ('RR', RR), ('CC', CC), ('RDF', RDF), ('GF(5)', GF(5)), ('AA', AA)):
    R = B['x']; u = R.gen()
    for f in (u, u^2 + 1): show(l, lambda: [M.list() == [f, 0, 0, f] for M in (matrix(R, 2, f), matrix(2, f), matrix(R, 2, 2, f))] + [matrix(R, 1, f).list() == [f]])
    show(l, lambda: (matrix(R, 1, u + 1).dimensions(), matrix([u, u + 1]).dimensions()))
# the key of a dictionary may be the generator of an equal variable
show('subs', lambda: [(B['t'].gen()^2 + 1).subs({C['t'].gen(): 2}) for B in (QQ, AA, RDF, QuadraticField(2, 'b')) for C in (ZZ, QQ)])
