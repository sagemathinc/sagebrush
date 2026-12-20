# Sage 10.10, number theory.
print(Mod(2, 11).rational_reconstruction())
print(Mod(7, 13).rational_reconstruction(), Mod(6, 13).rational_reconstruction())
print(GF(97)(33).rational_reconstruction())
try:
    Mod(3, 7).rational_reconstruction()
except ArithmeticError as err:
    print(type(err).__name__, str(err))

print(prime_to_m_part(240, 2), prime_to_m_part(43434, 20))
print(prime_to_m_part(-2^12 * 3^5 * 7, 6), prime_to_m_part(30, 0))
try:
    prime_to_m_part(0, 12)
except ArithmeticError as err:
    print(type(err).__name__, str(err))
print(odd_part(factorial(31)), odd_part(-24), odd_part(0), odd_part(5))
