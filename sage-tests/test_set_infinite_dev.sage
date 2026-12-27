Z = Set(ZZ); w = Set([1, 2]); P = Set(Primes())
def out(f):
    try: return str(f()).replace('\n', ';')
    except Exception as e: return type(e).__name__
print(out(lambda: Z & Set([1]) == Set([1])), out(lambda: Set([1]) == Set(ZZ) & Set([1])), out(lambda: Z & Set([1/2, 1]) == Set(QQ) & Set([1])))
print(out(lambda: list((Z & w) + w)), out(lambda: ((Z & w) + w).cardinality()))
print(out(lambda: list(P & w)), out(lambda: (P & w).cardinality()), out(lambda: 4 in P - w))
print(out(lambda: list(Set(GF(2)^1))), out(lambda: Set(GF(2)^2).is_empty()))
print(Set([1/2, 4]).issubset(Z), Set([2, 4]).issubset(P))
