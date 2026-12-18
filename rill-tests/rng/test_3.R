# Rill corpus: sample, sample.int and RNGkind with R's default kinds (Rejection sampling), and the Rounding sample
# kind kept from .Random.seed.  Each case runs in a fresh R session; its recorded output is test_3.out.json
# (run.py --regen).  Where R seeds from the time, a case prints only what doesn't depend on the seed.
#-- permutation
set.seed(1)
sample(10)
.Random.seed[2]
set.seed(42)
sample(20)
#-- subset-without-replacement
set.seed(1)
sample(5, 3)
sample(100, 5)
sample(1000, 4)
.Random.seed[2]
#-- with-replacement
set.seed(123)
sample(6, 10, replace = TRUE)
sample(2, 8, TRUE)
sample(3, 5, replace = TRUE)
.Random.seed[2]
#-- index-bits
for (n in c(2, 3, 10, 100, 1000, 65535, 65536, 65537, 1e6, 2^24 + 1, 2^31 - 1)) {
  set.seed(1)
  cat(n, ":", sample.int(n, 3, replace = TRUE), " position", .Random.seed[2], "\n")
}
#-- large-population-hashed
set.seed(1)
sample(1e8, 3)
.Random.seed[2]
set.seed(2)
sample.int(5e7, 4)
#-- large-population-results
set.seed(3)
x <- sample.int(3e9, 3, replace = TRUE)
typeof(x)
print(x, digits = 12)
typeof(sample.int(10, 2))
#-- vectors
set.seed(1)
sample(c("a", "b", "c"))
sample(c(x = 1, y = 2, z = 3))
sample(list(1, "a", TRUE))
sample(factor(c("u", "v", "w")))
sample(c(a = 1, b = 2), 5, replace = TRUE)
sample(matrix(1:6, 2))
sample(c(TRUE, FALSE, NA))
#-- data-frame-columns
set.seed(7)
df <- data.frame(a = 1:2, b = 3:4, c = 5:6)
sample(df)
#-- single-values
set.seed(1)
sample(5.7)
sample(10.5, 2)
sample(-3)
sample(0)
sample(c(10))
sample(TRUE)
sample("abc")
sample(NA)
sample(0.5)
#-- empty
sample(integer(0))
sample(character(0))
sample(NULL)
sample.int(0)
sample.int(0, 0)
sample(5, 0)
#-- size-forms
set.seed(2)
sample(5, 2.9)
sample.int(3.5)
sample.int(1e5, 2)
#-- size-logical-error
sample(10, TRUE)
#-- errors
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f(sample(5, 6))
f(sample.int(5, 6))
f(sample(5, -1))
f(sample(5, NA))
f(sample(integer(0), 1))
f(sample.int(-1))
f(sample.int(Inf))
f(sample(5, replace = NA))
f(sample(5, replace = "yes"))
f(sample(c("a", "b"), 3))
#-- error-larger-than-population
sample(5, 6)
#-- error-direct-call
sample.int(5, 6)
#-- error-size
sample(c("a", "b"), -2)
#-- replace-forms
set.seed(4)
sample(3, 4, replace = 1)
sample(3, 4, replace = "TRUE")
sample(3, 2, replace = "F")
#-- named-arguments
set.seed(5)
sample(size = 3, x = 10)
sample.int(size = 2, n = 4, replace = TRUE)
sample(replace = TRUE, 4, 3)
#-- streams-mix
set.seed(6)
a <- c(sample(10, 2), runif(1), sample(3), rnorm(1))
print(a, digits = 17)
.Random.seed[2]
#-- rounding-kind
set.seed(1)
s <- .Random.seed
s[1] <- 403L
.Random.seed <- s
sample(10)
sample(5, 3, replace = TRUE)
.Random.seed[1:2]
RNGkind()
#-- rngkind
RNGkind()
x <- RNGkind()
x
exists(".Random.seed")
set.seed(1)
RNGkind()
#-- rngkind-kept-after-removal
set.seed(1)
s <- .Random.seed
s[1] <- 403L
.Random.seed <- s
x <- runif(1)
rm(.Random.seed)
RNGkind()
set.seed(5)
.Random.seed[1:3]
#-- rngkind-invalid-seed
.Random.seed <- "x"
RNGkind()
set.seed(1)
s <- .Random.seed
s[1] <- 10303L
.Random.seed <- s
RNGkind()
#-- set-seed-reads-the-kind
.Random.seed <- "x"
set.seed(1)
.Random.seed[1:3]
#-- set-seed-invalid-kind-warning
set.seed(1)
s <- .Random.seed
s[1] <- 99999L
.Random.seed <- s
set.seed(2)
.Random.seed[1:3]
#-- zero-draws-touch-the-state
exists(".Random.seed")
x <- sample.int(0)
exists(".Random.seed")
x <- runif(0)
exists(".Random.seed")
#-- invalid-populations
tryCatch(sample.int(NA), error = function(e) print(7)); print(8)
tryCatch(sample.int(NaN), error = function(e) print(7)); print(8)
tryCatch(sample.int(NULL), error = function(e) print(7)); print(8)
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f(sample.int(NA))
f(sample.int(NA_integer_))
f(sample.int(NA, 0))
f(sample.int(NULL))
f(sample.int(integer(0)))
f(sample.int(c(3, 4)))
f(sample.int(list(3)))
f(sample.int(TRUE))
f(sample.int(1e20, 0))
f(sample.int(2^52, 0))
f(sample.int(2^53, 0))
f(sample.int(NA, replace = TRUE))
sample.int(2^31, 0)
#-- invalid-population-na-error
sample.int(NA)
#-- invalid-population-length-error
sample.int(c(3, 4))
#-- named-arguments-evaluated-in-formal-order
set.seed(1)
sample(size = sample.int(3, 1), x = sample(10, 3))
set.seed(1)
sample.int(size = sample(4, 1), n = sample(100, 1))
.Random.seed[2]
#-- rounding-past-the-integer-range
set.seed(1)
.Random.seed[1] <- 403L
print(sample.int(3e9, 3, TRUE), digits = 12)
.Random.seed[2]
print(sample.int(2147483648.5, 3, TRUE), digits = 12)
.Random.seed[2]
#-- fractional-populations
set.seed(1)
x <- sample.int(2147483647.5, 1, TRUE)
print(x, digits = 12)
typeof(x)
set.seed(1)
print(sample.int(2147483648.5, 3, TRUE), digits = 12)
.Random.seed[2]
set.seed(1)
x <- sample.int(10000000.5, 7000)
.Random.seed[2]
tail(x, 3)
set.seed(1)
sample.int(0.5, 1, TRUE)
.Random.seed[2]
set.seed(1)
x <- sample.int(1000.9, 300, TRUE)
.Random.seed[2]
max(x)
set.seed(1)
sample.int(3.7, 3)
#-- fractional-populations-rounding
set.seed(1)
.Random.seed[1] <- 403L
sample.int(10.5, 3, TRUE)
x <- sample.int(10000000.5, 7000)
tail(x, 3)
print(sample.int(2147483647.5, 1, TRUE), digits = 12)
#-- population-bound
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f(sample.int(4.5e15 + 1, 0, TRUE))
sample.int(4.5e15, 0, TRUE)
#-- zero-and-one-draws
set.seed(1)
sample.int(100000, 0)
sample.int(100000, 1)
.Random.seed[2]
#-- fractional-populations-truncated
set.seed(1)
sample.int(1.5, 4, TRUE)
.Random.seed[2]
set.seed(1)
sample.int(4.5, 5, TRUE)
.Random.seed[2]
set.seed(1)
sample.int(2.9, 3, TRUE)
set.seed(1)
x <- sample.int(1000.9, 300, TRUE)
max(x)
.Random.seed[2]
#-- argument-order-witness
set.seed(1)
x <- sample.int(2e7, size = sample(5, 1), replace = {sample(3, 1) > 1})
length(x)
.Random.seed[2]
set.seed(1)
x <- sample.int(2e7, size = sample(5, 1), replace = {sample(3, 1) > 5})
length(x)
.Random.seed[2]
set.seed(1)
x <- sample.int(100, size = sample(5, 1), replace = {sample(3, 1) > 1})
x
.Random.seed[2]
set.seed(1)
x <- sample(2e7, size = sample(5, 1), replace = {sample(3, 1) > 5})
x
set.seed(1)
f <- function(n) { cat("n "); n }
s <- function(k) { cat("size "); k }
r <- function(v) { cat("replace\n"); v }
x <- sample.int(f(2e7), size = s(2), replace = r(FALSE))
x <- sample.int(f(2e7), size = s(2), replace = r(TRUE))
x <- sample.int(f(100), size = s(2), replace = r(FALSE))
#-- argument-order-replace-forms
f <- function(name, x) { cat(name, ""); x }
for (r in list(TRUE, 1L, 2L, 1, 2.5, 0, FALSE, NA, NA_real_)) {
  set.seed(1)
  tryCatch(invisible(sample.int(2e7, size = f("size", 2), replace = f("replace", r), prob = f("prob", NULL))),
           error = function(e) cat("E:", conditionMessage(e)))
  cat("\n")
}
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(2e7, 2e7, replace = NA))
g(sample.int(2e7, replace = NA))
g(sample(2e7, 2, replace = NA))
g(sample.int(100, 2, replace = NA))
set.seed(1)
x <- sample(f("x", 2e7), size = f("size", 2), replace = f("replace", 1L))
#-- argument-order-first-forced
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(2e7, size = stop("size first"), replace = 1, prob = stop("prob first")))
g(sample(2e7, size = stop("size first"), replace = 1, prob = stop("prob first")))
g(sample.int(2e7, size = stop("size first"), replace = 0, prob = stop("prob first")))
g(sample(2e7, size = stop("size first"), replace = 2L, prob = stop("prob first")))
