#-- s4-own-mean-matrix
mean.numeric <- function(x, ...) 42; print(summary(matrix(c(1.5, 2, 9, 4), 2)))
#-- s4-own-quantile-matrix
quantile.integer <- function(x, ...) c(0, 1, 2, 3, 4) + 100; print(summary(matrix(1:4, 2)))
#-- s4-own-mean-difftime-frame
mean.double <- function(x, ...) 42; print(summary(data.frame(t = as.difftime(c(1, 2.5, 7), units = "mins"))))
#-- s4-own-sort-matrix
sort.numeric <- function(x, ...) x; print(summary(matrix(c(1.5, 2, 9, 4), 2)))
#-- s4-own-length-matrix
length.default <- function(x, ...) 2L; print(summary(matrix(1:4, 2)))
#-- s4-own-levels-logical-matrix
levels.factor <- function(x, ...) "zz"; print(summary(matrix(c(TRUE, FALSE, NA, TRUE), 2)))
#-- s4-own-mean-vector
mean.numeric <- function(x, ...) 42; print(mean(c(1.5, 2, 9))); print(summary(c(1.5, 2, 9)))
#-- s4-row-lm-constant-as-written
print(summary(lm(c(3, 3, 3, 3) ~ c(1, 2, 3, 5)), correlation = TRUE)$correlation)
#-- s4-row-lm-constant-variables
y <- c(3, 3, 3, 3); x <- c(1, 2, 3, 5); print(summary(lm(y ~ x), correlation = TRUE)$correlation)
#-- s4-own-length-table
length.table <- function(x, ...) 2L; print(summary(matrix(1:4, 2)))
#-- s4-own-length-summary
length.summaryDefault <- function(x, ...) 2L; print(summary(matrix(1:4, 2)))
