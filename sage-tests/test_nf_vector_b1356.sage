# vectors over ZZ or QQ with a number field scalar (audit B1356 P1 item 2), against Sage
def t(label, fn):
    try:
        r = fn(); print(label, "|", r, "|", r.base_ring())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
x = polygen(QQ, 'x')
for nm, K in [("C5", CyclotomicField(5)), ("C3", CyclotomicField(3)), ("C4", CyclotomicField(4)), ("C2", CyclotomicField(2)), ("Q-1", QuadraticField(-1,'i')), ("Q2", QuadraticField(2,'a')), ("NF2 noemb", NumberField(x^2-2,'b')), ("NF3", NumberField(x^3-3,'c'))]:
    g = K.gen()
    t(nm+" vQQ/g", lambda: vector(QQ,[1,2])/g)
    t(nm+" vQQ*g", lambda: vector(QQ,[1,2])*g)
    t(nm+" g*vQQ", lambda: g*vector(QQ,[1,2]))
    t(nm+" vZZ/g", lambda: vector(ZZ,[1,2])/g)
    t(nm+" vQQ/K(2)", lambda: vector(QQ,[1,2])/K(2))
    t(nm+" vQQ/0", lambda: vector(QQ,[1,2])/K(0))
    t(nm+" vQQ*0", lambda: vector(QQ,[1,2])*K(0))
    t(nm+" empty*g", lambda: vector(QQ,[])*g)
    w = vector(QQ,[1,2])*g
    t(nm+" M*w", lambda: matrix(QQ,2,[1,1/2,3,4])*w)
    t(nm+" w*M", lambda: w*matrix(QQ,2,3,[1,1/2,3,4,0,1]))
    t(nm+" w+vQQ", lambda: w + vector(QQ,[1,2]))
    print(nm, w.dict(), latex(w), w == g*vector(ZZ,[1,2]), w/g == vector(QQ,[1,2]))
# a list, tuple or string is converted, never coerced
K.<a> = QuadraticField(2)
def u(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR", type(e).__name__)
for nm, o in [("list", [1,2]), ("tuple", (1,2)), ("string", "2"), ("vector", vector(QQ,[1,2]))]:
    u(nm+" +", lambda: a + o); u(nm+" -", lambda: a - o); u(nm+" /", lambda: a / o); u(nm+" ==", lambda: (a == o, K(2) == o))
    if nm != "vector":
        u(nm+" *", lambda: a * o); u(nm+" r*", lambda: o * a)
u("K(list)", lambda: (K([1,2]), K("2")))
# a relative field
y = polygen(K, 'y'); L.<r> = K.extension(y^2 - 3)
t("relative v*r", lambda: vector(QQ,[1,2])*r)
t("relative r*v", lambda: r*vector(ZZ,[1,2]))
t("relative v/r", lambda: vector(QQ,[1,2])/r)
# matrices over QQ with vectors over fields of characteristic 0, and of characteristic p
for F in (RDF, RR, AA, CDF, GF(5)):
    t("%s M*v" % F, lambda: matrix(QQ,2,[1,1/2,3,4])*vector(F,[1,2]))
    t("%s v*M" % F, lambda: vector(F,[1,2])*matrix(QQ,2,[1,1/2,3,4]))
# a vector of number field elements is over their field, so it meets QQ^2 times a scalar
K.<a> = QuadraticField(5); L.<b> = NumberField(x^3 - 2); C.<z> = CyclotomicField(12); D.<w> = CyclotomicField(3)
t("inferred a", lambda: vector([a, 1]))
t("inferred a, 1/2", lambda: vector([1/2, a]))
t("inferred b", lambda: vector([b, b^2]))
t("inferred cyclotomic", lambda: vector([w, z]))
t("vQQ*a + [a, a]", lambda: vector(QQ,[1,2])*a + vector([a, a]))
t("[a, a] - vZZ*a", lambda: vector([a, a]) - vector(ZZ,[1,2])*a)
u("[a, 1]*[1, a]", lambda: vector([a, 1])*vector([1, a]))
t("M*[a, 1]", lambda: matrix(K, 2, [1, 2, 3, a])*vector([a, 1]))
