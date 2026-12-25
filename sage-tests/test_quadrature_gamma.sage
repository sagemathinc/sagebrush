# Held integrals of quotients of gamma functions: past gamma(171.6) the
# numerator, the divisor or both are larger than any double. The integrand was
# 0 where only the divisor was. (Values beside mpmath's.)
x = var('x')


def close(f, a, b, value, tolerance=1e-9):
    v = integrate(f, x, a, b, hold=True).n()
    return bool(abs(v - value) <= tolerance * abs(value)) or v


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
print(12, close(1/gamma(x), 150, 180, 5.241779924883e-262, 1e-6))

from _sage_quadrature import _wide_gamma
v = _wide_gamma(1000.0)
print(13, bool(abs(v.m/(factorial(999)/2^v.e) - 1) < 1e-15))
