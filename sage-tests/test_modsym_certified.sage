# Sage 10.10, except the rows listed in test_modsym_certified.deviations.md
# (there Sagebrush gives the provably right value; each row prints its check).
import pickle, sys
from copy import copy, deepcopy
sys.tracebacklimit = 0

def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__)

# Copies and pickles go through the constructor: the cached level one
# space is never touched, an uncached space stays independent.
one = ModularSymbols(1)
G = DirichletGroup(13)
for how, f in [("copy", copy), ("deepcopy", deepcopy), ("pickle", lambda x: pickle.loads(pickle.dumps(x)))]:
    show(how + " space", lambda: (f(ModularSymbols(11)) == ModularSymbols(11), f(ModularSymbols(11)).dimension(),
                                  one.level(), one.dimension(), ModularSymbols(1).dimension()))
    U = ModularSymbols(22, use_cache=False)
    show(how + " uncached", lambda: (f(U) is U, f(U) == U, f(U) is ModularSymbols(22), f(U).dimension()))
    show(how + " character", lambda: (f(ModularSymbols(G[2])) == ModularSymbols(G[2]), f(ModularSymbols(G[2], 2, 1)).dimension()))
    show(how + " Gamma1", lambda: (f(ModularSymbols(Gamma1(13))) == ModularSymbols(Gamma1(13)), f(ModularSymbols(Gamma1(13))).dimension()))
    C = ModularSymbols(37).cuspidal_submodule()
    show(how + " subspace", lambda: (f(C) == C, f(C).hecke_polynomial(2), f(ModularSymbols(33).old_submodule(3)).dimension()))
    B = ModularSymbols(37).boundary_space()
    show(how + " boundary", lambda: f(B) == B)
    x = ModularSymbols(11).modular_symbol([0, Infinity])
    show(how + " element", lambda: (f(x) == x, f(x).parent() == ModularSymbols(11)))
    show(how + " level one", lambda: (ModularSymbols(1) is one, one.level(), ModularSymbols(1).dimension(),
                                      [D.level() for D in ModularSymbols(22).simple_factors()]))
# (Sage 10.10 cannot deepcopy a simple factor.)
F = ModularSymbols(37).cuspidal_submodule().simple_factors()
for how, f in [("copy", copy), ("pickle", lambda x: pickle.loads(pickle.dumps(x)))]:
    show(how + " factors", lambda: [(f(D) == D, f(D).sign(), f(D).hecke_polynomial(3)) for D in F])

# Newness at a composite p says nothing about its prime factors.
for N, k, ps in [(10, 4, [10]), (66, 2, [6, 11]), (44, 2, [4, 11]), (12, 4, [12]), (66, 2, [33, 2])]:
    def restricted():
        X = ModularSymbols(N, k).cuspidal_submodule()
        for p in ps:
            X = X.new_submodule(p)
        return X
    show("new %d %d %s" % (N, k, ps), lambda: (restricted().dimension(), restricted().new_submodule().dimension(),
                                               restricted().is_new(), ModularSymbols(N, k).cuspidal_submodule().new_submodule().dimension()))
show("prime p q-expansions", lambda: list(ModularSymbols(33).cuspidal_submodule().new_submodule(3).q_expansion_basis(8)))
