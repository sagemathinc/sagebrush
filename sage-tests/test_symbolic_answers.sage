# Symbolic answers that were wrong or missing (audit of Dec 27 2026); the expected output is Sage 10.10's.
var('x y z a b k n t')

def T(name, f, *assumed):
    forget()
    try:
        for r in assumed:
            assume(*r) if isinstance(r, tuple) else assume(r)
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)
    forget()


# an infinite sum that the assumptions make divergent
T('assume(x==1/2) ;; sum((-1)^k/x^k,k,0,oo).subs(x=1/2)', lambda: sum((-1)^k/x^k,k,0,oo).subs(x=1/2), x==1/2)
T('assume(x==2) ;; sum(x^k,k,0,oo)', lambda: sum(x^k,k,0,oo), x==2)
T('assume(x==1/2) ;; sum((-1)^k*x^k,k,0,oo)', lambda: sum((-1)^k*x^k,k,0,oo), x==1/2)
T('assume(abs(x)>1) ;; sum(x^k,k,0,oo)', lambda: sum(x^k,k,0,oo), abs(x)>1)
T('assume(abs(x)<1) ;; sum(x^k,k,0,oo)', lambda: sum(x^k,k,0,oo), abs(x)<1)
T('assume(abs(x)>1) ;; sum(x^(-k),k,0,oo)', lambda: sum(x^(-k),k,0,oo), abs(x)>1)
T('assume(x<0) ;; sum(exp(-k*x),k,0,oo)', lambda: sum(exp(-k*x),k,0,oo), x<0)
T('assume(x==-1) ;; sum(exp(-k*x),k,0,oo)', lambda: sum(exp(-k*x),k,0,oo), x==-1)
T('assume(x==2) ;; sum((x-3)^k,k,0,oo)', lambda: sum((x-3)^k,k,0,oo), x==2)
T('sum((1-10^(-17))^k,k,0,oo)', lambda: sum((1-10^(-17))^k,k,0,oo))
T('sum((-1+10^(-17))^k,k,0,oo)', lambda: sum((-1+10^(-17))^k,k,0,oo))
T('sum((1+10^(-17))^k,k,0,oo)', lambda: sum((1+10^(-17))^k,k,0,oo))

# the solutions of an equation, against what is assumed of x
T("assume(x,'imaginary') ;; list(solve(x==pi,x))", lambda: list(solve(x==pi,x)), (x,'imaginary'))
T("assume(x,'imaginary') ;; list(solve(x==1+I,x))", lambda: list(solve(x==1+I,x)), (x,'imaginary'))
T("assume(x,'imaginary') ;; list(solve(x==0,x))", lambda: list(solve(x==0,x)), (x,'imaginary'))
T("assume(x,'imaginary') ;; list(solve(x^2==-1,x))", lambda: list(solve(x^2==-1,x)), (x,'imaginary'))
T("assume(x,'rational') ;; list(solve(x==log(2),x))", lambda: list(solve(x==log(2),x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==log(3)/log(2),x))", lambda: list(solve(x==log(3)/log(2),x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==sin(1),x))", lambda: list(solve(x==sin(1),x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==2^sqrt(2),x))", lambda: list(solve(x==2^sqrt(2),x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==log(2)+pi,x))", lambda: list(solve(x==log(2)+pi,x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==log(2)*log(3)/log(2)/log(3)+1/2,x))", lambda: list(solve(x==log(2)*log(3)/log(2)/log(3)+1/2,x)), (x,'rational'))
T("assume(x,'rational') ;; list(solve(x==1/2,x))", lambda: list(solve(x==1/2,x)), (x,'rational'))

# explicit solutions
T("assume(x,'real') ;; list(solve(exp(x)==1,x,explicit_solutions=True))", lambda: list(solve(exp(x)==1,x,explicit_solutions=True)), (x,'real'))
T("assume(x,'real') ;; list(solve(exp(x)==2,x,explicit_solutions=True))", lambda: list(solve(exp(x)==2,x,explicit_solutions=True)), (x,'real'))
T("assume(x,'real') ;; list(solve(exp(x)==-1,x,explicit_solutions=True))", lambda: list(solve(exp(x)==-1,x,explicit_solutions=True)), (x,'real'))
T("assume(x,'real') ;; list(solve(exp(2*x)-3*exp(x)+2==0,x,explicit_solutions=True))", lambda: list(solve(exp(2*x)-3*exp(x)+2==0,x,explicit_solutions=True)), (x,'real'))
T("assume(x,'real') ;; list(solve(sinh(x)==0,x,explicit_solutions=True))", lambda: list(solve(sinh(x)==0,x,explicit_solutions=True)), (x,'real'))
T('assume(x>0) ;; list(solve(2^x==8,x,explicit_solutions=True))', lambda: list(solve(2^x==8,x,explicit_solutions=True)), x>0)
T('list(solve(abs(x)==0,x,explicit_solutions=True))', lambda: list(solve(abs(x)==0,x,explicit_solutions=True)))
T('list(solve(abs(x)==0,x))', lambda: list(solve(abs(x)==0,x)))
T('list(solve(abs(x-1)==0,x))', lambda: list(solve(abs(x-1)==0,x)))
T('list(solve(abs(x^2-1)==0,x))', lambda: list(solve(abs(x^2-1)==0,x)))
T('list(solve(abs(x)==1,x,explicit_solutions=True))', lambda: list(solve(abs(x)==1,x,explicit_solutions=True)))
T('list(solve(cosh(x)==1,x,explicit_solutions=True))', lambda: list(solve(cosh(x)==1,x,explicit_solutions=True)))
T('list(solve(x^5-x+1==0,x,explicit_solutions=True))', lambda: list(solve(x^5-x+1==0,x,explicit_solutions=True)))

# a rule for a part of an expression and one for the whole
T('(x^2).subs({x:2,x^2:9})', lambda: (x^2).subs({x:2,x^2:9}))
T('(x^2).subs({x^2:9,x:2})', lambda: (x^2).subs({x^2:9,x:2}))
T('(x^2+x).subs({x:2,x^2:9})', lambda: (x^2+x).subs({x:2,x^2:9}))
T('(1/x^2).subs({x:2,x^2:9})', lambda: (1/x^2).subs({x:2,x^2:9}))
T('sin(x).subs({sin(x):5,x:y})', lambda: sin(x).subs({sin(x):5,x:y}))
T('sin(x^2).subs({x^2:y,x:3})', lambda: sin(x^2).subs({x^2:y,x:3}))
T('(x*y).subs({x*y:7,x:2})', lambda: (x*y).subs({x*y:7,x:2}))
T('(x+y).subs({x:2,x+y:7})', lambda: (x+y).subs({x:2,x+y:7}))
T('(sin(x)^2).subs({sin(x):a,sin(x)^2:b})', lambda: (sin(x)^2).subs({sin(x):a,sin(x)^2:b}))
T('exp(x).subs({x:1,exp(x):5})', lambda: exp(x).subs({x:1,exp(x):5}))
T('(x+y).subs({x:y,y:x})', lambda: (x+y).subs({x:y,y:x}))
T('(x^2+x).subs({x^2:9})', lambda: (x^2+x).subs({x^2:9}))
T('(x^2).subs({x:x,x^2:9})', lambda: (x^2).subs({x:x,x^2:9}))

# the gamma function between its poles
T('max(gamma(-1/3),0)', lambda: max(gamma(-1/3),0))
T('min(gamma(-1/3),0)', lambda: min(gamma(-1/3),0))
T('bool(gamma(-1/3)<-4)', lambda: bool(gamma(-1/3)<-4))
T('bool(gamma(-3/2)>0)', lambda: bool(gamma(-3/2)>0))
T('bool(gamma(-sqrt(2))>0)', lambda: bool(gamma(-sqrt(2))>0))

# absolute values
T('bool(abs(x)>=0)', lambda: bool(abs(x)>=0))
T('bool(0<=abs(x))', lambda: bool(0<=abs(x)))
T('bool(abs(x)+1>0)', lambda: bool(abs(x)+1>0))
T('bool(abs(x)>0)', lambda: bool(abs(x)>0))
T('bool(abs(x)<0)', lambda: bool(abs(x)<0))
T('bool(-abs(x)<=0)', lambda: bool(-abs(x)<=0))
T('bool(2*abs(x)+abs(y)>=0)', lambda: bool(2*abs(x)+abs(y)>=0))
T('bool(sqrt(abs(x))>=0)', lambda: bool(sqrt(abs(x))>=0))
T("assume(x,'real') ;; diff(abs(x),x,2)", lambda: diff(abs(x),x,2), (x,'real'))
T("assume(x,'real') ;; diff(abs(x+1),x)", lambda: diff(abs(x+1),x), (x,'real'))
T("assume(x,'real') ;; float(diff(abs(x+1),x,2).subs(x=0))", lambda: float(diff(abs(x+1),x,2).subs(x=0)), (x,'real'))
T("assume(x,'real') ;; diff(abs(x^2-1),x)", lambda: diff(abs(x^2-1),x), (x,'real'))
T("assume(x,'real') ;; diff(x*abs(x),x,2)", lambda: diff(x*abs(x),x,2), (x,'real'))

# reciprocals under an assumption
T('assume(x<0) ;; bool(1/x<0)', lambda: bool(1/x<0), x<0)
T('assume(x<0) ;; bool(1/x>0)', lambda: bool(1/x>0), x<0)
T('assume(x<0) ;; bool(1/x^2>0)', lambda: bool(1/x^2>0), x<0)
T('assume(x<0) ;; bool(1/x^3<0)', lambda: bool(1/x^3<0), x<0)
T('assume(x>2) ;; bool(1/x<1/2)', lambda: bool(1/x<1/2), x>2)
T('assume(x>1) ;; bool(1/x<1)', lambda: bool(1/x<1), x>1)
T('assume(x>0,x<1) ;; bool(1/x>1)', lambda: bool(1/x>1), x>0,x<1)
T('assume(x>0,y<0) ;; bool(x/y<0)', lambda: bool(x/y<0), x>0,y<0)
T('assume(x>0) ;; bool(1/(x+1)<1)', lambda: bool(1/(x+1)<1), x>0)
T('assume(x>-1,x<1) ;; bool(1/x>0)', lambda: bool(1/x>0), x>-1,x<1)
T('assume(x>-1,x<1) ;; bool(1/x<2)', lambda: bool(1/x<2), x>-1,x<1)
T('assume(x>0) ;; bool(log(x+1)>0)', lambda: bool(log(x+1)>0), x>0)
T("assume(x,'real') ;; bool(sin(x)<=1)", lambda: bool(sin(x)<=1), (x,'real'))
T("assume(x,'real') ;; bool(sin(x)<1)", lambda: bool(sin(x)<1), (x,'real'))

# integers written with logarithms
T('(log(4)/log(2)).is_integer()', lambda: (log(4)/log(2)).is_integer())
T('(log(3)/log(2)).is_integer()', lambda: (log(3)/log(2)).is_integer())
T('(log(100)/log(10)).is_integer()', lambda: (log(100)/log(10)).is_integer())
T('(log(8)/log(4)).is_integer()', lambda: (log(8)/log(4)).is_integer())

# one denominator
T('SR(I/2).denominator()', lambda: SR(I/2).denominator())
T('SR(I/2).numerator()', lambda: SR(I/2).numerator())
T('SR(1/2+I/3).numerator_denominator()', lambda: SR(1/2+I/3).numerator_denominator())
T('(I/2*sqrt(3)-1/2).numerator_denominator()', lambda: (I/2*sqrt(3)-1/2).numerator_denominator())
T('(1/x+1/y).numerator_denominator()', lambda: (1/x+1/y).numerator_denominator())
T('(1/x+1/2).numerator_denominator()', lambda: (1/x+1/2).numerator_denominator())
T('(x/2+1/3).numerator_denominator()', lambda: (x/2+1/3).numerator_denominator())
T('(x/(x+1)+1/2).numerator_denominator()', lambda: (x/(x+1)+1/2).numerator_denominator())
T('((x+1/2)^2).numerator_denominator()', lambda: ((x+1/2)^2).numerator_denominator())
T('(1/(x+1/2)).numerator_denominator()', lambda: (1/(x+1/2)).numerator_denominator())
T('(1/sqrt(x)).numerator_denominator()', lambda: (1/sqrt(x)).numerator_denominator())
T('(1/x^y).numerator_denominator()', lambda: (1/x^y).numerator_denominator())
T('((x+1)/(x-1)).numerator_denominator()', lambda: ((x+1)/(x-1)).numerator_denominator())
T('SR(I/2).denominator(normalize=False)', lambda: SR(I/2).denominator(normalize=False))

# coefficients of what is no polynomial
T('(x*sin(x)+3*x).coefficient(x)', lambda: (x*sin(x)+3*x).coefficient(x))
T('sin(x).coefficient(x)', lambda: sin(x).coefficient(x))
T('sin(x).coefficient(x,0)', lambda: sin(x).coefficient(x,0))
T('(1/x+x).coefficient(x,-1)', lambda: (1/x+x).coefficient(x,-1))
T('(2*x*y*z).coefficient(x*y)', lambda: (2*x*y*z).coefficient(x*y))
T('(3*sin(x)).coefficient(sin(x))', lambda: (3*sin(x)).coefficient(sin(x)))
T('sqrt(x).coefficient(x,1/2)', lambda: sqrt(x).coefficient(x,1/2))
