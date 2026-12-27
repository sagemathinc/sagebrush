# Generated from ../test_nf_order_abs.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_100 = Integer(100); _sage_const_80 = Integer(80); _sage_const_101 = Integer(101); _sage_const_1p4 = RealNumber('1.4'); _sage_const_1p44 = RealNumber('1.44'); _sage_const_161 = Integer(161); _sage_const_12 = Integer(12); _sage_const_1p05 = RealNumber('1.05'); _sage_const_11 = Integer(11); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_20 = Integer(20); _sage_const_200 = Integer(200); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_53 = Integer(53); _sage_const_64 = Integer(64); _sage_const_4 = Integer(4); _sage_const_13 = Integer(13); _sage_const_21 = Integer(21); _sage_const_107 = Integer(107); _sage_const_1p26 = RealNumber('1.26'); _sage_const_1p19 = RealNumber('1.19'); _sage_const_1p53 = RealNumber('1.53')# Absolute values at the chosen embedding and at numbered embeddings.
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

x = polygen(QQ)
K = QuadraticField(_sage_const_2 , 'r')
r = K.gen()
O = K.maximal_order()
w = O(r)
show(lambda: (w.abs(), w.abs()**_sage_const_2  == _sage_const_2 , w.abs().parent() == O))
show(lambda: (abs(O(_sage_const_1 -r)), abs(O(_sage_const_1 -r)).parent() == O))
show(lambda: (abs(O(_sage_const_0 )), abs(O(-_sage_const_3 )), abs(O(-_sage_const_3 )).parent() == O))
show(lambda: (w.abs(prec=_sage_const_100 ), w.abs(i=_sage_const_0 ), w.abs(_sage_const_80 , _sage_const_1 ).parent()))
show(lambda: (O(_sage_const_1 -r).abs(_sage_const_80 ), O(_sage_const_1 -r).abs(i=_sage_const_0 ), O(_sage_const_1 -r).abs(prec=_sage_const_80 , i=_sage_const_1 )))
show(lambda: w.abs(prec=_sage_const_0 ))
show(lambda: w.abs(i=_sage_const_2 ))
show(lambda: w.abs(i=-_sage_const_3 ))

# Tiny differences of large coordinates have opposite signs.
u = (_sage_const_1 -r)**_sage_const_101 
show(lambda: (abs(u) == -u, (-u).abs() == -u, abs(O(u)) == -O(u)))
L = QuadraticField(_sage_const_2 , 's', embedding=-_sage_const_1p4 )
s = L.gen()
show(lambda: (abs(s), (_sage_const_1 -s).abs(), (_sage_const_1 -s).abs(_sage_const_80 ), (_sage_const_1 -s).abs(_sage_const_80 , -_sage_const_1 )))

C = NumberField(x**_sage_const_3 -_sage_const_3 , 'c', embedding=_sage_const_1p44 )
c = C.gen()
v = C.maximal_order()(c)
show(lambda: (abs(v), abs(v)**_sage_const_3  == _sage_const_3 , abs(v).parent() == v.parent()))
show(lambda: (abs(_sage_const_1 -c), (_sage_const_1 -c).abs(), (_sage_const_1 -c).abs(_sage_const_80 ), (_sage_const_1 -c).abs(_sage_const_80 , _sage_const_1 )))
show(lambda: (abs(v-_sage_const_1 ), (v-_sage_const_1 ).abs(), (v-_sage_const_1 ).abs(_sage_const_80 , _sage_const_1 )))
small = (c-_sage_const_1 )**_sage_const_161 
show(lambda: (abs(-small) == small, (-small).abs() == small))
D = NumberField(x**_sage_const_12 -x-_sage_const_1 , 'd', embedding=_sage_const_1p05 )
d = D.gen()
show(lambda: abs(d**_sage_const_11 -d**_sage_const_3 +_sage_const_3 *d-_sage_const_7 ))
show(lambda: (_sage_const_1 -d).abs() == d-_sage_const_1 )

A = NumberField(x**_sage_const_2 -_sage_const_2 , 'a')
a = A.gen()
show(lambda: (abs(_sage_const_1 -a), (_sage_const_1 -a).abs(), (_sage_const_1 -a).abs(i=_sage_const_1 )))
show(lambda: a.n(_sage_const_80 ))
B = NumberField(x**_sage_const_3 -_sage_const_2 , 'b')
b = B.gen()
show(lambda: (abs(_sage_const_1 -b), (_sage_const_1 -b).abs(), (_sage_const_1 -b).abs(_sage_const_80 , _sage_const_1 )))

H = QuadraticField(-_sage_const_5 , 'h')
h = H.gen()
show(lambda: (abs(h), abs(_sage_const_1 -h), abs(H(_sage_const_0 )).parent(), h.abs().parent()))
show(lambda: (H.maximal_order()(_sage_const_1 -h).abs(_sage_const_80 ), (_sage_const_1 -h).abs(i=_sage_const_0 )))
J = NumberField(x**_sage_const_2 +_sage_const_5 , 'j')
j = J.gen()
P = J.maximal_order()
show(lambda: abs(j).parent())
show(lambda: (abs(P(j)).parent(), abs(P(_sage_const_1 -j)), abs(P(_sage_const_1 -j)).parent()))
show(lambda: abs(QuadraticField(-_sage_const_1 ).gen()).parent())
show(lambda: abs(QuadraticField(-_sage_const_20 ).gen()))

Z = CyclotomicField(_sage_const_5 )
z = Z.gen()
show(lambda: (abs(z), (_sage_const_1 -z).abs(), (_sage_const_1 -z).abs(_sage_const_80 , _sage_const_1 )))
show(lambda: Z.maximal_order()(_sage_const_1 -z).abs(prec=_sage_const_80 , i=_sage_const_0 ))

# A rational real part at a purely imaginary root in degree twelve.
M = NumberField(x**_sage_const_12 -_sage_const_2 , 'm', embedding=CC(_sage_const_0 ,_sage_const_1 ))
m = M.gen()
show(lambda: abs(m**_sage_const_11 -m**_sage_const_3 +_sage_const_3 *m-_sage_const_7 ))
show(lambda: abs(m**_sage_const_2 +m-_sage_const_1 ))
# values at 100 bits, and the others to a few units of the last place
def close(v, p, e):
    return abs(RealField(_sage_const_200 )(v) - e) <= _sage_const_6 *RealField(_sage_const_200 )(_sage_const_2 )**-p*max(e, _sage_const_1 )*_sage_const_8 
def digits(name, K, vs):
    for v in vs:
        a = K(v); e = a.abs(prec=_sage_const_200 )
        print(name, v, a.abs(prec=_sage_const_100 ), [close(a.abs(prec=p), p, e) for p in (_sage_const_53 , _sage_const_64 , _sage_const_20 )], close(a.abs(), _sage_const_53 , e), [a.abs(prec=p).parent() is RealField(p) for p in (_sage_const_53 , _sage_const_20 )])
for n in (_sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_7 , _sage_const_8 , _sage_const_12 , _sage_const_13 , _sage_const_21 ):
    K = CyclotomicField(n); d = K.degree()
    digits('cyclotomic %d' % n, K, [[_sage_const_1 , _sage_const_1 ] + [_sage_const_0 ]*(d - _sage_const_2 ), [_sage_const_1 , -_sage_const_1 ] + [_sage_const_0 ]*(d - _sage_const_2 ), [_sage_const_2 /_sage_const_7 , _sage_const_0 ] + [_sage_const_3 ]*(d - _sage_const_2 )])
x = polygen(QQ, 'x')
for n in (-_sage_const_5 , -_sage_const_7 , _sage_const_2 , _sage_const_7 ): digits('quadratic %d' % n, QuadraticField(n), [[_sage_const_1 , _sage_const_1 ], [-_sage_const_7 , _sage_const_1 ], [_sage_const_1 /_sage_const_107 , _sage_const_0 ], [_sage_const_1 /_sage_const_3 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_3 ]])
for f, e in ((x**_sage_const_3  - _sage_const_2 , _sage_const_1p26 ), (x**_sage_const_3  - _sage_const_2 , CC(-_sage_const_1 , _sage_const_1 )), (x**_sage_const_4  - _sage_const_2 , _sage_const_1p19 ), (x**_sage_const_3  - _sage_const_3 *x + _sage_const_1 , _sage_const_1p53 )):
    K = NumberField(f, 'g', embedding=e); d = K.degree()
    digits(str((f, e)), K, [[-_sage_const_7 , _sage_const_1 ] + [_sage_const_0 ]*(d - _sage_const_2 ), [_sage_const_3 ] + [_sage_const_1 /_sage_const_3 ]*(d - _sage_const_1 ), [-_sage_const_4 , _sage_const_3 ] + [_sage_const_0 ]*(d - _sage_const_2 )])
K = NumberField(x**_sage_const_3  - _sage_const_3 *x + _sage_const_1 , embedding=_sage_const_1p53 , names=('g',)); (g,) = K._first_ngens(1); print(K.order(_sage_const_2 *g)(_sage_const_1  + _sage_const_2 *g).abs(prec=_sage_const_1 ))
K = QuadraticField(_sage_const_2 , names=('r',)); (r,) = K._first_ngens(1); print(K(_sage_const_1 /_sage_const_3 ).abs(_sage_const_53 ) == RR(_sage_const_1 /_sage_const_3 ), (r + _sage_const_1 ).abs(_sage_const_5 ))
show(lambda: r.abs(prec=bytearray(b'53')))
# a norm held as Python's int
J = NumberField(x**_sage_const_2  + _sage_const_7 , names=('j',)); (j,) = J._first_ngens(1); print(abs(j), abs(_sage_const_2 *j), abs(_sage_const_3 *j), j.abs(i=_sage_const_0 ))