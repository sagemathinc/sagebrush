# Rill corpus: arithmetic, comparison and logic operators on matrices: dim and dimnames kept, R's array rules.
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- mat-arith-same
m <- matrix(1:4, 2); m * m; m + m; m - m; m / m; m ^ 2; m %% 3L; m %/% 2L
#-- mat-arith-double
m <- matrix(c(1.5, -2, 0, 4), 2); m * 2; 2 / m; m - 0.5; m %% 1
#-- mat-unary
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); -m; !m; -matrix(c(1.5, NA, -0, 2), 2)
#-- mat-compare
m <- matrix(1:4, 2); m > 2; m == t(m); m != 2L; m <= c(1, 4); 3 >= m
#-- mat-logic
m <- matrix(c(TRUE, FALSE, NA, TRUE), 2); m & TRUE; m | c(FALSE, NA); !m; matrix(0:3, 2) & m
#-- mat-strings-compare
m <- matrix(c("a", "b", "c", "d"), 2); m == "a"; m < "c"; "b" >= m
#-- mat-dimnames-first
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); n <- matrix(5:8, 2, dimnames = list(c("p", "q"), NULL)); m + n; n + m; m + matrix(1:4, 2); matrix(1:4, 2) + m
#-- mat-vector-recycle
m <- matrix(1:6, 2); m + 1:2; 1:2 + m; m * c(a = 1, b = 10); m + 1:3; m - 1L
#-- mat-vector-warn
m <- matrix(1:4, 2); m + 1:3
#-- mat-vector-names-dropped
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)); m + c(p = 1, q = 2, r = 3, s = 4); c(p = 1, q = 2, r = 3, s = 4) + m; c(a = 1) * m
#-- mat-error-longer
m <- matrix(1:4, 2); m + 1:8
#-- mat-error-longer-first
m <- matrix(1:4, 2); 1:8 + m
#-- mat-error-longer-compare
m <- matrix(1:4, 2); m > 1:8
#-- mat-error-longer-logic
m <- matrix(1:4, 2); m | 1:8
#-- mat-error-nonconformable
m <- matrix(1:4, 2); m + matrix(1:6, 2)
#-- mat-error-nonconformable-transposed
m <- matrix(1:6, 2); m * matrix(1:6, 3)
#-- mat-error-nonconformable-compare
m <- matrix(1:4, 2); m == matrix(1:6, 2)
#-- mat-error-nonconformable-logic
m <- matrix(1:4, 2); m & matrix(TRUE, 1, 4)
#-- mat-error-type-first
matrix("a", 2, 2) + matrix(1, 3, 3)
#-- mat-error-type-logic
matrix("a", 2, 2) & matrix(TRUE, 3, 3)
#-- mat-error-type-complex-compare
matrix(1i, 2, 2) < matrix(1, 3, 3)
#-- mat-zero-length
m <- matrix(1:4, 2); m + numeric(0); m + NULL; z <- matrix(numeric(0), 0, 3); z + 1; z + 1:2; z * z
#-- mat-error-zero-nonconformable
matrix(numeric(0), 0, 3) + matrix(numeric(0), 3, 0)
#-- mat-overflow
m <- matrix(c(2147483647L, 1L, 1L, 1L), 2); m + 1L
#-- mat-na
m <- matrix(c(1, NA, NaN, 4), 2); m + 1; m * c(NA, 1); m > 2
#-- mat-complex
m <- matrix(c(1+1i, 2, 3i, 4), 2); m * 2; m + m; m * 1i
#-- mat-complex-recycle-warn
m <- matrix(1:4, 2); m + 1:3 * 1i
#-- mat-matprod-dimnames
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); (m + 1) %*% m; t(m * 2); t(m) %*% (m > 1)
#-- mat-chain
m <- matrix(1:6, 3, dimnames = list(NULL, c("u", "v"))); (m - 1) * 2 + m %% 2; -(m / 2) > 1
#-- names-unchanged
x <- c(a = 1, b = 2); y <- c(p = 3, q = 4, r = 5, s = 6); x + y; y + x; -x; !c(a = TRUE)
#-- mat-one-recycle-array-vector
matrix(1L, 1, 1) + 1:2
#-- mat-one-recycle-vector-array
1:2 * matrix(2, 1, 1)
#-- mat-one-recycle-names-dropped
matrix(1L, 1, 1) + c(a = 1, b = 2)
#-- mat-one-plain
matrix(1L, 1, 1) + 5; matrix(1L, 1, 1) + integer(0)
#-- mat-error-one-compare
matrix(1L, 1, 1) > 1:2
#-- mat-error-one-logic
matrix(TRUE, 1, 1) & c(TRUE, FALSE)
#-- mat-error-longer-warn
m <- matrix(1:4, 2); m + 1:5
#-- mat-error-longer-warn-compare
m <- matrix(1:4, 2); 1:5 < m
#-- mat-error-complex-mod-first
matrix(1i, 2, 2) %% 1:8
#-- mat-error-complex-order-first
matrix(1i, 2, 2) < 1:8
#-- mat-complex-empty-compare
complex(0) < 1; matrix(complex(0), 0, 3) < 1; 1i < complex(0)
#-- mat-complex-logic
matrix(1i, 2, 2) & TRUE; !matrix(c(0i, 1i), 1, 2); c(NA_complex_, 1i) | FALSE
#-- mat-dimnames-all-null-first
matrix(1:4, 2, dimnames = list(NULL, NULL)) + matrix(1:4, 2, dimnames = list(NULL, c("x", "y")))
#-- mat-one-recycle-vector-first-names
c(a = 1L, b = 2L) + matrix(1L, 1, 1); matrix(1L, 1, 1) * c(a = 1L, b = 2L)
#-- mat-error-complex-mod-warn
m <- matrix(1i, 2, 2); m %% 1:5
#-- mat-error-complex-order-warn
m <- matrix(1i, 2, 2); 1:5 < m
#-- mat-error-complex-mod-one-recycle
matrix(1i, 1, 1) %% 1:2
#-- mat-one-recycle-overflow
m <- matrix(2147483647L, 1, 1); m + 1:2
#-- recycle-names-reuse
v <- c(a = 1L, b = 2L)
v + matrix(1L, 1, 1)
(v) + matrix(1L, 1, 1)
v[1:2] + matrix(1L, 1, 1)
(v * 1L) + matrix(1L, 1, 1)
c(a = 1L, b = 2L) + matrix(1, 1, 1)
c(a = 1, b = 2) + matrix(1L, 1, 1)
c(a = TRUE, b = FALSE) + matrix(1L, 1, 1)
#-- complex-after-warning-compare
z <- c(1i, 2i)
(1:3 + 1:2) < z
#-- complex-after-warning-mod
z <- c(1i, 2i)
(1:3 + 1:2) %% z
#-- recycle-names-complex
v <- c(a = 1L, b = 2L)
names(c(a = 1L, b = 2L) + matrix(1i, 1, 1))
names(v + matrix(1i, 1, 1))
w <- c(a = 1i, b = 2i)
names(w + matrix(1i, 1, 1))
names(c(a = 1i, b = 2i) + matrix(1, 1, 1))
names(c(a = TRUE, b = FALSE) + matrix(1i, 1, 1))
