# Rill corpus: set.seed, runif and rnorm with R's default kinds (Mersenne-Twister, Inversion), and .Random.seed.
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).  Where R seeds from
# the time, a case prints only what doesn't depend on the seed.
#-- seed-words
set.seed(42)
length(.Random.seed)
.Random.seed[1:6]
.Random.seed[620:626]
#-- seed-values
for (s in c(0, 1, 42, -1, 123456789, -2147483647, 2147483647)) {
  set.seed(s)
  print(.Random.seed[c(3, 4, 626)])
}
#-- runif-digits
set.seed(42)
print(runif(5), digits = 17)
set.seed(2024)
x <- runif(1000)
print(x[c(1, 2, 500, 999, 1000)], digits = 17)
#-- rnorm-digits
set.seed(42)
print(rnorm(5), digits = 17)
set.seed(7)
x <- rnorm(1000)
print(x[c(1, 2, 500, 999, 1000)], digits = 17)
#-- default-print
set.seed(1)
runif(3)
rnorm(3)
rnorm(2, 10, 2)
runif(2, -1, 1)
#-- streams-continue
set.seed(3)
a <- c(runif(2), rnorm(2), runif(1))
set.seed(3)
b <- runif(2)
b <- c(b, rnorm(2))
b <- c(b, runif(1))
all(a == b)
print(a, digits = 17)
#-- position-advances
set.seed(9)
invisible(runif(3))
.Random.seed[2]
invisible(rnorm(2))
.Random.seed[2]
invisible(runif(700))
.Random.seed[1:3]
#-- save-and-restore
set.seed(10)
invisible(runif(5))
s <- .Random.seed
a <- rnorm(4)
.Random.seed <- s
b <- rnorm(4)
all(a == b)
#-- n-forms
set.seed(1)
print(runif(c(5, 6, 7)), digits = 17)
print(runif(2.9), digits = 17)
print(runif("2"), digits = 17)
print(runif(TRUE), digits = 17)
print(runif(list(1, 2)), digits = 17)
runif(0)
rnorm(0)
#-- n-invalid
for (n in list(-1, NA, Inf, NaN, NULL, NA_character_, list(5))) {
  print(tryCatch(runif(n), error = function(e) conditionMessage(e)))
}
runif(numeric(0))
rnorm(character(0))
runif(list())
#-- n-string-invalid
runif("a")
#-- n-invalid-error
runif(-1)
#-- rnorm-n-invalid-error
rnorm(-2, 1)
#-- min-equals-max-draws-nothing
set.seed(1)
runif(2, 3, 3)
print(runif(1), digits = 17)
#-- sd-zero-draws-nothing
set.seed(1)
rnorm(2, 5, 0)
rnorm(1, Inf)
rnorm(1, -Inf, 2)
print(rnorm(1), digits = 17)
#-- runif-invalid-params
set.seed(1)
print(runif(3, 0, c(1, Inf, NA)), digits = 17)
print(runif(1), digits = 17)
runif(2, 2, 1)
runif(2, NaN)
runif(1, -Inf, 0)
#-- rnorm-invalid-params
set.seed(1)
print(rnorm(3, c(0, Inf, 1), c(1, 1, -1)), digits = 17)
print(rnorm(1), digits = 17)
rnorm(2, NA)
rnorm(1, 0, Inf)
rnorm(1, NaN, 0)
#-- recycled-params
set.seed(5)
print(runif(4, c(0, 10), c(1, 20)), digits = 17)
print(runif(1, 1:3, 5), digits = 17)
print(rnorm(5, c(0, 100), c(1, 0.5, 2)), digits = 17)
rnorm(2, mean = c(a = 1, b = 2))
runif(2, TRUE, 3L)
#-- zero-length-params
runif(2, numeric(0))
rnorm(2, 1, numeric(0))
runif(0, numeric(0))
#-- param-type-errors
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f(runif(1, "a"))
f(runif(0, "a"))
f(rnorm(1, "1"))
f(runif(1, factor(2)))
f(rnorm(1, 0, list(1)))
#-- named-and-alias-calls
set.seed(4)
print(runif(max = 2, 1, min = 1), digits = 17)
print(rnorm(sd = 2, n = 2, mean = 1), digits = 17)
#-- set-seed-coercion
for (s in list(1.9, -1.9, "12", TRUE, c(3, 4), factor("z"))) {
  set.seed(s)
  print(.Random.seed[3:4])
}
set.seed(1 + 2i)
.Random.seed[3:4]
#-- set-seed-invalid
f <- function(s) tryCatch(set.seed(s), error = function(e) conditionMessage(e))
f(NA)
f("a")
f(NA_character_)
f(list(1))
f(integer(0))
f(NULL)
f(2^31)
#-- set-seed-error-call
s <- NA
set.seed(s)
#-- set-seed-invisible
set.seed(1)
(set.seed(1))
x <- set.seed(2)
x
#-- set-seed-null
set.seed(NULL)
.Random.seed[1:2]
x <- runif(3)
all(x > 0 & x < 1)
set.seed(1)
s <- .Random.seed
s[1] <- 403L
.Random.seed <- s
set.seed(NULL)
.Random.seed[1]
#-- set-seed-global-from-function
f <- function() {
  set.seed(4)
  exists(".Random.seed", inherits = FALSE)
}
f()
exists(".Random.seed")
print(runif(1), digits = 17)
set.seed(4)
print(runif(1), digits = 17)
#-- local-random-seed-ignored
set.seed(1)
f <- function() {
  .Random.seed <- 1:3
  runif(1)
}
print(f(), digits = 17)
print(runif(1), digits = 17)
#-- global-listing
x <- 1
set.seed(3)
ls(all.names = TRUE)
ls()
y <- 2
ls(all.names = TRUE)
#-- first-use-seeds
exists(".Random.seed")
x <- runif(2)
exists(".Random.seed")
length(.Random.seed)
.Random.seed[1]
all(x > 0 & x < 1)
#-- zero-output-fixup
set.seed(1)
s <- .Random.seed
s[2] <- 623L
s[626] <- 0L
.Random.seed <- s
print(runif(1), digits = 17)
.Random.seed[2]
.Random.seed <- s
print(rnorm(1), digits = 17)
#-- positions
for (m in c(0L, 1L, 2L, 623L, 624L, 625L, 700L)) {
  set.seed(1)
  s <- .Random.seed
  s[2] <- m
  .Random.seed <- s
  print(runif(2), digits = 17)
  print(.Random.seed[1:4])
}
#-- na-word
set.seed(1)
s <- .Random.seed
s[10] <- NA
.Random.seed <- s
print(runif(1), digits = 17)
.Random.seed[10]
#-- longer-seed-kept-to-626
set.seed(1)
.Random.seed <- c(.Random.seed, 5L)
print(runif(1), digits = 17)
length(.Random.seed)
#-- wrong-length
set.seed(1)
.Random.seed <- .Random.seed[1:100]
runif(1)
#-- kinds-kept
set.seed(1)
s <- .Random.seed
s[1] <- 403L
.Random.seed <- s
print(runif(1), digits = 17)
.Random.seed[1]
set.seed(2)
.Random.seed[1]
s[1] <- 10503L
.Random.seed <- s
print(runif(1), digits = 17)
.Random.seed[1]
#-- invalid-seed-ignored
for (v in list("x", 1.5, NULL, integer(0), c(NA, 1L), -1L, 99999L, 11001L, 10603L, 11000L, 10408L, 10499L, 10405L)) {
  .Random.seed <- v
  x <- runif(1)
  cat(x > 0 && x < 1, .Random.seed[1], length(.Random.seed), "\n")
}
#-- invalid-seed-warning-call
.Random.seed <- "x"
x <- runif(1)
#-- zero-state-reseeds
set.seed(1)
s <- .Random.seed
s[3:626] <- 0L
.Random.seed <- s
x <- runif(2)
all(x > 0 & x < 1)
.Random.seed[1:2]
any(.Random.seed[3:626] != 0L)
#-- rnorm-probability-one
set.seed(1)
.Random.seed[2] <- 1L
.Random.seed[4:5] <- 316513203L
rnorm(1)
.Random.seed[2]
#-- n-too-large
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f(runif(1e308))
f(rnorm(1e308))
f(runif(2^52 + 1))
#-- n-complex
set.seed(1)
runif(2+1i)
runif(1+0i)
#-- na-words
set.seed(14203108)
is.na(.Random.seed[3])
.Random.seed[3]
set.seed(1)
s <- .Random.seed
s[2] <- 1L
s[10] <- NA
.Random.seed <- s
x <- runif(1)
is.na(.Random.seed[10])
.Random.seed[2]
#-- set-seed-warns-for-character-state
.Random.seed <- "x"
set.seed(1)
.Random.seed[1:3]
#-- set-seed-warns-for-invalid-kind
.Random.seed <- 10499L
set.seed(1)
.Random.seed[1:3]
#-- language-and-function-states
for (v in list(quote(x), function() 1, quote(f(1)))) {
  .Random.seed <- v
  x <- runif(1)
  cat(x > 0 && x < 1, .Random.seed[1:2], "\n")
}
#-- zero-state-keeps-kinds
set.seed(1)
.Random.seed[1] <- 403L
.Random.seed[3:626] <- 0L
invisible(runif(1))
.Random.seed[1:2]
#-- removed-state-keeps-kinds
set.seed(1)
.Random.seed[1] <- 10503L
invisible(runif(1))
rm(.Random.seed)
set.seed(2)
.Random.seed[1:2]
#-- params-checked-before-n
runif("x", "y")
#-- params-checked-before-n-list
rnorm("x", list(1), -1)
