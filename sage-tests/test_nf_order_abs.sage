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
show(lambda: (w.abs(prec=53), w.abs(i=0), w.abs(80, 1).parent()))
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
show(lambda: A.maximal_order()(a).n(80))
show(lambda: A.maximal_order()(0).n(80))
B = NumberField(x^3-2, 'b')
b = B.gen()
show(lambda: (abs(1-b), (1-b).abs(), (1-b).abs(80, 1)))
show(lambda: B.maximal_order()(-3).n(80))

H = QuadraticField(-5, 'h')
h = H.gen()
show(lambda: (abs(h), abs(1-h), abs(H(0)).parent(), h.abs().parent()))
show(lambda: (H.maximal_order()(1-h).abs(80), (1-h).abs(i=0)))
J = NumberField(x^2+5, 'j')
j = J.gen()
P = J.maximal_order()
show(lambda: abs(j).parent())
show(lambda: abs(1-j))
show(lambda: (abs(P(j)).parent(), abs(P(1-j)), abs(P(1-j)).parent()))
show(lambda: P(j).n(80))
show(lambda: abs(NumberField(x^2+4, 'f')(2)))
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
