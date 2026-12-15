# A number becomes text at the session's scipen, wherever it does (#2906): as.character(), paste(), sprintf("%s"),
# names, factor levels, comparisons with strings, c() with a string; and cat() at the session's digits and scipen.

#-- scipen-as-character
options(scipen = 1)
paste(1e5)
sprintf("%s", 1e5)
as.character(c(1e5, 123456, 1e-4, 1e-5, 1e15, 0.1 + 0.2, 100000.1))
paste0("x", 1e5)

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

#-- scipen-wide-and-negative
options(scipen = 5)
paste(c(1e5, 1e-5))
options(scipen = 100)
paste(c(1e15, 2^60))
options(scipen = -1)
paste(c(1e5, 1e-4))
options(scipen = -5)
paste(c(0.3, 1/3, 100, 100000.1, 2^60))

#-- scipen-default-unchanged
paste(c(1e5, 1e-4, 1e-5, 123456, 1e15, 2^60))
1e5 == "1e+05"

#-- cat-digits-scipen
options(digits = 3)
cat(pi, 1e5, 1/3, "\n")
options(scipen = 1, digits = 7)
cat(1e5, 1e-5, 1e15, 1234567, "\n")
options(scipen = 0)
cat(1e5, 1e-5, pi, "\n")
