# Symbolic answers of the second audit that differ from Sage 10.10 on purpose; see test_symbolic_identities_own.deviations.md.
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



# the closed forms of functions of arccot, arcsec, arccsc and arcsinh (Sage's are wrong for x < 0, csch(arcsinh(x)) everywhere)
T('sin(arccot(x)), cos(arccot(x)), sec(arccot(x)), csc(arccot(x))', lambda: (sin(arccot(x)), cos(arccot(x)), sec(arccot(x)), csc(arccot(x))))
T('sin(arcsec(x)), tan(arcsec(x)), cot(arcsec(x)), csc(arcsec(x))', lambda: (sin(arcsec(x)), tan(arcsec(x)), cot(arcsec(x)), csc(arcsec(x))))
T('cos(arccsc(x)), tan(arccsc(x)), cot(arccsc(x)), sec(arccsc(x))', lambda: (cos(arccsc(x)), tan(arccsc(x)), cot(arccsc(x)), sec(arccsc(x))))
T('sin(arcsec(-2)), tan(arcsec(-2)), cos(arccsc(-2)), tan(arccsc(-2))', lambda: (sin(arcsec(-2)), tan(arcsec(-2)), cos(arccsc(-2)), tan(arccsc(-2))))
T('csch(arcsinh(x)), csch(arcsinh(2))', lambda: (csch(arcsinh(x)), csch(arcsinh(2))))

# exact values where Sage leaves the call or goes over logarithms
T('tanh(arctanh(1/2)), sinh(arctanh(1/3)), cosh(arctanh(1/3)), coth(arctanh(1/3)), tanh(arctanh(2)), cosh(arccosh(-2))', lambda: (tanh(arctanh(1/2)), sinh(arctanh(1/3)), cosh(arctanh(1/3)), coth(arctanh(1/3)), tanh(arctanh(2)), cosh(arccosh(-2))))
T('coth(arctanh(x)), sech(arctanh(x)), csch(arctanh(x)), csch(arccosh(x))', lambda: (coth(arctanh(x)), sech(arctanh(x)), csch(arctanh(x)), csch(arccosh(x))))
T('sin(arccos(-3/5)), tan(arcsin(-3/5)), sin(arccos(2)), cos(arcsin(2)), sinh(arccosh(1/2)), cos(arctan(I/2))', lambda: (sin(arccos(-3/5)), tan(arcsin(-3/5)), sin(arccos(2)), cos(arcsin(2)), sinh(arccosh(1/2)), cos(arctan(I/2))))
T('arctan2(1-pi,3-pi), cot(2*pi+1), coth(-I), heaviside(x).subs(x=sqrt(2)-2)', lambda: (arctan2(1-pi,3-pi), cot(2*pi+1), coth(-I), heaviside(x).subs(x=sqrt(2)-2)))
T("assume(n,'integer') ;; exp(2*pi*I*n+x)", lambda: exp(2*pi*I*n+x), (n,'integer'))
T("assume(n,'even') ;; sin(pi*n+x), cos(pi*n)", lambda: (sin(pi*n+x), cos(pi*n)), (n,'even'))
T("assume(n,'odd') ;; cos(pi*n), tan(pi*n+x)", lambda: (cos(pi*n), tan(pi*n+x)), (n,'odd'))

# assumptions about abs(u): what follows from them (Sage: False, or a ValueError where it asks)
T('assume(abs(x)<2) ;; bool(x^2<5), bool(cos(abs(x))<=1)', lambda: (bool(x^2<5), bool(cos(abs(x))<=1)), abs(x)<2)
T('assume(abs(x)<=0) ;; bool(x==0), bool(x<=0), bool(x>=0)', lambda: (bool(x==0), bool(x<=0), bool(x>=0)), abs(x)<=0)
T('assume(abs(x)<1,abs(y)<1) ;; bool(x*y<1), bool(x+y<2)', lambda: (bool(x*y<1), bool(x+y<2)), abs(x)<1,abs(y)<1)
T('assume(abs(x)-1<0) ;; bool(x<1), bool(x>-1)', lambda: (bool(x<1), bool(x>-1)), abs(x)-1<0)
T('assume(-abs(x)>-1) ;; bool(x<1), bool(x>-1)', lambda: (bool(x<1), bool(x>-1)), -abs(x)>-1)
T('assume(abs(x)>2,x>0) ;; bool(x>2), bool(x>1)', lambda: (bool(x>2), bool(x>1)), abs(x)>2,x>0)

# limits that the assumptions decide
T('assume(abs(x)<1) ;; limit(x^n,n=oo), limit(x^n+3,n=oo), limit(n*x^n,n=oo)', lambda: (limit(x^n,n=oo), limit(x^n+3,n=oo), limit(n*x^n,n=oo)), abs(x)<1)
T('assume(a>-1,a<1) ;; limit(a^n,n=oo)', lambda: limit(a^n,n=oo), a>-1,a<1)
T('assume(a>0,a<1) ;; limit((1-a^n)/(1-a),n=oo)', lambda: limit((1-a^n)/(1-a),n=oo), a>0,a<1)

# numbers beside a pole, from the argument as it is
T('gamma(-1+1/10^8).n(), gamma(-2+1/3^20).n(), gamma(-1-1/10^10).n(), zeta(1+1/10^6).n()', lambda: (gamma(-1+1/10^8).n(), gamma(-2+1/3^20).n(), gamma(-1-1/10^10).n(), zeta(1+1/10^6).n()))
T('gamma(-1+1/10^20).n(), gamma(-1+1/10^20).n(100), RR(gamma(-1+1/10^20)), RDF(gamma(-1+1/10^20)), factorial(-2+1/10^20).n()', lambda: (gamma(-1+1/10^20).n(), gamma(-1+1/10^20).n(100), RR(gamma(-1+1/10^20)), RDF(gamma(-1+1/10^20)), factorial(-2+1/10^20).n()))
T('gamma(-1+1/(2^53+3)).n(), gamma(-3+1/10^30).n(), zeta(1+1/10^20).n(), zeta(1+1/10^20).n(60), zeta(1-1/10^20).n(60)', lambda: (gamma(-1+1/(2^53+3)).n(), gamma(-3+1/10^30).n(), zeta(1+1/10^20).n(), zeta(1+1/10^20).n(60), zeta(1-1/10^20).n(60)))

# conversions
T('QQ((x^2-1)/(x-1)-x), QQ((x+1)^2-x^2-2*x), QQ(log(1/8)/log(2))', lambda: (QQ((x^2-1)/(x-1)-x), QQ((x+1)^2-x^2-2*x), QQ(log(1/8)/log(2))))
T('bool(limit(x,x=oo)==RR(oo))', lambda: bool(limit(x,x=oo)==RR(oo)))

# all solutions of the factors
T('len(solve(x*(exp(x)-1)==0,x)), solve(x*(exp(x)-1)==0,x)[0], [bool((x*(exp(x)-1)).subs(s)==0) for s in solve(x*(exp(x)-1)==0,x)[:1]]', lambda: (len(solve(x*(exp(x)-1)==0,x)), solve(x*(exp(x)-1)==0,x)[0], [bool((x*(exp(x)-1)).subs(s)==0) for s in solve(x*(exp(x)-1)==0,x)[:1]]))
T('len(solve(x*(exp(x)-1)*(x-3)==0,x)), solve(x*(exp(x)-1)*(x-3)==0,x)[:2]', lambda: (len(solve(x*(exp(x)-1)*(x-3)==0,x)), solve(x*(exp(x)-1)*(x-3)==0,x)[:2]))
T('solve(x*(exp(x)+x)==0,x)', lambda: solve(x*(exp(x)+x)==0,x))
T('solve((x-1)*(exp(x)+x-3)==0,x)', lambda: solve((x-1)*(exp(x)+x-3)==0,x))
T('solve(abs(I*x)==2,x)', lambda: solve(abs(I*x)==2,x))

# a part known as a double has no more digits
T('real(gamma(1/3+I)).n(200)', lambda: (real(gamma(1/3+I)).n(200)))
T('RealField(100)(imag(gamma(1+I)))', lambda: (RealField(100)(imag(gamma(1+I)))))
