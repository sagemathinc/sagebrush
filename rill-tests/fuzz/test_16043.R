# Fuzz witness #16043 (R differential fuzzer, nights 1 and 2, shrunk): formatC() in format "d" at digits = 0 and a
# width within 8 either way keeps at most 10 characters of a number's text, before any big.mark (R 4.5.3).
#-- fuzz-16043-formatc-digits-zero
formatC(-2147483647L, digits = 0L); formatC(c(5L, -1234567890L), digits = 0L)
str(formatC(c(-.Machine$integer.max, .Machine$integer.max, -2L, NA_integer_), digits = 0L))
x <- c(0L, 5L, -5L, 123456789L, -123456789L, 1234567890L, -1234567890L, 2147483647L, -2147483647L, NA); for (d in c(0L, 1L, 2L, 9L, 10L, 12L)) print(formatC(x, digits = d))
v <- -1234567890L; for (w in c(1:14, -1, -8, -9, -12)) cat(w, sprintf("[%s]", formatC(v, digits = 0L, width = w)), "\n")
#-- fuzz-16043-formatc-digits-zero-flags
print(formatC(-1234567890L, digits = 0L, format = "d")); print(formatC(-1234567890, digits = 0L, format = "d")); print(formatC(c(-1234567890, 2147483647), digits = 0L, format = "d"))
print(formatC(-1234567890L, digits = 0L, big.mark = ",")); print(formatC(-2147483647L, digits = 0L, flag = "+", big.mark = ","))
print(formatC(1234567890L, digits = 0L, flag = "+")); print(formatC(123456789L, digits = 0L, flag = "+")); print(formatC(2147483647L, digits = 0L, flag = "+", width = 11))
print(formatC(-1234567890L, digits = 0L, flag = "-")); print(formatC(-1234567890L, digits = 0L, flag = " ")); print(formatC(1234567890L, digits = 0L, flag = " "))
print(formatC(-2147483647L, digits = 0L, flag = "0", width = 8)); print(formatC(-2147483647L, digits = 0L, flag = "0", width = 10)); print(formatC(-2147483647L, digits = 0L, flag = "0", width = -8))
print(formatC(c(a = -1234567890L), digits = 0L)); print(formatC(matrix(-1234567890L), digits = 0L))
#-- fuzz-16043-formatc-digits-zero-controls
print(formatC(-1234567890L, digits = 0.5)); print(formatC(-1234567890L, digits = -1L)); print(formatC(-1234567890L, digits = NULL))
print(formatC(-1234567890L, digits = -0.5)); print(formatC(1234567890L, digits = -0.25, flag = "+")); print(formatC(-1234567891L, digits = -0.5, big.mark = ",")); print(formatC(-1234567890L, digits = -log10(2)))
print(formatC(-1234567890L, digits = 0.99)); print(formatC(-1234567890, digits = -0.5, format = "d")); print(formatC(-1234567890L, digits = -0.5, width = 5)); print(formatC(-1234567890L, digits = -1e-300))
print(formatC(-1234567890L, digits = 0L, format = "f")); print(formatC(-123456789012.5, digits = 0L, format = "f")); print(formatC(-123456789012.5, digits = 0L, format = "fg"))
print(nchar(formatC(-2147483647L, digits = 0L))); print(trunc(as.numeric(formatC(-2147483647L, digits = 0L))))
print(formatC(1/3, digits = 0.5)); print(formatC(2, digits = 0.5)); print(formatC(5L, digits = 0.5))
