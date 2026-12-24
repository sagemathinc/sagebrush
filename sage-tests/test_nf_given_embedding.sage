# the embedding given to NumberField(x^2 - d) is the field's, as QuadraticField's: QQbar(j) was I for embedding=-I
def E(name, f):
    try: print("%s | %s" % (name, f()))
    except Exception as e: print("%s | %s" % (name, type(e).__name__))
x = polygen(QQ, "x"); i = QQbar(-1).sqrt()
for D in (-1, -4, -3, 2):
    for F, make in (("QuadraticField", lambda **k: QuadraticField(D, "j", **k)), ("NumberField", lambda **k: NumberField(x^2 - D, "j", **k))):
        for n, k in (("no embedding", {}), ("None", {"embedding": None}), ("I", {"embedding": I}), ("-I", {"embedding": -I}), ("CC(I)", {"embedding": CC.0}), ("-CC(I)", {"embedding": -CC.0}), ("QQbar(-I)", {"embedding": -i}), ("1.3", {"embedding": 1.3}), ("-1.3", {"embedding": -1.3})):
            if D == 2 and (F != "NumberField" and "I" in n or n == "no embedding"): continue
            if D < -1 and n in ("no embedding", "None") and F == "NumberField": continue
            try: j = make(**k).gen()
            except ValueError as e: print(D, F, n, "|", type(e).__name__); continue
            p = "%s %s %s" % (D, F, n)
            E(p + ": QQbar", lambda: (QQbar(j), QQbar(1 + j)^2 == (1 + QQbar(j))^2, QQbar(j)^2 == D))
            E(p + ": ==", lambda: (bool(j == i), bool(j == -i), bool(j != i), bool(i == j)))
            E(p + ": +", lambda: j + i == QQbar(j) + i); E(p + ": *", lambda: i*j == i*QQbar(j)); E(p + ": 3", lambda: j.parent()(3) + i)
for K in (NumberField(x^2 + 1, "j", embedding=-I), NumberField(x^2 + 1, "j", embedding=CC.0), NumberField(x^2 - 2, "j", embedding=-1.4), NumberField(x^2 + 3, "j", embedding=I)):
    print(K, latex(K.gen()), K == NumberField(K.polynomial(), "j"))
# a polynomial that is not monic, or not integral: the printed root is the generator, not the monic model's root
for f, v in ((2*x^2 - 1, 0.7), (2*x^2 - 1, -0.7), (x^2 - 1/2, 0.7), (x^2 - 1/2, -0.7), (-2*x^2 + 1, 0.7), (4*x^2 - 2, 0.7), (x^2 - 9/2, -2), (5*x^2 - 7, 1.1),
             (x^2 - 1/200, 0.07), (x^2 - 1/500000000000, 1), (x^2 - 2*10^12/3, 1), (x^2 + 1/2, CC(0, -1)), (9*x^2 + 2, CC(0, 1)), (x^2 - 1/7, AA(1/7).sqrt())):
    K = NumberField(f, "a", embedding=v); a = K.gen(); print(K, QQbar(a), f(QQbar(a)) == 0, latex(a), K is NumberField(f, "a", embedding=v), QQbar(a/3 + 1) == QQbar(a)/3 + 1)
