# Generated from ../test_modular_arithmetic.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_2p5 = RealNumber('2.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_9 = Integer(9); _sage_const_8 = Integer(8); _sage_const_21 = Integer(21); _sage_const_14 = Integer(14); _sage_const_65536 = Integer(65536); _sage_const_105 = Integer(105); _sage_const_512 = Integer(512); _sage_const_1009 = Integer(1009); _sage_const_1013 = Integer(1013); _sage_const_1019 = Integer(1019); _sage_const_1021 = Integer(1021); _sage_const_1031 = Integer(1031); _sage_const_1033 = Integer(1033); _sage_const_1039 = Integer(1039); _sage_const_1049 = Integer(1049); _sage_const_1051 = Integer(1051); _sage_const_1061 = Integer(1061); _sage_const_1063 = Integer(1063); _sage_const_1069 = Integer(1069); _sage_const_24 = Integer(24); _sage_const_12 = Integer(12); _sage_const_20 = Integer(20); _sage_const_1023 = Integer(1023); _sage_const_19 = Integer(19); _sage_const_64 = Integer(64); _sage_const_5000 = Integer(5000); _sage_const_11 = Integer(11); _sage_const_700 = Integer(700); _sage_const_1200 = Integer(1200); _sage_const_10 = Integer(10); _sage_const_1e20 = RealNumber('1e20'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_7p0 = RealNumber('7.0'); _sage_const_17 = Integer(17); _sage_const_7p5 = RealNumber('7.5'); _sage_const_15 = Integer(15); _sage_const_3p0 = RealNumber('3.0'); _sage_const_100 = Integer(100); _sage_const_0p0 = RealNumber('0.0'); _sage_const_49 = Integer(49)# Sage 10.10 modular arithmetic, including the parents of coerced results.
def show(label, f, with_parent=False):
    try:
        value = f()
        if with_parent:
            print(label, "->", value, "|", value.parent())
        else:
            print(label, "->", value)
    except Exception as e:
        print(label, "!!", type(e).__name__, str(e))

Z = ZZ['z']; z = Z.gen()
Q = QQ['q']; q = Q.gen()
P = GF(_sage_const_7 )['p']; p = P.gen()
x, y = var('x y')

show("01 inverse with negative modulus", lambda: power_mod(_sage_const_2 , -_sage_const_1 , -_sage_const_3 ), True)
show("01 lower negative exponent", lambda: power_mod(_sage_const_2 , -_sage_const_2 , -_sage_const_3 ))
show("01 positive exponent", lambda: power_mod(_sage_const_2 , _sage_const_3 , -_sage_const_5 ))
show("01 zero exponent with negative unit modulus", lambda: power_mod(_sage_const_0 , _sage_const_0 , -_sage_const_1 ))
show("01 zero exponent with positive unit modulus", lambda: power_mod(_sage_const_2 , _sage_const_0 , _sage_const_1 ))
show("01 zero modulus", lambda: power_mod(_sage_const_1 , _sage_const_1 , _sage_const_0 ))
show("01 nonunit with negative modulus", lambda: power_mod(_sage_const_6 , -_sage_const_1 , -_sage_const_4 ))

show("02 reduce a residue power", lambda: power_mod(Mod(_sage_const_1 , _sage_const_2 ), _sage_const_1 , _sage_const_1 ), True)
show("02 residue inverse modulo the unit ideal", lambda: inverse_mod(Mod(_sage_const_2 , _sage_const_3 ), _sage_const_1 ), True)
show("02 residue reduction is undefined", lambda: power_mod(Mod(_sage_const_2 , _sage_const_3 ), _sage_const_3 , _sage_const_5 ))

show("03 polynomial identity reduces to zero", lambda: power_mod(p, _sage_const_0 , _sage_const_1 ), True)
show("03 polynomial identity modulo nonconstant", lambda: power_mod(p, _sage_const_0 , p+_sage_const_1 ), True)
show("03 polynomial binary powering", lambda: power_mod(p+_sage_const_1 , _sage_const_5 , p**_sage_const_2 +_sage_const_1 ))

show("04 compare in common quotient", lambda: Mod(_sage_const_0 , _sage_const_4 ) == Mod(_sage_const_2 , _sage_const_6 ))
show("04 add in common quotient", lambda: Mod(_sage_const_0 , _sage_const_4 ) + Mod(_sage_const_1 , _sage_const_6 ), True)
show("04 subtract in common quotient", lambda: Mod(_sage_const_1 , _sage_const_6 ) - Mod(_sage_const_0 , _sage_const_4 ), True)
show("04 coprime quotient comparison", lambda: Mod(_sage_const_1 , _sage_const_2 ) == Mod(_sage_const_1 , _sage_const_3 ))
show("05 field quotient on left", lambda: GF(_sage_const_2 )(_sage_const_1 ) + Mod(_sage_const_0 , _sage_const_2 ), True)
show("05 field quotient on right", lambda: Mod(_sage_const_1 , _sage_const_4 ) - GF(_sage_const_2 )(_sage_const_1 ), True)

show("06 rational residue on right", lambda: crt(_sage_const_0 , QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 , _sage_const_3 ), True)
show("06 rational residue on right in list", lambda: crt([_sage_const_0 , QQ(_sage_const_1 )/_sage_const_2 ], [_sage_const_2 , _sage_const_3 ]), True)
show("06 rational residue on left", lambda: crt(QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 , _sage_const_2 , _sage_const_3 ))
show("06 rational modulus with integer polynomial", lambda: crt(z, z, QQ(_sage_const_1 ), _sage_const_2 ), True)
show("06 integer moduli with integer polynomial", lambda: crt(z, z, _sage_const_1 , _sage_const_2 ), True)

show("07 fractional order", lambda: Z.cyclotomic_polynomial(QQ(_sage_const_1 )/_sage_const_2 ), True)
show("07 zero order", lambda: Z.cyclotomic_polynomial(_sage_const_0 ))
show("07 negative order", lambda: Z.cyclotomic_polynomial(-_sage_const_4 ))
show("07 integral rational order", lambda: Z.cyclotomic_polynomial(QQ(_sage_const_4 )))

show("08 negative modulus", lambda: Mod(_sage_const_1 , -_sage_const_2 ), True)
show("08 zero integer modulus", lambda: Mod(_sage_const_1 , _sage_const_0 ), True)
show("08 zero modulus retains the original value", lambda: Mod(QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 ), True)
show("08 zero modulus retains None", lambda: Mod(None, _sage_const_0 ))
show("09 inexact modulus", lambda: Mod(_sage_const_1 , QQ(_sage_const_5 )/_sage_const_2 ))
show("09 missing value", lambda: Mod(None, _sage_const_2 ), True)
show("10 explicit prime-field parent", lambda: Mod(_sage_const_1 , _sage_const_2 , parent=GF(_sage_const_2 )), True)
show("10 explicit parent determines reduction", lambda: Mod(_sage_const_3 , _sage_const_7 , parent=GF(_sage_const_2 )), True)
show("11 inexact exponent", lambda: Mod(_sage_const_2 , _sage_const_5 )**float(_sage_const_2p5 ))
show("11 exact float exponent", lambda: Mod(_sage_const_2 , _sage_const_5 )**float(_sage_const_2p0 ))
show("12 remainder in quotient", lambda: Mod(_sage_const_1 , _sage_const_4 ) % _sage_const_2 , True)
show("12 remainder by a residue lift", lambda: Mod(_sage_const_1 , _sage_const_4 ) % Mod(_sage_const_2 , _sage_const_6 ), True)
show("12 remainder without quotient", lambda: Mod(_sage_const_1 , _sage_const_4 ) % _sage_const_3 )
show("13 residue nonunit", lambda: Mod(_sage_const_0 , _sage_const_2 ).inverse_of_unit())
show("13 zero ring unit", lambda: Mod(_sage_const_0 , _sage_const_1 ).inverse_of_unit(), True)
show("14 unit modulo zero", lambda: inverse_mod(-_sage_const_1 , _sage_const_0 ), True)
show("14 nonunit modulo zero", lambda: inverse_mod(_sage_const_2 , _sage_const_0 ))
show("15 polynomial inverse", lambda: inverse_mod(q, q+_sage_const_1 ), True)
show("15 noninvertible polynomial", lambda: inverse_mod(q, q))
show("15 integral rational exponent", lambda: power_mod(_sage_const_2 , QQ(_sage_const_3 ), _sage_const_5 ))
show("15 nonintegral rational exponent", lambda: power_mod(_sage_const_2 , QQ(_sage_const_3 )/_sage_const_2 , _sage_const_5 ))
show("16 polynomial CRT", lambda: crt(Q(_sage_const_1 ), Q(_sage_const_2 ), q, q+_sage_const_1 ), True)
show("16 nonmonic rational polynomial CRT", lambda: crt(Q(_sage_const_1 ), Q(_sage_const_2 ), _sage_const_2 *q, _sage_const_3 *(q+_sage_const_1 )), True)
show("17 uppercase CRT", lambda: CRT(_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 ), True)
show("17 CRT list entry point", lambda: CRT_list([_sage_const_0 , _sage_const_1 ], [_sage_const_2 , _sage_const_3 ]), True)
show("17 implicit CRT moduli", lambda: CRT_list([Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_3 , _sage_const_6 )]), True)
show("17 residue CRT", lambda: Mod(_sage_const_0 , _sage_const_2 ).crt(Mod(_sage_const_1 , _sage_const_3 )), True)
show("17 residue CRT needs coprime moduli", lambda: Mod(_sage_const_1 , _sage_const_4 ).crt(Mod(_sage_const_3 , _sage_const_6 )))
show("18 list CRT rejects tuple moduli", lambda: crt([_sage_const_0 ], (_sage_const_2 ,)))
show("19 list CRT pairs adjacent inputs", lambda: crt([_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 ], [_sage_const_1 , _sage_const_1 , _sage_const_0 , _sage_const_2 ]))
show("19 list CRT keeps an unpaired congruence", lambda: crt([_sage_const_2 , _sage_const_3 , _sage_const_1 ], [_sage_const_5 , _sage_const_7 , _sage_const_9 ]))
show("20 solve by lifting", lambda: solve_mod(x**_sage_const_2  == _sage_const_1 , _sage_const_8 ))
show("20 solution has the requested parent", lambda: solve_mod(x**_sage_const_2  == _sage_const_1 , _sage_const_8 )[_sage_const_0 ][_sage_const_0 ], True)
show("20 solve by CRT in reference order", lambda: solve_mod(x**_sage_const_2 -_sage_const_1 , _sage_const_21 ))
show("20 system with dictionary results", lambda: solve_mod([x**_sage_const_2 -_sage_const_1 , x-_sage_const_3 ], _sage_const_8 , solution_dict=True))
show("20 multivariate lift order", lambda: solve_mod([x**_sage_const_2 +y**_sage_const_2  == _sage_const_1 , x*y == _sage_const_0 ], _sage_const_4 ))
show("20 multivariate CRT system", lambda: solve_mod([x**_sage_const_2 +_sage_const_2  == x, x**_sage_const_2 +y == y**_sage_const_2 ], _sage_const_14 ))
show("20 identities retain their variables", lambda: solve_mod(x == x, _sage_const_3 ))
show("20 nonunit denominator", lambda: solve_mod(x/_sage_const_2  == _sage_const_1 , _sage_const_4 ))
show("20 nonpositive modulus", lambda: solve_mod(x**_sage_const_2 -_sage_const_1 , _sage_const_0 ))
show("21 global cyclotomic polynomial", lambda: cyclotomic_polynomial(_sage_const_1 ), True)
show("21 global cyclotomic variable", lambda: cyclotomic_polynomial(_sage_const_3 , 'w'), True)
show("22 large prime power", lambda: Z.cyclotomic_polynomial(_sage_const_65536 ))
show("22 squarefree order with nonunit coefficients", lambda: Z.cyclotomic_polynomial(_sage_const_105 ))
show("23 Sage integer result", lambda: inverse_mod(ZZ(_sage_const_0 ), ZZ(_sage_const_1 )).is_prime())
show("24 list length diagnostic", lambda: crt([], [_sage_const_2 ]))

K = NumberField(polygen(QQ, 't')**_sage_const_2  - _sage_const_5 , 'a')
a = K.gen()
y = K['y'].gen()
show("power over a number field", lambda: power_mod(y+_sage_const_1 , _sage_const_2 , y**_sage_const_2 +_sage_const_1 ), True)
show("power with a number-field coefficient and nonmonic modulus", lambda: power_mod(y+a, _sage_const_3 , _sage_const_2 *y**_sage_const_2 +_sage_const_1 ), True)
show("nonmonic integer remainder keeps its degree", lambda: power_mod(z, _sage_const_512 , _sage_const_2 *z), True)

def rational_power_bits():
    b = sum(q**i/p for i,p in enumerate([_sage_const_1009 ,_sage_const_1013 ,_sage_const_1019 ,_sage_const_1021 ,_sage_const_1031 ,_sage_const_1033 ,_sage_const_1039 ,_sage_const_1049 ,_sage_const_1051 ,_sage_const_1061 ,_sage_const_1063 ,_sage_const_1069 ]))
    r = power_mod(b, _sage_const_24 , q**_sage_const_12 -_sage_const_1 )
    bits = [int(c.denominator()).bit_length() for c in r.list()]
    return r.degree(), min(bits), max(bits)

show("rational polynomial power denominators", rational_power_bits)
show("large-coefficient power control degrees",
     lambda: tuple(power_mod(z+_sage_const_2 , k, z**_sage_const_20  + _sage_const_1023 *z**_sage_const_19  - _sage_const_1023 *z + _sage_const_1 ).degree() for k in [_sage_const_4 , _sage_const_64 ]))
show("finite-field polynomial CRT pair", lambda: crt(P(_sage_const_1 ), P(_sage_const_2 ), p, p+_sage_const_1 ), True)
show("finite-field polynomial CRT list", lambda: crt([P(_sage_const_1 ), P(_sage_const_2 )], [p, p+_sage_const_1 ]), True)
show("finite-field polynomial CRT scalar lifts", lambda: crt([_sage_const_1 , _sage_const_2 , _sage_const_3 ], [p, p+_sage_const_1 , p+_sage_const_2 ]), True)
show("zero exponent checks the denominator", lambda: power_mod(QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 , _sage_const_4 ))
show("zero exponent with unit denominator", lambda: power_mod(QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 , _sage_const_3 ), True)
show("zero exponent modulo one", lambda: power_mod(QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 , _sage_const_1 ), True)
show("rational inverse modulo the unit ideal", lambda: inverse_mod(QQ(_sage_const_2 ), ZZ(_sage_const_1 )), True)
show("extension-field inverse modulo the unit ideal", lambda: inverse_mod(GF(_sage_const_4 , 'u').gen(), ZZ(_sage_const_1 )), True)
show("inverse modulo a nonmonic polynomial", lambda: inverse_mod(z, _sage_const_2 *z+_sage_const_1 ), True)
show("inverse of a polynomial unit modulo four", lambda: inverse_mod(_sage_const_1 +_sage_const_2 *z, _sage_const_4 ), True)
show("inverse of a polynomial unit modulo eight", lambda: inverse_mod(_sage_const_3 +_sage_const_2 *z, _sage_const_8 ), True)
show("inverse modulo a nonmonic polynomial with integral lift", lambda: inverse_mod(_sage_const_2 *z+_sage_const_1 , _sage_const_2 *z+_sage_const_3 ), True)
show("polynomial nonunit modulo six", lambda: inverse_mod(_sage_const_1 +_sage_const_2 *z, _sage_const_6 ))
show("integer polynomial xgcd clears denominators", lambda: xgcd(z, z+_sage_const_2 ))
show("integer polynomial xgcd preserves the common factor", lambda: xgcd(_sage_const_2 *z, _sage_const_2 *z))
show("integer polynomial xgcd preserves the resultant sign", lambda: xgcd(z+_sage_const_2 , z))
show("integer polynomial xgcd with positive-degree common factor", lambda: xgcd(_sage_const_2 *z*(z+_sage_const_1 ), _sage_const_3 *z*(z+_sage_const_2 )))
show("unit modulus keeps tuple solutions", lambda: solve_mod(x == x, _sage_const_1 , solution_dict=True))
show("unit modulus yields a residue", lambda: solve_mod(x == x, _sage_const_1 , solution_dict=True)[_sage_const_0 ][_sage_const_0 ], True)
show("integral real congruence coefficient", lambda: solve_mod(RR(_sage_const_2 )*x-_sage_const_2 , _sage_const_5 ))
show("integral double congruence coefficient", lambda: solve_mod(RDF(_sage_const_2 )*x-_sage_const_2 , _sage_const_5 ))
show("nonintegral real congruence coefficient", lambda: solve_mod(RR(_sage_const_2p5 )*x-_sage_const_2 , _sage_const_5 ))
show("integer polynomial xgcd with common polynomial and content", lambda: xgcd(_sage_const_2 *(z+_sage_const_1 )**_sage_const_2 , _sage_const_4 *(z+_sage_const_1 )*(z+_sage_const_2 )))
show("integer polynomial xgcd against a constant", lambda: xgcd(_sage_const_2 *z**_sage_const_2 +_sage_const_1 , -_sage_const_3 ))
show("noninvertible modulo a nonmonic polynomial", lambda: inverse_mod(z, _sage_const_2 *z+_sage_const_3 ))
show("nonintegral double congruence coefficient", lambda: solve_mod(RDF(_sage_const_2p5 )*x-_sage_const_2 , _sage_const_5 ))

def power_over_algebraic_extension():
    R = QQ[sqrt(_sage_const_5 )]['y']
    y = R.gen()
    result = power_mod(y+_sage_const_1 , _sage_const_2 , y**_sage_const_2 +_sage_const_1 )
    return result, result.parent() == R

show("power over the extension generated by a square root", power_over_algebraic_extension)

m, n = z**_sage_const_3  + _sage_const_2 *z, _sage_const_2 *z**_sage_const_3  + _sage_const_2 *z
show("integer polynomial xgcd clears only necessary factors", lambda: xgcd(m, n))
show("integer polynomial CRT with scaled Bezout identity", lambda: crt(Z(_sage_const_0 ), _sage_const_2 *z, m, n), True)
show("integer polynomial CRT list with scaled Bezout identity", lambda: crt([Z(_sage_const_0 ), _sage_const_2 *z], [m, n]))
show("integer polynomial CRT rejects incompatible residues", lambda: crt(Z(_sage_const_0 ), z, m, n))

# Neighbouring inputs: congruences, inverses and cyclotomic polynomials.
show("finite-field cyclotomic polynomial of a fractional order", lambda: P.cyclotomic_polynomial(QQ(_sage_const_3 )/_sage_const_2 ), True)
show("finite-field cyclotomic polynomial", lambda: P.cyclotomic_polynomial(_sage_const_12 ), True)
show("finite-field cyclotomic polynomial of order zero", lambda: P.cyclotomic_polynomial(_sage_const_0 ))
show("large finite-field cyclotomic polynomial", lambda: P.cyclotomic_polynomial(_sage_const_5000 ).degree())
show("single congruence", lambda: crt([_sage_const_3 ], [_sage_const_2 ]), True)
show("single rational residue", lambda: crt([QQ(_sage_const_1 )/_sage_const_2 ], [_sage_const_3 ]))
show("incompatible later congruence", lambda: crt([_sage_const_1 , _sage_const_3 , _sage_const_5 ], [_sage_const_4 , _sage_const_6 , _sage_const_9 ]))
show("four moduli of either sign", lambda: crt([_sage_const_2 , _sage_const_3 , _sage_const_2 , _sage_const_5 ], [-_sage_const_3 , _sage_const_5 , _sage_const_7 , -_sage_const_11 ]), True)
show("rational polynomial CRT list", lambda: crt([_sage_const_1 , _sage_const_2 , _sage_const_3 ], [q, q+_sage_const_1 , q+_sage_const_2 ]), True)
show("incompatible polynomial congruences", lambda: crt(q, q+_sage_const_1 , q, q))
show("large integer inverse", lambda: inverse_mod(_sage_const_3 **_sage_const_700 , _sage_const_2 **_sage_const_1200  + _sage_const_1 ) % _sage_const_10 **_sage_const_9 , True)
show("finite-field polynomial negative power", lambda: power_mod(p+_sage_const_1 , -_sage_const_3 , p**_sage_const_3 +p+_sage_const_1 ), True)
show("finite-field polynomial huge exponent", lambda: power_mod(p+_sage_const_1 , _sage_const_10 **_sage_const_20 , p**_sage_const_3 +p+_sage_const_1 ), True)
show("finite-field polynomial nonunit", lambda: inverse_mod(p, p))
show("rational polynomial negative power", lambda: power_mod(q+_sage_const_1 , -_sage_const_2 , q**_sage_const_2 +_sage_const_1 ), True)
show("residue power reduces to the modulus", lambda: power_mod(Mod(_sage_const_3 , _sage_const_14 ), _sage_const_4 , _sage_const_7 ), True)
show("sum over three quotients", lambda: sum([Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_1 , _sage_const_6 ), Mod(_sage_const_1 , _sage_const_10 )]), True)
show("coprime quotients do not multiply", lambda: Mod(_sage_const_1 , _sage_const_2 )*Mod(_sage_const_1 , _sage_const_3 ))
show("denominator divisible by the second prime", lambda: solve_mod(x/_sage_const_3  == _sage_const_1 , _sage_const_12 ))
show("large real congruence coefficient", lambda: solve_mod(_sage_const_1e20 *x - _sage_const_1 , _sage_const_7 ))
show("transcendental congruence", lambda: solve_mod(sin(x) == _sage_const_1 , _sage_const_5 ))
show("congruence from an inequality", lambda: solve_mod(x < _sage_const_2 , _sage_const_5 ))

# A failure whose message names the implementation's classes: the exception only.
def refuse(label, f):
    try:
        print(label, "->", f())
    except Exception as e:
        print(label, "!!", type(e).__name__)

# A residue with a native int modulus: its lift is inverted.
show("native modulus inverse", lambda: inverse_mod(Mod(_sage_const_3 , _sage_const_7 ), int(_sage_const_7 )))
show("native modulus power", lambda: power_mod(Mod(_sage_const_3 , _sage_const_7 ), -_sage_const_3 , int(_sage_const_7 )))
show("native modulus from a length", lambda: inverse_mod(Mod(_sage_const_3 , _sage_const_7 ), len("abcdefg")))
show("native modulus literal", lambda: (inverse_mod(Mod(_sage_const_3 , _sage_const_7 ), 7 ), power_mod(Mod(_sage_const_3 , _sage_const_7 ), -_sage_const_3 , 7 )))
show("native moduli from a range", lambda: [inverse_mod(Mod(_sage_const_3 , _sage_const_7 ), m) for m in range(_sage_const_7 , _sage_const_9 )])
show("native modulus and a nonunit residue", lambda: inverse_mod(Mod(_sage_const_2 , _sage_const_14 ), int(_sage_const_7 )))
show("native modulus of a prime-field element", lambda: inverse_mod(GF(_sage_const_5 )(_sage_const_2 ), int(_sage_const_7 )))
show("native modulus of a prime-subfield element", lambda: inverse_mod(GF(_sage_const_9 , 'c')(_sage_const_2 ), int(_sage_const_7 )))
refuse("native modulus and a noninvertible lift", lambda: inverse_mod(Mod(_sage_const_3 , _sage_const_14 ), int(_sage_const_6 )))
refuse("native modulus outside the prime subfield", lambda: inverse_mod(GF(_sage_const_9 , 'c').gen(), int(_sage_const_7 )))

# Constants with a polynomial modulus.
G = GF(_sage_const_9 , 'c'); c = G.gen()
S = G['k']; k = S.gen()
show("extension-field constant modulo a variable", lambda: inverse_mod(S(c), k), True)
show("extension-field constant modulo a quadratic", lambda: inverse_mod(S(c), k**_sage_const_2 +c), True)
show("extension-field constant power", lambda: power_mod(c, _sage_const_5 , k**_sage_const_2 +c), True)
show("extension-field constant negative power", lambda: power_mod(c, -_sage_const_1 , k**_sage_const_2 +c), True)
show("prime-field constant modulo a quadratic", lambda: inverse_mod(GF(_sage_const_7 )(_sage_const_3 ), p**_sage_const_2 +_sage_const_1 ), True)
show("prime-field polynomial constant", lambda: inverse_mod(P(_sage_const_3 ), p**_sage_const_2 +_sage_const_1 ), True)
refuse("rational constant power", lambda: power_mod(QQ(_sage_const_3 )/_sage_const_2 , -_sage_const_3 , q**_sage_const_2 +_sage_const_1 ))
show("extension-field polynomial power", lambda: power_mod(k+c, _sage_const_5 , k**_sage_const_2 +c), True)
show("method with a modulus over the integers", lambda: S(k+c).inverse_mod(z), True)

# Zero exponents: 0 for the modulus 1 only.
show("zero exponent modulo a composite unit", lambda: power_mod(p+_sage_const_1 , _sage_const_0 , _sage_const_4 ), True)
show("zero exponent modulo zero in the base ring", lambda: power_mod(k+c, _sage_const_0 , _sage_const_7 ), True)
show("zero exponent modulo minus one", lambda: power_mod(p+_sage_const_1 , _sage_const_0 , -_sage_const_1 ), True)
show("zero exponent modulo a polynomial one", lambda: power_mod(p+_sage_const_1 , _sage_const_0 , P(_sage_const_1 )), True)
show("zero exponent of a constant", lambda: power_mod(GF(_sage_const_8 , 'b').gen(), _sage_const_0 , _sage_const_2 *z+_sage_const_1 ), True)
show("real power modulo one", lambda: power_mod(_sage_const_2p5 , _sage_const_5 , _sage_const_1 ), True)
show("real residues", lambda: crt(_sage_const_1p0 , _sage_const_2 , _sage_const_3 , _sage_const_5 ), True)

# Numbers that are not integers, and rings without a common parent.
refuse("transcendental modulus", lambda: inverse_mod(_sage_const_2 , pi))
refuse("transcendental exponent", lambda: power_mod(_sage_const_2 , pi, _sage_const_7 ))
refuse("transcendental remainder", lambda: Mod(_sage_const_2 , _sage_const_6 ) % pi)
refuse("algebraic exponent", lambda: power_mod(_sage_const_2 , sqrt(_sage_const_2 ), _sage_const_7 ))
refuse("constant to integer", lambda: Integer(pi))
refuse("negative real expression to integer", lambda: Integer(-exp(_sage_const_1 )))
refuse("half as an expression to integer", lambda: Integer(SR(QQ(_sage_const_1 )/_sage_const_2 )))
show("integral expressions to integer", lambda: (Integer(SR(_sage_const_6 )), Integer(sqrt(SR(_sage_const_4 )))), False)
refuse("polynomial power modulo another ring", lambda: power_mod(k+c, _sage_const_5 , z**_sage_const_2 +_sage_const_1 ))
refuse("polynomial inverse modulo another variable", lambda: P(_sage_const_3 ).inverse_mod(z**_sage_const_2 +_sage_const_1 ))
refuse("number-field polynomial inverse power modulo a real", lambda: power_mod(y+_sage_const_1 , -_sage_const_1 , _sage_const_7p0 ))
refuse("string base", lambda: power_mod("3", _sage_const_5 , _sage_const_7 ))

# Residues and moduli that are fractions, and the sign of xgcd over the integers.
show("crt of a fraction and an integer", lambda: crt(_sage_const_1 /_sage_const_2 , _sage_const_1 , _sage_const_3 , _sage_const_4 ), True)
show("crt of an integer and a fraction", lambda: crt(_sage_const_1 , _sage_const_5 /_sage_const_3 , _sage_const_4 , _sage_const_7 ), True)
show("crt of a fraction with a common factor", lambda: crt(_sage_const_9 /_sage_const_2 , _sage_const_3 /_sage_const_2 , _sage_const_6 , _sage_const_4 ), True)
xgz = ZZ['z'].gen()
for f, g in ((xgz+_sage_const_1 , xgz**_sage_const_2 +_sage_const_3 ), (xgz**_sage_const_2 +_sage_const_3 , xgz+_sage_const_1 ), (_sage_const_2 *xgz+_sage_const_1 , _sage_const_3 *xgz**_sage_const_3 -xgz+_sage_const_5 ), (-xgz+_sage_const_4 , xgz**_sage_const_3 +xgz), (xgz**_sage_const_3 -_sage_const_2 , _sage_const_5 *xgz+_sage_const_7 ), (xgz-_sage_const_3 , -_sage_const_4 *xgz**_sage_const_3 +_sage_const_1 )):
    show("integral xgcd of %s and %s" % (f, g), lambda: xgcd(f, g), False)
show("prime-field element modulo the rational zero", lambda: inverse_mod(GF(_sage_const_5 )(-_sage_const_2 ), _sage_const_0 /_sage_const_1 ), True)
show("residue modulo a fraction", lambda: inverse_mod(Mod(_sage_const_5 , _sage_const_17 ), _sage_const_7 /_sage_const_2 ), True)
show("residue modulo the symbolic one", lambda: inverse_mod(Mod(_sage_const_5 , _sage_const_17 ), SR(_sage_const_1 )), True)
show("residue modulo a string", lambda: inverse_mod(Mod(_sage_const_5 , _sage_const_17 ), '19'), True)
for w in (RR(_sage_const_1 ), Mod(_sage_const_1 , _sage_const_19 ), GF(_sage_const_3 )(_sage_const_1 ), z**_sage_const_0 , AA(_sage_const_1 )):
    show("a residue, an element and a fraction modulo %s in %s" % (w, w.parent()), lambda: [inverse_mod(Mod(_sage_const_2 , _sage_const_6 ), w), inverse_mod(GF(_sage_const_9 , 'c').gen(), w), inverse_mod(QQ(_sage_const_2 )/_sage_const_3 , w)])
show("units of the integers as polynomials", lambda: [inverse_mod(z**_sage_const_0 , _sage_const_1 ), inverse_mod(-z**_sage_const_0 , _sage_const_2 ), inverse_mod(-z**_sage_const_0 , z**_sage_const_0 ), inverse_mod(_sage_const_3 *z**_sage_const_0 , _sage_const_2 ), inverse_mod(z+_sage_const_1 , _sage_const_1 )])
# Moduli of other types: a unit keeps its inverse.
K5 = QuadraticField(_sage_const_5 , 'w'); F9 = GF(_sage_const_9 , 'a')
for name, w in (("I", I), ("1+I", _sage_const_1 +I), ("w", K5.gen()), ("K5(2)", K5(_sage_const_2 )), ("a", F9.gen()), ("0 in GF(9)", F9(_sage_const_0 )), ("CC(1+I)", CC(_sage_const_1 +I)), ("CC(2)", CC(_sage_const_2 )), ("CDF(1+I)", CDF(_sage_const_1 +I)), ("a matrix", matrix(_sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ])), ("a zero matrix", matrix(_sage_const_2 , _sage_const_2 )), ("a real matrix", matrix(RDF, _sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ])), ("the ideal (7)", ZZ.ideal(_sage_const_7 )), ("float(7)", float(_sage_const_7 )), ("float(1)", float(_sage_const_1 )), ("b'7'", b'7')):
    show("a residue modulo %s" % name, lambda: inverse_mod(Mod(_sage_const_3 , _sage_const_7 ), w), True)
    show("a unit modulo 12, modulo %s" % name, lambda: inverse_mod(Mod(_sage_const_5 , _sage_const_12 ), w), True)
    show("an element of GF(9) modulo %s" % name, lambda: inverse_mod(GF(_sage_const_9 , 'c')(_sage_const_2 ), w), True)
# A residue modulo a constant of another ring: the integer the constant is.
QX = QQ['q']; KX = K5['n']; C1 = _sage_const_1p0 *I
for name, w in (("QQ['q'](7)", QX(_sage_const_7 )), ("QQ['q'](-7)", QX(-_sage_const_7 )), ("QQ['q'](1)", QX(_sage_const_1 )), ("ZZ['z'](7)", Z(_sage_const_7 )), ("RR['r'](7)", RR['r'](_sage_const_7 )), ("CC['c'](7)", CC['c'](_sage_const_7 )), ("K5['n'](7)", KX(_sage_const_7 )), ("QQ['q','w'](7)", QQ['q','w'](_sage_const_7 )), ("QQ[['t']](7)", QQ[['t']](_sage_const_7 )), ("Laurent 7", LaurentSeriesRing(QQ, 't')(_sage_const_7 )), ("CC(7)", CC(_sage_const_7 )), ("CC(-7)", CC(-_sage_const_7 )), ("CC(1)", CC(_sage_const_1 )), ("CDF(7)", CDF(_sage_const_7 )), ("RIF(7)", RIF(_sage_const_7 )), ("K5(7)", K5(_sage_const_7 )), ("GF(9)(1)", F9(_sage_const_1 )), ("GF(7)['p'](1)", GF(_sage_const_7 )['p'](_sage_const_1 ))):
    for a in (Mod(_sage_const_3 , _sage_const_7 ), GF(_sage_const_7 )(_sage_const_3 )):
        show("powers of an element of %s modulo %s" % (a.parent(), name), lambda: [[c, c.parent()] for c in [power_mod(a, k, w) for k in (-_sage_const_1 , -_sage_const_3 , _sage_const_0 , _sage_const_2 )]])
show("powers modulo a divisor", lambda: [[c, c.parent()] for c in [power_mod(Mod(_sage_const_3 , _sage_const_8 ), k, w) for w in (QX(_sage_const_8 ), QX(_sage_const_4 ), Z(_sage_const_4 ), CC(_sage_const_4 ), CDF(_sage_const_4 ), RIF(_sage_const_8 ), K5(_sage_const_8 )) for k in (-_sage_const_1 , -_sage_const_3 , _sage_const_0 , _sage_const_2 )]])
show("powers modulo the lift of an element of GF(9)", lambda: [power_mod(Mod(_sage_const_3 , _sage_const_8 ), k, F9(_sage_const_2 )) for k in (_sage_const_0 , _sage_const_2 )])
for name, w in (("QQ['q'](5)", QX(_sage_const_5 )), ("QQ['q'](14)", QX(_sage_const_14 )), ("QQ['q'](7/2)", QX(_sage_const_7 /_sage_const_2 )), ("CC(7.5)", CC(_sage_const_7p5 )), ("RR['r'](7.5)", RR['r'](_sage_const_7p5 )), ("CC(0, 1)", CC(_sage_const_0 , _sage_const_1 )), ("QQ[['t']]([7, 1])", QQ[['t']]([_sage_const_7 , _sage_const_1 ])), ("1.0*I", C1), ("GF(9)(2)", F9(_sage_const_2 )), ("GF(7)['p'](3)", GF(_sage_const_7 )['p'](_sage_const_3 ))):
    for a in (Mod(_sage_const_3 , _sage_const_7 ), GF(_sage_const_7 )(_sage_const_3 )):
        refuse("power of an element of %s modulo %s" % (a.parent(), name), lambda: power_mod(a, -_sage_const_1 , w))
for name, w in (("1.0*I", C1), ("1.0 + I", _sage_const_1p0 +I), ("2.0*I", _sage_const_2p0 *I), ("the continued fraction of 7", continued_fraction(_sage_const_7 )), ("the continued fraction of 1", continued_fraction(_sage_const_1 )), ("the continued fraction of 0", continued_fraction(_sage_const_0 ))):
    show("inverses modulo %s" % name, lambda: [[c, c.parent()] for c in [inverse_mod(a, w) for a in (Mod(_sage_const_3 , _sage_const_7 ), Mod(_sage_const_3 , _sage_const_8 ), Mod(_sage_const_2 , _sage_const_9 ), GF(_sage_const_9 , 'c')(_sage_const_2 ))]])
# Continued fractions as moduli: an element among the partial quotients is refused.
for name, w in (("7/2", _sage_const_7 /_sage_const_2 ), ("5/3", _sage_const_5 /_sage_const_3 ), ("-7/2", -_sage_const_7 /_sage_const_2 ), ("1/2", _sage_const_1 /_sage_const_2 )):
    show("an inverse modulo the continued fraction of %s" % name, lambda: [[c, c.parent()] for c in [inverse_mod(a, continued_fraction(w)) for a in (Mod(_sage_const_6 , _sage_const_7 ), Mod(_sage_const_4 , _sage_const_15 ), Mod(_sage_const_5 , _sage_const_12 ), GF(_sage_const_9 , 'c').gen())]])
    for a in (Mod(_sage_const_1 , _sage_const_7 ), Mod(_sage_const_3 , _sage_const_7 ), GF(_sage_const_7 )(_sage_const_1 ), GF(_sage_const_9 , 'c')(_sage_const_2 )):
        refuse("an inverse of %s in %s modulo the continued fraction of %s" % (a, a.parent(), name), lambda: [inverse_mod(a, continued_fraction(w))])
for a in (Mod(_sage_const_1 , _sage_const_7 ), GF(_sage_const_7 )(_sage_const_1 ), Mod(_sage_const_6 , _sage_const_7 ), Mod(_sage_const_3 , _sage_const_7 )):
    refuse("an inverse of %s modulo None" % a, lambda: [inverse_mod(a, None), inverse_mod(a, None).parent()])
for name, w in (("AA(7)", AA(_sage_const_7 )), ("RDF(7)", RDF(_sage_const_7 )), ("SR(7)", SR(_sage_const_7 ))):
    for a in (QQbar(_sage_const_3 ), RDF(_sage_const_4 )):
        refuse("an inverse of %s modulo %s" % (a, name), lambda: inverse_mod(a, w))
# Powers of inexact numbers: a unit of a polynomial ring over its field, or 0.
QR = QQ['q']; RP = RR['r']
for a in (_sage_const_3p0 , -_sage_const_2p5 , RDF(_sage_const_3 ), CC(_sage_const_3 ), CC(_sage_const_1 , _sage_const_2 ), RealField(_sage_const_100 )(_sage_const_3 ), _sage_const_0p0 ):
    for name, w in (("q", QR.gen()), ("r", RP.gen()), ("QQ['q'](7)", QR(_sage_const_7 )), ("RR['r'](7/2)", RP(_sage_const_7 /_sage_const_2 )), ("QQ['q'](1)", QR(_sage_const_1 ))):
        for k in (_sage_const_0 , _sage_const_1 , _sage_const_2 , -_sage_const_1 ):
            refuse("power_mod of %s, exponent %s, modulo %s" % (a, k, name), lambda: power_mod(a, k, w))
    for name, w in (("AA(7)", AA(_sage_const_7 )), ("QuadraticField(2)(7)", QuadraticField(_sage_const_2 )(_sage_const_7 )), ("RR(1)", RR(_sage_const_1 )), ("7", _sage_const_7 )):
        for k in (_sage_const_0 , _sage_const_1 , _sage_const_2 ):
            refuse("power_mod of %s, exponent %s, modulo %s" % (a, k, name), lambda: power_mod(a, k, w))
# p-adic numbers: the digits below the valuation of the modulus. (Other numbers with a field of their own: refused, or a unit.)
for a in (Zp(_sage_const_7 )(_sage_const_3 ), Zp(_sage_const_7 )(_sage_const_7 ), Zp(_sage_const_5 )(_sage_const_2 ), Qp(_sage_const_5 )(_sage_const_3 ), Qp(_sage_const_5 )(_sage_const_1 /_sage_const_5 )):
    for name, w in (("7", _sage_const_7 ), ("1", _sage_const_1 ), ("-7", -_sage_const_7 ), ("49", _sage_const_49 ), ("7/1", _sage_const_7 /_sage_const_1 ), ("1/1", _sage_const_1 /_sage_const_1 ), ("Zp(7)(7)", Zp(_sage_const_7 )(_sage_const_7 )), ("Qp(5)(7)", Qp(_sage_const_5 )(_sage_const_7 ))):
        refuse("powers of %s in %s modulo %s" % (a, a.parent(), name), lambda: [power_mod(a, k, w) for k in (_sage_const_0 , _sage_const_1 , _sage_const_5 )])
for a in (Zp(_sage_const_7 )(_sage_const_3 ), QQbar(_sage_const_3 ), RDF(_sage_const_4 ), CC(_sage_const_4 )):
    for name, w in (("7", _sage_const_7 ), ("1", _sage_const_1 ), ("7/1", _sage_const_7 /_sage_const_1 ), ("7/2", _sage_const_7 /_sage_const_2 ), ("I", I)):
        refuse("the inverse of %s in %s modulo %s" % (a, a.parent(), name), lambda: inverse_mod(a, w))
for w in (Zp(_sage_const_7 )(_sage_const_7 ), Qp(_sage_const_5 )(_sage_const_7 ), AA(_sage_const_7 ), QQbar(_sage_const_7 )):
    refuse("powers of integers and fractions modulo %s in %s" % (w, w.parent()), lambda: [power_mod(_sage_const_3 , k, w) for k in (_sage_const_0 , _sage_const_1 , _sage_const_2 )])
    refuse("a negative power of 3.0 modulo %s in %s" % (w, w.parent()), lambda: power_mod(_sage_const_3p0 , -_sage_const_2 , w))