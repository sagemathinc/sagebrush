# R 4.5.3 black-box formatting cases.
#-- pval-empty
format.pval(numeric())
#-- pval-null
format.pval(NULL)
#-- pval-missing
format.pval(c(NA, NaN, NA_real_), na.form = "missing")
#-- pval-na-string
format.pval(c(.2, NA), na.form = NA_character_)
#-- pval-eps-below-equal-above
format.pval(c(0, 2^-53, 2^-52, 2^-51, .25))
#-- pval-eps-short
format.pval(c(8.24e-19, 1.29e-10), digits = 3)
#-- pval-eps-alone
format.pval(c(0, 3e-50, NA))
#-- pval-many-magnitudes
format.pval(c(.23456, .02, .00123456, .000098765, .0000123456, 1e-21, NA))
#-- pval-groups-in-original-order
format.pval(c(1e-8, .01, 0, 1e-5, NA, .2))
#-- pval-common-scientific
format.pval(c(0, .0001, .2))
#-- pval-common-fixed
format.pval(c(.010, .002, .5, 1))
#-- pval-digits-one-cutoff
format.pval(c(0, .00098, .001, .12), digits = 1)
#-- pval-digits-three
format.pval(c(0, .000123456, .0158765, 1e-12, NA), digits = 3)
#-- pval-digits-seven
format.pval(c(0, .000987654321, .0987654321, 1e-20, NA), digits = 7)
#-- pval-digits-option
options(digits = 4)
format.pval(c(.123456, .00123456, 0))
#-- pval-digits-option-clamp
options(digits = 1)
format.pval(c(.123456, .00123456, 0))
#-- pval-custom-eps
format.pval(c(0, .0001, .00123456, .5, NA), eps = .00123456, digits = 7)
#-- pval-zero-eps
format.pval(c(0, -1, .1, NA), eps = 0)
#-- pval-special-values
format.pval(c(Inf, -Inf, NaN, NA, .128, -1))
#-- pval-unnames
format.pval(c(a = .17, b = 1e-8, c = NA))
#-- pval-drop-dimensions
format.pval(matrix(c(.1, .001, .0001, NA), 2, dimnames = list(c("A", "B"), c("p", "q"))))
#-- pval-nsmall
format.pval(c(0, .001, .002, .1, 1, NA), nsmall = 7)
#-- pval-field-width
format.pval(c(0, .01, .2345, NA), width = 10)
#-- pval-scientific
format.pval(c(0, .01, .2345), scientific = TRUE)
#-- pval-scipen
options(scipen = 12)
format.pval(c(0, 1e-10, .5))
#-- pval-out-dec
options(OutDec = ",")
format.pval(c(0, .12, .1234567e-11, NA))
#-- pval-digit-error
format.pval(.5, digits = 0)
#-- pval-named-partial
format.pval(dig = 3, c(.002345, .18234, 0))
#-- pval-custom-eps-with-nsmall
options(scipen = 3)
format.pval(c(.01, 6.6e-13, NA), eps = 1e-5, nsmall = 12)
#-- pval-logical
format.pval(c(TRUE, FALSE, NA))
#-- pval-integer
format.pval(c(100L, 1L, 0L, NA_integer_))
