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
