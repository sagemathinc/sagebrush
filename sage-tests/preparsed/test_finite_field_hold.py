# Generated from ../test_finite_field_hold.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_80 = Integer(80); _sage_const_53 = Integer(53); _sage_const_8 = Integer(8); _sage_const_15 = Integer(15); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_16 = Integer(16)
import sys
sys.tracebacklimit = int(_sage_const_0 )
import pickle

def check(label, f, message=False):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__ + (": " + str(e) if message else ""))

try:
    from sage_plot import show as plot_show
except ImportError:
    plot_show = show
check("01 plotting show", lambda: plot_show(_sage_const_1 , _sage_const_2 ))

P = GF(_sage_const_9 , 'a')
F = GF(_sage_const_9 , 'a', impl='pari_ffelt')
check("02 pari alias", lambda: GF(_sage_const_9 , 'a', impl='pari'))
check("02 pari alias is distinct", lambda: GF(_sage_const_9 , 'a', impl='pari') is not F)
check("02 explicit prime backend", lambda: GF(_sage_const_7 , impl='givaro'))
check("02 explicit prime backend is distinct", lambda: GF(_sage_const_7 , impl='givaro') is not GF(_sage_const_7 ))
check("02 givaro zero log", lambda: GF(_sage_const_7 , impl='givaro')(_sage_const_0 ).log(_sage_const_1 ))
check("02 pari needs extension", lambda: GF(_sage_const_7 , impl='pari'))
check("03 pari list reduction", lambda: F([_sage_const_0 , _sage_const_0 , _sage_const_1 ]))
check("03 pari custom modulus", lambda: GF(_sage_const_9 , 'b', modulus=[_sage_const_1 , _sage_const_0 , _sage_const_1 ], impl='pari')([_sage_const_1 , _sage_const_0 , _sage_const_1 ]))
check("03 givaro list bounds", lambda: P([_sage_const_0 , _sage_const_0 , _sage_const_1 ]), message=True)
check("03 ntl list bounds", lambda: GF(_sage_const_4 , 'a', impl='ntl')([_sage_const_0 , _sage_const_0 , _sage_const_1 ]), message=True)

def pickle_roundtrip(field):
    return pickle.loads(pickle.dumps(field))

check("03 pickled pari_ffelt", lambda: pickle_roundtrip(F)([_sage_const_0 , _sage_const_0 , _sage_const_1 ]))
check("03 pickled pari alias", lambda: pickle_roundtrip(GF(_sage_const_9 , 'a', impl='pari'))([_sage_const_0 , _sage_const_0 , _sage_const_1 ]))
check("03 pickled pari alias identity", lambda: pickle_roundtrip(GF(_sage_const_9 , 'a', impl='pari')) is GF(_sage_const_9 , 'a', impl='pari'))
check("03 pickled pari modulus", lambda: pickle_roundtrip(GF(_sage_const_9 , 'b', modulus=[_sage_const_1 , _sage_const_0 , _sage_const_1 ], impl='pari'))([_sage_const_0 , _sage_const_0 , _sage_const_1 ]))
check("03 pickled pari prefix", lambda: pickle_roundtrip(GF(_sage_const_9 , prefix='w', impl='pari_ffelt'))([_sage_const_0 , _sage_const_0 , _sage_const_1 ]))
# Sage 10.10 requires an explicit name with a custom modulus. The prefix-only
# constructor is a Sagebrush compatibility case, followed by the Sage oracle row.
check("03 pickled pari modulus with prefix", lambda: pickle_roundtrip(GF(_sage_const_9 , modulus=[_sage_const_2 , _sage_const_2 , _sage_const_1 ], prefix='w', impl='pari_ffelt')).gen())
check("03 pickled pari modulus with explicit name", lambda: pickle_roundtrip(GF(_sage_const_9 , 'w2', modulus=[_sage_const_2 , _sage_const_2 , _sage_const_1 ], impl='pari_ffelt')).gen())

check("04 real precision all", lambda: sqrt(RR(_sage_const_2 ), prec=_sage_const_80 , all=True))
check("04 real default precision all", lambda: sqrt(RR(_sage_const_2 ), prec=_sage_const_53 , all=True))
check("04 multiprecision all", lambda: sqrt(RealField(_sage_const_80 )(_sage_const_2 ), all=True))
check("04 real precision zero", lambda: sqrt(RR(_sage_const_0 ), prec=_sage_const_80 , all=True))
check("04 real precision complex", lambda: sqrt(RR(-_sage_const_2 ), prec=_sage_const_80 , extend=False, all=True))
check("04 negative infinity roots", lambda: sqrt(RR('-infinity'), prec=_sage_const_80 , all=True))
check("04 negative infinity principal root", lambda: sqrt(RR('-infinity'), prec=_sage_const_80 ))
check("04 negative infinity real-only", lambda: RealField(_sage_const_80 )('-infinity').sqrt(extend=False, all=True))
check("04 positive infinity roots", lambda: sqrt(RR('+infinity'), prec=_sage_const_80 , all=True))
check("04 NaN roots", lambda: sqrt(RR('NaN'), prec=_sage_const_80 , all=True))
check("04 extension field constant", lambda: sqrt(P(_sage_const_2 ), prec=_sage_const_80 ))
check("04 extension field zero", lambda: sqrt(P(_sage_const_0 ), prec=_sage_const_80 , all=True))
check("04 extension field nonconstant", lambda: sqrt(P.gen(), prec=_sage_const_80 ))

check("05 checked modular zero order", lambda: GF(_sage_const_7 )(_sage_const_4 ).log(_sage_const_2 , order=_sage_const_0 , check=True))
check("05 unchecked modular zero order", lambda: GF(_sage_const_7 )(_sage_const_4 ).log(_sage_const_2 , order=_sage_const_0 , check=False))
check("05 unchecked pari order excludes element", lambda: F(_sage_const_2 ).log(F.gen(), order=_sage_const_1 , check=False), message=True)
check("05 checked pari order", lambda: F(_sage_const_2 ).log(F.gen(), order=_sage_const_8 , check=True))
check("05 unchecked pari order", lambda: F(_sage_const_2 ).log(F.gen(), order=_sage_const_8 , check=False))
check("05 checked givaro zero order", lambda: P(_sage_const_2 ).log(P.gen(), order=_sage_const_0 , check=True))

check("07 composite unknown algorithm", lambda: Zmod(_sage_const_15 )(_sage_const_4 ).nth_root(_sage_const_2 , algorithm='bad'), message=True)
check("07 composite higher exponent unknown algorithm", lambda: Zmod(_sage_const_15 )(_sage_const_4 ).nth_root(_sage_const_6 , algorithm='bad'), message=True)
check("07 composite inverse unknown algorithm", lambda: Zmod(_sage_const_15 )(_sage_const_4 ).nth_root(-_sage_const_2 , algorithm='bad'), message=True)
check("07 composite supported algorithm", lambda: Zmod(_sage_const_15 )(_sage_const_4 ).nth_root(_sage_const_2 , algorithm='Johnston')**_sage_const_2  == _sage_const_4 )
check("07 composite trivial local roots", lambda: Zmod(_sage_const_15 )(_sage_const_1 ).nth_root(_sage_const_2 , algorithm='bad', all=True))
check("07 composite no roots", lambda: Zmod(_sage_const_15 )(_sage_const_2 ).nth_root(_sage_const_2 , algorithm='bad', all=True))

x = PolynomialRing(P, 'x').gen()
check("08 extension polynomial roots in integers", lambda: x.roots(ZZ))
check("08 extension polynomial roots in different characteristic", lambda: x.roots(GF(_sage_const_7 )))
check("08 extension polynomial multiplicity", lambda: (x**_sage_const_2 ).roots(ZZ))
check("08 extension polynomial coefficient lift", lambda: ((x + _sage_const_2 )**_sage_const_2 ).roots(ZZ))
check("08 extension polynomial lift without multiplicity", lambda: ((x + _sage_const_2 )**_sage_const_2 ).roots(GF(_sage_const_7 ), multiplicities=False))
check("08 extension polynomial nonconstant coefficient", lambda: (x + P.gen()).roots(GF(_sage_const_7 )))
check("08 extension polynomial roots in prime subfield", lambda: (x*(x - P.gen())).roots(GF(_sage_const_3 )))

check("09 quadratic quotient modulus", lambda: Zmod(_sage_const_8 )(_sage_const_3 ).sqrt().parent().modulus())
check("09 quadratic quotient modulus parent", lambda: Zmod(_sage_const_8 )(_sage_const_3 ).sqrt().parent().modulus().parent())

import copy
N4 = GF(_sage_const_4 , 'a', impl='ntl')
check("10 ntl deepcopy", lambda: copy.deepcopy(N4.gen()) == N4.gen())
check("10 ntl pickled field", lambda: pickle.loads(pickle.dumps(N4)) is N4)
xm = PolynomialRing(GF(_sage_const_3 ), 'x').gen()
M = GF(_sage_const_9 , 'a', modulus=xm**_sage_const_2  + _sage_const_1 )
check("10 own modulus deepcopy", lambda: (copy.deepcopy(M.gen())**_sage_const_2 , copy.deepcopy(M) is M))
check("10 prefix field deepcopy", lambda: copy.deepcopy(GF(_sage_const_16 , prefix='w').gen()) == GF(_sage_const_16 , prefix='w').gen())
check("10 pari into default", lambda: GF(_sage_const_9 , 'a')(F.gen()))
check("10 pari into another name", lambda: GF(_sage_const_9 , 'b')(F.gen()))
check("10 pari into another modulus", lambda: M(F.gen() + _sage_const_1 ))
check("10 default into pari", lambda: F(P.gen()))
check("10 ntl into default", lambda: GF(_sage_const_16 , 'a')(GF(_sage_const_16 , 'a', impl='ntl').gen()))