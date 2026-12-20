# Factorization over number fields: multivariate (Trager's norm method) and Hecke polynomials with a character, against Sage 10.10.
import sys
sys.tracebacklimit = 0
X = polygen(QQ, 'X')
def T(tag, f):
    try: print(tag, f())
    except Exception as e: print(tag, "ERR", type(e).__name__, str(e)[:120])
R.<x,y> = QQ[exp(2*I*pi/5)][]
T("z5", lambda: (x^5 + y^10).factor())
T("z5b", lambda: (x^6 - y^3).factor())
K.<a> = NumberField(X^2 - 2)
P.<u,v> = K[]
T("q2a", lambda: (u^2 - 2*v^2).factor())
T("q2b", lambda: (u^4 - 4*v^4).factor())
T("q2c", lambda: ((u - a*v)^3 * (u + 1)^2).factor())
T("q2d", lambda: (3*u^2*v - 6*v^3).factor())
T("q2e", lambda: (u^2 + v^2 + 1).factor())
T("q2f", lambda: ((u + a)*(v - a)*(u*v - 2)).factor())
L.<b> = NumberField(X^3 - 2)
Q.<s,t,w> = L[]
T("c2a", lambda: (s^3 - 2*t^3).factor())
T("c2b", lambda: (s^3 - 2*t^3*w^3).factor())
T("c2c", lambda: ((s + b*t)^2 * (t - w)).factor())
M.<c> = NumberField(X^2 + 1)
U.<p,q> = M[]
T("gi", lambda: (p^2 + q^2).factor())
T("gi2", lambda: (p^4 - q^4).factor())
T("gi3", lambda: (c*p^2 + c*q^2).factor())
T("gi4", lambda: ((p - c*q)^2*(p + 1)).factor())
F = (u^2 - 2*v^2)*(u + v)
T("prod", lambda: F.factor().value() == F)
T("hecke", lambda: ModularSymbols(DirichletGroup(13).0^2, 2).T(2).charpoly('x').factor())
T("hecke23", lambda: ModularSymbols(23).hecke_polynomial(2).factor())
T("hecke37", lambda: ModularSymbols(37).hecke_polynomial(2).factor())
T("inv2", lambda: ((2*u - v)^2 - 2).factor())
T("inv3", lambda: ((s - 2*t + w)^3 - 2).factor())
T("inv3b", lambda: ((s + t)^2*(t - w)^3 - 2*(t - w)^3).factor())
