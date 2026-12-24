# I, an element of Q(I), beside polynomials and fractions of polynomials (Sage 10.10).
def T(f):
    try:
        r = f(); return r, parent(r)
    except Exception as e:
        return type(e).__name__
x = QQ['x'].gen(); y = QQ['y'].gen(); z = ZZ['y'].gen(); w = GF(7)['y'].gen()
R.<u,v> = QQ[]
K.<i> = QuadraticField(-1); q = K['y'].gen()
L.<a> = NumberField(x^2 - 2); l = L['y'].gen()
# comparisons are True or False
for f in (1/y, y/y, 1/z, z/z, u/v, u/u, 1/w, w/w, 1/q, (i*q)/q, q/q, 1/l, y, z, q, q - q + i, y - y, y - y + 1):
    print(f, [(c == f, f == c, c != f, f != c) for c in (I, 1 + 2*I, I^2, I*0, 1 + 0*I)])
print(I in [1/y], I in [y/y], [1/y, I].index(I), [u/v, z, I, y].index(I), [y, z, 1/z].count(I), {I: 1}.get(1/y))
print(I^2 == -y/y, -(z/z) == I^2, I*I in [u/v, -(u/u)])
# arithmetic
for f in (1/y, 1/z, 1/q, q, u/v):
    for c in (I, 1 + 2*I, I^2, I*0):
        print(f, c, T(lambda: f + c), T(lambda: c - f), T(lambda: f*c), T(lambda: c/f))
        print(T(lambda: f/c), T(lambda: c + f), T(lambda: f - c), T(lambda: c*f))
for f in (1/w, 1/l):
    print(f, T(lambda: f + I), T(lambda: I*f), T(lambda: f - (1 + 2*I)))
# no order with a Python complex number
for b in (complex(1, 2), complex(1, 0)):
    print(T(lambda: i < b), T(lambda: b > i), T(lambda: I < b), T(lambda: a <= b), i == b, a != b)
# a leading minus sign of the numerator is in brackets over a number field and QQbar
for B in (K, L, QQ, AA, QQbar):
    s = B['y'].gen()
    print([n/d for n in (-1, -s, -s/2, s - 1, 2*s) for d in (s + 3, s^2)])
# over QQbar (and I^2 over AA)
S.<r,t> = QQbar[]
y = QQbar['y'].gen()
for f in (1/y, y/(y + 1), y, 1/r, r/t):
    for c in (I, 1 + 2*I, I^2, QQbar(I)):
        print(f, c, T(lambda: f + c), T(lambda: c + f), T(lambda: f*c), T(lambda: c*f))
        print(T(lambda: f - c), T(lambda: c - f), T(lambda: f/c), T(lambda: c/f), f == c, c == f)
print(sum([1/y, I]), sum([I, 1/y]), sum([1/r, I]), prod([I, 1/y, I]), I in [1/y, 1/r], I in [y/y*I, 1/y], I in [I*(r/r)])
f = 1/AA['y'].gen()
print(T(lambda: f + I^2), T(lambda: I^2*f))
# polynomials over the parent of I: its base ring is that field, and QuadraticField(-1, 'I') is another one, with maps both ways
G = parent(I); t = G['t'].gen(); Q = QuadraticField(-1, 'I'); q = Q['t'].gen(); c = (I*t)[1]; j = Q.gen()
print(G['t'].base_ring() == G, parent(t[1]) == G, (t + I).base_ring() == G, G == Q, Q == G, G['t'] == Q['t'], Q['t'].base_ring() == G)
print((t^2 + 1)(I), (t^2 + 1).subs(t=I), (t + I)(1 + I), (t + I)(t + 1), (I*t^2 + t)(I/2), (q^2 + 1)(I), (x^2 + 1)(I), (t^2 + 1)(j), (t + I)(q))
print(c == I, I == c, hash(c) == hash(I), {I: 1}.get(c), [c].index(I), c*I, c - I, c + sqrt(2), c + j, j*c, c == j, j in G, c in Q)
print(q + t, t*q, q == t, t - q, q + c, t + j, gcd(q^2 + 1, t - I), G['t'](q + 1), Q['t'](t + I), (t^2 + 1).factor(), (t^2 + 1).roots(), G['t']([I, 1]), G['t']([j, 1]))
print(T(lambda: (l^2 + 1)(I)), T(lambda: (GF(7)['y'].gen() + 1)(I)), (QQbar['y'].gen() + 1)(I))
