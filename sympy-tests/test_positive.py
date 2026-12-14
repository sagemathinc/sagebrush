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
