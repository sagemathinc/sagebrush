# Absolute values at the chosen embedding and at numbered embeddings.
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

x = polygen(QQ)
K = QuadraticField(2, 'r')
r = K.gen()
O = K.maximal_order()
w = O(r)
show(lambda: (w.abs(), w.abs()^2 == 2, w.abs().parent() == O))
show(lambda: (abs(O(1-r)), abs(O(1-r)).parent() == O))
show(lambda: (abs(O(0)), abs(O(-3)), abs(O(-3)).parent() == O))
show(lambda: (w.abs(prec=100), w.abs(i=0), w.abs(80, 1).parent()))
show(lambda: (O(1-r).abs(80), O(1-r).abs(i=0), O(1-r).abs(prec=80, i=1)))
show(lambda: w.abs(prec=0))
show(lambda: w.abs(i=2))
show(lambda: w.abs(i=-3))

# Tiny differences of large coordinates have opposite signs.
u = (1-r)^101
show(lambda: (abs(u) == -u, (-u).abs() == -u, abs(O(u)) == -O(u)))
L = QuadraticField(2, 's', embedding=-1.4)
s = L.gen()
show(lambda: (abs(s), (1-s).abs(), (1-s).abs(80), (1-s).abs(80, -1)))

C = NumberField(x^3-3, 'c', embedding=1.44)
c = C.gen()
v = C.maximal_order()(c)
show(lambda: (abs(v), abs(v)^3 == 3, abs(v).parent() == v.parent()))
show(lambda: (abs(1-c), (1-c).abs(), (1-c).abs(80), (1-c).abs(80, 1)))
show(lambda: (abs(v-1), (v-1).abs(), (v-1).abs(80, 1)))
small = (c-1)^161
show(lambda: (abs(-small) == small, (-small).abs() == small))
D = NumberField(x^12-x-1, 'd', embedding=1.05)
d = D.gen()
show(lambda: abs(d^11-d^3+3*d-7))
show(lambda: (1-d).abs() == d-1)

A = NumberField(x^2-2, 'a')
a = A.gen()
show(lambda: (abs(1-a), (1-a).abs(), (1-a).abs(i=1)))
show(lambda: a.n(80))
B = NumberField(x^3-2, 'b')
b = B.gen()
show(lambda: (abs(1-b), (1-b).abs(), (1-b).abs(80, 1)))

H = QuadraticField(-5, 'h')
h = H.gen()
show(lambda: (abs(h), abs(1-h), abs(H(0)).parent(), h.abs().parent()))
show(lambda: (H.maximal_order()(1-h).abs(80), (1-h).abs(i=0)))
J = NumberField(x^2+5, 'j')
j = J.gen()
P = J.maximal_order()
show(lambda: abs(j).parent())
show(lambda: (abs(P(j)).parent(), abs(P(1-j)), abs(P(1-j)).parent()))
show(lambda: abs(QuadraticField(-1).gen()).parent())
show(lambda: abs(QuadraticField(-20).gen()))

Z = CyclotomicField(5)
z = Z.gen()
show(lambda: (abs(z), (1-z).abs(), (1-z).abs(80, 1)))
show(lambda: Z.maximal_order()(1-z).abs(prec=80, i=0))

# A rational real part at a purely imaginary root in degree twelve.
M = NumberField(x^12-2, 'm', embedding=CC(0,1))
m = M.gen()
show(lambda: abs(m^11-m^3+3*m-7))
show(lambda: abs(m^2+m-1))
# values at 100 bits, and the others to a few units of the last place
def close(v, p, e):
    return abs(RealField(200)(v) - e) <= 6*RealField(200)(2)^-p*max(e, 1)*8
def digits(name, K, vs):
    for v in vs:
        a = K(v); e = a.abs(prec=200)
        print(name, v, a.abs(prec=100), [close(a.abs(prec=p), p, e) for p in (53, 64, 20)], close(a.abs(), 53, e), [a.abs(prec=p).parent() is RealField(p) for p in (53, 20)])
for n in (3, 4, 5, 7, 8, 12, 13, 21):
    K = CyclotomicField(n); d = K.degree()
    digits('cyclotomic %d' % n, K, [[1, 1] + [0]*(d - 2), [1, -1] + [0]*(d - 2), [2/7, 0] + [3]*(d - 2)])
x = polygen(QQ, 'x')
for n in (-5, -7, 2, 7): digits('quadratic %d' % n, QuadraticField(n), [[1, 1], [-7, 1], [1/107, 0], [1/3, 0], [0, 1], [0, 3]])
for f, e in ((x^3 - 2, 1.26), (x^3 - 2, CC(-1, 1)), (x^4 - 2, 1.19), (x^3 - 3*x + 1, 1.53)):
    K = NumberField(f, 'g', embedding=e); d = K.degree()
    digits(str((f, e)), K, [[-7, 1] + [0]*(d - 2), [3] + [1/3]*(d - 1), [-4, 3] + [0]*(d - 2)])
K.<g> = NumberField(x^3 - 3*x + 1, embedding=1.53); print(K.order(2*g)(1 + 2*g).abs(prec=1))
K.<r> = QuadraticField(2); print(K(1/3).abs(53) == RR(1/3), (r + 1).abs(5))
show(lambda: r.abs(prec=bytearray(b'53')))
# a norm held as Python's int
J.<j> = NumberField(x^2 + 7); print(abs(j), abs(2*j), abs(3*j), j.abs(i=0))
