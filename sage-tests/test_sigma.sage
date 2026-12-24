# sigma(n, k) by the product over n's prime powers (speed-parity sweep: sigma(20!) was 5000x Sage's).
# sigma(30!) has 2332800 divisors: summing over them takes minutes.
print(sigma(factorial(20)), sigma(factorial(20), 0), sigma(-12, 2))
print(sigma(factorial(20), 3))
print(sigma(factorial(30)), sigma(factorial(30), 0))
print([sigma(n) for n in range(1, 40)])
print([sigma(n, 2) for n in [1, 2, 12, 97, 360, 2^20, 3^7*5^3]])
print(sigma(6.0), sigma(10^18 + 9), sigma(2^64 - 1, 0), sigma(int(28)))
def zero_error(f):
    try:
        f()
    except ArithmeticError as e:
        return "ArithmeticError: %s" % e
# n == 0 with an integer k: Sage factors n first
print(zero_error(lambda: sigma(0)), zero_error(lambda: sigma(0, -1)))
print(zero_error(lambda: sigma(False, 1)), zero_error(lambda: sigma(0.0)))
# sigma(2, 2^29): the numerator 2^(2^30) - 1 would pass the integer limit; the result doesn't
k = 2^29
print(sigma(2, k) >> k, sigma(True), sigma(6, True))
