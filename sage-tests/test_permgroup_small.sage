# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = 0

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S2 = SymmetricGroup(2); r = SymmetricGroup(3)('(1,2,3)')

row('integer exponents', lambda: (r ** ZZ(2), r ** (-1), r ** 0, r ** int(2), r ** True, r ** ZZ(10)^30))
row('a residue as an exponent', lambda: (r ** GF(5)(2), r ** Mod(2,3)))
row('the rational 2 as an exponent', lambda: r ** QQ(2))
row('1/2 as an exponent', lambda: r ** QQ(1/2))
row('1.5 as an exponent', lambda: r ** 1.5)
row('2.0 as an exponent', lambda: r ** 2.0)
row('text as an exponent', lambda: r ** '2')
row('a p-adic exponent', lambda: r ** Qp(3)(2))
row('a symbolic exponent', lambda: r ** SR(2))
row('a fixed point outside the domain', lambda: PermutationGroup([(3,)], domain=[1,2]).degree())
row('the same in a list of cycles', lambda: list(PermutationGroup([[(1,2),(3,)]], domain=[1,2]).gens()))
row('a fixed point that is also moved', lambda: list(PermutationGroup([[(1,2),(1,)]], domain=[1,2]).gens()))
row('a fixed point as text', lambda: PermutationGroup(['(3)'], domain=[1,2]))
row('a point moved outside the domain', lambda: PermutationGroup([(1,3)], domain=[1,2]))
row('a fixed point extends an implied domain', lambda: PermutationGroup([(3,)]).degree())
row('100000 points', lambda: PermutationGroup([tuple(range(1, 100001))]).degree())
row('20000 generators', lambda: PermutationGroup([(1, 2, 3)] * 20000, domain=range(1, 4)).degree())
