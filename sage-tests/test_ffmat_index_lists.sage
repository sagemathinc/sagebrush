# Rows and columns of a matrix picked by lists, and immutable matrices as dictionary keys (Sage 10.10).
def r(n,f):
    try: print(n,'@',str(f()).replace('\n','/'))
    except Exception as e: print(n,'@',type(e).__name__)
K=QuadraticField(2,'r'); r2=K.gen()
for nm,M in (('K',matrix([[r2,1,2],[3,r2,4]])),('K2',matrix(K,3,2,[1,r2,3,4,5,6])),('C',matrix([[CyclotomicField(5).gen(),1,2],[3,1,4]])),('G5',matrix(GF(5),2,3,[1,2,3,4,0,1])),('G2',matrix(GF(2),2,3,[1,1,0,1,0,1])),('G4',matrix(GF(4,'a'),2,3,[1,1,0,1,0,1]))):
    for i,o in enumerate((lambda:M[[1,0]],lambda:M[[0,1],[1,0]],lambda:M[[1],:],lambda:M[(1,0),1],lambda:M[:,[1,0]],lambda:M[[1,0],1],lambda:M[1,[0,1]],lambda:M[[]],lambda:M[[-1]],lambda:M[[5]],lambda:M[0:2,1:3],lambda:M[1],lambda:M[[0,0,1],::-1],lambda:M[:,[]],lambda:M[[1,0]].dimensions(),lambda:M[[0],[0]],lambda:M[0,0],lambda:M[[0],7],lambda:M[1,2,3],lambda:M[range(2)],lambda:M[(1,0)],lambda:M[(1,)],lambda:M[[1,0],:].base_ring())): r('%s.%d'%(nm,i),o)
    def im():
        A=copy(M); A.set_immutable(); B=copy(A); B.set_immutable(); return len({A,B}),{A:3}[B]
    r('i.'+nm,im)
from copy import deepcopy
A=matrix(K,[[1,r2],[0,1]]); A.set_immutable()
for i,o in enumerate((lambda:matrix(K,[[1,r2]],immutable=True),lambda:MatrixSpace(K,2).one(),lambda:MatrixSpace(K,2).zero(),lambda:matrix(A),lambda:deepcopy(A),lambda:A.change_ring(K),lambda:A^1,lambda:A^0)): r('k.%d'%i,lambda:{o():3}[o()])
