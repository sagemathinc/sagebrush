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
