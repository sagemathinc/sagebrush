# dnorm: its edges, and arguments beside the values that a neighbouring form gives.
#-- d9-dnorm-edges
z <- c(-Inf, -1, -0, 0, 1, Inf)
S <- c(-Inf, -1, -0, 0, 5e-324, 1, Inf)
for (s in S) for (m in c(-Inf, 0, Inf)) print(suppressWarnings(c(dnorm(z, m, s), dnorm(z, m, s, log = TRUE))))
#-- d9-dnorm-log
sprintf("%.17g", dnorm(c(0.5, 1.6, 5, 38, 1e10, 1.89e154, 1.9e154), log = TRUE)); sprintf("%.17g", dnorm(c(3.3, 0.5), c(0, 0.3), 0.7, log = TRUE))
#-- d9-dnorm-log-order
# (another order of the sum gives another last digit)
sprintf("%.17g", dnorm(c(1, 2), 0, c(0.3, 2.5), log = TRUE))
#-- d9-dnorm-tail
# (the exponent rounded as one double gives other digits)
sprintf("%.17g", dnorm(c(8.4, 10.6, 11.7, 13.9)))
#-- d9-dnorm-deep
# (exp(-z^2 / 2) is below 2^-1022 here, the density isn't)
sprintf("%.17g", dnorm(c(3.768e-199, 3.776e-199, 3.788e-199), 0, 1e-200)); dnorm(4e-199, 0, 1e-200)
#-- d9-dnorm-scaled
# (z rounded to one double gives other digits)
sprintf("%.17g", dnorm(c(25, 60, -115), c(4, 4.25, -2), c(0.7, 2.2, 3.5))); sprintf("%.17g", dnorm(25.1, 4.3, c(1.1, 2.3)))
#-- d9-dnorm-small-sd
dnorm(0, 0, c(2.2e-309, 2.3e-309, 1.7e308)); dnorm(0, 0, 5e-324, log = TRUE)
#-- d9-dnorm-zero
dnorm(c(38.7e-200, 39e-200), 0, 1e-200)
#-- d9-dnorm-end
# (either side of z = 38.57 and 38.6, and of the end of the doubles at z = 53.56)
s <- 2^-900; sprintf("%.17g", dnorm(c(38.56, 38.575, 38.59, 38.61) * s, 0, s)); dnorm(c(53.5, 53.55, 53.6) * 1e-300, 0, 1e-300)
#-- d9-dnorm-smallest-sd
sprintf("%.17g", dnorm(1e-309, 0, 1e-310))
#-- d9-dnorm-near-mean
sprintf("%.17g", dnorm(c(1.6, 1.9)))
#-- d9-dnorm-last
c(dnorm(38.56), dnorm(38.575), dnorm(38.59))
#-- d9-dnorm-wide
dnorm(1.7e308, -1.7e308, 1e308); dnorm(1.7e308, -1.7e308, 1e308, log = TRUE)
