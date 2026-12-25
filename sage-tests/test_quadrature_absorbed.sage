# Held integrals where a part of the integrand is past the doubles, or 0 in
# them, inside a numerator or an exponent: the value was finite and wrong.
# (Values beside mpmath's.)
x = var('x')


def close(f, a, b, value):
    v = integrate(f, x, a, b, hold=True).n()
    return bool(abs(v - value) <= 1e-9 * abs(value)) or v


print(1, close(gamma(x)*exp(x)*x^(-x), 150, 160, 2.014717737662777))
print(2, close(gamma(x)^(1/x)/gamma(x + 1)^(1/x), 170.7, 171, 0.2911076118797328))
print(3, close(exp(-gamma(x + 1/3)/gamma(x)), 171, 173, 0.007715441054448522))
print(4, close(gamma(200)/(gamma(x) + gamma(200)), 150, 250, 49.99994448527646))
print(5, close(2^(20*gamma(x + 1/3)/gamma(x))/2^(20*x^(1/3)), 500000, 500010, 9.997555198394084))
print(6, close(sin(exp(-x))*exp(x), 700, 760, 60))
print(7, close(erf(exp(x)/gamma(x)), 300, 330, 0))
