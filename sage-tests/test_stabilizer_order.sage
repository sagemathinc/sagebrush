# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(label, G, elements, C=True, N=True):
    try:
        print(label, G.center().gens())
        for g in elements:
            if C:
                print(g, 'centralizer', G.centralizer(g).gens())
            if N:
                print(g, 'normalizer', G.normalizer(g).gens())
    except Exception as error:
        print(type(error).__name__, str(error))

try:
    for k in [1, 2]:
        G = TransitiveGroup(3,k)
        print((3,k), G.center().gens(), [G.centralizer(g).gens() for g in G.gens()], [G.normalizer(g).gens() for g in G.gens()])
    for generators in [['(1,2,3)', '(1,2)(3,4)'],
                       [[(1,2),(3,4)], [(1,3),(2,4)], [(1,2,3)]]]:
        G = PermutationGroup(generators)
        G.conjugacy_classes_representatives()
        show('generated', G, G.gens())
    for n in [3, 4, 5, 6, 9, 10, 12]:
        G = SymmetricGroup(n)
        show(('S', n), G, [G((1,2)), G((2,n)), G((1,n,2))])
        if n in [3, 4, 6]:
            show('rotation', G, G.gens()[:1])
    for n in [4, 5, 6, 7, 8, 9, 10]:
        G = AlternatingGroup(n)
        show(('A', n), G, [G((1,n,2)), G.gens()[-1]])
        if n <= 6:
            show('rotation', G, G.gens()[:1])
    for n in [3, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 17]:
        G = DihedralGroup(n)
        show(('D', n), G, G.gens())
    for q in [7, 11, 19, 23]:
        G = PSL(2,q)
        show(('PSL', q), G, G.gens(), C=(q == 7))
    G = MathieuGroup(11)
    show('M11', G, G.gens(), N=False)
    G = QuaternionGroup()
    show('Q8', G, G.gens())
    G = PermutationGroup(['(1,5,4,3,2)'])
    show('abelian', G, G.gens())
except Exception as error:
    print(type(error).__name__, str(error))
