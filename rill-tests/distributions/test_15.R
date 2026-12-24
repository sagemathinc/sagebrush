# The log density of F where it leaves the doubles next to x = 0.
#-- d15-df-log-far
df(c(1, 5e-324, 2^-1022, 2^-1000), Inf, 1, log = TRUE); df(c(5e-324, 0.5), Inf, 2, log = TRUE)
#-- d15-log-far-others
df(1, Inf, 1); df(c(2^-1000, 1e300), 3, Inf, log = TRUE); dt(1e300, Inf, log = TRUE)
