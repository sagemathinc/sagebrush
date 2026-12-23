# R 4.5.3 black-box formatting cases.
#-- coefmat-demo
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x)
#-- coefmat-demo-digits-three
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, digits = 3)
#-- coefmat-demo-digits-seven
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, digits = 7)
#-- coefmat-digits-option
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(digits = 9)
printCoefmat(x)
#-- coefmat-tst-one
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, dig.tst = 1)
#-- coefmat-tst-five
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, dig.tst = 5)
#-- coefmat-z-and-p-value-heading
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(intercept = 37.2, slope = -5.34), `Std. Error` = c(1.88, .559),
           `z value` = c(19.86, -9.56), `p-value` = c(.01, .06))
printCoefmat(x)
#-- coefmat-invisible-return
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
y <- printCoefmat(x)
y
#-- coefmat-single-row
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = c(slope = -5.34), `Std. Error` = .559,
                   `z value` = -9.56, `Pr(>|z|)` = 1.29e-10))
#-- coefmat-every-star-and-boundary
options(useFancyQuotes = FALSE)
p <- c(0, .0001, .001, .002, .01, .02, .05, .06, .1, .2, 1)
printCoefmat(cbind(Estimate = 1, `Std. Error` = 1, `t value` = 1, `Pr(>|t|)` = p))
#-- coefmat-above-boundaries
options(useFancyQuotes = FALSE)
p <- c(.00100001, .01000001, .05000001, .10000001)
printCoefmat(cbind(Estimate = -1, `Std. Error` = 2, `t value` = -.5, `Pr(>|t|)` = p))
#-- coefmat-none-significant
printCoefmat(cbind(Estimate = c(1, 2), `Std. Error` = c(1, 2), `t value` = c(1, 2), `Pr(>|t|)` = c(.2, 1)))
#-- coefmat-stars-disabled-option
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(show.signif.stars = FALSE)
printCoefmat(x)
#-- coefmat-stars-override-option
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(show.signif.stars = FALSE)
printCoefmat(x, signif.stars = TRUE)
#-- coefmat-no-legend
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(intercept = 37.2, slope = -5.34), `Std. Error` = c(1.88, .559),
           `z value` = c(19.86, -9.56), `p-value` = c(.01, .06))
printCoefmat(x, signif.legend = FALSE)
#-- coefmat-legend-alone
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, signif.stars = FALSE, signif.legend = TRUE)
#-- coefmat-typographic-legend
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(useFancyQuotes = TRUE)
printCoefmat(x)
#-- coefmat-p-suppressed
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, P.values = FALSE)
#-- coefmat-p-suppressed-option
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(show.coef.Pvalues = FALSE)
printCoefmat(x)
#-- coefmat-p-override-option
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
options(show.coef.Pvalues = FALSE)
printCoefmat(x, P.values = TRUE)
#-- coefmat-p-unrecognized
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, has.Pvalue = FALSE)
#-- coefmat-p-forced
options(useFancyQuotes = FALSE)
x <- cbind(coef = c(2, -4), stat = c(2.156, -3.1415927), probability = c(.32, .003))
printCoefmat(x, has.Pvalue = TRUE, P.values = TRUE)
#-- coefmat-p-forced-error
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, has.Pvalue = FALSE, P.values = TRUE)
#-- coefmat-p-eps-override
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(intercept = 37.2, slope = -5.34), `Std. Error` = c(1.88, .559),
           `z value` = c(19.86, -9.56), `p-value` = c(.01, .06))
printCoefmat(x, eps.Pvalue = .02)
#-- coefmat-p-out-of-range
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
x <- cbind(a = c(1, 2, 3), b = 1, t = 1, `Pr(t)` = c(-.01, .5, 1.1))
printCoefmat(x)
#-- coefmat-p-out-of-range-no-stars
x <- cbind(a = c(1, 2, 3), b = 1, t = 1, `Pr(t)` = c(-.01, .5, 1.1))
printCoefmat(x, signif.stars = FALSE)
#-- coefmat-no-p
printCoefmat(cbind(Estimate = c(a = -2, b = 3.2345), `Std. Error` = c(.56, 1.1234), `t value` = c(-3.57, 2.879)))
#-- coefmat-one-column
printCoefmat(cbind(Estimate = c(-5.34237, 37.2)))
#-- coefmat-two-columns
printCoefmat(cbind(Estimate = c(-5.34237, 37.2), `Std. Error` = c(.55911, 1.88)))
#-- coefmat-missing
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(a = 1, b = NA, c = NaN, d = Inf), `Std. Error` = c(NA, .345678, Inf, 1),
           `t value` = c(NA, NaN, Inf, -Inf), `Pr(>|t|)` = c(NA, NaN, .5, .0007))
printCoefmat(x)
#-- coefmat-missing-with-label
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(a = 1, b = NA, c = NaN, d = Inf), `Std. Error` = c(NA, .345678, Inf, 1),
           `t value` = c(NA, NaN, Inf, -Inf), `Pr(>|t|)` = c(NA, NaN, .5, .0007))
printCoefmat(x, na.print = "missing data")
#-- coefmat-all-p-missing
printCoefmat(cbind(Estimate = 1:2, `Std. Error` = 1:2, `t value` = 1:2, `Pr(>|t|)` = c(NA, NaN)))
#-- coefmat-empty-na-label
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(a = 1, b = NA, c = NaN, d = Inf), `Std. Error` = c(NA, .345678, Inf, 1),
           `t value` = c(NA, NaN, Inf, -Inf), `Pr(>|t|)` = c(NA, NaN, .5, .0007))
printCoefmat(x, na.print = "")
#-- coefmat-missing-na-label-quoted
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(a = 1, b = NA, c = NaN, d = Inf), `Std. Error` = c(NA, .345678, Inf, 1),
           `t value` = c(NA, NaN, Inf, -Inf), `Pr(>|t|)` = c(NA, NaN, .5, .0007))
printCoefmat(x, na.print = NA_character_, quote = TRUE)
#-- coefmat-zero-rows
x <- matrix(numeric(), 0, 4, dimnames = list(NULL, c("Estimate", "Std. Error", "t value", "Pr(>|t|)")))
printCoefmat(x)
#-- coefmat-zero-columns
printCoefmat(matrix(numeric(), 1, 0))
#-- coefmat-unnamed-matrix
printCoefmat(matrix(c(37.2, -5.34, 1.88, .559, 19.86, -9.56, 8.24e-19, 1.29e-10), 2))
#-- coefmat-wide
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = c(a = 1e-14, b = -1.23456789e7), `Std. Error` = c(1.2345e-8, 2.345567e-5),
                   `t value` = c(1e-6, -41234.56789), `Pr(>|t|)` = c(1.234e-7, .23)))
#-- coefmat-narrow
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = c(a = 1e-10, b = -1.23456789e-10), `Std. Error` = c(1.2345e-8, 2.345567e-9),
                   `t value` = c(1e-6, -.000004123456789), `Pr(>|t|)` = c(1.234e-7, .23)))
#-- coefmat-shared-across-column-magnitudes
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = c(a = 1000, b = 1001.23456789), `Std. Error` = c(.001234567, .00002345567),
                   `t value` = c(1e-6, -41234.56789), `Pr(>|t|)` = c(1.234e-7, .23)))
#-- coefmat-rounded-test-ties
x <- cbind(a = 1, b = 1, t = c(123.45, 123.46, 2.55, -2.55, 1.55), `Pr(t)` = .5)
printCoefmat(x, dig.tst = 1, digits = 7)
#-- coefmat-custom-test-indices
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, cs.ind = 2L, tst.ind = c(1L, 3L))
#-- coefmat-no-test-indices
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, tst.ind = integer())
#-- coefmat-quote
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, quote = TRUE)
#-- coefmat-left
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(37.2, -5.34), `Std. Error` = c(1.88, 0.559),
           `t value` = c(19.86, -9.56), `Pr(>|t|)` = c(8.24e-19, 1.29e-10))
printCoefmat(x, right = FALSE)
#-- coefmat-gap
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(intercept = 37.2, slope = -5.34), `Std. Error` = c(1.88, .559),
           `z value` = c(19.86, -9.56), `p-value` = c(.01, .06))
printCoefmat(x, print.gap = 3)
#-- coefmat-integer-matrix
options(useFancyQuotes = FALSE)
printCoefmat(cbind(a = c(1000L, 1000000L), b = c(1L, 2L), t = c(10000L, 2L), `Pr(t)` = c(1L, 0L)))
#-- coefmat-wrapping-columns
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = c(`long non-ASCII coefficient: café with spaces` = -.12),
                   `Std. Error` = .01, `t value with a long description` = -12, `Pr(>|t|)` = .00013))
#-- coefmat-out-dec
options(useFancyQuotes = FALSE)
x <- cbind(Estimate = c(intercept = 37.2, slope = -5.34), `Std. Error` = c(1.88, .559),
           `z value` = c(19.86, -9.56), `p-value` = c(.01, .06))
options(OutDec = ",")
printCoefmat(x)
#-- coefmat-invalid-shape
printCoefmat(c(1, 2, 3))
#-- coefmat-scientific-legend
options(useFancyQuotes = FALSE, scipen = -2)
printCoefmat(cbind(a = 1, b = 2, t = 3, `Pr(t)` = .0001))
#-- coefmat-row-label-width-at-nine
options(useFancyQuotes = FALSE)
printCoefmat(cbind(Estimate = 1:9, `Std. Error` = 1, `t value` = 1, `Pr(t)` = .06))
#-- coefmat-columns-at-width-boundary
options(useFancyQuotes = FALSE)
x <- matrix(c(1, 2, 3, .05), 1, dimnames = list(NULL, c(
  "12345678901234567890123456789012345678901234567890123456789012345678901", "Std", "t", "Pr(t)")))
printCoefmat(x)
#-- coefmat-missing-labels
options(useFancyQuotes = FALSE)
x <- matrix(c(NA, 2, 3, 4, 5, 6, .1, .01), 2,
            dimnames = list(c(NA, "x"), c(NA, "B", "T", "Pr(t)")))
printCoefmat(x, na.print = NA_character_)
#-- coefmat-p-option-invalid
options(useFancyQuotes = FALSE, show.coef.Pvalues = NA)
x <- cbind(a = 1, b = .23, t = 10, `Pr(t)` = .05)
printCoefmat(x)
#-- coefmat-p-only-column
x <- cbind(`Pr(t)` = .05)
printCoefmat(x, has.Pvalue = TRUE)
#-- coefmat-default-quotes
printCoefmat(cbind(Estimate = c(a = 1.5, b = -2), `Std. Error` = c(.1, .2), `t value` = c(15, -10), `Pr(>|t|)` = c(1e-10, .03)))
#-- coefmat-p-above-one
printCoefmat(cbind(a = 1, b = 2, t = 3, `Pr(t)` = 1 + 2^-52))
printCoefmat(cbind(a = 1, b = 2, t = 3, `Pr(t)` = 1.5))
#-- coefmat-p-above-one-with-stars
printCoefmat(cbind(a = c(1, 2), b = 2, t = 3, `Pr(t)` = c(0.01, 1.2)))
#-- coefmat-fractional-dig-tst
printCoefmat(cbind(a = c(1, 5), t = c(1.04567, -3.35123)), dig.tst = 1.5)
printCoefmat(cbind(a = c(1, 5), t = c(1.04567, -3.35123)), dig.tst = 1)
printCoefmat(cbind(a = c(1, 5), t = c(1.05, -3.35)), dig.tst = 2.7)
#-- coefmat-fractional-dig-tst-pvalue
printCoefmat(cbind(a = 1, b = 2, t = 3, `Pr(t)` = .123456), dig.tst = 1.5)
#-- coefmat-dig-tst-22-5
printCoefmat(cbind(a = 1, t = 3), dig.tst = 22.5)
printCoefmat(cbind(a = 1, b = 2, t = 3.123456789, `Pr(t)` = .123456789), dig.tst = 22.5)
#-- cm-sci-large-warnings
format.pval(NA_real_, scientific = 1e10)
format.pval(c(0.5, 0.4), scientific = 1e10)
format.pval(c(0.5, 1e-20), scientific = 1e10)
format.pval(c(0.5, 1e-7, NA), scientific = 1e10)
format.pval(c(0.5, 1e-7, 1e-20, 0), scientific = -1e10)
#-- cm-sci-large-last
format.pval(1e-7, scientific = 2147483100)
format.pval(1e-7, scientific = 2147483617)
#-- cm-coef-22-and-a-half
printCoefmat(matrix(1.234, 1, 1), digits = 22.5)
printCoefmat(matrix(1.234, 1, 1), digits = 22.999)
