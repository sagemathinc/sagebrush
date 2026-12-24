# format(big.mark =): the strings' common width, and then the marks.
#-- mark-carry-widens
format(c(99999.5, 20.62), digits = 4, big.mark = ",")
#-- mark-below-half-does-not
format(c(99999.4, 20.62), digits = 4, big.mark = ",")
#-- mark-carry-negative-and-missing
format(c(-99999.5, 20.62), digits = 4, big.mark = ",")
format(c(-99999.4, 20.62), digits = 4, big.mark = ",")
format(c(99999.5, NA, 20.62), digits = 4, big.mark = ",")
#-- mark-carry-no-mark-put-in
format(c(999.6, 0.083), digits = 1, big.mark = ",", scientific = FALSE)
format(c(999.4, 0.083), digits = 1, big.mark = ",", scientific = FALSE)
#-- mark-width-up-to-the-common-one
format(1234L, width = 4, big.mark = ",")
format(1234L, width = 5, big.mark = ",")
format(c(1234.5, 1), digits = 4, width = 4, big.mark = ",")
format(c(1234.5, 1), digits = 4, width = 5, big.mark = ",")
#-- mark-width-with-a-carry
format(c(99999.5, 20.62), digits = 4, width = 9, big.mark = ",")
format(c(99999.5, 20.62), digits = 4, width = 10, big.mark = ",")
#-- mark-width-two-marks
format(c(1234567L, NA, -3L), width = 9, big.mark = ",")
format(c(-99999.5, 1234567.25), nsmall = 2, width = 12, big.mark = ",")
#-- mark-width-trim
format(1234L, width = 5, trim = TRUE, big.mark = ",")
format(c(99999.5, 20.62), digits = 4, trim = TRUE, big.mark = ",")
#-- mark-width-no-digits-to-mark
format(12, width = 6, big.mark = ",")
format(123456, width = 9, scientific = TRUE, big.mark = ",")
#-- mark-matrix-and-summary
format(matrix(c(99999.5, 20.62), 1), digits = 4, big.mark = ",")
format(summary(c(99999.5, 20.62)), digits = 4, big.mark = ",")
#-- mark-prettynum-and-formatc
prettyNum(c(99999.5, 20.62), big.mark = ",")
formatC(c(99999.5, 20.62), digits = 2, format = "f", width = 10, big.mark = ",")
