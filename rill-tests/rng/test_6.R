#-- sample-size-values
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (s in list(TRUE, NA, NA_integer_, NA_real_, NA_character_, NaN, Inf, -Inf, -1, -1L, -0.9999999, 2.9, 5.999999999, 6, 2i, list(2), 2:3, 4503599627370496, 4503599627370497, -1e300)) {
  set.seed(1)
  cat(typeof(s), format(s[[1]], digits = 17), ":", g(sample.int(5, s)), "|", g(sample(5, s)), "|", g(sample(c("a", "b", "c", "d", "e"), s)), "\n")
}
#-- sample-size-text
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (s in c("2", " 2 ", "+2", "-1", "-0.5", "2.", ".2e1", "0x2", "0x2p0", "NaN", "NAN", "Infinity", "-inf", "", " ", "1e99999", "1e10", "\n2")) {
  set.seed(1)
  cat(s, ":", g(sample.int(5, s)), "\n")
}
#-- sample-size-text-no-number
sample.int(5, "NA")
#-- sample-size-text-no-number-2
sample.int(5, "2 3")
#-- sample-size-classes
set.seed(1)
sample.int(5, factor("b", levels = c("a", "b")))
sample.int(5, as.Date(2))
sample.int(5, structure(2, class = "foo"))
sample.int(5, matrix(2))
sample.int(2e7, as.difftime(2, units = "secs"))
#-- sample-replace-values
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (r in list(TRUE, FALSE, NA, 1L, 0L, 0.5, -1, NaN, Inf, 1i, 0i, NA_complex_, "T", "TRUE", "true", "True", "F", "false", "t", "tRUE", " TRUE", "1", "", NA_character_, c(TRUE, FALSE), logical(0), list(TRUE), factor("TRUE"))) {
  set.seed(1)
  cat(typeof(r), length(r), ":", g(sample.int(5, 6, r)), "\n")
}
g(sample.int(5, 6, NULL))
#-- sample-replace-values-large
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (r in list(TRUE, FALSE, NA, 1L, 0.5, NaN, 1i, 0i, NA_complex_, "TRUE", "yes", c(TRUE, FALSE), logical(0), list(TRUE), list())) {
  set.seed(1)
  cat(typeof(r), length(r), ":", g(sample.int(2e7, 3, r)), "|", g(sample(2e7, 3, r)), "\n")
}
g(sample.int(2e7, 3, NULL))
#-- sample-int-n-values
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (n in list(TRUE, FALSE, -Inf, -1, -1e-300, 0, 0.5, 0.999, 1, 1.5, 3.7, 3i, "3", " 3 ", "", "0x3", "-1", 4.5e15, 4.5e15 + 0.5, list(3))) {
  set.seed(1)
  cat(typeof(n), ":", g(sample.int(n, 0)), "|", g(sample.int(n, 1)), "|", g(sample.int(n, 2, TRUE)), "\n")
}
#-- sample-int-n-text-with-replacement
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1)
sample.int("3", 2, TRUE)
sample.int("2e7", 2, TRUE)
typeof(sample.int("3e9", 2, TRUE))
sample.int("0.9", 2, TRUE)
g(sample.int("-1", 2, TRUE))
#-- sample-int-n-text-no-number
sample.int("x", 2, TRUE)
#-- sample-int-type-limits
f <- function(...) { set.seed(1); x <- sample.int(...); cat(typeof(x), format(x, digits = 16), .Random.seed[2], "\n") }
f(2147483647, 2); f(2147483647, 2, TRUE); f(2147483648, 2); f(2147483648, 2, TRUE); f(2147483647.5, 0); f(2147483647, 0)
f(4.5e15, 2); f(4.5e15, 2, TRUE); f(1e10, FALSE)
#-- sample-hashed-form-limit
f <- function(...) { set.seed(1); x <- sample.int(...); cat(length(x), sum(x), .Random.seed[2], "\n") }
f(1e7, 7000); f(1e7 + 1, 7000); f(10000001L, 7000); f(1e7 + 1, 7000, TRUE); f(1e7, 7000, TRUE); f("20000001", 7000, TRUE)
#-- sample-hashed-size-is-compared-as-text
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1)
g(sample.int(2e7, "9")); g(sample.int(2e7, "10000001")); g(sample.int(2e7, "15000000")); g(sample.int(2e7, "1000000000")); g(sample.int(2e7, "1e8"))
g(sample.int(2e7, "")); g(sample.int(2e7, "NaN")); g(sample.int(2e7, "inf")); g(sample.int(2e7, "-1")); g(sample.int(2e7, "-0.5"))
#-- sample-hashed-size-above-half
sample.int(20000000L, "15000000")
#-- sample-hashed-size-too-large
sample.int(20000000L, -2147483648)
#-- sample-hashed-size-negative
sample.int(20000000L, -2147483647)
#-- sample-hashed-lists
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(2e7, list(2))); g(sample.int(2e7, list("2"))); g(sample.int(2e7, list(NA))); g(sample.int(2e7, list(2, 3)))
g(sample.int(1e20, list(2))); g(sample.int(list(3e7), 2)); g(sample.int(list(3e7), 2, TRUE))
#-- sample-two-wrong-arguments
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (n in list(-1, 0, 0.5, NA, 1e20, list(3), c(3, 4), 5, 2e7)) {
  for (s in list(-1, NA, NA_integer_, NaN, 4503599627370497, 2i, 10, 1:2)) {
    cat(format(n[[1]]), "size", format(s[[1]]), length(s), "\n")
    for (r in list(TRUE, NA, "yes", c(TRUE, FALSE))) { set.seed(1); cat("  ", g(sample.int(n, s, r)), "\n") }
  }
}
#-- sample-two-wrong-arguments-elements
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (s in list(-1, NA, NA_integer_, NaN, Inf, 2i, 10, 1:2)) for (r in list(FALSE, NA, "yes")) {
  cat(format(s[[1]]), length(s), format(r), ":", g(sample(c("a", "b"), s, r)), "|", g(sample(NULL, s, r)), "|", g(sample(5, s, r)), "\n")
}
#-- sample-order-of-evaluation
f <- function(name, x) { cat(name, ""); x }
g <- function(e) { r <- tryCatch({ e; "ok" }, error = function(e) conditionMessage(e)); cat(":", r, "\n") }
for (n in list(5, 2e7, NA, -1, c(3, 4), "x")) for (r in list(FALSE, TRUE, NA, "yes")) {
  g(sample.int(replace = f("replace", r), prob = f("prob", NULL), size = f("size", 2), n = f("n", n)))
}
for (x in list(5, 2e7, letters)) for (r in list(FALSE, TRUE, NA, "yes")) {
  g(sample(replace = f("replace", r), prob = f("prob", NULL), size = f("size", 2), x = f("x", x)))
}
g(sample.int(prob = f("prob", NULL), replace = f("replace", FALSE), n = f("n", 5)))
g(sample(prob = f("prob", NULL), replace = f("replace", NA), x = f("x", 2e7)))
#-- sample-order-of-draws
set.seed(1); sample.int(5 + sample.int(3, 1), size = sample.int(3, 1), replace = sample.int(2, 1) > 1); .Random.seed[2]
set.seed(1); sample(replace = runif(1) > 0.5, size = sample(2, 1), x = c("a", "b", sample(letters, 1))); .Random.seed[2]
set.seed(1); x <- 5; sample.int(x, {x <- 3; 2}); x
#-- sample-stops
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(5, stop("s"), stop("r"), stop("p"))); g(sample.int(5, -1, "yes", stop("p"))); g(sample.int(c(1, 2), 2, FALSE, stop("p")))
g(sample.int(2e7, stop("s"), stop("r"), stop("p"))); g(sample.int(2e7, 3, FALSE, stop("p"))); g(sample.int(2e7, stop("s"), NA, NULL))
g(sample(stop("x"), stop("s"), stop("r"), stop("p"))); g(sample(5, stop("s"), stop("r"), stop("p")))
#-- sample-error-in-size
sample.int(5, stop("s"))
#-- sample-error-in-x
sample(stop("s"))
#-- sample-error-in-a-function
f <- function(n, s) sample.int(n, s)
f(20000000L, -1)
#-- sample-error-in-a-function-4
f <- function(n) sample.int(n, 9)
g <- function(n) f(n)
g(3)
#-- sample-warning-in-size
x <- sample.int(5, as.integer("a"))
#-- sample-warning-in-x
x <- sample(as.integer("a"), 0)
#-- sample-jumps-in-arguments
for (i in 1:3) { sample.int(5, {if (i == 2) next; 0}); cat(i, "") }
for (i in 1:3) { sample(5, {if (i == 2) break; 0}); cat(i, "\n") }
g <- function() { sample.int(5, return(7)); 8 }
g()
#-- sample-missing-argument-passed-on
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f1 <- function(n, s) sample(n, s)
f2 <- function(n, s) sample.int(n, s)
f3 <- function(n, r) sample(n, 2, r)
f4 <- function(n, s) f1(n, s)
f5 <- function(n, s = 2) sample(n, s)
f6 <- function(n, s) sample(n, (s))
set.seed(1); g(f1(5)); g(f1(c("a", "b", "c"))); g(f2(5)); g(f3(5)); g(f4(5)); g(f5(5)); g(f6(5)); g(f1())
#-- sample-seed-exists
t1 <- function(e) {
  if (exists(".Random.seed")) rm(".Random.seed", envir = globalenv())
  m <- tryCatch({ e; "ok" }, error = function(e) conditionMessage(e))
  cat(m, exists(".Random.seed"), "\n")
}
t1(sample.int(5, 0)); t1(sample.int(2e7, 0)); t1(sample(NULL)); t1(sample(letters, 0))
t1(sample.int(5, -1)); t1(sample.int(5, 6)); t1(sample.int(-1, 0)); t1(sample.int(5, 2, NA)); t1(sample.int(2e7, NA)); t1(sample(NULL, 1))
#-- sample-x-one-number
for (x in list(1, 1.5, 2.9999999999999996, 0.9999999999999999, 0.5, 0, -1, NaN, Inf, -Inf, NA_real_, 3L, c(a = 3), matrix(3), structure(3, class = "foo"))) {
  set.seed(1)
  print(sample(x))
}
#-- sample-x-one-other
set.seed(1)
sample(as.Date(3)); sample(as.difftime(3, units = "secs")); sample(factor("a", levels = c("b", "a"))); sample(3i); sample("3"); sample(list(3))
#-- sample-x-elements
set.seed(1)
sample(c(a = 1, b = 2, c = 3), 2)
sample(list(a = 1, b = "z"))
sample(matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))))
sample(array(1:3, 3, dimnames = list(letters[1:3])))
sample(table(c("a", "b", "b")), 3, TRUE)
sample(structure(1:3, foo = "bar"))
sample(as.Date("2024-01-01") + 0:4, 3)
sample(data.frame(a = 1:2, b = 3:4), 3, TRUE)
#-- sample-x-no-elements
sample(c(a = 1, b = 2), 0); sample(list(a = 1, b = 2), 0); sample(factor(c("u", "v")), 0); sample(as.Date(c(1, 2)), 0); sample(data.frame(a = 1:2), 0); sample(NULL, 0, TRUE); sample(2^31, 0)
#-- sample-everyday
set.seed(1)
d <- data.frame(x = 1:5, y = letters[1:5])
with(d, sample(x, 2))
d[sample(nrow(d), 2), ]
lapply(1:3, sample)
sapply(1:4, function(i) sample(6, 1))
do.call(sample, list(5, 2))
split(1:6, sample(rep(1:2, 3)))
table(sample(c("H", "T"), 100, replace = TRUE))
#-- runif-rnorm-order
f <- function(name, x) { cat(name, ""); x }
g <- function(e) { r <- tryCatch({ e }, error = function(e) conditionMessage(e)); cat(":", r, "\n") }
set.seed(1)
g(runif(max = f("max", 2), min = f("min", 1), n = f("n", 1))); g(runif(max = f("max", 2), n = f("n", 1))); g(rnorm(sd = f("sd", 2), f("n", 1), f("mean", 1)))
g(rnorm(s = f("sd", 2), m = f("mean", 1), n = f("n", 1))); g((function(...) runif(...))(max = f("max", 2), n = f("n", 1)))
g(runif(max = f("max", 2), min = f("min", 1), n = f("n", -1))); g(runif(max = f("max", 2), min = f("min", "a"), n = f("n", 1)))
g(runif(max = stop("max"), min = stop("min"), n = stop("n"))); g(rnorm(sd = stop("sd"), mean = stop("mean"), n = 1)); g(runif(max = f("max", 2)))
print(runif(max = 1 + runif(1), min = runif(1), n = length(runif(3))), digits = 17)
#-- sample-size-no-vector
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(5, sum, NA)); g(sample.int(5, sum)); g(sample(5, c, "x")); g(sample.int(5, quote(a), list(TRUE))); g(sample.int(NaN, quote(a), Inf)); g(sample.int(0, quote(a)))
g(sample.int(5, quote(f()), NA)); g(sample.int(5, quote(f(x)), NA)); g(sample.int(-1, quote(f()))); g(sample.int(-1, quote(f(x))))
g(sample.int(5, new.env(), NA)); g(sample.int(5, list2env(list(a = 1)), NA)); g(sample.int(5, list2env(list(a = 1, b = 2)), NA))
#-- sample-default-that-is-itself
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f1 <- function(n, s = s) sample(n, s)
f2 <- function(n, s = t, t = s) sample(n, s)
f3 <- function(n, s = t, t) sample(n, s)
f4 <- function(n, s = t, t = 2) sample(n, s)
f5 <- function(n, s = (s)) sample(n, s)
f6 <- function(n, s = s) sample.int(n, s)
f7 <- function(n, s = s) f1(n, s)
set.seed(1)
f1(3); f1(3, 2); f1(letters[1:3]); f2(3); f2(3, t = 2); f3(3); f3(3, t = 2); f4(3); f7(3)
g(f5(3)); g(f6(3))
#-- sample-methods-not-used
`[.Date` <- function(x, i) "mine"; `[.factor` <- function(x, i) "mine"; `[.data.frame` <- function(x, i) "mine"; is.numeric.Date <- function(x) TRUE
Ops.Date <- function(e1, e2) TRUE; Ops.difftime <- function(e1, e2) TRUE
set.seed(1)
length(sample(as.Date(1:3), 2)); length(sample(factor(c("a", "b", "c")), 2)); class(sample(data.frame(a = 1, b = 2)))
sample.int(as.Date(5), 2); sample.int(as.difftime(5, units = "mins"), 2)
f <- function() { length.Date <- function(x) 2L; sample(as.Date(5)) }
f()
