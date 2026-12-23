# Matrices whose entries are elements of a number field, and joins with them (review of #20374)
def p(*fs):
    for f in fs:
        try:
            r = f(); s = repr(r).replace("\n", " / ") + (" | " + str(r.base_ring())[:50] if hasattr(r, "base_ring") else "")
        except Exception as e:
            s = type(e).__name__
        print(s)

x = polygen(QQ, 'x'); y = var('y')
for K in (NumberField(x^3 - 2, 't'), QuadraticField(2, 's'), QuadraticField(-1, 'j'), CyclotomicField(5)):
    print(K); t = K.gen(); A = matrix(K, [[t, 1], [2, 1/2]]); u = matrix([[K(1), K(0)]]); v = matrix([[K(1)], [K(0)]])
    p(lambda: u, lambda: matrix([[t, 1]]), lambda: matrix([[K(1), 2]]), lambda: matrix([[K(1), 1/2]]), lambda: matrix(2, [K(1), K(2), K(3), K(4)]), lambda: matrix(1, 2, [K(0), K(0)]))
    p(lambda: A.stack(u), lambda: A.augment(v), lambda: u.stack(A), lambda: v.augment(A), lambda: u + u, lambda: u*A, lambda: A*v, lambda: v.transpose()*v)
    p(lambda: A.stack(matrix([[1, 2]])), lambda: A.stack(vector([K(1), K(2)])), lambda: A.augment(vector([1/2, 3])), lambda: matrix([[K(1), K(0)], [K(0), K(1)]]).inverse())
    p(lambda: u == matrix(QQ, [[1, 0]]), lambda: diagonal_matrix([K(1), K(2)]), lambda: column_matrix([[K(1), K(2)]]), lambda: vector([K(1), K(0)]))
    if K is not CyclotomicField(5):
        p(lambda: A.stack(matrix([[SR(1), SR(2)]])), lambda: A.stack(matrix([[y, 1]])), lambda: A.stack(vector(SR, [1, 2])))
L = NumberField(x^2 - 3, 'c'); K = NumberField(x^2 - 2, 's')
p(lambda: matrix(K, 1, [K.gen()]).stack(matrix(L, 1, [1])), lambda: matrix(K, 1, [K.gen()]).stack(matrix([[L(1)]])))
