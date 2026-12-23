# boxplot()'s numbers: hinges, whiskers, notches and outliers for 1 to 9 values, ties, NA, Inf, other ranges and no value
# (R 4.5.3; ?boxplot.stats, ?fivenum).

#-- boxplot-numbers-1-to-9
x <- c(3, 1.5, 8, 2, 9.25, 4, 7, 30, -6); for (n in 1:9) { r <- boxplot(x[1:n], plot = FALSE); cat(n, r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-ties
for (x in list(c(1, 1, 1), c(1, 1, 2, 2), c(0, 5, 5, 5, 5, 9), rep(3, 7), c(1, 2, 2, 3, 3, 3, 10))) { r <- boxplot(x, plot = FALSE); cat(r$stats, "|", r$conf, "|", r$out, "\n") }
#-- boxplot-numbers-na
for (x in list(c(1, NA, 3, 4), c(NaN, 2, 5), c(NA_real_, NA))) { r <- boxplot(x, plot = FALSE); cat(r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-inf
for (x in list(c(1, 2, 3, Inf), c(-Inf, 1, 2, 3, 4), c(-Inf, 1, 2, Inf))) { r <- suppressWarnings(boxplot(x, plot = FALSE)); cat(r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-range
x <- c(1:9, 14, 30); for (k in c(0, 0.5, 1, 1.4, 1.5, 1.6, 4)) { r <- boxplot(x, range = k, plot = FALSE); cat(k, r$stats, "|", r$conf, "|", r$out, "\n") }
#-- boxplot-numbers-default-range
r <- boxplot(c(1:7, 11.9999, 12.0001), plot = FALSE); cat(r$stats, "|", r$out, "\n"); r <- boxplot(c(0, 2, 4, 9.99), c(0, 2, 4, 10.01), plot = FALSE); cat(r$stats, "|", r$out, "\n"); r <- boxplot(c(0, 2, 3, 4, 7), c(0, 2, 3, 4, 7.0001), plot = FALSE); cat(r$stats, "|", r$out, "\n")
#-- boxplot-numbers-empty
r <- boxplot(numeric(0), plot = FALSE); print(r); r <- boxplot(a = 1:3, b = numeric(0), plot = FALSE); print(r$stats); print(r$n)
#-- box-default-range
print(boxplot(c(1, 2, 3, 4, 7), plot = FALSE)$out); print(boxplot(c(1, 2, 3, 4, 7.0000001), plot = FALSE)$out, digits = 9)
#-- box-largest-integer
print(boxplot(1073741823L, plot = FALSE)$stats[3])
#-- box-largest-double
print(boxplot(2^1023 * (1 - 2^-53), plot = FALSE)$stats[3], digits = 15)
