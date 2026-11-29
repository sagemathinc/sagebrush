# Integers and rationals as Sage 10.10 (audit B93 P1s): signed digits and bits (padto), divisors of a rational,
# factor of a real number, factor with limit= and its algorithm check, is_prime of a field element, xgcd of a list
# (empty, signs) and over the reals (RDF, RR), binomial with a rational lower argument.
def show0(label, f):
    try:
        v = f()
        P = str(parent(v)) if not isinstance(v, (tuple, list)) else type(v).__name__
        # (a ring's or field's name; the classes' own names differ between the systems)
        print(label, "|", repr(v), "|", P if ("Ring" in P or "Field" in P or P in ("tuple", "list")) else "-")
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).split("\n")[0])
import warnings
warnings.simplefilter("ignore")
rows = [
 ("ZZ(-1).digits()", lambda: ZZ(-1).digits()), ("ZZ(-1).bits()", lambda: ZZ(-1).bits()), ("ZZ(-123).digits()", lambda: ZZ(-123).digits()),
 ("ZZ(-6).bits()", lambda: ZZ(-6).bits()), ("ZZ(-123).digits(16)", lambda: ZZ(-123).digits(16)), ("ZZ(-5).digits(2)", lambda: ZZ(-5).digits(2)),
 ("ZZ(-10).digits(10, padto=4)", lambda: ZZ(-10).digits(10, padto=4)), ("ZZ(0).digits()", lambda: ZZ(0).digits()), ("ZZ(0).bits()", lambda: ZZ(0).bits()),
 ("divisors(QQ(3)/2)", lambda: divisors(QQ(3)/2)), ("divisors(QQ(12)/5)", lambda: divisors(QQ(12)/5)), ("divisors(QQ(-6))", lambda: divisors(QQ(-6))),
 ("divisors(QQ(4))", lambda: divisors(QQ(4))), ("divisors(QQ(1)/2)", lambda: divisors(QQ(1)/2)),
 ("factor(float(1.5))", lambda: factor(float(1.5))), ("factor(float(6))", lambda: factor(float(6))), ("factor(1.5)", lambda: factor(1.5)),
 ("factor(ZZ(49), limit=2)", lambda: factor(ZZ(49), limit=2)), ("factor(ZZ(98), limit=2)", lambda: factor(ZZ(98), limit=2)),
 ("factor(ZZ(98), limit=7)", lambda: factor(ZZ(98), limit=7)), ("factor(ZZ(98), limit=6)", lambda: factor(ZZ(98), limit=6)),
 ("factor(ZZ(2*3*5*7*11*13), limit=5)", lambda: factor(ZZ(2*3*5*7*11*13), limit=5)), ("factor(ZZ(12), limit=1)", lambda: factor(ZZ(12), limit=1)),
 ("factor(ZZ(12), limit=0)", lambda: factor(ZZ(12), limit=0)), ("factor(next_prime(10^40), limit=10^9)", lambda: factor(next_prime(10^40), limit=10^9)),
 ("factor(2^4*next_prime(10^6)*next_prime(10^7), limit=10^6+100)", lambda: factor(2^4*next_prime(10^6)*next_prime(10^7), limit=10^6+100)),
 ("factor(next_prime(2^21)*next_prime(2^40), limit=2^22)", lambda: factor(next_prime(2^21)*next_prime(2^40), limit=2^22)),
 ("factor(next_prime(2^21)^2*next_prime(2^30)*next_prime(2^40), limit=2^25)", lambda: factor(next_prime(2^21)^2*next_prime(2^30)*next_prime(2^40), limit=2^25)), ("factor(ZZ(-98), limit=2)", lambda: factor(ZZ(-98), limit=2)),
 ("list(factor(ZZ(98), limit=2))", lambda: list(factor(ZZ(98), limit=2))), ("factor(ZZ(12), algorithm='nope')", lambda: factor(ZZ(12), algorithm='nope')),
 ("factor(ZZ(12), algorithm='pari')", lambda: factor(ZZ(12), algorithm='pari')), ("factor(ZZ(12), algorithm='kash')", lambda: factor(ZZ(12), algorithm='kash')),
 ("factor(ZZ(12), algorithm='magma')", lambda: factor(ZZ(12), algorithm='magma')), ("factor(ZZ(12), algorithm='ecm')", lambda: factor(ZZ(12), algorithm='ecm')),
 ("factor(ZZ(12), algorithm='flint')", lambda: factor(ZZ(12), algorithm='flint')), ("factor(ZZ(12), algorithm='qsieve')", lambda: factor(ZZ(12), algorithm='qsieve')),
 ("is_prime(Mod(2,3))", lambda: is_prime(Mod(2,3))), ("is_prime(Mod(2,4))", lambda: is_prime(Mod(2,4))), ("is_prime(Mod(0,3))", lambda: is_prime(Mod(0,3))),
 ("is_prime(QQ(2))", lambda: is_prime(QQ(2))), ("is_prime(GF(5)(2))", lambda: is_prime(GF(5)(2))), ("is_prime(Mod(3,6))", lambda: is_prime(Mod(3,6))),
 ("is_prime(Mod(2,6))", lambda: is_prime(Mod(2,6))), ("is_prime(2.0)", lambda: is_prime(2.0)), ("is_prime(int(7))", lambda: is_prime(int(7))),
 ("xgcd([ZZ(-1)])", lambda: xgcd([ZZ(-1)])), ("xgcd([])", lambda: xgcd([])), ("xgcd([ZZ(4)])", lambda: xgcd([ZZ(4)])), ("xgcd([ZZ(-4), ZZ(6)])", lambda: xgcd([ZZ(-4), ZZ(6)])),
 ("xgcd([ZZ(4), ZZ(6), ZZ(9)])", lambda: xgcd([ZZ(4), ZZ(6), ZZ(9)])), ("xgcd([ZZ(0)])", lambda: xgcd([ZZ(0)])), ("xgcd(ZZ(-4), ZZ(6))", lambda: xgcd(ZZ(-4), ZZ(6))),
 ("xgcd(float(0.5), ZZ(1))", lambda: xgcd(float(0.5), ZZ(1))), ("xgcd(ZZ(1), float(0.5))", lambda: xgcd(ZZ(1), float(0.5))), ("xgcd(float(2), float(3))", lambda: xgcd(float(2), float(3))),
 ("xgcd(QQ(1)/2, ZZ(1))", lambda: xgcd(QQ(1)/2, ZZ(1))), ("xgcd(RR(0.5), ZZ(1))", lambda: xgcd(RR(0.5), ZZ(1))), ("xgcd(float(0.5), float(0.25))", lambda: xgcd(float(0.5), float(0.25))),
 ("xgcd(float(0), float(0))", lambda: xgcd(float(0), float(0))), ("xgcd(float(-2), float(4))", lambda: xgcd(float(-2), float(4))),
 ("binomial(QQ(1)/2, -QQ(1)/2)", lambda: binomial(QQ(1)/2, -QQ(1)/2)), ("binomial(QQ(5)/2, QQ(3)/2)", lambda: binomial(QQ(5)/2, QQ(3)/2)),
 ("binomial(QQ(5)/2, QQ(1)/2)", lambda: binomial(QQ(5)/2, QQ(1)/2)), ("binomial(QQ(1)/2, QQ(1)/3)", lambda: binomial(QQ(1)/2, QQ(1)/3)),
 ("binomial(QQ(7)/2, QQ(3)/2)", lambda: binomial(QQ(7)/2, QQ(3)/2)), ("binomial(QQ(1)/2, QQ(3)/2)", lambda: binomial(QQ(1)/2, QQ(3)/2)),
 ("binomial(5, QQ(2))", lambda: binomial(5, QQ(2))), ("binomial(QQ(5)/2, 2)", lambda: binomial(QQ(5)/2, 2)), ("binomial(QQ(1)/2, -QQ(3)/2)", lambda: binomial(QQ(1)/2, -QQ(3)/2)),
 ("binomial(-QQ(1)/2, QQ(1)/2)", lambda: binomial(-QQ(1)/2, QQ(1)/2)),
]
for l, f in rows: show0(l, f)

def show(label, f):
    try:
        v = f(); print(label, "|", repr(v), "|", [parent(t) for t in v] if isinstance(v, tuple) else parent(v))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).split("\n")[0])
import warnings; warnings.simplefilter("ignore")
for a, b in [(3,6),(-3,-6),(2.5,5),(4,2),(0,2),(2,0),(-2,0),(3,5),(0.5,0),(0,0.5),(6,4),(-6,4),(6,-4),(1e300,1e-300),(1.5,1.5),(7,7)]:
    show("xgcd(float(%s), float(%s))" % (a, b), lambda: xgcd(float(a), float(b)))
for a, b in [(0.5,1),(-2,4),(3,6),(2.5,5)]:
    show("xgcd(RDF(%s), RDF(%s))" % (a, b), lambda: xgcd(RDF(a), RDF(b)))
    show("RDF(%s).xgcd(RDF(%s))" % (a, b), lambda: RDF(a).xgcd(RDF(b)))
    show("gcd(float(%s), float(%s))" % (a, b), lambda: gcd(float(a), float(b)))
show("xgcd(float(2), ZZ(4))", lambda: xgcd(float(2), ZZ(4)))
show("xgcd(ZZ(-2), float(4))", lambda: xgcd(ZZ(-2), float(4)))
for a, b in [(2.0, 4.0), (0.5, 1.0), (6.0, 4.0)]:
    show("lcm(float(%s), float(%s))" % (a, b), lambda: lcm(float(a), float(b)))
