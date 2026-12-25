# A fraction over QQ['x']['y'] or Frac(QQ['x'])['y'] beside polynomials and fractions of QQ['x,y'] and ZZ['x,y']:
# both orders and all four operations.
def show(a, b, printed=True):
    if printed:  # (else Sage prints it over QQ['x,y'], here over QQ['x']['y'])
        print(a, "|", b, "|", a + b, "|", a - b, "|", b - a, "|", a * b, "|", a / b, "|", b / a)
    assert a + b == b + a and a * b == b * a and (a + b) - b == a and (a - b) + b == a
    assert (a * b) / b == a and (a / b) * b == a and (b / a) * a == b and a - b == -(b - a)

r = QQ['x']['y'].gen()
w = Frac(QQ['x'])['y'].gen()
z = ZZ['x']['y'].gen()
u, v = QQ['x,y'].gens()
print(u + 1/r, u/(1/r), (w + 1)/w + v, 1/u + 1/w, 1/w + u, (r + 1)/r + v)
for g in (r, w, z):
    for f in (1/g, (g + 1)/g):
        for R in (QQ['x,y'], ZZ['x,y']):
            d = R.gens_dict()
            show(f, d['x'], f.numerator() == 1 or g is w)
            show(f, d['y'])
for f in (1/w, (w + 1)/w):
    show(f, 1/u)
    show(f, (u + 1)/u)

# no common parent
try:
    print(1/r + QQ['s,t'].gen(0))
except TypeError:
    print("TypeError")

# over SR: x of SR['y,x'] beside a fraction of Frac(SR['x'])['w']
k = Frac(SR['x'])['w'].gen()
s = SR['y,x'].gen(1)
print(1/k + s, s + 1/k, 1/k - s, s - 1/k, s*(1/k), (1/k)*s, (1/k)/(1/s), s/(1/k))
print((1/k + s) - s == 1/k, (1/k)*s == s*(1/k), (1/k)/s*s == 1/k)
