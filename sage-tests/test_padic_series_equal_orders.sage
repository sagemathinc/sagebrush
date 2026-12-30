# == of power and Laurent series over Zp, Qp and their extensions: in both orders, and again after other comparisons.
y = QQ['y'].gen()
Bs = {"Zp": Zp(3,4), "Qp": Qp(3,4), "Zq": Zq(9,4,names='u'), "Qq": Qq(9,4,names='t'), "Ze": Zp(3,4).extension(y^2-3,names='e'), "Zq3": Zq(9,3,names='v'), "ZZ": ZZ, "QQ": QQ, "GF3": GF(3)}
S = {(n, l): (LaurentSeriesRing if l else PowerSeriesRing)(B, 'z') for n, B in Bs.items() for l in (0, 1)}
def both(f, g):
    return "".join(str(bool(r))[0] for r in (f == g, g == f, f != g, g != f))
def answers(a, la, b, lb):
    z, w = S[a, la].gen(), S[b, lb].gen()
    return " ".join(both(f, g) for f, g in ((1+z+O(z^3), 1+w+O(w^3)), (1+z+O(z^3), 1+w), (1+z, 1+w+O(w^3)), (1+z+O(z^3), 2+w+O(w^3)), (1+z, 2+w), (z-z, w+1)))
pairs = [(a, b) for a in ("Zp","Qp","Zq","Qq","Ze") for b in ("Zp","Qp","ZZ","QQ")] + [("Zq3","Zp"), ("Zq3","Qp"), ("Zq","Ze"), ("Zq","GF3")]
first = {}
for a, b in pairs:
    for la, lb in ((0,1), (1,0), (1,1)):
        first[a,la,b,lb] = answers(a, la, b, lb)
        print(a, la, b, lb, first[a,la,b,lb])
# the same questions in the other order of the pairs, after all the others
print(all(answers(*k) == v for k, v in reversed(list(first.items()))))
R, T = S["Zq",0], S["Zq3",0]
print([PowerSeriesRing(QQ[v], 'z')(1) in R for v in ("a", "a,b")], T.gen() == S["Zp",0].gen(), S["Zp",0].gen() == T.gen(), S["GF3",0](0) == R(0), R(0) == S["GF3",0](0))
