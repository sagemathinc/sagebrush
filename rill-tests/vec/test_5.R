#-- sub-grow
x <- 1:5
x[8] <- 10L
x
typeof(x)
#-- sub-coerce
x <- 1:3; x[2] <- 2.5; x
x <- c(1, 2); x[2] <- "a"; x
x <- c(TRUE, FALSE); x[1] <- 3L; x
x <- 1:3; x[2:3] <- c(1+1i, 2); x
#-- sub-names
x <- c(a = 1, b = 2)
x["c"] <- 3
x
x[5] <- 9
x
x <- c(b = 2, a = 1); x[c("a", "a")] <- c(5, 6); x
#-- sub-index-kinds
x <- 1:6; x[c(TRUE, FALSE)] <- 0L; x
x <- 1:5; x[-1] <- 0L; x
x <- 1:4; x[] <- 7L; x
x <- 1:3; x[0] <- 5L; x
x <- 1:3; x[1.9] <- 0L; x
x <- 1:3; x[-5] <- 0L; x
#-- sub-recycle
x <- 1:6; x[1:4] <- c(10L, 20L); x
#-- sub-recycle-warning
x <- 1:6; x[1:4] <- 1:3; x
#-- sub-null
x <- NULL; x[3] <- 1; x
#-- sub-copy-on-modify
x <- c(1, 2, 3)
y <- x
y[1] <- 100
x
y
#-- sub-condition
x <- c(1, 2, 3); x[x > 1] <- 0; x
x <- c(1, NA, 3); x[is.na(x)] <- 0; x
#-- sub-na-index
x <- 1:3; x[NA] <- 1L; x
x <- 1:3; x[2] <- NA; x; typeof(x)
#-- sub-error-na
x <- 1:3; x[c(1, NA)] <- 1:2
#-- sub-error-zero-length
x <- 1:3; x[2] <- integer(0)
#-- sub-error-null
x <- 1:3; x[2] <- NULL
#-- sub-error-negative
x <- 1:3; x[c(-1, 2)] <- 0L
#-- sub-error-unchanged
x <- 1:3
x[c(1, NA)] <- 4:5
#-- sub-error-not-found
y[1] <- 2
#-- sub2
x <- 1:3; x[[2]] <- 9L; x; x[[5]] <- 1L; x
x <- c(a = 1); x[["b"]] <- 2; x
x <- 1:3; x[["z"]] <- 1L; x
#-- sub2-error-length
x <- 1:3; x[[2]] <- 1:2
#-- sub2-error-zero
x <- 1:3; x[[0]] <- 1L
#-- names-assign
x <- 1:3
names(x) <- c("p", "q", "r")
x
names(x)[2] <- "Q"
x
names(x) <- NULL
x
#-- names-assign-short
x <- 1:3; names(x) <- c("a", "b"); x
#-- names-assign-numbers
x <- c(1, 2); names(x) <- 1:2; x; names(x)
#-- sub-value-returned
x <- 1:3
print(x[2] <- 5L)
(x[3] <- 7L)
x
#-- subassign-mixed
x <- 1:3; x[5] <- 9L; x; y <- c(a = 1, b = 2); y["c"] <- 3; y; y[c("a", "d")] <- c(10, 40); y; z <- 1:6; z[c(TRUE, FALSE)] <- 0L; z; z[-1] <- 7L; z
v <- c(1, 2, 3); v[2] <- "a"; v; w <- 1:3; w[2] <- 2.5; w; u <- 1:3; u[NA] <- 5L; u; t <- 1:4; t[c(1, NA)] <- 0L; t; q <- 1:3; q[0] <- 9L; q; r <- 1:3; r[[2]] <- 20L; r
s <- c(a = 1); s[["b"]] <- 2; s; n <- 1:3; names(n) <- c("x", "y"); n; names(n) <- NULL; n; m <- 1:3; m[4:6] <- 1:2; m
#-- subassign-zero-length-value
x <- 1:3; x[0] <- integer(0); x; x[0] <- character(0); x; typeof(x); y <- integer(0); y[2] <- integer(0); y; z <- NULL; z[2] <- integer(0); z
w <- 1:3; w[FALSE] <- integer(0); w; v <- 1:3; v[-(1:3)] <- integer(0); v; u <- NULL; u[0] <- character(0); u; t <- integer(0); t[] <- integer(0); t
#-- subassign-error-zero-length-selected
x <- 1:3; x[c(TRUE, FALSE)] <- integer(0)
#-- subassign-error-zero-length-na
x <- 1:3; x[NA] <- integer(0)
#-- subassign-error-zero-length-type
x <- integer(0); x[2] <- character(0)
#-- subassign-logical-grow
x <- 1:3; x[c(FALSE, FALSE, FALSE, FALSE)] <- 9L; x; y <- integer(0); y[c(TRUE, FALSE)] <- 9L; y; z <- c(a = 1); z[c(FALSE, TRUE, FALSE)] <- 2; z
#-- subassign-empty-names
x <- 1:2; names(x) <- c("", ""); x[""] <- 9L; x; length(x); y <- 1:2; y[c("", "")] <- 3:4; y; length(y); z <- c(a = 1); z[c("b", "b", "")] <- c(2, 3, 4); z
#-- subassign2-negative
x <- 1:2; x[[-1]] <- 9L; x; y <- 1:2; y[[-2L]] <- 9L; y; z <- 1:2; z[[-1.5]] <- 7L; z; w <- c(a = 1, b = 2); w[[-1]] <- 9; w
#-- subassign2-error-negative-more
x <- 1:3; x[[-1]] <- 9L
#-- subassign2-error-negative-more-integer
x <- 1:3; x[[-1L]] <- 9L
#-- subassign2-error-negative-less
x <- 1L; x[[-1]] <- 9L
#-- subassign2-error-zero-integer
x <- 1:3; x[[0L]] <- 1L
#-- subassign-nested-order
x <- 1:3; i <- 0L; x[{i <- i + 1L; i}][1] <- 9L; x; i
x <- 1:3; i <- 0L; x[{i <- i + 1L; i + 1L}][1] <- {i <- i + 10L; 9L}; x; i
x <- c(a = 1, b = 2); i <- 0L; names(x)[{i <- i + 1L; i}] <- "z"; x; i
#-- subassign-empty-value-edges
x <- 1:3; x[c(FALSE, FALSE, FALSE, FALSE)] <- integer(0); x; y <- 1:3; y[c(FALSE, FALSE, FALSE, FALSE)] <- NULL; y; z <- 1:3; z[c(FALSE, FALSE, FALSE, FALSE)] <- character(0); z
w <- integer(0); w[c(FALSE, FALSE)] <- integer(0); w; v <- NULL; v[c(FALSE, FALSE)] <- integer(0); v; u <- integer(0); u[0] <- NULL; u; t <- NULL; t[1] <- NULL; t; s <- integer(0); s[1] <- integer(0); s
#-- subassign-error-empty-null
x <- integer(0); x[1] <- NULL
#-- subassign-error-empty-other-type
x <- integer(0); x[1] <- numeric(0)
#-- subassign2-error-negative-one-element
x <- 1L; x[[-2]] <- 9L
#-- subassign2-error-negative-one-element-integer
x <- 1L; x[[-2L]] <- 9L
#-- subassign2-error-negative-empty
x <- integer(0); x[[-1]] <- 9L
