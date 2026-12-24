#-- zapsmall-logarithm-not-rounded-down
zapsmall(c(5, 1e-7, 3e-8))
#-- zapsmall-infinite-largest
zapsmall(c(12.345, -Inf, 0.4))
#-- zapsmall-data-frame-refused
zapsmall(data.frame(a = c(1, 1e-20)))
#-- prop-table-without-cells
a <- function(z, ...) cat(class(z), "|", dim(z), "|", length(dimnames(z)), typeof(z), length(z), "\n")
prop.table(table(numeric(0)))
a(prop.table(table(numeric(0)))); a(prop.table(table(character(0)))); a(prop.table(table(numeric(0), numeric(0)))); a(prop.table(table(numeric(0)), 1)); a(proportions(table(numeric(0)))); a(prop.table(table(factor(character(0), levels = "a"))))
#-- diff-of-null
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(diff(NULL, 0)); f(diff(NULL)); f(diff(NULL, 1)); f(diff(NULL, 2, 0)); f(diff(NULL, -1)); f(diff(NULL, c(1, 2))); f(diff(NULL, 0.5)); f(diff(NULL, 1.5)); f(diff(numeric(0), 0))
