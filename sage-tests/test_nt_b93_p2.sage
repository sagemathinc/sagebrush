# Integers and rationals as Sage 10.10 (audit B93 P2s and P3s): divisors of 0, Factorization.unit(), a
# composite past 1024 bits with small factors, next_prime and isqrt of rationals, gcd and lcm of one rational,
# CRT, CRT_list (halves, Sage's messages), CRT_basis and Integer.crt, nth_root's degree and messages (rationals:
# negative degrees), digits' base and alphabet, continued fractions (slices, quotients past the end, periodic,
# Rational accessors, value in QQ), and binomial (a real k, negative n at once, its algorithm option).
# Left out: gcd(ZZ(6)), whose error names Python's int (Sagebrush's ZZ element, M1b); the parents of len()'s int
# (the same) and of +Infinity (the Symbolic Ring here: the parent model's B22 gap) are printed as values only.
def show(label, f):
    try:
        v = f()
        P = str(parent(v)) if not isinstance(v, (tuple, list)) else type(v).__name__
        print(label, "|", repr(v), "|", P if ("Ring" in P or "Field" in P or P in ("tuple", "list")) else "-")
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).split("\n")[0])
import warnings; warnings.simplefilter("ignore")
p = 2^1008 + 763
rows = [
 ("ZZ(0).divisors()", lambda: ZZ(0).divisors()), ("divisors(0)", lambda: divisors(0)),
 ("ZZ(2).factor().unit()", lambda: ZZ(2).factor().unit()), ("ZZ(-12).factor().unit()", lambda: ZZ(-12).factor().unit()), ("factor(-12).value()", lambda: factor(-12).value()),
 ("factor(65537*p, proof=False) == 65537*p as a product", lambda: factor(65537*p, proof=False).value() == 65537*p), ("len(factor(65537*p, proof=False))", lambda: str(len(factor(65537*p, proof=False)))),
 ("next_prime(QQ(1)/2)", lambda: next_prime(QQ(1)/2)), ("next_prime(QQ(4))", lambda: next_prime(QQ(4))), ("previous_prime(QQ(7)/2)", lambda: previous_prime(QQ(7)/2)),
 ("gcd(QQ(1)/2)", lambda: gcd(QQ(1)/2)), ("gcd(float(0.5), ZZ(1))", lambda: gcd(float(0.5), ZZ(1))), ("lcm(QQ(2)/3)", lambda: lcm(QQ(2)/3)),
 ("CRT(1,2,3,5)", lambda: CRT(1,2,3,5)), ("ZZ(1).crt(2,3,5)", lambda: ZZ(1).crt(2,3,5)), ("CRT_list([1,2],[3,5])", lambda: CRT_list([1,2],[3,5])),
 ("crt((ZZ(1),),(ZZ(2),))", lambda: crt((ZZ(1),),(ZZ(2),))), ("crt([1,2],[3,5])", lambda: crt([1,2],[3,5])), ("crt([0,0,1,0],[2,1,2,2])", lambda: crt([0,0,1,0],[2,1,2,2])),
 ("crt(2,3,4,6)", lambda: crt(2,3,4,6)), ("CRT_basis([3,5])", lambda: CRT_basis([3,5])),
 ("isqrt(-QQ(1)/2)", lambda: isqrt(-QQ(1)/2)), ("isqrt(ZZ(-1))", lambda: isqrt(ZZ(-1))), ("isqrt(QQ(9)/2)", lambda: isqrt(QQ(9)/2)), ("isqrt(10)", lambda: isqrt(10)),
 ("ZZ(1).nth_root(2^64)", lambda: ZZ(1).nth_root(2^64)), ("ZZ(8).nth_root(n=3)", lambda: ZZ(8).nth_root(n=3)), ("ZZ(2).nth_root(2^30+1, truncate_mode=True)", lambda: ZZ(2).nth_root(2^30+1, truncate_mode=True)),
 ("ZZ(2).nth_root(2^30, truncate_mode=True)", lambda: ZZ(2).nth_root(2^30, truncate_mode=True)), ("(QQ(1)/4).nth_root(-2)", lambda: (QQ(1)/4).nth_root(-2)), ("(QQ(2)/3).nth_root(2)", lambda: (QQ(2)/3).nth_root(2)),
 ("ZZ(8).nth_root(0)", lambda: ZZ(8).nth_root(0)), ("ZZ(8).nth_root(-3)", lambda: ZZ(8).nth_root(-3)), ("(QQ(8)/27).nth_root(3)", lambda: (QQ(8)/27).nth_root(3)), ("(QQ(1)/8).nth_root(-3)", lambda: (QQ(1)/8).nth_root(-3)),
 ("ZZ(2).digits(1)", lambda: ZZ(2).digits(1)), ("ZZ(2).digits(0)", lambda: ZZ(2).digits(0)), ("ZZ(2).digits(-2)", lambda: ZZ(2).digits(-2)), ("ZZ(1).digits(2, padto=3)", lambda: ZZ(1).digits(2, padto=3)),
 ("ZZ(1).digits(3, digits='ab')", lambda: ZZ(1).digits(3, digits='ab')), ("ZZ(5).digits(3, digits='abc')", lambda: ZZ(5).digits(3, digits='abc')),
 ("list(continued_fraction(-QQ(1)/3)[:2])", lambda: list(continued_fraction(-QQ(1)/3)[:2])), ("continued_fraction(-QQ(1)/3)", lambda: continued_fraction(-QQ(1)/3)),
 ("list(continued_fraction(QQ(7)/3)[0:0])", lambda: list(continued_fraction(QQ(7)/3)[0:0])), ("list(continued_fraction(QQ(7)/3)[1:])", lambda: list(continued_fraction(QQ(7)/3)[1:])),
 ("continued_fraction(ZZ(0)).quotient(1)", lambda: str(continued_fraction(ZZ(0)).quotient(1))), ("continued_fraction(QQ(7)/3).quotient(5)", lambda: str(continued_fraction(QQ(7)/3).quotient(5))),
 ("(QQ(3)/2).continued_fraction_list()", lambda: (QQ(3)/2).continued_fraction_list()), ("(QQ(3)/2).continued_fraction()", lambda: (QQ(3)/2).continued_fraction()),
 ("continued_fraction(((1,), (2,)))[:4]", lambda: continued_fraction(((1,), (2,)))[:4]), ("continued_fraction(([1],[2]))", lambda: continued_fraction(([1],[2]))),
 ("parent(continued_fraction(ZZ(0)).value())", lambda: str(parent(continued_fraction(ZZ(0)).value()))), ("continued_fraction(QQ(7)/3).value()", lambda: continued_fraction(QQ(7)/3).value()),
 ("binomial(ZZ(1), float(1))", lambda: binomial(ZZ(1), float(1))), ("binomial(ZZ(5), float(2))", lambda: binomial(ZZ(5), float(2))), ("parent(binomial(-ZZ(1), ZZ(0)))", lambda: str(parent(binomial(-ZZ(1), ZZ(0))))),
 ("binomial(-ZZ(1), ZZ(3))", lambda: binomial(-ZZ(1), ZZ(3))), ("ZZ(4).binomial(2, algorithm='gmp')", lambda: ZZ(4).binomial(2, algorithm='gmp')), ("ZZ(4).binomial(2, algorithm='pari')", lambda: ZZ(4).binomial(2, algorithm='pari')),
 ("ZZ(4).binomial(2, algorithm='nope')", lambda: ZZ(4).binomial(2, algorithm='nope')), ("binomial(-ZZ(1), ZZ(2)^32)", lambda: binomial(-ZZ(1), ZZ(2)^32)), ("binomial(-ZZ(2), ZZ(10)^6)", lambda: binomial(-ZZ(2), ZZ(10)^6)),
 ("binomial(-ZZ(3), 2^20)", lambda: binomial(-ZZ(3), 2^20) % 10^6),
]
for l, f in rows: show(l, f)
