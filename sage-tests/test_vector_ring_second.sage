# Sage 10.10. The second argument is the ring, even when it is iterable.
def show(v):
    print(v, v.parent())

for R in (QQ, ZZ, RR, GF(5), RDF, QQ['x'], CC, SR):
    show(vector([1, 2], R))
show(vector([], QQ))
show(vector((1, 2), QQ))
show(vector(vector([1, 2]), QQ))
show(vector([1, 2], QQ, 2))
print(vector({0: 1, 3: 2}, QQ))
print(vector([1, 2], QQ, sparse=True))
print(vector([QQ(1), 2], ZZ).base_ring())
print(vector([1, 2], QQ) == vector(QQ, [1, 2]))
for entries, R in (([1/2, 2], ZZ), (2, QQ)):
    try:
        print(vector(entries, R))
    except TypeError as e:
        print(type(e).__name__, e)

F = GF(3)
O = QuadraticField(2, 'a').ring_of_integers()
K = QuadraticField(2, 'b')
S.<x,y> = QQ[]
W = S.quotient([x^2, y^2])
G = GroupAlgebra(SymmetricGroup(3), F)
P5 = Qp(5)
PP = P5['t']
Z6 = Zmod(6)
FF = FractionField(QQ['z'])
LS = LaurentSeriesRing(QQ, 'q')
PS = PowerSeriesRing(QQ, 'q')

def show_parent(v):
    print(v, str(v.parent())[:110].rstrip())

show(vector(MatrixSpace(F, 1), F))
show(vector(G, F))
for n in (4, 2):
    show(vector({1: 3}, QQ, n))
for n in (3, 1, 2):
    show(vector([1, 2], QQ, n))
show(vector({0: 1}, GF(5), 3))
for R in (O, MatrixSpace(QQ, 1), G, W, PP, K, Z6, FF, LS, PS, QQbar, AA):
    show_parent(vector([1, 2], R))

for R in (GF(5), GF(1000000007), QQ, ZZ, RR, SR, QQ['x'], Z6, MatrixSpace(F, 1),
          O, K, S, W, G, P5, PP, FF, LS, PS, QQbar, AA, RDF, CC):
    try:
        print(vector(R))
    except TypeError as e:
        print(type(e).__name__)

for args in ((QQ, ZZ), (GF(5), QQ), (QQ, 2, ZZ), (QQ^2, QQ), (Primes(),)):
    try:
        print(vector(*args))
    except (TypeError, NotImplementedError):
        print("refused")
for args in ((Partitions(3),), ([1, 2], 5), (SymmetricGroup(3), QQ)):
    try:
        print(vector(*args))
    except TypeError as e:
        print(type(e).__name__)
show(vector(QQ, GF(5)))
show(vector(GF(5), GF(5)))
for make in (lambda: vector(2, QQ), lambda: vector(2)):
    try:
        print(make())
    except TypeError as e:
        print(type(e).__name__, e)
show(vector(QQ, 2))

for other in (Primes(), Partitions(), Partitions(3), [3, 4], (3, 4), int, None,
              QQ^2, SymmetricGroup(3)):
    show(vector([1, 2], other))
show(vector(range(3), QQ))
show(vector((n for n in range(3)), QQ))
show(vector([1, 2], QQ, sparse=False))
show_parent(vector([1/2, x], S))
