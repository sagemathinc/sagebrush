# The ring where vectors and matrices of number-field elements, elements of
# orders and towers, and polynomials meet: ==, sums, products, base_extend.
R.<x> = QQ[]
K.<a> = NumberField(x^2 + 5); O = K.maximal_order()
T.<p,q> = NumberField([x^2 - 2, x^2 - 3])
W = NumberField([x^2 - 2, x^2 - 3, x^2 - 5], 'w1,w2,w3')
P.<y> = GF(5)[]
FR = R.fraction_field()
s = SR.var('s')
def show(f):
    try:
        print(f())
    except (TypeError, ValueError) as e:
        print(type(e).__name__)
v = vector([a, 1])
print(v == vector([O(a), O(1)]), v*vector([O(a), O(1)]), v == vector([p, q]), v == vector([sqrt(2), 1]))
print(v*vector([x, 1]), (v*vector([x, 1])).parent() is K['x'], v == vector([x, 1]))
M = matrix([[a, 1/2], [2, O(a)]])
print(M, M.base_ring() is K)
print(M + matrix(K, [[a, 1], [2, 3]]), M == v, M == None, M == x, M == [a, 1], M == M)
print(matrix([[a, 1], [2, 3]]) == matrix([[p, 1], [2, q]]), matrix([[a, 1], [0, 1]]) == sqrt(2), matrix([[a, 1], [0, 1]]) == I)
print(vector([x, 1/2]) == vector(P, [y, 2]), vector([x, 1/2]) == vector(FR, [1/x, x]), vector(SR, [s, 1]) == vector(FR, [1/x, x]))
print(vector(FR, [1, 2]) == vector(SR, [1, 2]), vector(RR, [1, 0]) == vector(FR, [1, 0]), vector(R, [1, 0]) == vector(CDF, [1, 0]))
u = vector(SR, [s, 1]) + vector(R, [x, 1]); print(u, u.base_ring())
u = vector(R, [x, 1]) - vector(SR, [s, 1]); print(u.base_ring())
u = matrix(SR, [[s, 2], [3, 4]])*vector(R, [x, 1]); print(u, u.base_ring())
show(lambda: matrix(GF(5), [[1, 2], [3, 4]]).base_extend(QQ))
show(lambda: matrix(QQ, [[1/2, 2], [3, 4]]).base_extend(GF(5)))
show(lambda: matrix(ZZ, [[1, 2], [3, 4]]).base_extend(GF(5)))
show(lambda: matrix(QQ, [[1, 2], [3, 4]]).base_extend(K).base_ring() is K)
show(lambda: vector(GF(9, 'w')['u'], [1, 2])/[1, 2])
print(T(4) in ZZ, W(4) in ZZ, T(1/2) in ZZ, T(1/2) in QQ, p in QQ, W.gen(0)^2 in ZZ, W.gen(0) in QQ)
show(lambda: T.extension(x^2 - 5, 'p'))
