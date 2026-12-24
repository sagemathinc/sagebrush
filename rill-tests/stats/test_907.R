#-- sum-factor-maxsum-string-compare
s <- function(n, m, ...) tryCatch(print(summary(factor(rep(letters[1:n], n:1)), maxsum = m)), error = function(e, ...) cat(conditionMessage(e), "\n"))
s(3, "10"); s(7, "10"); s(3, " 3"); s(3, "1e1"); s(3, "07"); s(12, "2"); s(12, "10"); s(7, "3")
#-- sum-default-digits-16
x <- c(1/3, 2/3, 1/7)
for (d in c(14, 15, 16, 22)) print(as.numeric(summary(x, digits = d)) - as.numeric(summary(x)))
