#-- s-digits-inf
print(summary(c(1.234567, 2.345678), digits = Inf)); print(summary(c(1.234567, 2.345678), digits = 1))
#-- s-max-print-one-more
options(max.print = 5); print(summary(c(1, 2, 3))); options(max.print = 4); print(summary(c(1, 2, 3)))
#-- s-frame-digits-na
print(summary(data.frame(a = c(1, NA)), digits = c(3, NA)))
#-- s5-frame-digits-na-more
print(summary(matrix(c(1, 2, 3, NA), 2), digits = c(3, NA)))
print(summary(data.frame(a = c(0, NA), b = c("u", "v")), digits = c(3, NA)))
#-- s-difftime-null-digits
print(summary(as.difftime(1:4 / 7, units = "mins")), digits = NULL)
#-- s5-difftime-null-digits
options(digits = 10); x <- print(summary(as.difftime(1:4 / 7, units = "mins")), digits = NULL)
options(digits = 4); x <- print(summary(as.difftime(c(1:4 / 7, NA), units = "mins")), digits = NULL)
#-- s5-difftime-quote
show <- function(v, ...) invisible(tryCatch(v, error = function(e, ...) cat("E:", conditionMessage(e), "\n")))
s <- summary(as.difftime(1:4 / 7, units = "mins"))
show(print(s, quote = TRUE)); show(print(s, quote = NA)); show(print(s, digits = 0, quote = TRUE)); show(print(s, max = NA, quote = TRUE))
#-- s5-difftime-controls
show <- function(v, ...) invisible(tryCatch(v, error = function(e, ...) cat("E:", conditionMessage(e), "\n")))
s <- summary(as.difftime(1, units = "mins"))
show(print(s, max = NA)); show(print(s, width = NA)); show(print(s, right = NA)); show(print(s, max = NA, right = NA))
#-- s-date-digits-22
print(summary(as.Date(-2667), digits = 22))
#-- s-lm-perfect-correlation
x <- c(1, 2, 3, 5); y <- c(2, 4, 6, 10); print(suppressWarnings(summary(lm(y ~ x), correlation = TRUE))$correlation)
#-- s-lm-digits
m <- lm(mpg ~ wt, mtcars); print(summary(m), digits = 2.7)
#-- s5-lm-digits-fraction
s <- summary(lm(dist ~ speed, cars)); print(s, digits = 2.4); print(s, digits = 2.5); print(s, digits = 4.7)
print(summary(lm(mpg ~ wt, mtcars[1:4, ])), digits = 2.7)
#-- s5-lm-digits-class
s <- summary(lm(dist ~ speed, cars)); print(s, digits = structure(3, class = "foo")); print(s, digits = as.Date(2)); print(s, digits = TRUE)
#-- s5-lm-digits-errors
show <- function(v, ...) invisible(withCallingHandlers(tryCatch(v, error = function(e, ...) cat("E:", conditionMessage(e), "\n")), warning = function(w, ...) invokeRestart("muffleWarning")))
s <- summary(lm(dist ~ speed, cars))
for (d in list(0, NA, 23, Inf, c(NA, 3), numeric(0), "3", list(3), 1i, complex(0))) show(print(s, digits = d))
show(print(s, digits = NULL))
#-- s5-lm-digits-few
show <- function(v, ...) invisible(withCallingHandlers(tryCatch(v, error = function(e, ...) cat("E:", conditionMessage(e), "\n")), warning = function(w, ...) invokeRestart("muffleWarning")))
s <- summary(lm(mpg ~ wt, mtcars[1:4, ])); for (d in list(0, "3", "a", numeric(0), 3+0i)) show(print(s, digits = d))
s <- summary(lm(mpg ~ wt, mtcars[1:2, ])); for (d in list(0, "3", numeric(0), 3+0i)) show(print(s, digits = d))
#-- s5-lm-digits-several-refused
s <- summary(lm(dist ~ speed, cars)); invisible(tryCatch(print(s, digits = c(2, 5)), error = function(e, ...) cat("E:", conditionMessage(e), "\n")))
#-- s5-digits-none
show <- function(v, ...) print(tryCatch(v, error = function(e, ...) conditionMessage(e)))
show(format(summary(1:3), digits = complex(0))); show(format(summary(1:3), digits = data.frame())); show(format(summary(1:3), digits = 1i))
#-- s5-digits-imaginary
show <- function(v, ...) withCallingHandlers(v, warning = function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
show(print(summary(numeric(0)), 1+2i)); show(print(summary(numeric(0)), 1+0i))
#-- s5-print-digits-class
s <- summary(c(1.23456, 2.34567, 1000.5)); print(s, digits = structure(3, class = "foo")); print(s, digits = I(2)); print(s, digits = noquote(2.6))
#-- s5-maxsum-classes
f <- factor(c("a", "b", "c", "c", NA)); g <- factor(c("a", "b", "c", "c"))
print(summary(f, maxsum = as.Date(3))); print(summary(g, maxsum = as.difftime(3, units = "mins"))); print(summary(g, maxsum = as.difftime(2.5, units = "days"))); print(summary(g, maxsum = I(2)))
#-- s5-maxsum-ordered
show <- function(v, ...) withCallingHandlers(print(tryCatch(v, error = function(e, ...) conditionMessage(e))), warning = function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
g <- factor(c("a", "b", "c", "c")); f <- factor(c("a", "b", "c", "c", NA))
show(summary(g, maxsum = ordered(3))); show(summary(g, maxsum = ordered(2, levels = 1:5))); show(summary(g, maxsum = ordered(4, levels = 5:1)))
show(summary(g, maxsum = ordered("b", levels = c("a", "b")))); show(summary(g, maxsum = ordered(c(1, 3)))); show(summary(g, maxsum = ordered(NA, levels = 1:5)))
show(summary(f, maxsum = ordered(3))); show(summary(f, maxsum = ordered(character(0)))); show(summary(f, maxsum = factor(3))); show(summary(g, maxsum = factor(3)))
#-- s5-date-text-uses
show <- function(v, ...) withCallingHandlers(print(tryCatch(v, error = function(e, ...) conditionMessage(e))), warning = function(w, ...) invokeRestart("muffleWarning"))
s <- summary(as.Date(0) + 1i)
show(round(s, 2)); show(paste(s)); show(s + 1); show(s == 1); show(unclass(s)); show(nchar(s)); show(sub("c", "k", s)); show(s - s); show(rev(s)); show(unlist(s)); cat(s, "\n")
s[1] <- 2; show(s); names(s)[2] <- "z"; show(s)
#-- s5-date-text-elements
s <- summary(as.Date(0) + 1i); print(lapply(s, typeof)); print(sapply(s, class)); print(vapply(s, nchar, 1L))
#-- s5-date-text-refused
s <- summary(as.Date(0) + 1i); print(toupper(s))
#-- s5-date-empty
s <- summary(as.Date(0) + 1i); print(format(s[0])); print(names(format(s[0])))
#-- s5-tiny
print(summary(c(9e-310, 1.626e-310, 7.5e-310, 3e-311), digits = 5)); print(summary(c(9e-310, 1.626e-310, 7.5e-310, 3e-311)))
#-- s5-tiny-tie
print(summary(c(3.43e-311, 4e-310), digits = 5))
#-- s5-signif-outside
print(summary(c(1.23456e-15, 9.87654e-13), digits = 3)); print(summary(c(1.23456e25, 9.87654e22), digits = 3))
#-- s5-signif-outside-ties
print(summary(c(1e-300, 1e300), digits = 1)); print(summary(9.3605e117, digits = 8))
#-- s5-count-digits
s <- summary(c(1.5, NA, 3)); s[["NA's"]] <- 123456789.125; print(format(s)); s[["NA's"]] <- 1234567.12345678912; print(format(s))
