# A number becomes text at the session's scipen in the conversions #16278 (test_14076.R) doesn't record: comparisons
# with strings, %in%, c() with a string, nchar() and toupper() (#2906); cat() at the session's digits and scipen
# (#16366); and a carry in a fixed field's own text widens it, in print() and cat() alike (999999.99 at 3 digits).

#-- scipen-coercions
options(scipen = 1)
x <- 1:2
names(x) <- c(1e5, 2)
names(x)
levels(factor(1e5))
1e5 == "100000"
1e5 == "1e+05"
1e5 %in% "100000"
c("a", 1e5)
nchar(1e5)
toupper(1e5)

#-- cat-digits-scipen
options(digits = 3)
cat(pi, 1e5, 1/3, "\n")
options(scipen = 1, digits = 7)
cat(1e5, 1e-5, 1e15, 1234567, "\n")
options(scipen = 0)
cat(1e5, 1e-5, pi, "\n")

#-- carry-widens-fixed
options(digits = 3, scipen = 1)
cat(999999.99, "\n")
print(999999.99)
print(c(99999.99, 1))
cat(c(999999.99, 0.5), "\n")
options(digits = 3, scipen = 0)
cat(99999.99, "\n")
print(99999.99)
print(c(99.96, 0.123))
print(-99999.99)
options(digits = 3, scipen = 2)
cat(999999.99, "\n")
print(9999999)
options(digits = 7, scipen = 100)
print(10^27 - 10^18)
cat(10^27 - 10^18, "\n")

#-- cat-wide-fixed
options(scipen = 999)
cat(1e300, "\n")
cat(-1.5e-20, 2^70, "\n")
