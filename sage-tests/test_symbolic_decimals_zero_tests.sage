# Decimals over SR: exact zero tests, precision and exactness of an inverse's entries, eigenvalues' rational numbers,
# zero vectors, vectors over QQ, division by a decimal zero.  Rows that Sage 10.10 prints another way are skipped.
skip = ['B 0', 'B 1', 'B 4', 'B 5', 'B 6', 'B 7', 'B 8', 'dict 0', 'dict 1', 'dict 2', 'dict 3', 'dict 4', 'dict 5', 'ev 5.0e-324 0', 'ev 5.0e-324 1', 'num 9', 'poly 0', 'poly 1', 'poly 11', 'poly 12', 'poly 13', 'poly 2', 'poly 3', 'poly 4', 'poly 5', 'poly 8', 'poly 9', 'prec 2', 'prec 5', 'sing 2', 'sing 3', 'sing 4', 'sing 7', 'sing 8', 'toQQ 1', 'toQQ 21', 'zero 2', 'zero 3', 'zero 4']
def p(n, *fs):
    for i, f in enumerate(fs):
        if '%s %d' % (n, i) in skip: continue
        try: r = str(f())
        except Exception as e: r = type(e).__name__
        print(n, i, r.replace('\n', ' / '))
var('x')
M=lambda *r: matrix(SR,list(r))
A=M([0.1,0.3],[0.3,0.9])
p('sing',lambda:(A.rank(),bool(A.is_invertible()),bool(A.is_singular()),A.right_kernel().dimension()),lambda:A.det(),lambda:A.inverse(),lambda:A.eigenvalues(),lambda:A.charpoly(),lambda:A.echelon_form(),lambda:A.pivots(),lambda:A.eigenvectors_right(),lambda:A.minpoly())
B=M([0.1,0.3],[0.2,0.6])
p('B',lambda:B.rank(),lambda:B.right_kernel(),lambda:B.left_kernel(),lambda:B.det(),lambda:B.echelon_form(),lambda:B.row_space(),lambda:B.right_kernel_matrix(),lambda:B.charpoly(),lambda:B.inverse(),lambda:B.eigenvalues())
R120=RealField(120)
p('prec',lambda:M([R120(3)]).inverse()[0,0].pyobject().precision(),lambda:M([R120(3),1],[1,2]).inverse(),lambda:M([R120(3),0.5],[1,2]).inverse(),lambda:M([R120(3),0],[0,0.7]).inverse(),lambda:M([R120(3)]).rank(),lambda:M([RDF(3)]).inverse(),lambda:M([RealField(20)(3),1],[1,R120(7)]).inverse())
p('inv',lambda:M([0.5,0],[0,1/3]).inverse(),lambda:M([0.5,0.0],[0,3]).inverse(),lambda:M([0.5,1],[0,3]).inverse(),lambda:M([2,0.0],[1,3]).inverse(),lambda:M([2,0],[0.5,3]).inverse(),lambda:M([1,0,0],[0,0.5,1],[0,0,3]).inverse(),lambda:M([x,0.5],[0,3]).inverse(),lambda:M([1,2,0],[3,4,0],[0,0,0.7]).inverse(),lambda:M([1,2],[3,4.5]).inverse(),lambda:M([1.0]).inverse(),lambda:M([1.0,0],[0,1.0]).inverse(),lambda:M([0,2],[0.5,0]).inverse(),lambda:M([1,1/3,0.5],[0,1,1/7],[0,0,1]).inverse())
for v in ['1.23456789','0.3333333333333333','0.1','0.3','3.14159265358979','2.718281828459045','1e-10','1e10','123456.789','0.333333333','1.41421356237310','7.0e-20','1234567890123.5','0.12345678901234567','0.9999999999','1e-5','1.1','0.7071067811865476','5.0e-324','1e300']:
    p('ev '+v,lambda:M([RR(v)]).eigenvalues(),lambda:QQ(RR(v)))
var('x,y')
p('rel',lambda:bool(vector(SR,[x>0])),lambda:vector(SR,[x>0]).is_zero(),lambda:bool(vector(SR,[x==0])),lambda:vector(SR,[x==x]).is_zero(),lambda:vector(SR,[0==x,0]).is_zero())
z=sin(2*x)-2*sin(x)*cos(x)
p('zero',lambda:vector(SR,[z]).is_zero(),lambda:bool(vector(SR,[z])),lambda:bool(z),lambda:z.is_zero(),lambda:bool(z==0),lambda:vector(SR,[(x+1)^2-x^2-2*x-1]).is_zero(),lambda:vector(SR,[0.0]).is_zero(),lambda:vector(SR,[x-y]).is_zero())
p('dict',lambda:vector(QQ,3,{0:3,1/2:4}),lambda:vector(ZZ,3,{0:2,-1:5}),lambda:vector({0:1,3:5}).is_sparse(),lambda:vector(QQ,{1:3,4:5}).parent(),lambda:vector({0:1,-1:5}),lambda:vector(QQ,3,{3:1}))
T=QQ['t'];t=T.gen()
p('poly',lambda:vector(T,2).base_ring(),lambda:vector(T,2,[t,1]).base_ring(),lambda:vector([1,2]).change_ring(T).base_ring(),lambda:vector(T,[t,1]).base_ring(),lambda:vector(T,[1,2]).base_ring(),lambda:vector([t,1]).base_ring(),lambda:vector(T,[t,1]).change_ring(QQ),lambda:vector(T,[T(3),1]).change_ring(QQ),lambda:vector(T,[t,1]).parent(),lambda:vector(T,[1,2]).parent(),lambda:vector(T,[1/2,0])*t,lambda:vector(T,3)+vector(T,[t,t,1]),lambda:vector(ZZ['u'],[1/2]),lambda:vector(ZZ['u'],2))
p('toQQ',lambda:vector(CC,[1+I]).change_ring(QQ),lambda:vector(QQbar,[sqrt(2)]).change_ring(QQ),lambda:vector(RDF,[0.3]).change_ring(QQ),lambda:vector(QQ,1,[0.3]),lambda:vector(QQ,[0.3]),lambda:vector(QQ,[0.3r]),lambda:vector(ZZ,[2.0]),lambda:vector(ZZ,[0.5]),lambda:vector(ZZ,[1/2]),lambda:vector(QQ,[GF(7)(3)]),lambda:vector(ZZ,[GF(7)(3)]),lambda:vector(QQ,[RR(pi)]),lambda:vector(CC,[2]).change_ring(ZZ),lambda:vector(QQ,[QQbar(2)]),lambda:vector(QQ,[QuadraticField(2)(3)]),lambda:vector(QQ,[QuadraticField(2).gen()]),lambda:vector(QQ,[RR('nan')]),lambda:vector(QQ,[True]),lambda:vector(QQ,[RealField(100)(0.3)]),lambda:vector(QQ,[1e400]),lambda:vector(ZZ,["3"]),lambda:vector(QQ,[[1]]),lambda:vector(QQ,[1+I]),lambda:vector(QQ,[infinity]))
p('chg',lambda:vector(GF(7),[6]).change_ring(SR),lambda:vector(SR,[0.3]).change_ring(QuadraticField(2)),lambda:vector(SR,[GF(7)(6)]),lambda:vector(SR,[x]).change_ring(QQ),lambda:vector(SR,[1/2]).change_ring(ZZ),lambda:vector(SR,[0.5]).change_ring(RDF),lambda:vector(SR,[0.5]).change_ring(GF(7)),lambda:vector([1,2]).change_ring(SR).base_ring(),lambda:vector(SR,[sqrt(2)]).change_ring(QQbar),lambda:vector(SR,[sqrt(2)]).change_ring(QuadraticField(2)),lambda:vector(GF(7),[6]).change_ring(GF(5)),lambda:vector(RDF,[0.5]).change_ring(GF(7)),lambda:vector(SR,[0.5,I]).change_ring(CC),lambda:vector(SR,[0.5]).change_ring(RealField(100)))
v=vector([x,1]);w=vector(SR,[0,1])
p('num',lambda:(v*0.3)[1],lambda:(v/0.3)[1],lambda:(0.3*v)[1],lambda:w/0.0,lambda:w/0,lambda:vector(SR,[0,1,-2,x])/0.0,lambda:w/RDF(0),lambda:SR(1)/SR(0.0),lambda:v/0.0,lambda:v+vector([0.3,0]),lambda:w*RR('inf'),lambda:v/SR(0.0),lambda:(v*0.3r)[1],lambda:(v/3)[1],lambda:v/x)
p('relQ',lambda:vector(QQ,[x==0]),lambda:matrix(QQ,[[x==0]]),lambda:matrix(ZZ,[[x==0]]),lambda:vector(ZZ,[x==0]),lambda:vector(QQ,[x]),lambda:QQ(x==0),lambda:vector(QQ,2,[x==0,1]))
