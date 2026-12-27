# Operations of two sets, one infinite: membership, finiteness and the first elements
import itertools
def out(f):
    try: return ''.join(str(f()).split())
    except Exception as e: return type(e).__name__
Z=Set(ZZ); V=Set(GF(2)^2)
print(0 in (Z&V), (Z+V).cardinality(), 0 in (Z-V), 0 in (Z^^V), (Set(QQ)&Z)[:3], (Z&Set(QQ))[:3])
L=[('Z',Z),('Q',Set(QQ)),('N',Set(NonNegativeIntegers())),('P',Set(Primes())),('V',V),('F',Set([1,2,1/2]))]
endless=('Z-Q','N-Z','N-Q','Z^Q','N^Z','N^Q')
for (a,A),(b,B) in itertools.product(L,L):
    if a==b or a=='P' or (a in 'VF' and b in 'VF'): continue
    for o,f in (('&',lambda: A&B),('+',lambda: A+B),('-',lambda: A-B),('^',lambda: A^^B)):
        if (a,o)==('V','-'): continue
        S=f(); r=[out(g) for g in (lambda: 0 in S,lambda: 1/2 in S,lambda: 2 in S,lambda: vector(GF(2),[1,1]) in S,lambda: S.is_finite())]
        if 'V' in (a,b) and o!='&': r.append(out(lambda: S.cardinality()))
        if a in 'ZQN' and b in 'ZQN' and a+o+b not in endless: r+=[out(g) for g in (lambda: S[:9],lambda: S[4],lambda: S.unrank(3),lambda: list(itertools.islice(iter(S),9)))]
        print(a,o,b,*r)
# What asks for the members of an intersection lists all of them or refuses: vectors can't be hashed, and 0 is in V
Z, Q, S = Set(ZZ), Set(QQ), Set([0, 1, 2])
ask = [lambda T: T[:1], lambda T: T[:3], lambda T: T[0], lambda T: T[-1], lambda T: T.rank(0), lambda T: T.rank(7), lambda T: T.unrank(0), lambda T: T.an_element(), lambda T: T.first(), lambda T: T.last(),
    lambda T: T.list(), lambda T: list(T), lambda T: sorted(T), lambda T: sum(T), lambda T: any(True for v in T), lambda T: list(enumerate(T)), lambda T: T.cardinality(), lambda T: len(T), lambda T: bool(T), lambda T: T.is_empty(), lambda T: S.issuperset(T), lambda T: T.is_finite(), lambda T: 0 in T, lambda T: 7 in T]
for T in (Z & V, V & Z, Q & V, Z & (Q & V), (Z & V) & Q, (Z & V) & (Q & V), Z & Set(GF(3)^1), S & (Z & V), Z & Set([0, 7]), Z & (Q & Set([7]))):
    print(*[out(lambda: f(T)) for f in ask])
# The same with a list among the members, which can't be hashed either, and with infinite sets beside a finite one
for T in (Z & Set([[1], 7]), Z & Set([[1], 1/2, 7, 3]), Z & (Q & Set([[1], 7]))):
    print(*[out(lambda: f(T)) for f in ask if f not in (ask[1], ask[3], ask[9], ask[10], ask[11], ask[12], ask[16], ask[17], ask[18], ask[19])])
for T in (Z ^^ (Q & V), S + (Z & V), S ^^ (Z & V), (Z & V) - Q, Z & (S + (Z & Set([[1], 7])))):
    print(*[out(lambda: f(T)) for f in (ask[2], ask[7], ask[8], ask[21], ask[22])])
print([out(lambda: S.issuperset(T)) for T in (Z & Set([1, 5/2]), Z & Set([3, 5/2]), Z & Set([1/2]), Z, Z & V, V & Z, Q & V, V)])
print([out(lambda: Set().issuperset(T)) for T in (Z & Set([1/2]), Z, Z & V)])
