# binomial() of a symbol and a large order: the product Sage prints, made in a time that grows with its length
var('x y')
for n, k in ((SR(x), 1000), (x + y, 300), (x^2 + 1, 250), (sqrt(2) + x, 200)):
    s = str(binomial(n, k)); print(len(s), s[-60:] if n in (x, x^2 + 1) else s[:60])
print(binomial(x, 1500).subs(x=1600) == binomial(1600, 1500), binomial(x + 1/2, 400).subs(x=1/2))
