#-- sum-factor-maxsum-default-edge
length(summary(factor(1:100))); length(summary(factor(1:101))); names(summary(factor(1:101)))[99:100]
length(summary(factor(c(1:99, NA)))); length(summary(factor(c(1:100, NA))))
#-- sum-frame-maxsum-default-edge
dim(summary(data.frame(f = factor(1:7)))); dim(summary(data.frame(f = factor(1:8)))); summary(data.frame(f = factor(1:8)))
#-- sum-default-digits-last-bits
x <- c(62653349.04, 796533945.60, 130085950.04, 59095623.41)
print(as.numeric(summary(x, digits = 22)), digits = 17); print(as.numeric(summary(x)), digits = 17)
#-- sum-factor-codes-one-and-a-half
f <- factor(c("c", "a", "b"), levels = c("a", "b", "c")) / ordered(c("b", "a", "b"), levels = c("a", "b"))
summary(f)
#-- sum-digits-floor-three
options(digits = 4)
summary(c(1.23456, 77.789)); summary(data.frame(x = c(1.23456, 77.789)))
options(digits = 1)
summary(c(1.23456, 77.789)); summary(data.frame(x = c(1.23456, 77.789)))
#-- sum-frame-date-digits-null
summary(data.frame(d = as.Date(c("2024-01-01", "2024-01-03"))), digits = NULL)
#-- sum-frame-print-max-widths
s <- summary(data.frame(a = factor(c("u", "vvvvvvvvvvvv")), b = 1:2))
options(max.print = 3)
print(s)
#-- sum-frame-na-level
f <- addNA(factor(c("a", NA, "a")))
summary(data.frame(f = f)); summary(f)
#-- sum-frame-negative-maxsum
s <- function(...) tryCatch(print(summary(...)), error = function(e) cat(conditionMessage(e), "\n"))
s(factor(c("a", "b", "c")), maxsum = -1.5); s(factor(c("a", "b", "c")), maxsum = -0.99)
#-- sum-frame-print-max-widths-changed
s <- summary(data.frame(a = 1:2, b = 1:2))
options(max.print = 3)
print(s)
