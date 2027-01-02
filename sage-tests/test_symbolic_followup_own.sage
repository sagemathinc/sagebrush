# Answers that differ from Sage 10.10 on purpose; see test_symbolic_followup_own.deviations.md.
var('x y a b k')

def T(name, f, *assumed):
    forget()
    try:
        for r in assumed:
            assume(*r)
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)
    forget()


# no value at the root
T('solve(abs(x-a)/sqrt(x-a)==0,x,explicit_solutions=True)', lambda: (solve(abs(x-a)/sqrt(x-a)==0,x,explicit_solutions=True)))
T('solve(abs(x-a)/(x-a)==0,x)', lambda: (solve(abs(x-a)/(x-a)==0,x)))
T('solve(abs(x)/sqrt(x)==0,x,explicit_solutions=True)', lambda: (solve(abs(x)/sqrt(x)==0,x,explicit_solutions=True)))

# sums that diverge for every x
T("assume(x,'imaginary') ;; sum(1/k^(1-abs(x)^2),k,1,oo)", lambda: (sum(1/k^(1-abs(x)^2),k,1,oo)), (x,'imaginary'))
T('sum(1/k^(1-abs(x)^2),k,1,oo)', lambda: (sum(1/k^(1-abs(x)^2),k,1,oo)))
T('sum(1/k^(-abs(x)^2),k,1,oo)', lambda: (sum(1/k^(-abs(x)^2),k,1,oo)))
T('sum(1/k^(1-x*conjugate(x)),k,1,oo)', lambda: (sum(1/k^(1-x*conjugate(x)),k,1,oo)))

# the digits that are left are right
T('real(10^17*gamma(1+I)-49801566811835604).n(150)', lambda: (real(10^17*gamma(1+I)-49801566811835604).n(150)))

# parts of constants as numbers
T('bool(real(gamma(1+I))>0), bool(real(gamma(1+I))<1/2), bool(imag(gamma(1+I))<0), bool(real(gamma(1+I))>imag(gamma(1+I))), bool(real(gamma(1+I))<pi)', lambda: (bool(real(gamma(1+I))>0), bool(real(gamma(1+I))<1/2), bool(imag(gamma(1+I))<0), bool(real(gamma(1+I))>imag(gamma(1+I))), bool(real(gamma(1+I))<pi)))
T('ceil(imag(gamma(1+I))), min(imag(gamma(1+I)),0,real(gamma(1+I)))', lambda: (ceil(imag(gamma(1+I))), min(imag(gamma(1+I)),0,real(gamma(1+I)))))
T('numerical_integral(x*real(gamma(1+I)),0,1)[0]', lambda: (numerical_integral(x*real(gamma(1+I)),0,1)[0]))
T('real(gamma(1+I)*zeta(3)), imag(I*zeta(3)), real(gamma(1+I)^2)', lambda: (real(gamma(1+I)*zeta(3)), imag(I*zeta(3)), real(gamma(1+I)^2)))
T('int(100*real(gamma(1+I))), int(floor(100*real(gamma(1+I))))', lambda: (int(100*real(gamma(1+I))), int(floor(100*real(gamma(1+I))))))

# digits that cancelling terms take away: the values are right to the last digit shown
T('(cos(1)-cos(1+10^-30)).n(100), (zeta(3)-zeta(3+10^-50)).n(60)', lambda: ((cos(1)-cos(1+10^-30)).n(100), (zeta(3)-zeta(3+10^-50)).n(60)))
T('(gamma(1/3)-gamma(1/3+10^-300)).n(100)', lambda: (gamma(1/3)-gamma(1/3+10^-300)).n(100))
T('(gamma(1/3+I)+I*zeta(3)-gamma(1/3+I+10^-60)).n(120)', lambda: (gamma(1/3+I)+I*zeta(3)-gamma(1/3+I+10^-60)).n(120))
T('sin(10^30*zeta(3)).n(100), RealField(100)(cos(1)^2+sin(1)^2-1)', lambda: (sin(10^30*zeta(3)).n(100), RealField(100)(cos(1)^2+sin(1)^2-1)))

# a part whose argument has lost all its digits has no sign (it is negative; the double is 0.99)
T('sgn(real(exp(I*10^20*Ei(2)))), sgn(real(exp(I*Ei(2))))', lambda: (sgn(real(exp(I*10^20*Ei(2)))), sgn(real(exp(I*Ei(2))))))

# the order of a sum with such a part in it
T('bool(real(x+gamma(1+I)).subs(x=1)>1)', lambda: bool(real(x+gamma(1+I)).subs(x=1)>1))
T('bool(real(x+gamma(1+I)).subs(x=1)<1.5)', lambda: bool(real(x+gamma(1+I)).subs(x=1)<1.5))

# a number that is the exponent of a factor
T('(sqrt(x)*y).subs({1/2:y}), sqrt(x).subs({1/2:y})', lambda: ((sqrt(x)*y).subs({1/2:y}), sqrt(x).subs({1/2:y})))

# the review: the digits asked for are proved, where Sage loses them
T('real(10^17*gamma(1+I)-49801566811835607).n(150)', lambda: (real(10^17*gamma(1+I)-49801566811835607).n(150)))
T('imag(gamma(1+I/10^400)).n(100), gamma(1+I/10^400).n(100)', lambda: (imag(gamma(1+I/10^400)).n(100), gamma(1+I/10^400).n(100)))
T('(10^250*(zeta(3)-zeta(3+10^-250))).n(120), (10^250*(zeta(3)-zeta(3+10^-250))).n(100)', lambda: ((10^250*(zeta(3)-zeta(3+10^-250))).n(120), (10^250*(zeta(3)-zeta(3+10^-250))).n(100)))
T('gamma(zeta(3)-zeta(3+10^-30)).n(100), gamma(-1+10^-400).n(100), zeta(1+10^-400).n(100)', lambda: (gamma(zeta(3)-zeta(3+10^-30)).n(100), gamma(-1+10^-400).n(100), zeta(1+10^-400).n(100)))
T('real(gamma(-1+I*10^-25)).n(), int(real(gamma(-1+I*10^-25))), CC(gamma(-1+I*10^-25))', lambda: (real(gamma(-1+I*10^-25)).n(), int(real(gamma(-1+I*10^-25))), CC(gamma(-1+I*10^-25))))
T('(gamma(1/3)*gamma(2/3)-2*pi/sqrt(3)).n(100)', lambda: ((gamma(1/3)*gamma(2/3)-2*pi/sqrt(3)).n(100)))
T('RIF(zeta(3)), RIF(real(gamma(1+I)))', lambda: (RIF(zeta(3)), RIF(real(gamma(1+I)))))

# powers of a number between -1 and 1, which can be 0 or negative
T('assume(a>-1, a<0) ;; limit(a^x,x=-oo)', lambda: (limit(a^x,x=-oo)), (a>-1,), (a<0,))
T('assume(a>-1, a<0) ;; limit(a^x+3,x=-oo), limit(-a^x,x=-oo)', lambda: (limit(a^x+3,x=-oo), limit(-a^x,x=-oo)), (a>-1,), (a<0,))
T('assume(a>0, a<1) ;; limit((-a)^x,x=-oo)', lambda: (limit((-a)^x,x=-oo)), (a>0,), (a<1,))
T('assume(a>-1, a<0) ;; limit(a^x,x=oo), limit(-a^x,x=oo)', lambda: (limit(a^x,x=oo), limit(-a^x,x=oo)), (a>-1,), (a<0,))
T('assume(abs(a)>1) ;; limit(a^x,x=oo)', lambda: (limit(a^x,x=oo)), (abs(a)>1,))
T('assume(abs(a)>1, a>0) ;; limit(a^x,x=oo), limit(a^x,x=-oo), limit((1/a)^x,x=oo)', lambda: (limit(a^x,x=oo), limit(a^x,x=-oo), limit((1/a)^x,x=oo)), (abs(a)>1,), (a>0,))

# every solution, or the equation as it is
T('solve(x*(exp(x)-2)*sqrt(x-1)==0,x)', lambda: (solve(x*(exp(x)-2)*sqrt(x-1)==0,x)))
T("[str(s).replace(str(s.variables()[-1]),'z') if len(s.variables())>1 else str(s) for s in solve((x+3)*(cos(x)-1)*(exp(I*x)-1)==0,x)]", lambda: ([str(s).replace(str(s.variables()[-1]),'z') if len(s.variables())>1 else str(s) for s in solve((x+3)*(cos(x)-1)*(exp(I*x)-1)==0,x)]))
T('len(solve(x*(exp(x)-2)*(cos(x)-x)==0,x,explicit_solutions=True))', lambda: (len(solve(x*(exp(x)-2)*(cos(x)-x)==0,x,explicit_solutions=True))))

# a real base with abs(a) > 1 in a power that goes to 0
T("assume(a, 'real', abs(a)>1) ;; limit(a^(-x),x=oo), limit(a^x,x=-oo)", lambda: (limit(a^(-x),x=oo), limit(a^x,x=-oo)), (a, 'real'), (abs(a)>1,))
T('assume(abs(a)>1, a<0) ;; limit(a^(-x),x=oo)', lambda: (limit(a^(-x),x=oo)), (abs(a)>1,), (a<0,))

# a callable expression whose value is 0 keeps its arguments
zero(x) = 0
one(x) = 1
square(y) = y^2
T('(sin(zero,hold=True)+square).arguments(), (sin(zero,hold=True)+square)(2,3), (sin(zero,hold=True)+square).gradient()(2,3)', lambda: ((sin(zero,hold=True)+square).arguments(), (sin(zero,hold=True)+square)(2,3), (sin(zero,hold=True)+square).gradient()(2,3)))
T('(log(one,hold=True)+square).arguments(), (log(one,hold=True)+square)(2,3), (log(one,hold=True)+square).gradient()(2,3)', lambda: ((log(one,hold=True)+square).arguments(), (log(one,hold=True)+square)(2,3), (log(one,hold=True)+square).gradient()(2,3)))
T('(erf(zero)+square).arguments(), (erf(zero)+square)(2,3), (erf(zero)+square).gradient()(2,3)', lambda: ((erf(zero)+square).arguments(), (erf(zero)+square)(2,3), (erf(zero)+square).gradient()(2,3)))
T('(arctan2(zero,one)+square).arguments(), (arctan2(zero,one)+square)(2,3), (arctan2(zero,one)+square).gradient()(2,3)', lambda: ((arctan2(zero,one)+square).arguments(), (arctan2(zero,one)+square)(2,3), (arctan2(zero,one)+square).gradient()(2,3)))
T('(polylog(2,zero)+square).arguments(), (polylog(2,zero)+square)(2,3), (polylog(2,zero)+square).gradient()(2,3)', lambda: ((polylog(2,zero)+square).arguments(), (polylog(2,zero)+square)(2,3), (polylog(2,zero)+square).gradient()(2,3)))
T('sin(zero,hold=True), erf(zero,hold=True).unhold(), (sin(zero,hold=True)+square).unhold().arguments()', lambda: (sin(zero,hold=True), erf(zero,hold=True).unhold(), (sin(zero,hold=True)+square).unhold().arguments()))

# the bound of zeta's derivative beside its pole
T('zeta(1+1/10^25).n(60), zeta(1-1/10^25).n(80)', lambda: (zeta(1+1/10^25).n(60), zeta(1-1/10^25).n(80)))
