# vector(R, n), vector(R, {i: x}), block matrices over SR.
var('x,y'); M=matrix([[x,1],[2,y]]); N=matrix(SR,[[1,2],[3,4]]); P=matrix(QQ,[[1/2,1],[0,1]])
for w in ['block_matrix([[M,N]])','block_matrix([[M,P],[1,x]])','block_matrix([[P,x]])','block_matrix([[M,GF(5)(1)]])','matrix([[QuadraticField(5).gen(),x]])','vector(QQ,3)','vector(GF(5),3)','vector(QQ,{0:1,2:5})','vector(QQ,2,[1,2])','vector(QQ,2,[1])','vector(5)','vector(ZZ,-1)','vector(QQ,3,{5:1})','vector({0:1,1:1/2})','vector(3,[1,2,3])','vector(RR,2)','vector(QQ,2,7)','zero_vector(QQ,3)','zero_vector(3)','zero_vector(SR,2)','vector(SR,2.0)','vector(SR,2)','vector(range(3))','vector(QQ,x)', 'block_diagonal_matrix(M,P)']:
    try: r=eval(w); print(w,'->',str(r).replace(chr(10),';'), r.base_ring() if hasattr(r,'base_ring') else '')
    except Exception as e: print(w,'->',type(e).__name__)

# sums that start at 0, the space SR^n
var('x')
for v in (vector([1, 2]), vector(QQ, [1, 2]), vector(SR, [1, x]), vector(GF(5), [1, 2]), vector(RR, [1, 2]), vector(QuadraticField(2), [1, 2])):
    for f in (lambda: v + 0, lambda: 0 + v, lambda: v - 0, lambda: 0 - v, lambda: sum([v, v, v])):
        w = f(); same = w.parent() == v.parent(); w[0] = 3; print(w, same, v)
    try:
        print(v + 1)
    except TypeError:
        print('TypeError')
V = SR^2; print(V, V == vector([x, 1]).parent(), V == SR^3, VectorSpace(SR, 2) == V, hash(V) == hash(SR^2), V.dimension(), V.zero(), V([x, 1]), vector([1, 2*x]) in V, vector([1, 2, x]) in V)
print(matrix([[x, 1]]).parent() == matrix(SR, [[1, 1]]).parent(), zero_vector(SR, 2).parent() == V)
