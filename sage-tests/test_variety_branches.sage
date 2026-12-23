# Sage 10.10. Compare whole lifts, including conjugates and repeated roots.
R.<x,y> = QQ[]
for F in (AA, QQbar):
    for m in (1, 2):
        W = R.ideal((x-y)^m*(x+y-1), (y^2-2)^m).variety(F)
        print([p[x] == p[y] for p in W])
    W = R.ideal((x-y)*(x-1), y^2-2).variety(F)
    print([p[x] == p[y] for p in W])
T.<t> = QQ[]
K.<a> = QuadraticField(2)
L.<b> = QuadraticField(-2)
M.<c> = NumberField(t^3-2)
N.<d> = CyclotomicField(5)
for F in (K, L, M, N):
    S.<u,v> = F[]
    r = F.gen()
    print([p[v] for p in S.ideal(u-v, (v-r)^2*(v+r)).variety()])
    print([p[v] for p in S.ideal(u-v, v*(v-r)*(v+r)^2).variety()])
    print([p[v] for p in S.ideal(u-v, (v-r)^2*(v-r-1)).variety()])
    print([(p[v], p[u]) for p in S.ideal((u-v)^2*(u+v-1), (v-r)^2*(v+r)).variety()])
for g in (y*(y^2-2), (y-2)*(3*y-7), y*(y^2-2)^2):
    print([p[y] for p in R.ideal(x-y, g).variety(K)])
print(R.ideal(x^2-1, y^2-2).variety(K))
W = R.ideal(x^2-y, y^2-2).variety(QQbar)
print([p[y] == QQbar(2).sqrt() for p in W])
print([p[x].imag() < 0 for p in W])
J = R.ideal(x-y, y^2-2)
p = J.variety(K)[0]
print(sum(k*c for k,c in p.items()))
for F in (K, AA, QQbar, RR, CC):
    p = J.variety(F)[0]
    print(all(k.parent().base_ring() == F for k in p), 'x' in p, p['x'] == p[x])
print([str(p[y]) for p in R.ideal(x^2-1, y^2+1).variety(QQbar)])
