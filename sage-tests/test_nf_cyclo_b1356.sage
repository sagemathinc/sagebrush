# cyclotomic fields into each other and vectors divided by a field element (audit B1356 P1 items 1-2), against Sage
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
C = CyclotomicField
for m, n in [(3,6),(6,3),(3,12),(4,12),(5,10),(10,5),(2,4),(1,5),(4,8),(3,9),(9,3),(3,5),(12,4),(6,12),(2,1),(1,2),(5,15),(15,30),(30,15)]:
    t("has %d->%d" % (m, n), lambda: C(n, 'w').has_coerce_map_from(C(m, 'z')))
    t("gen %d->%d" % (m, n), lambda: C(n, 'w').coerce(C(m, 'z').gen()))
t("elt 3->6", lambda: C(6,'w').coerce(C(3,'z').gen()^2 + 5))
t("mixed sum", lambda: C(6,'w').gen() + C(3,'z').gen())
t("mixed sum parent", lambda: (C(6,'w').gen() + C(3,'z').gen()).parent())
t("mixed sum 4 12", lambda: (C(12,'w').gen() + C(4,'z').gen()))
t("mixed prod 3 12", lambda: (C(3,'z').gen() * C(12,'w').gen()).parent())
t("mixed 3 4", lambda: (C(3,'z').gen() + C(4,'w').gen()))
t("conv 6->3", lambda: C(3,'z')(C(6,'w').gen()))
t("eq", lambda: C(6,'w').gen()^2 == C(3,'z').gen())
K.<a> = QuadraticField(2)
t("vec/a", lambda: (vector(QQ,[1])/a).base_ring())
t("vec/a val", lambda: vector(QQ,[1,2])/a)
t("vec*a", lambda: (vector(QQ,[1])*a).base_ring())
t("a*vec", lambda: (a*vector(QQ,[1])).base_ring())
t("vecZZ/a", lambda: (vector(ZZ,[1,3])/a))
t("vecK/2", lambda: (vector(K,[a,1])/2))
t("vecQQ/(1/2)", lambda: (vector(QQ,[1])/QQ(1/2)).base_ring())
t("vecZZ/2", lambda: (vector(ZZ,[1])/2).base_ring())
t("vecQQ/zeta", lambda: (vector(QQ,[1])/C(5,'z').gen()))
t("vecQQ/a parent", lambda: (vector(QQ,[1])/a).parent())
