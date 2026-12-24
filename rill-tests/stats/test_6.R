#-- stats-sum-1
paste0("[", summary(data.frame(a = c(1.5, NA, 3), b = c(NA, NA, 2))), "]")
paste0("[", summary(data.frame(a = c(2, rep(NA, 1200)), b = 1:1201)), "]")
paste0("[", summary(data.frame(a = c(2L, 4L, rep(NA, 12000)))), "]")
#-- stats-sum-2
summary(data.frame(a = c(2, rep(NA, 1200)), b = 1:1201))
summary(data.frame(a = c(2.25, NA, 3), g = factor(c("u", "v", "u"))))
#-- stats-sum-3
d <- data.frame(a = c(1L, NA))
d$f <- factor(c("x", NA))
d$s <- c("x", NA)
d$l <- c(TRUE, NA)
paste0("[", summary(d), "]")
#-- stats-sum-4
paste0("[", summary(data.frame(a = c(NA_real_, NA))), "]")
paste0("[", summary(data.frame(a = c(-1e10, NA, 0.5)), digits = 2), "]")
#-- stats-sum-5
format(summary(c(1.5, 2, 3)))
format(summary(c(1.5, NA, 3)))
format(summary(c(1234.5678, NA, 3)))
format(summary(c(1L, NA, 3L)))
#-- stats-sum-6
s <- summary(c(1.5, NA, 3))
format(s, digits = 2)
format(s, 2)
do.call("format", list(s))
format(s, width = 8)
paste(names(s), format(s))
#-- stats-sum-7
format(summary(c(1000.5, 2, NA)), trim = TRUE, nsmall = 5)
format(summary(c(12345678, NA, 3)), big.mark = ",")
format(summary(c(1.5, NA, 3)), scientific = TRUE)
#-- stats-sum-8
format(summary(c(1e-12, 0, NA)))
format(summary(c(1e-7, 1)))
format(summary(c(1e-7, 1)), digits = NULL)
format(summary(c(1e-12, 1)), digits = NULL)
#-- stats-sum-9
options(digits = 10)
format(summary(c(1.23456789, NA, 2)))
options(digits = 3)
format(summary(c(1.23456789, NA, 2)))
#-- stats-sum-10
format(summary(numeric(0)))
format(summary(c(NA_real_, NA)))
format(summary(c(-Inf, 1, NA)))
#-- stats-sum-11
s <- summary(c(1.5, NA, 3))
s[1] <- 100
format(s)
names(s) <- NULL
format(s)
#-- stats-sum-12
s <- summary(c(1.5, NA, 3))
format(x = s, 2)
format(s, 2, width = 8)
options(digits = 3)
format(summary(c(1234.5678, 2.5)), digits = NULL)
#-- stats-sum-13
s <- summary(c(1.5, 2, NA))
s[["SD"]] <- 0.25
s
format(s)
#-- stats-sum-own-format-refused
s <- summary(c(1.5, 2, NA))
format.summaryDefault <- function(x, ...) "mine"
format(s)
#-- stats-sum-own-print-refused
s <- summary(c(1.5, 2, NA))
print.summaryDefault <- function(x, ...) cat("mine\n")
s
#-- stats-sum-many-digits-refused
format(summary(c(1e-10, 1)), digits = 19)
#-- stats-sum-14
s <- summary(c(TRUE, FALSE, NA))
s[["SD"]] <- 0.25
s
format(s)
s <- summary(c(TRUE, FALSE, NA))
s[2] <- NA
s
s <- summary(c("a", "b"))
s[2] <- NA
s
rev(summary(c(1, 2, 4)))
#-- stats-sum-own-format-strings-refused
format.summaryDefault <- function(x, ...) "own"
format(summary(c("a", "b")))
#-- stats-sum-digits
s <- summary(c(1e-7, 1))
format(s, digits = 2.4)
format(s, digits = 2.5)
format(s, digits = 1.5)
format(summary(c(0, 0.00718, 681.5)), digits = 2.4)
format(summary(c(0, 0.00718, 681.5)), digits = 2.3)
format(summary(1:3), digits = TRUE)
format(summary(c(1.5, 30)), 2, trim = TRUE)
m <- function(...) tryCatch(format(summary(1:3), ...), error = function(e) cat(conditionMessage(e), "\n"))
m(digits = 0)
m(digits = 23)
m(digits = NA)
m(digits = "3")
m(digits = quote(x))
m(digits = numeric(0))
m(digits = 2i)
m(nsmall = 50)
m(width = NA)
m(trim = NA)
#-- stats-sum-count
s <- summary(c(1, NA))
s[7] <- 1e-12
s
format(s)
s[["SD"]] <- 0.25
format(s)
s <- summary(c(1, NA))
s[7] <- NaN
format(s)
s[7] <- NA
format(s)
format(summary(c(NA_real_, NA)), nsmall = 3)
#-- stats-sum-own-table-format-refused
format.table <- function(x, ...) rep("mine", length(x))
print(summary(c(1, NA)))
#-- stats-sum-own-table-frame-refused
format.table <- function(x, ...) rep("mine", length(x))
paste0("[", summary(data.frame(a = c(1.5, NA, 3))), "]")
#-- stats-sum-own-date-print-refused
print.summaryDefault <- function(x, ...) cat("mine\n")
print(summary(as.Date("2001-01-01")))
#-- stats-sum-own-date-format-refused
format.summaryDefault <- function(x, ...) "mine"
format(summary(as.Date("2001-01-01")))
#-- stats-sum-digits-named
precision <- c(price = 3, weight = 2.4)
s <- summary(c(1.23456, NA, 700))
format(s, digits = precision["price"])
format(s, digits = precision["weight"])
format(s, precision["price"])
format(s, digits = matrix(3))
d <- data.frame(price = c(1.234, 5.678), weight = c(10.12345, 20.5))
sapply(names(d), function(n) format(summary(d[[n]]), digits = precision[n]))
#-- stats-sum-digits-several
s <- summary(c(1.23456, 2, 700))
format(s, digits = c(2, 4))
format(s, digits = c(4, 2))
format(s, digits = c(4, 0))
format(s, digits = c(3, NA))
format(s, digits = c(3, NaN))
format(summary(c(1.5, NA, 700)), digits = c(3, NA))
format(summary(c(1e-7, 1)), digits = c(2, 4))
format(summary(c(1e-7, 2, 700)), digits = c(2, 9))
format(summary(c(1e-7, 2, 700)), digits = c(9, 2))
format(summary(c(1e-7, 1.5, 700)), digits = c(2.6, 5.5))
tryCatch(format(s, digits = c(0, 4)), error = function(e) conditionMessage(e))
#-- stats-sum-own-table-factor
format.table <- function(x, ...) { cat("called\n"); rep("mine", length(x)) }
summary(data.frame(g = factor(c("u", "v", "u"))))
summary(data.frame(g = factor(c("u", NA)), d = as.Date(c("2024-01-01", "2024-01-03"))))
#-- stats-format-nsmall-none
format(c(Inf, Inf), nsmall = 3); format(c(Inf, NA), nsmall = 3); format(c(NA_real_, NaN), nsmall = 3)
format(c(NA, NA_real_), nsmall = 3); format(c(-Inf, 1), nsmall = 3)
format(summary(c(Inf, NA)), nsmall = 3)
#-- stats-sum-digits-missing-refused
format(summary(c(1.5, Inf)), digits = c(3, NA))
#-- stats-sum-digits-missing-zeros
format(summary(c(0, 0)), digits = c(3, NA))
#-- stats-sum-own-table-digits
format.table <- function(x, ...) "mine"
summary(data.frame(g = factor("u")), digits = 3)
#-- stats-sum-print-digits-one
s <- summary(c(1.23456, 2, 700))
print(s, digits = 3)
print(s, digits = c(a = 2))
print(s, digits = c(4, 3))
r <- tryCatch(print(s, digits = NULL), error = function(e) conditionMessage(e)); r
#-- stats-sum-print-digits-several
print(summary(c(1e-7, 1)), digits = c(2, 4))
#-- stats-sum-print-digits-zero
s <- summary(c(1.5, 2))
r <- tryCatch(print(s, digits = 0), error = function(e) conditionMessage(e)); r
#-- stats-sum-frame-digits-zero
d <- data.frame(x = c(1.23456, 700))
r <- tryCatch(summary(d, digits = 0), error = function(e) conditionMessage(e)); r
#-- stats-sum-digits-tiny
print(summary(1e-305), digits = 2)
print(summary(1e-305), digits = c(2, 2))
format(summary(1e-305), digits = 2)
format(summary(1e-305), digits = c(p = 2))
format(summary(c(3e-306, 1e-305)), digits = c(4, 2))
#-- stats-sum-print-digits-large
print(summary(1:3), digits = c(2, Inf))
print(summary(1:3), digits = c(2, 1e10))
print(summary(1:3), digits = c(2L, 2147483644L))
print(summary(Inf), digits = c(2, NA))
print(summary(c(123456.789, NA, 2)), digits = c(3, 1e10))
#-- stats-sum-print-digits-unread
print(summary(as.difftime(1:3, units = "days")), digits = NULL)
print(summary("a"), digits = c("2", "3"))
print(summary(c(TRUE, NA)), digits = c("2", "3"))
summary(data.frame(d = as.Date("2021-01-01")), digits = 0)
summary(data.frame(d = as.Date("2021-01-01")), digits = 23)
summary(data.frame(), digits = 0)
#-- stats-sum-print-digits-own-format
format.table <- function(x, ...) "mine"
format.summaryDefault <- function(x, ...) "mine"
print(summary(1:3), digits = c(2, 3))
#-- stats-sum-print-digits-fraction
print(summary(1:3), digits = 2.5)
print(summary(c(1e-7, 1)), digits = c(2, 2))
print(summary(c(0.123456, 1)), digits = c(3.7, 4))
summary(data.frame(x = c(0.123456, 1)), digits = 3.7)
#-- stats-sum-print-digits-fraction-refused
print(summary(c(1e-7, 1)), digits = c(2.5, 4))
#-- stats-sum-print-digits-fraction-one
print(summary(c(1e-7, 1)), digits = 2.5)
#-- stats-sum-frame-digits-fraction
summary(data.frame(x = c(1e-7, 1)), digits = 2.5)
#-- stats-sum-print-digits-own-print
print.summaryDefault <- function(x, ...) cat("mine\n")
tryCatch(print(summary(1:3), digits = NULL), error = function(e) conditionMessage(e))
#-- stats-sum-print-digits-factor
suppressWarnings(print(summary(1:3), digits = factor(3)))
#-- stats-sum-frame-digits-factor
suppressWarnings(summary(data.frame(x = 1:3), digits = factor(2)))
#-- stats-sum-digits-integer-limit
suppressWarnings(format(summary(1:3), digits = c(2L, 2147483644L)))
#-- stats-sum-digits-integer-below-limit
format(summary(1:3), digits = c(2L, 2147483643L))
#-- stats-sum-digits-zeros-several
suppressWarnings(format(summary(c(0, Inf)), digits = c(2, 4)))
#-- stats-sum-digits-named-huge
tryCatch(suppressWarnings(format(summary(1:3), digits = c(a = 1e10))), error = function(e) conditionMessage(e))
#-- stats-sum-digits-large-and-small
s <- summary(c(1e300, 1e-200))
format(s, digits = c(3, 400))
print(s, digits = c(3, 400))
#-- stats-sum-digits-large-and-small-kept
print(summary(c(1e200, 1e-250)), digits = c(3, 1e7))
#-- stats-sum-print-digits-missing
print(summary(c(1, 2)), digits = c(3, NA))
#-- stats-sum-print-digits-missing-zeros
print(summary(c(0, 0)), digits = c(3, NA))
#-- stats-sum-print-digits-missing-inf
print(summary(c(-Inf, Inf)), digits = c(3, NA))
print(summary(Inf), digits = 3+0i)
#-- stats-sum-print-digits-count
s <- summary(c(1, NA, 2))
print(s, digits = c(2, 8))
s["NA's"] <- 0.123456789
print(s, digits = 3)
#-- stats-sum-print-digits-count-changed
s <- summary(c(1, NA, 2))
s["NA's"] <- 0.123456789
print(s, digits = c(2, 8))
#-- stats-sum-frame-digits-count
summary(data.frame(x = c(0.001234, NA, 2)), digits = 2.5)
