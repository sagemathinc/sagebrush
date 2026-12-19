# A univariate polynomial from {exponent: coefficient}: which keys each base ring takes, as Sage 10.10
# (True everywhere; rationals, one-element tuples and floats by ring; Codex's review of #11295)
def show(label, f):
    try:
        r = f()
        print(label, r, "|", parent(r))
    except Exception as e:
        print(label, type(e).__name__)
K = NumberField(QQ['t']('t^2-2'), 'a')
for B in (K, QQ, ZZ, GF(7), GF(9, 'b'), RR):
    S = B['x']
    show("%s 2" % B, lambda: S({QQ(2): 1}))
    show("%s 1/2" % B, lambda: S({QQ(1)/2: 1}))
    show("%s 5/2" % B, lambda: S({QQ(5)/2: 1}))
    show("%s True" % B, lambda: S({True: 1}))
    show("%s (2,)" % B, lambda: S({(2,): 1}))
    show("%s 1.0" % B, lambda: S({1.0: 1}))
