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

# An unevaluated symbolic sum can be refused. It must never be
# silently replaced by the result of a numerical conversion.
def implicit_ball_sum():
    try:
        return parent(RBF(1) + pi) is RBF
    except NotImplementedError:
        return False

print(implicit_ball_sum(), parent(RBF(1) + RBF(pi)) is RBF)

# Outward decimal rounding leaves the stored radius unchanged.
print(wide * 1, (wide * 1).rad().exact_rational())

# A mixed SR operation returns a symbolic object in Sage. Refusal is
# permitted when that object cannot be represented, numerical coercion isn't.
def symbolic_or_refused(fn):
    try:
        return parent(fn()) is SR
    except NotImplementedError:
        return True

print(symbolic_or_refused(lambda: RIF(1)+SR(2)), symbolic_or_refused(lambda: RIF(2)==SR(2)))
print(abs(RIF(-2,0)).endpoints(), abs(RIF(-3,1)).endpoints(), abs(RIF(0,4)).endpoints())
print(RIF(1,float('nan')).endpoints(), RIF(1,RIF(-1,1).log()).endpoints())
print(1/RIF(0,0), -1/RIF(0,0), 1/RIF(0).bisection()[0], 1/RIF(0).bisection()[1])

# Sage handles these exponents even with infinity. The corresponding
# range errors are pinned separately in the interval doctests.
def positive_infinity_or_error(fn, error):
    try:
        return fn() == RIF(infinity)
    except error:
        return True

print(RIF(2^-1100)*RIF(2^1100), positive_infinity_or_error(lambda: RIF(infinity)/RIF(2^-1100), ZeroDivisionError),
      positive_infinity_or_error(lambda: RIF(2^1100)+RIF(infinity), OverflowError))
print((RIF(0,1)^(-2)).lower(), 1 in RIF(-1,1)^(-2), (RIF(-1,1)^(-2)).upper())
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
