# Finite fields and Zmod (B33 F2-F7), each row as Sage 10.10 prints it, a refusal as its type and message:
# extension-field nth_root with a non-integral or zero index, pth_power, IntegerMod.crt, the unit group's
# invariants, and the logarithm's unit checks.
def show(label, f):
    try:
        r = f()
        try:
            p = r.parent()
        except AttributeError:
            p = type(r).__name__
        print(label, "|", r, "|", p)
    except Exception as e:
        print(label, "|", type(e).__name__, "|", e)

for q in [4, 8, 9, 16, 25, 27, 49, 125]:
    K = GF(q, 'a'); a = K.gen()
    print("--", K)
    xs = [K(0), K(1), K(-1), a, a + 1, a^2]
    # (a positive integral index with several roots is a known refusal here: not in these rows)
    for k in [QQ(3)/2, QQ(1)/2, QQ(-1)/2, 1.5, RR(2.5), QQ(0), 0.0, 0, int(0), -1, QQ(-1), RR(-1)]:
        for x in xs:
            show("%s.nth_root(%r)" % (x, k), lambda: x.nth_root(k))
            show("%s.nth_root(%r, all=True)" % (x, k), lambda: x.nth_root(k, all=True))
    for k in [None, '2', [1], True]:
        for x in xs:
            show("%s.nth_root(%r)" % (x, k), lambda: x.nth_root(k))
            show("%s.nth_root(%r, all=True)" % (x, k), lambda: x.nth_root(k, all=True))
    for k in [0, 1, 2, 3, -1, -2, 7]:
        show("a.pth_power(%d)" % k, lambda: a.pth_power(k))
        show("(a+1).pth_power(%d)" % k, lambda: (a + 1).pth_power(k))
    show("a.pth_power()", lambda: a.pth_power())
    print("pth_power == frobenius |", all(x.pth_power(k) == x.frobenius(k) for x in xs for k in range(-4, 5)))

print("-- crt")
for (r, n), (s, m) in [((2, 3), (3, 5)), ((2, 4), (4, 6)), ((1, 4), (2, 6)), ((0, 1), (3, 5)), ((3, 5), (0, 1)), ((3, 5), (3, 5)),
                       ((2, 2^64 + 13), (5, 7)), ((7, 9), (2, 8)), ((10, 11), (12, 13)), ((0, 2), (1, 3)), ((5, 2^61 - 1), (7, 2^31 - 1))]:
    show("Mod(%d,%d).crt(Mod(%d,%d))" % (r, n, s, m), lambda: Mod(r, n).crt(Mod(s, m)))
show("Mod(2,3).crt(5)", lambda: Mod(2, 3).crt(5))
show("GF(7)(3).crt(GF(5)(2))", lambda: GF(7)(3).crt(GF(5)(2)))

print("-- invariants")
for n in list(range(1, 50)) + [100, 105, 128, 210, 1001, 1024, 972, 2^20, 3^7 * 5^3]:
    G = Zmod(n).unit_group()
    show("Zmod(%d) invariants" % n, lambda: G.invariants())
    show("Zmod(%d) gens_orders" % n, lambda: G.gens_orders())

print("-- log")
for n in [7, 8, 9, 12, 15, 16, 25, 27]:
    R = Zmod(n)
    for x in range(n):
        for b in range(n):
            show("Zmod(%d)(%d).log(%d)" % (n, x, b), lambda: R(x).log(R(b)))
