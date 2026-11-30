# Sage 10.10 reference rows for modular arithmetic and Dirichlet characters.
import sys
sys.tracebacklimit = 0

def show(label, case):
    try:
        print(label, case())
    except Exception as error:
        print(label, type(error).__name__ + ":", str(error))

show("1 singular square", lambda: Mod(9, 2187).is_square())
show("1 singular roots", lambda: Mod(9, 2187).sqrt(all=True))
show("1 odd valuation", lambda: Mod(3, 2187).is_square())
show("2 rational argument", lambda: DirichletGroup(3).gen()(QQ(1)/2))
show("2 nonunit denominator", lambda: DirichletGroup(3).gen()(QQ(1)/3))
show("2 incompatible residue", lambda: DirichletGroup(3).gen()(Mod(2, 5)))
show("3 inverse value", lambda: ~DirichletGroup(3).gen()(2))
show("3 zero parent", lambda: DirichletGroup(3).gen()(0).parent())
show("3 one parent", lambda: DirichletGroup(5).gen()(1).parent())
show("18 dyadic zero", lambda: Mod(0, 2**512).is_square())
show("18 dyadic singular roots", lambda: Mod(4, 2**20).sqrt(all=True))
show("18 dyadic nonsquare", lambda: Mod(12, 2**20).is_square())
