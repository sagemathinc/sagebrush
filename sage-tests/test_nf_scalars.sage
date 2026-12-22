# A number field element is one scalar, not a row of coordinates: in matrices,
# vectors, polynomials, comparisons and sets. Also elements of orders and towers.
def row(f):
    try:
        print(f())
    except (TypeError, ValueError) as e:
        print(type(e).__name__)
x = polygen(QQ, 'x')
K = NumberField(x^2 - 2, 'a'); a = K.gen()
C = CyclotomicField(5); z = C.gen()
print(matrix([a, a]), matrix([a]), matrix([a, 1]), matrix([z, z]))
print(matrix(K, 2, 2, [a, 1, 2, 3]))
print(matrix(2, 2, [a, 1, 2, 3]))
print(matrix(K, 2, 2, a))
print(matrix(2, 2, a))
print(MatrixSpace(K, 2, 2)([a, 1, 2, 3]))
print(MatrixSpace(K, 2, 2)(a))
print(column_matrix([[a, 1], [2, 3]]))
row(lambda: matrix(K, 2, 3, a))
row(lambda: matrix(K, 2, 2, [a, 1]))
print(vector([a, 1]), vector(a))
# Vectors whose entries are polynomials.
v = vector([x, 1])
print(v*x, x*v, v/x, v/(x + 1), v*(1/x), (v*x)/x)
print(v == vector([1, 2])*x, vector([1, 2])*x == v, v == v*1)
print(v + vector([1, 2])*x, vector([1, 2])*x - v, v*a)
# Elements of an order.
O = K.maximal_order(); o = O(a + 2)
row(lambda: O(1/2))
print(o*vector([1, 2]), vector([1, 2])*o, vector(QQ, [1, 2])/o)
print(o*matrix([[1, 2], [3, 4]]))
print(matrix(QQ, [[1, 2], [3, 4]]) + o)
print(x*o, o*x, o + x, x + o, o*K['y'].gen(), (x^2 + 1)(o))
print(o == 1.5, a == 1.5)
row(lambda: o/1.5)
row(lambda: o*1.5)
row(lambda: o < 1.5)
# No real place is chosen, so the side of the scalar matters.
L = NumberField(x^3 - 2, 'r'); r = L.gen(); q = L.maximal_order()(r + 2)
print(3 < q, 3 > q, 3 <= q, 3 >= q, q < 3, q > 3, 3/2 < q, 3/2 > q, 3 == q)
S = QuadraticField(2, 's'); u = S.maximal_order()(S.gen() + 2)
print(3 < u, 3 > u, 4 < u)
print(denominator(a/2), denominator(a), denominator(3/4), numerator(3/4), denominator(5), denominator(1/x))
# Units hash as the elements they equal.
e = NumberField(x^2 + 5, 'c').unit_group().gen()
print({e: 1}[e], len({e, e^3}), e in {e})
# Towers.
T = NumberField([x^2 - 3, x^2 - 2], 'b,c'); b, c = T.gens()
row(lambda: b*1.5)
row(lambda: b + RR(2))
print(vector(T.base_field(), [1, T.base_field().gen()])*b, b*vector(QQ, [1, 2]), b*x, b + 1/2)
