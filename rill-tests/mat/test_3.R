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
#-- mat3-35
chol2inv(diag(c(2, 3)), size = 1)
chol2inv(matrix(1:6, 3))
chol2inv(5)
chol2inv(matrix(c(1, 0, 1, 1e-10), 2))
#-- mat3-36
chol2inv(diag(c(2, 0)))
#-- mat3-37
chol2inv(diag(c(2, 3)), size = 3)
#-- mat3-38
chol2inv(matrix(1:6, 2))
#-- mat3-39
chol2inv(diag(c(2, 3)), size = 0)
#-- mat3-40
solve(diag(c(1, 2)), tol = 1)
#-- mat3-41
solve(diag(c(1, 2)), tol = 0.4)
solve(diag(2), foo = 1)
#-- mat3-42
solve(diag(2), matrix(numeric(0), 2, 0))
#-- mat3-43
solve(diag(2), LINPACK = TRUE)
#-- mat3-44
chol(diag(2), pivot = NA)
#-- mat3-45
chol(diag(2), pivot = FALSE)
det(diag(c(1e200, 1e200)))
det(diag(c(-1e200, 1e200)))
#-- mat3-46
diag()
#-- mat3-47
diag(matrix(1:4, 2), nrow = 3)
#-- mat3-48
diag(matrix(1:4, 2, dimnames = list(c("a", "b"), c("a", "b"))))
diag(matrix(1:6, 2, dimnames = list(c("a", "b"), c("a", "b", "c"))))
diag(matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))))
diag(numeric(0))
diag(x = NULL)
#-- mat3-49
diag(numeric(0), 2)
#-- mat3-50
typeof(outer(1:2, 1:3))
outer(c(50000L, 50001L), c(50000L, 50001L))
outer(2147483647L, 1L, "+")
#-- mat3-51
outer(c("a", "b"), 1:2)
#-- mat3-52
outer(c("a", "b"), 1:2, "+")
#-- mat3-53
c(-0, 1e20)
solve(matrix(c(1, 2, 0, 0, 1, 0, 0, 0, 2^-46), 3))
#-- mat3-54
det(foo = diag(c(1, 1)), x = diag(c(2, 3)))
chol(foo = diag(9), x = matrix(c(4, 2, 2, 3), 2))
#-- mat3-55
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("a", "b")))
diag(m, names = 0)
diag(m, names = 2)
diag(m, names = "T")
#-- mat3-56
chol(diag(2), pivot = 0)
#-- det-finite-past-lu-overflow
det(matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2)); sprintf("%.17g", det(matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2)))
#-- det-lu-cancellation
det(t(matrix(c(1, 1e17, 1, 0, 1, 0, 0, 1e75, 1), 3, 3))); det(matrix(c(1, 2, 2, 4), 2)); det(matrix(1:9, 3)); det(matrix(c(3, 1, 1, 1/3), 2)); det(matrix(c(1, 0.1, 10, 1), 2)); det(matrix(c(1e300, 1, 1, 1e-300), 2))
#-- det-lu-cancellation-blas
det(matrix(c(1, 1e17, 1, 0, 1, 0, 0, 1e75, 1), 3, 3))
#-- det-dots-unevaluated
x <- 0; det(matrix(1), x <- 2); x; det(matrix(c(2, 1, 1, 3), 2), log = FALSE)
#-- det-logarithm-twice
det(matrix(1), logarithm = FALSE)
#-- det-logarithm-twice-before-x
det({ cat("forced\n"); matrix(1) }, logarithm = FALSE)
#-- det-logarithm-twice-x-undefined
det(undefined_object, logarithm = FALSE)
#-- det-x-invisible-or-jump
det(invisible(matrix(7))); det(m <- matrix(2)); for (i in 1:2) { det({ break; matrix(1) }); cat("after\n") }; for (i in 1:2) { det({ next; matrix(1) }); cat("after\n") }; cat("done\n")
