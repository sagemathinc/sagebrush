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
print(8, close(exp(-x)^(1/x), 750, 751, 0.36787944117144233))
print(9, close((exp(-x)/(1 + x))^(1/100), 760, 763, 0.0013840848279076787))
print(10, close(sqrt(sqrt(exp(-x)/x)), 760, 763, 1.2247567614463e-83))
print(11, close(10^163*sqrt(exp(-x)), 750, 751, 1.085200984515117))
print(12, close(sqrt(erfc(x))*exp(x^2/2), 30, 31, 0.1359754808335546))
print(13, close(erfc(x)^(1/3)*exp(x^2/3), 30, 31, 0.2644271171775956))
print(14, close(exp(-gamma(200)^(1/x)/100), 200, 201, 0.4859392879070152))
print(15, close((10^310 + x)^(-1/310), 0, 1, 0.1))
print(16, close(1 + exp(3*x)*(sin(exp(-x)) - exp(-x)), 750, 751, 5/6))
print(17, close((cosh(x) - sinh(x))*exp(x), 740, 742, 2))
# (far out the integrand is 0, however few digits of the exponent are known)
print(18, close(exp(-gamma(x + 1)), 1, oo, 0.307968246615333))
print(19, close(erfc(exp(x)), 1, oo, 6.94866983186790e-6))
print(20, close(exp(-gamma(x + 1)*exp(-x)), 1, oo, 3.13040101524125))
print(21, close(exp(-exp(x))^(1/(x + 1)), 1, 300, 0.205430931717577))
# a constant past the doubles, outside held integrals
print(22, find_local_minimum((x*gamma(200) - gamma(201))^2/gamma(200)^2, 100, 300))
print(23, abs(numerical_integral(exp(-gamma(200)^(1/x)/100), 200, 201)[0] - 0.4859392879070151) < 1e-12)
print(24, find_root((x*gamma(200) - gamma(201))/gamma(200), 150, 300))
# a function of a value that is certainly tiny, however few of its digits are known
print(25, close(sqrt(exp(-gamma(x))), 2, 200, 0.7114192538737711))
print(26, close(cos(exp(-x^x))/x^2, 1, oo, 0.985734107551492))
print(27, close(erf(exp(-gamma(x + 1))), 1, 300, 0.339592773576023))
print(28, close(sin(exp(-gamma(x + 1)))/x, 1, oo, 0.208108008387474))
# 1 + t and a function of it, less 1, for a t far below the digits of 1
print(29, close(sqrt(1 + exp(-gamma(x))) - 1, 2, 200, 0.145595065933483))
print(30, close(exp(exp(-x^x)) - 1, 1, 300, 0.19558206879822096))
print(31, close(sqrt(sqrt(exp(-gamma(x)))), 2, 200, 1.2128169603850898))
print(32, close(log(1 + exp(-factorial(x))), 1, oo, 0.27574503684490403))
