# Rill corpus: descriptive statistics. Seeded from the R feasibility spike (corpus.R, corpus2.R).
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- stats-1
x <- c(2, 4, 4, 4, 5, 5, 7, 9)
mean(x); median(x); var(x); sd(x)
#-- stats-2
x <- c(1, 2, 3, 4, 100)
summary(x)
#-- stats-3
quantile(1:10)
#-- stats-4
quantile(c(1.5, 2.5, 10, 7), probs = c(0.1, 0.9))
#-- stats-5
x <- c(1, 2, 3, 4, 5); y <- c(2.1, 3.9, 6.2, 7.8, 10.1)
cor(x, y)
#-- stats-6
min(3, 1, 2); max(c(4, 9), 7); prod(1:6); sum(1:100)
#-- stats-7
x <- c(10, 20, 30)
scale(x)[, 1]
#-- stats-8
IQR(c(1, 3, 5, 7, 9, 11)); mad(c(1, 2, 3, 4, 100))
#-- stats-9
tabulate(c(1, 2, 2, 5))
#-- stats-10
cumsum(c(0.1, 0.2, 0.3))
#-- stats-11
fivenum(c(1, 2, 3, 4, 5, 6))
#-- stats-12
choose(5, 2); factorial(5); gamma(0.5); beta(2, 3)
#-- stats-13
var(c(1, 2), c(3, 5)); cov(1:5, c(2, 4, 6, 8, 10))
#-- stats-14
weighted.mean(c(1, 2, 3), c(3, 2, 1))
#-- cor-cov-matrix-errors-catchable
print(tryCatch(cor(matrix("x")), error = function(e) 42L)); print(tryCatch(cor(matrix(c(1, NA), 2), use = "all.obs"), error = function(e) 42L))
print(tryCatch(cor(matrix("x")), error = conditionMessage)); print(tryCatch(cov(matrix(c("a", "b"), 2)), error = conditionMessage))
print(tryCatch(cov(matrix(c(1, NA), 2), use = "all.obs"), error = conditionMessage))
print(tryCatch(cor(matrix(c(1, NA), 2), use = "all.obs", method = "spearman"), error = conditionMessage))
#-- complex-nan-part-median-var-sd
z <- complex(real = c(1, 2, 3), imaginary = c(NaN, 0, 1)); print(median(z)); print(median(z, na.rm = TRUE))
print(var(z)); print(var(z, na.rm = TRUE)); print(sd(z, na.rm = TRUE)); print(median(complex(real = NaN, imaginary = 0)))
#-- mad-infinite-and-nan
print(mad(c(Inf, -Inf))); print(is.nan(mad(c(Inf, -Inf)))); print(mad(c(1, NaN))); print(median(c(NaN, 1)))
#-- fivenum-empty-and-kept-na-logical
print(typeof(fivenum(numeric(0)))); print(typeof(fivenum(NA_real_, na.rm = TRUE))); print(typeof(fivenum(c(1, NA), na.rm = FALSE))); print(fivenum(c(1, NA), na.rm = FALSE))
#-- mad-low-and-high-odd-length
print(mad(1:3, low = TRUE, high = TRUE)); print(mad(c(1, 5, 9, 20, 3), low = TRUE, high = TRUE))
#-- mad-low-and-high-even-length
mad(1:4, low = TRUE, high = TRUE)
