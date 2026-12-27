# oo, -oo and nan: arithmetic, sums, products and powers, subs, diff, expand, LaTeX and the assumptions is_real and the like.
import operator as op
from fractions import Fraction
from sympy import (E, Float, Function, Integer, N, Rational, Symbol, cos, diff, exp, expand, latex, log, nan, oo, pi, sin, solve, sqrt,
                   symbols, sympify, tan)

x, y, z = symbols("x y z")
p, q = symbols("p q", positive=True)
r, s = symbols("r s", real=True)
f = Function("f")

for source in """
oo*r+oo
oo*(r+1)
oo*r-oo*r
oo*x-oo*x
y+oo*x-oo*x
x+oo*x
2*(x+oo)
-(x+oo)
-(oo*(x+1))
oo*(x+1)*2
oo*(x+1)*0
0*(x+oo)
0*oo*x
(x+oo)**2
(oo*x)**2
(oo*x)**-1
sqrt(oo*x)
sqrt(-oo*x)
sqrt(oo*r)
(oo*x)**0.5
oo**p
oo**-p
oo**r
(-oo)**x
(-oo)**p
2**(x+oo)
1**(oo*x)
(p+1)**oo
(p+1)**-oo
p**oo
p**-oo
(1/(p+1))**oo
x**oo*x
x**oo/x**oo
(x**oo)**2
p//oo
oo//p
x%oo
oo%x
exp(oo*x)
exp(x+oo)
exp(oo*r)
exp(oo*p)
exp(oo*log(x))
log(oo*x)
log(oo*p)
diff(oo*x,x)
diff(oo*x**2,x)
diff(oo*(x+1),x)
diff(x+oo,x)
diff(x**oo,x)
diff(oo**x,x)
expand(oo*(x+1))
expand(oo*(x-1)**2)
expand((x+oo)**2)
expand((x+oo)*(x-oo))
expand(oo*x*(x+1))
expand(oo*(r+1))
expand(oo*(x+1)+oo*(x-1))
expand(oo*(x+1)+oo*(x-1)).subs(x,-2)
expand(oo*(x+1)-oo*(y+1))
expand(oo*(x+1)+oo*(x+2))
expand(oo*(x+1)+oo*(y-1)+oo*x)
expand(oo*(p+1)-oo*(p+2))
expand((oo*(x+1)+oo*(x-1))*y)
expand((x+1)*(y+oo)-oo*(x-1))
expand(oo*Symbol('_oo0'))
expand(oo*(Symbol('_oo0')+1)*(Symbol('_oo_1')-1))
(x+oo).subs(oo,5)
(oo*x).subs(oo,2)
(-oo*x).subs(oo,2)
(oo*x).subs(x,y+1)
(oo*(x+1)).subs(x,-1)
(oo*(x+1)).subs(x,-2)
(oo*x+oo).subs(x,0)
(oo*x+oo).subs(x,-1)
(oo*x+oo).subs(x,2)
(oo*x*y).subs(x*y,3)
(oo*x*y).subs(x*y,0)
(x+y+oo).subs(x+y,1)
(x*(y-1)).subs(x,oo)
(x*(y-1)).subs(x,-oo)
(x*(y-1)+3).subs(x,oo)
(x-x*y).subs(x,oo)
(r+oo).subs(r,oo)
r.subs(r,-oo)
(x+r).subs(x,oo)
(x*p).subs(x,oo)
(x*r).subs(x,oo)
(p*r).subs(r,oo)
(p**2).subs(p,oo)
(p**3).subs(p**2,oo)
sqrt(p).subs(p,oo)
(oo*x)==(oo*x)
oo*(x+1)==oo*x+oo
hash(oo*x)==hash(oo*x)
latex(oo*(x+1))
latex(x+oo)
latex(x-oo)
latex(oo**x)
latex(x**oo)
latex(x**-oo)
latex((-oo)**x)
latex(oo/x)
latex(-oo*x)
latex(oo*x+oo)
x**-oo
y*x**-oo
oo*x+y+1
oo*x-oo*y
x*oo+x
oo*x*x
pi*oo+x
oo*sqrt(2)*x
oo*x*(x+1)
x*(x+1)*oo
oo*f(x)
oo*f(1)
f(oo)
f(x).subs(x,oo)
Float(oo,30)
complex(oo)
round(oo,2)
abs(oo*p)
(oo*x+1).is_number
log(oo,2)
log(8,oo)
log(1,x)
log(x,E)
log(2.0,2)
log(8.0,2)
log(x,y)
log(8,x)
log(x,oo)
oo*(1-p)
oo*(1-r**2)
oo+p*x
oo+r*x
oo+x*y+r
oo+p**x
oo+1/r
oo+1/p
oo-1/r
oo-p
p-oo
oo+tan(r)
oo+exp(r)
oo+exp(x)
oo*exp(r)
oo*exp(x)
oo*log(p)
oo*sin(r)
oo*(-r**2-1)
oo*cos(3)
oo*log(2)
oo*(sqrt(2)-2)
oo*2**x
oo*x**oo
oo*oo**x
x*oo**2
(x+oo)*(y+oo)
(x+oo)*2.5
(x+oo)/2
x+y-oo
3-oo*x
oo*(x+oo)
oo*(r+oo)
oo*(p-oo)
x+oo-r
(r+oo)*(x-oo)
oo+oo*r**2
oo+oo*p**oo
oo*p**oo
oo-oo*r**2
oo*r**2
oo+oo*r
oo+p**oo
p**oo+1
oo+oo**r
Float("inf") is oo
Float("-inf") is -oo
sympify(float("inf")) is oo
Integer(5)%float("inf")
Rational(1,2)%oo
Rational(1,2)//oo
Float(2.5)%float("inf")
[oo,-oo,nan]
sorted([oo,3,-oo])
round(-oo)
"%s"%oo
nan.is_number
(-oo).subs(oo,1)
float(oo)
N(-oo,3)
(oo*x).diff(x)
(x+oo).free_symbols
oo.diff(x)
oo.diff()
diff(oo)
Integer(3).diff()
Float(2.5).diff()
Rational(1,2).diff(x)
nan.diff(x)
Rational(1,2).free_symbols
(oo+x)==(x+oo)
(-oo).is_extended_real
p.diff(p)
Integer(6).is_even
Integer(6).is_odd
(p*x).is_zero
(r*x).is_zero
sympify("oo*x")
sympify("-oo*x+oo")
sympify("2**oo")
sympify("oo/oo")
sympify("nan+x")
sympify("log(8,2,)")
sympify("log(x+1,x)")
sympify("log(1/8,2)")
sympify("log(0.5,2)")
sympify("log(12,2)")
sympify("log(8,1/2)")
log(8,2)
log(x,2)
log(x+1,x)
log(pi,pi)
log(E,2)
log("x",2)
log(sqrt(2),2)
log(x**2,x)
log(2,0.5)
log(0.5,0.5)
oo**2.0
(-oo)**2.0
(-oo)**3.0
oo**Rational(2,3)
0.0**oo
oo*Float(0.0)
oo.is_integer
(oo-3).is_infinite
min(-oo,1)
oo is -(-oo)
oo.expand()
expand(-oo)
solve(x**2-4)
latex(oo**2*y)
sin(nan)
exp(-oo)
sqrt(oo)
log(oo)
abs(nan)
oo*nan
nan-oo
nan**0
oo**nan
nan//oo
divmod(nan,oo)
x*nan
(x*y).subs([(y,0),(x,oo)])
exp(x).is_real
sin(x).is_finite
(x+oo).is_real
oo.is_even
1/(x+oo)
(x+oo)*y/oo
(y*(x+oo)).subs(y,0)
(y*x**oo).subs(y,0)
(f(oo)*x).subs(x,0)
(x*oo**y).subs(x,0)
(x*(y+oo)**2).subs(x,0)
(x*(y+oo)*r).subs(x,0)
0**x
0**p
0**oo
(x**y).subs(x,0)
0/Float(2.0)
exp(r)**oo
exp(r)**-oo
(p**r)**oo
(p**(r+1))**oo
(p**(r+1))**-oo
exp(x)**oo
(2*x)**oo
(x*y)**oo
(-x)**oo
(p*x)**oo
(r**2)**oo
(x**2)**oo
sqrt(x)**oo
(x+1)**oo
(1/x)**oo
(1/x)**-oo
1/x**oo
(oo**x)**2
(oo**x)**-1
(oo**x)**oo
(oo**p)**x
x**(oo*y)
x**(y+oo)
2**(oo*x)
Rational(1,2)**(oo*x)
oo**(x+1)
oo**(2*x)
oo**x*oo**y
x**oo*y**oo
(-1)**(oo*x)
(-2)**(x+oo)
E**oo
E**(-oo)
E**(oo*x)
(x+oo)*(x+oo)
(x+oo)-(x+oo)
(x+oo)/(x+oo)
f(x)+oo-oo
f(x)*oo/oo
(x+oo)**0
(oo*x)**0
(x+oo)**0.0
(oo*x)**1.0
(oo*x)**2.0
(oo*r)**2
(-oo*x)**3
(-oo*x)**2
(-oo*x*y)**0.5
oo*0.5*x
x*0.5+oo
(x+0.5)+oo
2*oo**x
oo*x+oo*y
(oo*x+oo*y)*2
(oo*x+oo*y)*-1
(oo*x+y)*oo
(x-y)*oo
oo*(x-y)+oo*(y-x)
(p-q)*oo
oo*(p+q)
oo/(p+1)
oo/(-p)
oo/r
oo/r**2
oo/(p*x)
(r**2+1)*oo
(p*r)*oo
(y*(oo*x+1)).subs(y,0)
(y*(oo*x+z)*z).subs(y,0)
(z*(oo*x+r)*r).subs(z,0)
(z*(oo*x+r)).subs(z,0)
(z*(oo/r+p)*r).subs(z,0)
(oo*x+1)/oo
(oo*x+1)*y/oo
(oo*x+y)**2*0*z
z*(x+oo)**2/oo
z*(x+oo)**2*0
z/(x+oo)*0
((oo*x+1)*(oo*y+1)*z).subs(z,0)
z*x**oo*0
(z*(x**oo+1)).subs(z,0)
(z*r*(x**oo+1)).subs(z,0)
(z*(x**oo+y)*y).subs(z,0)
(z*exp(oo*x)*y).subs(z,0)
(oo*x+y)/(oo*x+y)
(oo*x+y)/(oo*x+y)**2
x**oo*x**-oo
(x*(oo*y+1)).subs(y,0)
expand((oo*x+1)*(x+1)*0)
((oo*x+1)*y).subs(oo,0)
(oo*x*y).subs(oo,0)
(x+oo).subs(oo,0)
expand(log(oo*x))
expand(log(x*y+oo))
expand(log(p*oo))
(q/y+3-r)/(q*r*y)
((q/y+3-r)/(q*r*y)).subs(q,oo)
((x+1)/(x*y)).subs(x,oo)
((x+1)/x).subs(x,oo)
((x+y)/(x*y)).subs(x,oo)
((x*y+1)/(x*z)).subs(x,oo)
((x*y+1)/x).subs(x,oo)
((x*r+1)/(x*p)).subs(x,oo)
((x*r+x*y)/(x*p)).subs(x,oo)
((x+1)*exp(-x)).subs(x,oo)
(x*exp(-x)).subs(x,oo)
((x*y+1)*exp(-x)).subs(x,oo)
(y*x*exp(-x)).subs(x,oo)
(log(x)/x).subs(x,oo)
((log(x)+y)*z/x).subs(x,oo)
(x**2/(x**2+1)).subs(x,oo)
(sqrt(x)-x).subs(x,oo)
(sqrt(x+y)/x).subs(x,oo)
(z*sqrt(x+y)/x).subs(x,oo)
(z*exp(x+y)/x).subs(x,oo)
(z*exp(x*y)/x).subs(x,oo)
(z*log(x*y)/x).subs(x,oo)
(z*log(x+y)/x).subs(x,oo)
(z*y**x/x).subs(x,oo)
(f(x)/x).subs(x,oo)
(((Integer(-2)+Integer(0))*(oo*s)))**oo
log((oo/log(oo)))
((((Rational(2,3))*q)/Integer(2)))**oo
(((x+(-oo))-((-oo)-q)))**oo
(((-oo)/oo)/(r*(-oo)))
(oo*Integer(-2))
((y)**Rational(1,2)-(oo*oo))
(exp((-oo))+(x*x))
((oo/(-1.5))+(-oo))
(((p+(Rational(-3,2)))/(Integer(3)*q))+((oo+(0.5)))**Rational(1,2))
(((-oo)+(-oo))*((2.0)/oo))
(log(oo)*(0.5))
((((-oo)+(Rational(-3,2)))/((-oo)-(-oo)))*(0.5))
((p*(-oo))-(s+(Rational(2,3))))
((sqrt(p)/(Rational(1,2)))-((r/(-oo))*r))
((((-1.5)*s)/(-oo))/(2.0))
((x+y)+((-oo)-r))
(((y+p)*(p-s))*((-oo)-(Rational(2,3))))
(((r)**2-(-oo))*(Rational(1,2)))
(((-oo)+Integer(0))-Integer(-2))
((Rational(-3,2))-oo)
((((-oo)+oo)-(s/r))*((Integer(2))**(-oo)*(-oo)))
((((-oo)*q)/(Rational(-3,2)))*(s/oo))
((((-oo)*y)+((2.0)+r))*((Integer(3)*(-oo))+((-oo)-(-oo))))
(x-(oo-Integer(0)))
((((-oo))**r*(Rational(1,2)))+oo)
((oo/Integer(3))+(p/oo))
(((p/Integer(1))/(s*(0.5)))/(r-(-oo)))
((s*(-oo))*((Rational(-3,2))+oo))
(sqrt((oo-Integer(3)))*((oo)**3*((2.0))**0.5))
(((q*oo)+(q*(Rational(1,2))))/(Integer(-1)*(-oo)))
((x*(Rational(2,3)))/(oo+oo))
exp((exp(oo)*((-1.5)+p)))
(((r*oo)*p)-(Rational(1,2)))
((oo*Integer(3))*s)
(((r*(Rational(2,3)))/((-oo)-y))*(Integer(-1)*s))
(((q)**3)**Rational(1,2)+sqrt((oo+x)))
((y-oo)*(s+oo))
((0.5)*((oo+Integer(0))-(Rational(-3,2))))
((r+oo)+(r*s))
exp((r*(-oo)))
(((-oo)+Integer(-1))*((-1.5)-(-oo)))
(((oo+(-oo))+Integer(2)))**(-oo)
((Integer(-2))**(-oo)*((2.0)*(Rational(2,3))))
(((-pi)+(-oo))*oo)
((oo)**r-(p*(Rational(-3,2))))
(oo+(oo*(Rational(1,2))))
((s*oo)+oo)
(oo/(-1.5))
(((oo-x)-((-1.5)+Integer(-1)))*p)
((Integer(2)*oo)*exp((2.0)))
((-oo)/(p/(-oo)))
(oo+(-oo))
(oo-p)
((p+y)/oo)
((((-oo)-oo)*oo)*Integer(-1))
(log(((-oo)-(-pi)))*((q*s)*(x)**Rational(-1,2)))
(((sqrt(2))+y)+(-oo))
((q-oo)/(-1.5))
((r-(-oo))*oo)
(((oo*oo)+oo)*((Rational(-3,2)))**r)
((oo+x))**3
exp(((p*p))**oo)
((oo-q)+log(q))
(((-oo)*r)-((Rational(2,3))+(Rational(1,2))))
((x*q)*(-oo))
(oo/Integer(-1))
(((-oo)-p)+(2.0))
(((oo)**x+q)+(((Rational(-3,2))/(-oo))+(oo-(-oo))))
(s*(-oo))
((oo-oo))**(-p)
(log(q)+((-oo)+(-oo)))
((((-oo)+r)-(2.0))+(oo+oo))
(Integer(3)*(-oo))
((((0.5)*oo)/oo))**2
((Integer(3)+(-oo))/((-oo)+Integer(2)))
((p-p)-(Integer(-1)*(-oo)))
(((oo*Integer(-2))+((0.5)+y))*(y/oo))
(((oo*(Rational(-3,2)))*r)*((s*(-oo))/(y+(-oo))))
(oo+p)
(((r*oo)-x)-((s+(-oo))/s))
((((-oo)*(-oo))+(x*(-oo)))+Integer(-1))
(((p*(2.0))/x)*exp(oo))
(y)**(-oo)
(((r/(-oo))/(oo*oo))*(-oo))
((q/(-oo))/(oo+(-1.5)))
(q*(q+(-oo)))
((oo*oo)*Integer(-2))
((oo+(-oo)))**oo
((y/Integer(2))+((-oo)-oo))
((-oo)*(Rational(1,2)))
exp(((oo*(-oo))*(0.5)))
((((-oo))**(-p)*((Rational(1,2))-oo))*((Integer(-1)*(-oo)))**(-oo))
((oo/y)/r)
(q*(((-oo)*oo)/Integer(-1)))
(((Integer(0)*p)*x)*((oo+x)*(-oo)))
(r/(-oo))
log((((-oo)/x)*log(s)))
(((p-Integer(-2))-(Integer(-2)/q))+(oo-r))
((s-s)*((-oo)*p))
((((Rational(1,2))+s)+(s+p))/(Integer(-1)*(-oo)))
(log((Integer(-1)-(-oo)))+(-1.5))
((oo+q)*y)
log((oo/(-oo)))
exp((oo*(-oo)))
(((p*r)+(-oo))*((y*oo)/oo))
(oo-q)
((r-y)-(-oo))
(log(oo)*(-1.5))
((oo+(sqrt(3)/2))+(Integer(1)*y))
((r/oo)+Integer(2))
((oo*oo)/((-oo)*x))
((((-1.5)*s)*(oo+(0.5))))**2
(x+(-oo))
(x/(-oo))
((oo)**r)**0.5
(Integer(-2)-oo)
((((-oo)+Integer(-1))-((-oo)*p))+(y/oo))
(((r/Integer(-2))*oo))**oo
(((oo+(0.5))*sqrt(Integer(3)))-((x/(Rational(1,2)))+r))
exp(((p+(Rational(2,3)))*((-oo)+x)))
(((oo+r)-oo)+((y*oo)*p))
(((-oo)+(Rational(-3,2))))**oo
exp(((r+r)*(-oo)))
(((y*Integer(2))-((-oo))**(-oo))*s)
((((-oo)-(-oo))*((Rational(-3,2))*x)))**x
(((-oo)*(-oo))-((-oo)+q))
(((-oo)*r)/((-oo)+p))
((((-oo)*oo)*((-oo)/x))*(-oo))
((y+y)-((-oo)/q))
((((-oo)*(Rational(1,2)))+(Integer(2)*(-oo)))*((oo*Integer(0))/Integer(3)))
((-oo)-x)
(((x-(-oo))*q)*(r+r))
(((-oo)/p)/((2.0)+(Rational(1,2))))
(((oo-Integer(-1))+q)+(Integer(0)*Integer(-1)))
(exp((oo+r))+0).subs([(x, oo), (r, 0)])
((r*y)+0).subs(q, oo)
((((s*y)+x)+((s*s))**Rational(1,2))+0).subs(r, oo)
(((r)**3/(-oo))+0).subs(y, oo)
(((q+(-oo))*Integer(-2))+0).subs(y, -oo)
((exp(r)/x)+0).subs(y, -oo)
expand(((oo*Integer(-2))-((2.0)-q)))
(((r)**Rational(1,2)+(r/(Rational(-3,2))))+0).subs(s, oo)
((p*(Rational(1,2)))+0).subs([(r, oo), (s, 1)])
((r-(Rational(1,2)))+0).subs(s, oo)
diff(((y*(-oo)))**0.5, s)
((x-x)+0).subs(r, oo)
expand((((Integer(3)*oo)+(y)**Rational(-1,2))-(0.5)))
diff(sqrt((oo/r)), x)
(((Integer(1)+q))**p+0).subs([(s, oo), (y, 2)])
((((0.5))**x-((-oo)/q))+0).subs(x, y+1)
((sqrt(y)*r)+0).subs([(x, oo), (q, 2)])
diff((((-oo))**p+(x*r)), q)
(exp((Integer(0)*x))+0).subs(q, oo)
diff(((oo*s)-(oo/(-pi))), y)
(((s*Integer(-2))+(p+y))+0).subs(y, -oo)
((log((s*r))+p)+0).subs(y, oo)
(((Integer(0)*s)+(s*s))+0).subs(r, oo)
((exp(p)+y)+0).subs(x, oo)
expand((((q*(-oo)))**Rational(-1,2)+(-oo)))
(((x-Integer(-2))*(oo)**oo)+0).subs([(q, oo), (y, 0)])
latex((oo+(q+s)))
diff(((p*(-oo))+(-oo)), p)
((((-oo)-x)-(q+x))+0).subs(y, x)
(((y-r)-p)+0).subs(q, -oo)
((((-oo)*(2.0))+(s*Integer(-2)))+0).subs(x, -oo)
diff((((-oo)-(-oo))+(-oo)), x)
(((p+x))**r+0).subs(r, oo)
((((Integer(1)*y)+(Rational(2,3)))*(Integer(2)*(Rational(-3,2))))+0).subs(s, -oo)
(((q+(0.5))-(-oo))+0).subs(s, 1)
diff(((s*oo)+(pi)), x)
expand((((oo/oo)*x)/Integer(-2)))
diff(((oo-(sqrt(2)))*(oo/(sqrt(2)))), q)
latex((((-oo))**3+q))
(((y+(0.5))*r)+0).subs(p, oo)
expand((((s*(-oo))*((-oo)*p))*(oo*y)))
diff(((x*oo)*((-pi)*oo)), y)
(((y+s)-(Integer(3)+p))+0).subs(q, oo)
expand((((y)**r-(-oo))+(((Rational(-3,2))+Integer(0))*(0.5))))
((((Integer(-1))**(-oo)*(Integer(2))**3))**(-p)+0).subs([(r, oo), (r, oo)])
diff((((-oo)*(Rational(-3,2)))*((0.5)*Integer(2))), y)
latex(((2.0)*(r*(-oo))))
((x)**(-oo)+0).subs(q, oo)
diff(((oo*Integer(2)))**3, p)
((((q*y)*s)+Integer(2))+0).subs(p, oo)
((r*y)+0).subs(y, -oo)
(((Rational(1,2))*(Rational(2,3)))+0).subs(r, oo)
(((x+p)+(s+y))+0).subs([(s, oo), (s, 0)])
((((Rational(2,3))/oo)/y)+0).subs(q, x)
((s)**Integer(-1)+0).subs(y, oo)
((((s*s)*(Integer(1))**(-p)))**Rational(-1,2)+0).subs([(y, oo), (p, 2)])
((((sqrt(3)/2)-p)*((2.0)/s))+0).subs(p, oo)
((s*s)+0).subs(p, oo)
(((q*oo)*Integer(2))+0).subs(s, -oo)
diff(((-oo)+(Integer(-1)*oo)), p)
latex((((0.5)*(-oo))*(oo/(-oo))))
((Rational(2,3))+0).subs(p, oo)
(((exp((Rational(2,3)))-(Integer(0)*q))+p)+0).subs(s, oo)
(((((-pi)+s))**Rational(-1,2)/y)+0).subs(x, oo)
latex((((-oo)-(Rational(2,3)))/((-oo)-p)))
((((Integer(1)+q)+(-oo))*((p*oo)*Integer(3)))+0).subs(y, -2)
latex(((oo+r)*oo))
(((x/p)*q)+0).subs(q, -oo)
latex((((Rational(1,2))*oo)*(y+r)))
diff(((x-q)*(oo*(Rational(-3,2)))), p)
(((r)**oo*p)+0).subs(s, x)
latex(exp(((-1.5)+oo)))
expand((((oo/(sqrt(3)/2))*(oo)**2)/((oo*s)*(-oo))))
(sqrt(((x+y)*(Integer(0)*p)))+0).subs(y, oo)
(((s/(-1.5))-x)+0).subs(s, oo)
(exp((((sqrt(3)/2)*s)+p))+0).subs(x, oo)
(((-oo)/(-1.5))+0).subs(p, 1)
(((sqrt(r)+(-oo))+p)+0).subs(s, 1)
latex(((-oo)*((sqrt(2)))**3))
diff(((oo+oo))**3, p)
latex(((oo+s)/(Integer(2)+(0.5))))
(((s*r)*Integer(3))+0).subs(x, oo)
expand(((((Rational(2,3))+(Rational(2,3)))*Integer(-2))*((-oo)*(-oo))))
(((0.5)/r)+0).subs(q, oo)
(y+0).subs(y, -oo)
((r*Integer(1))+0).subs([(p, oo), (r, -1)])
expand((((oo*Integer(-2)))**r-(log(p)*((-oo)*x))))
expand((((Integer(3)-p))**(-oo))**oo)
((((-1.5)*p)*(q*(-oo)))+0).subs(y, oo)
((x*y)+0).subs([(p, oo), (s, 1)])
((q*oo)/((-oo)*oo))
((-oo)-(-1.5))
((((-oo)*r)-((-1.5)*(-oo)))/((Integer(-2)*(-oo))/s))
(((oo)**p*x)*r)
(((p-oo)*(oo+(-oo)))-(Integer(2)+r))
((log((-oo))/y)*(q+p))
log((oo*oo))
(((Integer(2)-oo))**p*(-oo))
((oo)**p+(x*(-oo)))
((s+oo)-((-oo))**Integer(-1))
(((q-Integer(-2))/((-oo)+r)))**x
(((y/q)+oo)-(y)**p)
(((-oo)+oo)+(s*x))
((oo/((-oo)-s)))**2
exp(((q+(-oo))+s))
((oo*(-oo))+(Rational(2,3)))
(sqrt(r)+(oo/(-oo)))
(log((-oo))+oo)
(sqrt(oo))**oo
(((s*y)*p)*((r+y)+(-oo)))
(((-1.5)*oo)-(-oo))
((((0.5)+(-oo))+(s-x))*(sqrt(x)/(q)**(-p)))
(((-oo)*p)+(s/(-oo)))
(((Integer(2)*x)+(oo*(-oo)))+((oo*s))**(-oo))
(((oo*x)*oo)+s)
(((oo*p)*Integer(1))*((x/x)-(y+Integer(2))))
(x-oo)
((-1.5)+oo)
((oo)**(-oo)*((-oo)*(sqrt(2))))
(oo+(sqrt(2)))
(((y*(-oo))*(s-(2.0)))*(Integer(0)*q))
((oo+Integer(-2))+q)
((oo)**oo-x)
((oo)**r*(q*Integer(1)))
(((0.5)*s)+oo)
((2.0)-oo)
(log((q*s))+(s/oo))
exp((Integer(0)/oo))
(((-oo)-q)+y)
((exp((-oo))+(p*p))*((oo*p)*((-oo)*(-oo))))
((((0.5)*oo)*(Rational(-3,2)))*((x*oo)+r))
((q-(-oo))*r)
(((-oo)*(-oo))*q)
((oo/(-oo)))**Rational(-1,2)
(((Rational(1,2))-s)-((-oo)*(-1.5)))
(((2.0)+(-oo))+oo)
((oo)**(-p)+(-oo))
(((-oo)/Integer(3)))**r
((oo+oo)/s)
(((-oo))**Rational(-1,2)*x)
sqrt(((-oo)*y))
exp(((q/(-oo))-Integer(-1)))
(((q/(Rational(2,3)))*oo))**Rational(-1,2)
log((oo-(Rational(1,2))))
(((-oo)*(-oo))-((-pi)/s))
(((y+Integer(-2))*p)*((Integer(-2)+p)*((-oo)-(-oo))))
((oo*q)-((-oo)+p))
((2.0)+(-oo))
log((oo)**x)
(sqrt(oo))**x
((y)**oo*((q-s))**3)
((-oo))**oo
(((-oo)-(-oo))*(p*Integer(0)))
((((-pi)-y)+(Rational(2,3)))*((x)**oo*q))
((((-oo)*Integer(1))+Integer(-1))+(-oo))
((((-oo)*oo)*log((0.5)))*(exp(y)-((2.0)-y)))
(((-oo)*p)*(-oo))
((q-(-pi))-oo)
((((-oo)-oo)+s)*((oo-x))**r)
(((oo+p)-exp(p)))**0.5
(((s)**x/((0.5)*oo))*(log(Integer(1))*((-oo))**Integer(-1)))
((r*q)/(r+oo))
(((oo)**3-(y/s))*((Rational(-3,2))+y))
(((-oo)/oo)*(Integer(3)+oo))
((x+Integer(2))/(-oo))
(((oo*(Rational(-3,2)))+(0.5))/((p+oo)+p))
(((s*Integer(2))+Integer(-1))*exp((-oo)))
(((Rational(2,3))-s)*(-oo))
(((-oo)+oo))**Rational(-1,2)
((s+(-oo))-Integer(0))
(y+((y+(-oo))+p))
((0.5)+oo)
(((x*oo)-r)*(p+log((pi))))
(exp(((Rational(2,3))+Integer(-2)))/(oo+r))
((Integer(2)*q)/(-oo))
(((-oo)+(-oo))-((-oo)*(-oo)))
(((p*y)/(q+x))+((x+(-oo))*x))
((Integer(3))**(-oo)/x)
((((-oo)+oo))**2*((-oo)/s))
((((-oo)*(-oo))/(Integer(-1)+(-oo)))+(y*oo))
((oo*(-oo))+0).subs(p, 0)
latex(((p*q)+((Rational(2,3))+oo)))
((q+((p*q))**p)+0).subs(y, oo)
diff(((Integer(-2)+(-oo)))**3, y)
(log(((-oo)-s))+0).subs(s, x)
((p/y)+0).subs(p, oo)
(log(s)+0).subs(y, oo)
((((p*x)+exp(q)))**3+0).subs(r, oo)
((((p*y)-r))**(-oo)+0).subs(p, oo)
((q*p)+0).subs(s, oo)
latex(((r+y)*((-oo)+r)))
diff(((oo)**0.5*((-oo)+y)), r)
(((-oo))**x+0).subs(x, oo)
(((y)**r-((sqrt(2))*(-oo)))+0).subs(x, oo)
(((s*r)-(Integer(2)*x))+0).subs(q, oo)
latex(exp(((Rational(2,3))+oo)))
expand(((Integer(-2)*oo)*(x*q)))
diff(((p*oo)*(r/(Rational(1,2)))), x)
((x/(-1.5))+0).subs([(s, oo), (p, -1)])
(((y+Integer(-2))-(x/s))+0).subs(y, -oo)
(((q*(2.0))+(-oo))+0).subs([(p, oo), (s, 0)])
expand(((-oo)*(p*q)))
(((r/y)*(x+Integer(-2)))+0).subs(y, -oo)
((p+(-1.5))+0).subs(x, oo)
(((r+(-1.5)))**(-oo)+0).subs([(x, oo), (s, 0)])
(((x-Integer(1))*Integer(3))+0).subs(r, oo)
((y*(Rational(-3,2)))+0).subs(x, -oo)
((((r*y)*(Rational(-3,2))))**3+0).subs([(r, oo), (p, oo)])
((exp(((Rational(-3,2))/p))*(Integer(3)*x))+0).subs(x, oo)
((((s/(-1.5))+(Rational(2,3))))**Integer(-1)+0).subs([(s, oo), (s, -1)])
diff(((Integer(-1)*oo)/(oo*s)), q)
((((s/y)+(r-r))+(((Rational(1,2))+s)+(r-r)))+0).subs(r, oo)
latex((((pi)/Integer(-2))/oo))
((s+q)+0).subs([(p, oo), (r, oo)])
(((s-y)*oo)+0).subs([(p, oo), (y, oo)])
(exp(sqrt(r))+0).subs(x, oo)
((((Integer(-1)+q)-(-1.5)))**oo+0).subs(r, y+1)
((r*q)+0).subs([(x, oo), (y, -1)])
(((q+(-oo))/log(q))+0).subs(q, -oo)
latex(((Integer(-2)+p)-sqrt(oo)))
((p)**r+0).subs(y, oo)
(((x-(-pi))+(r*r))+0).subs(y, -oo)
((s)**(-oo)+0).subs([(x, oo), (p, -1)])
((((x/q))**x/(p-y))+0).subs([(q, oo), (q, oo)])
expand(((q*(oo+oo))/((sqrt(3)/2))**Rational(1,2)))
oo+(r**2)**oo
(oo+(r**2)**oo).subs(r, -1)
oo*exp(oo*r)
(oo*exp(oo*r)).subs(r, -1)
(oo+exp(oo*r)).subs(r, 0)
0**(r**2)+oo
(0**(r**2)).is_real
exp(p)**oo
(exp(p)**oo)/oo
((2**p)**oo)/oo
(exp(p)**oo).free_symbols
exp(-p)**oo
exp(r)**oo
exp(x)**oo
(2**(-p))**oo
sqrt(p+1)**oo
(p+1)**(-oo)
(r**2+1)**oo
(pi-4)**(-oo)
(pi-4)**oo
pi**(-oo)
pi**(-oo)+oo
sqrt(2)**(-oo)
(-exp(2))**(-oo)
log(2)**(-oo)
Rational(-1, 3)**(-oo)
Rational(-1, 3)**oo
Integer(-2)**(-oo)
oo**x/oo**x
(oo**x/oo**x).subs(x, 1)
oo**x*oo**(2*x)
oo**x*oo**y
(oo*x)**x/(oo*x)**x
(x+oo)/(x+oo)
(x-oo).subs(oo, 5)
(x+oo).subs(oo, 5)
(x+oo).subs(-oo, 5)
(x-oo).subs(-oo, 5)
(x-oo+x**oo).subs(oo, 5)
(oo*x-oo).subs(oo, 2)
(x*y-oo).subs(oo, y)
(-oo*x).subs(oo, 5)
(x*(y-oo)).subs(oo, 2)
oo-Rational(10**309, 3)
(oo-x).subs(x, 10**309)
oo*x-10**309*x
x-10**309+oo
oo-10**309*sqrt(2)
oo**(10**309)
10**309/oo
expand(oo*(x+1)*(x-1))
expand(oo*(x+y)*(x-y))
expand(-oo*(x+1)*(2*x-2)*y)
expand(oo*(x+1)*(x-1)/(y+1))
expand((oo*(x+1)*(x-1))**2)
expand((x+oo)*(x-1))
expand(oo*(x+1)-oo*x)
expand(1/(pi**(-oo)*(x+1)))
(oo-x).is_real
(oo-x).is_positive
(oo*r).is_positive
(-oo*r**2).is_positive
(p**oo).is_positive
(r**(-oo)).is_real
((1+x)**2-x**2).evalf(subs={x: 1e16, y: oo})
((1+x)**2-x**2+1/y).evalf(subs={x: 1e16, y: oo})
(1/y+x).evalf(subs={y: -oo, x: 3})
(x+y).evalf(subs={y: oo, x: 3})
x.evalf(subs={'x': 3, 'y': oo})
x.evalf(subs={'x': oo})
N(x, subs={x: oo, 'y': 1})
(x**3).evalf(subs={x: -oo})
Integer(2).__pow__(3, mod=5)
Integer(7).__pow__(oo, mod=None)
log(Fraction(1, 8), 2)
log(8, Fraction(1, 2))
""".strip().split("\n"):
    try:
        print(source, "=>", eval(source))
    except (TypeError, ValueError) as error:
        print(source, "=>", type(error).__name__)

# (not //, % 0 and bools, which SymPy answers in two ways)
numbers = [0, 1, -1, 5, -5, Integer(0), Integer(5), Integer(-5), Rational(1, 2), Rational(-3, 2), 0.5, 1.5, -1.5, Float(2.5), pi,
           sqrt(2), nan, float("inf"), float("-inf"), oo, -oo]
for f in (op.add, op.sub, op.mul, op.truediv, op.mod, op.lt, op.le, op.eq, op.ne):
    for i in (oo, -oo):
        for v in numbers:
            for a, b in ((i, v), (v, i)):
                try:
                    print(f.__name__, a, b, f(a, b))
                except TypeError:
                    print(f.__name__, a, b, "TypeError")

facts = ("real positive negative zero nonzero nonnegative nonpositive finite infinite integer rational number even odd "
         "extended_real extended_positive extended_negative").split()
for v in (oo, -oo, nan, Integer(0), Integer(-4), Integer(3), Float(2.5), Float(2.0), Float(0.0), Rational(1, 2), pi, sqrt(2) + 1,
          sin(2), x, r, p, x + 1, x*y, 1/x, r + 1, r**2, -r**2, r**2 + 1, p - 1, p*r, 1/p, exp(r)*2 + p, x + oo, -p - 1):
    print(v, [getattr(v, "is_" + a) for a in facts])
