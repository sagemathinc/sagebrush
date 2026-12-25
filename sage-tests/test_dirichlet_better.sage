# Values of characters where Sagebrush has the right number and Sage 10.10 raises: every line is a
# recorded deviation (test_dirichlet_better.deviations.md)
def show(label, case):
    try:
        print(label, "=>", case())
    except Exception as e:
        print(label, "=>", type(e).__name__)

chi = DirichletGroup(3).gen(); one = DirichletGroup(3)[0]; eta = DirichletGroup(24).gen(0)
show("chi(2)*2.0", lambda: (chi(2)*2.0, 2.0*chi(2), (chi(2)*2.0).parent()))
show("chi(2)+2.0", lambda: (chi(2)+2.0, 2.0+chi(2), chi(2)-2.0, 2.0-chi(2)))
show("chi(2)/2.0", lambda: (chi(2)/2.0, 2.0/chi(2)))
show("chi(2)*float(2)", lambda: (chi(2)*float(2), float(2)*chi(2), chi(2)+float(2), type(chi(2)*float(2)) is float))
show("chi(2)*RDF(2)", lambda: (chi(2)*RDF(2), RDF(2)*chi(2), chi(2)+RDF(2)))
show("chi(2)*RealField(100)(2)", lambda: (chi(2)*RealField(100)(2), (chi(2)*RealField(100)(2)).parent()))
show("one(1)*2.5", lambda: (one(1)*2.5, one(3)*2.5, one(3)+2.5))
show("eta(7)*2.0", lambda: eta(7)*2.0)
show("CyclotomicField(2)(3/4)*2.0", lambda: CyclotomicField(2)(3/4)*2.0)
show("L-series", lambda: sum(chi(n)*1.0/n for n in range(1, 50)))
show("Euler product", lambda: prod(1/(1 - chi(p)*p^-2.0) for p in [2, 5]))
