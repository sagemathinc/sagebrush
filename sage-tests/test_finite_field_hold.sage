import sys
sys.tracebacklimit = int(0)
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
check("01 plotting show", lambda: plot_show(1, 2))

P = GF(9, 'a')
F = GF(9, 'a', impl='pari_ffelt')
check("02 pari alias", lambda: GF(9, 'a', impl='pari'))
check("02 pari alias is distinct", lambda: GF(9, 'a', impl='pari') is not F)
check("02 explicit prime backend", lambda: GF(7, impl='givaro'))
check("02 explicit prime backend is distinct", lambda: GF(7, impl='givaro') is not GF(7))
check("02 givaro zero log", lambda: GF(7, impl='givaro')(0).log(1))
check("02 pari needs extension", lambda: GF(7, impl='pari'))
check("03 pari list reduction", lambda: F([0, 0, 1]))
check("03 pari custom modulus", lambda: GF(9, 'b', modulus=[1, 0, 1], impl='pari')([1, 0, 1]))
check("03 givaro list bounds", lambda: P([0, 0, 1]), message=True)
check("03 ntl list bounds", lambda: GF(4, 'a', impl='ntl')([0, 0, 1]), message=True)

def pickle_roundtrip(field):
    return pickle.loads(pickle.dumps(field))

check("03 pickled pari_ffelt", lambda: pickle_roundtrip(F)([0, 0, 1]))
check("03 pickled pari alias", lambda: pickle_roundtrip(GF(9, 'a', impl='pari'))([0, 0, 1]))
check("03 pickled pari alias identity", lambda: pickle_roundtrip(GF(9, 'a', impl='pari')) is GF(9, 'a', impl='pari'))
check("03 pickled pari modulus", lambda: pickle_roundtrip(GF(9, 'b', modulus=[1, 0, 1], impl='pari'))([0, 0, 1]))
check("03 pickled pari prefix", lambda: pickle_roundtrip(GF(9, prefix='w', impl='pari_ffelt'))([0, 0, 1]))
# Sage 10.10 requires an explicit name with a custom modulus. The prefix-only
# constructor is a Sagebrush compatibility case, followed by the Sage oracle row.
check("03 pickled pari modulus with prefix", lambda: pickle_roundtrip(GF(9, modulus=[2, 2, 1], prefix='w', impl='pari_ffelt')).gen())
check("03 pickled pari modulus with explicit name", lambda: pickle_roundtrip(GF(9, 'w2', modulus=[2, 2, 1], impl='pari_ffelt')).gen())

check("04 real precision all", lambda: sqrt(RR(2), prec=80, all=True))
check("04 real default precision all", lambda: sqrt(RR(2), prec=53, all=True))
check("04 multiprecision all", lambda: sqrt(RealField(80)(2), all=True))
check("04 real precision zero", lambda: sqrt(RR(0), prec=80, all=True))
check("04 real precision complex", lambda: sqrt(RR(-2), prec=80, extend=False, all=True))
check("04 negative infinity roots", lambda: sqrt(RR('-infinity'), prec=80, all=True))
check("04 negative infinity principal root", lambda: sqrt(RR('-infinity'), prec=80))
check("04 negative infinity real-only", lambda: RealField(80)('-infinity').sqrt(extend=False, all=True))
check("04 positive infinity roots", lambda: sqrt(RR('+infinity'), prec=80, all=True))
check("04 NaN roots", lambda: sqrt(RR('NaN'), prec=80, all=True))
check("04 extension field constant", lambda: sqrt(P(2), prec=80))
check("04 extension field zero", lambda: sqrt(P(0), prec=80, all=True))
check("04 extension field nonconstant", lambda: sqrt(P.gen(), prec=80))

check("05 checked modular zero order", lambda: GF(7)(4).log(2, order=0, check=True))
check("05 unchecked modular zero order", lambda: GF(7)(4).log(2, order=0, check=False))
check("05 unchecked pari order excludes element", lambda: F(2).log(F.gen(), order=1, check=False), message=True)
check("05 checked pari order", lambda: F(2).log(F.gen(), order=8, check=True))
check("05 unchecked pari order", lambda: F(2).log(F.gen(), order=8, check=False))
check("05 checked givaro zero order", lambda: P(2).log(P.gen(), order=0, check=True))

check("07 composite unknown algorithm", lambda: Zmod(15)(4).nth_root(2, algorithm='bad'), message=True)
check("07 composite higher exponent unknown algorithm", lambda: Zmod(15)(4).nth_root(6, algorithm='bad'), message=True)
check("07 composite inverse unknown algorithm", lambda: Zmod(15)(4).nth_root(-2, algorithm='bad'), message=True)
check("07 composite supported algorithm", lambda: Zmod(15)(4).nth_root(2, algorithm='Johnston')**2 == 4)
check("07 composite trivial local roots", lambda: Zmod(15)(1).nth_root(2, algorithm='bad', all=True))
check("07 composite no roots", lambda: Zmod(15)(2).nth_root(2, algorithm='bad', all=True))

x = PolynomialRing(P, 'x').gen()
check("08 extension polynomial roots in integers", lambda: x.roots(ZZ))
check("08 extension polynomial roots in different characteristic", lambda: x.roots(GF(7)))
check("08 extension polynomial multiplicity", lambda: (x**2).roots(ZZ))
check("08 extension polynomial coefficient lift", lambda: ((x + 2)**2).roots(ZZ))
check("08 extension polynomial lift without multiplicity", lambda: ((x + 2)**2).roots(GF(7), multiplicities=False))
check("08 extension polynomial nonconstant coefficient", lambda: (x + P.gen()).roots(GF(7)))
check("08 extension polynomial roots in prime subfield", lambda: (x*(x - P.gen())).roots(GF(3)))

check("09 quadratic quotient modulus", lambda: Zmod(8)(3).sqrt().parent().modulus())
check("09 quadratic quotient modulus parent", lambda: Zmod(8)(3).sqrt().parent().modulus().parent())

import copy
N4 = GF(4, 'a', impl='ntl')
check("10 ntl deepcopy", lambda: copy.deepcopy(N4.gen()) == N4.gen())
check("10 ntl pickled field", lambda: pickle.loads(pickle.dumps(N4)) is N4)
xm = PolynomialRing(GF(3), 'x').gen()
M = GF(9, 'a', modulus=xm**2 + 1)
check("10 own modulus deepcopy", lambda: (copy.deepcopy(M.gen())**2, copy.deepcopy(M) is M))
check("10 prefix field deepcopy", lambda: copy.deepcopy(GF(16, prefix='w').gen()) == GF(16, prefix='w').gen())
check("10 pari into default", lambda: GF(9, 'a')(F.gen()))
check("10 pari into another name", lambda: GF(9, 'b')(F.gen()))
check("10 pari into another modulus", lambda: M(F.gen() + 1))
check("10 default into pari", lambda: F(P.gen()))
check("10 ntl into default", lambda: GF(16, 'a')(GF(16, 'a', impl='ntl').gen()))
