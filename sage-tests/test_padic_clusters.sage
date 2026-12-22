# Sage 10.10. Roots over Qp and Zp of polynomials whose coefficients carry
# precision: clusters of roots, repeated residue factors, roots of large or
# negative valuation, coefficients indistinguishable from 0; and Zp
# factorizations with a nonunit leading coefficient or content. The last
# rows are from a seeded random sweep (planted roots with chosen
# separations), where Sagebrush refused before.
x = polygen(QQ)
def run(i, f):
    try:
        v = f()
    except Exception as e:
        v = type(e).__name__
    print(i, v)
def cut(K, f, precs):
    c = f.list()
    return K["x"]([K(a) if N is None else K(a, N) for a, N in zip(c, precs)])
def fac(g):
    F = g.factor()
    return (F, F.unit(), [(h.list(), e) for h, e in F])

run("cube", lambda: (x^3-27).roots(Qp(3,5)))
t = Qp(2,5,print_mode="terse")["t"].gen()
run("scaled", lambda: (t^2-64).roots())
F = Qp(5,5)
run("cluster", lambda: F["t"]([F(0,4),0,1]).roots())
run("merged", lambda: ((x-1)*(x-9)*(x-17)).roots(Qp(2,4)))
run("parts", lambda: ((x-1)*(x-82)*(x-2)^2).roots(Qp(3,4)))
run("no roots", lambda: Qp(2,2)["x"](x^2+1).roots())
run("Zp linear", lambda: Zp(5,5,print_mode="terse")["x"](5*x-1).factor())
for mode in ("terse", "series"):
    Z = Zp(5, 5, print_mode=mode)
    for f in (5*x-1, 5*x^2-x, 10*x+5, 25*x^2-1, 5*x^2+x+1, 5*x^2-6*x+1, 50*x^2-2, 25*x+50, 125*x^2-5, 50*x-5, 5*x+25, 75*x^2-3*x):
        run(mode, lambda: fac(Z["x"](f)))
run("exact zeros", lambda: cut(Qp(3,9), 3*(x-1062882)*x*(x-2), [None, 11, None, None]).roots())
run("undetermined top", lambda: cut(Qp(3,8,print_mode="terse"), x^3-11*x+22, [None, 0, None, 0]).roots())
run("multiplicities", lambda: (t^2-64).roots(multiplicities=False))
run("secure", lambda: F["t"]([F(0,4),0,1]).roots(secure=True))
run(74, lambda: (-1*(x^2+(-4)*x+(6))*(x-(-1246))^1*(x-(3/25))^1*(x-(19))^1).roots(Qp(5,6,print_mode="series")))
run(315, lambda: (1*(x-(13))^1*(x-(1))^1*(x-(-13))^1).roots(Qp(2,2,print_mode="val-unit")))
run(243, lambda: (2*(x-(-14/49))^1*(x^2+(-2)*x+(2))*(x-(0))^1*(x-(49*4))^1).roots(Qp(7,3,print_mode="val-unit")))
run(114, lambda: Qp(2,3,print_mode="val-unit")["x"](x^3+(2)*x^0+(2)*x^1+(21)*x^2).roots())
run(147, lambda: (3*(x-(26))^2*(x-(-4/25))^1*(x-(1876))^1*(x-(-374))^1).roots(Qp(5,9,print_mode="series")))
run(553, lambda: Zp(7,2,print_mode="series")["x"](1*(x-(-2))^1*(x-(-343))^1*(x-(49*-5))^1*(x-(1))^1).roots())
run(171, lambda: (3*(x-(25/49))^1*(x-(4/49))^1*(x-(-5/49))^1).roots(Qp(7,4,print_mode="series")))
run(161, lambda: cut(Qp(2,3,print_mode="val-unit"), 1*(x^2+(8)*x+(2))*(x-(6))^1*(x-(9))^1, [None, None, None, None, None]).roots())
run(127, lambda: (2*(x-(-12))^1*(x-(-6))^1*(x-(3))^1*(x-(-3906246))^1*(x-(19))^1).roots(Zp(5,9,print_mode="val-unit")))
run(465, lambda: Zp(2,4,print_mode="series")["x"](4*(x-(-8/2))^1*(x-(128))^1).roots())
run(471, lambda: cut(Qp(2,8,print_mode="series"), 1*(x^2+(0)*x+(5)), [0, None, 11]).roots())
run(47, lambda: (1*(x-(-54))^1*(x^2+(-2)*x+(-8))*(x-(-243))^1*(x-(-81/3))^1).roots(Qp(3,5,print_mode="val-unit")))
run(163, lambda: Qp(2,9,print_mode="val-unit")["x"](3*(x^2+(0)*x+(-5))*(x^2+(7)*x+(5))).roots())
run(301, lambda: (3*(x-(27*4))^1*(x-(59049))^1*(x-(2))^1).roots(Qp(3,2,print_mode="series")))
run(278, lambda: (4*(x^2+(-3)*x+(-6))*(x-(1536))^1*(x-(12))^1).roots(Qp(2,2,print_mode="terse")))
run(137, lambda: (-1*(x-(31254))^1*(x-(4))^1*(x-(5*-4))^1*(x-(5*-1))^1).roots(Zp(5,5,print_mode="val-unit")))
run(538, lambda: Qp(2,2,print_mode="terse")["x"](3*(x-(8*5))^1*(x-(-14/2))^1*(x-(-2))^2).roots())
run(91, lambda: fac(Zp(5,5,print_mode="terse")["x"](5*(x-(26))^1*(x-(-15/25))^1)))
run(8, lambda: fac(Zp(3,8,print_mode="val-unit")["x"](3*(x^5+(24)*x^0+(-27)*x^1+(19)*x^2+(-22)*x^3+(-28)*x^4))))
run(506, lambda: cut(Qp(2,7,print_mode="series"), x^3+(0)*x^0+(28)*x^1+(28)*x^2, [7, None, 8, None]).roots())
run(36, lambda: Qp(2,8,print_mode="series")["x"](-1*(x-(-512))^1*(x-(8192))^1*(x-(3))^1).roots())
run(259, lambda: Qp(7,2,print_mode="terse")["x"](1*(x^2+(3)*x+(4))*(x-(2))^1).roots())
run(18, lambda: (1*(x-(27*-3))^1*(x-(3*-5))^1*(x-(-19682))^2*(x-(4))^1).roots(Qp(3,7,print_mode="series")))
run(132, lambda: Qp(2,6,print_mode="series")["x"](2*(x-(-8192))^1*(x-(-12288))^1*(x-(0/2))^1*(x-(12))^1*(x-(-7/4))^1).roots())
run(228, lambda: cut(Qp(7,3,print_mode="terse"), 2*(x-(-352947))^1*(x-(343*-3))^1*(x-(343*-4))^1, [None, None, None, None]).roots())
run(66, lambda: (3*(x-(7))^1*(x-(-8))^1*(x-(-39365))^1*(x-(9))^1*(x-(1459))^1).roots(Zp(3,4,print_mode="series")))
run(358, lambda: Qp(2,4,print_mode="val-unit")["x"](4*(x-(16/2))^1*(x-(12))^1*(x-(-12/4))^1).roots())
run(41, lambda: (-1*(x^2+(1)*x+(8))*(x-(13))^1*(x-(244))^1).roots(Qp(3,6,print_mode="val-unit")))
run(408, lambda: (1*(x-(2))^1*(x-(-79/9))^1*(x^2+(6)*x+(-3))*(x-(83/9))^1).roots(Qp(3,8,print_mode="series")))
run(26, lambda: (-1*(x-(-621))^1*(x-(4))^1*(x-(-3906246))^1*(x-(46879))^1).roots(Qp(5,2,print_mode="val-unit")))
