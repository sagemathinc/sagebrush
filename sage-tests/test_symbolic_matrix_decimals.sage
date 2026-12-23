# Decimals in symbolic matrices and vectors: elimination and eigenvalues are exact, the entries stay decimals.
# Sage 10.10's answers; the skipped ones print differently (6 for 6.00000000000000), or aren't available.
skip = set('''a charpoly
a row_space
a column_space
a jordan_form
a adjugate
a image
a norm
a fcp
b charpoly
b row_space
b column_space
b jordan_form
b adjugate
b image
b norm
b fcp
c charpoly
c row_space
c column_space
c image
c norm
c fcp
d inverse
d charpoly
d eigenvalues
d eigenvectors_right
d eigenvectors_left
d eigenmatrix_right
d row_space
d column_space
d jordan_form
d adjugate
d image
d norm
d fcp
d ~
d ^-1
e charpoly
e row_space
e column_space
e jordan_form
e image
e norm
e fcp
f charpoly
f row_space
f column_space
f jordan_form
f adjugate
f image
f norm
f fcp
g inverse
g charpoly
g row_space
g column_space
g jordan_form
g adjugate
g image
g minpoly
g norm
g fcp
g ~
g ^-1
g solve
g qf
h inverse
h charpoly
h eigenvalues
h eigenvectors_right
h eigenvectors_left
h eigenmatrix_right
h row_space
h column_space
h jordan_form
h adjugate
h image
h minpoly
h norm
h fcp
h ~
h ^-1
h solve
h qf
i charpoly
i eigenvalues
i eigenvectors_right
i eigenvectors_left
i eigenmatrix_right
i row_space
i column_space
i jordan_form
i adjugate
i image
i minpoly
i norm
i fcp
k charpoly
k row_space
k column_space
k right_kernel
k left_kernel
k adjugate
k image
k norm
k fcp
k solve
4
4d
4r
sq2
np3
q'''.split('\n'))
x=var('x')
import numpy as np
Ms=[('a',[[2.0,1],[1,3]]),('b',[[0.5,1],[2,3]]),('c',[[0.5]]),('d',[[0.5,0,0],[0,2,0],[0,0,3]]),('e',[[0,1],[-1.0,0]]),('f',[[0.5,1.5],[2.25,3]]),('g',[[0.5,x],[1,2]]),('h',[[0.5*x,1],[2,3]]),('i',[[0.5*I,1],[2,3]]),('k',[[0.5,1],[1,2]])]
def show(l,f):
    if l in skip: return
    try: print(l,'|',f())
    except Exception as e: print(l,'|',type(e).__name__)
for n,r in Ms:
    M=matrix(SR,r)
    show(n,lambda:M); show(n+' x2',lambda:(2*M,M*0.5,M+M,M*M,M/2,M^2))
    show(n+' det',lambda:(M.det(),M.trace(),M.rank()))
    for nm in 'inverse charpoly eigenvalues eigenvectors_right eigenvectors_left eigenmatrix_right row_space column_space right_kernel left_kernel rref echelon_form jordan_form transpose adjugate is_invertible nullity image minpoly norm is_symmetric is_singular fcp'.split():
        show(n+' '+nm,lambda:getattr(M,nm)())
    show(n+' ~',lambda:~M); show(n+' ^-1',lambda:M^-1); show(n+' solve',lambda:M.solve_right(vector(SR,range(M.nrows())))); show(n+' \\',lambda:M.change_ring(QQ)); show(n+' qf',lambda:M.change_ring(QuadraticField(2))); show(n+' rr',lambda:M.change_ring(RDF)); show(n+' LU',lambda:M.LU()); show(n+' ==',lambda:M==matrix(SR,r))
M=matrix(SR,4,4,[0.1*i*i+1/(i+1) for i in range(16)])
show('4',lambda:M.inverse()); show('4d',lambda:(M*M.inverse()-1).apply_map(abs).norm() if 0 else max(abs(t) for t in (M*M.inverse()-1).list())<1e-9); show('4r',lambda:(M.rank(),M.det()))
show('norm',lambda:vector(SR,[0.5+I,x]).norm()); show('norm2',lambda:vector(SR,[0.5,x]).norm()); show('norm3',lambda:vector(SR,[0.5,1.1]).norm()); show('sq',lambda:sqrt(x^2+1.25)); show('sq2',lambda:sqrt(x^2+1.21000000000000019))
show('np',lambda:vector(SR,np.array([0.5,2]))); show('np2',lambda:vector(SR,[1,x])*float(0.5)); show('np3',lambda:np.float64(0.5)*vector(SR,[1,x])); show('np4',lambda:vector(SR,[1,x])*np.float64(0.5))
show('q',lambda:(QQ(1e-20),QQ(SR(1e-20)),QQ(RR(1e-20)),QQ(SR(RDF(1e-20))),QQ(SR(0.1)),QQ(SR(1/3.0))))
T.<t>=QQ[]; show('t',lambda:vector(T,[t,1]).change_ring(QQ)); show('t2',lambda:vector(QQ,[t,1])); show('t3',lambda:matrix(QQ,[[t]])); show('t4',lambda:vector(QQ,[T(2),1])); show('t5',lambda:matrix(ZZ,[[T(2)]]))
