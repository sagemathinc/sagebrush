# Directed endpoints, including reverse order, a pole, and a narrow interval.
def brackets(v):
    return v.str(style='brackets')

F = RealIntervalField(72)
print(brackets(F(2*pi, sqrt(7))))
print(brackets(RIF(-infinity, -3/2)))
print(brackets(F(-pi/8, pi/3)))
print(brackets(F(2^-200).sqrt()))
print(brackets(sin(F(1, 2))))
print(brackets(cos(F(2, 4))))
print(brackets(exp(F(-2, -1))))
print(brackets(log(F(0, 3))))
print(brackets(log(F(1/4, 1))))
print(brackets(sin(F(2*pi))))
print(cos(F(-8, 9)).endpoints())
print(3 / F(-2, 4), 1 / F(0, 4))
print([brackets(v) for v in RealIntervalField(4)(1, 9/8).bisection()])
print([brackets(v) for v in F(-5, 3).bisection()])

def near_root(v):
    if 0 not in sin(v):
        return []
    if v.diameter() < 1/2^20:
        return [v]
    a, b = v.bisection()
    return near_root(a) + near_root(b)

print([brackets(v) for v in near_root(F(3,4))])

A = matrix(F, 2, 2)
A[0,0], A[0,1], A[1,0], A[1,1] = F(-1,1), 2, 3, 4
print(brackets(A.det()))
print(matrix(F, [[2,1,0,0],[1,2,1,0],[0,1,2,1],[0,0,1,2]]).det())
print(matrix(RBF, [[1,3],[2,6]]).det().contains_zero())

# Midpoint and radius are checked separately from the radius in decimal.
B = RealBallField(80)
print(B(pi), B(sqrt(3)), B(1/7))
print(RBF(3/8), RBF(1/7), RBF(5/2).rad())
print(B(pi).mid().exact_rational(), B(pi).rad().exact_rational())
print(RBF(sqrt(5)), RBF(5).sqrt())
print((B(3)/7*7-3).contains_zero(), sin(B(2*pi)).contains_zero())
print(B(F(-2, 4)), F(B(3/8)))
print(RBF(1/3) + 1, RBF(pi) * 2)
print(CBF(sqrt(3), -1), CBF(2 + I*pi))
print(CIF(sqrt(7) + I*pi))
w = CIF(RIF(2, 3), RIF(-1, 4))
print(w.real(), w.imag(), w.contains_zero())
print((CIF(2,-1)*CIF(2,1)).norm())
print(CBF(2,1)^2, CBF(2,1)/CBF(1,1))
print(ComplexIntervalField(80)(1 + I*pi).arg())
print(ComplexBallField(80)(1 + I*pi).arg())
print(brackets(QQbar(sqrt(7)).interval(F)))

# Round close to the tangent at zero, where a symmetric error bound
# alone could add a spurious ulp.
print(brackets(sin(RIF(2^-90))), brackets(exp(RIF(2^-90))))
print(brackets(log(RealIntervalField(90)(1 + 2^-76))))
print(CIF(-3, RIF(-1,1)).arg(), CBF(0,-2).arg())
print(RBF(5/4) + CBF(3, 1), RIF(2) * CIF(3, -1))

# Lowest precision, exact input values, and signed endpoints.
print(RealIntervalField(1)(3).endpoints(), RealIntervalField(4)(32))
print(RIF(0.1).lower().exact_rational(), 0.1 in RIF(0.1))
print(RIF(-1, 0).bisection()[1].endpoints(), RIF(0).bisection()[0].endpoints())
print(log(RIF(-4)), log(RIF(-1, 2)).endpoints())
print(RIF(infinity).sin(), RIF(-infinity).cos(), RIF(0).log().sin())
print(RIF(0, infinity).diameter(), RIF(1, infinity).diameter())
print(RIF(0, 2)/RIF(0), RIF(0)/RIF(-2, 0))
print(1/RIF(infinity), RIF(infinity)/RIF(infinity), RIF(1, infinity)^2)
print(RIF(0, 1)*RIF(infinity), RIF(0)*RIF(infinity))
bad = RIF(-1, 1).log()
print(bad.sqrt(), bad.log(), bad.exp(), bad*0, bad.bisection())
print(RIF([3, 1]).endpoints(), RBF((1, 2)), CIF([1, 2]))
print(abs(RIF(-3, 2)).endpoints(), RIF(2).real(), RIF(2).imag(), abs(RBF(-3, 4)).mid())

# Balls store exact binary inputs, even beyond the working precision.
wide = RBF(2^60 + 1)
print(wide.mid().exact_rational(), wide.mid().precision(), wide.rad() == 0, wide == 2^60 + 1)
print(RBF(0.1).mid().exact_rational(), RBF(0.1).rad(), RealBallField(8)(RBF(257)).rad())
print(RBF('0.1').mid().exact_rational(), RBF('0.1').rad().exact_rational())
try:
    print(RBF('1/3'))
except ValueError as exc:
    print(type(exc).__name__)
print(RBF(3).sqrt().rad().exact_rational(), RBF(4).sqrt().rad())
print(RBF(-1).sqrt(), RBF(0).log(), RBF(1)/RBF(0, 1), 1 in RBF(-1).sqrt())
print(CBF(0)/CBF(0), CBF(0, 1)/CBF(0), CIF(1)/CIF(0))
print(CBF(1, 1)/CBF(RBF(2, 1)), CBF(1, 1)/CBF(0, RBF(2, 1)))

# A common parent is required for arithmetic, but not explicit conversion.
for u, v in [(RIF(2), RBF(2)), (CBF(2), CIF(2)), (RBF(2), RR(2))]:
    try:
        print(u + v)
    except TypeError as exc:
        print(type(exc).__name__, u == v, u != v)
print(parent(RBF(1) + RealBallField(32)(1)), parent(CIF(1) - RealIntervalField(32)(1)))
print(parent(RIF(2)*ComplexIntervalField(80)(1)), parent(CBF(1)/RealBallField(40)(2)))
print(RIF(1, 2) <= RIF(2, 3), RBF(0, 1) < 0, RBF(2) > 1)
print(RBF(1) in RIF(0, 2), pi in RIF(3, 4), CBF(1, 1) in CBF(1, 1))
print(CIF(2, 1) == CIF(2, 1), CBF(1) == RBF(1), RIF(1) == CIF(1), RBF(1) == None)
print(CIF(RIF(1, 2)) != CIF(RIF(2, 3)), CBF(RBF(0, 1)) != CBF(0))
print(bool(CIF(0)), bool(CBF(0)), CBF(0).is_zero(), RIF(1, 2).is_exact(), RBF(2).is_exact())
print(hash(CIF(1, 2)) == hash(CIF(1, 2)), hash(CBF(2)) == hash(RBF(2)), hash(RBF(1/3)) == hash(RBF(1/3)))
print(RIF(2)*I, RBF(1) + QQbar(I), QQbar(I).interval(CIF), QQbar(2).interval(RBF))
print(QQbar(sqrt(2)).interval(RR), QQbar(I).interval(CC))
print(CIF(1, 3).conjugate(), abs(CBF(3, 4)), CIF(3, 4).norm())
try:
    print(CBF(1, 2).norm())
except AttributeError as exc:
    print(type(exc).__name__)
print(CIF(RIF(-1, 0), RIF(-1, 0)).arg().endpoints(), CIF(0, RIF(-1, 0)).arg())
print(CIF(RIF(-1, 1), RIF(-2, 0)).arg().endpoints())
try:
    print(CIF(RIF(-1, 1), 0).arg())
except ValueError as exc:
    print(type(exc).__name__)
print(CBF.zero(), CIF.one(), RBF.is_field(), CIF.is_field(), CBF.is_exact())
print(matrix(CBF, 0, 0).det(), matrix(CIF, [[1, 2], [2, 4]]).det())

# Real construction must not silently admit a complex logarithm.
for value in [log(-2), 2*I, '1/3']:
    try:
        print(RIF(value))
    except (TypeError, ValueError) as exc:
        print(type(exc).__name__)

print(parent(RBF(1) + pi) is RBF, parent(RBF(1) + RBF(pi)) is RBF)

# Outward decimal rounding leaves the stored radius unchanged.
print(wide * 1, (wide * 1).rad().exact_rational())

# A mixed sum and an unevaluated relation both belong to SR.
total, relation = RIF(1)+SR(2), RIF(2)==SR(2)
print(total, parent(total) is SR, relation, parent(relation) is SR, bool(relation))
print(abs(RIF(-2,0)).endpoints(), abs(RIF(-3,1)).endpoints(), abs(RIF(0,4)).endpoints())
print(RIF(1,float('nan')).endpoints(), RIF(1,RIF(-1,1).log()).endpoints())
print(1/RIF(0,0), -1/RIF(0,0), 1/RIF(0).bisection()[0], 1/RIF(0).bisection()[1])

tiny, huge, pole = RIF(2^-1100), RIF(2^1100), RIF(infinity)
print(tiny*huge, pole/tiny, huge+pole)
print((RIF(0,1)^(-2)).lower(), 0 in RIF(-1,1)^(-2), (RIF(-1,1)^(-2)).endpoints())
print(tan(RIF(1,2)), RIF(1,2).sinh(), log(RIF(2),2), RIF(1,2).log(1))
print(RealIntervalField(100)(exp(pi),exp(pi)).absolute_diameter()<2^-80, RealBallField(100)(exp(pi)).rad()<2^-90)
print(RBF(exp(pi)).mid().exact_rational())
root_ball = RBF(2,1).sqrt()
print(root_ball.mid().exact_rational(), root_ball.rad().exact_rational(), RBF(3,1).sqrt().mid().exact_rational())
print(CIF((1,2)).imag(), CIF((1,2)).arg(), CIF([1,2]).imag())
print(abs(CBF(RBF(2,1),1)))
print(CIF(infinity,infinity).arg(), CBF(RBF(-1).sqrt(),1).arg())
print((CIF(RIF(-1,1))^2).real().endpoints())
print(RIF(CIF(1)), RBF(CBF(1)), CIF(1) in RIF(1), CBF(1) in RBF(1))
print(parent(RBF(1)+QQbar(2)) is CBF, parent(RIF(1)+QQbar(2)) is CIF)
try:
    print(RBF(0,RBF(1)))
except TypeError as exc:
    print(type(exc).__name__)
print(matrix(RIF,4,4,1/16).det().endpoints(), matrix(RBF,4,4,1/16).det().contains_zero())
uncertain = matrix(RIF,[[RIF(-1,1)]])
print(uncertain.is_invertible(), uncertain.is_singular())
print(RIF(2)*matrix(RIF,[[3]]))
left = matrix(RIF,[[RIF(0,1)]])
print(left == matrix(RIF,[[RIF(1,2)]]), left != matrix(RIF,[[RIF(1,2)]]), left != matrix(RIF,[[3]]))

# Further explicit conversions and function dispatch.
print(RIF('[1,2]'), RIF('+infinity'), RIF(CC(1)), 1/RIF('[0,0]'))
print(RBF(str(RBF(1/3))), RBF(infinity), RBF(float('nan')), RBF(0)*RBF(infinity))
print(CIF(exp(I)), exp(CIF(1,1)))
print(RBF(2)^(1/2), RIF(2)^RIF(2))

# Both orders, including the exceptional power parents and comparisons
# whose truth value is undefined even though the relation is in SR.
def truth(r):
    try:
        return bool(r)
    except TypeError as exc:
        return type(exc).__name__

def mixed(a, b):
    values = [a+b, b+a, a-b, b-a, a*b, b*a, a/b, b/a, b^a]
    print(values, all(parent(v) is SR for v in values), a^b, parent(a^b))
    relations = [a==b, b==a, a!=b, b!=a, a<b, b<a, a>b, b>a, a<=b, b<=a, a>=b, b>=a]
    print(relations[0], relations[1], all(parent(r) is SR for r in relations), [truth(r) for r in relations])

for field in [RIF, RBF, CIF, CBF]:
    mixed(field(3), SR(2))

print([(field(3)/SR(3), SR(3)/field(3)) for field in [RIF, RBF, CIF, CBF]])
print([(field(2)^SR(3), parent(field(2)^SR(3))) for field in [RIF, RBF, CIF, CBF]])
print(RIF(1,3)+SR(2), (SR(2)-RIF(1,3)).pyobject().endpoints(), truth(SR(2)==RIF(1,3)))
print(CIF(2,1)+SR(3), SR(3)-CBF(2,1), parent(RIF(2)*SR(I)) is SR, (RBF(2)+SR(1/2)).pyobject())
x = SR.var("x")
print(RIF(2)+x, x-RIF(3), parent(RBF(1)+pi) is SR, (RIF(2)+SR(1))*SR(3))
def error_name(fn):
    try:
        return fn()
    except (TypeError, ZeroDivisionError) as exc:
        return type(exc).__name__

print([(error_name(lambda: f(1)/SR(0)), error_name(lambda: SR(1)/f(0)),
        error_name(lambda: f(2)//SR(1)), error_name(lambda: SR(2)%f(1))) for f in [RIF, RBF, CIF, CBF]])

# Extreme rational exponents never need a machine float. Undefined
# corners can leave the opposite endpoint well-defined.
print(pole+huge, huge-pole, -pole-huge, huge+(-pole))
print(-pole/tiny, pole/(-tiny), -pole/(-huge), pole/huge)
print(huge/pole, tiny/(-pole), huge*(-pole), (-tiny)*pole)
print(2^1100 in RIF(1,infinity)/tiny, (RIF(1,infinity)/tiny).endpoints())
print((pole/RIF(1,infinity)).endpoints(), (RIF(1,infinity)/pole).endpoints(), (pole/pole).endpoints())
print((pole*RIF(0,1)).endpoints(), (RIF(-1,0)*pole).endpoints(), (pole*RIF(0,0)).endpoints())
print((RIF(-infinity,1)-RIF(1,2)).endpoints(), (RIF(-1)/RIF(2,infinity)).endpoints())
print((RIF(0,infinity)/RIF(0)).endpoints(), (pole/RIF(0,0)).endpoints(), (pole/RIF(0)).endpoints())

# A two-sided pole and one-sided poles, with both signs of upper zero.
for interval in [RIF(-3,2), RIF(0), RIF(0,0), RIF(0,2), RIF(-2,RIF(0)), RIF(-infinity,0)]:
    print([(interval^n).endpoints() for n in [-1,-2,-3,-4,-6]])
print((RIF(-2,0)^(-2)).endpoints(), (RIF(-2,0)^(-6)).endpoints())

# Explicit symbolic constants, substitution and zero-base exceptions.
print(parent(I*RIF(2)) is CIF, parent(RIF(2)*I) is CIF, parent(SR(I)*RIF(2)) is SR)
print(RBF(2)+x, x/CBF(2), x-CIF(2,1), (RIF(1,3)+x).subs(x=2))
print(RIF(2)^x, RBF(2)^x, x^CBF(3), error_name(lambda: CIF(2)^x))
print(RIF(2)/SR(1/3), RBF(0)+SR(1/3), RIF(0)^SR(-1), SR(1)^RBF(2))
print(RIF(0,2)^SR(3), RIF(-1,2)^SR(3), CIF(3)^SR(-2), RBF(3)^SR(-2))
print(RBF(3)^SR(1/2), CBF(-2)^SR(1/2), (RBF(6)^SR(1/2)).pyobject().rad().exact_rational())
print(SR(2)/RBF(2,1), bool(SR(2)/RBF(2,1)), SR(2)^RBF(2,1), bool(SR(2)^RBF(2,1)))
print(RIF(2)^pi, parent(SR(3)^CIF(2)) is SR, bool(CIF(2,1)>SR(2)))

# Centers use the same extended addition as the endpoint sums. Print
# full bounds to distinguish successive roundings of a non-dyadic inverse.
print(RIF(2^1100,infinity).center(), RIF(-infinity,2^1100).center(), RIF(-infinity,infinity).center())
for interval in [RIF(0,3), RIF(-5,RIF(0))]:
    print([brackets(interval^n) for n in [-4,-6,-7,-12]])
print(RIF(2)^I, [parent(f(2)^I) for f in [RIF, RBF, CIF, CBF]])

# Arithmetic identities retain signed zeros, including the distinction
# between an interval constructed from one endpoint and from two.
edge = RIF(-2,0)
print((edge+RIF(0)).endpoints(), (RIF(0)-edge).endpoints(), (edge*edge).endpoints())
print((RIF(0)+RIF(0,0)).endpoints(), (RIF(0)/RIF(0)).endpoints())

# Wide exponentials have asymmetric images. The decimal radius alone
# cannot distinguish a positive enclosure from one straddling zero.
u, v = exp(RBF(0,1)), exp(RBF(2,1))
print(u, u.mid(), u.rad(), u.contains_zero(), u > 0)
print(1/u, v, v.log(), v.sqrt())
print(exp(RBF(-2,1)) > 0, exp(RBF(0,10)).contains_zero())
print(sinh(RBF(2,1)) > 0, cosh(RBF(0,2)) > 0, tanh(RBF(2,1)) > 0, arctan(RBF(2,1)) > 0)
print(RBF(3,1)^2 > 0, RBF(3,1)^(-2) > 0, abs(RBF(-2,1)) > 0, log(RBF(3,1)) > 0)
w = CBF(RBF(0,1),1).exp()
print(w.real() > 0, w.imag() > 0, CBF(RBF(2,1),1).arg() > 0)
print(log(RIF(100),10) == 2, RIF(10,1000).log(10).endpoints())
m = abs(CBF(RBF(2,1),1))
print(m.contains_zero(), m >= 0, abs(CBF(RBF(2,1),2)) > 0)
print(bool(RIF(1,2) < sqrt(5)), bool(sqrt(5) > RIF(1,2)), error_name(lambda: bool(RIF(1,2) < sqrt(2))))
rel = RIF(1,2) < x
print(bool(rel.subs(x=3)), bool(rel.substitute(x=0)), bool((x > RIF(1,2)).subs(x=3)))
print(bool(RIF(0) < SR(I)), bool(RIF(0) > SR(I)))
print(error_name(lambda: RIF(1) + SR(1.5)), RIF(1) + SR(2), parent(RIF(1) + SR(2)) is SR)
print(error_name(lambda: x/RIF(0)))
print(RBF(infinity) - RBF(infinity))
print(CBF(1,infinity).arg(), CBF(1,-infinity).arg(), CBF(infinity,infinity).arg())
print(RIF(2)^RIF(1/2), RIF(4)^RIF(1/2))
print(RIF(2).log(1), RIF(1,2).log(1))
try:
    print(CBF(1,1) in RIF(1))
except ValueError as exc:
    print(type(exc).__name__)
print(sinh(RBF(2,1)), cosh(RBF(0,1)), tanh(RBF(2,1)), arctan(RBF(2,1)), arctan(RBF(-infinity)))
print(bool(RIF(0) < SR(-1+I)), bool(RBF(0) < SR(I)), error_name(lambda: bool(RIF(2) > SR(2+I))))
print(error_name(lambda: bool(RIF(1,2) != sqrt(2))), bool(RIF(1,2) != SR(3/2)))

# A ball represents its entire midpoint +/- radius, even after abs.
b = RBF(0,1)
a = abs(b)
print(a, a.mid(), a.rad(), a.rad().exact_rational(), a.lower(), a.upper(), a.contains_zero())
print(a.mid()-a.rad() in a, a.lower() in a, a.upper() in a, -1 in a, b in a, -2 in a)
print(exp(RBF(-1)) in exp(a), sin(RBF(-1)) in sin(a), 1 in -a)
for t in [abs(RBF(-2,1)), abs(CBF(0,1)), abs(CBF(0,b))]:
    print(t, t.mid(), t.rad(), t.lower(), t.upper(), t.contains_zero(), t.lower() in t, t.upper() in t)
near = RBF(1/8,1/16)
for t in [sqrt(near), log(near), cosh(b), exp(b)]:
    m, r = t.mid().exact_rational(), t.rad().exact_rational()
    print(t, t.lower() in t, t.upper() in t, t.lower() > 0, t.upper() < 0, t.contains_zero(),
          t.lower().exact_rational() == m-r, t.upper().exact_rational() == m+r)
s = abs(RBF(-1,2))
print(s.mid(), s.rad(), -1 in s, -2 in s, 3 in s, -1 in RealBallField(80)(s))
print(a.sqrt(), a.log())

# the norm of a vector takes |a|^2, not a^2, of complex entries: each row is
# the norm's field, and whether it contains the exact root, tightly
b = CBF(0, 1)
for v, sq in [(vector([b, 1]), 2), (vector([CBF(3, 4), 1]), 26), (vector([CIF(0, 1), 1]), 2), (vector([CIF(3, 4), 1]), 26),
              (vector([RBF(-3), 4]), 25), (vector([RIF(-3), 4]), 25), (vector(CBF, [b, 1]), 2), (vector(CIF, [CIF(3, 4), 1]), 26),
              (vector([ComplexBallField(80)(0, 1), 1]), 2)]:
    n = v.norm()
    lo, hi = n.lower().exact_rational(), n.upper().exact_rational()
    print(parent(n), lo^2 <= sq <= hi^2, hi - lo < 1/10^14)
print(vector([CBF(3, 4), 12]).norm(), norm(vector([CBF(3, 4), 12])), vector(CBF, [CBF(3, 4), 12]).norm(1))
n = vector([CBF(0, RBF(1, 1/8)), 1]).norm()
print(n.lower()^2 <= 1 + (7/8)^2, n.upper()^2 >= 1 + (9/8)^2, n.upper() < 2)
print(vector([QQbar(I), 1]).norm(), vector([QQbar(I), 1]).norm()^2 == 2, vector([AA(-3), 1]).norm())
