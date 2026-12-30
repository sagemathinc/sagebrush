# Sage mode: coefficients of numbers, numbers as keys of a substitution, parts of constants to any precision, quotients in lowest terms.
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


# the coefficient of an expression with a number in it is 0
T('(2*x+1).coefficient(2*x)', lambda: ((2*x+1).coefficient(2*x)))
T('(2*x+1).coefficient(x), (2*x*y+1).coefficient(2*y), (2*x+1).coefficient(-x), (3*x^2+x).coefficient(3*x^2)', lambda: ((2*x+1).coefficient(x), (2*x*y+1).coefficient(2*y), (2*x+1).coefficient(-x), (3*x^2+x).coefficient(3*x^2)))
T('(2*x+1).coefficient(2*x,1), (2*x+1).coefficient(x*y), (x*y+1).coefficient(x*y), (2*x*y).coefficient(x*y)', lambda: ((2*x+1).coefficient(2*x,1), (2*x+1).coefficient(x*y), (x*y+1).coefficient(x*y), (2*x*y).coefficient(x*y)))
T('(sin(x)*2+1).coefficient(2*sin(x)), (x/2+1).coefficient(x/2), (I*x+1).coefficient(I*x)', lambda: ((sin(x)*2+1).coefficient(2*sin(x)), (x/2+1).coefficient(x/2), (I*x+1).coefficient(I*x)))
T('(x+1).coefficient(1), (2*x+2).coefficient(2), (x+2).coefficient(0)', lambda: ((x+1).coefficient(1), (2*x+2).coefficient(2), (x+2).coefficient(0)))
T('(2*x).coefficient(2*x), (x/2).coefficient(x/2), (2*x*y).coefficient(2*x*y), (2*x*y).coefficient(2*x)', lambda: ((2*x).coefficient(2*x), (x/2).coefficient(x/2), (2*x*y).coefficient(2*x*y), (2*x*y).coefficient(2*x)))
T('SR(2).coefficient(2), SR(1).coefficient(1), (x+1).coefficient(1,1), (2*x).coefficient(2), (3*x+3*y).coefficient(3)', lambda: (SR(2).coefficient(2), SR(1).coefficient(1), (x+1).coefficient(1,1), (2*x).coefficient(2), (3*x+3*y).coefficient(3)))
T('(I*x).coefficient(I), (I*x).coefficient(I*x), (pi*x+1).coefficient(pi), (sqrt(2)*x+1).coefficient(sqrt(2)), (sqrt(2)*x).coefficient(sqrt(2)*x)', lambda: ((I*x).coefficient(I), (I*x).coefficient(I*x), (pi*x+1).coefficient(pi), (sqrt(2)*x+1).coefficient(sqrt(2)), (sqrt(2)*x).coefficient(sqrt(2)*x)))
T('(3*x^2*y+y).coefficient(3*x^2), (3*x^2).coefficient(3*x^2), (x*y+x).coefficient(1*x)', lambda: ((3*x^2*y+y).coefficient(3*x^2), (3*x^2).coefficient(3*x^2), (x*y+x).coefficient(1*x)))

# numbers as keys: arguments, exponents and coefficients of a sum
T('(x+1).subs({x:1,1:2})', lambda: ((x+1).subs({x:1,1:2})))
T('(x+1).subs({1:2}), (x+2).subs({2:3}), (2*x).subs({2:3}), (x^2).subs({2:3}), (x+1).subs({x:1})', lambda: ((x+1).subs({1:2}), (x+2).subs({2:3}), (2*x).subs({2:3}), (x^2).subs({2:3}), (x+1).subs({x:1})))
T('(x+1).subs({1:2,x:1}), (x+1).subs({x:1,1:2})', lambda: ((x+1).subs({1:2,x:1}), (x+1).subs({x:1,1:2})))
T('(x+1/2).subs({1/2:5}), (x+1/2).subs({x:1/2}), (x+1/2).subs({x:1/2,1/2:5}), (x+1/2).subs({x:1,1/2:5})', lambda: ((x+1/2).subs({1/2:5}), (x+1/2).subs({x:1/2}), (x+1/2).subs({x:1/2,1/2:5}), (x+1/2).subs({x:1,1/2:5})))
T('(x+2).subs({2:5}), (x+3).subs({3:5}), (x-1).subs({-1:5}), (x+I).subs({I:5}), (x+1.5).subs({1.5:5}), (x+3/2).subs({3/2:7})', lambda: ((x+2).subs({2:5}), (x+3).subs({3:5}), (x-1).subs({-1:5}), (x+I).subs({I:5}), (x+1.5).subs({1.5:5}), (x+3/2).subs({3/2:7})))
T('(3*x).subs({3:5}), (3/2*x).subs({3/2:5}), (I*x).subs({I:5}), (-x).subs({-1:5}), (x/2).subs({1/2:5}), (1.5*x).subs({1.5:5})', lambda: ((3*x).subs({3:5}), (3/2*x).subs({3/2:5}), (I*x).subs({I:5}), (-x).subs({-1:5}), (x/2).subs({1/2:5}), (1.5*x).subs({1.5:5})))
T('(x*y*3+2).subs({2:5}), (x*y*3+2).subs({3:5}), (x+y+7).subs({7:5})', lambda: ((x*y*3+2).subs({2:5}), (x*y*3+2).subs({3:5}), (x+y+7).subs({7:5})))
T('(sin(x)+1).subs({1:2}), sin(x+1).subs({1:2}), sin(SR(1)).subs({1:2}), (x^3+3*x).subs({3:4})', lambda: ((sin(x)+1).subs({1:2}), sin(x+1).subs({1:2}), sin(SR(1)).subs({1:2}), (x^3+3*x).subs({3:4})))
T('(2*x+2).subs({2:3}), (2*(x+2)^2).subs({2:3}), (x/y).subs({-1:3}), (1/x).subs({-1:2}), sqrt(x).subs({1/2:3})', lambda: ((2*x+2).subs({2:3}), (2*(x+2)^2).subs({2:3}), (x/y).subs({-1:3}), (1/x).subs({-1:2}), sqrt(x).subs({1/2:3})))
T('SR(1).subs({1:2}), (x+pi).subs({pi:3}), (pi*x).subs({pi:3}), (x+sqrt(2)).subs({2:3})', lambda: (SR(1).subs({1:2}), (x+pi).subs({pi:3}), (pi*x).subs({pi:3}), (x+sqrt(2)).subs({2:3})))
T('(x^2+1).subs({1:3,x:2}), (x+y+2).subs({x:1,2:7}), (x+y+2).subs({2:7})', lambda: ((x^2+1).subs({1:3,x:2}), (x+y+2).subs({x:1,2:7}), (x+y+2).subs({2:7})))
T('(x+1).subs(SR(1)==2), (x*2).subs(SR(2)==5)', lambda: ((x+1).subs(SR(1)==2), (x*2).subs(SR(2)==5)))
T('(3*x*y).subs({3:5}), sin(3*x).subs({3:5}), (3*x+1).subs({3:5}), (3*x+y).subs({3:5}), (3*x+3).subs({3:5}), (3*x+4).subs({4:5})', lambda: ((3*x*y).subs({3:5}), sin(3*x).subs({3:5}), (3*x+1).subs({3:5}), (3*x+y).subs({3:5}), (3*x+3).subs({3:5}), (3*x+4).subs({4:5})))
T('(3*x)^2, ((3*x+1)^2).subs({3:5}), (3*x*sin(y)).subs({3:5}), (3*x*(y+1)).subs({3:5}), exp(3*x).subs({3:5})', lambda: ((3*x)^2, ((3*x+1)^2).subs({3:5}), (3*x*sin(y)).subs({3:5}), (3*x*(y+1)).subs({3:5}), exp(3*x).subs({3:5})))
T('(3*x+4).subs({3:5,4:6}), (3*x+4).subs({x:y,4:6}), (3*x+4).subs({y:1,4:6}), (3*x).subs({x:y,3:6}), (3*x).subs({x:2,3:6}), (3*x).subs({x:2,6:7})', lambda: ((3*x+4).subs({3:5,4:6}), (3*x+4).subs({x:y,4:6}), (3*x+4).subs({y:1,4:6}), (3*x).subs({x:y,3:6}), (3*x).subs({x:2,3:6}), (3*x).subs({x:2,6:7})))
T('(x^-2).subs({-2:3}), (y*x^-2).subs({-2:3}), (x^-1).subs({-1:3}), (x^(1/2)).subs({1/2:3}), (y*sqrt(x)).subs({1/2:3}), (x^2*y).subs({2:3}), (x^2*y^2).subs({2:3})', lambda: ((x^-2).subs({-2:3}), (y*x^-2).subs({-2:3}), (x^-1).subs({-1:3}), (x^(1/2)).subs({1/2:3}), (y*sqrt(x)).subs({1/2:3}), (x^2*y).subs({2:3}), (x^2*y^2).subs({2:3})))
T('(-x+y).subs({-1:3}), (x-y).subs({-1:3}), (x+y).subs({1:3}), (x*y).subs({1:3}), (2*x-2).subs({-2:3}), (2*x-2).subs({2:3})', lambda: ((-x+y).subs({-1:3}), (x-y).subs({-1:3}), (x+y).subs({1:3}), (x*y).subs({1:3}), (2*x-2).subs({-2:3}), (2*x-2).subs({2:3})))
T('SR(3).subs({3:5}), SR(0).subs({0:5}), SR(3/2).subs({3/2:5}), SR(I).subs({I:5}), SR(-1).subs({-1:4}), x.subs({0:5}), (x+1).subs({0:5})', lambda: (SR(3).subs({3:5}), SR(0).subs({0:5}), SR(3/2).subs({3/2:5}), SR(I).subs({I:5}), SR(-1).subs({-1:4}), x.subs({0:5}), (x+1).subs({0:5})))
T('sin(SR(3)).subs({3:5}), sin(x+3).subs({3:5}), sin(x+3).subs({x:y,3:5}), sqrt(SR(3)).subs({3:5}), (x*sqrt(3)).subs({3:5}), (x+sqrt(3)).subs({3:5}), (x+sqrt(3)+3).subs({3:5})', lambda: (sin(SR(3)).subs({3:5}), sin(x+3).subs({3:5}), sin(x+3).subs({x:y,3:5}), sqrt(SR(3)).subs({3:5}), (x*sqrt(3)).subs({3:5}), (x+sqrt(3)).subs({3:5}), (x+sqrt(3)+3).subs({3:5})))
T('(I*x+1).subs({I:5}), (2*I*x+1).subs({2*I:5}), (I*x*y).subs({I:5}), exp(I*x).subs({I:2}), (x+I*y).subs({I:1})', lambda: ((I*x+1).subs({I:5}), (2*I*x+1).subs({2*I:5}), (I*x*y).subs({I:5}), exp(I*x).subs({I:2}), (x+I*y).subs({I:1})))
T('(3*x+4).subs({3:0}), (3*x+4+y).subs({3:0}), (x+4).subs({x:0,4:6}), (3*x==4).subs({4:5}), (3*x==4).subs({3:5}), (x==4).subs({4:5})', lambda: ((3*x+4).subs({3:0}), (3*x+4+y).subs({3:0}), (x+4).subs({x:0,4:6}), (3*x==4).subs({4:5}), (3*x==4).subs({3:5}), (x==4).subs({4:5})))
T('(x/3+1).subs({3:5}), (x/3+1).subs({1/3:5}), (2*x/3+1).subs({2/3:5}), (x*(y+3)).subs({3:5}), (x*(y+3)).subs({y:1,3:5}), ((y+3)^2).subs({y:x,3:5})', lambda: ((x/3+1).subs({3:5}), (x/3+1).subs({1/3:5}), (2*x/3+1).subs({2/3:5}), (x*(y+3)).subs({3:5}), (x*(y+3)).subs({y:1,3:5}), ((y+3)^2).subs({y:x,3:5})))
T('(3.0*x+1).subs({3:5}), (3*x+1).subs({3.0:5}), (3.0*x+1).subs({3.0:5}), (x+3.0).subs({x:y,3:5})', lambda: ((3.0*x+1).subs({3:5}), (3*x+1).subs({3.0:5}), (3.0*x+1).subs({3.0:5}), (x+3.0).subs({x:y,3:5})))
T('(0.5*x+1).subs({1/2:5}), (x/2+1).subs({0.5:5}), (x^0.5).subs({1/2:3}), sqrt(x).subs({0.5:3})', lambda: ((0.5*x+1).subs({1/2:5}), (x/2+1).subs({0.5:5}), (x^0.5).subs({1/2:3}), sqrt(x).subs({0.5:3})))
T('(1.0*x+y).subs({1.0:5}), (x+1.0).subs({1:5,x:y}), (x+1).subs({1.0:5,x:y}), (x^1.0).subs({1.0:3})', lambda: ((1.0*x+y).subs({1.0:5}), (x+1.0).subs({1:5,x:y}), (x+1).subs({1.0:5,x:y}), (x^1.0).subs({1.0:3})))
T('(x+0.1).subs({1/10:5,x:y}), (0.1*x+y).subs({1/10:5}), (x/10+y).subs({0.1:5})', lambda: ((x+0.1).subs({1/10:5,x:y}), (0.1*x+y).subs({1/10:5}), (x/10+y).subs({0.1:5})))
T('sin(2.0*x).subs({2:3}), sin(2*x).subs({2.0:3}), sin(x+3.0).subs({x:y,3:5})', lambda: (sin(2.0*x).subs({2:3}), sin(2*x).subs({2.0:3}), sin(x+3.0).subs({x:y,3:5})))
T('(3*x+1).subs({3.0:5.0}), (3*x+1).subs({RDF(3):5}), (3.0*x+1).subs({RDF(3):5})', lambda: ((3*x+1).subs({3.0:5.0}), (3*x+1).subs({RDF(3):5}), (3.0*x+1).subs({RDF(3):5})))
T('(2.0*x^2+3).subs({2:7}), (2*x^2.0+3).subs({2:7})', lambda: ((2.0*x^2+3).subs({2:7}), (2*x^2.0+3).subs({2:7})))
T('((3*x+4).subs({3:5,x:2}))', lambda: (((3*x+4).subs({3:5,x:2}))))

# digits of parts of constants
T('2*real(gamma(1+I)), (2*real(gamma(1+I))).n(150)', lambda: (2*real(gamma(1+I)), (2*real(gamma(1+I))).n(150)))
T('(real(gamma(1+I))+real(gamma(1+I))).n(150)', lambda: ((real(gamma(1+I))+real(gamma(1+I))).n(150)))
T('(real(gamma(1+I))^2+pi).n(150)', lambda: ((real(gamma(1+I))^2+pi).n(150)))
T('real(gamma(1+I))+x, (real(gamma(1+I))+x).subs(x=1).n(100)', lambda: (real(gamma(1+I))+x, (real(gamma(1+I))+x).subs(x=1).n(100)))
T('sin(real(gamma(1+I))).n(100)', lambda: (sin(real(gamma(1+I))).n(100)))
T('real(gamma(1/3+I)).n(200)', lambda: (real(gamma(1/3+I)).n(200)))
T('RealField(100)(imag(gamma(1+I)))', lambda: (RealField(100)(imag(gamma(1+I)))))
T('zeta(3).real_part(), gamma(1+I).real_part(), zeta(3).imag_part()', lambda: (zeta(3).real_part(), gamma(1+I).real_part(), zeta(3).imag_part()))
T('real(gamma(1+I)), imag(gamma(1+I))', lambda: (real(gamma(1+I)), imag(gamma(1+I))))
T('floor(100*real(gamma(1+I)))', lambda: (floor(100*real(gamma(1+I)))))
T('float(real(gamma(1+I))), CC(imag(gamma(1+I)))', lambda: (float(real(gamma(1+I))), CC(imag(gamma(1+I)))))
T('real(I*gamma(1+I)), imag(I*gamma(1+I)), real((2+3*I)*gamma(1+I)), imag(real(gamma(1+I))+I*imag(gamma(1+I))), real(I*imag(gamma(1+I))), real(pi*gamma(1+I))', lambda: (real(I*gamma(1+I)), imag(I*gamma(1+I)), real((2+3*I)*gamma(1+I)), imag(real(gamma(1+I))+I*imag(gamma(1+I))), real(I*imag(gamma(1+I))), real(pi*gamma(1+I))))
T("complex(imag(gamma(1+I))), RDF(real(gamma(1+I))), CDF(real(gamma(1+I))), '%.3f' % real(gamma(1+I))", lambda: (complex(imag(gamma(1+I))), RDF(real(gamma(1+I))), CDF(real(gamma(1+I))), '%.3f' % real(gamma(1+I))))
T('find_root(x-real(gamma(1+I)),0,1), find_root(cos(x)-real(gamma(1+I)),0,2)', lambda: (find_root(x-real(gamma(1+I)),0,1), find_root(cos(x)-real(gamma(1+I)),0,2)))
T("desolve_rk4(real(gamma(1+I))*x,var('y'),ics=[0,1],end_points=1,step=0.5)[-1]", lambda: (desolve_rk4(real(gamma(1+I))*x,var('y'),ics=[0,1],end_points=1,step=0.5)[-1]))
T("plot(real(gamma(1+I))*x,(x,0,1)).xmax(), plot(x,(x,imag(gamma(1+I)),real(gamma(1+I)))).xmin(), point((real(gamma(1+I)),1)).get_minmax_data()['xmin']", lambda: (plot(real(gamma(1+I))*x,(x,0,1)).xmax(), plot(x,(x,imag(gamma(1+I)),real(gamma(1+I)))).xmin(), point((real(gamma(1+I)),1)).get_minmax_data()['xmin']))
T('integrate(real(gamma(1+I))*x,x,0,1).n(), (real(gamma(1+I))*x+1)(x=2).n(), srange(0,real(gamma(1+I)),0.1)[-1]', lambda: (integrate(real(gamma(1+I))*x,x,0,1).n(), (real(gamma(1+I))*x+1)(x=2).n(), srange(0,real(gamma(1+I)),0.1)[-1]))

# no common factor in the numbers of numerator and denominator, and opposite differences with decimals
T('((x-0.5)/(0.5-x)).numerator_denominator(), ((x-1.5)/(3.0-2*x)).numerator_denominator()', lambda: (((x-0.5)/(0.5-x)).numerator_denominator(), ((x-1.5)/(3.0-2*x)).numerator_denominator()))
T('(-(1/2*x + 1/4)*(1/2*x - 1)/((x + y)*(1/4*x + y))).numerator_denominator()', lambda: ((-(1/2*x + 1/4)*(1/2*x - 1)/((x + y)*(1/4*x + y))).numerator_denominator()))
T('(-(2*x + 3/2)*(2*x - 1)/((x + y)*(1/3*y - 1/2))).numerator_denominator()', lambda: ((-(2*x + 3/2)*(2*x - 1)/((x + y)*(1/3*y - 1/2))).numerator_denominator()))
T('((4*x + 8/3*y)*(1/4*y + 1)/((1/2*x - 2*y)*(y - 1))).numerator_denominator()', lambda: (((4*x + 8/3*y)*(1/4*y + 1)/((1/2*x - 2*y)*(y - 1))).numerator_denominator()))
T('((3/4*x - 2/3*y)*(8/3*y + 6)/((4/3*x + 1/3*y)*(4/3*x + 4))).numerator_denominator()', lambda: (((3/4*x - 2/3*y)*(8/3*y + 6)/((4/3*x + 1/3*y)*(4/3*x + 4))).numerator_denominator()))
T('((2*x+2)*(y+1)/(4*(x+3))).numerator_denominator(), ((2*x+2)^2*(y+1)/(4*(x+3))).numerator_denominator(), ((2*x+2)^2*(y+1)/(2*(x+3))).numerator_denominator()', lambda: (((2*x+2)*(y+1)/(4*(x+3))).numerator_denominator(), ((2*x+2)^2*(y+1)/(4*(x+3))).numerator_denominator(), ((2*x+2)^2*(y+1)/(2*(x+3))).numerator_denominator()))
T('((x-0.5)/(0.5-x)).numerator_denominator(), ((x-0.5)^2/(0.5-x)).numerator_denominator(), ((x-0.5)/(0.5-x)^2).numerator_denominator()', lambda: (((x-0.5)/(0.5-x)).numerator_denominator(), ((x-0.5)^2/(0.5-x)).numerator_denominator(), ((x-0.5)/(0.5-x)^2).numerator_denominator()))
T('((x-0.5)^3/(0.5-x)^2).numerator_denominator(), ((x-0.5)*(x+1)/(0.5-x)).numerator_denominator(), (y*(x-0.5)/(0.5-x)).numerator_denominator()', lambda: (((x-0.5)^3/(0.5-x)^2).numerator_denominator(), ((x-0.5)*(x+1)/(0.5-x)).numerator_denominator(), (y*(x-0.5)/(0.5-x)).numerator_denominator()))
T('((x-0.5)/(0.5-x)).simplify_rational(), ((x-0.5)/(0.5-x)).factor(), ((x-0.5)/(0.5-x)).simplify_full()', lambda: (((x-0.5)/(0.5-x)).simplify_rational(), ((x-0.5)/(0.5-x)).factor(), ((x-0.5)/(0.5-x)).simplify_full()))
T('((x-0.5*y)/(0.5*y-x)).numerator_denominator(), (x/(0.5-x)-0.5/(0.5-x)).numerator_denominator()', lambda: (((x-0.5*y)/(0.5*y-x)).numerator_denominator(), (x/(0.5-x)-0.5/(0.5-x)).numerator_denominator()))

# a decimal in SR is no element of a field of fractions over ZZ
T("0.1 in ZZ['t'].fraction_field(), SR(0.1) in ZZ['t'].fraction_field(), SR(0.5) in ZZ['t'].fraction_field(), SR(1/2) in ZZ['t'].fraction_field()", lambda: (0.1 in ZZ['t'].fraction_field(), SR(0.1) in ZZ['t'].fraction_field(), SR(0.5) in ZZ['t'].fraction_field(), SR(1/2) in ZZ['t'].fraction_field()))

# functions of algebraic numbers that were left as they are, or refused
T('arctan2(QQbar(2).sqrt(),2), arccot(AA(3).sqrt()/2).n()', lambda: (arctan2(QQbar(2).sqrt(),2), arccot(AA(3).sqrt()/2).n()))
T('bool(gamma(AA(2).sqrt())<gamma(-AA(2).sqrt())), bool(arccsc(AA(2).sqrt())>0)', lambda: (bool(gamma(AA(2).sqrt())<gamma(-AA(2).sqrt())), bool(arccsc(AA(2).sqrt())>0)))

# the same rules inside a callable expression, whose arguments stay
f(x) = a*x
g(x) = x + 2*pi
T('sin(g), sin(g)(3), sin(g).diff(x)', lambda: (sin(g), sin(g)(3), sin(g).diff(x)))
T('tan(arctan(f)), tan(arctan(f))(3), cosh(arccosh(f)), cos(f+pi)', lambda: (tan(arctan(f)), tan(arctan(f))(3), cosh(arccosh(f)), cos(f+pi)))

# both prec and digits: prec counts
T('arctan2(AA(2).sqrt(),2).n(100,digits=5), real(gamma(1+I)).n(100,digits=5)', lambda: (arctan2(AA(2).sqrt(),2).n(100,digits=5), real(gamma(1+I)).n(100,digits=5)))

# the review: products of factors, limits of powers, precision, substitution and hold
T('solve(x*(exp(x)-2)*sqrt(x-1)==0,x,explicit_solutions=True)', lambda: (solve(x*(exp(x)-2)*sqrt(x-1)==0,x,explicit_solutions=True)))
T('solve(x*(exp(x)-1)/(x-2*pi*I)==0,x,explicit_solutions=True)', lambda: (solve(x*(exp(x)-1)/(x-2*pi*I)==0,x,explicit_solutions=True)))
T('sorted(map(str,solve((x-1)*(exp(1/x)-2)==0,x,explicit_solutions=True)))', lambda: (sorted(map(str,solve((x-1)*(exp(1/x)-2)==0,x,explicit_solutions=True)))))
T('assume(abs(a)<1) ;; limit(a^x,x=-oo)', lambda: (limit(a^x,x=-oo)), (abs(a)<1,))
T('assume(abs(a)<1) ;; limit(a^x,x=oo)', lambda: (limit(a^x,x=oo)), (abs(a)<1,))
T('assume(abs(a)<1) ;; limit(a^(-x),x=oo), limit((-a)^x,x=-oo)', lambda: (limit(a^(-x),x=oo), limit((-a)^x,x=-oo)), (abs(a)<1,))
T('assume(abs(a)<1) ;; limit(a^(2*x),x=-oo)', lambda: (limit(a^(2*x),x=-oo)), (abs(a)<1,))
T('assume(abs(a)<1) ;; limit(a^x+3,x=-oo)', lambda: (limit(a^x+3,x=-oo)), (abs(a)<1,))
T('assume(abs(a)<1) ;; limit(abs(a)^x,x=-oo)', lambda: (limit(abs(a)^x,x=-oo)), (abs(a)<1,))
T('assume(abs(a)<1, abs(b)<1) ;; limit(a^x+b^x,x=-oo)', lambda: (limit(a^x+b^x,x=-oo)), (abs(a)<1,), (abs(b)<1,))
T('assume(a<1) ;; limit(a^x,x=oo)', lambda: (limit(a^x,x=oo)), (a<1,))
T('assume(a>1) ;; limit(a^x,x=oo), limit(a^(-x),x=oo), limit(a^x,x=-oo), limit(a^(-x),x=-oo)', lambda: (limit(a^x,x=oo), limit(a^(-x),x=oo), limit(a^x,x=-oo), limit(a^(-x),x=-oo)), (a>1,))
T('assume(a>0, a<1) ;; limit(a^x,x=oo), limit(a^(-x),x=oo), limit(a^x,x=-oo), limit(a^(-x),x=-oo)', lambda: (limit(a^x,x=oo), limit(a^(-x),x=oo), limit(a^x,x=-oo), limit(a^(-x),x=-oo)), (a>0,), (a<1,))
T('assume(a>1) ;; limit((1/a)^x,x=oo), limit((1/a)^x,x=-oo)', lambda: (limit((1/a)^x,x=oo), limit((1/a)^x,x=-oo)), (a>1,))
T('assume(a>1, b<0) ;; limit(b*a^x+3,x=oo)', lambda: (limit(b*a^x+3,x=oo)), (a>1,), (b<0,))
T('assume(a<-1) ;; limit((-a)^x,x=oo)', lambda: (limit((-a)^x,x=oo)), (a<-1,))
T('RIF(zeta(2+3*I))', lambda: (RIF(zeta(2+3*I))))
T('RIF(zeta(1/2+I))', lambda: (RIF(zeta(1/2+I))))
T('(10^36*(arctan(AA(3).sqrt())-pi/3)).n(100), arctan(AA(3).sqrt()).n(100), arcsin(QQbar(2).sqrt()).n()', lambda: ((10^36*(arctan(AA(3).sqrt())-pi/3)).n(100), arctan(AA(3).sqrt()).n(100), arcsin(QQbar(2).sqrt()).n()))
T('zeta(AA(2).sqrt()).n(100), zeta(AA(2).sqrt()).n(), erf(AA(2).sqrt()).n(), arcsec(AA(3).sqrt()).n(100)', lambda: (zeta(AA(2).sqrt()).n(100), zeta(AA(2).sqrt()).n(), erf(AA(2).sqrt()).n(), arcsec(AA(3).sqrt()).n(100)))
T('RealField(120)((10^250*(zeta(3)-zeta(3+10^-250))).n(1500))', lambda: (RealField(120)((10^250*(zeta(3)-zeta(3+10^-250))).n(1500))))
T('RealField(100)(gamma(zeta(3)-zeta(3+10^-30)).n(300))', lambda: (RealField(100)(gamma(zeta(3)-zeta(3+10^-30)).n(300))))
T('RealField(100)(gamma(-1+10^-400).n(1800)), RealField(100)(zeta(1+10^-400).n(1800))', lambda: (RealField(100)(gamma(-1+10^-400).n(1800)), RealField(100)(zeta(1+10^-400).n(1800))))
T('(gamma(I)+gamma(-I)).n(100), (zeta(1/2+14*I)-zeta(1/2-14*I)).n(100), (gamma(1/3+I)*gamma(1/3-I)).n(100)', lambda: ((gamma(I)+gamma(-I)).n(100), (zeta(1/2+14*I)-zeta(1/2-14*I)).n(100), (gamma(1/3+I)*gamma(1/3-I)).n(100)))
T('sin(arccot(x)).subs(x=0), cos(arccot(x)).subs(x=0), csc(arccot(x)).subs(x=0)', lambda: (sin(arccot(x)).subs(x=0), cos(arccot(x)).subs(x=0), csc(arccot(x)).subs(x=0)))
T('sin(arccot(y*(x-1))).subs(x=1), tan(arccot(x)), cot(arccot(x))', lambda: (sin(arccot(y*(x-1))).subs(x=1), tan(arccot(x)), cot(arccot(x))))
T('sin(x+2).subs({x:3,sin(x+2):9,2:5}), (2*x+1).subs({x:y,2*x:9,2:5}), sin(x+2).subs({sin(x+2):9,2:5})', lambda: (sin(x+2).subs({x:3,sin(x+2):9,2:5}), (2*x+1).subs({x:y,2*x:9,2:5}), sin(x+2).subs({sin(x+2):9,2:5})))
T('(2*x*y+3*x).subs({x*y:5,3:7}), (2*x*y+3*x).subs({2*x*y:5,3:7}), (2*x*y+3*x).subs({2:5,3:7})', lambda: ((2*x*y+3*x).subs({x*y:5,3:7}), (2*x*y+3*x).subs({2*x*y:5,3:7}), (2*x*y+3*x).subs({2:5,3:7})))
T('(2*x+3).subs({2*x+3:9,2:5}), (2*x*y).subs({x:3,2*x*y:9,2:5}), (-x*y+y).subs({x*y:3,7:5})', lambda: ((2*x+3).subs({2*x+3:9,2:5}), (2*x*y).subs({x:3,2*x*y:9,2:5}), (-x*y+y).subs({x*y:3,7:5})))
T('sin(10^400).subs({10^400:2}), (10^400*x).subs({10^400:2,x:1}), sin(3*x).subs({2.0:3,x:1})', lambda: (sin(10^400).subs({10^400:2}), (10^400*x).subs({10^400:2,x:1}), sin(3*x).subs({2.0:3,x:1})))
T('(x+1+y^2).subs({x:1,1:2,y^2:5}), (x+1.0).subs({1:5,x:y})', lambda: ((x+1+y^2).subs({x:1,1:2,y^2:5}), (x+1.0).subs({1:5,x:y})))
T("SR(RDF(0.5)) in ZZ['t'].fraction_field(), SR(RealField(100)(1/2)) in ZZ['t'].fraction_field(), SR(3) in ZZ['t'].fraction_field()", lambda: (SR(RDF(0.5)) in ZZ['t'].fraction_field(), SR(RealField(100)(1/2)) in ZZ['t'].fraction_field(), SR(3) in ZZ['t'].fraction_field()))
T('QQ(SR(1e-20)) == QQ(1e-20), QQ(SR(3.3e-300)) == QQ(3.3e-300), QQ(SR(RDF(1e-20))) == QQ(RDF(1e-20)), QQ(SR(1e-20))', lambda: (QQ(SR(1e-20)) == QQ(1e-20), QQ(SR(3.3e-300)) == QQ(3.3e-300), QQ(SR(RDF(1e-20))) == QQ(RDF(1e-20)), QQ(SR(1e-20))))
T('log(1,hold=True), gamma(3,hold=True), log(1,hold=True).unhold(), gamma(3,hold=True).unhold()', lambda: (log(1,hold=True), gamma(3,hold=True), log(1,hold=True).unhold(), gamma(3,hold=True).unhold()))
T('sin(arcsin(x),hold=True), sin(arcsin(x),hold=True).unhold(), sin(arcsin(x),hold=True).simplify()', lambda: (sin(arcsin(x),hold=True), sin(arcsin(x),hold=True).unhold(), sin(arcsin(x),hold=True).simplify()))
T('sin(0,hold=True)*2+x, (sin(0,hold=True)*2+x).unhold(), exp(0,hold=True), exp(0,hold=True).unhold(), exp(1,hold=True)', lambda: (sin(0,hold=True)*2+x, (sin(0,hold=True)*2+x).unhold(), exp(0,hold=True), exp(0,hold=True).unhold(), exp(1,hold=True)))
T('zeta(2,hold=True), zeta(2,hold=True).unhold(), sin(cos(0,hold=True)), arctan2(1,1,hold=True), log(1.0,hold=True)+1', lambda: (zeta(2,hold=True), zeta(2,hold=True).unhold(), sin(cos(0,hold=True)), arctan2(1,1,hold=True), log(1.0,hold=True)+1))
T('bool(gamma(3,hold=True)==2), log(1,hold=True).n(100), erf(0,hold=True).n(), sin(pi,hold=True).simplify()', lambda: (bool(gamma(3,hold=True)==2), log(1,hold=True).n(100), erf(0,hold=True).n(), sin(pi,hold=True).simplify()))
T('factorial(3,hold=True), factorial(3,hold=True).unhold(), log(e^x,hold=True), log(AA(1),hold=True)', lambda: (factorial(3,hold=True), factorial(3,hold=True).unhold(), log(e^x,hold=True), log(AA(1),hold=True)))

# a callable expression whose value is 0 keeps its arguments
zero(x) = 0
one(x) = 1
right(x) = pi/2
even(x) = -2
square(y) = y^2
T('(sin(zero)+square).arguments(), (sin(zero)+square)(2,3), (sin(zero)+square).gradient()(2,3)', lambda: ((sin(zero)+square).arguments(), (sin(zero)+square)(2,3), (sin(zero)+square).gradient()(2,3)))
T('(log(one)+square).arguments(), (log(one)+square)(2,3), (log(one)+square).gradient()(2,3)', lambda: ((log(one)+square).arguments(), (log(one)+square)(2,3), (log(one)+square).gradient()(2,3)))
T('(cos(right)+square).arguments(), (cos(right)+square)(2,3), (cos(right)+square).gradient()(2,3)', lambda: ((cos(right)+square).arguments(), (cos(right)+square)(2,3), (cos(right)+square).gradient()(2,3)))
T('(zeta(even)+square).arguments(), (zeta(even)+square)(2,3), (zeta(even)+square).gradient()(2,3)', lambda: ((zeta(even)+square).arguments(), (zeta(even)+square)(2,3), (zeta(even)+square).gradient()(2,3)))
T('(log_gamma(one)+square).arguments(), (log_gamma(one)+square)(2,3), (log_gamma(one)+square).gradient()(2,3)', lambda: ((log_gamma(one)+square).arguments(), (log_gamma(one)+square)(2,3), (log_gamma(one)+square).gradient()(2,3)))
T('sin(zero), log(one), cos(right), zeta(even), sin(sin(zero)), sin(zero).arguments(), bool(sin(zero))', lambda: (sin(zero), log(one), cos(right), zeta(even), sin(sin(zero)), sin(zero).arguments(), bool(sin(zero))))
T('(sin(zero)*square+cos(right)).arguments(), (sin(zero)-square)(2,3), (abs(log(one))+square)(2,3)', lambda: ((sin(zero)*square+cos(right)).arguments(), (sin(zero)-square)(2,3), (abs(log(one))+square)(2,3)))

# a base with abs(a) > 1 in a power that goes to 0
T('assume(abs(a)>1) ;; limit(a^(-x),x=oo), limit(a^x,x=-oo), limit((-a)^(-x),x=oo), limit(a^(-x)+3,x=oo), limit(x*a^(-x),x=oo)', lambda: (limit(a^(-x),x=oo), limit(a^x,x=-oo), limit((-a)^(-x),x=oo), limit(a^(-x)+3,x=oo), limit(x*a^(-x),x=oo)), (abs(a)>1,))
T('assume(a<-1) ;; limit(a^(-x),x=oo), limit(a^x,x=-oo), limit((2*a)^(-x),x=oo)', lambda: (limit(a^(-x),x=oo), limit(a^x,x=-oo), limit((2*a)^(-x),x=oo)), (a<-1,))
T('assume(abs(a)>=1) ;; limit(a^(-x),x=oo)', lambda: (limit(a^(-x),x=oo)), (abs(a)>=1,))
T('assume(abs(a)>1) ;; limit(a^(-x)*exp(x),x=oo)', lambda: (limit(a^(-x)*exp(x),x=oo)), (abs(a)>1,))

# log(e^c) with a c that isn't real, and an assumption about abs(a) in the place of another
T('log(exp(5*I)), log(exp(2+7*I))', lambda: (log(exp(5*I)), log(exp(2+7*I))))
T('[assume(abs(a)<1), bool(a<3), forget(abs(a)<1), assume(abs(a)<5), bool(a<3), bool(a<6)]', lambda: ([assume(abs(a)<1), bool(a<3), forget(abs(a)<1), assume(abs(a)<5), bool(a<3), bool(a<6)]))

# zeta far to the left
T('RealField(100)(zeta(-20000/3).n(300)), RealField(100)(zeta(-6001/3).n(200)), ComplexField(80)(zeta(-1001/3+I).n(200))', lambda: (RealField(100)(zeta(-20000/3).n(300)), RealField(100)(zeta(-6001/3).n(200)), ComplexField(80)(zeta(-1001/3+I).n(200))))

# numbers as keys beside a formal derivative, which keeps its indices, and an integral, which keeps its variable
f = function('f')
g = function('g')
T('f(x).diff(x).subs({x:2,3:4}), f(x,2).diff(x).subs({2:3}), f(x).diff(x).subs({3:4})', lambda: (f(x).diff(x).subs({x:2,3:4}), f(x,2).diff(x).subs({2:3}), f(x).diff(x).subs({3:4})))
T('f(x,y).diff(x,y,y).subs({x:3,y:5,7:8}), f(x,y,7).diff(x,y).subs({7:8}), f(g(x)).diff(x).subs({x:2,3:4})', lambda: (f(x,y).diff(x,y,y).subs({x:3,y:5,7:8}), f(x,y,7).diff(x,y).subs({7:8}), f(g(x)).diff(x).subs({x:2,3:4})))
T('integrate(sin(sin(x)),x,0,2).subs({x:5,2:3}), abs(integrate(sin(sin(x)),x,0,2).subs({2:3}).n()-1.77649660350838) < 1e-10', lambda: (integrate(sin(sin(x)),x,0,2).subs({x:5,2:3}), abs(integrate(sin(sin(x)),x,0,2).subs({2:3}).n()-1.77649660350838) < 1e-10))
T('integrate(sin(y*sin(x)),x,0,2).subs({y:4,2:3}), integrate(sin(y*sin(x)),x,0,2).subs({y:x,2:3})', lambda: (integrate(sin(y*sin(x)),x,0,2).subs({y:4,2:3}), integrate(sin(y*sin(x)),x,0,2).subs({y:x,2:3})))
x1 = var('x1')
T('integrate(sin(sin(x)),x,0,2).subs({x:5,x1:0,2:3}), integrate(sin(y*sin(x)),x,0,2).subs({y:x,sin(x1):0,2:3}), integrate(sin(x1*sin(x)),x,0,2).subs({x:5,x1:x,2:3})', lambda: (integrate(sin(sin(x)),x,0,2).subs({x:5,x1:0,2:3}), integrate(sin(y*sin(x)),x,0,2).subs({y:x,sin(x1):0,2:3}), integrate(sin(x1*sin(x)),x,0,2).subs({x:5,x1:x,2:3})))
