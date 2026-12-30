# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit=0
def verify(label,G):
    try:
        C=G.conjugacy_classes()
        R=G.conjugacy_classes_representatives()
        rows=G.irreducible_characters()
        T=G.character_table()
        print(label,len(C), [r.order() for r in R])
        print(all(c.representative()==r for c,r in zip(C,R)),
              all([h(r) for r in R]==h.values() for h in rows),
              all(list(row)==h.values() for row,h in zip(T.rows(),rows)))
        print([sum(1 for x in c if all(h(x)==h(r) for h in rows)) for c,r in zip(C,R)])
    except Exception as e:
        print(type(e).__name__,str(e))
try:
    for n in (3,4,5):
        for a in [SymmetricGroup(n),AlternatingGroup(n)]:
            verify('named',a)
            verify('generated',PermutationGroup(list(a.gens())))
    verify('affine',PermutationGroup([[(1,2,3,4,5)],[(2,3,5,4)]]))
    verify('product',PermutationGroup([[(1,2,3)],[(1,2),(3,4)],[(5,6)]]))
    verify('quaternion',QuaternionGroup())
    verify('projective',PSL(2,7))
except Exception as e:
    print(type(e).__name__,str(e))
