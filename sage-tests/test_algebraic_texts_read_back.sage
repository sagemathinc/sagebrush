# What str() and latex() write for an expression with algebraic numbers is read back by a small reader and has to have the
# expression's value: random expressions, each from one family of numbers, and the shapes where a number stands beside a
# power, a coefficient or a sign.  (The program is math1's, from the review of #24889.)
import random, re, cmath
x,y=SR.var('x'),SR.var('y'); t=polygen(QQ,'t')
A=[matrix(QQ,2,[0,2,1,0]).eigenvalues()[0],matrix(QQ,2,[0,-2,1,0]).eigenvalues()[0],matrix(QQ,2,[1,1,1,0]).eigenvalues()[0],QQbar(2).sqrt(),AA(3).sqrt(),-AA(2)^(1/3),(t^3-2).roots(QQbar,multiplicities=False)[1]]
Q=(t^5-t-1).roots(QQbar,multiplicities=False); A+=[Q[0],-Q[0],Q[1],Q[2],matrix(QQ,3,[0,0,1,1,0,1,0,1,0]).eigenvalues()[1],QQbar(I),1-Q[0],Q[1]+3]
FAM=[[0,3,1],[2],[3,4],[5],[6],[7,8],[7,13],[9],[14,9],[10],[11],[12,3],[12,1]]; USE=[0]
XV,YV=0.7,1.3
class P:
    def __init__(s,text):
        s.t=re.findall(r'\\?[a-zA-Z]+|\\,|\d+\.\d+(?:\?)?(?:e-?\d+\??)?|\d+|\S',text.replace('\\left','').replace('\\right','')); s.i=0
    def pk(s): return s.t[s.i] if s.i<len(s.t) else ''
    def nx(s): s.i+=1; return s.t[s.i-1]
    def eat(s,c):
        if s.nx()!=c: raise SyntaxError('want '+c)
    def add(s):
        sg=1
        if s.pk() in('-','+'): sg=-1 if s.nx()=='-' else 1
        v=sg*s.mul()
        while s.pk() in('+','-'):
            o=s.nx(); w=s.mul(); v=v+w if o=='+' else v-w
        return v
    def mul(s):
        v=s.pw()
        while 1:
            c=s.pk()
            if c in('*','\\,'): s.nx(); v=v*s.pw()
            elif c=='/': s.nx(); v=v/s.pw()
            elif c and c not in('+','-',')','}',']',','): v=v*s.pw()
            else: return v
    def pw(s):
        b=s.atom()
        if s.pk()=='^':
            s.nx()
            if s.pk()=='-': s.nx(); return sg0(b)**(-s.pw())
            return sg0(b)**s.pw()
        return b
    def grp(s,a='{',b='}'): s.eat(a); v=s.add(); s.eat(b); return v
    def atom(s):
        c=s.nx()
        if c=='(': v=s.add(); s.eat(')'); return v
        if c=='{': v=s.add(); s.eat('}'); return v
        if c=='\\frac': u=s.grp(); return u/s.grp()
        if c=='\\sqrt':
            if s.pk()=='[': s.nx(); k=s.add(); s.eat(']'); return s.grp()**(1/k)
            return sq(s.grp())
        n=c.lstrip('\\')
        if n in('sin','cos','exp','sqrt','log','sinh','cosh'):
            f={'sin':cmath.sin,'cos':cmath.cos,'exp':cmath.exp,'sqrt':sq,'log':cmath.log,'sinh':cmath.sinh,'cosh':cmath.cosh}[n]
            if s.pk()=='^': s.nx(); k=s.atom(); return f(s.grp('(',')'))**k
            return f(s.grp('(',')'))
        if n=='pi': return complex(cmath.pi)
        if n=='x': return complex(XV)
        if n=='y': return complex(YV)
        if n in('I','i'): return 1j
        if n=='e': return complex(cmath.e)
        if c[0].isdigit(): return complex(float(c.replace('?','')))
        raise SyntaxError('token '+c)
def sg0(z):
    # (a negative real base keeps its side of the cut)
    z=complex(z); return complex(z.real, 0.0) if abs(z.imag)<1e-9*max(1,abs(z.real)) else z
def sq(z):
    z=complex(z); return cmath.sqrt(complex(z.real, 0.0 if abs(z.imag)<1e-9*max(1,abs(z.real)) else z.imag))
def rd(text):
    p=P(text); v=p.add()
    if p.i<len(p.t): raise SyntaxError('rest '+' '.join(p.t[p.i:])[:40])
    return v
def leaf():
    if random.random()<.55:
        i=random.choice(USE); return A[i],complex(A[i]),'A%d'%i
    i=random.randrange(9); return [(x,complex(XV),'x'),(y,complex(YV),'y'),(sin(x),cmath.sin(XV),'sin(x)'),(exp(y),cmath.exp(YV),'exp(y)'),(x^2,complex(XV**int(2)),'x^2'),(SR(2),complex(2),'2'),(SR(-1),complex(-1),'-1'),(1/x,complex(1/XV),'1/x'),(SR(I),1j,'I')][i]
def tree(d):
    if d==0: return leaf()
    a,u,s=tree(d-1); b,v,q=tree(random.randint(0,d-1)); o=random.choice('++--***/^f')
    if o=='f':
        n=random.choice(['sin','neg','sqrt','inv'])
        g={'sin':lambda z:sin(SR(z)),'neg':lambda z:-z,'sqrt':lambda z:sqrt(SR(z)),'inv':lambda z:1/z}[n]; h={'sin':cmath.sin,'neg':lambda z:-z,'sqrt':sq,'inv':lambda z:1/z}[n]
        return g(a),h(u),'%s(%s)'%(n,s)
    if o=='^':
        k=random.choice([2,3,-1,-2]); return a^k,u**int(k),'(%s)^%s'%(s,k)
    return {'+':lambda:a+b,'-':lambda:a-b,'*':lambda:a*b,'/':lambda:a/b}[o](),{'+':lambda:u+v,'-':lambda:u-v,'*':lambda:u*v,'/':lambda:u/v}[o](),'(%s%s%s)'%(s,o,q)
n = bad = 0
def check(z, v, what):
    global n, bad
    for g in (str, latex):
        q = str(g(z))
        if '0.?e' in q:       # (a number known only to be tiny)
            continue
        n += 1
        try:
            u = rd(q); right = abs(u-v) <= 1e-6*max(1, abs(v))
        except Exception as error:
            u = type(error).__name__; right = False
        if not right:
            bad += 1
            print('BAD', what, g.__name__, '|', q[:300], '|', u, v)
OPS = {'id': lambda z: z, 'diff': lambda z: diff(z,x), 'expand': lambda z: z.expand(), 'full': lambda z: z.simplify_full(), 'factor': lambda z: z.factor()}
for seed in range(150):
    random.seed(int(seed)); USE = FAM[seed % len(FAM)]
    try:
        r, w, s = tree(random.randint(1,3)); r = SR(r)
    except (ZeroDivisionError, ValueError):    # (1/0)
        continue
    if not 1e-6 < abs(w) < 1e6: continue
    for op, f in OPS.items():
        if op != 'id' and random.random() < .5: continue
        z = f(r)
        try:
            v = complex(z.subs(x=RDF(XV),y=RDF(YV)).n()) if op == 'diff' else w
        except (ZeroDivisionError, ValueError):
            continue
        check(z, v, op+' '+s)
print('random expressions:', n > 500, bad)

n = bad = 0
POWERS = {'x/sqrt(a)^3': lambda a: XV/sq(a)**3, 'a^(3/2)x': lambda a: cmath.exp(1.5*cmath.log(sg0(a)))*XV}
def value(name, f, a):
    """The value from doubles, the number's own among them."""
    if name in POWERS:
        return POWERS[name](complex(a))
    return complex(f(a).subs(x=RDF(XV), y=RDF(YV)).n())
F={'sqrt(a)^3':lambda a:sqrt(SR(a))^3,'x/sqrt(a)^3':lambda a:x/sqrt(SR(a))^3,'a^x':lambda a:SR(a)^x,'x*a^y':lambda a:x*SR(a)^y,'a^(3/2)x':lambda a:SR(a)^(3/2)*x,
'fac x/2+a':lambda a:(x/2+a).factor(),'fac 3x/2+a':lambda a:(-3*x/2-a).factor(),'fac x/2+a/3':lambda a:(x/2+a/3).factor(),'fac (a+y)/(xa)-a':lambda a:((a+y)/(x*a)-a).factor(),'fac x/y+a':lambda a:(x/y+a).factor(),'fac 1/x+a/y':lambda a:(1/x+a/y).factor(),'fac ax+a':lambda a:(a*x+a).factor(),'fac a(x+1)/y':lambda a:(a*x/y+a/y).factor(),'fac x(y+a)+a':lambda a:(a*x*(y+a)+a+1).factor(),
'full 1/x+a':lambda a:(1/x+a).simplify_full(),'full x/2+a':lambda a:(x/2+a).simplify_full(),'full (a+y)/x-a':lambda a:((a+y)/x-a).simplify_full(),'full y-1/x-a':lambda a:((-a*y-1/x)*(y+a)).simplify_full(),'rat x/2+a':lambda a:(x/2+a).simplify_rational(),'int':lambda a:integrate((x/2+a)*x,x),'d':lambda a:diff(x*sqrt(x+a)/(y-a),x),'exp':lambda a:((x/2+a)*(y-a)).expand(),
'(x+a)/2':lambda a:(x+a)/2,'sinh':lambda a:sin(I*a+I*x)}
for i in (7, 8, 9, 10, 11, 12, 14):
    for a in (A[i], -A[i]):
        for name, f in F.items():
            z = f(a)
            check(z, value(name, f, a), name+' A%d' % i)
print('shapes:', n > 500, bad)
