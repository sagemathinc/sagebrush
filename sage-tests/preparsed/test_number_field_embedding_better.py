# Generated from ../test_number_field_embedding_better.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_200 = Integer(200); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1p25 = RealNumber('1.25'); _sage_const_52 = Integer(52); _sage_const_0p7 = RealNumber('0.7'); _sage_const_53 = Integer(53); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_30 = Integer(30)# Values Sage 10.10 rounds away from the nearest, or can't give (embedding=sqrt(2) is a RecursionError there): each is
# checked against the defining equation.
x = polygen(QQ, 'x')
R = RealField(_sage_const_200 )
def nearest(v, f, ulp):
    """Whether no neighbour of the double v is nearer to the root of f (exact values, in 200 bits)"""
    v = R(float(v)); return all(abs(f(v)) < abs(f(v + s*ulp)) for s in (-_sage_const_1 , _sage_const_1 ))
K = NumberField(x**_sage_const_3  - _sage_const_2 , embedding=_sage_const_1p25 , names=('a',)); (a,) = K._first_ngens(1)
print(float(a), nearest(float(a), lambda t: t**_sage_const_3  - _sage_const_2 , R(_sage_const_2 )**-_sage_const_52 ), a.n(), nearest(a.n(), lambda t: t**_sage_const_3  - _sage_const_2 , R(_sage_const_2 )**-_sage_const_52 ))
L = NumberField(x**_sage_const_2  - _sage_const_2 , embedding=sqrt(_sage_const_2 ), names=('b',)); (b,) = L._first_ngens(1); print(b.n(), nearest(b, lambda t: t**_sage_const_2  - _sage_const_2 , R(_sage_const_2 )**-_sage_const_52 ), AA(b)**_sage_const_2  == _sage_const_2 , b > _sage_const_1 , b in AA)
H = NumberField(x**_sage_const_2  - _sage_const_1 /_sage_const_2 , embedding=_sage_const_0p7 , names=('h',)); (h,) = H._first_ngens(1); print(h.n(), nearest(h, lambda t: t**_sage_const_2  - _sage_const_1 /_sage_const_2 , R(_sage_const_2 )**-_sage_const_53 ))
# two roots that print alike are two embeddings
f = (x**_sage_const_2  - _sage_const_2 )*(_sage_const_10 **_sage_const_20 *x**_sage_const_2  - _sage_const_2 *_sage_const_10 **_sage_const_20  - _sage_const_1 ) - _sage_const_1 /_sage_const_10 **_sage_const_30 
r = f.roots(AA, multiplicities=False)
P, Q = [NumberField(f, 'c', embedding=t) for t in r[-_sage_const_2 :]]
print(str(P) == str(Q), P == Q, P is Q, AA(P.gen()) == r[-_sage_const_2 ], AA(Q.gen()) == r[-_sage_const_1 ])
try:
    QuadraticField(-_sage_const_3 ).gen() > _sage_const_1 
except TypeError:
    print("no order in a complex field")