# sigma(n, k) by the product over n's prime powers (speed-parity sweep: sigma(20!) was 5000x Sage's).
# sigma(30!) has 2332800 divisors: summing over them takes minutes.
print(sigma(factorial(20)), sigma(factorial(20), 0), sigma(-12, 2))
print(sigma(factorial(20), 3))
print(sigma(factorial(30)), sigma(factorial(30), 0))
print([sigma(n) for n in range(1, 40)])
print([sigma(n, 2) for n in [1, 2, 12, 97, 360, 2^20, 3^7*5^3]])
print(sigma(6.0), sigma(10^18 + 9), sigma(2^64 - 1, 0), sigma(int(28)))
try:
    sigma(0)
except ArithmeticError as e:
    print("ArithmeticError", e)
