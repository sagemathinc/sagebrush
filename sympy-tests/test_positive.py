# Principal square roots and symbols with assumptions, as in SymPy 1.14.
import sympy as sp
t = sp.symbols('t', positive=True)
print(sp.sqrt(t**2))

print(sp.sqrt(t**2 + 2*t + 1))
print(sp.diff(sp.sqrt(t), t))
print(sp.sqrt(t)**2)

half = sp.Rational(1, 2)
a, b = sp.symbols('a b', positive=True)
p = sp.Symbol('t', positive=True)
plain = sp.Symbol('t')
print(t.is_positive, t.is_real, p == t, p == plain, plain == p, p == sp.Symbol('t', real=True))
print(sp.sqrt(t**4), sp.sqrt(4*t**2), (t**2)**half, sp.sqrt(p**2), sp.sqrt(a**2*b**2))
print(sp.sqrt(t**3), sp.sqrt(8*t**2), sp.sqrt(t**-2), sp.sqrt((t + 1)**2))
print(sp.solve(t**2 - 4, t), sp.solve(t**2 - 4), sp.solve(t**3 - t, t, dict=True))
print(sp.solve(t**2 + 1, t), sp.solve(t + 1, t), sp.solve(t**2 - 0.09, t))
print(sp.solve(t**2 - 4, plain), sp.solve(plain**2 - 4, t), sp.solve(plain**2 - 4, plain))
print((t + 1).free_symbols == {t}, (t + 1).subs(plain, 0), sp.diff(t, plain))

r = sp.symbols('r', real=True)
x = sp.symbols('x')
print(sp.sqrt(r**2), (r**2)**half, sp.sqrt(r**4), sp.sqrt(4*r**2), sp.sqrt((r - 1)**2))
print(sp.sqrt(x**2), (x**2)**half, sp.sqrt(x**4), sp.sqrt(4*x**2), sp.sqrt(t**2*x**2))
for value in [2, 8, x, x**2, r**2, 0, 9, sp.Rational(2, 3), t**2 + 2*t + 1]:
    root = sp.sqrt(value)
    print(root, str(root), sp.latex(root), root._repr_latex_())
print(sp.diff(sp.sqrt(t), t)._repr_latex_(), sp.sqrt(x)**2, sp.sqrt(x**2).subs(x, -3))
print(sp.sqrt(plain**2), sp.sqrt(sp.Symbol('r')**2), sp.sqrt(r**2)**2, sp.sqrt(r**2*x**2))
print(sp.sqrt(x**2).subs(x, t), sp.sqrt(x**2).subs(x, r), sp.sqrt(r**2).subs(r, t))
print(sp.solve(t**2 + 4*t + 2, t), sp.solve((t**2 + 1)*(t - 3), t))
print((t**2)**sp.Rational(3, 2), (r**2)**-half, sp.sqrt(t**r), sp.latex(sp.sqrt(sp.sqrt(x))))
print(sp.sqrt((1 - t)**2), sp.sqrt(x**sp.Rational(2, 3)), sp.sqrt(x**0.5), sp.sqrt(8.0))
print((1 + sp.sqrt(x**2)).subs(x, t), sp.sqrt(2*x**2).subs(x, t))
print(sp.sqrt(2)*sp.sqrt(3), sp.sqrt(1 + sp.sqrt(2)), sp.sqrt(2 + sp.sqrt(2)))
print(1 - sp.sqrt(2), (sp.sqrt(t)**2).is_positive, sp.sqrt(r**6), sp.diff(sp.sqrt(t)))

# The review of the first draft (#13899): an assumption stays with its own
# symbol, through subs too; Abs of a real root multiplies back to a power, and
# its derivative is sign; a factor that may be zero stays under the root.
v, y = sp.Symbol('r'), sp.Symbol('y')
z = (r**2)**half
print(((v**2)**half).subs(y, x).subs(v**2, 9), sp.sqrt(v**2 + y).subs(y, 0), (z + v).subs(y, x))
print(z*z == r**2, z*z, z**3, z*z*z*z, z**-2, sp.solve(z*z - 4, r), sp.solve(z**2 - 9, r))
print(((4*r**6)**half).subs(r, 2), sp.sqrt(4*r**6).subs(r, -1), (sp.sqrt(4*r**6)**2).subs(r, 1))
print(sp.diff(z, r), sp.diff(z, r).subs(r, -2), sp.diff(r*z, r), sp.diff(z**3, r), sp.latex(sp.diff(z, r)))
print(((x/r**2)**half).subs(x/r**2, 9), sp.sqrt(x/r**2), sp.sqrt(x/t**2), sp.sqrt(x*r**-4))
print(sp.sqrt(t**2).subs(t**2, 9), (t**3).subs(t**2, 4), (t**3).subs(t**2, x), (x*t**3).subs(t**2, 4))
print(t.subs(t**2, x), (t**3).subs(t**-2, 4), (t**x).subs(t**2, 4), (t**2 + t).subs(t**2, 9))
print(sp.sqrt(t**x).subs(x, 2), sp.sqrt((r - t)**2).subs(r, 0), sp.sqrt(t**3).subs(t, a**2).subs(a**3, 1))
print(sp.sqrt(4*t**r), sp.sqrt((t**r + 1)**2), sp.diff(sp.sqrt((t - 1)**2) + t, t))
print(sp.diff(sp.sqrt((t - 1)**2), t).subs(t, 3), sp.sqrt((t - 1)**2).subs(t, 3))

# The second review (#13899): subs between a plain symbol and a positive or
# real one of its name substitutes (the two are SymPy's different symbols, so
# the pair is not one that changes nothing), and the result has the new one's
# assumptions.
u = sp.Symbol('t')
f = sp.sympify('t**2 - 4').subs(u, t)
print(sp.solve(f, t), sp.solve(f), sp.solve((u**2 - 4).subs(u, t), t), sp.solve((t**2 - 4).subs(t, u), u))
print(sp.sqrt(t**2).subs(t, u), sp.sqrt(t**2).subs(t, u).is_positive, sp.sqrt(t**2).subs(t, u).is_real)
print(sp.sqrt(u**2).subs(u, t), sp.sqrt(u**2).subs(u, t).is_positive, u.subs(u, t).is_positive, t.subs(t, u).is_positive)
print(sp.sqrt(v**2).subs(v, r), sp.sqrt(r**2).subs(r, v), sp.sqrt(r**2).subs(r, sp.Symbol('r', positive=True)))
print(sp.solve((v**2 - 4).subs(v, r), r), t.subs(t, u) == u, u.subs(u, t) == t)
print((t + 1).subs({t: 2, u: 3}), (t + 1).subs({u: 3, t: 2}), (u + 1).subs({t: 2, u: 3}))

# The review of the master merge (#13899): a Float power of a product or of a
# power keeps the symbols' assumptions, so subs still finds them.
print(((2*a)**2.0).subs(a, 3), ((-2*a)**2.0).subs(a, 3), ((a**half)**0.5).subs(a, 16))
print(((a**half)**0.5).is_positive, ((3*a)**0.5).is_positive, sp.sqrt(((2*a)**2.0)**2).subs(a, 1))
for f in ((4*a)**0.5, (a**0.5)**0.5):
    print(f.subs(a, 16), sp.diff(f, a).subs(a, 16), f.free_symbols == {a})
try:
    print(sp.nsolve(sp.sympify('a**2 - 2'), a, 1))
except TypeError:
    print("TypeError")
print(sp.nsolve(a**2 - 2, a, 1), sp.nsolve(sp.sympify('a**2 - 2'), sp.Symbol('a'), 1))

# The merge with N, evalf, pi and Rational's p and q (#13899): these carry the
# assumptions too, and a constant's own sign counts.
w = sp.Symbol('x', real=True)
R = sp.Rational
print(sp.sqrt(sp.pi**2*t**2) == sp.pi*t, sp.sqrt(sp.pi**2), sp.pi.is_positive, (sp.pi*t).is_positive, (t + sp.pi).is_positive)
print(sp.sqrt((1 - sp.sqrt(2))**2), ((1 - sp.sqrt(2))*t).is_positive, sp.sqrt((1 - sp.sqrt(2))*t), sp.sqrt(1 - sp.sqrt(2)))
print((r**2 + 1).is_positive, (r**2 + x).is_positive, sp.sqrt((r**2 + 1)**2))
print(sp.sqrt(t**2).evalf(subs={t: 3}), z.evalf(subs={r: -2}), z.evalf(30, subs={r: -sp.pi}), sp.diff(z, r).evalf(subs={r: -3}))
print((t + 1).evalf(subs={t: 2, u: 1}), (u + 1).evalf(subs={u: 1, t: 2}), (t + 1).evalf(subs={'t': 3, t: 2}), t.evalf(subs={u: 1}))
print((x + 1).evalf(subs={x: sp.sqrt(t), t: 4}), sp.N(sp.sqrt(2)*t, 20, subs={t: sp.sqrt(2)}), (w + t).n(5, {w: R(1, 3), t: 1}))
print((2*t/(3*t)).p, (R(2, 3)*t).subs(t, R(9, 4)).q, isinstance(t/(2*t), R), (R(1, 2)*t).free_symbols == {t}, (sp.pi*t).free_symbols == {t})
print(sp.sqrt(2)*sp.sqrt(6), (R(2, 3)*t**2)**half, sp.sqrt(R(8, 27)*r**2), sp.sqrt(6*t)*sp.sqrt(6*t), R(2, 3)**R(3, 2))
print(z.subs(r, sp.sqrt(2)), z.subs(r, 1 - sp.sqrt(2)), z.subs(r, -sp.pi), z.subs(r, -t), sp.diff(z, r).subs(r, -t))
print(sp.diff(sp.pi*z, r), sp.diff(sp.sqrt((r - sp.pi)**2), r).subs(r, 3), sp.sqrt(t).subs(t, R(1, 2)), (1/sp.sqrt(t)).subs(t, R(1, 2)))
print((t**R(3, 2)).subs(t, R(1, 2)), (t**R(1, 3)).subs(t, R(1, 2)), sp.sqrt(t).subs(t, sp.pi**2), sp.sqrt(float('inf')))
# A power of a positive t replaced: sqrt(t) is x, not sqrt(x**2), another value at x = -1.
g = sp.sqrt(t)
print(g.subs(g, x), (t + g).subs(g, x), (t**R(3, 2)).subs(g, x), (t**R(3, 2)).subs(g, -2), (t**x).subs(g, y), (t**x).subs(t**2, y))
print((t**x).subs(t**2, 4), (t**2 + 1/t).subs(1/t, x), (t**0.5).subs(t**0.5, x), (t**3).subs(t**2, x), (t*a).subs(g, r))
print(sp.solve(4*t**2 - 9, t)[0].p, sp.solve(sp.diff(t**3 - 12*t, t), t), sp.nsolve(sp.pi*t - 1, t, 1), sp.nsolve(z - 2, r, -1))
print(sp.latex(sp.N(sp.pi, 30)), sp.latex(sp.Matrix([g, z])), sp.latex(sp.sqrt(sp.pi)*z), sp.latex(sp.N(1e-30, 5)))
try:
    print(sp.nsolve(t**2 - 2, u, 1))
except TypeError:
    print("TypeError")

# The review of the second master merge (#13899): one normal form of powers,
# so f.subs(x, a) is the f built with a, for every exponent and depth.
third = R(1, 3)
s = sp.sqrt
print(s(2*s(x)) == s(2)*s(s(x)), s(2*s(x)).subs(s(s(x)), -1), s(s(x)).subs(x, 9), s(x**0.5).subs(x, 4))
print(1 - sp.Integer(-1)**R(1, 4), (sp.Integer(-1)**R(2, 3))**half, 1/(sp.Integer(-1)**R(2, 3))**half, (sp.Integer(-1)**R(2, 3))**2)
for q in (half, -half, R(3, 2), third, -third, R(5, 3)):
    print(q, (x**q).subs(x, r**2) == (r**2)**q, (x**q).subs(x, r**2), (x**q).subs(x, 8*t), (x**q).subs(x, t**2), (x**q).subs(x, 12))
print(s(s(t + 1)).subs(s(t + 1), 4), s(s(4*r)).subs(r, 4), s((r + 1)**2).subs(r + 1, -2), s((r + 1)**2).subs(r, -3))
print(((t**2)**0.5).subs(t, x).subs(x, -3), (t**3)**third, (8*t*x)**third, (r**3)**third, ((r**2)**third).subs(r, -8))
print(s(6)*s(R(23, 24)*x**2), s(2)*x*s(3), (z**R(3, 2))**2, (z**R(3, 2))**4, ((z**R(3, 2))**2).subs(r**2, -r))
print((r**2*z).subs(r**2, x), (r**2*z).subs(r**2, y*r), (r**4 + z).subs(r**2, y), s((t + 2 - sp.pi)**2))
print((t + s(2) - 1).is_positive, (t + 1 - s(2)).is_positive, (t + sp.pi - 2).is_positive, s((1 - s(2) - t)**2*t**2) == t*(t + s(2) - 1))
# A symbolic exponent: only its number's part can hold the power replaced.
print((x**y).subs(x**2, a), (x**y).subs(s(x), a), (x**(2*y)).subs(x**2, a), (x**(y + 2)).subs(x**2, a), (x**2*x**y).subs(x**2, a))
print((x**(y + 4)).subs(x**-2, a), (x**(x**2)).subs(x**2, a), (3*x**(y + 2)*y).subs(x**2, y), (x**2*x**x/2).subs(x**2, a))
print(sp.Integer(0)**t, (t - t)**(t + 1), (x**t).subs(x, 0), (x**t + t).subs(x, 0), (x**r).subs(x, 0), (x**y).subs(x, 0).subs(y, t))
print(((t + 1)**(t + 2)).subs(s(t + 1), x), ((t + 1)**(x + 1)).subs((t + 1)**third, -2), (t**(x + 1)).subs(s(t), y))
g = (t**(x + 1)).subs(s(t), y)
print(s(g.subs(y, 1).subs(x, 2)), s(g**2).subs(y, 3).subs(x, 1), (t**(x + t)).subs(s(t), y), (t**(x + s(t) + 1)).subs(s(t), y))
print((t**(x + y + 2)).subs(t**2, a), (t**(x + 1)).subs(t**2, a), (t**(x + 1) + t).subs(s(t), 3), (t**x + t**(x + 1)).subs(s(t), 3))

# The hostile review of that form (#13899): a root with a huge denominator, a
# negative constant's root (no I here, so compared, not printed), and a sum in
# the exponent that holds the replaced power itself.
i = s(-sp.pi)
print(sp.Integer(2)**R(0.1), sp.Integer(2)**R(-0.1), (2*x)**R(0.7), (x**R(0.3)).subs(x, 2), R(2, 3)**R(333333333, 10**9))
print(i + 2*i == 3*i, 3*i - 2*i == i, x*i + 3*x*i == 4*x*i, 1/i == i**-1, 1/i - i**-1, hash(1/i) == hash(i**-1), (1/s(x)).subs(x, -sp.pi) == 1/i)
print(sp.diff(x**2*i, x) == 2*x*i, (x*i + i).subs(x, 2) == 3*i, (2*i).subs(i, y), s(-4*sp.pi) == 2*i, s(-2*sp.pi) == s(2)*i, i**3 == -sp.pi*i)
print(i*i, i**4, i*s(-2*sp.pi), s(-sp.pi**3) == sp.pi*i, s(-1/sp.pi) == i/sp.pi, 3*s(-s(2)) - s(-s(2)) == 2*s(-s(2)), s(-sp.pi*s(2))**2)
for b in (x, r, t):
    print((b**(b + 1)).subs(s(b), 2), (b**(b + 2)).subs(s(b), 2), (b**(b**2 + 2)).subs(b**2, 4), (b**(b + y + 2)).subs(s(b), 2), (b**(1/b + 1)).subs(1/b, 2))
    print((b**(b**2 + b*y + 3)).subs(b**2, 4), (b**(b + 1)).subs(b**2, 4), (b**(b + y)).subs(s(b), 4))
print(((x + 1)**(s(x + 1) + 3)).subs(s(x + 1), 2), sp.diff(sum(s((r - k)**2) for k in range(40)), r).subs(r, 100))
# The second round: negative factors of a positive constant, and coefficients that stay outside the root.
q = sp.sqrt(2)
A = (1 + sp.pi)*i
print(s(-3*sp.pi)*s(-1/(3 - sp.pi)) == s(3)*i*s(-1/(3 - sp.pi)), s(-2*sp.pi)*s(-1/(1 - q)) == q*i*s(-1/(1 - q)))
for c in (sp.pi, 2*sp.pi, sp.pi*(1 - sp.pi)**2, sp.pi*(1 - q)**2, sp.pi/(1 - sp.pi)**2, sp.pi*(3 - sp.pi)**2, 3*sp.pi/4):
    n = s(-c)
    print(sp.N(n/i), sp.N(n**3/i), sp.N(n*i), n + 2*n == 3*n, 1/n == n**-1)
print(s(-sp.pi*(3 - sp.pi)**2) == (3 - sp.pi)*i, s(-sp.pi*(3 - sp.pi)**2) == (sp.pi - 3)*i, s(-sp.pi*(1 - q)**2)/i == q - 1)
print(i*0.5 + i*1.5 == 2.0*i, 1/(i*2.0) == (i*2.0)**-1, (1.5*i).subs(i, y), A + 2*A == 3*A, 2*A - A == A, sp.diff(x**2*A, x) == 2*x*A)
