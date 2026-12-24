#-- sample-size-text-near-a-whole-number
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (s in c("4.99999999999999", "2.99999999999999000001", "3.14159265358979323846", "3.00000000000000000000", "300000000000000000000e-20", "0.00000000000000000000002e23", "0.49999999999999999999", "1.0000000000000100001")) {
  set.seed(1)
  cat(s, ":", g(sample.int(5, s)), "|", g(sample(c("a", "b", "c", "d", "e"), s)), "|", g(sample.int(s, 4, TRUE)), "\n")
}
#-- sample-size-text-near-a-whole-number-large
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1)
g(sample.int(20000000L, "2.99999999999999000001")); g(sample.int(20000000L, "1.500000000000000000000000001")); g(sample.int(20000000L, "100000000000000000000e-20"))
#-- sample-method-not-reached
`/.foo` <- function(e1, e2) stop("division"); `<=.foo` <- function(e1, e2) stop("comparison"); is.na.foo <- function(x) stop("is.na"); all.foo <- function(...) stop("all"); names.foo <- function(x) stop("names")
set.seed(1)
sample.int(structure(5, class = "foo"), 2); sample.int(structure(20000000, class = "foo"), 2, TRUE); sample.int(5, 2, structure(FALSE, class = "foo")); sample.int(20000000, 2, structure(TRUE, class = "foo"))
#-- sample-one-dimensional-array
f <- function(x, ...) { set.seed(1); v <- sample(x, ...); print(v); cat("dim", dim(v), "names", names(v), typeof(v), .Random.seed[2], "\n") }
a <- array(1:3, 3)
f(a); f(a, 0); f(a, 1); f(a, 2); f(a, 7, TRUE)
f(array(c("a", "b", "c"), 3), 2); f(array(c(1.5, NA, 3), 3)); f(array("a", 1)); f(array("a", 1), 3, TRUE); f(array(integer(0), 0)); f(array(3, 1)); f(array(0.5, 1))
f(structure(1:3, dim = 3L, foo = "bar"), 2); f(array(1:3, 3, dimnames = list(c("a", "b", "c"))), 1)
#-- sample-as-is
f <- function(x, ...) { set.seed(1); v <- sample(x, ...); print(v); cat("dim", dim(v), "names", names(v), "class", class(v), typeof(v), .Random.seed[2], "\n") }
f(I(1:3)); f(I(1:3), 0); f(I(1:3), 1); f(I(1:3), 2); f(I(c("a", "b"))); f(I(3)); f(I(0.5)); f(I(c(a = 1, b = 2)), 2); f(I(matrix(1:4, 2)), 3)
#-- sample-replace-no-vector
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (r in list(sum, quote(a), quote(f(x)), function(x) x, y ~ x)) cat(g(sample.int(20000000, 2, r)), "|", g(sample(20000000, 2, r)), "|", g(sample.int(5, 2, r)), "\n")
g(sample.int(20000000, 2, new.env())); g(sample(20000000, 2, new.env())); g(sample.int(5, 2, new.env()))
#-- sample-size-no-vector-large
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (s in list(sum, quote(a), quote(f(x)), quote(f()), function(x) x)) cat(g(sample.int(20000000, s)), "|", g(sample(20000000, s)), "|", g(sample.int(20000000, s, TRUE)), "\n")
g(sample.int(20000000, new.env()))
#-- sample-missing-size-decided-before-replace
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f1 <- function(s) sample(20000000, s, {s <- 2; NA})
f2 <- function(s) sample(20000000, s, {s <- 2; "a"})
f3 <- function(s) sample(5, s, {s <- 2; FALSE})
f4 <- function(s) sample(letters[1:3], s, {s <- 2; FALSE})
f5 <- function(x, s) sample({s <- 2; x}, s)
f6 <- function(s = t, t) sample(5, s, {t <- 2; FALSE})
f7 <- function(s) sample.int(20000000, s, {s <- 2; FALSE})
h <- function(e) { set.seed(1); g(e) }
h(f1()); h(f1(3)); h(f2()); h(f3()); h(f3(3)); h(f4()); h(f5(5)); h(f5(20000000)); h(f5(letters)); h(f6()); h(f7())
#-- sample-size-list-calls
sample.int(20000000L, list(NULL))
#-- sample-size-list-calls-2
sample.int(20000000L, list(1:2, "a"))
#-- sample-size-list-calls-3
f <- function(n, s) { sample.int(n, s); 1 }
f(20000000L, list(quote(a)))
#-- sample-size-list-calls-4
sample.int(list(NULL), 2)
#-- sample-size-list-calls-warning
tryCatch(sample.int(20000000L, list("a")), error = function(e) conditionMessage(e))
#-- sample-size-list-calls-warning-2
tryCatch(sample.int(20000000L, list("a", 3, "b")), error = function(e) conditionMessage(e))
#-- sample-size-list-calls-warning-3
sample.int(list("a"), 1, TRUE)
#-- sample-size-list-calls-warning-4
f <- function(...) sample.int(...)
tryCatch(f(20000000L, size = list("a")), error = function(e) conditionMessage(e))
#-- sample-empty-argument
g <- function(e) { set.seed(1); tryCatch(e, error = function(e) conditionMessage(e)) }
f <- function(...) sample(...)
h <- function(n, s, r) f(n, s, r)
g(sample(5, , TRUE)); g(sample.int(5, , TRUE)); g(sample(5, 2, )); g(sample(5, , )); g(f(5, , TRUE)); g(sample(c("a", "b"), , , NULL)); g(h(5)); g(h(5, 2, FALSE))
#-- sample-text-just-above
g <- function(e) { set.seed(5); tryCatch(e, error = function(e) conditionMessage(e)) }
for (s in c("3.0000000000000004", "3.0000000000000001", "3.00000000000000000000000001", sprintf("%.17g", 0.1 * 3 * 10), "2.5000000000000000001", "4.9999999999999982")) cat(s, ":", g(sample.int(5, s)), "|", g(sample(letters, s)), "|", g(sample.int(s, 3, TRUE)), "\n")
g(sample.int(20000000L, "3.0000000000000004")); g(sample.int(20000000L, "2.0000000000000000001"))
g(sample.int(5, paste0("3.", strrep("0", 390)))); g(sample.int(5, paste0("3.1234567890123456e", strrep("0", 370))))
#-- sample-text-just-below-with-one-outcome
g <- function(e) { set.seed(5); tryCatch(e, error = function(e) conditionMessage(e)) }
g(sample.int(5, "8.9999999999999999999")); g(sample.int(5, "-1.9999999999999999999")); g(sample.int("-0.9999999999999999999", 2, TRUE)); g(sample.int("4.9999999999999999999", 0)); g(sample.int(5, "4.9999999999999999999", NA)); g(sample.int("4.9999999999999999999", "x", TRUE))
#-- sample-text-just-below
set.seed(5)
sample.int(5, "3.9999999999999999999")
#-- sample-text-just-below-2
set.seed(5)
sample.int("4.9999999999999999999", 5, TRUE)
#-- sample-text-just-below-3
set.seed(5)
sample.int(20000000L, "3.9999999999999999999")
#-- sample-text-long
sample.int(5, paste0("3.", strrep("0", 5000)))
#-- sample-text-long-2
sample.int(paste0("5.", strrep("0", 5000)), 2, TRUE)
#-- sample-text-long-3
set.seed(5)
sample.int(5, paste0("3.1234567890123456e", strrep("0", 5000)))
#-- sample-method-names-of-a-data-frame
d <- data.frame(a = 20000000)
names.data.frame <- function(x) stop("names")
tryCatch(sample.int(d, 2), error = function(e) conditionMessage(e))
#-- sample-method-names-of-a-data-frame-2
d <- data.frame(a = 1, b = 2)
names.data.frame <- function(x) stop("names")
tryCatch(sample.int(d, 2), error = function(e) conditionMessage(e))
#-- sample-methods-on-operators
`/.foo` <- function(e1, e2) stop("division")
tryCatch(sample.int(structure(20000000, class = "foo"), 2), error = function(e) conditionMessage(e))
#-- sample-size-no-vector-order
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int("a", quote(f(x)))); g(sample.int("30000000", sum)); g(sample.int(list(20000000), quote(a))); g(sample.int(c(a = 20000000), quote(f(x))))
#-- sample-data-frame-and-a-call
tryCatch(sample.int(data.frame(a = 20000000), quote(f(x))), error = function(e) conditionMessage(e))
#-- sample-size-list-calls-warning-5
tryCatch(sample.int(20000000L, list(complex(real = 2, imaginary = 1))), error = function(e) conditionMessage(e))
#-- sample-size-list-calls-warning-6
sample.int(list(complex(real = 2, imaginary = 1)), 1, TRUE)
#-- sample-text-next-to-a-whole-number-refused
set.seed(1)
sample.int("4.9999999999999995559", 5, TRUE)
#-- sample-size-text-next-to-a-whole-number-refused
set.seed(1)
sample.int(5, "4.9999999999999995559")
#-- sample-own-comparison-method-refused
`<=.foo` <- function(e1, e2) stop("comparison")
tryCatch(sample.int(2e7, structure(2, class = "foo")), error = function(e) cat(conditionMessage(e), "\n"))
