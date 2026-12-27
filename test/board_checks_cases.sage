# lib/board_checks.py, in Sage mode: checked by test/board-checks.test.ts
from board_checks import *
def show(v):
    print(v.ok, repr(v.__sagebrush_verdict__()))
show(close(3.14159, pi, rel=1e-5)); show(close(3.14, pi, rel=1e-5)); show(close(1, 1.05, abs=0.1))
show(close(float('nan'), 1, abs=1)); show(close(float('inf'), float('inf'), abs=1)); show(close(1+1e-12*I, 1, abs=1e-9))
for bad in [dict(), dict(rel=-1)]:
    try: close(1, 2, **bad)
    except ValueError as e: print("ValueError:", e)
try: close(["x"], 2, abs=1)
except TypeError as e: print("TypeError:", e)
show(same_set({3, 1, 2}, [1, 2, 3, 3])); show(same_set([1, 5], [1, 2])); show(same_set([], [1, 2, 3, 4, 5]))
show(same_multiset([2, 1, 2], [1, 2, 2])); show(same_multiset([1, 2], [1, 2, 2]))
show(same_sequence([1, 1, 2, 3], (1, 1, 2, 3))); show(same_sequence([1, 2, 4], [1, 2, 3])); show(same_sequence([1, 2], [1, 2, 3]))
show(same_sequence([3, 1, 2], [1, 2, 3], ordered=False))
import itertools
try: same_set(itertools.count(), [1])
except ValueError as e: print("ValueError:", e)
show(same_permutation('(1,2,3)', '(1,2,3)')); show(same_permutation('(1,3,2)', '(1,2,3)'))
show(same_group(PermutationGroup(['(1,2)', '(1,2,3)']), SymmetricGroup(3))); show(same_group(['(1,2,3)'], SymmetricGroup(3)))
show(same_group(['(1,2)', '(3,4)'], ['(1,3)(2,4)', '(1,2)']))
show(symbolic_equal((x + 1)^2, x^2 + 2*x + 1)); show(symbolic_equal('x^2 + 2*x', x^2 + 2*x + 1)); show(symbolic_equal(sin(x)^2, 1 - cos(x)^2))
show(symbolic_equal('2*a + b', 'b + a + a')); show(symbolic_equal(sqrt(2), 1.41421356))
v = symbolic_equal(exp(x), 1 + x)
print(v.ok, v.__sagebrush_verdict__() if v.ok is not False else v.reason)
try: bool(Verdict(None, "hard"))
except CannotDecide as e: print("CannotDecide:", e)
# --- the correctness review's categories: exact rational boundaries
from fractions import Fraction
show(close(Fraction(11, 10), 1, abs=Fraction(1, 10)))
show(close(1.1, 1, abs=0.1))
show(close('3.25', Fraction(13, 4), abs=0)); show(close('13/4', 3.25, rel=0)); show(close(QQ(1)/3, '1/3', abs=0))
show(close(1, 1 + 10^-20, rel=10^-20)); show(close(1, 1 + 2*10^-20, rel=10^-20))
for bad in ['2**10', '1/0', 'pi', '1e99999', '']:
    try: close(bad, 1, abs=1)
    except ValueError as e: print("ValueError:", e)
show(close(float('inf'), float('-inf'), abs=1)); show(close(1, float('nan'), abs=1))
# order versus multiplicity; strings; unhashable items
show(same_set('{1, 2, 2}', [2, 1])); show(same_multiset('[1, 2, 2]', [2, 1])); show(same_sequence('1, 2, 3', [1, 3, 2]))
show(same_sequence('(a, b)', ['a', 'b']))
try: same_set([[1], [2]], [[1], [2]])
except TypeError as e: print("TypeError:", e)
try: parse_list('[[1, 2], 3]')
except ValueError as e: print("ValueError:", e)
# groups: the same group from other generators; isomorphic but not the same
show(same_group(['(1,2,3)', '(1,2)'], ['(1,3)', '(2,3)']))
show(same_group(['(1,2)'], ['(3,4)']))
show(same_permutation([2, 1, 3], '(1,2)')); show(same_permutation('(1,2)(3,4)', '(3,4)(1,2)'))
# symbolic: algebraic equality, undefined points skipped, never right by sampling
show(symbolic_equal(x^2/x, x))
show(symbolic_equal('1/(2x - 1)', 1/(2*x - 1) + 1))
show(symbolic_equal('2x^2 + 3(x - 1)', 2*x^2 + 3*x - 3))
show(symbolic_equal('x*y', 'y*x + 1'))
for bad in ['__import__("os")', 'x.__class__', '2^(10^10)', '(' * 200 + 'x' + ')' * 200, 'lambda: 1', 'x[0]']:
    try: parse_expression(bad); print("not refused", bad[:20])
    except ValueError as e: print("ValueError:", str(e)[:70])
print(parse_expression('x^(10^10)'))
# the correctness review's CORR-230: exact through complex values; a tiny negative tolerance
# refused; reasons for tiny and huge differences
show(close(9007199254740993, complex(9007199254740992), abs=0))
show(close(Fraction(1, 10**400), 0j, abs=0))
show(close(1 + 2j, Fraction(1) + 2j, abs=0)); show(close(3 + 4j, 0, abs=5)); show(close(3 + 4j, 0, abs=Fraction(49, 10)))
try: close(2, 2, abs=Fraction(-1, 10**400))
except ValueError as e: print("ValueError:", e)
try: close(2, 2, rel=complex(1, 0))
except ValueError as e: print("ValueError:", e)
show(close(Fraction(1, 10**400), 0, abs=0)); show(close(10**400, 0, abs=0)); show(close(10**400, 10**400 + 1, rel=10**-401))
# inexact comparisons that floats can't resolve: undecided, not right
show(close(2^60 + 1, 2^60 + RR(0), abs=0)); show(close(pi, 3.141592653589793, abs=0)); show(close(10^400, pi, abs=1))
# the correctness review's: never right from a lossy difference or from infinity
show(close(pi + QQ(1)/10^20, pi, abs=QQ(1)/10^30)); show(close(RealField(200)(1) + 2^-100, 1, abs=1e-40))
show(close(complex(-1e308, 1e308), complex(1e308, -1e308), rel=1.5))
# scientific literals read alike by both parsers; an ambiguous one refused
print(parse_expression('1e-3'), parse_expression('2e3'), parse_expression('1.2e+3'), parse_expression('2e'), parse_number('1.2e+3'))
for bad in ['2e3x', '1e5000']:
    try: parse_expression(bad); print("not refused", bad)
    except ValueError as e: print("ValueError:", str(e)[:80])
# the 30-digit bound counts the mantissa's digits, the exponent aside (HARD-502-1)
print(bool(parse_expression('9' * 30) == 10^30 - 1), bool(parse_expression('1.' + '0' * 28 + '1e5') == (1 + 10^-29) * 10^5), bool(parse_expression('.' + '1' * 30) == (10^30 - 1) / 9 / 10^30))
for bad in ['9' * 31, '1.' + '0' * 29 + '1', '1' * 31 + 'e2', '.' + '1' * 31]:
    try: parse_expression(bad); print("not refused", len(bad))
    except ValueError as e: print("ValueError:", e)
# the correctness review's CORR-502: a Sage real is exact (its dyadic rational); an inexact
# value too near the boundary, or overflowing a float, is undecided
R = RealField(200)
show(close(R(1) + R(2)^(-100), 0, abs=1)); show(close(pi, 0, abs=float(pi))); x = R(10)^400; show(close(x, 2*x, abs=0))
show(close(R(1)/3, QQ(1)/3, abs=0)); show(close(pi, 3.14159, abs=1e-5)); show(close(pi, 3, abs=1)); show(close(CC(1, 2), CC(1, 2), abs=0))
# the correctness review's: a tiny Sage real is not 0; a tiny negative Sage-real tolerance is refused (CORR-502-3)
show(close(R(2)^-2000, R(0), abs=0))
try: close(R(0), R(0), abs=-R(2)^-2000)
except ValueError as e: print("ValueError:", e)
show(close(sqrt(2), 1.4142135623730951, abs=1e-15)); show(close(sqrt(2), 1.4142135623730951, abs=1e-17)); show(close(pi, 3.14159, abs=1e-6))
try: close(pi, 3, abs=pi/100)
except ValueError as e: print("ValueError:", e)
# (a pole: a point where a side isn't defined is skipped, in the interval check too)
t = var('t')
show(symbolic_equal(exp(1/(2*t - 1)), exp(1/(2*t - 1)) + 1))
# (B1320: each as Sage 10.10 decides it)
# (a finite real past a float's range is not infinity; distinct complex infinities differ, part by part, exactly)
show(close(RR(2**1024), float("inf"), abs=0))
show(close(ComplexField(54)(float("inf"), 1), ComplexField(54)(float("inf"), 1 + QQ(1)/2**53), abs=0))
show(close(ComplexField(54)(float("inf"), 1), ComplexField(54)(float("inf"), 1), abs=0))
# (a finite-field element is not a float, either way round; a complex 1 is the integer 1, in sets and multisets)
print(same_set([GF(5)(1)], [1.0]).ok, same_set([1.0], [GF(5)(1)]).ok)
print(same_set([ComplexField(54)(1)], [1]).ok, same_multiset([ComplexField(54)(1)], [1]).ok, hash(ComplexField(54)(1)) == hash(1))
# (two numerals side by side are an error, never a product; 2x still is one)
try: symbolic_equal("2 3", 6)
except ValueError as e: print("ValueError:", e)
w = var("w"); show(symbolic_equal("2w", 2*w))
# (a space inside a cycle's point is an error; spaces around commas and between cycles are read)
try: same_permutation("(1 2)", "()")
except TypeError as e: print("TypeError:", e)
show(same_permutation("( 1 , 2 ) (3,4)", "(1,2)(3,4)"))
# (B1320: a complex number with no imaginary part is its real part in these sets, which match by value; Sage's own sets
# keep C(1/2) and 1/2 apart, as their hashes differ)
C54 = ComplexField(54)
print(same_set([C54(QQ(1)/2)], [QQ(1)/2]).ok, same_multiset([C54(QQ(1)/2)], [QQ(1)/2]).ok, same_set([C54(ZZ(2)^1024)], [ZZ(2)^1024]).ok, same_set([C54(2^60)], [2^60]).ok)
# (a finite real past a float's range keeps its exact verdict)
n = ZZ(2)^1024
show(close(RR(n), n + 1, abs=0)); show(close(RR(n), n + 1, abs=1))
# (a complex infinity with a finite part past 2^(2^20) is itself, and not one with twice that part)
r = RealField(100)(2)^1048680
show(close(ComplexField(100)(float("inf"), r), ComplexField(100)(float("inf"), r), abs=0))
print(close(ComplexField(100)(float("inf"), r), ComplexField(100)(float("inf"), 2*r), abs=0).ok)
# (at a million bits of precision too, at once: equal complex infinities are equal, unequal ones are not)
C2 = ComplexField(1048576)
print(close(C2(float("inf"), 1), C2(float("inf"), 1), abs=0).ok, close(C2(float("inf"), 1), C2(float("inf"), 2), abs=0).ok)
# (an empty cycle point is an error, never dropped)
for s in ["(1,\t,2)", "(\t)", "(1,2,)", "( )"]:
    try: same_permutation(s, "(1,2)")
    except TypeError as e: print("TypeError:", e)
# (B1320, the second part: each as Sage decides it)
show(symbolic_equal("abs(-1)", 1)); show(symbolic_equal("a1e1a", var("a1e1a"))); show(symbolic_equal("−2", -2))
p2y = var("p2y"); assume(p2y > 0); show(symbolic_equal("sqrt(p2y^2)", p2y)); forget()
show(close(I, I, abs=0)); show(close(I, 2*I, abs=0.5)); show(symbolic_equal("I", -I))
p2z = var("p2z"); show(symbolic_equal("sin(2*p2z)", 2*sin(p2z)*cos(p2z)))
try: parse_list("((1,2),3)")
except ValueError as e: print("ValueError:", e)
try: close([], float("inf"), abs=0)
except TypeError as e: print("TypeError:", e)
# (B1320, the second part, round 2: a large trig multiple is not expanded; the number token decides 2e3x;
# parentheses in one item are text; an abs-only tolerance never needs |e|; exact Python complex parts;
# constants with assumptions in force)
p2w = var("p2w"); show(symbolic_equal("sin(1000*p2w)", 0))
try: parse_expression("a.2e3x")
except ValueError as e: print("ValueError:", e)
show(same_sequence("[red (dark), blue]", ["red (dark)", "blue"]))
try: parse_list("[(1, 2]")
except ValueError as e: print("ValueError:", e)
show(close(sqrt(2) + I, sqrt(2), abs=1)); show(close(SR(1 + 2*I), complex(1, 2), abs=0))
assume(p2w > 0); show(symbolic_equal("I", -I)); forget()
# (B1320, the second part, final round: a trig function of a long sum is never expanded, so the points decide in time;
# the exponent guard reads the whole digit run, and only ASCII digits are digits)
show(symbolic_equal("sin(a+b+c+d+f+g+h+j+k+l+m+n+o+p+q+r)", 0))
for s in ["2e" + "0"*64 + "1x", "2e12٣x"]:
    try: parse_expression(s)
    except ValueError as e: print("ValueError:", e)
# (B1931: a text item is never a number, though ComplexField(54)("1") reads it; one comma after the last item ends the
# list, as Python's '(1,)'; a rational algebraic number and a float or a
# fixed-precision real compare by exact value, an irrational one equals its rounding: design/sage-deviations.md)
C54 = ComplexField(54)
print(same_sequence(["1"], [C54(1)]).ok, same_set(["1"], [C54(1)]).ok, same_multiset(["1"], [C54(1)]).ok, C54(1) == "1", "1" == C54(1))
print(same_sequence("(1,)", [1]).ok, parse_list("(1,)"), parse_list("[1,]"), parse_list("1,"), parse_list("(1,2,)"), parse_list("1,,2"))
print(same_sequence([AA(1)/2], [float(0.5)]).ok, same_set([AA(1)/2], [float(0.5)]).ok, same_multiset([AA(1)/2], [float(0.5)]).ok, AA(1)/3 == float(1/3), AA(2).sqrt() == float(sqrt(2.0)), AA(1)/10 == 0.1, QQbar(I) == complex(0, 1), AA(1)/2 == float("nan"))
# (every pair equal is one item of same_set and same_multiset, though Sage's hashes keep the two apart in a set and here
# too; inside a tuple as well; the decimal literal 0.1
# and a nonreal Python complex stay unequal to the algebraic numbers, as their hashes differ)
pairs = [(AA(1)/2, 0.5), (AA(1)/2, float(0.5)), (QQbar(1)/2, complex(0.5, 0)), (AA(-3), RR(-3)), (AA(1)/4, RealField(100)(0.25)), (AA(1)/2, CDF(0.5, 0))]
print(all(a == b and b == a and hash(a) != hash(b) and len({a, b}) == 2 and same_set([a], [b]).ok and same_set([a, b], [b]).ok and same_multiset([a, 7], [7, b]).ok and same_set([(a, 1)], [(b, 1)]).ok for a, b in pairs), AA(1)/10 == 0.1, QQbar(1+2*I) == complex(1, 2), complex(1, 2) == QQbar(1+2*I))
# (a real past the double range equals the same algebraic number, as in Sage 10.10; an algebraic number and CDF agree
# in both orders; text never equals a complex double)
big, tiny = RR(2)**1024, RR(2)**-1075
print(AA(big.exact_rational()) == big, big == AA(big.exact_rational()), AA(tiny.exact_rational()) == tiny, (AA(1)/10 == CDF(QQ(1)/10)) == (CDF(QQ(1)/10) == AA(1)/10), (AA(1)/3 == CDF(QQ(1)/3)) == (CDF(QQ(1)/3) == AA(1)/3), "1" == CDF(1), CDF(1) == "1", same_sequence(["1"], [CDF(1)]).ok)
# (a rational as text, a float, an element of RR, CC, AA, SR or a plain Fraction is the expected rational; one that only
# rounds to it isn't)
print([same_set([v, 3], [3, 1/2]).ok and same_multiset([3, 1/2], [v, 3]).ok for v in (0.5, float(0.5), RR(1/2), CC(1/2), RealField(100)(1/2), AA(1/2), SR(1/2), RDF(1/2), CDF(1/2), QQ(1/2), Fraction(int(1), int(2)), complex(0.5, 0))])
print(same_set("1/2, 3/4", [1/2, 3/4]).ok, same_multiset("0.5, 1/2", [1/2, 1/2]).ok, same_set("0.5, 1/2", [1/2]).ok, same_set([RR(1/3)], [1/3]).ok, same_set([1/2, 5], [0.5, 2]).verdict(), same_multiset([0.5, 1/2], [1/2]).verdict())
# (so are equal polynomials, matrices, sets, named tuples, Decimals over different rings; items of a sequence too)
from collections import namedtuple
from decimal import Decimal
Pt = namedtuple("Pt", "x y"); R1.<x1> = QQ[]; R2.<u2, v2> = QQ[]; nan1 = SR(float("nan"))
m1, m2 = matrix(RDF, [[1/2, 1]]), matrix(QQ, [[1/2, 1]]); m3 = 2*m2; m1.set_immutable(); m2.set_immutable(); m3.set_immutable()
P1 = [(AA['x1'].gen() + 1, x1 + 1), (0.5*x1 + 1, x1/2 + 1), (m1, m2), (Set([0.5, 2]), Set([1/2, 2])), (Set([AA(2)]), Set([2])), (Decimal("0.5"), 1/2), (Pt(0.5, 2), (1/2, 2)), (RR['x1'](0.5), 1/2), (AA['u2,v2'].gen(0), u2), ((AA['x1'].gen(), 1), (x1, 1)), (nan1, nan1)]
print([same_set([a], [b]).ok and same_set([b, a], [a]).ok and same_multiset([a, 7], [7, b]).ok and same_multiset([b, a], [a, a]).ok for a, b in P1])
print([same_set([a], [b]).ok or same_multiset([a, 7], [7, b]).ok for a, b in [(AA['x1'].gen() + 1, x1 + 2), (m1, m3), (Set([0.5]), Set([1/2, 2])), (Decimal("0.1"), 0.1), (Pt(0.5, 2), (2, 1/2)), (AA['u2,v2'].gen(0), v2), ("1", 1)]])
print([same_sequence([a], [b]).ok for a, b in [({0.5}, {1/2}), ({0.5: 1}, {1/2: 1}), ({AA(1)}, {1}), ([{0.5}], [{1/2}]), (Set([0.5]), Set([1/2])), ({0.5}, {1/3}), ({0.5: 1}, {1/2: 2})]])
print(same_multiset([QuadraticField(-1)(1/2), 7], [7, R2(1/2)]).ok, same_set([RR['u2,v2'].gen(0)], [AA['u2,v2'].gen(0)]).ok)
# (a value that only rounds to the other isn't in its set, alone or inside a tuple, a polynomial or a matrix, and a text
# is never a number; equal polynomials over two rings count together, inside a Set too; a dict with two values for equal
# keys equals none with one)
q1, a1 = x1 + 1, AA['x1'].gen() + 1
m4, m5 = matrix(RDF, [[1/3, 0]]), matrix(QQ, [[1/3, 0]]); m4.set_immutable(); m5.set_immutable()
for f in (same_set, same_multiset):
    print([f([a], [b]).ok for a, b in [(RR(1/3), 1/3), ((RR(1/3), 0.0), (1/3, 0)), (RealField(10)(1), 10001/10000), ("1", RealField(100)(1)), (("1", 2), (RealField(100)(1), 2)), (RR(1/3)*RR['x1'].gen(), x1/3), (m4, m5), (QQ(2^60 + 1), RR(2^60)), (GF(5)(1), CC(1))]])
print(same_multiset([q1, q1, a1], [q1, a1, a1]).ok, same_multiset([q1, a1], [q1]).ok, same_set([Set([q1])], [Set([a1])]).ok, same_sequence([Set([q1])], [Set([a1])]).ok, same_sequence([{1/2: 2, 0.5: 3}], [{1/2: 3}]).ok, same_sequence([{1/2: 2, 0.5: 2}], [{1/2: 2}]).ok, same_sequence(["1", RR(1/3)], [RealField(100)(1), 1/3]).ok, same_sequence([RR(1/3)], [1/3]).ok)
# (a fraction that is a polynomial is that polynomial, and a symbolic complex number is the one of QQbar it equals)
Q2 = lambda f: f.roots(QQbar, multiplicities=False)
w3 = (-1 + sqrt(3)*I)/2; x0 = SR.var("x1"); i2 = identity_matrix(2); i3 = 3*i2; i2.set_immutable(); i3.set_immutable(); z2 = matrix(QQ, 2); z2.set_immutable(); z3 = matrix(QQ, 3); z12 = matrix(QQ, 1, 2); z12.set_immutable(); z3.set_immutable(); j3 = identity_matrix(3); j3.set_immutable(); e3 = matrix(QQ, [[0, 1], [-1, 0]]).eigenvalues()
x5 = GF(5)["x1"].gen(); u5, v5 = GF(5)["u2, v2"].gens()
P2 = [([x1^2/x1], [x1]), ([(x1^2 - 1)/(x1 - 1)], [x1 + 1]), ([x1^3/x1], [x1^2]), ([x1/(2*x1)], [1/2]), ([I, -I], Q2(x1^2 + 1)), ([2*I, -2*I], Q2(x1^2 + 4)), ([1 + I, 1 - I], Q2(x1^2 - 2*x1 + 2)), ([I, -I], e3), ([w3, -1 - w3], Q2(x1^2 + x1 + 1)), ([sqrt(-2), -sqrt(-2)], Q2(x1^2 + 2)), ([sqrt(2), -sqrt(2)], Q2(x1^2 - 2)), ([SR.var("x1")], [x1]), ([SR.var("x1")], [(x1^2)/x1]), ([(u2^2 - v2^2)/(u2 - v2)], [u2 + v2]), ([(2*u2)/(2*v2)], [u2/v2]), ([u2/(-v2)], [-u2/v2]), ([u2/(3*v2)], [(u2/3)/v2]), ([2*u5/(3*v5)], [4*u5/v5]), ([(u5^2 - v5^2)/(u5 - v5)], [u5 + v5]), ([(x5^2 - 1)/(x5 - 1)], [x5 + 1]), ([ZZ["x1"].gen()/(-ZZ["x1"].gen() - 1)], [-ZZ["x1"].gen()/(ZZ["x1"].gen() + 1)]), ([x0^2/2 - 3*x0 + 1], [x1^2/2 - 3*x1 + 1]), ([SR.var("u2")*SR.var("v2")^3], [u2*v2^3]), ([(x0 + 1)^2], [x1^2 + 2*x1 + 1]), ([x0^2 - 1], [(x1 - 1)*(x1 + 1)]), ([i2], [1]), ([i3], [3]), ([z2], [0]), ([z12], [0])]
s2 = lambda a, b: same_sequence(a, b, ordered=False)
print([all(f(a, b).ok and f(b, a).ok for f in (same_set, same_multiset, s2)) and all(same_sequence([p], [q]).ok == same_set([p], [q]).ok == same_sequence([q], [p]).ok for p in a for q in b) for a, b in P2])
print([same_set(a, b).ok for a, b in [([I], [-I]), ([1 + I], Q2(x1^2 - 2*x1 + 2)), ([(x1^2 - 1)/(x1 - 1)], [x1 - 1]), ([x1/(x1 + 1)], [x1]), ([w3], Q2(x1^2 + 2)), ([x0*I], [I]), ([x0 + 1], [x1]), ([i2], [j3]), ([z2], [z3]), ([i2, 1], [j3, 1]), ([u2/(2*v2)], [u2/v2]), ([u2/v2], [-u2/v2]), ([i2], [2]), ([i3], [1])]])
print(same_multiset([i2, i2], [i2, 1]).ok, same_multiset([i2, 1], [1]).ok, same_set([i2, j3], [j3, i2]).ok, same_set([QQ(1)], [GF(5)(1)]).ok)
print(same_multiset([Set([1, 2])], [ZZ]).ok, same_multiset([QQ, 7], [7, Set([1, 2])]).ok)
