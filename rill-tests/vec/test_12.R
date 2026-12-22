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
#-- range-recursive-null-position-counts-other-than-na-rm-and-finite
# (#18758: the first of the arguments other than na.rm and finite decides; use.names counts)
range(use.names = TRUE, recursive = NULL, 3:4); range(na.rm = TRUE, 3:4, recursive = NULL); range(NULL, recursive = NULL, 3:4)
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(na.rm = TRUE, recursive = NULL, 3:4)); f(range(finite = TRUE, recursive = NULL, 3:4))
#-- range-recursive-dispatch-follows-the-first-argument
# (#18758: recursive's own value counts when it comes first: TRUE first, then a Date, is the plain error)
range(recursive = TRUE, as.Date(4))
#-- range-factor-keeps-recursive-null-in-its-call
range(factor("a"), recursive = NULL)
#-- range-recursive-with-factors
# (#18758 final review: a factor first keeps its method's error, recursive = NULL included; a factor after a
# plain first value is the plain repeated argument)
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(ordered(c("a", "b")), recursive = NULL)); f(range(ordered(c("a", "b")), recursive = TRUE))
f(range(3:4, factor("a"), recursive = TRUE))
range(recursive = TRUE, factor("a"))
#-- range-frame-recursive-null
# (the frame first, then recursive =: a value here would be a wrong answer, R gives an error)
range(data.frame(a = 1:3), recursive = NULL)
