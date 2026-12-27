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
# such a tiny part added to a constant that a later step takes away
F = exp(-exp(x)/2)
print(33, close(2^exp(-x^2) - 1, 1, 40, 0.103903318588550971))
print(34, close((1 + F)*(1 - F) - 1, 1, 40, -0.0187324695733082569))
print(35, close((2 + F)^2 - 4, 1, 40, 0.513434048051237585))
print(36, close((1 + F)/(1 - F) - 1, 1, 40, 0.29345101676069148))
print(37, close(sqrt(1 + F) - sqrt(1 - F), 1, 40, 0.124113765377894725))
print(38, close(log(4 + 4*F) - log(4), 1, 40, 0.115308487989397127))
print(39, close(atan(F) + tan(F), 1, 40, 0.24739869563143049))
print(40, close(1 - cos(F), 1, 40, 0.00933753397488473313))
print(41, close((2 + F)^2/4 - 1 - F + exp(-x), 30, 45, 9.35762010632159406e-14))
print(42, close((1 + exp(-x))*(1 - exp(-x)) - 1 + 1/(1 + x)^2, 1, oo, 0.432332358381693654))
print(43, close(sqrt(3 + F) - sqrt(3), 1, oo, 0.0352646266617651))
print(44, close(sqrt(x^2 + F) - x, 1, oo, 0.0456996379886337))
print(45, close(((3 + exp(-x^2))^x - 3^x)*(1 + x), 1, oo, 0.756106811336946))
print(46, close((3 + exp(-x^x))^(1/3) - 3^(1/3), 1, oo, 0.0270443766430859))
# where gamma(x + 1) is only just below the largest double
print(47, close(atan(1 + exp(-gamma(x + 1))) - pi/4, 2, 200, 0.0229944874762298))
print(48, close(tan(1 + exp(-x^x)) - tan(1), 1, oo, 1.04175996325463))
# values just above the smallest double
print(49, close(exp(-x)/x, 700, 715, 1.40651834490803502e-307))
# a function whose value at the point is only just representable, and differences of functions of a + t
def not_wrong(f, a, b, value):
    # (1 + t)^(1/t) for a t below the digits of 1: e, or refused, but never 1
    try:
        return close(f, a, b, value)
    except ValueError:
        return True
print(50, close((-Ei(-x))^(1/x)/x^2, 1, oo, 0.2381333217131719))
print(51, close((2^(1/2 - exp(-sinh(x))) - 2^(1/2))*x^5, 2, 200, -0.302472805419298))
print(52, close(((1/3 + exp(-3*x))^(5/2) - (1/3)^(5/2))*x, 1, oo, 0.0111760357625986))
print(53, not_wrong((1 + exp(-gamma(x + 1)))^(1/exp(-gamma(x + 1))), 20, 60, 40*e))
print(54, close((tanh(pi + exp(-x^2)) - tanh(pi))*x^2, 1, oo, 0.00162504809372211))
print(55, close(((1/4 + exp(-x))^(5/2) - (1/4)^(5/2))*x^5, 2, oo, 38.303243854127))
print(56, close((1 + exp(-x))^(-exp(x)), 170, 232, 62/e))
print(57, close(sqrt(-Ei(-x))*exp(x/2), 750, 751, 0.03647841123994556))
print(58, close(sqrt(-Ei(-x))*exp(x/2), 730, 735, 0.18461669772625375))
print(59, not_wrong((1 + exp(-exp(x)/2))^(1/exp(-exp(x)/2)), 20, 60, 40*e))
print(60, not_wrong((1 + exp(-exp(x)/2))^(1/exp(-exp(x)/2)), 100, 200, 100*e))
print(61, close((cosh(pi + exp(-sinh(x))) - cosh(pi))*exp(x), 1, oo, 7.24231175286361))
print(62, close((cos(1/4 + exp(-gamma(x))) - cos(1/4))*exp(x), 1, oo, -2.29125795422069))
print(63, close(((pi + exp(-gamma(x)))^(1/3) - pi^(1/3))*x^5, 2, oo, 6.65491573009806))
print(64, close((-Ei(-x))^(1/10), 750, 751, 1.31458216943526e-33))
print(65, close((sinh(1/3 - 2^(-x^3)) - sinh(1/3))*x^5, 1, oo, -0.607822355832993))
print(66, close((8 - exp(-exp(x)))^(1/3) - 2, 2, 200, -6.21252978821251e-06))
# sech has a sample whose exact value is 0
print(67, close(sech(x), 0, oo, pi/2))
print(68, close(x*csch(x), 0, oo, pi^2/4))
# gamma(t) of a t below the smallest normal double is about 1/t, not tiny
print(69, close(gamma(exp(-x)/x^20)*exp(-x)/x^20, 1, 603, 601.9921109415641))
# a power whose exponent is 1 + t for a t below the digits of 1: 2*log(2), or refused, but never 0
print(70, close((2^(1 + exp(-x^3)) - 2)/exp(-x^3), 2, 200, 274.48629598))
print(71, not_wrong((2^(1 + exp(-sinh(x))) - 2)/exp(-sinh(x)), 2, 200, 274.489081788293))
print(72, close((3^(3 - 2^(-x^3)) - 27)/2^(-x^3), 10, 300, -8602.13422027))
# a value that is only too small for a double is no lost difference
print(73, close(arccot(exp(-x))*exp(-x), 1, oo, 0.5116452398079637))
# a whole power of a constant is exact beside that power: only a multiple of the tiny part is left
print(74, close((2^(1 + exp(-x^2)) - 2)*exp(x), 1, oo, 0.8046756029185096))
print(75, close((3^(2 + exp(-exp(x))) - 9)*exp(x), 2, oo, 0.006111311058569995))
print(76, close((10^(2 + exp(-exp(x))) - 100)*exp(x), 2, oo, 0.142345556483734))
