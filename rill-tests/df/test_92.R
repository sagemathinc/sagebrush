# Rill corpus: a program's own format method for the numbers beside a data frame's strings, second part, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_92.out.json (run.py --regen).
#-- df92-sweep
# (sweep() takes only the dimensions from the matrix, and formats nothing)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); sum(sweep(d, 2, c(1, 2), "=="))
format.numeric <- function(x, ...) stop("formatted"); sweep(d, 2, c(1, 2), "=="); sweep(d, 1, 1:3, "=="); f <- data.frame(x = 1:3, y = factor(1:3)); sum(sweep(f, 2, c(1, 2), "=="))
tryCatch(sweep(d, 2, 1:2), error = conditionMessage)
#-- df92-earlier-errors
# (an error in use = or method = comes before the formatting; without rows, or with no numbers, nothing is formatted)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cor(d, use = "bad"), error = conditionMessage); tryCatch(cor(d, method = "bad"), error = conditionMessage); cor(d[0, ]); rowSums(d[0, ])
g <- data.frame(y = c("a", "b"), l = c(TRUE, FALSE)); tryCatch(cor(g), error = conditionMessage); tryCatch(rowSums(g), error = conditionMessage); tryCatch(sum(g), error = conditionMessage); tryCatch(scale(g), error = conditionMessage)
#-- df92-no-method
# (R's errors without a method, or with one for another type or in a function)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.double <- function(x, ...) stop("formatted")
h <- function() { format.numeric <- function(x, ...) stop("formatted"); e <- function(v) tryCatch(v, error = conditionMessage); c(e(cor(d)), e(cov(d)), e(scale(d)), e(rowSums(d)), e(colMeans(d)), e(sum(d)), e(range(d))) }; h()
#-- df92-numbers-only
d <- data.frame(x = 1:3, y = c(2, 4, 7)); format.numeric <- function(x, ...) stop("formatted"); cor(d)[1, 2]; scale(d)[1, ]; rowSums(d); colMeans(d); sum(d); range(d); sum(sweep(d, 2, 1:2))
#-- df92-cor
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cor(d), error = conditionMessage)
#-- df92-cov
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cov(d), error = conditionMessage)
#-- df92-cor-y
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cor(1:3, d), error = conditionMessage)
#-- df92-cor-strings-y
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cor(c("a", "b", "c"), d), error = conditionMessage)
#-- df92-cov-spearman
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(cov(d, method = "spearman"), error = conditionMessage)
#-- df92-scale
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(scale(d), error = conditionMessage)
#-- df92-rowsums
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(rowSums(d), error = conditionMessage)
#-- df92-colsums
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(colSums(d), error = conditionMessage)
#-- df92-rowmeans
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(rowMeans(d), error = conditionMessage)
#-- df92-colmeans
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(colMeans(d), error = conditionMessage)
#-- df92-sum
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(sum(d), error = conditionMessage)
#-- df92-prod
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(prod(d), error = conditionMessage)
#-- df92-min
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(min(d), error = conditionMessage)
#-- df92-max
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(max(d), error = conditionMessage)
#-- df92-range
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(range(d), error = conditionMessage)
#-- df92-sum-second
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) stop("formatted")
tryCatch(sum(data.frame(a = 1:2, b = 3:4), d), error = conditionMessage)
