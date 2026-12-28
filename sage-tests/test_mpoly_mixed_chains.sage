# Chains of three operands and more from two rings that hold the same variables in different groups: QQ[s, x, y, z],
# QQ[s][x, y], QQ(s)[x, y], QQ[s, x][y, z], QQ[s][x].  Whether the result is the fraction
# that the same chain gives in QQ(s, x, y, z), and for the first ones the result and its parent.
def groups(K):
    F, N, P, M, T, H = K['s,x,y,z'], K['s']['x,y'], Frac(K['s'])['x,y'], K['s', 'x']['y', 'z'], K['s']['x'], K['s,x']
    return [dict(zip('sxyz', F.gens())), dict(zip('sxy', (N(N.base_ring().gen()),) + N.gens())),
            dict(zip('sxy', (P(P.base_ring().gen()),) + P.gens())), dict(zip('sxyz', tuple(M(g) for g in M.base_ring().gens()) + M.gens())),
            dict(zip('sx', (T(T.base_ring().gen()), T.gen()))), dict(zip('sx', H.gens()))]

def flat(v, G):
    P = v.parent()
    if P.is_field() and hasattr(P, 'ring'):
        return flat(v.numerator(), G)/flat(v.denominator(), G)
    if P is QQ or P is ZZ or P is GF(5):
        return Frac(G)(v)
    r = Frac(G)(0)
    for e, c in (v.dict() if hasattr(v, 'dict') else dict(enumerate(v.list()))).items():
        m = flat(c, G)
        for g, k in zip(P.gens(), tuple(e) if hasattr(e, '__len__') else (e,)):
            m *= G(str(g))^int(k)
        r += m
    return r

SHOWN = [("FN", "1/X + s + s"), ("FN", "s + 1/X + x"), ("FN", "(1/X + z)*z"), ("FN", "1/X + z - s*X"),
         ("FN", "1/X + z + 1/z"), ("FN", "s - Y/Y"), ("FN", "(X + z)/(Y + s) - X/(y + S)"), ("HN", "1/x + Y - 1/X"),
         ("HN", "(1/x + Y)*Y*x"), ("HF", "(1/s + 1/X)*x*S"), ("MP", "X + y - x - Y"),
         ("MP", "(X + z)*x - (X + z)*X"), ("TF", "1/x + Y"), ("TF", "(1/x)/(1/Y) + x"), ("TF", "1/S - 1/x + s"),
         ("TP", "1/x + 1/Y + S"), ("NM", "(1/y + X)*Z - s"), ("MF", "(y/z + 1/X)*Z")]
VALUES = [("FN", "(1/X + z)/(1/x - z)"), ("FN", "(z - 1/Y)^2 - z^2"), ("HF", "1/x*Y + Z"), ("MP", "1/X + z - 1/x"),
          ("MP", "x/(X + 1) + X/(x + 1)"), ("TF", "Y/(1/x) - S"), ("TM", "x - 1/(Z + 1)"), ("TM", "(Z + Y)/x*s"),
          ("TM", "(1/x - X - Z)*x^2"), ("TN", "1/x + X*Y - s"), ("NM", "Y/Z - 1/x"), ("HP", "x/Y - 1/(s + X)"),
          ("HM", "(1/s - Y)/x + Z"), ("TH", "1/x + X - 1/X")]
for K in (QQ, GF(5)):
    G = K['s,x,y,z']
    rings = dict(zip("FNPMTH", groups(K)))
    for pair, text in SHOWN + VALUES:
        names = dict(rings[pair[0]])
        names.update((v.upper(), g) for v, g in rings[pair[1]].items())
        r = eval(text.replace("^", "**"), names)
        w = eval(text.replace("^", "**"), {**{v: Frac(G)(v) for v in 'sxyz'}, **{v.upper(): Frac(G)(v) for v in 'sxyz'}})
        print(pair, "|", text, "|", flat(r, G) == w, *(("|", r, "|", r.parent()) if (pair, text) in SHOWN else ()))
s, x, y, z = QQ['s,x,y,z'].gens(); X = QQ['s']['x,y'].gen()
print(sum([1/X, s, z]), prod([1/X, z, X]), 1/X + z == z + 1/x, 1/X + z != z + 1/x)
