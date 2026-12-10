#-- qualified-call
base::sum(1:3)
#-- qualified-call-error
base::sum("a")
#-- qualified-call-error-in-function
f <- function() base::sum("a"); f()
#-- qualified-value
x <- base::paste; x("a", "b")
#-- qualified-ignores-user-binding
sum <- function(...) 99; base::sum(1:3); sum(1:3)
#-- triple-colon
stats:::median(c(3, 1, 2))
#-- qualified-operator
base::`+`(1, 2)
#-- qualified-strings
base::"sum"(1:2); "base"::sum(1:2)
#-- qualified-stats
stats::median(c(5, 1, 3)); stats::sd(c(1, 2, 3, 4))
#-- qualified-utils
utils::head(letters, 3); utils::tail(1:10, 2)
#-- qualified-value-constant
base::pi; base::letters[1:3]
#-- qualified-warning
stats::median(c(1, 2)) ; as.integer(base::paste("x"))
#-- qualified-warning-call
f <- function() base::sqrt(-1); f()
#-- qualified-warning-top
base::log(-1)
#-- qualified-in-sapply
sapply(1:3, base::sqrt)
#-- qualified-nested
base::sum(stats::median(c(1, 2, 3)), base::max(4, 5))
#-- require-namespace
requireNamespace("stats")
#-- require-namespace-value
x <- requireNamespace("utils", quietly = TRUE); x
#-- require-namespace-in-if
if (requireNamespace("stats", quietly = TRUE)) cat("yes\n")
#-- qualified-method-error
f <- function() base::seq(1, 10, by = -1); f()
#-- qualified-method-error-top
base::seq(1, 10, by = -1)
#-- method-error-unqualified
f <- function() seq(1, 10, by = -1); f()
#-- forwarded-dots-error
f <- function(...) base::sum(...); f("a")
#-- forwarded-dots-method-error
f <- function(...) base::seq(...); f(1, 10, by = -1)
#-- forwarded-dots-value
f <- function(...) base::sum(...); f(1, 2, 3)
#-- require-namespace-quietly-unforced
requireNamespace("base", quietly = {cat("effect\n"); TRUE}); cat("done\n")
#-- require-namespace-quietly-stop
x <- requireNamespace("stats", quietly = stop("forced")); x
