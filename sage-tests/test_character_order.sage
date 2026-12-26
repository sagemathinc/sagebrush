# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit=0
try:
    G = [('A4', AlternatingGroup(4)), ('A5', AlternatingGroup(5)), ('Q8', QuaternionGroup()), ('C6', CyclicPermutationGroup(6)),
         ('D4', DihedralGroup(4)), ('D6', DihedralGroup(6)), ('L27', PSL(2,7)), ('F20', PermutationGroup([[(1,2,3,4,5)],[(2,3,5,4)]])),
         ('C3:C4', PermutationGroup([[(1,2,3)],[(1,2),(4,5,6,7)]])), ('C2xA4', PermutationGroup([[(1,2,3)],[(1,2),(3,4)],[(5,6)]])),
         ('S3 on 6', PermutationGroup([[(1,2,3),(4,5,6)],[(1,4),(2,6),(3,5)]])), ('A4 made', PermutationGroup([[(1,2,3)],[(2,3,4)]])),
         ('C7:C3', PermutationGroup([[(1,2,3,4,5,6,7)],[(1,2,4),(3,6,5)]])), ('S4 made', PermutationGroup([[(1,2)],[(1,2,3,4)]]))]
    for n in range(3, 9):
        G.append(('S%s'%n, SymmetricGroup(n)))
        G.append(('C%s'%n, CyclicPermutationGroup(n)))
    for n in (3,4,5,6):
        G.append(('made A%s'%n, PermutationGroup(list(AlternatingGroup(n).gens()))))
    for n in (3,4,5):
        G.append(('L%s'%n, PSL(2,n)))
    for n, g in G:
        print(n, g.conjugacy_classes_representatives())
        print('  sizes', [len(c) for c in g.conjugacy_classes()] if g.order() < 200 else [c.cardinality() for c in g.conjugacy_classes()])
        if g.order() <= 720:
            print('  table'); print(g.character_table())
            print('  irreducible', [c.values() for c in g.irreducible_characters()])
except Exception as e:
    print(type(e).__name__, str(e))
