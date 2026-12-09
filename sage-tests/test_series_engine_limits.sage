# Past the engine's own limits (4096-bit coefficients, 131072 terms, its exponent and output bounds) an exact
# series product or power is still answered, as Sage's (Codex review of #6707: they raised ValueError)
Z.<t> = PowerSeriesRing(ZZ)
Q.<s> = PowerSeriesRing(QQ)
z = Z([1] + [0] * 30 + [1])
q = Q(z.list())
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
a = Z([2^4096] + [0] * 30 + [1])
show("big coefficient product", lambda: ((a * z)[0] == 2^4096, (a * z)[62], (a * z).prec()))
show("big coefficient square", lambda: ((a ^ 2)[0] == 2^8192, (a ^ 2)[62]))
show("discarded rational term", lambda: ((q.add_bigoh(32) * Q(q.list() + [1 / 2^4096]))[31], (q.add_bigoh(32) * Q(q.list() + [1 / 2^4096])).prec()))
show("long precision square", lambda: ((z.add_bigoh(131073) ^ 2).prec(), (z.add_bigoh(131073) ^ 2)[62]))
show("exponent 3000", lambda: (z.add_bigoh(32) ^ 3000)[31])
show("exponent 2^64", lambda: (q.add_bigoh(32) ^ (2^64))[31])
Q70.<w> = PowerSeriesRing(QQ, default_prec=70)
a70 = Q70([1] + [0] * 30 + [2^4096]).add_bigoh(32)
b70 = Q70([1] + [0] * 30 + [2^4097] + [0] * 30 + [2^8192])
show("negative power", lambda: ((a70 ^ -2).prec(), (a70 ^ -2)[31] == -2^4097))
show("rational power", lambda: ((b70 ^ (1/2)).prec(), (b70 ^ (1/2))[31] == 2^4096))
