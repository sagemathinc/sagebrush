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
