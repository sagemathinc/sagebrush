# sqrt() modulo a power of 2 or a composite n >= 12167: Sagebrush returns the least root, Sage 10.10 another one
# (design/sage-deviations.md, "Square roots modulo n"). Both square back to a.
for a, n in [(3295473920, 2**32), (63, 2 * 3**9), (18, 7**4 * 9)]:
    r = Mod(a, n).sqrt()
    print("Mod(%s, %s).sqrt() = %s, squares back: %s" % (a, n, r, r * r == Mod(a, n)))
# More than 2^22 roots: counted, then refused, before any is formed (Sage would start listing them)
try:
    Mod(1, prod(p for p in range(3, 128) if is_prime(p))).sqrt(all=True)
except NotImplementedError as e:
    print("refused: %s" % str(e)[:39])
# A nonsquare modulo a prime with all=True: no roots here; Sage 10.10 raises for some primes
print(Mod(5, 10007).is_square(), Mod(5, 10007).sqrt(all=True))
