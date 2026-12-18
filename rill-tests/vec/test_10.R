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
#-- range-recursive-null-after-the-first-is-dropped
# (#18758: a recursive = NULL after the first argument is dropped before range.default sees it; first or alone,
# or any other value, it is still the repeated argument)
range(3:4, recursive = NULL); range(3:4, recursive = c()); x <- NULL; range(3:4, recursive = x); range("b", recursive = NULL)
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(recursive = NULL)); f(range(recursive = NULL, 3:4)); f(range(3:4, recursive = list())); f(range(3:4, recursive = logical(0)))
range(factor("a"), recursive = NULL)
