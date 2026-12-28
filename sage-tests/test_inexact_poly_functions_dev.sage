# The functions xgcd and inverse_mod over real and complex fields compute exactly, as the methods do
for K in (RR, RDF, CC, CDF, RealField(100), ComplexField(80)):
    x = K['x'].gen(); r, t = prod(x-a for a in (1/2,1/4,3,7)), prod(x-a for a in (1/2,1/4,5,11))
    print(xgcd(r,t)[0], xgcd(r,t) == r.xgcd(t), gcd(r,t), lcm(x-1/2, x^2-1/4))
x = RR['x'].gen(); print(inverse_mod(x^2 - 3*x + 9/4, x^2 - 5*x + 6), RDF['x'].gen().inverse_mod(RDF['x'].gen()^2 - 5*RDF['x'].gen() + 6))
c = matrix(RR, [[0]]).charpoly(); print(c, c.is_gen(), c.parent().gen().is_gen(), (c + 1).is_gen())
print([f.is_squarefree() for f in ((x-0.1)^2, (x-1/2)^2)])
