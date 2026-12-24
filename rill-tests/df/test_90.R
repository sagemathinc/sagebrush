#-- df90-var-own-format
# (a column of numbers beside strings is formatted on its way to a matrix, with the program's method)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); var(d)[1, 1]
#-- df90-var-own-format-y
d <- data.frame(x = c(1.5, 2, 4), y = c("2", "4", "6")); format.double <- function(x, ...) rep("5", length(x)); var(1:3, d)
#-- df90-var-own-format-factor
d <- data.frame(x = 1:3, y = factor(c("2", "4", "6"))); format.integer <- function(x, ...) rep("5", length(x)); var(d)
#-- df90-as-matrix-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); as.matrix(d)
#-- df90-t-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); t(d)
#-- df90-apply-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); apply(d, 1, function(r) r[1])
#-- df90-index-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); d[cbind(1:2, 1:2)]
#-- df90-own-format-other-type
# (a method for the other type of number, for strings or for any value isn't one the columns get)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.double <- format.character <- format.default <- format.logical <- function(x, ...) rep("5", length(x))
var(d)[1, 1]; as.matrix(d)
#-- df90-own-format-local
d <- data.frame(x = 1:3, y = c("2", "4", "6"))
f <- function() { format.numeric <- function(x, ...) rep("5", length(x)); list(var(d), as.matrix(d)) }; f()
#-- df90-own-format-numbers-only
# (no strings, so nothing is formatted)
d <- data.frame(x = 1:3, y = c(2, 4, 7)); format.numeric <- function(x, ...) rep("5", length(x)); var(d); cor(d)[1, 2]; cov(d)[2, 2]; t(d); sd(d$x); sd(c("1", "2", "4"))
#-- df90-own-format-cor-cov
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x))
tryCatch(cor(d), error = conditionMessage); tryCatch(cov(d), error = conditionMessage); tryCatch(scale(d), error = conditionMessage); tryCatch(!d, error = conditionMessage); tryCatch(rowSums(d), error = conditionMessage)
