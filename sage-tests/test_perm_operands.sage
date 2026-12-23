# a permutation group element meets group elements only, and an integer exponent (a list or a string was read as a
# permutation, and g^(1/2) was g^0)
def t(f):
    try: return str(f())
    except TypeError: return "TypeError"
G = SymmetricGroup(4); q = QuadraticField(2)
for g in (G([(1,2,3)]), DihedralGroup(4).gen(0), CyclicPermutationGroup(5).gen(), AlternatingGroup(4).gen(0), PSL(2,5).gen(0), G.one()):
    print(g, [t(lambda: g^k) for k in (2, int(2), -1, 0, True, 10^30, QQ(2), 1/2, 2/3, 2.0, 1.5, float(2), RDF(2.5), pi, SR(2), AA(2), q(2), "2", None, [2])])
    print([t(lambda: g*k) for k in ([1, 2], [2, 1], (1, 2), [(1, 2)], "(1,2)", [], None, vector([1, 2]), 1/2, 1.5)], [t(lambda: g/k) for k in ([2, 1], (1, 2), "(1,2)", vector([1, 2]), 1.5)])
    print([t(lambda: g < k) for k in ([2, 1], "(1,2)", 1.5)], [t(lambda: g == k) for k in ([2, 1], "(1,2)", None, 1.5)], g*g^-1 == g^0, (g*G([(1,2)])).order(), (g/G([(1,2)])).order())
