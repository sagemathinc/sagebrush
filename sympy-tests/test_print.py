# Printed and LaTeX forms: SymPy's order of terms and factors, its Floats
# (15 digits alone, short inside an expression), quotients and powers.
from sympy.abc import X, Y, N, P, a, b


def show(e):
    lx = getattr(e, "_repr_latex_", None)
    print(str(e), "|", lx() if lx else "")


k = 2.5 ** 3.2
for e in [
    X**2 + X**3, 4*X**3 - 2*X + 7, X**2 - X, -X**3 + X**2, X - 1, -X + 1, -X**2 + 1, -2*X + 3,
    -X*Y + 1, -X + Y, Y - X, 1 - X - Y, -X**2 + Y, 2*X**2 - X,
    X**0.5 + X + 1, X**2 + X**0.5 + 1, X**1.5 + X, X**1.5 + X**2, X**3.5 + X**8.0, Y**0.5 + X,
    1.25 * X**3.2 / (k + X**3.2), 0.4 * Y**1.5 / (0.6**1.5 + Y**1.5), 6.0 / (1 + X**2.5),
    X / (X + 1), X**2 / (X + 1) + X, X / (X + 1) + X**2, 1 / (X + 1) + X, 1 / X, 1 / X**2, 1 / X + 1 / X**2 + 3,
    (X + 1)**2 + X, X*(2 - X) - 3*X, N*(1 - N) - N*P, 0.3*N*(1 - N/50), P*(N - 1),
    X / 2, 3*X/2 + Y/3, X**2/2 + X/3, a*X + b, b*X**2 + a*X, 3*X*Y, 2.5*X + 0.1, 1e-7*X + 1, 1e20*X,
    -X, -X / (X + 1) + 1, 2 - (X + 1)**2, 4.0 + 1.5*(X - 2.0), X**(-2.5) + 1,
]:
    show(e)

# A product to a Float power: the number factor's absolute value comes out as a
# Float, its sign stays with the rest (SymPy's Mul._eval_power).
from sympy import Rational
for e in [
    (X*Y/2)**0.5, (2*X)**0.5, (-X/2)**0.5, (-2*X*Y)**1.5, (X/2)**-0.5, (-3*X)**-1.5, (2*X)**2.0, (2*X)**1.0,
    (X/3)**0.25, (2.5*X)**0.5, (-1.5*X)**3.0, (1.0*X)**0.5, (-1.0*X)**0.5, (-X)**0.5, (X*Y)**0.5,
    (2*X)**Rational(1, 2), (2*X**2)**0.5, (2*X + 1)**0.5, (2*X)**0.5 + 1, Rational(1, 2)**-0.5, Rational(78, 283)**0.3,
]:
    show(e)

# The power of a number factor as SymPy's Float power rounds it (mpmath's), a power of a power whose exponent is
# below 1 in size, a value past a float's range on the way through subs, and an infinite or NaN factor.
from sympy import Float
for e in [
    (2*X**0.5)**0.5, (X**0.5)**0.5, (X**-0.5)**0.5, (X**0.5)**-1.5, (X**(Rational(1, 3)))**0.5, (X**0.5)**2.0,
    (2*X**0.5)**2.0, (X**1.0)**0.5, (X**1.5)**0.5, (X**2)**2.0, (X**-1.0)**0.5, (X**0.5)**Float(1.0),
    ((1e150*X)**2.0).subs(X, 1e-200), ((1e-150*X)**2.0).subs(X, 1e200), ((1e150*X)**2.0).subs(X, -1e-200),
    ((1e150*X*Y)**2.0).subs([(X, 1e-200), (Y, 2)]), ((1e200*X)**1.5).subs(X, 1e-250), (1e300*X**2.0 + X).subs(X, 1e-200),
    Rational(1, 2)**1075.0,
]:
    show(e)
print(((Float("inf")*X)**0.5).subs(X, 4), ((Float("nan")*X)**0.5).subs(X, 4), ((Float("-inf")*X)**2.0).subs(X, 1))
for q, x in [(Rational(9384, 3007), 0.46938775510204084), (Rational(9051, 5681), 2.306122448979592), (Rational(2, 3), 2.5),
             (Rational(5, 7), -1.5), (Rational(3, 11), 7.0), (Rational(3, 11), -3.0), (Rational(10, 3), 0.5)]:
    print(float(q**x).hex(), float(((q*X)**x).subs(X, 1)).hex())
print(((X**1e-200)**1e-200).subs(X, 0), ((X**Rational(1, 10**400))**1e300).subs(X, 0), ((X**(10**400))**0.5).subs(X, 1),
      ((1e15*X)**20.0).subs(X, 1e-20), (((2.0**500*X)**2.0) - 2.0**-200).subs(X, 2.0**-600), (1.1*X)**40.0,
      Rational(7, 3)**31.0, (Rational(7, 3)*X)**-31.0)

# A symbol's name in LaTeX: Greek letters, accents and styles, subscripts and superscripts.
from sympy import Symbol, latex, pi, sqrt, symbols
for name in """alpha beta gamma delta epsilon zeta eta theta iota kappa lamda lambda mu nu xi omicron pi rho sigma tau
upsilon phi chi psi omega Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lamda Lambda Mu Nu Xi Omicron Pi Rho
Sigma Tau Upsilon Phi Chi Psi Omega THETA LAMDA OMICRON Varphi varepsilon varkappa varphi varpi varrho varsigma vartheta
aleph beth daleth gimel ell eth hbar Hbar hslash mho wp digamma infty partial Re
x1 x_1 x_12 x_ab x012 x1y A1B2_3 theta1 theta_1 theta_max alpha12_3 sigma_x x_theta x_theta1 x_theta_1 x_1_2 mu_alpha
x__2 x__a_b x_1__2 x__1__2 x^2 x_0^2 x___1 x_ x__ _x __x ___x _x_1 _x1 _theta ^x xi1 k_B DeltaT Delta_t learning_rate
xhat xHat xbar xdot xddot xdddot xddddot xvec xtilde xgrave xacute xcheck xbreve xmathring xprime xprm xbold xbm xcal
xscr xfrak xnorm xavg xabs xmag thetahat thetadot_1 sigmahat2 xhatbar x_yhat x__yhat_z hat bar ddot cabs damage
x_{1} x_{1}_2 \\theta \\theta_1 \\hat{x}_1 θ θ_1 x' x_i'""".split():
    s = Symbol(name)
    print(name, "|", latex(s), "|", latex(s**2), "|", latex(X**s/3), "|", latex(sqrt(s)))
theta, x_1, up = symbols("theta x_1 up__2")
for e in [
    theta**2*x_1/2, 2*pi*theta, theta**x_1, up*x_1, up**x_1, up**0.5, up**Rational(2, 3), 1/up**2, (theta + 1)/x_1,
    # (a Float base has braces, a digit after a digit a dot)
    0.5**X, 3*0.5**X*Y, 1e-5**X, 1e20**X, 0.5**(-X), 2*2**X, 2*2**X*3**Y, 2**X*3**Y, 2**Y*X/3, 2**X*3**Y/5,
    x_1*2**X, -3*2**X, 2*sqrt(2)*2**X, 3*2**Rational(1, 3), Rational(3, 4)*2**X, 2.0*2**X, 1.5*2**X, 7*2**X*0.5**Y,
]:
    show(e)

# Digits of other scripts, and signs that hold a digit's value but are no decimal digits (a superscript two, a half).
for name in ["\u00b2H", "x\u2081", "theta\uff13", "H\u20821", "x\u00b23", "x\u00bd2", "x3\uff13", "\uff133", "\uff13x", "x\u0663", "\u00e91",
             "e\u03011", "x_\uff13", "xhat\uff13", "alpha\u24611", "x.\uff13", "x.3"]:
    s = Symbol(name)
    print(ascii(name), "|", latex(s), "|", latex(2*s), "|", latex(2**s*3**Y), "|", latex(3*s**2/5))
# (only the factor just before counts: a blank name between two digits)
print(repr(latex(2*Symbol(" ")*Symbol("4"))), repr(latex(X/(Symbol(" ")*Symbol("4")*Symbol("5")))))
# A negative Float base has braces around its parentheses.
for e in [(-0.5)**X, (-1e-5)**X, 3*(-2.0)**X*Y, (-0.5)**(-X), Y/(-0.5)**(X + 1)]:
    print(latex(e))
