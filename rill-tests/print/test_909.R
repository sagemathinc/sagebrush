# Rill corpus: formatC(): modes and formats given as data frames, factors beside other cells.
#-- g6-mode-frame-two
show <- function(expr, ...) withCallingHandlers(tryCatch(print(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""); invokeRestart("muffleWarning") })
show(formatC(1.5, mode = data.frame(a = c("integer", NA))))
show(formatC(1.5, mode = data.frame(a = "integer", b = NA)))
show(formatC(1.5, mode = data.frame(a = c(NA, "integer"))))
show(formatC(1.5, mode = data.frame(a = c("double", NA))))
show(formatC(1.5, mode = data.frame(a = c(NA, "real"))))
show(formatC(1.5, mode = data.frame(a = factor(c("integer", NA)))))
#-- g6-frame-ordered-beside
show <- function(expr, ...) withCallingHandlers(tryCatch(print(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""); invokeRestart("muffleWarning") })
show(formatC(1.5, digits = data.frame(a = 1, b = factor("a", levels = c("0", "a"), ordered = TRUE))))
show(formatC("a", width = data.frame(a = 1, b = factor("a", levels = c("0", "a"), ordered = TRUE))))
show(formatC("a", width = data.frame(a = factor("a"), b = factor("a", levels = c("0", "a"), ordered = TRUE))))
#-- g6-digits-list-width-zero-plain
show <- function(expr, ...) withCallingHandlers(tryCatch(print(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""); invokeRestart("muffleWarning") })
show(formatC(1.25, digits = list(3), width = 0))
show(formatC(1.25, digits = list("5"), width = 0))
show(formatC(1.25, digits = list(60+1i), width = 0))
