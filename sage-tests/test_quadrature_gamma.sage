# Held integrals of quotients of gamma functions: past gamma(171.6) the
# numerator, the divisor or both are larger than any double. The integrand was
# 0 where only the divisor was. (Values beside mpmath's.)
x = var('x')


def close(f, a, b, value):
    v = integrate(f, x, a, b, hold=True).n()
    return bool(abs(v - value) <= 1e-9 * abs(value)) or v


print(1, close(gamma(x + 1/2)/gamma(x + 1)/(1 + x), 170.7, 171, 0.0001334586382154173))
print(2, close(gamma(x + 1/2)/gamma(x + 1)/(1 + x), 100, 200, 0.0580975098955726))
print(3, close(gamma(x + 1/2)/gamma(x + 1)/(1 + x), 0, oo, 2.376448558392782))
print(4, close(factorial(x)/(factorial(x) + gamma(x)), 170, 172, 1.988371962004881))
print(5, close(gamma(x)/(gamma(x + 1/3) + 1), 1, 400, 79.29630692450715))
print(6, close(gamma(x)/(1 + x^2*gamma(x)), 1, oo, 0.7896409017698602))
print(7, close(gamma(x - 1/2)^2/gamma(x)^2, 1, 1000, 8.142964350407234))
print(8, close(gamma(x + 1/2)/gamma(x + 1)*sin(x)^2, 0, 1000, 30.97538145759211))
print(9, close(gamma(x + 1)*sin(x)^2/(1 + (1 + x^2)*gamma(x + 1)), 0, 2000, 0.5389097010486459))
print(10, close(zeta(x)/gamma(x), 2, 300, 1.526271565336304))
print(11, close(x*gamma(x)/gamma(x + 1), 1, 300, 299))
print(12, close(1/gamma(x), 150, 180, 5.241779624286469e-262))

from _sage_quadrature import _wide_gamma
v = _wide_gamma(1000.0)
print(13, bool(abs(v.m/(factorial(999)/2^v.e) - 1) < 1e-15))

# where the digits of a gamma value are not enough: gamma(x + 10^-9)/gamma(x) - 1
# is small, and gamma(1 - x) at x = 178.5 is below the normal doubles
print(14, close(10^9*(gamma(x + 1/10^9)/gamma(x) - 1), 200, 201, 5.298317380586621))
print(15, close(10^12*(gamma(x + 1/10^12)/gamma(x) - 1), 200, 201, 5.298317366562076))
print(16, close(gamma(x)*gamma(1 - x), 178.5, 178.6, 0.3194582594808801))


def refused(f, a, b):
    try:
        return integrate(f, x, a, b, hold=True).n()
    except ValueError as err:
        return err


print(17, close(gamma(x)/gamma(x + 1/3), 10^10, 10^10 + 10000, 4.641588060066557))
f = 10^6/(1 + cosh(500*tanh(1000*(x^3 - 2)))*cosh(400*tanh(1000*(x^3 - 2))))
print(18, refused(f, 1, 2))  # (0.58, a peak that no sample meets)
print(19, close(x^4/gamma(x), 16, 180, 1.987530060939862e-8))
print(20, close(1/sqrt(gamma(x)), 16, 180, 6.280454666709829e-7))
