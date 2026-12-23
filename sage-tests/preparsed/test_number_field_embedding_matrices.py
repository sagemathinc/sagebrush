# Generated from ../test_number_field_embedding_matrices.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1p25 = RealNumber('1.25'); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_1p5 = RealNumber('1.5'); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_1p4 = RealNumber('1.4'); _sage_const_1p41 = RealNumber('1.41'); _sage_const_1p2 = RealNumber('1.2'); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_100 = Integer(100)# Matrices, sgn, LaTeX and exact embeddings of embedded number fields.  Skipped: a real sum's sgn in a shorter form, the
# product with a decimal and quartic fields over SR (refused), and an embedding's name (Sage prints sqrt(2) as given).
skip = ['m 2', 'root 10', 'root 2', 'root 7', 'sgn 3', 'sgn 5', 'sr 0', 'sr 1', 'sr 2']
def p(n, *fs):
    for i, f in enumerate(fs):
        if '%s %d' % (n, i) in skip: continue
        try: r = str(f())
        except Exception as e: r = type(e).__name__
        print(n, i, r.replace('\n', ' / '))
x=polygen(QQ)
for kw in ({}, {'embedding':_sage_const_1p25 }):
    K = NumberField(x**_sage_const_3 -_sage_const_2 ,**kw, names=('a',)); (a,) = K._first_ngens(1)
    m=matrix([[a,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]])
    p('m',lambda:m.base_ring(),lambda:m.inverse(),lambda:m*_sage_const_1p5 ,lambda:m.det(),lambda:vector([a,_sage_const_1 ]).base_ring(),lambda:matrix(_sage_const_2 ,_sage_const_2 ,[a,_sage_const_1 ,_sage_const_1 ,_sage_const_2 ]).base_ring(),lambda:matrix([[a,_sage_const_1 /_sage_const_2 ]]).base_ring(),lambda:matrix([[a]]).charpoly(),lambda:m*a,lambda:m+_sage_const_1 )
Q = QuadraticField(_sage_const_2 , names=('s',)); (s,) = Q._first_ngens(1);p('q',lambda:matrix([[s,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]]).base_ring())
i=QuadraticField(-_sage_const_1 ).gen(); z=CyclotomicField(_sage_const_5 ).gen()
p('sgn',lambda:sgn(i),lambda:sgn(QuadraticField(-_sage_const_3 ).gen()),lambda:sgn(CyclotomicField(_sage_const_3 ).gen()),lambda:sgn(z+z**_sage_const_4 ),lambda:sgn(-s),lambda:floor(i),lambda:ceil(z),lambda:floor(z+z**_sage_const_4 ))
M = NumberField(x**_sage_const_2 -_sage_const_12 ,embedding=_sage_const_3 , names=('m',)); (m,) = M._first_ngens(1); J = NumberField(x**_sage_const_2 +_sage_const_1 ,embedding=I, names=('ii',)); (ii,) = J._first_ngens(1)
p('latex',lambda:latex(m),lambda:latex(m/_sage_const_2 ),lambda:latex(ii),lambda:latex(s),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'a',embedding=_sage_const_1p4 )==QuadraticField(_sage_const_2 ,'a'),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'a',embedding=_sage_const_1p4 ) is NumberField(x**_sage_const_2 -_sage_const_2 ,'a',embedding=_sage_const_1p41 ),lambda:latex(QuadraticField(_sage_const_12 ).gen()),lambda:QuadraticField(_sage_const_2 ,'a') is QuadraticField(_sage_const_2 ,'a'))
T = NumberField(x**_sage_const_4 -x-_sage_const_1 ,embedding=_sage_const_1p2 , names=('t',)); (t,) = T._first_ngens(1)
p('sr',lambda:matrix(SR,[[t,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]]).base_ring(),lambda:vector(SR,[t,_sage_const_1 ]).base_ring(),lambda:matrix(SR,[[t,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]]).det().n(),lambda:matrix([[t,x]]))
p('root',lambda:NumberField(x**_sage_const_2 -_sage_const_7 ,'m',embedding=sqrt(_sage_const_6 )),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=pi),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=sqrt(_sage_const_2 )),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=AA(_sage_const_3 ).sqrt()),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=_sage_const_1 ),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=_sage_const_3 /_sage_const_2 ),lambda:NumberField(x**_sage_const_2 -_sage_const_7 ,'m',embedding=s),lambda:NumberField(x**_sage_const_2 -_sage_const_8 ,'m',embedding=_sage_const_2 *s),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=RR(pi)),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=_sage_const_100 ),lambda:NumberField(x**_sage_const_2 -_sage_const_2 ,'c',embedding=-sqrt(_sage_const_2 )))