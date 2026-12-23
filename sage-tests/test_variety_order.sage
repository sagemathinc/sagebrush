R.<u,v> = QQ[]
print(R.ideal(u-v, (v+5)*(2*v+3)*(3*v-4)*(3*v+1)).variety())
print(R.ideal(v*(2*v+3)*(2*v-3), u^2-4, v*(u-2)).variety())
print(R.ideal((u-2)^2*(3*u-7), v^2-1).variety())
K.<b> = QuadraticField(3)
print(R.ideal(u+2*v, (v^2-3)*(v^2-5)).variety(K))
print(R.ideal(u^2-v, v^2-3).variety(K))
L.<c> = QQ[sqrt(3+sqrt(5))]
A = R.ideal(v^4-6*v^2+4, u^2+v^2-6)
W = A.variety(L)
print(W)
assert len(W) == 8 and all(f(p[u],p[v]) == 0 for p in W for f in A.gens())
