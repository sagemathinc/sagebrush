# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def check(tag, G, full=False):
    try:
        rows = G.irreducible_characters()
        table = G.character_table()
        print(tag, all(c.values() == list(r) for c,r in zip(rows, table.rows())))
        if full:
            print([c.values() for c in rows])
            print([x.values() for x in sum(rows[1:4], G.trivial_character()).irreducible_constituents()])
            print([x.determinant_character().values() for x in rows])
        else:
            print([[x(g) for g in G.gens()] for x in rows])
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    check('T6_14', TransitiveGroup(6,14), True)
    check('P6', PermutationGroup([[(1,2,3),(4,5,6)],[(1,4),(2,5),(3,6)]]), True)
    check('P7', PermutationGroup([(1,2),(3,4,5)]), True)
    check('P8', PermutationGroup([[(1,2,3,4,5,6,7)],[(2,3,5),(4,7,6)]]), True)
    for n in (7,8):
        check('A%d'%n, AlternatingGroup(n), True)
    for q in (5,7):
        check('PGL%d'%q, PGL(2,q), True)
    check('Dic4', DiCyclicGroup(4), True)
    for m,n in ((2,5),(3,2),(3,4),(3,5),(4,3),(5,2)):
        check(('product',m,n), PermutationGroup([tuple(range(1,m+1)),tuple(range(m+n,m,-1))]))
    for n in (10,12,14,16,20,24):
        check(('polygon',n), DihedralGroup(n))
    for n in (5,6,7,8):
        check(('dicyclic',n), DiCyclicGroup(n))
    for p,r in ((7,2),(11,4)):
        a = tuple(range(1,p+1))
        b = [1+(r*i)%p for i in range(p)]
        for gens in ([a,b],[b,a]):
            check(('affine',p,gens[0]==a), PermutationGroup(gens, canonicalize=False))
except Exception as e:
    print(type(e).__name__, str(e))
