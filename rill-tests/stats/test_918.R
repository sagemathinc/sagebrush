#-- s7-signif-ties
show <- function(x, d) cat(d, sprintf("%.17g", signif(x, d)), sprintf("%.17g", summary(x, digits = d)[["Mean"]]), "\n")
for (d in c(3, 12, 13)) for (x in c(0.45, 7676.082903355, 0.002436437911225, 6.125, 2.5e5)) show(x, d)
f <- function(x, d) cat(d, sprintf("%.17g", summary(x, digits = d)[["Mean"]]), "\n")
f(4.5e-12, 1); f(2.345e-15, 3); f(1.235e-19, 3); f(3.45e21, 2); f(8.125e24, 3); f(1.234567890125e30, 12); f(9.3605e25, 4)
#-- s7-frame-ties
for (x in c(1.000000000005, 7.782719163855, 4.60512345675e-08, 3.21098765432e-05, 1.234567890125e+15, 1.234567890125e+30)) for (d in c(11, 12, 15)) print(summary(data.frame(x = x), digits = d))
#-- s7-frame-difftime
print(summary(data.frame(x = as.difftime(c(7676.082903355, NA), units = "mins")), digits = 12))
#-- s7-frame-date
print(summary(data.frame(x = as.Date(c(7676.5, NA)))))
#-- s7-signif-beyond
print(summary(8.705155897625e-48, digits = 12), digits = 12)
#-- s7-signif-beyond-frame
print(summary(data.frame(x = 4.994414925355e+40), digits = 12))
#-- s3-signif-power-22-limit
f <- function(x, d, ...) cat(sprintf("%.17g", summary(x, digits = d)[["Min."]]), "\n"); f(2.5e22, 1); f(8.5e22, 1); f(2.5e-22, 1); f(2.5e-21, 1); f(1.234567890125e33, 12)
#-- s3-signif-power-23
f <- function(x, d, ...) cat(sprintf("%.17g", summary(x, digits = d)[["Min."]]), "\n"); f(2.5e-23, 1)
#-- s3-signif-beside-power
f <- function(x, d, ...) cat(sprintf("%.17g", summary(x, digits = d)[["Min."]]), "\n"); f(as.numeric("0x1.4adf4b7320334p+86"), 4)
#-- s3-frame-difftime-tie
print(summary(data.frame(t = as.difftime(c(1.000000000005, 3.000000000015), units = "mins")), digits = 12))
#-- own-methods-matrix
summary.integer <- function(object, ...) "S"
summary(matrix(c(1.5, 2)))
format.summaryDefault <- function(x, ...) "F"
summary(matrix(c(1.5, 2)))
#-- own-methods-default
summary.default <- function(object, ...) "D"
summary(as.Date(0:3))
summary(matrix(1:4, 2))
summary(1:3)
#-- own-methods-matrix-refused
summary.numeric <- function(object, ...) "S"
summary(matrix(c(1.5, 2)))
