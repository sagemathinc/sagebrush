#-- R2-list-same
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(list(c(a = 1, b = 2), c(a = 1, b = 2))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(c(a = 1), 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(c(a = 1), c(b = 1))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(as.Date("2024-01-02"), as.Date("2024-01-02"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(as.Date("2024-01-02"), as.Date("2024-01-03"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(as.Date(19724), 19724)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(factor("a"), factor("a"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(factor("a"), factor("a", levels = c("a", "b")))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NULL, NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NULL, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(list(1, "a"), list(1, "a"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(list(1, "a"), list(1, "b"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(list(a = 1), list(a = 1))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(list(a = 1), list(b = 1))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(list(), NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NaN, NaN)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NaN, NA_real_)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NA, NA_integer_)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(0, -0)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(c(1, NaN), c(1, NaN))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(c(NA, 1), c(NA, 1))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(quote(a), quote(a))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(matrix(1:4, 2), matrix(1:4, 2))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(matrix(1:4, 2), 1:4)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(0.3, 0.1 + 0.2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1 + 2^-52)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list("\u00e9", "\u00e9")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(2i, 2i)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(2i, 1i)))), error = e)

#-- R2-list-args
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1), exclude = "1"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1), exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list("a", "a"), exclude = list("a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(a = 1, b = 1), labels = "k"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, "b", NA), levels = c("1", "b", NA), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, "b", NA), levels = c("1", "b", "NA")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, "b", NULL), levels = list("b", 1, NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(TRUE, 1:3), levels = c("1:3", "TRUE")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), levels = c(1, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), levels = 1:2, labels = 1:3))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(list("a", "a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1), nmax = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1), nmax = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1), nmax = 5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(), nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), levels = 1:2, nmax = 0))), error = e)

#-- R2-limit-shapes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(2, 1, 3), 3), nmax = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(2, 1, 3), 3), nmax = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(2, 1, 3), 3), levels = 1:2, nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(numeric(0), 0, 2), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(data.frame(a = 1:2), nmax = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(data.frame(a = 1:2), levels = "1:2", nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), nmax = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), nmax = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(array(c(2, 1, 2, 1, 3, 3, 1, 1), c(2, 2, 2))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(1:2, 1), labels = c("x", "x")))), error = e)

#-- R2-complex-na
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(2i, NA, 1i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 2i, NaN, 1i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 2i, NaN, 1i)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(complex(real = NA, imaginary = 1), 1i, NA), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(complex(real = 1, imaginary = NA), 1i, NA), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(complex(real = NA, imaginary = 1), complex(real = 1, imaginary = NA)), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(complex(real = NaN, imaginary = 1), NA, 3i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1i, NA), levels = c(NA, 1i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, levels = c(NA, 1+0i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1L, NA), levels = c(NA, 1+0i), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1L, NA), levels = c(NaN, NA, 1), exclude = NA_complex_))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1L, NA), exclude = NA_complex_))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1L, NA), exclude = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, NA), exclude = c(NaN, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1i, NA, 1i), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1i, NA, 2i, 3i), nmax = 2))), error = e)

#-- R2-class-by-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(noquote(c("b", "a"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c(TRUE, FALSE)), levels = c(1, 0)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(1:2), levels = noquote(2:1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c(a = 2L, b = 1L))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(matrix(1:4, 2))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c(1L, 2L)), labels = noquote(c("x", "y"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", labels = noquote("z")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, exclude = noquote(1)))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(noquote(c(1L, 2L)), levels = c(2, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c(2, 1, 5, 3)), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c("a", NA)), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y")), levels = 2:1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y")), levels = c(2, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y")), exclude = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y")), exclude = 2L, ordered = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(table(c("x", "y", "y"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y"), c("u", "v", "v"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y"), c("u", "v", "v")), levels = c(TRUE, FALSE)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, labels = table(c("x", "y", "y"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, exclude = table("a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c(TRUE, FALSE, TRUE)) / 3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(character(0))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(prop.table(table(c("x", "y", "y"))), levels = 1/3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("x", "y", "y"))["y"]))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(100000L), levels = c("1e+05", "100000")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(as.character(1:3)), levels = 1:2))), error = e)

#-- R2-drop-twice
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor("a")[1, drop = TRUE, drop = TRUE])), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a")[1, drop = c(TRUE, TRUE), drop = 1:2])), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor("a"); f[-1, drop = TRUE, drop = FALSE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor("a"); f[c(1, 1), drop = TRUE, drop = FALSE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- c(5, 6); i <- 1; x[drop = i, drop = 2] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- c(5, 6); i <- 1; x[drop = TRUE, drop = i] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- c(5, 6); i <- 1; x[i, drop = TRUE, drop = i] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- matrix(1:4, 2); i <- 1; x[i, 2, drop = TRUE, drop = i] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- table(c("a", "b")); x[1, drop = TRUE, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- list(1, 2); i <- 1; x[drop = i, drop = 2] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- NULL; i <- 1; x[i, drop = i, drop = 2] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- data.frame(a = 1:2); x[1, drop = TRUE, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ x <- as.Date("2024-01-02"); x[1, drop = TRUE, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S(NULL[list(1), 1])), error = e)
zz <- tryCatch(suppressWarnings(S({ g <- function(x, ...) x[drop = cat("d1\n"), drop = cat("d2\n")]; g(c(1, 2)) })), error = e)
zz <- tryCatch(suppressWarnings(S({ g <- function(x, ...) x[{cat("i\n"); 1}, drop = 1, drop = 1]; g({cat("x\n"); c(3, 4)}) })), error = e)

#-- R2-bad-factor
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b")); f[] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b")) ; levels(f) <- c("a", "a"); factor(f) })), error = e)

#-- R2-list-nan-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(complex(real = NaN, imaginary = 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NaN), exclude = NaN))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(c(NaN, 1))))), error = e)

