# Sage 10.10. Compare in the same basis only for
# individual coordinates, matrices and entries of the dual Hecke series.
import sys
sys.tracebacklimit = 0
options = {"sagemath_basis": True} if hasattr(ModularSymbols, "_key") else {}

def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__)

# Discovery is local to the normalized parent, including lower levels
# visited while factoring. An explicit bound can skip the cusp test.
# In Sage 10.10 the rank counts only discovered cusps. Sagebrush always
# reports the full rank (test_modsym_structure.deviations.md).
A = ModularSymbols(11)
B = A.boundary_space()
show("bounded", lambda: (B.rank(), len(A.decomposition(bound=1)), B.rank()))
show("discovery", lambda: (B.rank(), len(A.decomposition()), B.rank()))
show("tied blocks", lambda: (len(ModularSymbols(17,2,1).decomposition(bound=2)),
                            ModularSymbols(17,2,1).boundary_space().rank()))
A = ModularSymbols(15)
show("cached boundary", lambda: (A.boundary_space().rank(), A.cuspidal_submodule().dimension(),
                                A.boundary_space().rank(), ModularSymbols(15).boundary_space().rank()))
show("same parent", lambda: (A is ModularSymbols(Gamma0(15), 2, 0, QQ),
                            A.boundary_space() is ModularSymbols(15).boundary_space()))
show("independent", lambda: (ModularSymbols(15, use_cache=False).boundary_space().rank(),
                            ModularSymbols(15,2,1).boundary_space().rank(),
                            ModularSymbols(15,4).boundary_space().rank(), ModularSymbols(15).boundary_space().rank()))
show("temporary", lambda: (ModularSymbols(25,2,1).is_eisenstein(), ModularSymbols(25,2,1).boundary_space().rank()))
show("descent", lambda: (ModularSymbols(2).boundary_space().rank(), len(ModularSymbols(10).simple_factors()),
                        ModularSymbols(2).boundary_space().rank()))
A = ModularSymbols(21)
show("subspace discovery", lambda: (A.boundary_space().rank(), A.new_submodule().is_cuspidal(),
                                    A.boundary_space().rank()))

# Even the zero intersection remembers the selected sign. Images,
# decompositions and sums are constructed in the ambient space.
C = ModularSymbols(14).cuspidal_submodule()
D, H = C.simple_factors()
show("signed parts", lambda: [(X.sign(), X.new_submodule().sign(), X.old_submodule().sign(),
                               X.new_subspace().cuspidal_subspace().sign(), X.eisenstein_subspace().sign(),
                               X.old_subspace().dimension()) for X in (D, H)])
show("signed meets", lambda: [(X.intersection(C).sign(), C.intersection(X).sign(),
                               X.intersection(Y).dimension(), X.intersection(Y).sign(),
                               X.intersection(C.ambient()).sign()) for X, Y in [(D,H), (H,D)]])
show("signed star", lambda: [(X.star_involution().domain().sign(), X.star_involution().image().sign(),
                              X.new_submodule().star_involution().matrix().trace(), X.decomposition()[0].sign())
                             for X in (D, H)])
show("sums", lambda: [((X+Y).sign(), (X+Y).dimension()) for X, Y in
                      [(D,D), (D,H), (H,H.star_involution().image()), (D.star_involution().image(),H)]])
show("signed ambient", lambda: (ModularSymbols(14,2,-1).star_involution().image().sign(),
                                (ModularSymbols(14,2,1).old_subspace() + ModularSymbols(14,2,1).new_subspace()).sign()))
for n in (45, 63):
    X = ModularSymbols(n,2,-1, **options).new_submodule()
    show("partial dual T6", lambda: X.dual_hecke_matrix(6).charpoly().list())
    show("partial dual T2", lambda: X.dual_hecke_matrix(2))
show("Eisenstein dual", lambda: ModularSymbols(18).new_submodule().dual_hecke_matrix(6).charpoly().list())
show("mixed dual", lambda: ModularSymbols(45).new_submodule().dual_hecke_matrix(6))
show("unresolved dual", lambda: ModularSymbols(70,2,1).new_submodule().dual_hecke_matrix(6))

# In a fresh session both print "Hecke operator T_2 on Modular Symbols space".
# After cusp computations Sage 10.10 can reuse an operator on the equal
# full-dimensional subspace and print "... on Modular Symbols subspace ...".
# Sagebrush caches per object, so it keeps the original ambient parent.
show("ambient T", lambda: ModularSymbols(37,2,-1).hecke_operator(2))
M = ModularSymbols(33,2,1)
show("ambient", lambda: M.ambient_module())
show("T1", lambda: M.hecke_polynomial(1))
show("T4", lambda: M.T(4).charpoly("u"))
show("T6", lambda: M.hecke_polynomial(6).factor())
show("T0", lambda: M.hecke_polynomial(0))
show("new at a nondivisor", lambda: M.new_submodule(2))
show("old at zero", lambda: M.old_submodule(0))
show("negative divisor", lambda: M.new_submodule(-1))
show("prime level shortcut", lambda: ModularSymbols(11).new_submodule(2))
show("prime cusp test", lambda: ModularSymbols(11).cuspidal_subspace().is_new(2))
show("test at nondivisor", lambda: ModularSymbols(11).is_new(2))
show("all Eisenstein", lambda: ModularSymbols(13).eisenstein_subspace())
show("level one", lambda: ModularSymbols(1,12).new_submodule())
show("old", lambda: M.old_submodule())
show("old at 3", lambda: M.old_subspace(3).hecke_polynomial(3))
show("old at 11", lambda: M.old_submodule(11).dimension())
show("new at 3", lambda: M.new_subspace(3).new_submodule().dimension())
show("overlap", lambda: (M.dimension(), M.new_subspace().rank(), M.old_subspace().rank()))
show("new dual", lambda: M.new_submodule().dual_hecke_matrix(2))
show("partial Eisenstein block", lambda: M.new_submodule().simple_factors())
show("zero dual", lambda: ModularSymbols(11).old_subspace().dual_hecke_matrix(2))
show("zero", lambda: ModularSymbols(1).old_subspace())
show("noncuspidal", lambda: M.q_expansion_cuspforms(6))
# A fresh zero subspace raises TypeError in both. After an Eisenstein
# query on the same cached space, Sage 10.10 can instead return a
# function with no valid indices. Sagebrush keeps raising TypeError.
show("empty cusp", lambda: ModularSymbols(13, use_cache=False).cuspidal_subspace().q_expansion_cuspforms(6))

for n,k,s in [(1,12,0), (5,4,0), (8,6,-1), (11,2,-1), (22,2,0), (27,2,0), (33,2,1), (37,2,0), (49,2,1)]:
    X = ModularSymbols(n,k,s)
    C = X.cuspidal_subspace()
    print(n,k,s)
    show("newness", lambda: (X.is_new(), C.is_new(), C.new_subspace().is_new()))
    show("old T2", lambda: X.old_subspace().hecke_polynomial(2))
    show("old cusp", lambda: C.old_submodule().dimension())
    show("star", lambda: X.star_involution().charpoly())
    show("star cusp", lambda: C.star_involution().charpoly())
    show("dual", lambda: C.dual_hecke_matrix(3).charpoly())
    show("simple", lambda: (X.is_simple(), C.is_simple(), X.eisenstein_subspace().is_simple()))
    show("blocks", lambda: sorted((D.dimension(), str(D.hecke_polynomial(2))) for D in X.decomposition()))
    show("factors", lambda: [(D.level(), D.sign(), D.dimension(), D.hecke_polynomial(2)) for D in C.simple_factors()])

show("decomposition", lambda: ModularSymbols(11).decomposition())
show("bound", lambda: [D.dimension() for D in ModularSymbols(22).decomposition(bound=1)])
B = ModularSymbols(36,2,-1)
show("boundary", lambda: B.boundary_space())
show("boundary sign", lambda: B.boundary_space().sign())
show("plus degree", lambda: (M.eisenstein_subspace().dimension(), M.boundary_space().dimension()))
show("before and after", lambda: (B.boundary_space().rank(), B.is_cuspidal(), B.boundary_space().dimension()))
Y = ModularSymbols(5,4)
show("generators", lambda: Y.manin_symbols())
show("all", lambda: Y.manin_symbols().list())
show("points", lambda: Y.manin_symbols().symbol_list()[:7])
show("lookup", lambda: ModularSymbols(11).manin_symbols().index((0,2,4)))
show("odd", lambda: ModularSymbols(17,3).manin_symbols()[0])
show("path", lambda: Y.modular_symbol([1,0,QQ(2)/5]))
show("exponent", lambda: Y.modular_symbol([3,0,Infinity]))
show("two arguments", lambda: Y.modular_symbol(0,Infinity))
show("star image", lambda: Y.star_involution()(Y.modular_symbol([1,0,QQ(2)/5])))
show("star matrix", lambda: Y.star_involution())
show("signed star", lambda: ModularSymbols(37,2,-1).star_involution().matrix())
# The path [0,Infinity] at level 11 is -(1,0) in Sage 10.10 and
# (0,1) in the default Farey basis. These are opposite orientations
# of the same generator. Request the Sage basis to compare coordinates.
Z = ModularSymbols(11, **options)
show("unchecked", lambda: Z.modular_symbol([0,Cusp(0),Cusp(Infinity)], check=False))
show("oriented", lambda: (Z.modular_symbol([0,Infinity]), Z.modular_symbol([Infinity,0]).list()))
show("transpose", lambda: Z.dual_hecke_matrix(2))
show("star on cusp", lambda: Z.cuspidal_subspace().star_involution())
# At level 22 the q^2 coefficient of entry (0,0) is -1/2 in Sage
# and -2 in the Farey basis. The trace is independent of this choice.
F = ModularSymbols(22, **options).cuspidal_subspace()
show("entry", lambda: F.q_expansion_cuspforms(7)(0,0))
show("dual basis", lambda: F.dual_hecke_matrix(2))
show("trace", lambda: sum(F.q_expansion_cuspforms(5)(i,i) for i in range(F.dimension())))

# Compare both ways, including signed factors whose images lose the sign.
def compare_spaces(X, Y):
    return (X == Y, Y == X, X != Y, Y != X)

M = ModularSymbols(11)
show("full star image", lambda: compare_spaces(M, M.star_involution().image()))
show("full sum", lambda: compare_spaces(M.cuspidal_submodule() + M.eisenstein_submodule(), M))
show("proper subspace", lambda: compare_spaces(M, M.cuspidal_submodule()))
D, H = ModularSymbols(14).cuspidal_submodule().simple_factors()
show("selected signs", lambda: [compare_spaces(D, D.star_involution().image()),
                                compare_spaces(D.old_submodule(), H.old_submodule())])

M, U = ModularSymbols(22), ModularSymbols(22, use_cache=False)
show("uncached", lambda: (M is U, M == U, M.boundary_space() == U.boundary_space(),
                          M.cuspidal_submodule() == U.cuspidal_submodule(),
                          M.new_submodule() == U.new_submodule(), M.old_submodule() == U.old_submodule()))
show("boundary equality", lambda: [compare_spaces(M.boundary_space(), X.boundary_space()) for X in
                                   (U, ModularSymbols(22,2,1), ModularSymbols(22,4), ModularSymbols(23))])
M, U = ModularSymbols(37,2,1), ModularSymbols(37,2,1,use_cache=False)
C, F = M.cuspidal_submodule(), U.cuspidal_submodule()
U.eisenstein_submodule().hecke_matrix(2)  # compute the other basis via the split
show("one basis", lambda: (C.hecke_matrix(2).trace(), compare_spaces(C, F)))
show("both bases", lambda: (F.hecke_matrix(2).trace(), compare_spaces(F, C)))
show("distinct lines", lambda: compare_spaces(*C.decomposition()))

# A dual action on a proper nonzero subspace needs a complement.
# Use a fresh parent per query so an earlier discovery cannot mask a miss.
# (Sagebrush's rank is the full rank before and after each query.)
M = ModularSymbols(33)
show("old dual", lambda: (M.boundary_space().rank(), M.old_submodule().dual_hecke_matrix(2).trace(),
                          M.boundary_space().rank(), ModularSymbols(33).boundary_space().rank()))

def boundary_query(n, query):
    X = ModularSymbols(n, use_cache=False)
    B = X.boundary_space()
    before = B.rank()
    try:
        query(X)
    except Exception as e:
        return (before, B.rank(), type(e).__name__)
    return (before, B.rank())

for label, n, query in [
    ("cuspidal", 33, lambda X: X.cuspidal_submodule()),
    ("Eisenstein", 33, lambda X: X.eisenstein_submodule()),
    ("new", 33, lambda X: X.new_submodule()),
    ("old", 33, lambda X: X.old_submodule()),
    ("decomposition", 33, lambda X: X.decomposition()),
    ("simple factors", 33, lambda X: X.simple_factors()),
    ("Hecke", 33, lambda X: X.hecke_matrix(2)),
    ("dual", 33, lambda X: X.dual_hecke_matrix(2)),
    ("star", 33, lambda X: X.star_involution().image()),
    ("old Hecke", 33, lambda X: X.old_submodule().hecke_matrix(2)),
    ("proper old dual", 33, lambda X: X.old_submodule().dual_hecke_matrix(2)),
    ("proper new dual", 44, lambda X: X.new_submodule().dual_hecke_matrix(2)),
    ("full old dual", 22, lambda X: X.old_submodule().dual_hecke_matrix(2)),
    ("empty old dual", 11, lambda X: X.old_submodule().dual_hecke_matrix(2)),
    ("empty old factors", 11, lambda X: X.old_submodule().simple_factors()),
    ("unresolved dual", 33, lambda X: X.new_submodule().dual_hecke_matrix(2)),
    ("intersection dual", 33, lambda X: X.old_submodule().intersection(X.new_submodule()).dual_hecke_matrix(2)),
]:
    show("rank " + label, lambda: boundary_query(n, query))

M, U = ModularSymbols(51), ModularSymbols(51, use_cache=False)
show("uncached factors", lambda: (U is M, M.boundary_space().rank(), len(U.simple_factors()),
                                  M.boundary_space().rank(), U.boundary_space().rank()))
M, U = ModularSymbols(57), ModularSymbols(57, use_cache=False)
show("uncached split", lambda: (U.is_cuspidal(), M.boundary_space().rank(), U.boundary_space().rank()))

c = DirichletGroup(13)[2]
show("character field", lambda: ModularSymbols(c, base_ring=CyclotomicField(6)).base_ring() == CyclotomicField(6))
show("incompatible QQ", lambda: ModularSymbols(c, base_ring=QQ))
show("quadratic QQ", lambda: ModularSymbols(DirichletGroup(13)[6], base_ring=QQ).base_ring() == QQ)
