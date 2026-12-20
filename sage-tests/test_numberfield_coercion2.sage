# Codex final round on #19784: equality across AA[t]/QQbar[t], and relative elements against constant multivariate polynomials (outputs from Sage 10.10)
t = AA['t'].gen()
f = t^2 - 2
g = f.change_ring(QQbar)
print((f == g, g == f))
print((t^2 - 2 == (t^2 - 1).change_ring(QQbar), AA['s'].gen() == QQbar['t'].gen()))
X = QQ['X'].gen()
K = NumberField(X^2 - 2, 'u')
L = K.extension(X^2 - 3, 'v')
v = L.gen()
p, q = QQ['p,q'].gens()
h = (v + p) - p
print((h, v == h, h == v))
h2 = v*(p + 1) - v*p
print((h2, v == h2, h2 == v))
print((v == p, p == v))
