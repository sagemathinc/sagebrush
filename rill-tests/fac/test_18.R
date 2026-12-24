#-- cut-logical-breaks
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(cut(1:3, NA)); m(cut(1:3, TRUE)); m(cut(1:3, FALSE)); m(cut(numeric(0), NA))
#-- cut-count-infinite
m <- function(e) tryCatch(withCallingHandlers(print(e), warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(cut(1:3, Inf)); m(cut(c(1, Inf), Inf)); m(cut(c(-Inf, Inf), Inf)); m(cut(c(Inf, Inf), Inf)); m(cut(c(1e10, 2e10), Inf))
m(cut(c(-2000000000L, 2000000000L), Inf)); m(cut(c(1000000000L, 1100000000L), 3e9)); m(cut(c(NA, 1), 2147483647))
#-- cut-count-infinite-no-numbers
tryCatch(suppressWarnings(cut(numeric(0), Inf)), error = function(e) conditionMessage(e))
#-- cut-dig-lab-other
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(cut(1:3, 2, dig.lab = NULL))
#-- cut-dig-lab-without-a-value
m <- function(x) tryCatch(x, error = conditionMessage)
m(cut(1:3, 2, dig.lab = -Inf)); m(cut(1:3, c(0, 1.5, 4), dig.lab = -Inf)); m(cut(1:3, 2, dig.lab = NULL)); m(cut(1:3, 2, dig.lab = integer(0))); m(cut(1:3, 2, dig.lab = character(0))); cut(1:3, 2, labels = FALSE, dig.lab = -Inf); cut(1:3, 2, labels = c("u", "v"), dig.lab = NULL)
