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
