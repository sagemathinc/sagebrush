# vector(R, n), vector(R, {i: x}), block matrices over SR.
var('x,y'); M=matrix([[x,1],[2,y]]); N=matrix(SR,[[1,2],[3,4]]); P=matrix(QQ,[[1/2,1],[0,1]])
for w in ['block_matrix([[M,N]])','block_matrix([[M,P],[1,x]])','block_matrix([[P,x]])','block_matrix([[M,GF(5)(1)]])','matrix([[QuadraticField(5).gen(),x]])','vector(QQ,3)','vector(GF(5),3)','vector(QQ,{0:1,2:5})','vector(QQ,2,[1,2])','vector(QQ,2,[1])','vector(5)','vector(ZZ,-1)','vector(QQ,3,{5:1})','vector({0:1,1:1/2})','vector(3,[1,2,3])','vector(RR,2)','vector(QQ,2,7)','zero_vector(QQ,3)','zero_vector(3)','zero_vector(SR,2)','vector(SR,2.0)','vector(SR,2)','vector(range(3))','vector(QQ,x)', 'block_diagonal_matrix(M,P)']:
    try: r=eval(w); print(w,'->',str(r).replace(chr(10),';'), r.base_ring() if hasattr(r,'base_ring') else '')
    except Exception as e: print(w,'->',type(e).__name__)
