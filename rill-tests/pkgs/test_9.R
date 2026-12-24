# Rill corpus: a package's functions are found by their own names, never by a string "package::name" (R 4.5.3).
#-- qualified-string-exists
library(dplyr, warn.conflicts = FALSE); exists("dplyr::lead"); is.null(get0("dplyr::desc")); exists("dplyr::desc", mode = "function"); exists("desc")
#-- qualified-string-get
library(dplyr, warn.conflicts = FALSE); tryCatch(get("dplyr::desc"), error = function(e, ...) conditionMessage(e))
#-- qualified-string-do-call
library(dplyr, warn.conflicts = FALSE); tryCatch(do.call("dplyr::n_distinct", list(1:3)), error = function(e, ...) conditionMessage(e)); do.call("n_distinct", list(1:3))
#-- qualified-string-sapply
library(dplyr, warn.conflicts = FALSE); tryCatch(sapply(1:3, "dplyr::n_distinct"), error = function(e, ...) conditionMessage(e)); sapply(1:3, "n_distinct")
#-- qualified-backticks
library(dplyr, warn.conflicts = FALSE); tryCatch(`dplyr::desc`(1), error = function(e, ...) conditionMessage(e)); `dplyr::desc` <- function(x, ...) "mine"; `dplyr::desc`(1); do.call("dplyr::desc", list(1)); desc(1)
#-- qualified-string-after-failure
invisible(try(library(dplyr, warn.conflicts = stop("x")), silent = TRUE)); tryCatch(do.call("dplyr::n_distinct", list(1:3)), error = function(e, ...) conditionMessage(e)); exists("n_distinct")
#-- function-values-kept
library(dplyr, warn.conflicts = FALSE); f <- desc; g <- n_distinct; f(1:2); g(c(1, 1)); do.call(g, list(1:3)); sapply(1:3, g); identical(g, n_distinct); identical(f, g)
