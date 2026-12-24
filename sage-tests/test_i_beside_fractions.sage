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
