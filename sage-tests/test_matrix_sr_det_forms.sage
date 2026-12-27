# Determinants over SR whose expansion multiplies equal factors under a minus sign: they are one power, as in Sage 10.10.
y = SR.var('y'); f = [x + 1, x + y, x^2 - 1, sqrt(x) + 1, sin(x), exp(x) + 1, I*x + 1, 3]
for a in f:
    print(matrix([[0*x, a], [a, 0]]).det(), '|', matrix(SR, [[0, a, 0], [a, 0, a], [0, a, 1]]).det(), '|', matrix(SR, [[x + y, a], [a, x + y]]).det(), '|', matrix(SR, [[0, a], [(x + 1)^2, 1]]).det())
print(matrix(SR, [[0, x + 1], [1/(x + 1), 1]]).det(), matrix(SR, [[0, x + 1], [x*(x + 1), 1]]).det(), matrix(SR, [[0, x + 1], [(x + 1)/y, 0]]).det())
