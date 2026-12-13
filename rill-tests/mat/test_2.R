# Rill corpus: matrices core (matrix, t, %*%, crossprod, tcrossprod, cbind, rbind, matrix printing).
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).
#-- mat2-1
matrix(1:6, ncol = 2)
matrix(1:6, 2, byrow = TRUE)
#-- mat2-2
m <- matrix(1:6, 2)
attributes(m)
#-- mat2-3
matrix(1:5, 2)
#-- mat2-4
matrix(1:6, 4)
#-- mat2-5
matrix(1:6, 3, 3)
#-- mat2-6
matrix(c(1.5, 2, 3.25, 4), 2)
#-- mat2-7
matrix(c(-1.5, NA, 3, 1e-10), 2)
#-- mat2-8
matrix(c(1e10, 1, 2, 3), 2)
#-- mat2-9
matrix(c(TRUE, FALSE, TRUE, NA), 2)
#-- mat2-10
matrix(c("a", "bb", "ccc", NA), 2)
#-- mat2-11
matrix(1:40, 2)
#-- mat2-12
m <- matrix(1:4, 2, dimnames = list(c("r1", "r2"), c("x", "y")))
m
attributes(m)
#-- mat2-13
matrix(1:4, 2, dimnames = list(NULL, c("x", "y")))
matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))
#-- mat2-14
matrix(numeric(0), 0, 3)
matrix(1:3, 3, 0)
#-- mat2-15
matrix(7)
matrix(1:3)
#-- mat2-16
t(matrix(1:6, 2, dimnames = list(c("a", "b"), c("x", "y", "z"))))
t(1:3)
#-- mat2-17
matrix(1:6, 2) %*% matrix(1:6, 3)
#-- mat2-18
1:3 %*% 1:3
1:3 %*% t(1:3)
matrix(1:6, 2) %*% 1:3
#-- mat2-19
matrix(1:6, 2) %*% matrix(1:6, 2)
#-- mat2-20
crossprod(matrix(1:6, 2))
tcrossprod(matrix(1:6, 2))
crossprod(matrix(1:6, 2), matrix(1:4, 2))
#-- mat2-21
matrix(c(NA, 1, 2, 3), 2) %*% matrix(c(1, 0, 0, 1), 2)
#-- mat2-22
matrix(c(1.5, 2.5), 1) %*% matrix(c(2, 4), 2)
#-- mat2-23
cbind(a = 1:2, b = 3:4)
rbind(1:3, 4:6)
#-- mat2-24
cbind(1:3, 1:2)
#-- mat2-25
cbind(1:2, matrix(3:6, 2))
rbind(matrix(1:4, 2), 9:10)
#-- mat2-26
cbind(x = c(1.5, 2), y = c("a", "b"))
#-- mat2-27
x <- 1:2; y <- 3:4
cbind(x, y)
rbind(x, y)
#-- mat2-28
matrix(1:6, 2, dimnames = list(c("a", "b")))
#-- mat2-29
c(NaN, 1) %*% c(NA, 0)
c(NA, 1) %*% c(NaN, 0)
c(Inf, -Inf, NA) %*% c(1, 1, 1)
matrix(c(NA, NaN, 1, 2), 2) %*% matrix(1, 2, 2)
#-- mat2-30
crossprod(1, 1:3)
crossprod(matrix(1:3, 1), 1:2)
tcrossprod(1:3, matrix(1:6, 2))
tcrossprod(1:3, 1:2)
#-- mat2-31
crossprod(1:3, 1)
#-- mat2-32
cbind(integer(0), double(0))
rbind(integer(0), double(0))
cbind(NULL, integer(0))
cbind(a = NULL, b = integer(0))
cbind(1:2, integer(0))
#-- mat2-33
cbind(1, matrix(numeric(0), 0, 2))
rbind(1:2, matrix(numeric(0), 2, 0))
#-- mat2-34
cbind(1:4, matrix(1:2, 2))
#-- mat2-35
matrix(1:2, nrow = 0)
#-- mat2-36
matrix(1, -0.5, 2)
matrix(1, 2, -0.5)
matrix(1:6, 2.9)
matrix(1, 0, 2)
matrix(NA, 2, 0)
#-- mat2-37
matrix(1:3, 0, 5)
#-- mat2-38
matrix(numeric(0), 0, 0)
matrix(integer(0), 0, 0)
matrix(character(0), 0, 0)
tcrossprod(numeric(0))
#-- mat2-39
matrix(NA, 2, 0) %*% matrix(NA, 0, 3)
#-- mat2-40
matrix(1, -2147483647.5, 2)
#-- mat2-41
matrix(1, NaN, 2)
#-- mat2-42
matrix(1, nrow = -Inf, ncol = 0)
