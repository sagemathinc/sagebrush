# Rill corpus: the steps of runif(), rnorm() and sample.int() that decide a last digit or which path draws, each
# case where the neighbouring choice gives something else.  Recorded on R 4.5.3.  Each case runs in a fresh session.
#-- runif-order-of-operations
set.seed(1); print(runif(6, 0.1, 0.7), digits = 17)
set.seed(2); print(runif(6, -1/3, 1e5/7), digits = 17)
set.seed(3); print(runif(4, 1e15, 1e15 + 3), digits = 17)
#-- rnorm-order-of-operations
set.seed(1); print(rnorm(6, 0.1, 0.7), digits = 17)
set.seed(2); print(rnorm(6, 1e5/7, 1/3), digits = 17)
#-- one-draw-from-a-fractional-population
for (n in c(2.5, 4.5, 8.7, 1000.9)) {
  set.seed(1)
  cat(n, ":", sample.int(n, 1), sample.int(n, 1), sample.int(n, 1), sample.int(n, 1), .Random.seed[2], "\n")
}
#-- one-draw-from-a-fractional-population-rounding
for (n in c(2.5, 4.5, 8.7, 1000.9)) {
  set.seed(1)
  .Random.seed[1] <- 403L
  cat(n, ":", sample.int(n, 1), sample.int(n, 1), sample.int(n, 1), sample.int(n, 1), .Random.seed[2], "\n")
}
#-- rounding-at-the-integer-range
for (n in c(2147483646, 2147483647, 2147483648)) {
  set.seed(1)
  .Random.seed[1] <- 403L
  cat(format(n, digits = 12), ":", format(sample.int(n, 2, TRUE), digits = 12), .Random.seed[2], "\n")
}
#-- population-of-ten-million
set.seed(1)
x <- sample.int(1e7, 7000)
.Random.seed[2]
tail(x, 3)
set.seed(1)
x <- sample.int(1e7 + 1, 7000)
.Random.seed[2]
tail(x, 3)
#-- position-625
set.seed(1)
.Random.seed[2] <- 625L
print(runif(2), digits = 17)
#-- uniforms-per-draw
for (n in c(2^15, 2^15 + 1, 2^31, 2^31 + 1, 2^47, 2^47 + 1)) {
  set.seed(1)
  cat(format(n, digits = 17), ":", format(sample.int(n, 4, TRUE), digits = 17), .Random.seed[2], "\n")
}
#-- bits-just-past-a-power-of-two
for (n in c(2^49 + 1, 2^49 + 2, 2^50 + 2, 2^50 + 3, 2^51 + 5, 2^51 + 6)) {
  set.seed(1)
  cat(format(n, digits = 17), ":", format(sample.int(n, 8, TRUE), digits = 17), .Random.seed[2], "\n")
  set.seed(2)
  cat(format(n, digits = 17), ":", format(sample.int(n, 8, TRUE), digits = 17), .Random.seed[2], "\n")
}
#-- populations-up-to-the-largest
for (n in c(2251800813685249, 3000000000000007, 3999999999999999, 4499999999999999, 4.5e15)) {
  set.seed(2)
  cat(format(n, digits = 17), ":", format(sample.int(n, 6), digits = 17), .Random.seed[2], "\n")
}
#-- permutation-of-fifty-thousand
set.seed(1)
x <- sample(50000)
print(c(x[1:4], x[49997:50000]))
sum(x * (seq_along(x) %% 1009))
print(runif(1), digits = 17)
#-- five-thousand-of-seventy-thousand
set.seed(1)
x <- sample(70000, 5000)
print(c(x[1:4], x[4997:5000]))
sum(x * (seq_along(x) %% 1009))
print(runif(1), digits = 17)
#-- fractional-populations-answered
set.seed(1)
sample.int(0.5, 1, TRUE)
.Random.seed[2]
x <- sample.int(1000.9, 300, TRUE)
c(max(x), .Random.seed[2])
sample.int(3.7, 3)
.Random.seed[1] <- 403L
sample.int(10.5, 3, TRUE)
print(sample.int(3e9, 3, TRUE), digits = 12)
.Random.seed[2]
#-- populations-below-one
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
for (k in c(10403L, 403L)) for (n in c(0.2, 0.999, 1)) {
  set.seed(1)
  .Random.seed[1] <- k
  cat(k, n, ":", f(sample.int(n, 3, TRUE)), .Random.seed[2], ":", f(sample.int(n, 1)), .Random.seed[2], "\n")
}
#-- a-state-that-repeats
set.seed(1)
.Random.seed[3:626] <- c(1L, rep(0L, 623))
sample.int(1e8, 2)
#-- small-samples-of-a-population-in-memory
set.seed(4); sample(40, 2); sample.int(1000, 62); sample.int(1000, 63); sample.int(1e7, 2); sample(5)
