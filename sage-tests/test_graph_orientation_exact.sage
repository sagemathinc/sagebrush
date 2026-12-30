# minimum_outdegree_orientation with exact weights: the least largest load, printed so that the choice among several best orientations doesn't matter
R = RealField(200)
def load(L):
    o = Graph(L).minimum_outdegree_orientation(by_weight=True)
    return max([R(sum([w for u, v, w in o.edges(sort=False) if u == x])) for x in o])
def row(name, L):
    print(name, load(L).n(digits=12), Graph(L).minimum_outdegree_orientation(by_weight=True).size())
T = lambda a, b: [(0,1,a),(0,2,a),(0,3,a),(1,2,b),(1,3,a)]
U = lambda a, b: [(0,1,a),(0,2,b),(0,3,a),(1,2,b),(1,3,a),(2,3,a)]
C = lambda n, a, b: [(i, (i+1)%n, a if i%2 else b) for i in range(n)]
K = lambda n, f: [(i,j,f(i,j)) for i in range(n) for j in range(i)]
row("sqrt(2), five edges", T(sqrt(2), sqrt(2)))
row("sqrt(2), K4", U(sqrt(2), sqrt(2)))
row("sqrt(2)*sqrt(3) beside sqrt(6)", T(sqrt(6), sqrt(2)*sqrt(3)))
row("(1+sqrt(2))^2 beside 3+2*sqrt(2)", T(3+2*sqrt(2), (1+sqrt(2))^2))
row("the same, K4", U(3+2*sqrt(2), (1+sqrt(2))^2))
row("exp(log(2)) beside 2", T(2, exp(log(2))))
row("sin(1)^2+cos(1)^2 beside 1", T(1, sin(1)^2+cos(1)^2))
row("the same, K4", U(1, sin(1)^2+cos(1)^2))
row("log(6) beside log(2)+log(3)", T(log(6), log(2)+log(3)))
row("pi, five edges", T(pi, pi))
row("pi beside pi*(pi+1)-pi^2", U(pi, pi*(pi+1)-pi^2))
row("e and pi, K4", U(e, pi))
row("AA(sqrt(2)), five edges", T(AA(2).sqrt(), AA(2).sqrt()))
row("AA(sqrt(2)) beside sqrt(2)", T(AA(2).sqrt(), sqrt(2)))
row("AA(2).sqrt()*AA(3).sqrt() beside sqrt(6)", U(sqrt(6), AA(2).sqrt()*AA(3).sqrt()))
row("cycle, pi and e", C(6, pi, e))
row("cycle, sqrt(5+2*sqrt(6)) beside sqrt(2)+sqrt(3)", C(5, sqrt(5+2*sqrt(6)), sqrt(2)+sqrt(3)))
row("path, sqrt(2) and 1", [(0,1,sqrt(2)),(1,2,1),(2,3,sqrt(2))])
row("star, log(2) and pi", [(0,1,log(2)),(0,2,pi),(0,3,log(2))])
row("K5, square roots", K(5, lambda i, j: sqrt(i+j+1)))
row("K5, square roots in AA", K(5, lambda i, j: AA(i+j+1).sqrt()))
row("K5, multiples of pi", K(5, lambda i, j: (i+j)*pi))
row("K4, sums with e", K(4, lambda i, j: e + i*j))
row("K4, 2^(1/3) and 4^(1/3)", U(2^(1/3), 4^(1/3)))
row("equal rationals, K6", K(6, lambda i, j: 2/3))
