# Student t and F, recorded against R 4.5.3 with run.py --regen.
#-- t-lower-1
pt(c(-40, -10, -3, -1e-8, 0), 1)
#-- t-upper-1
pt(c(0, 1e-8, 3, 10, 40), 1, lower.tail = FALSE)
#-- t-log-lower-1
pt(c(-40, -10, -3, 0, 3, 10, 40), 1, log.p = TRUE)
#-- t-log-upper-1
pt(c(-40, -10, -3, 0, 3, 10, 40), 1, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-1
qt(c(.01, .25, .5, .975, .99), 1)
#-- t-quantiles-log-1
qt(c(-40, -10, -1, -0.01), 1, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-2
pt(c(-40, -10, -3, -1e-8, 0), 2)
#-- t-upper-2
pt(c(0, 1e-8, 3, 10, 40), 2, lower.tail = FALSE)
#-- t-log-lower-2
pt(c(-40, -10, -3, 0, 3, 10, 40), 2, log.p = TRUE)
#-- t-log-upper-2
pt(c(-40, -10, -3, 0, 3, 10, 40), 2, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-2
qt(c(.01, .25, .5, .975, .99), 2)
#-- t-quantiles-log-2
qt(c(-40, -10, -1, -0.01), 2, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-5
pt(c(-40, -10, -3, -1e-8, 0), 5)
#-- t-upper-5
pt(c(0, 1e-8, 3, 10, 40), 5, lower.tail = FALSE)
#-- t-log-lower-5
pt(c(-40, -10, -3, 0, 3, 10, 40), 5, log.p = TRUE)
#-- t-log-upper-5
pt(c(-40, -10, -3, 0, 3, 10, 40), 5, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-5
qt(c(.01, .25, .5, .975, .99), 5)
#-- t-quantiles-log-5
qt(c(-40, -10, -1, -0.01), 5, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-30
pt(c(-40, -10, -3, -1e-8, 0), 30)
#-- t-upper-30
pt(c(0, 1e-8, 3, 10, 40), 30, lower.tail = FALSE)
#-- t-log-lower-30
pt(c(-40, -10, -3, 0, 3, 10, 40), 30, log.p = TRUE)
#-- t-log-upper-30
pt(c(-40, -10, -3, 0, 3, 10, 40), 30, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-30
qt(c(.01, .25, .5, .975, .99), 30)
#-- t-quantiles-log-30
qt(c(-40, -10, -1, -0.01), 30, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-million
pt(c(-40, -10, -3, -1e-8, 0), 1e6)
#-- t-upper-million
pt(c(0, 1e-8, 3, 10, 40), 1e6, lower.tail = FALSE)
#-- t-log-lower-million
pt(c(-40, -10, -3, 0, 3, 10, 40), 1e6, log.p = TRUE)
#-- t-log-upper-million
pt(c(-40, -10, -3, 0, 3, 10, 40), 1e6, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-million
qt(c(.01, .25, .5, .975, .99), 1e6)
#-- t-quantiles-log-million
qt(c(-40, -10, -1, -0.01), 1e6, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-infinite
pt(c(-40, -10, -3, -1e-8, 0), Inf)
#-- t-upper-infinite
pt(c(0, 1e-8, 3, 10, 40), Inf, lower.tail = FALSE)
#-- t-log-lower-infinite
pt(c(-40, -10, -3, 0, 3, 10, 40), Inf, log.p = TRUE)
#-- t-log-upper-infinite
pt(c(-40, -10, -3, 0, 3, 10, 40), Inf, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-infinite
qt(c(.01, .25, .5, .975, .99), Inf)
#-- t-quantiles-log-infinite
qt(c(-40, -10, -1, -0.01), Inf, lower.tail = FALSE, log.p = TRUE)
#-- t-lower-half
pt(c(-40, -10, -3, -1e-8, 0), 0.5)
#-- t-upper-half
pt(c(0, 1e-8, 3, 10, 40), 0.5, lower.tail = FALSE)
#-- t-log-lower-half
pt(c(-40, -10, -3, 0, 3, 10, 40), 0.5, log.p = TRUE)
#-- t-log-upper-half
pt(c(-40, -10, -3, 0, 3, 10, 40), 0.5, lower.tail = FALSE, log.p = TRUE)
#-- t-quantiles-half
qt(c(.01, .25, .975, .99), 0.5)
#-- t-quantiles-log-half
qt(c(-10, -1, -0.01), 0.5, lower.tail = FALSE, log.p = TRUE)
#-- lm-student-p-values
2 * pt(-abs(c(1e-8, -2.99999999, 3, -10, 10.00000001)), df = 28)
#-- lm-f-p-values
pf(c(.01, .5, 1, 3, 10, 40), 3, 28, lower.tail = FALSE)
#-- f-lower
pf(c(1e-10, .1, 1, 3, 30), .5, 5)
#-- f-upper
pf(c(.1, 1, 3, 40, 1e10), 30, 5, lower.tail = FALSE)
#-- f-log-tails
pf(c(1e-50, .5, 2, 1e50), 5, 30, log.p = TRUE);
pf(c(1e-50, .5, 2, 1e50), 5, 30, lower.tail = FALSE, log.p = TRUE)
#-- f-infinite-numerator
pf(c(0, .5, 1, 3, Inf), Inf, 30);
pf(c(.01, .5, 1, 3, 40), Inf, 5, lower.tail = FALSE, log.p = TRUE)
#-- f-infinite-denominator
pf(c(0, .5, 1, 3, Inf), 5, Inf);
pf(c(.01, .5, 1, 3, 40), 30, Inf, lower.tail = FALSE, log.p = TRUE)
#-- f-point-mass
pf(c(-Inf, 0, .5, 1, 2, Inf), Inf, Inf);
pf(c(-Inf, 0, .5, 1, 2, Inf), Inf, Inf, lower.tail = FALSE, log.p = TRUE)
#-- t-recycling
pt(c(a = -3, b = 0, c = 3, d = 40, e = Inf), c(1, 30), lower.tail = c(FALSE, TRUE))
#-- f-recycling
pf(c(0.5, 1, 3, 40), c(a = 1, b = 3, c = 5, d = 30), c(2, 28, Inf))
#-- q-recycling
qt(c(.025, .5, .975), c(1, 2)); qf(c(.025, .5, .975), c(1, 3), c(5, 10, Inf))
#-- t-boundaries
pt(c(-Inf, Inf, 0, NA, NaN, NaN), c(1, Inf, 30, NaN, NA, 5), log.p = TRUE)
#-- f-boundaries
pf(c(-Inf, Inf, -1, NA, NaN, NaN), 5, c(1, Inf, 30, NaN, NA, 3), lower.tail = FALSE)
#-- qt-boundaries
qt(c(0, 1, NA, NaN, NaN), c(0, 0, NaN, NA, 5));
qt(c(-Inf, 0), 2, lower.tail = FALSE, log.p = TRUE)
#-- qf-boundaries
qf(c(0, 1, NA, NaN, NaN), 5, c(Inf, 30, NaN, NA, 5));
qf(c(-Inf, 0), 2, 5, lower.tail = FALSE, log.p = TRUE)
#-- t-invalid-df
pt(c(-Inf, -3, 0, 10, Inf, NA), c(0, -1, 0, -Inf, 0, -1))
#-- f-invalid-df
pf(c(-Inf, 0, 1, Inf, NA), c(0, -1, 3, 4, 0), c(5, 5, 0, -Inf, 0))
#-- qt-invalid
qt(c(-1, 2, NA, 0.5, 0), c(3, 5, 0, 0, 0))
#-- qf-invalid
qf(c(-1, 2, NA, 0.5, 0), c(3, 5, 0, 0, 0), 5)
#-- empty-vectors
pt(numeric(0), 5); qt(.9, numeric(0)); pf(1, numeric(0), 5); qf(.9, 5, numeric(0))
#-- explicit-missing-and-flags
pt(3, 2, , FALSE, TRUE); pf(3, 2, 5, , FALSE, TRUE); qt(.9, 2, , FALSE); qf(.9, 2, 5, , FALSE)
#-- ncp-missing-values
pt(3, 3, ncp = c(NA, NaN)); pf(3, 3, 5, ncp = numeric(0))
#-- t-missing-df
pt(1)
#-- f-missing-df2
pf(1, 5, )
#-- f-invalid-type
pf(1, factor(2), 5)
#-- t-density
dt(c(-Inf, -40, -3, 0, 3, 40, Inf), c(1, 2, 5, 30, 1e6, Inf, .5));
dt(c(-40, 0, 40), 30, log = TRUE)
#-- f-density
df(c(-Inf, -1, 0, 0, 0, .5, 1, 10, Inf), c(3, 3, 1, 2, 3, 10, 10, 10, 10), 30);
df(c(.1, .5, 1, 3, 10), 3, 28, log = TRUE)
#-- f-density-infinite
df(c(0,.5,1,2,Inf), Inf, Inf); df(c(.5,1,3), Inf, 5); df(c(.5,1,3), 5, Inf)
#-- f-quantiles
qf(c(.01, .5, .95, .99), 3, 28);
qf(c(-50, -5, -1, -.01), 3, 28, lower.tail = FALSE, log.p = TRUE)
#-- f-quantiles-infinite
qf(c(.025, .5, .975), Inf, Inf); qf(c(.025, .5, .975), Inf, 5); qf(c(.025, .5, .975), 5, Inf)
#-- combined-distribution-warnings
pt(0, 0, lower.tail = "sufficiently long test argument")
#-- logged-boundary-zero
1 / pt(c(-Inf, Inf), 5, lower.tail = FALSE, log.p = TRUE)
1 / pf(c(-Inf, 0, Inf), 3, 28, lower.tail = FALSE, log.p = TRUE)
#-- normal-subnormal-tails
pt(c(-37.4, -38, -38.4, -38.45), Inf)
#-- noncentral-t-refusal
pt(3, 5, ncp = 0)
#-- noncentral-f-refusal
pf(3, 3, 28, ncp = 2)
#-- finite-df-range-refusal
pt(-3, 1e20)
#-- t-inexact-half-median
qt(.5, .5)
#-- t-inexact-half-deep-quantile
qt(-40, .5, lower.tail = FALSE, log.p = TRUE)
#-- t-inexact-tail-precision
sprintf("%.17g", pt(-40, 30))
#-- t-inexact-log-median
qt(-0.6931471805599453, 5, log.p = TRUE)
#-- f-inexact-tail-precision
sprintf("%.17g", pf(40, 3, 28, lower.tail = FALSE))
#-- several-t-f-warnings
c(pt(3, 0), pf(1, 3, -1), qt(2, 5))
#-- warning-summary
c(pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0),
  pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0))
#-- qf-huge-df-inexact
qf(.001, 2^24, 2^24)
#-- qf-tiny-df-inexact
qf(.5, 2^-24, 2^-24)
