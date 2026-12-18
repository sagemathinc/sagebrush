#-- range-recursive-is-a-repeated-argument
# (#16688: range.default's c(..., recursive = TRUE) gets recursive = twice; Rill took it as one more value)
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(3:4, recursive = FALSE)); f(range(recursive = TRUE, 3:4)); f(range("b", "a", recursive = TRUE))
f(range(c(TRUE, NA), recursive = TRUE)); f(range(recursive = TRUE)); f(range(3:4, finite = TRUE, recursive = TRUE))
f(range(3:4, na.rm = TRUE, recursive = TRUE)); f(range(list(1, 2), recursive = TRUE))
range(3:4, recursive = TRUE)
#-- range-rec-is-just-a-value
# (only the exact name: rec = is one more value, as R does)
range(3:4, rec = TRUE)
#-- range-factor-recursive-is-summary-factor
range(factor("a"), recursive = TRUE)
