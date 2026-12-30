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

# Deviation: the boundary rank of a fresh space is its true rank. Check:
# weight 2 and sign 0, one boundary symbol per cusp of Gamma0(N).
show("fresh boundary rank", lambda: [(ModularSymbols(N, use_cache=False).boundary_space().rank(), Gamma0(N).ncusps())
                                     for N in (11, 33, 36)])
# Deviation: a zero cuspidal space has the empty q-expansion basis and the
# 0 x 0 dual Hecke matrix. Check: S_2(Gamma0(10)) and S_4(Gamma0(4)) are 0.
show("zero cuspidal", lambda: [(list(ModularSymbols(N, k, use_cache=False).cuspidal_submodule().q_expansion_basis(8)),
                                ModularSymbols(N, k, use_cache=False).cuspidal_submodule().dual_hecke_matrix(2).dimensions(),
                                CuspForms(N, k).dimension()) for N, k in ((10, 2), (4, 4))])

# The q-expansions of simple factors (one Galois orbit of newforms each).
for N, s in [(37, 0), (23, 1), (63, -1), (85, 1)]:
    show("factor q-expansions %d %d" % (N, s), lambda: [(D.level(), D.sign(), list(D.q_expansion_basis(10)))
                                                         for D in ModularSymbols(N, 2, s).cuspidal_submodule().simple_factors()])
show("factor q-expansions weight 4", lambda: sorted(str(list(D.q_expansion_basis(8)))
                                                    for D in ModularSymbols(23, 4, 1).cuspidal_submodule().simple_factors()))

# Simple factors are certified, including spaces with only Eisenstein series.
for N, k, s in [(4, 2, 0), (8, 2, 1), (25, 2, 0), (49, 2, 1), (64, 2, 1), (81, 2, -1), (45, 4, 1), (90, 2, 1)]:
    show("factors %d %d %d" % (N, k, s), lambda: sorted((D.level(), D.sign(), D.dimension(), str(D.hecke_polynomial(7)))
                                                        for D in ModularSymbols(N, k, s).simple_factors()))

# q-expansions after a composite p and then new_submodule() (equal to the new part).
show("q after 4, new", lambda: list(ModularSymbols(44).cuspidal_submodule().new_submodule(4).new_submodule().q_expansion_basis(8)))
show("q after 6, new", lambda: list(ModularSymbols(66).cuspidal_submodule().new_submodule(6).new_submodule().q_expansion_basis(8)))
show("q at 9", lambda: list(ModularSymbols(27).cuspidal_submodule().new_submodule(9).q_expansion_basis(8)))
show("q at 4 only", lambda: list(ModularSymbols(44).cuspidal_submodule().new_submodule(4).q_expansion_basis(8)))

# Deviation: level one, weight two. The symbols are zero but Gamma0(1)
# has one cusp, so the boundary rank is 1 at signs 0 and 1 (0 at sign -1).
show("level one boundary", lambda: ([ModularSymbols(1, 2, s, use_cache=False).boundary_space().rank() for s in (0, 1, -1)],
                                    Gamma0(1).ncusps()))
