# Vectors that remember their ring (polynomials, fractions, intervals) beside vectors, matrices and scalars over
# another ring: the answer is over the ring where the two meet.
R.<t> = QQ[]; Z = ZZ['t']; F5 = GF(5); T5 = F5['t']; w = T5.gen(); S.<u, v> = QQ[]; K.<a> = QuadraticField(5); Fr = Frac(R)
def show(f):
    try:
        r = f()
    except (TypeError, ArithmeticError, ValueError, KeyError) as e:
        print(type(e).__name__)
    else:
        print(r, '|', r.base_ring() if hasattr(r, 'base_ring') else r.parent() if hasattr(r, 'parent') else '')
def rings(*rs):
    print([str(r.base_ring()) for r in rs])

# sums and differences where one side alone is over polynomials
show(lambda: vector(QQ, [1/2, 3]) + vector(Z, [1, 2]))
show(lambda: vector(Z, [1, 2]) - vector(QQ, [1/2, 3]))
show(lambda: vector(F5, [1, 2]) + vector(T5, [1, 4]))
show(lambda: vector(F5, [1, 2]) + vector(Z, [6, 7]))
show(lambda: vector(SR, [x, 2]) + vector(R, [t, 2]))
show(lambda: vector(K, [a, 1]) + vector(R, [t, 2]))
show(lambda: vector(S, [u, 1]) + vector(ZZ, [1, 2]))
show(lambda: vector(R, [1, 2]) + vector(Fr, [1/t, 2]))
show(lambda: vector(QQ, [1/2, 3]) + vector(T5, [w, 2]))
show(lambda: vector(SR, [x, 2]) + vector(T5, [w, 2]))
show(lambda: vector(R, [t, 1]) + vector(R, [t, 1, 2]))
rings(-vector(R, [1, 2]), vector(R, [1, 2]) - vector(R, [1, 2]), vector(Z, [1, 2]) + vector(ZZ, [1, 2]))

# equality
print(vector(F5, [1, 2]) == vector(T5, [1, 2]), vector(T5, [1, 2]) == vector(F5, [1, 2]), vector(F5, [1, 2]) == vector(Z, [6, 7]))
print(vector(R, [1, 2]) == vector(F5, [1, 2]), vector(R, [t, 2]) == vector(Z, [Z.gen(), 2]), vector(R, [1, 2]) == vector(RIF, [1, 2]))
print(vector(R, [t, 2]) != vector(QQ, [1, 2]), vector(S, [1, 2]) == vector([1, 2]), vector(R, [1, 2]) == vector([1, 2, 3]))

print(vector(ZZ['u,v'], [1, 2]) == vector(T5, [1, 2]), vector(S, [1, 2]) == vector(R, [1, 2]), vector(RIF, [1, 2]) == vector(F5, [1, 2]))
show(lambda: vector(S, [1, 2]) + vector(R, [1, 2]))

# products
show(lambda: vector(R, [t, 2]) * vector(QQ, [1/2, 3]))
show(lambda: vector(T5, [w, 2]).dot_product(vector(F5, [3, 4])))
show(lambda: vector(Z, [1, 0, 0]).cross_product(vector(QQ, [0, 1/2, 0])))
show(lambda: vector(F5, [1, 2]).pairwise_product(vector(T5, [w, 4])))
show(lambda: vector(F5, [1, 2]).outer_product(vector(T5, [w, 4])))
show(lambda: vector(Z, [Z.gen(), 2]).pairwise_product(vector(QQ, [1/2, 3])))
show(lambda: matrix(F5, [[1, 1], [1, 2]]) * vector(T5, [w, 2]))
show(lambda: vector(Z, [Z.gen(), 2]) * matrix(QQ, 2, 2, 1/2))
show(lambda: matrix(AA, 2, 2, 1) * vector(S, [u, v + 1]))
show(lambda: matrix(F5, [[1, 1], [1, 2]]).solve_right(vector(T5, [1, 2])))

# scalars
show(lambda: vector(T5, [w, 2]) * Z.gen())
show(lambda: vector(Z, [Z.gen(), 2]) / 2)
show(lambda: vector(Z, [Z.gen(), 2]) / Z.gen())
show(lambda: vector(Fr, [1/t, 2]) / t)
show(lambda: vector(R, [t, 2]) * x)
show(lambda: AA(1) * vector(S, [u, v + 1]))
show(lambda: vector(R, [t, 2]) / CC(2))
show(lambda: vector(T5, [w, 2]) * (1/2))
show(lambda: vector(R, [t, 2]) / 0)

# intervals
show(lambda: vector(RIF, [1, 3]) + vector(QQ, [1/2, 3]))
show(lambda: RIF(1/3) * vector([1, 2]))
show(lambda: vector(RIF, [1/3, 2]) / 3)
show(lambda: vector(K, [a, 1]) * RIF(2))
show(lambda: vector(K, [a, 1]) + vector(RIF, [1, 3]))
show(lambda: vector(AA, [1, 3]) * RIF(2))
show(lambda: vector(F5, [1, 3]) * RIF(2))
show(lambda: vector(RR, [1, 3]).pairwise_product(vector(RIF, [1, 3])))

# the images' ring
show(lambda: vector(R, [t, 2]).apply_map(lambda p: p(1)))
show(lambda: vector(QQ, [1/2, 3]).apply_map(lambda c: 2*c))
show(lambda: vector(T5, [w, 2]).apply_map(lambda p: p(1)))

# polynomials and fractions with symbolic coefficients: an expression is a constant beside them
y = var('y'); M = SR['p,q']; T = SR['s']
for A, g in ((M, M.gen(0)), (T, T.gen()), (Frac(M), 1/Frac(M)(M.gen(0))), (Frac(T), 1/Frac(T)(T.gen()))):
    c = vector(A, [g, 2]); b = vector(SR, [y, 2])
    for f in (lambda: c + b, lambda: b - c, lambda: c*y, lambda: c/y, lambda: g*b, lambda: b/g, lambda: b.pairwise_product(c)):
        show(f)
    print(c*b, '|', vector(A, [1, 2]) == vector(SR, [1, 2]), '|', vector([y, g]))

# documented differences
show(lambda: vector(T5, [1, 2]) / 2)
show(lambda: vector(K, [a, 1]).pairwise_product(vector(Fr, [1/t, 2])))
show(lambda: vector(RR, [1, 3]) + vector(RIF, [1, 3]))
show(lambda: vector(R, [t, 2]) + vector(RIF, [1, 3]))
show(lambda: vector(R, [t, 2]) * vector(RIF, [1, 3]))
show(lambda: vector(T5, [w, 2*w]) / vector(F5, [1, 2]))
show(lambda: vector([x, 2*x]) / vector([1, 2]))
show(lambda: vector([x, 2*x]) / vector([x, 2*x]))
show(lambda: vector(GF(25, 'c'), [1, 2]) / ZZ['u,v'].gen(0))
show(lambda: vector(SR['s'], [1, 2]) + vector(RR['t'], [RR['t'].gen(), 1]))
show(lambda: vector(R, [t, 2]).row())
show(lambda: vector(S, [u, 2])(t=3))
show(lambda: vector(GF(25, 'c'), [1, 2]) / ZZ['u,v'](1))
print(max(vector(SR['s'], [T.gen(), 2*T.gen(), x*T.gen()])), T.gen() < 2*T.gen())
show(lambda: vector(SR, [T.gen(), 1]))
show(lambda: vector(QQ['u,v'], [t, 1]))
show(lambda: vector(Z, [R['z'].gen(), 1]))
