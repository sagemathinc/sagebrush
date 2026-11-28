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
