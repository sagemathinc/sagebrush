# Polynomial factorization compatibility rows from Sage 10.10.
def show(label, result):
    try:
        print(label, result())
    except Exception as e:
        print(label, type(e).__name__)

Z = ZZ['x']
Q = QQ['x']
P = GF(7)['x']
x = Z.gen()
q = Q.gen()
p = P.gen()
K = NumberField(q**2 - 5, 'a')
N = NumberField(q**3 - 2, 'b')['x']

def content_row(f):
    result = f.factor()
    return ([(str(g), e) for g, e in result], result.value() == f)

show("02 content", lambda: content_row(ZZ(65537) * ZZ(65539)**63 * x))
show("02 negative content", lambda: content_row(-ZZ(65543) * ZZ(65539)**66 * x))
show("03 dictionary", lambda: Q({1: 1}).factor())
show("03 dictionary holes", lambda: Q({0: -1, 2: 1, 100: 0}).factor())
show("03 finite dictionary", lambda: P({1: 1}).factor())
show("03 number field dictionary", lambda: N({1: 1}).factor())
show("03 sparse ring arithmetic", lambda: (PolynomialRing(QQ, 'x', sparse=True)({6: 1, 0: -1}).factor(), (PolynomialRing(ZZ, 'x', sparse=True).gen() + 1)^3))
show("04 nonintegral scalar", lambda: Z(QQ(1)/2).factor())
show("04 nonintegral list", lambda: Z([QQ(1)/2, 1]).factor())
show("04 nonintegral polynomial", lambda: Z(q + QQ(1)/2).factor())
show("04 integral list", lambda: Z([QQ(2), 1]).factor())
show("04 arithmetic promotion", lambda: (x + QQ(1)/2).parent() == Q)
show("05 modular coefficient", lambda: Q([GF(7)(2), 1]).factor())
show("05 composite residue", lambda: Q([Integers(8)(-1), 1]).factor())
show("05 extension coefficient", lambda: Q([GF(9, 'j')(2), 1]).factor())
show("06 zero ZZ", lambda: Z(0).factor())
show("06 zero QQ", lambda: Q(0).factor())
show("06 zero GF", lambda: P(0).factor())
show("06 zero extension", lambda: GF(9, 'j')['x'](0).factor())
show("07 proof method", lambda: N.gen().factor(proof=False))
show("07 global proof", lambda: factor(x, proof=True))
show("07 global unknown", lambda: factor(x, audit_unknown=True))
show("07 method unknown", lambda: p.factor(audit_unknown=True))
u = K['u'].gen()
show("08 relative field", lambda: K.extension(u**2 - K.gen(), 'c')['x'].gen().factor())
show("09 QQ unit", lambda: q.factor().unit().parent() is QQ)
show("09 ZZ unit", lambda: x.factor().unit().parent() is Z)
show("09 ZZ content parent", lambda: (2*x).factor()[0][0].parent() is Z)
show("09 ZZ constant factor", lambda: Z(2).factor()[0][0].parent() is ZZ)
show("10 universe", lambda: p.factor().universe() is P)
show("10 constant value parent", lambda: P(1).factor().value().parent() is GF(7))
show("10 constant aliases", lambda: (P(3).factor().prod().parent() is GF(7),
                                    P(3).factor().expand().parent() is GF(7)))
show("10 polynomial value parent", lambda: (2*p).factor().value().parent() is P)
show("11 infinity", lambda: Q(float('inf')).factor())
show("11 negative infinity", lambda: Q([float('-inf'), 1]).factor())
show("11 nan", lambda: Q(float('nan')).factor())
show("11 finite float", lambda: Q([float('0.1'), 1])[0])

# a string's integers exact; keywords and proof= passed along; a constant's universe; a float exponent
show("12 string rational", lambda: Q('9007199254740993/9007199254740992'))
show("12 string polynomial", lambda: (Q('x + 1/2'), Q('x^2 + 3*x/4')))
class _Factors:
    def factor(self, *, proof, audit):
        return (proof, audit)
show("12 global proof passed", lambda: factor(_Factors(), proof=False, audit=10))
show("12 extension keyword", lambda: factor(GF(9, 'j')['x'].gen(), audit_unknown=True))
show("12 constant universe", lambda: P(3).factor().universe())
show("12 float exponent", lambda: Q({2.5: 1}))

# (the Codex review's rows) a 1-tuple exponent; QQ's truncated exponents, the last key winning; other bases'
# integer exponents; a fractional power; a constant's primes in order; proof= passed to an object's factor()
show("13 tuple exponent", lambda: (Z({(2,): 1}), N({(2,): 1})))
show("13 QQ truncated exponents", lambda: (Q({2.5: 3, 2: 0}), Q({2: 0, 2.5: 3}), Q({QQ(5)/2: 1})))
show("13 ZZ float exponent", lambda: Z({2.5: 1}))
show("13 GF float exponent", lambda: P({2.5: 1}))
show("13 fractional power", lambda: Q('x^(1/2)'))
show("13 fractional power op", lambda: q^(QQ(1)/3))
show("13 constant order", lambda: list(Z(12).factor()))
class _Kw:
    def factor(self, **kw):
        return sorted(kw.items())
show("13 proof passed", lambda: (factor(_Kw()), factor(_Kw(), proof=False), factor(_Kw(), proof=True, audit=10)))
show("13 proof refused by the method", lambda: factor(p, proof=False))

show("14 symbolic inexact conversion", lambda: RR['t']((SR.var('t')^2 + 1)^2))
show("14 GF(2) keyword", lambda: factor(GF(2)['x'].gen(), audit_unknown=True))
show("14 largest word prime keyword", lambda: factor(GF(18446744073709551557)['x'].gen(), audit_unknown=True))
show("14 first wider prime keyword", lambda: factor(GF(18446744073709551629)['x'].gen(), audit_unknown=True))
show("14 wide prime keyword", lambda: factor(GF(2^127 - 1)['x'].gen(), audit_unknown=True))
show("14 QQ tuple exponent", lambda: Q({(2,): 1}))
show("14 QQ string exponent", lambda: Q({'2': 1}))
show("14 GF(7) tuple exponent", lambda: P({(2,): 1}))
show("14 extension tuple exponent", lambda: GF(9, 'j')['x']({(2,): 1}))
show("14 wide prime tuple exponent", lambda: GF(2^127 - 1)['x']({(2,): 1}))
show("14 square root", lambda: Q('(x^2)^(1/2)'))
show("14 signed square root", lambda: Q('((x^2 - x)^2)^(1/2)'))
show("14 rational power", lambda: Q('(4*x^2)^(3/2)'))
show("14 odd root", lambda: Q('((-x)^3)^(1/3)'))
show("14 non-perfect root", lambda: Q('(2*x^2)^(1/2)'))
show("14 decimal exponent", lambda: Q('x^2.5'))
show("14 integral decimal exponent", lambda: Q('x^2.0'))
show("14 float exponent operator", lambda: q**float('2.5'))
show("14 proof delegation result", lambda: factor(_Factors(), proof=True, audit=10))
show("14 scientific notation", lambda: Q('x + 1e-3'))
show("14 signed scientific notation", lambda: Q('1E+3'))
