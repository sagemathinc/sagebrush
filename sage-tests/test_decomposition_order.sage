# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for n in [3,4,5,7,8,9,10,11,12,14,15,16,18,20]:
    try:
        G = CyclicPermutationGroup(n)
        chi = G.character([n] + [0]*(n-1))
        print(n, [(m, f.values()[1]) for m,f in chi.decompose()])
    except Exception as e:
        print(type(e).__name__, str(e))
for G in [SymmetricGroup(5), AlternatingGroup(6), DihedralGroup(5), DihedralGroup(7), PSL(2,7)]:
    try:
        r = G.irreducible_characters()
        chi = sum(r[1:], r[0]) - 3*G.trivial_character()
        parts = chi.decompose()
        print([(m, f.values()) for m,f in parts])
        print([f.values() for f in chi.irreducible_constituents()] == [f.values() for m,f in parts])
    except Exception as e:
        print(type(e).__name__, str(e))
