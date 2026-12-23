# Rill corpus: format.pval() and printCoefmat() (lib/_rill/coefmat.py) against R 4.5.3: which values share a layout, the
# digits of eps after "<", the penalty of scientific =, the places of coefficients and statistics, the stars.
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- cm-inf-ordinary
options(width = 10000)
p <- format.pval(c(Inf, NaN, NA, 0.5, 1e-07), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-equal
options(width = 10000)
p <- format.pval(c(0.5, 0.1), 3, eps = 0.5)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-limit-4
options(width = 10000)
p <- format.pval(c(0.1234567, 0.0001, 2e-05), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-limit-4-below
options(width = 10000)
p <- format.pval(c(0.1234567, 9.99999e-05), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-digits
options(width = 10000)
p <- format.pval(c(0.1234567, 0.000123), 2, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-limit-3
options(width = 10000)
p <- format.pval(c(0.1234567, 0.001), 1, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-limit-3-below
options(width = 10000)
p <- format.pval(c(0.1234567, 0.0001), 1, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-ulps
options(width = 10000)
p <- format.pval(c(0.1234567, 9.99999999999999e-05), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-ulps-below
options(width = 10000)
p <- format.pval(c(0.1234567, 0x1.a36e2eb1c4324p-14), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-ulps-1
options(width = 10000)
p <- format.pval(c(0.1234567, 0x1.0624dd2f1a9fap-10), 1, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-ulps-1-below
options(width = 10000)
p <- format.pval(c(0.1234567, 0x1.0624dd2f1a9f9p-10), 1, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-scipen
options(width = 10000, scipen = 3)
p <- format.pval(c(0.1234567, 9e-05), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-scipen-negative
options(width = 10000, scipen = -3)
p <- format.pval(c(0.1234567, 0.0001), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-zero
options(width = 10000)
p <- format.pval(c(0, 2, 0.25), 3, eps = -1)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-zero-small
options(width = 10000)
p <- format.pval(c(1e-05, 0, 0.25), 4, eps = 0)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-negative
options(width = 10000)
p <- format.pval(c(-1, -0.5, 0.5, -1e-06), 4, eps = -2)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-group-large
options(width = 10000)
p <- format.pval(c(1, 12.3456, 1000000, 0.001234), 4, eps = 0x1.0000000000000p-52)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-p-missing
options(width = 10000)
p <- format.pval(c(1e-20, NA, NaN, 0.5), 4, eps = 0x1.0000000000000p-52, na.form = "a long text")
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-p-all-missing
options(width = 10000)
p <- format.pval(c(NA_real_, NA_real_), 4, eps = 0x1.0000000000000p-52, na.form = "-")
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-nsmall-infinite
options(width = 10000)
p <- format.pval(c(Inf), 4, eps = 0x1.0000000000000p-52, nsmall = 5)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-format-field
options(width = 10000)
p <- format.pval(c(-0.5, 1e-120, 1e-20), 3, eps = -1)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-1
options(width = 10000)
p <- format.pval(c(1e-20), 1, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-2
options(width = 10000)
p <- format.pval(c(1e-20), 2, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-3
options(width = 10000)
p <- format.pval(c(1e-20), 3, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-4
options(width = 10000)
p <- format.pval(c(1e-20), 4, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-5
options(width = 10000)
p <- format.pval(c(1e-20), 5, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-alone-8
options(width = 10000)
p <- format.pval(c(1e-20), 8, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-fit-8
options(width = 10000)
p <- format.pval(c(0.000123, 1e-20), 4, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-fit-7
options(width = 10000)
p <- format.pval(c(0.00012, 1e-20), 4, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-fit-8-of-3
options(width = 10000)
p <- format.pval(c(0.000123, 1e-20), 5, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-cut-9
options(width = 10000)
p <- format.pval(c(0.1234567, 1e-20), 7, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-cut-10
options(width = 10000)
p <- format.pval(c(0.12345678, 1e-20), 8, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-space-6
options(width = 10000)
p <- format.pval(c(0.1234, 1e-20), 4, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-space-7
options(width = 10000)
p <- format.pval(c(0.12345, 1e-20), 5, eps = 1.23456789e-05)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-widest
options(width = 10000)
p <- format.pval(c(0.12345678, 1e-06, 1e-20), 8, eps = 1.23456789e-07)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-padded
options(width = 10000)
p <- format.pval(c(-Inf, 1e-20, 0.5), 6, eps = 1.23456789e-05, width = 9)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-nsmall
options(width = 10000)
p <- format.pval(c(0.5, 1e-20), 4, eps = 0.0012345, nsmall = 4)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-width
options(width = 10000)
p <- format.pval(c(0.5, 1e-20), 4, eps = 1.23456789e-05, width = 8)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-eps-large
options(width = 10000)
p <- format.pval(c(0.1, 500), 8, eps = 123.456)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-digits-range-0
options(width = 10000)
p <- format.pval(c(0.1), 0, eps = 0x1.0000000000000p-52)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-digits-range-23
options(width = 10000)
p <- format.pval(c(0.1), 23, eps = 0x1.0000000000000p-52)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-digits-22
options(width = 10000)
p <- format.pval(c(0.123456789, 1e-20, 0x1.65e9f80f29211p-22), 22, eps = 0x1.0000000000000p-52)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-true
options(width = 10000)
p <- format.pval(c(0.12, 1, 1e-20), 3, eps = 0x1.0000000000000p-52, scientific = TRUE)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-false
options(width = 10000)
p <- format.pval(c(0x0.0000078a42205p-1022), 1, eps = 0, scientific = FALSE)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-false-above
options(width = 10000)
p <- format.pval(c(0x0.000000c1069cdp-1022), 1, eps = 0, scientific = FALSE)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-na
options(width = 10000, scipen = 9)
p <- format.pval(c(1e-07, 0.5), 1, eps = 0, scientific = NA)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-large
options(width = 10000)
p <- format.pval(c(1e-07), 1, eps = 0, scientific = 1000000000)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-part
options(width = 10000)
p <- format.pval(c(1e-07), 1, eps = 0, scientific = 3.9)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-whole
options(width = 10000)
p <- format.pval(c(1e-07), 1, eps = 0, scientific = 4)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-part-negative
options(width = 10000)
p <- format.pval(c(0.5), 1, eps = 0, scientific = -2.9)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-sci-negative
options(width = 10000)
p <- format.pval(c(0.5), 1, eps = 0, scientific = -3)
cat(paste0('"', p, '"'), sep = "\n")
#-- cm-coef-smallest
options(width = 10000)
m <- cbind(a = c(8.504e-58, -0.5))
rownames(m) <- 1:2
printCoefmat(m, digits = 5, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-one-place-fewer
options(width = 10000)
m <- cbind(a = c(-0.11914), b = c(0))
rownames(m) <- 1:1
printCoefmat(m, digits = 2, cs.ind = 1:2, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-one-place
options(width = 10000)
m <- cbind(a = c(123.46))
rownames(m) <- 1:1
printCoefmat(m, digits = 3, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-one-place-large
options(width = 10000)
m <- cbind(a = c(-12841900), b = c(0x1.2dae19a7bd0acp+33))
rownames(m) <- 1:1
printCoefmat(m, digits = 6, cs.ind = 1:2, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-one-place-1
options(width = 10000)
m <- cbind(a = c(-0x1.6fb840ede3f3ep+6))
rownames(m) <- 1:1
printCoefmat(m, digits = 1, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-two-places
options(width = 10000)
m <- cbind(a = c(3.94562))
rownames(m) <- 1:1
printCoefmat(m, digits = 2, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-columns
options(width = 10000)
m <- cbind(a = c(0.123456, 2), b = c(12.3456, 30))
rownames(m) <- 1:2
printCoefmat(m, digits = 4, cs.ind = 1:2, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-zero
options(width = 10000)
m <- cbind(a = c(0, -0x1.ec5b69d89bee1p+20), b = c(0x1.a4b84ff5d5c76p+5, 100))
rownames(m) <- 1:2
printCoefmat(m, digits = 5, cs.ind = 1:2, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-zeros
options(width = 10000)
m <- cbind(a = c(0, 0, Inf))
rownames(m) <- 1:3
printCoefmat(m, digits = 4, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-no-finite
options(width = 10000)
m <- cbind(a = c(Inf, NA), b = c(NaN, -Inf))
rownames(m) <- 1:2
printCoefmat(m, digits = 4, cs.ind = 1:2, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-missing
options(width = 10000)
m <- cbind(a = c(NA, 1.23456789, Inf, -Inf, NaN))
rownames(m) <- 1:5
printCoefmat(m, digits = 4, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-inf-width
options(width = 10000)
m <- cbind(a = c(0, Inf))
rownames(m) <- 1:2
printCoefmat(m, digits = 4, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-field
options(width = 10000)
m <- cbind(a = c(100, 0x0.86d96f7e9f022p-1022, -10))
rownames(m) <- 1:3
printCoefmat(m, digits = 7, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-tiny
options(width = 10000)
m <- cbind(a = c(0x0.00000000007e8p-1022, 1.5))
rownames(m) <- 1:2
printCoefmat(m, digits = 4, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-huge
options(width = 10000)
m <- cbind(a = c(1.234567e+300, 1.5))
rownames(m) <- 1:2
printCoefmat(m, digits = 4, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-coef-scipen
options(width = 10000, scipen = -9)
m <- cbind(a = c(1.5, 2.25))
rownames(m) <- 1:2
printCoefmat(m, digits = 3, cs.ind = 1:1, tst.ind = integer(),
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-test-round
options(width = 10000)
m <- cbind(a = c(12.3456789, 0.000123456))
rownames(m) <- 1:2
printCoefmat(m, digits = 5, dig.tst = 2, cs.ind = integer(), tst.ind = 1:1,
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-test-digits
options(width = 10000)
m <- cbind(a = c(12.3456789, 0.5))
rownames(m) <- 1:2
printCoefmat(m, digits = 2, dig.tst = 4, cs.ind = integer(), tst.ind = 1:1,
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-test-together
options(width = 10000)
m <- cbind(a = c(12.3456789, 0.5), b = c(3, 2))
rownames(m) <- 1:2
printCoefmat(m, digits = 5, dig.tst = 2, cs.ind = integer(), tst.ind = 1:2,
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-test-missing
options(width = 10000)
m <- cbind(a = c(NA, NaN, Inf, 15))
rownames(m) <- 1:4
printCoefmat(m, digits = 4, dig.tst = 2, cs.ind = integer(), tst.ind = 1:1,
             has.Pvalue = FALSE, quote = TRUE)
#-- cm-stars-limits
options(width = 10000)
m <- cbind(a = c(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1), b = c(0, 0x1.56e1fc2f8f359p-997, 0x1.0624dd2f1a9fbp-10, 0.001, 0x1.0624dd2f1a9fdp-10, 0x1.47ae147ae147ap-7, 0.01, 0x1.47ae147ae147ep-7, 0.05, 0x1.999999999999dp-5, 0x1.9999999999998p-4, 0.1, 0x1.999999999999dp-4, 1))
rownames(m) <- 1:14
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-hidden
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.1, 0.2))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-shown
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0x1.9999999999998p-4, 0.2))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-hidden-1.5
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.5, 1.5))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-missing
options(width = 10000)
m <- cbind(a = c(1, 1, 1), b = c(NA, NaN, 0.05))
rownames(m) <- 1:3
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-all-missing
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(NA_real_, NA_real_))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-shown-0.07
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.07, 0.5))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-boundary
options(width = 10000)
m <- cbind(a = c(1, 1, 1, 1, 1), b = c(0.05, -1e-06, -1e-05, 1.000001, 1.00001))
rownames(m) <- 1:5
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-boundary-near
options(width = 10000)
m <- cbind(a = c(1, 1, 1), b = c(0.02, -9.9e-06, 0x1.0000000000002p+0))
rownames(m) <- 1:3
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-outside
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.05, -1.0001e-05))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-outside-above
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.05, 1.00002))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-stars-outside-inf
options(width = 10000)
m <- cbind(a = c(1, 1), b = c(0.05, Inf))
rownames(m) <- 1:2
printCoefmat(m, cs.ind = 1, tst.ind = integer(), has.Pvalue = TRUE, P.values = TRUE,
             signif.stars = TRUE, signif.legend = FALSE, quote = TRUE)
#-- cm-digits-fraction
p <- c(0.12345, 0.000123456, 1e-7, 0.5)
for (d in c(2, 2.5, 2.999, 3, 1.5, 1)) print(format.pval(p, digits = d))
tryCatch(format.pval(p, digits = 0.9), error = function(e) conditionMessage(e))
#-- cm-group-fraction
format.pval(c(0.7313, 0.00052786), digits = 1.155); format.pval(c(0.7313, 0.00052786), digits = 1)
format.pval(c(1.313e-20, 0.00011611, 0.001), digits = 1.477); format.pval(c(1.313e-20, 0.00011611, 0.001), digits = 1)
#-- cm-eps-fraction
format.pval(c(0.0017, 1.9e-19, 0.005576), digits = 4.248); format.pval(c(0.0017, 1.9e-19, 0.005576), digits = 4)
format.pval(c(3.8e-19, 1.84695e-11), digits = 5.679); format.pval(c(3.8e-19, 1.84695e-11), digits = 5)
format.pval(c(7.896e-05, 2e-20), digits = 3.5, eps = 1e-3); format.pval(c(7.896e-05, 2e-20), digits = 3, eps = 1e-3)
#-- cm-coef-fraction
m <- cbind(a = c(1.23456, 23.4567), b = c(2.3456, 0.001234))
for (d in c(3, 3.4, 3.5, 4)) printCoefmat(m, digits = d)
#-- cm-test-fraction
m <- cbind(Estimate = c(1.23456, 23.4567), SE = c(0.12345, 2.3456), t = c(10.01, 1.2345))
for (d in c(2, 2.4, 2.5, 3)) printCoefmat(m, digits = 5.5, dig.tst = d)
#-- cm-p-fraction
m <- cbind(Estimate = c(1.5, 2.5), t = c(31.3321609, 0.15), `Pr(>|t|)` = c(0.00027133, 0.0089))
for (d in c(2, 2.55, 3)) printCoefmat(m, digits = d, signif.legend = FALSE)
#-- cm-sci-large-two
for (o in c(0, 9)) { options(scipen = o); print(c(format.pval(1e-7, scientific = 1000000001), format.pval(1e-7, scientific = 2147483000), format.pval(1e-7, scientific = 2147483648), format.pval(1e-7, scientific = 1e300))) }
#-- cm-sci-large-negative
for (o in c(0, 9)) { options(scipen = o); print(c(format.pval(1e-7, scientific = -2147483647), format.pval(1e-7, scientific = -2147483648), format.pval(1e-7, scientific = -1e10))) }
