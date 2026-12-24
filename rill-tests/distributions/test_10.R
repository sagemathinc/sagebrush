# The exponential distribution: its edges, and arguments beside the values that a neighbouring form gives.
#-- d10-exp-edges
z <- c(-Inf, -1, -0, 0, 1, Inf)
R <- c(-Inf, -2, -5e-324, -0, 0, 1, 1e308, Inf)
for (r in R) print(suppressWarnings(rbind(dexp(z, r), dexp(z, r, TRUE), pexp(z, r), pexp(z, r, FALSE), pexp(z, r, TRUE, TRUE), pexp(z, r, FALSE, TRUE))))
#-- d10-qexp-edges
p <- c(-1, -0, 0, 0.5, 1, 2); l <- c(-Inf, -1, -5e-324, -0, 0, 1)
R <- c(-Inf, -2, -0, 0, 1, Inf)
for (r in R) print(suppressWarnings(rbind(qexp(p, r), qexp(p, r, FALSE), qexp(l, r, TRUE, TRUE), qexp(l, r, FALSE, TRUE))))
#-- d10-exp-zero-signs
1 / qexp(c(0, 0.5), -Inf); 1 / qexp(c(-1, 0), Inf, FALSE, TRUE); 1 / pexp(c(0, 1), 0, FALSE, TRUE); 1 / pexp(1, Inf, TRUE, TRUE)
#-- d10-pexp-lower
sprintf("%.17g", pexp(c(1/3, 7/3), 0.3)); sprintf("%.17g", pexp(1/30, 3)); sprintf("%.17g", pexp(c(1/3, 7/3, 113/3), 0.3, log.p = TRUE))
#-- d10-qexp
sprintf("%.17g", qexp(c(0.03, 0.1, 0.3, 0.99), 0.3)); sprintf("%.17g", qexp(c(-0.03, -0.1, -0.6, -0.77), 0.3, log.p = TRUE)); sprintf("%.17g", qexp(c(0.1, 0.6), 0.3, lower.tail = FALSE))
#-- d10-exp-upper
sprintf("%.17g", dexp(700, 0.3)); sprintf("%.17g", pexp(700, 0.3, lower.tail = FALSE)); sprintf("%.17g", dexp(1.1, 49)); sprintf("%.17g", pexp(1.1, 49, lower.tail = FALSE)); sprintf("%.17g", pexp(1.1, 49, log.p = TRUE))
#-- d10-qexp-quotient
sprintf("%.17g", qexp(c(0.6, 0.9), 0.7)); sprintf("%.17g", qexp(0.77, 0.7, lower.tail = FALSE))
#-- d10-exp-small-rate
pexp(1e308, 1e-310); pexp(1e308, 1e-310, lower.tail = FALSE, log.p = TRUE); dexp(0, 1e-310); dexp(0, 1e-310, log = TRUE); qexp(1e-10, 1e-310)
