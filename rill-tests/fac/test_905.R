#-- gl-ordered-factor-times
w <- function(expr, ...) suppressWarnings(tryCatch(expr, error = function(e, ...) cat(conditionMessage(e), "\n")))
w(gl(ordered("b"), 3)); w(gl(2, ordered("b"))); w(gl(factor("b"), 3)); w(gl(factor("b"), factor("b")))
