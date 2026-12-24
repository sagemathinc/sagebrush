# Rill corpus: match.arg() of one choice.  Recorded on R 4.5.3.
#-- match-arg-one-choice
H <- function(e) cat(conditionMessage(e), "\n")
f <- function(k = "one") match.arg(k)
tryCatch(f("two"), error = H)
g <- function(k = c("one", "two")) match.arg(k)
tryCatch(g("three"), error = H)
tryCatch(match.arg(c("x", "q"), "y", several.ok = TRUE), error = H)
