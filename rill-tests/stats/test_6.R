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
#-- stats-sum-rev-missing-refused
rev(summary(numeric(0)))
#-- stats-sum-rev-strings-refused
rev(summary(c("a", "b")))
