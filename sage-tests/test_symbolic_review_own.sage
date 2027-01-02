# Symbolic answers that differ from Sage 10.10 on purpose; see test_symbolic_review_own.deviations.md.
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


# nothing is concluded for a variable that is assumed imaginary or complex (Sage: True; false at 2*I or I)
T("assume(x,'imaginary') ;; (bool(x^2>=0), bool(exp(x)>0), bool(cosh(x)>0), bool(1/x^2>0), bool(1/(1+x^2)<=1), bool(1+x^2>0))", lambda: (bool(x^2>=0), bool(exp(x)>0), bool(cosh(x)>0), bool(1/x^2>0), bool(1/(1+x^2)<=1), bool(1+x^2>0)), (x,'imaginary'))
T("assume(z,'complex') ;; (bool(z^2>=0), bool(exp(z)>0), bool(cosh(z)>0), bool(1/z^2>0), bool(1/(1+z^2)<=1), bool(1+z^2>0))", lambda: (bool(z^2>=0), bool(exp(z)>0), bool(cosh(z)>0), bool(1/z^2>0), bool(1/(1+z^2)<=1), bool(1+z^2>0)), (z,'complex'))
T("assume(x,'imaginary',y>0) ;; (bool(x^2+y>0), bool(y+cosh(x)>0), bool(y^2>0), bool(abs(x*y)>=0))", lambda: (bool(x^2+y>0), bool(y+cosh(x)>0), bool(y^2>0), bool(abs(x*y)>=0)), (x,'imaginary',y>0))

# nor for the bounds of functions of a variable that nothing is assumed of (Sage: True)
T('assume(y>0) ;; (bool(cos(x)<=1), bool(cosh(x)>=1), bool(1/x^2>0), bool(1/(1+x^2)<=1))', lambda: (bool(cos(x)<=1), bool(cosh(x)>=1), bool(1/x^2>0), bool(1/(1+x^2)<=1)), y>0)

# proved for real x (Sage: False)
T("assume(x,'real') ;; (bool(abs(cos(x))<=1), bool(tanh(x)<1))", lambda: (bool(abs(cos(x))<=1), bool(tanh(x)<1)), (x,'real'))

# a geometric sum whose ratio has a variable: the formula, also where convergence isn't shown (Sage: ValueError, it asks)
T('sum(x^k,k,0,oo)', lambda: sum(x^k,k,0,oo))
T('assume(x>0) ;; sum(x^k,k,0,oo)', lambda: sum(x^k,k,0,oo), x>0)
T('assume(y>0) ;; (sum((x/sqrt(2))^k,k,0,oo), sum((pi*x)^k,k,0,oo), sum((x*cos(1))^k,k,0,oo), sum(((1+I)*x)^k,k,0,oo), sum((I*x)^k,k,0,oo))', lambda: (sum((x/sqrt(2))^k,k,0,oo), sum((pi*x)^k,k,0,oo), sum((x*cos(1))^k,k,0,oo), sum(((1+I)*x)^k,k,0,oo), sum((I*x)^k,k,0,oo)), y>0)
T('assume(x^2==4) ;; sum((x/5)^k,k,0,oo)', lambda: sum((x/5)^k,k,0,oo), x^2==4)

# the same sums as Sage's, written in another way
T('assume(abs(x)<1) ;; (sum((x/sqrt(2))^k,k,0,oo), sum((I*x)^k,k,0,oo), sum(I^k*x^(2*k),k,0,oo))', lambda: (sum((x/sqrt(2))^k,k,0,oo), sum((I*x)^k,k,0,oo), sum(I^k*x^(2*k),k,0,oo)), abs(x)<1)
T('assume(abs(x)<1/2) ;; sum(((1+I)*x)^k,k,0,oo)', lambda: sum(((1+I)*x)^k,k,0,oo), abs(x)<1/2)
T('assume(x>0) ;; (sum(exp((I-1)*k*x),k,0,oo), sum(exp(-k*x),k,0,oo))', lambda: (sum(exp((I-1)*k*x),k,0,oo), sum(exp(-k*x),k,0,oo)), x>0)
T('sum((log(8)/log(2)/4)^k,k,0,oo)', lambda: sum((log(8)/log(2)/4)^k,k,0,oo))

# it converges for one of the values that are assumed, not for the other: left as it is (Sage: ValueError)
T('assume(x^2==4) ;; sum((x/3+1)^k,k,0,oo)', lambda: sum((x/3+1)^k,k,0,oo), x^2==4)

# the ratio of the terms tends to 1 in size: that decides nothing, left as it is (Sage: with hypergeometric or log)
T('assume(abs(x)==1) ;; (sum(x^k/k^2,k,1,oo), sum(x^k/k,k,1,oo))', lambda: (sum(x^k/k^2,k,1,oo), sum(x^k/k,k,1,oo)), abs(x)==1)
T('assume(abs(x)>=1) ;; sum(x^k/k^2,k,1,oo)', lambda: sum(x^k/k^2,k,1,oo), abs(x)>=1)
T('assume(x^2==1) ;; sum(x^k/k^2,k,1,oo)', lambda: sum(x^k/k^2,k,1,oo), x^2==1)
T('assume(x==-1) ;; sum(x^k/k,k,1,oo)', lambda: sum(x^k/k,k,1,oo), x==-1)

# every term is 1 (Sage: +Infinity)
T('sum((log(4)/log(2)/2)^k,k,0,oo)', lambda: sum((log(4)/log(2)/2)^k,k,0,oo))
T('sum((sin(1)^2+cos(1)^2)^k,k,0,oo)', lambda: sum((sin(1)^2+cos(1)^2)^k,k,0,oo))

# a ratio of size 1 (Sage gives a value)
T('sum((sin(1+I)/sin(1-I))^k,k,0,oo)', lambda: sum((sin(1+I)/sin(1-I))^k,k,0,oo))

# 1/k^s for real s <= 1, and for an s that nothing shows to be one (Sage: unevaluated)
T("assume(x,'real') ;; sum(1/k^(1-x^2),k,1,oo)", lambda: sum(1/k^(1-x^2),k,1,oo), (x,'real'))
T("assume(x,'imaginary') ;; (sum(1/k^(1-x^2),k,1,oo), sum(1/k^(1-x^2),k,1,oo).subs(x=I))", lambda: (sum(1/k^(1-x^2),k,1,oo), sum(1/k^(1-x^2),k,1,oo).subs(x=I)), (x,'imaginary'))
T("assume(x,'complex') ;; sum(1/k^(1-x^2),k,1,oo)", lambda: sum(1/k^(1-x^2),k,1,oo), (x,'complex'))
T('assume(y>0) ;; sum(1/k^(1-x^2),k,1,oo)', lambda: sum(1/k^(1-x^2),k,1,oo), y>0)

# the equation has no value where Sage's solution puts it
T('(solve(abs(x)/sqrt(x)==0,x,explicit_solutions=True), solve(abs(x)/x==0,x), solve(abs(x-1)/(x-1)==0,x), solve(abs(x)^2/x==0,x), solve(abs(x)/sin(x)==0,x,explicit_solutions=True))', lambda: (solve(abs(x)/sqrt(x)==0,x,explicit_solutions=True), solve(abs(x)/x==0,x), solve(abs(x-1)/(x-1)==0,x), solve(abs(x)^2/x==0,x), solve(abs(x)/sin(x)==0,x,explicit_solutions=True)))
T('solve(abs(x)*log(x)==0,x,explicit_solutions=True)', lambda: solve(abs(x)*log(x)==0,x,explicit_solutions=True))

# no integer solves these (Sage: TypeError)
T("assume(x,'integer') ;; (solve(cosh(x)==2,x,explicit_solutions=True), solve(cosh(x)==1,x,explicit_solutions=True))", lambda: (solve(cosh(x)==2,x,explicit_solutions=True), solve(cosh(x)==1,x,explicit_solutions=True)), (x,'integer'))

# the product is one power here (Sage: z^2*z^y)
T('(x^2*x^y).subs({x:z,z^(y+2):5})', lambda: (x^2*x^y).subs({x:z,z^(y+2):5}))

# the same fractions with other factors
T('(((2*I*x+2*I)/(4*x+4)).numerator_denominator(), (1/(x+I)+1/(x-I)).numerator_denominator(), ((x*I+1)/(x-I)).numerator_denominator())', lambda: (((2*I*x+2*I)/(4*x+4)).numerator_denominator(), (1/(x+I)+1/(x-I)).numerator_denominator(), ((x*I+1)/(x-I)).numerator_denominator()))
T('((1/((x-1)*(x-2))+1/((x-2)*(x-3))).numerator_denominator(), (1/(x*y-x)+1/(y-1)).numerator_denominator(), ((x^2-1)^10/(x-1)^8).numerator_denominator())', lambda: ((1/((x-1)*(x-2))+1/((x-2)*(x-3))).numerator_denominator(), (1/(x*y-x)+1/(y-1)).numerator_denominator(), ((x^2-1)^10/(x-1)^8).numerator_denominator()))

# 17 digits cancel: the value is worked out with more, and every digit shown is right (Sage's last ones aren't)
T('real(x+10^17*gamma(1+I)).subs(x=-49801566811835604).n(150)', lambda: real(x+10^17*gamma(1+I)).subs(x=-49801566811835604).n(150))
T('gamma(-5+I/10^20).n(100)', lambda: gamma(-5+I/10^20).n(100))
