# bool() under assumptions, round two of #2640's review: a positive multiple of an assumption by an irrational
# constant (in several variables too), an assumption whose bounds can't be computed (1/x > 0: a division by zero),
# and an exact integer past the floats.  Sage 10.10's answers; where it decides more than Sagebrush, the row says.
x, y = var('x y')

def q(tag, assumptions, queries):
    forget()
    for a in assumptions:
        assume(a)
    out = []
    for e in queries:
        try:
            out.append(bool(e))
        except Exception as err:
            out.append(type(err).__name__)
    print(tag, out)

q("x>y", [x > y], [pi*x > pi*y, sqrt(2)*x > sqrt(2)*y, x > y, 2*x >= 2*y, x + 1 > y, x > y + 1])
q("x>=y+1", [x >= y + 1], [x > y, x - y > 0, x >= y + 1])
q("x>0", [x > 0], [x + 10^400 > 0, x + 10^400 >= 10^400])
q("x>pi", [x > pi], [x > 3, x > 0, pi*x > 9])
forget()
# solve(True, ...): each unknown an arbitrary constant with a fresh name, never one of the unknowns (Sage's
# indices depend on the session; the test prints whether each constant is new)
c1, c2 = var('c1 c2')
s = solve(True, c1, y)[0]
print([str(r.lhs()) for r in s], [str(r.rhs()) not in ('c1', 'y') for r in s], len(set(str(r.rhs()) for r in s)))
# round three: an offset with an irrational multiple in several variables (Sage decides it), and none with a
# rational one; solve(True)'s constants never a variable an assumption names
q("x>y r3", [x > y], [pi*(x-y)+1 > 0, pi*(x-y) > -1, sqrt(2)*(x-y)+1 > 0, 2*(x-y)+1 > 0, pi*(x-y) > 1, 3*(x-y) > -2])
q("x>=y+1 r3", [x >= y + 1], [pi*(x-y-1) + 1 > 0, 2*(x-y) > 0])
forget()
assume(c2 > 0)
p = solve(True, c1, y)[0][0].rhs()
print(str(p) not in ('c1', 'c2', 'y'), bool(p == c2), bool(p > 0))
forget()
# round four: an offset in several variables when the relation's own coefficient is irrational; never with a
# floating-point coefficient
q("pi(x-y)>0 r4", [pi*(x-y) > 0], [pi*(x-y)+1 > 0, 2*pi*(x-y)+1 > 0, (x-y)+1 > 0, x > y, 2*(x-y)+1 > 0, pi*(x-y) > -1])
q("3x>y r4", [3*x > y], [1.0*x - (RR(1)/3)*y + 1 > 0, x - y/3 + 1 > 0, pi*(3*x-y)+1 > 0])
forget()
# round five: a floating-point offset with exact coefficients keeps the inference
q("x>y r5", [x > y], [pi*(x-y) > -0.5, pi*(x-y) + 1.0 > 0])
forget()
# final round: a rounded coefficient inside a product (RR(1)/3*pi) gives no offset
q("3pi x > pi y", [3*pi*x > pi*y], [pi*x - (RR(1)/3)*pi*y + 1 > 0])
forget()
# CC and CDF coefficients are inexact too
q("3x>y cc", [3*x > y], [CC(1)*x - (CC(1)/3)*y + 1 > 0, CDF(1)*x - (CDF(1)/3)*y + 1 > 0])
forget()
# a floating-point factor common to every coefficient (a uniform multiple of the assumption) keeps the offset
q("x>y uniform", [x > y], [(RR(1)/3)*pi*(x-y) + 1 > 0, CC(1,0)*pi*(x-y) + 1 > 0])
forget()
# a floating-point assumption: an exact multiple of it (the same rounded coefficients) keeps the offset
q("x>RR(1)/3*y", [x > RR(1)/3*y], [pi*(x - RR(1)/3*y) + 1 > 0, sqrt(2)*(x - RR(1)/3*y) + 1 > 0, pi*(x - RR(1)/3*y) > 0, 3*x - y + 1 > 0, pi*(3*x - y) + 1 > 0, 2*(x - RR(1)/3*y) + 1 > 0])
forget()
# solve(True)'s constants are never a symbol the session declared (c3 here would alias the user's c3)
cs = var(' '.join('c%d' % i for i in range(1, 41)))
assume(c2 > 0)
p = solve(True, c1, y)[0][0].rhs()
print(any(bool(p == v) for v in cs), bool(p.subs(c3 == 7) == 7), bool(p.subs(c9 == 7) == 7))
forget()
# a symbol made from a string is never one of solve(True)'s constants
s1 = SR('c%d' % (40 + 1)); s2 = SR('c%d' % (40 + 2)); s3 = SR('c%d' % (40 + 3))
p = solve(True, x)[0][0].rhs()
print([bool(p == s) for s in (s1, s2, s3)], bool(p.subs(s1 == 7) == 7))
forget()
# the offset rule computes with the floating-point numbers' exact values: no underflow or rounding makes an
# implication, and no rounding loses one
a = RR(1)/4; t = 1/2^1100
q("x>ay tiny", [x > a*y], [(pi + t)*x - a*pi*y + 1 > 0])
q("x>y rescale", [x > y], [(ComplexField(100)(1, 0)/2)*pi*(x - y) + 1 > 0, RealField(100)(1/3)*pi*(x - y) + 1 > 0])
a = RR(1)/3
q("y>ax", [y > a*x], [pi*(y - a*x) + 1 > 0])
n = 2^54
q("nx>(n+1)y", [n*x > (n + 1)*y], [RR(1)*(x - y) + 1 > 0, RR(1)*(n*x - (n + 1)*y) + 1 > 0, pi*RR(1)*(n*x - (n + 1)*y) + 1 > 0])
