#-- x-double
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(3.5, 1, 2, 10)
show(quantile(x))
#-- x-integer
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(5L, 1L, 9L, 4L)
show(quantile(x))
#-- x-logical
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(TRUE, FALSE, TRUE, TRUE)
show(quantile(x))
#-- x-character
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c("b", "a", "c")
show(quantile(x))
#-- x-charnum
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c("1", "2", "3")
show(quantile(x))
#-- x-raw
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(x))
#-- x-factor
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", "b", "c"))
show(quantile(x))
#-- x-null
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- NULL
show(quantile(x))
#-- x-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- list(1, 2, 3)
show(quantile(x))
#-- x-df1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- data.frame(a = c(1, 2, 5))
show(quantile(x))
#-- x-df2
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- data.frame(a = 1:3, b = 4:6)
show(quantile(x))
#-- x-matrix
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- matrix(c(6, 5, 4, 3, 2, 1), 2)
show(quantile(x))
#-- x-ts
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(x))
#-- x-named
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(u = 3, v = 1, w = 2)
show(quantile(x))
#-- x-table
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- table(c(1, 1, 2, 3, 3, 3))
show(quantile(x))
#-- x-posixlt
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(x))
#-- x-posixct
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(x))
#-- x-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- numeric(0)
show(quantile(x))
#-- x-emptyint
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- integer(0)
show(quantile(x))
#-- x-emptychar
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- character(0)
show(quantile(x))
#-- x-emptylgl
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- logical(0)
show(quantile(x))
#-- x-emptyfac
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(character(0))
show(quantile(x))
#-- x-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- 7.25
show(quantile(x))
#-- x-oneint
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- 7L
show(quantile(x))
#-- x-two
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2)
show(quantile(x))
#-- x-string
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- "abc"
show(quantile(x))
#-- x-missing
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile())
show(quantile(probs = 0.5))
#-- x-types-factor
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", "b", "c", "c"))
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-ordered
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("lo", "mid", "hi", "hi"), levels = c("lo", "mid", "hi"), ordered = TRUE)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-date
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + c(0, 3, 10, 4)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-posixct
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-posixlt
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-difftime
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.difftime(c(1, 5, 2, 9), units = "mins")
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-integer
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(5L, 1L, 9L, 4L)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-logical
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(TRUE, FALSE, TRUE, FALSE)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-character
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c("b", "a", "d", "c")
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-complex
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(2+1i, 1-1i, 3+0i, 1+5i)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- list(3, 1, 2)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-matrix
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- matrix(c(6, 5, 4, 3), 2)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-raw
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- numeric(0)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-types-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- 7.25
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0.3, 0.5), type = ty))
}
#-- x-result-storage
say <- function(...) tryCatch(cat(..., "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (x in list(1:4, c(TRUE, FALSE, TRUE), c(1.5, 2, 3)))
  for (ty in 1:9) say(ty, typeof(quantile(x, 0.5, type = ty)))
#-- x-result-storage-interp
say <- function(...) tryCatch(cat(..., "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) say(ty, typeof(quantile(1:4, c(0, 1), type = ty)), typeof(quantile(1:4, 0.37, type = ty)))
#-- x-has-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, NA, 3)
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-nan
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, NaN, 3)
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-onlyna
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- NA
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-onlynareal
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- NA_real_
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-onlynan
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- NaN
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-naint
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1L, NA)
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-nachar
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c("a", NA)
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-nafac
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", NA))
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-has-nadate
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date(c("2024-01-01", NA))
show(quantile(x))
show(quantile(x, na.rm = TRUE))
show(quantile(x, type = 1))
show(quantile(x, type = 1, na.rm = TRUE))
#-- x-posinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 3, Inf)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-neginf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-Inf, 1, 2, 3)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-bothinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-Inf, 1, Inf)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-twoinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-Inf, Inf)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-allinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(Inf, Inf, Inf)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-manyinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-Inf, -Inf, 0, Inf, Inf)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-oneinf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- Inf
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, c(0, 0.1, 0.25, 0.5, 0.75, 0.9, 1), type = ty))
}
#-- x-inf-exact
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, Inf), 0.5))
show(quantile(c(1, 2, 3, 4, Inf), 0.75))
show(quantile(c(1, 2, 3, 4, Inf), 0.7500001))
show(quantile(c(1, 2, 3, 4, Inf), 0.7499999))
#-- x-huge
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-1.7e308, 1.7e308)
for (ty in 4:9) show(quantile(x, c(0.3, 0.5, 0.7), type = ty))
show(quantile(x, 0.5, type = 2))
show(quantile(c(1.7e308, 1.7e308), 0.5, type = 2))
show(quantile(c(1.6e308, 1.7e308), 0.5))
#-- x-subnormal
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(5e-324, 1e-323, 2e-323)
for (ty in 1:9) bits(quantile(x, c(0.2, 0.5, 0.6), type = ty))
#-- x-negzero
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) bits(quantile(c(-0, -0), c(0, 0.4, 1), type = ty))
bits(quantile(c(0, -0), c(0, 0.5, 1)))
bits(quantile(c(-0, 0), c(0, 0.5, 1)))
bits(quantile(-0, 0.5))
#-- x-bigint
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(2147483647L, 2147483646L)
for (ty in 1:9) bits(quantile(x, c(0.25, 0.5), type = ty))
show(quantile(x, 0.5, type = 1))
#-- x-ties
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(2, 2, 2, 1, 3, 3)
for (ty in 1:9) show(quantile(x, type = ty))
#-- x-unsorted-same
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(9, 1, 7, 3)
for (ty in 1:9) show(identical(quantile(x, type = ty), quantile(sort(x), type = ty)))
#-- x-not-changed
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(9, 1, 7, 3)
show(quantile(x))
show(x)
#-- x-dim-dropped
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- matrix(c(6, 5, 4, 3), 2, dimnames = list(c("a", "b"), NULL))
look(quantile(x))
look(quantile(x, names = FALSE))
#-- x-factor-ordered-default
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE)
show(quantile(x, 0.5, type = 1))
show(quantile(x, 0.5, type = 1L))
show(quantile(x, 0.5, type = 3))
show(quantile(x, 0.5, type = 2))
show(quantile(x, 0.5, type = 7))
show(quantile(x, 0.5, type = 1.5))
#-- x-date-structure
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + c(0L, 3L, 10L)
for (ty in c(1, 3, 7)) look(quantile(x, 0.5, type = ty))
#-- x-posixct-structure
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
look(quantile(x))
show(attributes(quantile(x)))
show(quantile(x, names = FALSE))
#-- p-null
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, NULL))
show(quantile(x, NULL, type = 6))
show(quantile(x, NULL, names = FALSE))
#-- p-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, numeric(0)))
show(quantile(x, numeric(0), type = 6))
show(quantile(x, numeric(0), names = FALSE))
#-- p-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, NA))
show(quantile(x, NA, type = 6))
show(quantile(x, NA, names = FALSE))
#-- p-nareal
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, NA_real_))
show(quantile(x, NA_real_, type = 6))
show(quantile(x, NA_real_, names = FALSE))
#-- p-nan
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, NaN))
show(quantile(x, NaN, type = 6))
show(quantile(x, NaN, names = FALSE))
#-- p-namix
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.5, NA, 0.25)))
show(quantile(x, c(0.5, NA, 0.25), type = 6))
show(quantile(x, c(0.5, NA, 0.25), names = FALSE))
#-- p-nanmix
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.5, NaN, NA, 1)))
show(quantile(x, c(0.5, NaN, NA, 1), type = 6))
show(quantile(x, c(0.5, NaN, NA, 1), names = FALSE))
#-- p-neg
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, -0.1))
show(quantile(x, -0.1, type = 6))
show(quantile(x, -0.1, names = FALSE))
#-- p-above
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, 1.1))
show(quantile(x, 1.1, type = 6))
show(quantile(x, 1.1, names = FALSE))
#-- p-percent
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, 50))
show(quantile(x, 50, type = 6))
show(quantile(x, 50, names = FALSE))
#-- p-inf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, Inf))
show(quantile(x, Inf, type = 6))
show(quantile(x, Inf, names = FALSE))
#-- p-neginf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, -Inf))
show(quantile(x, -Inf, type = 6))
show(quantile(x, -Inf, names = FALSE))
#-- p-string
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, "0.5"))
show(quantile(x, "0.5", type = 6))
show(quantile(x, "0.5", names = FALSE))
#-- p-word
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, "a"))
show(quantile(x, "a", type = 6))
show(quantile(x, "a", names = FALSE))
#-- p-true
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, TRUE))
show(quantile(x, TRUE, type = 6))
show(quantile(x, TRUE, names = FALSE))
#-- p-lgl
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(TRUE, FALSE)))
show(quantile(x, c(TRUE, FALSE), type = 6))
show(quantile(x, c(TRUE, FALSE), names = FALSE))
#-- p-int
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, 0:1))
show(quantile(x, 0:1, type = 6))
show(quantile(x, 0:1, names = FALSE))
#-- p-factor
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, factor(0.5)))
show(quantile(x, factor(0.5), type = 6))
show(quantile(x, factor(0.5), names = FALSE))
#-- p-complex
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, 0.5+0i))
show(quantile(x, 0.5+0i, type = 6))
show(quantile(x, 0.5+0i, names = FALSE))
#-- p-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, list(0.25, 0.5)))
show(quantile(x, list(0.25, 0.5), type = 6))
show(quantile(x, list(0.25, 0.5), names = FALSE))
#-- p-matrix
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, matrix(c(0.1, 0.2, 0.3, 0.4), 2)))
show(quantile(x, matrix(c(0.1, 0.2, 0.3, 0.4), 2), type = 6))
show(quantile(x, matrix(c(0.1, 0.2, 0.3, 0.4), 2), names = FALSE))
#-- p-names
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(a = 0.1, b = 0.9)))
show(quantile(x, c(a = 0.1, b = 0.9), type = 6))
show(quantile(x, c(a = 0.1, b = 0.9), names = FALSE))
#-- p-desc
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(1, 0.5, 0)))
show(quantile(x, c(1, 0.5, 0), type = 6))
show(quantile(x, c(1, 0.5, 0), names = FALSE))
#-- p-rep
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.5, 0.5, 0.5)))
show(quantile(x, c(0.5, 0.5, 0.5), type = 6))
show(quantile(x, c(0.5, 0.5, 0.5), names = FALSE))
#-- p-onebad
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.5, 2)))
show(quantile(x, c(0.5, 2), type = 6))
show(quantile(x, c(0.5, 2), names = FALSE))
#-- p-nabad
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(NA, 2)))
show(quantile(x, c(NA, 2), type = 6))
show(quantile(x, c(NA, 2), names = FALSE))
#-- p-func
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, function(...) 0.5))
show(quantile(x, function(...) 0.5, type = 6))
show(quantile(x, function(...) 0.5, names = FALSE))
#-- p-df
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, data.frame(p = 0.5)))
show(quantile(x, data.frame(p = 0.5), type = 6))
show(quantile(x, data.frame(p = 0.5), names = FALSE))
#-- p-date
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, as.Date("1970-01-01")))
show(quantile(x, as.Date("1970-01-01"), type = 6))
show(quantile(x, as.Date("1970-01-01"), names = FALSE))
#-- p-default
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x))
show(identical(quantile(x), quantile(x, c(0, 0.25, 0.5, 0.75, 1))))
#-- p-low-limit
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, -0x1.9p-46, type = 7))
show(quantile(x, -0x1.9000000000001p-46, type = 7))
show(quantile(x, -0x1.9p-46, type = 1))
show(quantile(x, -0x1.9000000000001p-46, type = 1))
show(quantile(x, -0x1.9p-46, type = 4))
show(quantile(x, -0x1.9000000000001p-46, type = 4))
#-- p-high-limit
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, 0x1.0000000000064p+0, type = 7))
show(quantile(x, 0x1.0000000000065p+0, type = 7))
show(quantile(x, 0x1.0000000000064p+0, type = 1))
show(quantile(x, 0x1.0000000000065p+0, type = 1))
show(quantile(x, 0x1.0000000000064p+0, type = 4))
show(quantile(x, 0x1.0000000000065p+0, type = 4))
#-- p-moved-label
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(-2e-14, 1 + 2e-14)))
show(quantile(x, c(-2e-14, 1 + 2e-14), digits = 17))
bits(quantile(x, c(-2e-14, 1 + 2e-14)))
bits(quantile(x, c(-2e-14, 1 + 2e-14), type = 8))
#-- p-tiny
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
bits(quantile(x, c(1e-300, 1e-17, 1e-16, 1e-15, 1 - 2^-53)))
show(quantile(x, c(1e-300, 1e-17, 1 - 2^-53)))
#-- p-na-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(numeric(0), c(NA, 0.5)))
show(quantile(numeric(0), NA))
show(quantile(numeric(0), NULL))
show(quantile(numeric(0), numeric(0)))
#-- p-na-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(3, c(NA, 0.5)))
show(quantile(3, NA))
show(quantile(3, NULL))
show(quantile(3, numeric(0)))
#-- p-na-types
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
for (ty in 1:9) show(quantile(x, c(NA, 0.3, NaN), type = ty))
