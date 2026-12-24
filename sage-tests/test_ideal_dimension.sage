# The dimension of an ideal in many variables: no enumeration of the subsets of the variables.
R = PolynomialRing(GF(2), 24, 'x')
x = R.gens()
print(R.ideal(x).dimension(), R.ideal(x[:12]).dimension(), R.ideal(0).dimension(), R.ideal(1).dimension())
print(R.ideal([x[i]*x[i+1] for i in range(23)]).dimension())
print(R.ideal([x[i]*x[(i+1) % 23] for i in range(23)]).dimension())
print(R.ideal([m for i in range(8) for m in (x[3*i]*x[3*i+1], x[3*i+1]*x[3*i+2], x[3*i]*x[3*i+2])]).dimension())
print(R.ideal([x[i]*x[j] for i in range(12) for j in range(12, 24)]).dimension())
print(R.ideal([x[i]*x[i+1]*x[i+2] for i in range(22)]).dimension())
S = PolynomialRing(QQ, 6, 'y')
set_random_seed(0)
y = S.gens()
E = [[0,1,2],[1,3],[2,4,5],[0,5],[3,4],[1,2,5],[0,3,4],[2,3]]
print([S.ideal([prod(y[i] for i in e) for e in E[:k]]).dimension() for k in range(1, 9)])
print([S.ideal([prod(y[i]^2 for i in e) for e in E[k:]]).dimension() for k in range(8)])
T.<a,b,c> = QQ[]
print(T.ideal(a*c - b^2, a^3 - c).dimension(), T.ideal(a^2 + b^2 + c^2 - 1).dimension(), T.ideal(a*b, a*c).dimension())
