#-- negative-zero-fixed
print(-0)
print(c(-0, 1.25))
format(c(-0, 100))
summary(c(-0.00001, 0, 123456))
as.character(-0)
#-- negative-zero-scientific
print(c(-0, 1e10, 1e-10))
print(c(-0, 1e300))
format(-0, scientific = TRUE)
print(matrix(c(-0, 1e-20, 1, 2), 2))
data.frame(a = c(-0, 1e-20))
#-- small-negative-beside-large
print(c(-0.00001, 123456), digits = 3)
print(-0.0004, digits = 1)
format(-0.0001, big.mark = ",")
#-- fmt2-carry-beside-decimals
print(c(999.5, 0.45), digits = 2)
print(c(999.5, -0.5, 9999.5), digits = 3)
print(format(c(-999.5, 0.15, 99999.9), digits = 3))
#-- fmt2-carry-beside-decimals-complex
print(c(0.45+1i, 999.5+1i), digits = 2)
print(c(1+0.45i, 1+999.5i), digits = 2)
#-- fmt2-carry-alone
print(999.5, digits = 2)
print(c(999.5, 1382), digits = 2)
print(c(99999.9, 3), digits = 4)
print(999.5+1i, digits = 2)
#-- fmt2-default-digits
print(c(123456789.5, 99999999.6, 0.25))
print(c(99999999.6, 0.25))
print(c(99999999.6+1i, 0.25+1i))
