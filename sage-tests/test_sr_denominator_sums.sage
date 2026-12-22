# matrix(SR).denominator() of sums that factor() leaves uncombined, such as 1/x - 1.
var('x y')
for s in [1/x, -1/x, 2/x, 1/(2*x), 1/(x+1), -1/(x+1), 1/(x*y), 1/(x^2-1), 1/(x-1), y/x, 1/x^2, 1/(x+y), 1/(y+1), 1/sin(x)]:
    d = matrix(SR, [[s - 1]]).denominator()
    print(s - 1, '|', d, '|', bool((d*(s - 1)).expand().simplify_full() == (d*s - d).simplify_full()))
# The same sums inside a power or product.
for e in [1/(1/x - 1), 1/(y/x - 1), -1/(1/x + 1), y/(1/x - 1), 1/(1/x - 1)^2, x/(1/(x + 1) - 1), 1/(x*(1/y - 1)), 1/(1/x - 1) + 1, 1/(1/sin(x) - 1)]:
    print(e, '|', matrix(SR, [[e]]).denominator())
print(matrix(SR, [[1/x - 1, 0], [0, 1]]).inverse().denominator())
