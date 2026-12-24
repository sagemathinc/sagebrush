#-- margin-classed-difftime
prop.table(matrix(1:4, 2), as.difftime(1, units = "days"))
#-- margin-date
tryCatch(prop.table(matrix(1:4, 2), as.Date(1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- margin-a-function
tryCatch(prop.table(matrix(1:4, 2), sum), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- margin-a-symbol
tryCatch(prop.table(matrix(1:4, 2), quote(a)), error = function(e) cat("E:", conditionMessage(e), "\n"))
