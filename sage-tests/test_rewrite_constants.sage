# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    p = var('p', domain='positive')
    for z in (p^I, exp(I), sqrt(-1), SR(CC(RR('NaN'),0)), SR(RR('NaN')),
              SR(CC(2,RR('NaN'))), SR(ComplexField(90)(RR('NaN'),0)),
              SR(ComplexField(90)(1,RR('NaN'))), SR(CDF(RDF('NaN'),0)),
              p^(1+I), p^(-2*I), (p^2)^I, exp(3*I), exp(-I), exp(I)+2,
              exp(I)+sqrt(2), exp(3)*I, 3^I, 5^(1/2+I), p^(2/3), p^(1/5),
              (p^2)^(1/2), cos(2*I), cosh(3*I), sin(3*I), SR(QQbar(I))):
        try:
            print(z.is_real())
        except Exception as err:
            print(type(err).__name__, str(err))
    for z in (exp(I), exp(-I), exp(2+I), log(I), log(-1), log(1+I),
              sqrt(-9), SR(AA(3)), SR(AA(2).sqrt()), SR(QQbar(2)), SR(QQbar(3/5)),
              SR(1/2), SR(-1), SR(2.25), SR(CC(1,0)), SR(CC(0,3)),
              SR(CDF(2,-1)), SR(oo), SR(-oo), sin(I), cos(I), tan(I)):
        try:
            print(z.is_positive(), z.is_integer(), conjugate(z), abs(z), sign(z))
        except Exception as err:
            print(type(err).__name__, str(err))
    x, r = var('x'), var('r', domain='real')
    for z in (gamma(1/3), gamma(2/3), gamma(1/5), e^1000, e^(-1000), 10^(-400)*pi, -gamma(1/3), -e^1000, SR(0),
              pi-pi, 1-sqrt(2), sqrt(5+2*sqrt(6))-sqrt(2)-sqrt(3), pi-4, -erf(1), I*sqrt(2)*pi, gamma(I), zeta(1+I),
              x, x^2, exp(x), x<3, p, p+1, -p, p*gamma(1/3), p*e^1000, r, r^2, r^2+1, exp(r)):
        print(z, z.is_positive())
    for z in (p^I, 3^I, 7^(-I), exp(5*I)):
        try:
            print(real(z), imag(z), conjugate(z))
        except Exception as err:
            print(type(err).__name__, str(err))
except Exception as err:
    print(type(err).__name__, str(err))
