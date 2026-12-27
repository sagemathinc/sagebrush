# Vectors and matrices of callable expressions f(x) = ..., relations, and the numbers constant functions are.
def row(name, f):
    try:
        r = f()
        P = str(parent(r))
        r = str(r) + ('' if P.startswith('<') or P == 'Integer Ring' else '  in ' + P)
    except Exception as e:
        r = type(e).__name__
    print(name, '=>', r)

var('a b x y z t')
f(x) = a*x
g(y,x) = 10*y+x
h(y) = y+a
p(x) = x
c(t) = 2
r(x) = (x,a*x)
s2(x,y) = (x,y,1)
w = vector([f,f])
w2 = vector([f,g,1])
M = matrix([[f,g]])
N = matrix([[f,1],[x,g]])
for line in '''z==sin(f)
z<f
z<=f
z>f
z>=f
z!=f
1==f
1/2<f
pi<f
z==f
f==z
f<z
1.5==f
(z+1).subs(z==sin(f))
(z==sin(f)).lhs()
(z==sin(f)).rhs()
(z==sin(f)).lhs()(3)
f*M
(f*matrix([[g]]))(2,3)
M*f
(M*f)(2,3)
f*N
r*M
M*w
M*r
r*matrix([[1,2],[3,4]])
w*matrix([[1,2],[3,4]])
w*N
M.base_ring()
N.base_ring()
M
N
N(2,3)
N.apply_map(sin)
M.apply_map(sin)
M.apply_map(sin)[0,0](2,3)
M.apply_map(sin)[0,1](2,3)
matrix([[f,1]]).apply_map(sin)[0,1](3)
N.det()
N.trace()
N.transpose()
N+N
N+1
2*N
N-M.transpose()*M
N*N
N^2
N[0]
N.row(0)
N.column(1)
N.list()
N.rows()
N[0,1]
N[0,1].parent()
matrix(1,2,[f,g])
matrix(1,2,[f,g])[0,0].arguments()
matrix(2,2,f)
matrix([w,w])
matrix([r,r])
matrix([vector([f,1])])
block_matrix([[M],[M]])
M.stack(M)
M.augment(M)
matrix(SR,[[sin(f)]])[0,0].parent()
matrix(SR,[[sin(f),1]])
matrix(SR,1,1,[f])
matrix(SR,1,1,f)
matrix(SR,M)
M.change_ring(SR)
vector(SR,[sin(f)])[0].parent()
vector(SR,[f,1])
vector(SR,w)
w.list()
w.list()[0](3)
w.dict()
w.dict()[0](3)
w.dot_product(w)
w.dot_product(w)(3)
vector([1,2]).dot_product(w)
vector([1,2]).dot_product(w)(3)
w.dot_product(vector([1,2]))
w*w
w*w2[:2]
w.parent()
w.parent().dimension()
w.parent().base_ring()
w.base_ring()
w.base_ring()==f.parent()
w.degree()
len(w)
w2
w2.parent()
w2[0]
w2[2]
w2[1:]
w2[-1]
w2(2,3)
w+w
w-w
-w
+w
w/2
w/f
2*w
w*2
f*w
w*f
x*w
w*x
w+vector([1,2])
vector([1,2])+w
vector([1,2])-w
w-vector([x,2])
w==w
w==vector([a*x,a*x])
w!=w
w==r
r==r
bool(w)
w.is_zero()
(w-w).is_zero()
abs(r)
r.norm()
s2.cross_product(s2)
s2.diff(x)
s2.diff()
r.diff()
r.diff(x)
w.diff(x)
r.integral(x)
w.subs(a=2)
r.subs(a=2)
r.subs({a:2})
r(2)
r(x=2)
r(5,a=1)
r.function(a)
r.is_mutable()
copy(w)==w
list(w)
tuple(w)
sum(w)
sum(r)
r.list()
r.dict()
r.dot_product(r)
r.degree()
r.parent()
r.base_ring()
r[0]
r[0].parent()
r[1](3)
r*r
r+vector([f,f])
vector([f,f])+r
p.diff()
g.diff()
c.diff()
sin(p).diff()
f.gradient()
sin(f).gradient()
f.hessian()
sin(p).derivative(2)
sin(p).diff(2)
sin(f).diff(x,2)
{sin(f):1}.get(sin(a*x))
{sin(a*x):1}.get(sin(f))
len({sin(f),sin(a*x)})
len({f,a*x})
len({f,g})
{f:1}[f]
{r:1}[r]
bool(sin(f)==sin(a*x))
float(sin(c))
int(factorial(c))
float(c)
int(c)
complex(c)
complex(sin(c))
ZZ(c)
QQ(c)
RR(c)
RDF(c)
CC(c)
CDF(c)
AA(c)
RR(sin(c))
RealField(100)(sin(c))
RIF(sin(c))
SR(sin(f))
SR(sin(f)).parent()
SR(f)
SR(f).parent()
ZZ(factorial(c))
QQ(factorial(c))
round(sin(c))
round(c)
floor(c)
ceil(c)
sin(c).n()
n(sin(c))
n(c)
n(sin(c),digits=20)
numerical_approx(sin(c))
float(f)
bool(sin(c)<1)
sin(c)<1
max(c,1)
sorted([c,1])
c==2
bool(c==2)
c in [2]
2 in [c]
c in ZZ
sin(c) in RR
f in SR
abs(f)
((1/3)^p)
((1/3)^p)(3)
((1/3)^p)(3)*27-1
bool(((1/3)^p)(3)==1/27)
2^p
(-1)^p
0^p
1.5^p
pi^p
x^p
e^f
(e^f)(3)
chebyshev_T(2,f)
chebyshev_T(2,f)(3)
chebyshev_U(2,f)(3)'''.split('\n'):
    row(line, lambda: sage_eval(line, globals()))

w = vector([f, f]); w[0] = 2*f; print(w, w[0](3)); w[1] = x; print(w); w[1] = 5; print(w[1]); w[:] = [f, h]; print(w)
N[0, 1] = 7*f; print(N, N[0, 1](2, 3))
r[0] = 7; print(r, r(2))

f(x) = a*x^3
k(y,x) = x^3
c(x) = 5
s(x) = x^4
w = vector([f, s])
M = matrix([[f,s],[1,x]])
for line in '''f.diff(0)
k.diff(x,2)
c.diff(2)
s.diff()
s.diff(1)
s.diff(3)
f.diff(x)
f.diff(x,2)
s.gradient()
k.gradient()
k.hessian()
M.det()
M.determinant()
M.adjugate()
M.subs(a=2)
M*w
w*M
M.trace()
M*vector([1,2])
vector([1,2])*M
M*matrix([[1,2],[3,4]])
matrix([[1,2],[3,4]])*M
matrix([[1,2],[3,4]])*w
matrix([[1,x],[3,4]])*f
matrix([[1,x],[3,4]])*w
matrix([[1,2],[3,4]])*f
matrix([[1,2],[3,4]])+f
f+matrix([[1,2],[3,4]])
M+f
M-1
M/2
f*M
M==M
M(2)
M[0]
M[0](2)
M[:,0]
M[1,1]
M[1][1]
M.row(1)
M.columns()
M.dict()
M.is_symmetric()
M.T
M.norm()
M.derivative(x)
M.base_ring()
M.parent()
jacobian(w,x)
jacobian(w,(x,a))
jacobian([f,s],x)
identity_matrix(2)*f
f*identity_matrix(2)
block_matrix([[M,M]])
M.augment(w)
M.stack(w)
w.cross_product(w)
w.dot_product(5)
w.dot_product([1,2])
w+1
w+5*f
w*5
w<w
w==0
w-w==0
f in w
w.index(f)
max(w)
sorted([s,c])
w.diff(a)
w.diff()
w.integral(x,0,1)
w.integrate(x)
w.gradient()
w.subs(x=2)
w.subs({x:y})
w(x=2)
w(x+1)
w()
f()
w[0].diff(x)
w[:]
vector([w[0],1/2])
vector([f,1.5])
vector([f,sqrt(2)])
vector([f])
vector(2,[f,s])
vector([])
vector([f,'a'])
vector(QQ,[c,c])
vector(RR,[c,c])
matrix(QQ,[[c]])
matrix(RDF,[[c,1]])
matrix([[f,'a']])
matrix([[f,1/2]])
matrix([f,s])
matrix(2,1,[f,s])
matrix(1,[f,s])
column_matrix([w,w])
matrix([[f]]).is_square()
integral(sin(s),0,1)
integral(sin(s)*0+s,x,0,1)
integrate(s,(x,0,1))
sum([f,s])
prod([f,s])
limit(sin(s)/s,x=0)
lim(sin(s),x=0)
taylor(sin(s),x,0,9)
sin(s).series(x,5)
sin(s).taylor(x,0,9)
bool(s==x^4)
bool(sin(s)==sin(x^4))
s==x^4
QQ['x'](s)
s.polynomial(QQ)
sin(s).variables()
expand((s+1)^2)
factor(s-1)
simplify(sin(s))
piecewise([((0,1),s),((1,2),sin(s))])(1/2)
str(sin(s))
repr(sin(s))
len(str(sin(s)))
sin(s).operands()
sin(s).nops()
s.operator()
SR(sin(s))
SR(s)
symbolic_expression(sin(s))
sin(s).function(x)
sin(s).function(y,x)
sin(s)(x=2)
sin(s)(2)
sin(s)(2.0)
sin(s)(RR(2))
sin(s)(RDF(2))
sin(s)(y)
sin(s)(pi)
Integer(c)
Rational(c)
RealField(100)(c)
factor(c)
c.n()
c.n(100)
c+1
c in QQ
sqrt(c)
sqrt(c).n()
zeta(c)
2^c
c^2
c<6
c>6
bool(c>6)
min(c,3)
abs(c)
-c
c//2
c%3
divmod(c,2)
c.is_integer()
c==5
{5:1}[c]
c in {5:1}
binomial(c,2)
factorial(c)
bool(c)
bool(c-5)
not c
c and 1'''.split('\n'):
    row(line, lambda: sage_eval(line, globals()))
