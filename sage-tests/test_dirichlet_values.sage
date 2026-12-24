# Dirichlet groups over the fields of values they can have, and modular symbols with their characters:
# Sage 10.10's values.
def show(label, case):
    try:
        print(label, "=>", case())
    except Exception as e:
        print(label, "=>", type(e).__name__)

D = DirichletGroup
x = polygen(QQ, 'x')
K4 = CyclotomicField(4); K8 = CyclotomicField(8, 'b'); K12 = CyclotomicField(12); K3 = CyclotomicField(3)
Q3 = NumberField(x^2 + 3, 'a'); E8 = NumberField(x^4 + 1, 'e'); e8 = E8.gen()
groups = dict(d5=D(5), d7=D(7), d8=D(8), d24=D(24), q24=D(24, QQ), z24=D(24, ZZ), q20=D(20, QQ), k5=D(5, K4), k5b=D(5, K8), k13=D(13, K12),
              k7=D(7, K3), n7=D(7, Q3), n5=D(5, E8), n5a=D(5, E8, e8), n5b=D(5, E8, -e8^2), i5=D(5, K4, -K4.gen()), f5=D(5, GF(5)), f7=D(7, GF(13)),
              m5=D(5, K4, -1), t5=D(5, K4, 1))
for name, G in groups.items():
    show(name + " group", lambda: (G, G.base_ring(), G.zeta(), G.zeta_order(), G.order(), G.ngens()))
    show(name + " values", lambda: [G.gen(i).values() for i in range(G.ngens())])
    show(name + " parent", lambda: (G.gen()(2).parent(), G.gen()(0).parent(), G.gen()(1).parent()))
    show(name + " list", lambda: [(c.order(), c.conductor(), c.is_even(), c.is_odd()) for c in G])
    show(name + " orbits", lambda: [[G.list().index(c) for c in o] for o in G.galois_orbits()])
    show(name + " reps", lambda: [G.list().index(c) for c in G.galois_orbits(reps_only=True)])
    show(name + " decomposition", lambda: list(G.decomposition()))
    show(name + " units", lambda: (G.unit_gens(), [g.parent() for g in G.unit_gens()]))
    show(name + " inverse", lambda: [(c*~c).is_trivial() for c in G])
    show(name + " primitive", lambda: G.gen().primitive_character())
    show(name + " extend", lambda: G.gen().extend(3*G.modulus()))
    if name[0] == 'f':
        continue  # (modular symbols over a finite field are not available here)
    show(name + " symbols", lambda: [ModularSymbols(c, 2 + c.is_odd(), 1).dimension() for c in G])
    show(name + " ring", lambda: [ModularSymbols(c, 3 - c.is_even(), 1).base_ring() for c in G if c.order() > 2 or name not in ("n5a", "n5b", "i5")])
    show(name + " T2", lambda: [ModularSymbols(c, 3 - c.is_even(), 1).hecke_polynomial(2) for c in G])
    show(name + " forms", lambda: ModularForms(G.gen(), 2 + G.gen().is_odd()))
    show(name + " dims", lambda: [(ModularForms(c, 2 + c.is_odd()).dimension(), CuspForms(c, 2 + c.is_odd()).dimension()) for c in G])
names = ['d5', 'k5', 'k5b', 'n5', 'n5a', 'n5b', 'i5', 'f5', 'm5', 't5']
for s in names:
    show(s + " equal", lambda: [groups[s] == groups[t] for t in names])
    show(s + " gen equal", lambda: [groups[s].gen() == groups[t].gen() for t in names])
for s in names:
    for t in names:
        show(s + " * " + t, lambda: ((groups[s].gen()*groups[t].gen())(2), (groups[s].gen()*groups[t].gen()).parent() == groups[s]))
show("moduli", lambda: D(5).gen()*D(7).gen())
show("moduli equal", lambda: D(5).gen() == D(7).gen())
show("order 0", lambda: D(5, QQ, 2).order())
show("infinite", lambda: (D(5, QQ, 2), D(5, QQ, 2).zeta_order(), D(5, QQ, 2).zeta()))
show("zero", lambda: D(5, QQ, 0))
show("zeta order", lambda: (D(13, K12, zeta_order=6), D(13, K12, zeta_order=6).order()))
show("no base", lambda: D(5, zeta=1))
show("orbit", lambda: [c(2) for c in D(11).gen().galois_orbit(sort=False)])
show("orbit sorted", lambda: [c(2) for c in D(11).gen().galois_orbit()])
show("character", lambda: (ModularSymbols(7).character(), ModularSymbols(Gamma1(7)).character(), ModularForms(Gamma1(7), 2).character()))
show("kronecker forms", lambda: (ModularForms(kronecker_character(5), 2), CuspForms(kronecker_character(-23), 3).dimension()))
show("kronecker symbols", lambda: ModularSymbols(kronecker_character(-7), 3).hecke_polynomial(2))
show("kronecker factor", lambda: ModularSymbols(kronecker_character(-7), 3, 1).hecke_polynomial(3).factor())
show("same space", lambda: (ModularSymbols(kronecker_character(-7), 3) == ModularSymbols(D(7).gen()^3, 3), ModularForms(kronecker_character(5), 2) == ModularForms(D(5).gen()^2, 2)))
show("eigenvalue", lambda: ModularSymbols(D(13, K12).gen()^2, 2).cuspidal_submodule().T(2).matrix())
show("eigenvalue b", lambda: ModularSymbols(D(13, NumberField(x^2 + 3, 'a')).gen()^1, 2).cuspidal_submodule().q_expansion_basis(6))
show("sum", lambda: ModularSymbols(D(5).gen(), 3, 1).hecke_polynomial(2)(D(5).gen()(2)))
show("root in ring", lambda: ModularSymbols(D(5).gen(), 3).base_ring()(D(5).gen()(2)))
# finite fields: the orbits under the Frobenius, sorted by the values
i = K4.gen()
F9=GF(9,'t'); F4=GF(4,'t'); F25=GF(25,'t'); F16=GF(16,'t')
for n,F in ((16,F9),(5,F9),(5,F16),(7,F4),(13,F25),(7,F25),(5,GF(11)),(24,GF(7)),(5,GF(2)),(11,F16),(31,GF(31))):
    G=D(n,F); L=G.list()
    show((n,F.order(),"zeta"), lambda: (G.zeta(), G.zeta_order()))
    show((n,F.order(),"vals"), lambda: [[c(g) for g in G.unit_gens()] for c in L])
    show((n,F.order(),"orbits"), lambda: [[L.index(c) for c in o] for o in G.galois_orbits()])
    show((n,F.order(),"unsorted"), lambda: [[L.index(c) for c in o] for o in [G.gen().galois_orbit(sort=False)]])
A=D(5,K4,-i); q=kronecker_character(5); z=D(5,ZZ)
for s,B in (('q',q),('z',z.gen()),('m',D(5,K4,-1).gen()),('d8',D(5,CyclotomicField(8)).gen()),('d',D(5).gen()),('b',D(5,CyclotomicField(8,'b'),CyclotomicField(8,'b').gen()).gen())):
    show("A*"+s, lambda: (A.gen()*B).parent()); show(s+"*A", lambda: (B*A.gen()).parent())
    show("d*"+s, lambda: (D(5).gen()*B).parent()); show("eq "+s, lambda: (A.gen()==B, B==A.gen()))
# values in Q(zeta_2) with numbers of GF(p), Zmod(n) and Qp: refused as in Sage, and what to write
# (with decimals, where Sagebrush computes: test_dirichlet_better)
c = D(3).gen()
for name, v in (("RR", 2.0), ("RDF", RDF(2)), ("GF", GF(5)(2)), ("Zmod", Zmod(6)(5)), ("Qp", Qp(5)(2)), ("float", float(2))):
    if name in ("GF", "Zmod", "Qp"):
        show("c(2)*" + name, lambda: c(2)*v)
        show(name + "*c(2)", lambda: v*c(2))
        show("c(2)+" + name, lambda: c(2)+v)
    show("ZZ(c(2))*" + name, lambda: ZZ(c(2))*v)
show("sum of numbers", lambda: sum(ZZ(c(n))*1.0/n for n in range(1, 50)))
show("exact sum", lambda: sum(c(n)/n for n in range(1, 10)))
show("numerical exact sum", lambda: RR(QQ(sum(c(n)/n for n in range(1, 50)))))
show("sum in GF", lambda: sum(GF(5)(ZZ(c(n)))*GF(5)(n) for n in range(5)))
show("conversions", lambda: (RR(c(2)), QQ(c(2)), RDF(c(2)), GF(5)(c(2)), CC(c(2))))

# parity: is_odd() is chi(-1) == -1, so over GF(2^k) every character is even and odd
for F in (GF(2), GF(4, 'a'), GF(8, 'b'), GF(5), GF(9, 'c')):
    for m in (1, 2, 7, 15):
        print(F.order(), m, [(c.is_even(), c.is_odd(), c(-1) == -1) for c in DirichletGroup(m, F)])
print([[d.order() for d in DirichletGroup(7, GF(4, 'a')) if d.is_odd()], [d.order() for d in DirichletGroup(7, GF(4, 'a')) if d.is_even()]])
# residues of two moduli without a common quotient
print(Mod(1, 5) == Mod(1, 7), Mod(1, 5) != Mod(1, 7))
