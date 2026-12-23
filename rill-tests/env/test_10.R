# Rill corpus: the error of match.arg() with an empty string among the choices.  Recorded on R 4.5.3.
#-- match-arg-empty-choice
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("q", c("", "b", "c")), error = H); tryCatch(match.arg("q", c("b", "", "c")), error = H); tryCatch(match.arg("q", c("b", "c", "")), error = H)
tryCatch(match.arg("q", c("", "b", "", "c", "d")), error = H); tryCatch(match.arg("q", c(x = "", y = "b", z = "c")), error = H)
#-- match-arg-empty-choice-and-one
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("q", c("", "b")), error = H); tryCatch(match.arg("q", c("b", "")), error = H); tryCatch(match.arg("q", c("", "b", "")), error = H)
tryCatch(match.arg("q", c(" ", "b")), error = H)
#-- match-arg-only-empty-choices
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("q", ""), error = H); tryCatch(match.arg("q", c("", "")), error = H); tryCatch(match.arg("q", character(0)), error = H)
nchar(tryCatch(match.arg("q", ""), error = conditionMessage))
#-- match-arg-empty-choice-and-na
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("q", NA_character_), error = H); tryCatch(match.arg("q", c(NA, "")), error = H); tryCatch(match.arg("q", c("", NA, "b")), error = H)
#-- match-arg-empty-choice-several-ok
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("q", "", several.ok = TRUE), error = H); tryCatch(match.arg("q", c("", "b"), several.ok = TRUE), error = H)
tryCatch(match.arg(c("q", "r"), c("b", "", "c"), several.ok = TRUE), error = H); tryCatch(match.arg("q", c("", NA, "b"), several.ok = TRUE), error = H)
tryCatch(match.arg(c("q", "b"), c("b", "", "c"), several.ok = TRUE), error = H)
#-- match-arg-empty-arg
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(match.arg("", c("", "b")), error = H); tryCatch(match.arg("", c("", "b", "c")), error = H); tryCatch(match.arg("", c("b", "c")), error = H)
match.arg("", ""); tryCatch(match.arg("", c("", "b"), several.ok = TRUE), error = H)
#-- match-arg-empty-default
H <- function(e) cat(conditionMessage(e), "\n")
f <- function(type = c("", "lin", "quad")) match.arg(type)
f(); f("l"); tryCatch(f("z"), error = H)
#-- match-arg-empty-choice-plain-quotes
H <- function(e) cat(conditionMessage(e), "\n"); options(useFancyQuotes = FALSE)
tryCatch(match.arg("q", c("", "b", "c")), error = H); tryCatch(match.arg("q", c("", "b")), error = H)
