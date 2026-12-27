# Generated from ../test_embedded_fields_and_factorization_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2p2 = RealNumber('2.2'); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_20 = Integer(20); _sage_const_4 = Integer(4); _sage_const_8 = Integer(8); _sage_const_7 = Integer(7); _sage_const_12 = Integer(12); _sage_const_24 = Integer(24); _sage_const_6 = Integer(6); _sage_const_15 = Integer(15); _sage_const_45 = Integer(45); _sage_const_1p5 = RealNumber('1.5')# Elements of embedded number fields in each other's fields, and powers of factorizations
def p(*fs):
    out = []
    for f in fs:
        try:
            r = f()
            out.append(r if isinstance(r, bool) else str(r))
        except Exception as e:
            out.append(type(e).__name__)
    print(out)

K = QuadraticField(_sage_const_5 , 'a'); a = K.gen(); J = QuadraticField(_sage_const_5 , 'a', embedding=-_sage_const_2p2 ); b = J.gen(); K2 = QuadraticField(_sage_const_2 , 'c')
print("two embeddings of one field")
p(lambda: a in J, lambda: K(_sage_const_0 ) in J, lambda: b in K, lambda: J(_sage_const_5 ) in K, lambda: J(a), lambda: K(b), lambda: J(_sage_const_1 /_sage_const_2 *a + _sage_const_3 ), lambda: J(a) == a, lambda: a == b, lambda: a == -b, lambda: a != -b, lambda: K == J)
p(lambda: a in J.ring_of_integers(), lambda: b/_sage_const_2  in K.ring_of_integers(), lambda: a in J['t'], lambda: J['t'](a), lambda: matrix(J, _sage_const_1 , _sage_const_1 , [a]), lambda: vector(J, [a]), lambda: a in [b, -b], lambda: [a] in J)
i1 = QuadraticField(-_sage_const_1 , 'i').gen(); Im = QuadraticField(-_sage_const_1 , 'i', embedding=-I); i2 = Im.gen()
p(lambda: i1 in Im, lambda: Im(i1), lambda: i1 == -i2, lambda: i1 == i2)
print("quadratic fields that contain each other, or don't")
Q = QuadraticField(_sage_const_20 , 'q'); M = QuadraticField(_sage_const_5 , 'm'); N = NumberField(QQ['x']('x^2 - 5'), 'a')
p(lambda: Q.gen() in K, lambda: a in Q, lambda: Q(a), lambda: K(Q.gen()), lambda: Q(_sage_const_1 ) in K, lambda: M.gen() in K, lambda: K(_sage_const_1 ) in M, lambda: K(Q.gen()/_sage_const_3  - _sage_const_1 ))
p(lambda: K2.gen() in K, lambda: K2(_sage_const_1 ) in K, lambda: a in K2, lambda: a == K2.gen(), lambda: a in N, lambda: N.gen() in K, lambda: K(_sage_const_1 ) in N, lambda: N(_sage_const_0 ) in K)
print("quadratic and cyclotomic fields")
C3, C4, C5, C8 = [CyclotomicField(n) for n in (_sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_8 )]; z = C5.gen(); S = QuadraticField(-_sage_const_3 , 's')
p(lambda: C5(a), lambda: C5(b), lambda: a in C5, lambda: z in K, lambda: z + _sage_const_1 /z in K, lambda: K(z + _sage_const_1 /z), lambda: C5(_sage_const_1 ) in K, lambda: K(_sage_const_1 ) in C5, lambda: a == C5(a), lambda: C5(a) == a, lambda: C5(b) == a)
p(lambda: C8(K2.gen()), lambda: C8.gen() in K2, lambda: C8(_sage_const_1 ) in K2, lambda: C8(_sage_const_1 ) in K, lambda: a in C8, lambda: C4(i1), lambda: C4(i2), lambda: C4.gen() in Im, lambda: Im(C4.gen()), lambda: C4.gen() == i2)
p(lambda: C3(S.gen()), lambda: S(C3.gen()), lambda: CyclotomicField(_sage_const_7 )(QuadraticField(-_sage_const_7 ).gen()), lambda: CyclotomicField(_sage_const_12 )(QuadraticField(_sage_const_3 ).gen()),
  lambda: CyclotomicField(_sage_const_24 )(QuadraticField(_sage_const_6 ).gen())**_sage_const_2 , lambda: CyclotomicField(_sage_const_24 )(QuadraticField(-_sage_const_6 ).gen())**_sage_const_2 , lambda: CyclotomicField(_sage_const_15 )(QuadraticField(-_sage_const_15 ).gen())**_sage_const_2 , lambda: CyclotomicField(_sage_const_5 )(QuadraticField(_sage_const_45 ).gen()))
print("fields of fractions of polynomials over a number field or real numbers")
F = K['t'].fraction_field(); t = K['t'].gen()
p(lambda: a in F, lambda: _sage_const_1 /_sage_const_2  in F, lambda: t in F, lambda: QQ['t'].gen() in F, lambda: b in F, lambda: _sage_const_1p5  in RR['t'].fraction_field(), lambda: GF(_sage_const_5 )(_sage_const_1 ) in F)

print("powers of a factorization: of its unit too")
x = QQ['x'].gen(); y = QQ['x,y'].gen(_sage_const_1 ); g = GF(_sage_const_7 )['x'].gen()
for G in (factor(QQ['x'](_sage_const_2 )), factor(QQ['x'](_sage_const_1 /_sage_const_2 )), factor(QQ['x'](-_sage_const_3 )), factor(-_sage_const_12 ), factor(_sage_const_2 /_sage_const_3 ), factor(-_sage_const_1 ), factor(_sage_const_1 )):
    p(lambda: G**_sage_const_2 , lambda: G**_sage_const_3 , lambda: ~G, lambda: G**_sage_const_0 , lambda: G**-_sage_const_1 , lambda: G**-_sage_const_2 , lambda: G**-_sage_const_3 , lambda: G**True, lambda: (G**_sage_const_2 ).value(), lambda: (G**_sage_const_3 ).value(), lambda: (~G).value(), lambda: (G**_sage_const_2 ).unit(), lambda: G**-_sage_const_3  == (~G)**_sage_const_3 )
for G in (factor(_sage_const_3 *(x + _sage_const_1 )**_sage_const_2 ), factor(ZZ['x'].gen() + _sage_const_1 ), factor(_sage_const_3 *g + _sage_const_2 ), factor(_sage_const_2 *y), factor(a*K['x'].gen()), factor(GF(_sage_const_7 )['x'](_sage_const_3 )), factor(K['x'](a))):
    p(lambda: G**_sage_const_1 , lambda: G**_sage_const_2 , lambda: G**_sage_const_3 , lambda: (G**_sage_const_2 ).unit(), lambda: (G**_sage_const_2 ).value() == G.value()**_sage_const_2 , lambda: (G**_sage_const_3 ).value(), lambda: G**_sage_const_2  == G*G)
p(lambda: K.ideal(_sage_const_6 ).factor()**_sage_const_2 , lambda: factor(_sage_const_12 )**(_sage_const_1 /_sage_const_2 ))