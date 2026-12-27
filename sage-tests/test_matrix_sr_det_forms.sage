# Determinants over SR whose expansion multiplies equal factors under a minus sign: they are one power, as in Sage 10.10.
y = SR.var('y'); f = [x + 1, x + y, x^2 - 1, sqrt(x) + 1, sin(x), exp(x) + 1, I*x + 1, 3]
for a in f:
    print(matrix([[0*x, a], [a, 0]]).det(), '|', matrix(SR, [[0, a, 0], [a, 0, a], [0, a, 1]]).det(), '|', matrix(SR, [[x + y, a], [a, x + y]]).det(), '|', matrix(SR, [[0, a], [(x + 1)^2, 1]]).det())
print(matrix(SR, [[0, x + 1], [1/(x + 1), 1]]).det(), matrix(SR, [[0, x + 1], [x*(x + 1), 1]]).det(), matrix(SR, [[0, x + 1], [(x + 1)/y, 0]]).det())
# The same where an entry has the minus sign already: x + 1 and -x - 1 are one factor up to the sign.
p = x + 1
for M in ([[0, p], [-p, 0]], [[0, -p, 0], [-p, 0, 0], [0, 0, -1]], [[0, p], [p, 0]], [[0, 1/p], [-p, 0]], [[0, -1/p], [p, 0]], [[1, p], [-p, -p^2]], [[0, y*p], [-p*sin(x), 1]], [[0, 1 - x], [x - 1, 0]], [[0, p^2], [-p, 0]], [[0, -p], [1/p^2, 0]], [[1, -p], [p, -p^2]]):
    d = matrix(SR, M).det()
    print(d, d.degree(x) if d == 1 else '', d.variables())
# Only in the whole determinant: a term with t^2 cancels t*t, and one sign alone, or a complex coefficient, stays as written.
t = 1 - x; q = -I*x - 1
for M in ([[t, t^2 - 1], [1, t]], [[t, t^2 + 1], [1, t]], [[t, t^2 - 1], [-1, -t]], [[1/t, -1], [1, -t]], [[t, t*(-t) - 1], [1, -t]], [[0, (-x - 1)^2], [p, 0]], [[0, (-x - 1)^y], [p, 0]], [[q, q, q], [0, q, q], [0, q, 0]], [[x + I, 0], [1, -x - I]]):
    d = matrix(SR, M).det()
    print(d, d in ZZ)
d = matrix(SR, [[-p, p, -p, -p], [1/p, -p, I, 1/p], [I, p, 1/p, -p], [p, -p, I, I]]).det(); print(d)
