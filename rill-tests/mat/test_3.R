# Rill corpus: matrix algebra (solve, det, chol, chol2inv, diag, outer).
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- mat3-1
solve(matrix(c(2, 1, 1, 3), 2))
#-- mat3-2
a <- matrix(c(4, 2, 7, 6), 2)
solve(a, c(1, 2))
solve(a, matrix(1:4, 2))
#-- mat3-3
solve(matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3))
#-- mat3-4
solve(matrix(c(1, 2, 2, 4), 2))
#-- mat3-5
solve(matrix(c(1, 1, 1, 1 + 1e-17), 2))
#-- mat3-6
solve(matrix(1:6, 2))
#-- mat3-7
solve(matrix(1:4, 2), 1:3)
#-- mat3-8
solve(5)
solve(matrix(4))
#-- mat3-9
det(matrix(c(1, 2, 3, 4), 2))
det(matrix(c(1, 2, 2, 4), 2))
det(matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3))
#-- mat3-10
det(matrix(1:6, 2))
#-- mat3-11
det(matrix(7))
det(matrix(numeric(0), 0, 0))
#-- mat3-12
chol(matrix(c(4, 2, 2, 3), 2))
#-- mat3-13
chol(matrix(c(1, 2, 2, 1), 2))
#-- mat3-14
chol2inv(chol(matrix(c(4, 2, 2, 3), 2)))
#-- mat3-15
diag(3)
diag(c(1.5, 2, 3))
diag(2, 3)
diag(1, 2, 3)
#-- mat3-16
diag(matrix(1:9, 3))
diag(matrix(1:6, 2))
#-- mat3-17
diag(c(a = 1, b = 2))
diag(0)
#-- mat3-18
outer(1:3, 1:3)
outer(1:2, 1:3, "+")
outer(1:3, 2:3, "^")
#-- mat3-19
outer(c(a = 1, b = 2), c(x = 10, y = 20, z = 30))
#-- mat3-20
x <- c(1.5, 2.25)
outer(x, x)
#-- mat3-21
solve(matrix(c(NA, 1, 2, 3), 2))
#-- mat3-22
solve(matrix(c(1, 1, 1, 1 + 1e-15), 2))
#-- mat3-23
solve(matrix(c(1, 2, 3, 4, 5, 6, 7, 8, 9), 3))
#-- mat3-24
solve(matrix(c(1e-20, 0, 0, 1), 2))
#-- mat3-25
solve(matrix(c(1, 1, 1, 1 + 1e-12), 2))
#-- mat3-26
diag(NaN)
#-- mat3-27
diag(-1)
#-- mat3-28
diag(NA)
#-- mat3-29
diag(2.7)
diag(c(1, 2), nrow = 2.5)
diag(TRUE, 2)
#-- mat3-30
solve(matrix(numeric(0), 0, 0))
#-- mat3-31
chol(matrix(numeric(0), 0, 0))
#-- mat3-32
chol2inv(matrix(numeric(0), 0, 0))
#-- mat3-33
diag(1, Inf)
#-- mat3-34
diag(matrix(numeric(0), 0, 3))
outer(numeric(0), 1:3)
outer(1:2, 1:3, "%%")
