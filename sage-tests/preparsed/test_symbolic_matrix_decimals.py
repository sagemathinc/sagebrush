# Generated from ../test_symbolic_matrix_decimals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2p0 = RealNumber('2.0'); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_0p5 = RealNumber('0.5'); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_1p0 = RealNumber('1.0'); _sage_const_1p5 = RealNumber('1.5'); _sage_const_2p25 = RealNumber('2.25'); _sage_const_4 = Integer(4); _sage_const_0p1 = RealNumber('0.1'); _sage_const_16 = Integer(16); _sage_const_1en9 = RealNumber('1e-9'); _sage_const_1p1 = RealNumber('1.1'); _sage_const_1p25 = RealNumber('1.25'); _sage_const_1p21000000000000019 = RealNumber('1.21000000000000019'); _sage_const_1en20 = RealNumber('1e-20'); _sage_const_3p0 = RealNumber('3.0')# Decimals in symbolic matrices and vectors: elimination and eigenvalues are exact, the entries stay decimals.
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
Ms=[('a',[[_sage_const_2p0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_3 ]]),('b',[[_sage_const_0p5 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]),('c',[[_sage_const_0p5 ]]),('d',[[_sage_const_0p5 ,_sage_const_0 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_2 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_0 ,_sage_const_3 ]]),('e',[[_sage_const_0 ,_sage_const_1 ],[-_sage_const_1p0 ,_sage_const_0 ]]),('f',[[_sage_const_0p5 ,_sage_const_1p5 ],[_sage_const_2p25 ,_sage_const_3 ]]),('g',[[_sage_const_0p5 ,x],[_sage_const_1 ,_sage_const_2 ]]),('h',[[_sage_const_0p5 *x,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]),('i',[[_sage_const_0p5 *I,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]),('k',[[_sage_const_0p5 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]])]
def show(l,f):
    if l in skip: return
    try: print(l,'|',f())
    except Exception as e: print(l,'|',type(e).__name__)
for n,r in Ms:
    M=matrix(SR,r)
    show(n,lambda:M); show(n+' x2',lambda:(_sage_const_2 *M,M*_sage_const_0p5 ,M+M,M*M,M/_sage_const_2 ,M**_sage_const_2 ))
    show(n+' det',lambda:(M.det(),M.trace(),M.rank()))
    for nm in 'inverse charpoly eigenvalues eigenvectors_right eigenvectors_left eigenmatrix_right row_space column_space right_kernel left_kernel rref echelon_form jordan_form transpose adjugate is_invertible nullity image minpoly norm is_symmetric is_singular fcp'.split():
        show(n+' '+nm,lambda:getattr(M,nm)())
    show(n+' ~',lambda:~M); show(n+' ^-1',lambda:M**-_sage_const_1 ); show(n+' solve',lambda:M.solve_right(vector(SR,range(M.nrows())))); show(n+' \\',lambda:M.change_ring(QQ)); show(n+' qf',lambda:M.change_ring(QuadraticField(_sage_const_2 ))); show(n+' rr',lambda:M.change_ring(RDF)); show(n+' LU',lambda:M.LU()); show(n+' ==',lambda:M==matrix(SR,r))
M=matrix(SR,_sage_const_4 ,_sage_const_4 ,[_sage_const_0p1 *i*i+_sage_const_1 /(i+_sage_const_1 ) for i in range(_sage_const_16 )])
show('4',lambda:M.inverse()); show('4d',lambda:(M*M.inverse()-_sage_const_1 ).apply_map(abs).norm() if _sage_const_0  else max(abs(t) for t in (M*M.inverse()-_sage_const_1 ).list())<_sage_const_1en9 ); show('4r',lambda:(M.rank(),M.det()))
show('norm',lambda:vector(SR,[_sage_const_0p5 +I,x]).norm()); show('norm2',lambda:vector(SR,[_sage_const_0p5 ,x]).norm()); show('norm3',lambda:vector(SR,[_sage_const_0p5 ,_sage_const_1p1 ]).norm()); show('sq',lambda:sqrt(x**_sage_const_2 +_sage_const_1p25 )); show('sq2',lambda:sqrt(x**_sage_const_2 +_sage_const_1p21000000000000019 ))
show('np',lambda:vector(SR,np.array([_sage_const_0p5 ,_sage_const_2 ]))); show('np2',lambda:vector(SR,[_sage_const_1 ,x])*float(_sage_const_0p5 )); show('np3',lambda:np.float64(_sage_const_0p5 )*vector(SR,[_sage_const_1 ,x])); show('np4',lambda:vector(SR,[_sage_const_1 ,x])*np.float64(_sage_const_0p5 ))
show('q',lambda:(QQ(_sage_const_1en20 ),QQ(SR(_sage_const_1en20 )),QQ(RR(_sage_const_1en20 )),QQ(SR(RDF(_sage_const_1en20 ))),QQ(SR(_sage_const_0p1 )),QQ(SR(_sage_const_1 /_sage_const_3p0 ))))
T = QQ['t']; (t,) = T._first_ngens(1); show('t',lambda:vector(T,[t,_sage_const_1 ]).change_ring(QQ)); show('t2',lambda:vector(QQ,[t,_sage_const_1 ])); show('t3',lambda:matrix(QQ,[[t]])); show('t4',lambda:vector(QQ,[T(_sage_const_2 ),_sage_const_1 ])); show('t5',lambda:matrix(ZZ,[[T(_sage_const_2 )]]))