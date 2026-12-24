# Rill corpus: weighted.mean() of numbers, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_40.out.json (run.py --regen).
#-- weighted-basic
weighted.mean(c(1, 2, 3), 3:1); weighted.mean(1:3, 3:1); weighted.mean(c(TRUE, FALSE, TRUE), 1:3); weighted.mean(c(3.7, 3.3, 3.5, 2.8), c(5, 5, 4, 1) / 15)
weighted.mean(c(1, 2, 3), c(TRUE, FALSE, TRUE)); weighted.mean(c(a = 1, b = 2), c(x = 1, y = 3)); weighted.mean(matrix(1:4, 2), 1:4)
weighted.mean(w = 1:3, x = 3:1); weighted.mean(1:3, c(-1, 2, 3))
#-- weighted-equal
weighted.mean(c(1, 2, 6)); weighted.mean(1:4); weighted.mean(c(TRUE, FALSE, TRUE)); weighted.mean(numeric(0)); weighted.mean(NULL); weighted.mean(c(1, NA, 6), na.rm = TRUE)
#-- weighted-frame
d <- data.frame(a = c(1, 2, 4), b = c(3L, 1L, 2L)); weighted.mean(d$a, d$b); with(d, weighted.mean(a, b)); sapply(d, weighted.mean, w = c(1, 2, 3))
sapply(split(mtcars, mtcars$cyl), function(s) weighted.mean(s$mpg, s$wt)); weighted.mean(airquality$Ozone, airquality$Temp); weighted.mean(airquality$Ozone, airquality$Temp, na.rm = TRUE)
#-- weighted-zero-weights
weighted.mean(1:3, c(0, 1, 1)); weighted.mean(c(1, NA, 3), c(1, 0, 1)); weighted.mean(c(1L, NA, 3L), c(1, 0, 1)); weighted.mean(c(1, Inf), c(1, 0)); weighted.mean(c(NaN, 2), c(0, 1))
weighted.mean(1:3, c(0, 0, 0)); weighted.mean(c(1, 2), c(1, -1)); weighted.mean(c(2, 1), c(1, -1)); weighted.mean(c(1, 1), c(1, -1))
#-- weighted-missing
weighted.mean(c(1, NA, 3), 1:3); weighted.mean(c(1, NaN, 3), 1:3); weighted.mean(c(NA, NaN, 3), 1:3); weighted.mean(c(NaN, NA, 3), 1:3)
weighted.mean(c(1, NA, 3), 1:3, na.rm = TRUE); weighted.mean(c(1, NaN, 3), 1:3, na.rm = TRUE); weighted.mean(c(NA, NA), c(1, 2), na.rm = TRUE)
weighted.mean(c(1, 2, 3), c(1, NA, 1)); weighted.mean(c(1, 2, 3), c(1, NaN, 1)); weighted.mean(c(1, 2, 3), c(1, NA, 1), na.rm = TRUE); weighted.mean(c(1, NA, 3), c(1, NA, 1), na.rm = TRUE)
weighted.mean(c(NA, 1, 1), c(1, 1, NA)); weighted.mean(c(1, 2, 3), c(1, -1, NaN)); weighted.mean(c(1L, NA), 1:2)
#-- weighted-missing-no-weights
weighted.mean(c(1, NA, 6)); weighted.mean(c(1L, NA)); weighted.mean(c(NaN, NA)); weighted.mean(c(NA, NaN)); weighted.mean(c(Inf, NA)); weighted.mean(c(Inf, -Inf, NA)); weighted.mean(c(NA, Inf, -Inf))
#-- weighted-infinite
weighted.mean(c(1, Inf), c(1, 1)); weighted.mean(c(1, Inf), c(1, -3)); weighted.mean(c(-Inf, Inf), c(1, 1)); weighted.mean(c(1, Inf)); weighted.mean(c(-Inf, Inf)); weighted.mean(c(1, Inf), c(1, -1))
weighted.mean(c(1, 2), c(1, Inf)); weighted.mean(c(1, 0), c(1, Inf)); weighted.mean(5, Inf); weighted.mean(c(1, 2), c(Inf, -Inf)); weighted.mean(c(NA, 2), c(1, Inf)); weighted.mean(c(NaN, 2), c(1, Inf))
weighted.mean(c(2, 3, NA), c(Inf, -Inf, 1)); weighted.mean(c(1, Inf), c(1.7e308, 1.7e308))
#-- weighted-errors
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(weighted.mean(1:3, 1:2), error = H); tryCatch(weighted.mean(1:3, 1:4), error = H); tryCatch(weighted.mean(1:3, 2), error = H); tryCatch(weighted.mean(1:3, NULL), error = H)
tryCatch(weighted.mean(c("a", "b", "c"), 1:2), error = H); tryCatch(weighted.mean(c("a", "b"), c(1, 2)), error = H); tryCatch(weighted.mean(c(1, 2), c("1", "2")), error = H)
tryCatch(weighted.mean(c("a", "b")), error = H); tryCatch(weighted.mean(), error = H); tryCatch(weighted.mean(c(1, NA, 3), 1:2, na.rm = TRUE), error = H); tryCatch(weighted.mean(1:3, 1:2, na.rm = NA), error = H)
#-- weighted-error-header
weighted.mean(1:3, 1:2)
#-- weighted-integer-overflow
M <- .Machine$integer.max; H <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
withCallingHandlers(weighted.mean(c(46341L, 1L), c(46341L, 1L)), warning = H); withCallingHandlers(weighted.mean(c(46340L, 1L), c(46340L, 1L)), warning = H)
withCallingHandlers(weighted.mean(c(NA, 5L), c(M, M)), warning = H); weighted.mean(c(NA, 5L), c(M, 2L), na.rm = TRUE); weighted.mean(c(M, M), c(2, 2)); weighted.mean(c(1.5, 2), c(2000000000L, 2000000000L))
weighted.mean(c(M, 1L), c(1L, 1L)); weighted.mean(c(0L, 0L), c(M, 1L)); weighted.mean(c(M, M))
#-- weighted-limits
M <- .Machine$double.xmax
weighted.mean(c(1, 2), c(1e308, 1e308)); weighted.mean(c(1.7e308, 1.7e308), c(1, 1)); weighted.mean(c(1.7e308, -1.7e308), c(3, -2)); weighted.mean(c(1, 2, 3), rep(5e-324, 3)); weighted.mean(rep(5e-324, 3), c(1, 1, 1))
weighted.mean(c(1e200, 1), c(1e200, 1)); weighted.mean(c(1e200, -1e200), c(1e200, 1e200)); weighted.mean(c(M, M, -M), c(1, 1, 1)); weighted.mean(c(1, 1, 1), c(M, M, -M)); weighted.mean(c(2, 2), c(M, M)); weighted.mean(c(0, 0), c(M, M))
1 / weighted.mean(c(-0, -0), c(1, 1)); 1 / weighted.mean(c(0, 0), c(-1, -1)); 1 / weighted.mean(c(1, -1), c(-1, -1)); 1 / weighted.mean(c(0.25, 0.25), c(M, M)); 1 / weighted.mean(c(-0.25, -0.25), c(M, M))
#-- weighted-limit-sum
M <- .Machine$double.xmax
weighted.mean(c(M, 2^959), c(1, 1)); weighted.mean(c(M, 2^960), c(1, 1)); weighted.mean(c(0.5, 0.5), c(M, 2^959)); weighted.mean(c(0.5, 0.5), c(M, 2^960))
#-- weighted-user-method
weighted.mean.foo <- function(x, w, ...) { cat("foo", length(unclass(x)), "\n"); 42 }
weighted.mean(structure(1:3, class = "foo"), 1:3); weighted.mean(structure(1:3, class = "foo"))
