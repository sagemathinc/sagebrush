# SymPy's nan: one value, equal to itself, that every operation keeps but an exact 0 power (#5290, #5518, #5519).
import copy
import math
import pickle
from fractions import Fraction

import mpmath
import numpy as np
from sympy import Float, Integer, Matrix, N, Rational, diff, expand, pi, sqrt
from sympy.abc import X, Y, Z

n, inf = float("nan"), float("inf")
v = X.subs(X, n)
a = (X**0.5).subs(X, n)
CASES = """
v
a
Float(n)
Float("nan")
v == v
v != v
v == n
n == v
v == a
v == Float(n)
v == 1
v == X
1 == v
v in [n]
v in [v]
len({v,a,Float(n)})
v is a
hash(v) == hash(a)
bool(v)
float(v)
int(v)
complex(v)
round(v)
round(v,2)
abs(v)
-v
+v
v.diff(X)
v.free_symbols
v.expand()
v.evalf()
v.n(30)
N(v)
v.subs(X,1)
v.subs(v,5)
v.subs(n,5)
v.subs({X:1})
str(v)
f"{v}"
"%s"%v
"%.2f"%v
v._repr_latex_()
diff(v,X)
expand(v)
sqrt(v)
v<1
1<v
1.0<v
v <= v
v>X
X<v
v<Integer(1)
Integer(1)<v
Float(2.5)<v
max(1,v)
Integer(3)//v
v//2
v%2
2%v
divmod(v,2)
divmod(2,v)
pow(v,2,5)
pow(Integer(2),v,5)
pow(Integer(2),3,v)
math.floor(v)
math.isnan(v)
v**0
v**Integer(0)
v**0.0
v**Float(0)
v**Rational(0)
v**2
v**X
0**v
1**v
1.0**v
Integer(1)**v
Integer(0)**v
Float(1.0)**v
Rational(1,2)**v
X**v
v**-1
n**X
X**n
Integer(1)**n
Float(1.0)**n
Float(1.0)**Float(n)
Rational(1,2)**n
sqrt(2)**n
pi**n
v**False
X+n
X*n
n*X
X-n
n-X
X/n
n/X
0*v
v*0
Integer(0)*v
v/0
0/v
v*0.0
Integer(0)*n
Integer(1)+n
Rational(1,3)*n
Rational(1,3)+n
n-Rational(1,3)
Rational(1,3)/n
n/Rational(1,3)
Float(1.5)*n
Float(1.5)+n
n*Float(1.5)
Integer(2)/n
(X+1)*n
pi*n
sqrt(2)+n
(X*Y)*n*0
Integer(3)*n/n
Float(inf)-Float(inf)
Float(inf)*0
Integer(0)*Float(inf)
Float(inf)/Float(inf)
Float(inf)**0
X+inf-inf
(X-Y).subs([(X,inf),(Y,inf)])
(X-Y).subs([(X,inf),(Y,1)])
(X**Y).subs([(X,0.0),(Y,n)])
(X**Y).subs(Y,n).subs(X,0.0)
(Integer(0)**Y).subs(Y,n)
(X**Y).subs({X:0,Y:n})
(X**Y).subs([(X,n),(Y,0)])
(X**Y).subs([(Y,0),(X,n)])
(X**Y).subs([(X,1),(Y,n)])
(X**Y).subs([(Y,n),(X,1)])
(X**(Y+Z)).subs(Y,n)
(X*Y).subs(Y,n)
(X*Y).subs([(X,n),(Y,0)])
(X*Y).subs({X:n,Y:0})
(X*Y).subs([(Y,0),(X,n)])
((X*Y)**Z).subs([(Z,0.0),(X,n),(Y,0)])
(X**Y).subs([(Y,0.0),(X,n)])
(X+Y).subs(X,n)
(X+Y).subs(Z,n)
((X+1)**Y).subs(X+1,n)
(X*Y+1).subs(X*Y,n)
(X*Y+1).subs(X*Z,n)
(X**4).subs(X**2,n)
(X+1).subs(1,n)
(2*X).subs(2,n)
(X**2).subs(2,n)
(X+Y).subs(X,v)
Integer(2).subs(2,n)
Float(2.5).subs(2.5,n)
Integer(2).subs(X,n)
(X**2).subs(X,Y).subs(Y,n)
Matrix([[X**Y,Y**X]]).subs([(X,0),(Y,n)])
Matrix([[X*Y,1]]).subs(X,n)
Matrix([[X**n]]) == Matrix([[X**n]])
Matrix([[n,1]])
Matrix([[X,1]]).subs(X,n)[0]
Matrix([[X**2]]).jacobian([X]).subs(X,n)
Integer(v)
Float(v)
v-v
v+X
X+v
v*X
X*v
X/v
v/X
X-v
sum([v,1,2])
v+Fraction(1,2)
Fraction(1,2)*v
v+"a"
v+None
v == None
v == "nan"
(X+Y).subs([(X,inf),(Y,n)])
(1/X).subs(X,n)
v.subs({X:3, v:X})
v.subs({Y:2, X:3, v:X*Y})
v.subs({X:2, v:X+1})
v.subs({v:X*Y, X*Y:9})
v.subs({v:X*Y, X*Y:9, X:2})
v.subs({v:X, X:inf})
v.subs([(v,X),(X,2)])
v.subs({v:X,Y:1})
v.subs([(X,1,2)])
(X+1).subs({v:5,X:2})
(X+1).subs(v,5)
Matrix([v,X]).subs(v,5)
v.evalf(foo=1)
copy.deepcopy(v)==v
pickle.loads(pickle.dumps(v))==v
((X**2)**0.0).subs(X,n)
((X**2)**Y+1).subs([(Y,0.0),(X,n)])
(((X+1)**2)**0.0).subs(X,n)
((X*Y)**0.0).subs(X*Y,n)
(Z*(X*Y)**0.0).subs(X*Y,n)
((X*Y)**0.0).subs({X:n,Y:n})
((X*Y)**0.0).subs(X,n)
sqrt(X)**0.0
X**0.0
(X+1)**0.0
(X*Y)**0.0
(2**X)**0.0
(-X)**0.0
((X+1)**Y).subs(Y,0.0)
((X*Z)**Y).subs(Y,0.0)
(3*(X*Z)**Y+X).subs(Y,0.0)
(X**Y).subs(Y,0.0).subs(X,2)
(X**Y).subs(Y,0.0).subs(X,n)
((X*Y)**0.0).subs(X,0)
(X+0.0*Y).subs(Y,3)
(X*Y).subs(Y,0.0)
(X+Y).subs(Y,0.0)
v+True
v-True
v*True
v/True
True+v
v//True
v%True
v**True
divmod(v,True)
sum([v,True])
v%0
v//0
divmod(v,0)
v%0.0
0%v
v//Integer(0)
v**Fraction(0)
v**Fraction(1,2)
v**mpmath.mpf(0)
v+mpmath.mpf(1)
v//Fraction(1,2)
v<Fraction(1,2)
v<True
v+[1]
v**np.int64(0)
v**np.float64(0)
v%inf
v**0.0
pow(2,v,5)
pow(2.5,v,3)
v+1
v+"a"
v<"a"
((X-Y)*Z).subs([(X,inf),(Y,inf),(Z,0)])
((X-Y)*Z).subs({X:inf,Y:inf,Z:0})
((X-Y)*Z+1).subs([(X,inf),(Y,inf),(Z,0)])
(Z**(X-Y)).subs([(X,inf),(Y,inf),(Z,1)])
Integer(10**400)+n
n+Float(1)
Integer(10**400)*v
Float(2.5)**0
Float(2.5)**0.0
Float(0.0)**0
Float(inf)-1
Float(inf)
round(v)
np.array([v,1.0]).tolist()
np.isnan(float(v))
sorted([v,1])
{v:1}[Float("nan")]
n**Float(0.0)
n**Float(0)
"""
for s in CASES.strip().split("\n"):
    try:
        print(s, "->", eval(s))
    except Exception as e:
        print(s, "->", type(e).__name__)

# (a deep expression without the symbol, in one pass)
p = X
for _ in range(60):
    p = Y**p
print(p.subs(Z, n) == p, p.subs(X, n), p.subs(Y, n))
