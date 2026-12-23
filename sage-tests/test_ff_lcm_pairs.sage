# lcm of two elements in both orders: Sage takes the integers' lcm where there is no common parent, or where
# the first has no lcm of its own (Mod(2, 5)); in a common finite field it is 1 or 0
def E(name, f):
    try: r = f(); print("%s | %s | %s" % (name, r, parent(r)))
    except Exception as e: print("%s | %s" % (name, type(e).__name__))
z = GF(4, "z").gen(); w = GF(25, "w").gen()
V = [("Mod(2,5)", Mod(2, 5)), ("Mod(0,5)", Mod(0, 5)), ("GF(5)(4)", GF(5)(4)), ("GF(5)(0)", GF(5)(0)), ("Mod(4,6)", Mod(4, 6)), ("Mod(3,8)", Mod(3, 8)),
     ("Mod(3,10)", Mod(3, 10)), ("Mod(10,25)", Mod(10, 25)), ("Mod(3,7)", Mod(3, 7)), ("GF(7)(3)", GF(7)(3)), ("GF(2)(1)", GF(2)(1)), ("z", z), ("w", w),
     ("6", 6), ("0", 0), ("3/2", 3/2)]
F = [v for v in V if "GF" in v[0] or v[0] in "zw"]
for n, u in V:
    for m, v in F:
        E("lcm(%s, %s)" % (n, m), lambda: lcm(u, v)); E("gcd(%s, %s)" % (n, m), lambda: gcd(u, v))
        if (n, m) != (m, n) and (n, u) not in F: E("lcm(%s, %s)" % (m, n), lambda: lcm(v, u)); E("gcd(%s, %s)" % (m, n), lambda: gcd(v, u))
