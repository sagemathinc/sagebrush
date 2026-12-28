# Which arguments a value made of callable expressions has: of a matrix those of the first entry that has all the
# others' (of a vector, all joined from the left), of the solution of a system those of both sides, also by keyword;
# and a constant function d(x) = 2 on the right of an expression is a function, not the number 2.
p(x) = x
q(y) = y
g(y,x) = 10*y+x
M = matrix([[p,q],[1,g]])
print(M[1,1](2,3), M(2,3), M.det()(2,3), M.trace()(2,3), (M*M)[0,1](2,3), M.base_ring())
print(matrix([[g,q],[1,p]])(2,3), matrix(2, 2, [p,g,q,1])(2,3), M.transpose()[0,0](2,3))
print(matrix([[p,1]]).stack(matrix([[g,1]]))(2,3), matrix([[p,1]]).augment(matrix([[g,1]]))(2,3), vector([p,q,g])(2,3))
U = matrix([[1,g],[0,1]])
d(y,x) = (x,y)
print(U.solve_right(B=d)(2,3), U.solve_right(d)(2,3), U(2,3)*U.solve_right(B=d)(2,3) == d(2,3))
J(x,y) = (x*y,x^2+y)
print(J.diff(1)(2,3)*vector([1,2]), J.diff()(2,3)*vector([1,2]), J.diff(0)(2,3), diff(J,1) == J.diff())
w(t) = (t^2,t^3)
print(w.diff(1), w.diff(2), w.diff(3)(5))
c(t) = 2
print(chebyshev_T(c,g)(2,3), chebyshev_U(c,g)(2,3))
var('a')
d(x) = 2
k(x) = 1/4
m(x) = pi
s(x) = sqrt(2)
for u in (a, x, pi, e, SR(3), 4/3*pi, a + 1, sin(x)):
    for v in (d, k, m, s):
        print(u, '|', u + v, u - v, u*v, u/v, u^v, (u*v)(3), (v*u)(3))
print((a*d)(3), (sqrt(2)*d)(7), sqrt(2)*m, sqrt(2) - k, (4/3*pi*d^3)(1), diff(pi*d), sum([pi*d, d]), bool(x == d), (x < d)(5), solve(x*d == 6, x)[0])
f(x) = pi*x
print(f(1) + (x - 1)*f.diff(x))
