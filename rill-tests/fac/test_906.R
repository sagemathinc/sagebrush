#-- F-matrix-nmax
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(I(c(3, 1, 2, 5, 4)), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(c("c", "a", "b", "d")), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(as.difftime(c(3, 1, 2, 5, 4), units = "mins"), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(as.Date(c(3, 1, 2, 5, 4)), nmax = 2))), error = e)

#-- F-matrix-nmax-sizes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(matrix(character(0), 0, 2), nmax = 0))), error = e)

#-- F-table-by-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), exclude = 1L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), exclude = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = table(c("a", "b", "b"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(TRUE, levels = table(c("a", "b", "b"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b")), levels = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, exclude = table("a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(TRUE, exclude = table("a")))), error = e)

#-- F-noquote-by-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(noquote(c(1L, 2L)), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(100000L), exclude = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(100000L), levels = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, levels = noquote(1e5)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, exclude = noquote(1e5)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(noquote(100000L), levels = noquote(1e5)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(TRUE, levels = noquote(1L)))), error = e)

#-- F-asis-by-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(I(c(1L, 2L)), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(I(100000L), levels = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(I(TRUE), levels = 1L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(as.difftime(1L, units = "mins"), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(as.difftime(100000L, units = "mins"), levels = 1e5))), error = e)

#-- F-matrix-by-value
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(matrix(1:4, 2), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(100000L), exclude = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(a = 1L, b = 2L), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, levels = matrix(1e5)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, levels = c(a = 1e5)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, exclude = matrix(1e5)))), error = e)

#-- F-nmax-not-read
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", nmax = stop("nmax read")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor("a"), nmax = stop("nmax read")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor("a"), nmax = 0))), error = e)

#-- F-list-nmax
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1), nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1), nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list("a", "a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list("a", "a"), exclude = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list("a", "a"), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NA, NA)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NA, NA), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NA_character_, NA_character_), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(a = 1, b = 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 1), labels = "L"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), levels = list(2, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, 2), levels = c("2", "1"), labels = list("p", "q")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1, "1"), levels = 1, exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(list(1L, 100000L, 1e5), levels = 1e5))), error = e)

#-- F-nan-counts
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(NaN, NaN, 1, 3, 2), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NaN, NaN, 1, 3, 2), nmax = 3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NaN, NA, 3, 1), nmax = 3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NaN, NA, NaN, 1), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(-0, 0, 3, 1), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(0.3, 0.1 + 0.2, 3, 1), nmax = 2))), error = e)

#-- F-na-nan-order
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(NaN, 1, NA), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 1, NaN), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, "a", "NaN"), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, NaN), exclude = NaN))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 1, NaN), exclude = NaN))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 1, NaN), exclude = "NA"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, 1, NaN), exclude = "NaN"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1, NaN), levels = c(NaN, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1, NaN), levels = c("NaN", 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("1", "NaN"), levels = c(NaN, 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, NaN), levels = NA, exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(NA, NaN), levels = NaN, exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(NA, levels = NaN, exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1L, NA), levels = c(NaN, NA, 1), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, NA), exclude = NaN))), error = e)

#-- F-na-level-grid
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA), exclude = NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA), exclude = NULL), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA), exclude = NULL), levels = "a", exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA), exclude = NULL), levels = c(NA, "a"), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA)), levels = c(NA, "a"), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b")), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), exclude = NULL), exclude = "b"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), exclude = NULL), exclude = factor("b")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), exclude = NULL), exclude = factor(NA, exclude = NULL)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), exclude = NULL), labels = c("x", "x", "y"), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), exclude = NULL), labels = c("x", NA), exclude = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(factor(c("a", NA), exclude = NULL), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(factor(c("a", NA, "b"), levels = c(NA, "b", "a"), exclude = NULL)[c(1, 3)], exclude = NULL))), error = e)

#-- F-labels-places
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"), labels = c("x", NA, "x")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b", "c"), labels = c("x", "y", "x")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b", "c"), labels = c(NA, "y", NA)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", NA), labels = "x", exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a"), labels = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a"), labels = ""))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"), labels = ""))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", exclude = "a", labels = 1.5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", exclude = "a", labels = character(0)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", exclude = "a", labels = c("p", "q")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"), labels = factor(c("q", "p"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"), labels = c("L2", "L1"), levels = c("b", "a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:12, labels = "L"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("L1", "L2"), labels = "L"))), error = e)

#-- F-duplicated-places
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "b", "b", "a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("z", "a", "b", "b", "a"), exclude = "z"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "b", "a", "b"), labels = c("p", "q", "p")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "b", "a", "b"), labels = c("p", "q", "r", "s")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("b", levels = c("a", "b", "a", "b"), labels = "L"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "a"), labels = c("a", "a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = c(1, 1 + 1e-16, 2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = c(1, 1 + 4e-16, 2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = c(1, 1 + 4e-16, 2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = c(1 + 4e-16, 1), labels = c("p", "q")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "a"), ordered = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "a"), labels = 1:3, ordered = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", labels = 1:3, ordered = NA))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(NA, levels = c(NA, NA), exclude = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(NA, levels = c(NA, NA)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(NA, levels = c(NA, "NA"), exclude = NULL))), error = e)

#-- F-compare-types
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = c("1.0", "1")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, levels = c("100000", "1e+05")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1e5, levels = c("100000", "1e+05")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1e5, levels = 100000L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, levels = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(TRUE, levels = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(TRUE, levels = "1"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("TRUE", levels = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("T", levels = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1+0i, levels = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1L, levels = 1 + 1e-15))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = 1 + 1e-15))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(0.1 + 0.2, levels = 0.3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(-0, levels = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, FALSE), levels = 0:1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(as.Date("2024-01-02"), levels = 19724))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("2024-01-02", levels = as.Date("2024-01-02")))), error = e)

#-- F-exclude-types
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(1, 2), exclude = 1L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1, 2), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1:2, exclude = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1, 2), exclude = 1+0i))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, FALSE), exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, FALSE), exclude = "TRUE"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(TRUE, FALSE), exclude = "1"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("1", "2"), exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("TRUE", "2"), exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(100000L, exclude = 1e5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1e5, exclude = 100000L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1e5, exclude = "1e+05"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1e5, levels = 1e5, exclude = 100000L))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = 1, exclude = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(0.3, levels = c(0.3, 0.1 + 0.2), exclude = 0.3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(0.3, 0.1 + 0.2), exclude = 0.3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1+0i, exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1+0i, levels = 1+0i, exclude = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"), exclude = c("b", "b", "zz", NA)))), error = e)

#-- F-limit-sides
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(3L, 1L, 2L), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(3L, 1L, 2L, 4L), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(3L, 1L, 2L, NA), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(3L, 1L, 2L, 4L), nmax = 3))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a"), nmax = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a", "b", "d", "e"), nmax = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a", "b", "d", "e"), nmax = 1.99))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a", "b", "d", "e"), nmax = c(2, 99)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a", "b", "d", "e"), nmax = c(99, 2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a"), nmax = 0.99))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("c", "a"), nmax = -0.5))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(character(0), nmax = 0))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(NULL, nmax = -1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(data.frame(a = 1:2)))), error = e)

#-- F-collation
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c("B", "a", "A", "b", "_a", "1", "10", "9", " a", "")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("co-op", "coop", "co op", "CoOp", "co_op")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("x", "X", "x ", " x", "x1", "X1")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("\u00e9a", "eb", "ea", "Eb", "\u00c9a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("stra\u00dfe", "strasse", "Strasse", "strassf")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a\001", "a", "\001a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "a\001", "\001a")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("\u00f8", "o", "\u00f6", "p", "O")))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a\tb", "a b", "ab", "a\nb")))), error = e)

#-- F-complex-order
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(1+2i, 1-2i, -1+0i, 1+0i)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(2+0i, 0+3i, 0-3i)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(1+2i, 1+2i, 1-0i, 1+0i)))), error = e)

#-- F-names
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c(b = 1, a = 1)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(b = 1, 2)))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(setNames(1:2, c(NA, "x"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(setNames(factor(c("a", "b")), c("p", "q"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(table(c("a", "b", "b"))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(1:2, 1, dimnames = list("r", c("p", "q")))))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(b = 1), levels = c(x = 1), labels = c(y = "l")))), error = e)

#-- F-drop-na-level
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", NA, "b"), exclude = NULL); f[1:2, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", NA, "b"), exclude = NULL); f[c(1, 3), drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", NA, "b")); f[1:2, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b"), levels = c("b", NA, "a"), exclude = NULL); f[c(1, 9), drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b"), levels = c("b", NA, "a"), exclude = NULL); f[1, drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b", NA), levels = c("b", NA, "a"), exclude = NULL); f[c(1, 3), drop = TRUE] })), error = e)
zz <- tryCatch(suppressWarnings(S({ f <- factor(c("a", "b", NA), levels = c("b", NA, "a"), exclude = NULL); f[c(1, 3)] })), error = e)

#-- F-drop-values
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = 1])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = "TRUE"])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = "no"])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = NA])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = NULL])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = c(TRUE, FALSE)])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, drop = 0])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[c(-1, 1), drop = NA])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[list(1), drop = NA])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[1, 1, drop = NA])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[integer(0), drop = NA])), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(c("a", "b"))[1, drop = TRUE])), error = e)
zz <- tryCatch(suppressWarnings(S(ordered(c("a", "b"))[1])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(p = "a", q = "b"))["q", drop = TRUE])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(p = "a", q = "b"))[factor(c("z", "y"))])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[c(TRUE, NA)])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[c(TRUE, TRUE, TRUE)])), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b"))[3:4])), error = e)

#-- F-sorted-64
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(setNames(1:63, paste0("n", 1:63)), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(setNames(c(3L, 1L, 2:62), paste0("n", 1:63)), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(setNames(c(3L, 1L, 2:64), paste0("n", 1:65)), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(setNames(c(1L, 2L, 3L, 4L), c("a", "b", "c", "d")), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c(4L, 2L, 3L, 1L), nmax = 2))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(c("a", "b", "c", "d"), nmax = 2))), error = e)

#-- F-matrix-stop-order
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(NaN, NA, NaN, NA), 2), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(NA, NaN, NA, NaN), 2), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(1, NaN, 1, NA, 2, NA), 3), exclude = NULL))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(0.3, 0.1 + 0.2, 1, 1), 2)))), error = e)

#-- F-duplicated-mixed
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "z", "b", "b"), exclude = "z"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("z", "a", "b", "a", "b"), exclude = "z"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = c("a", "z", "z"), exclude = "z"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor(1, levels = c(5, 1, 1), exclude = 5))), error = e)

#-- F-frame-nmax
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) tryCatch({ v <- suppressWarnings(factor(v, ...)); print(as.integer(v)); print(levels(v)) }, error = e)
d <- data.frame(a = c(1, 1), b = c(2, 2))
for (m in list(0, 1, 2, 3, 2.9, NA, "a", 1:2)) S(d, nmax = m)
S(data.frame(a = 1, b = 2, c = 3, d = 4), nmax = 2)
S(d, levels = c("c(1, 1)", "c(2, 2)"), nmax = 1)
S(data.frame(), nmax = 2)
#-- F-argument-names
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor("a", la = "x", l = "a", le = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", l = "a", le = "a", la = "x"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", l = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", le = "a", l = "x"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", labels = "x", l = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", labels = "x", l = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", levels = "a", levels = "b"))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered("a", ordered = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered("a", ord = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered("a", l = "a"))), error = e)
zz <- tryCatch(suppressWarnings(S(ordered("a", foo = 1))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", o = TRUE))), error = e)
zz <- tryCatch(suppressWarnings(S(factor("a", "a", "x", NA, TRUE, NA, 7))), error = e)

#-- F-matrix-nmax-rows
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
S <- function(v, ...) {
  q <- function(z, ...) cat(ifelse(is.na(z), "NA", paste0("|", z, "|")), "")
  cat(class(v), "")
  if (is.factor(v)) { cat("codes", as.integer(v), "levels "); q(levels(v)); if (!is.null(names(v))) { cat("names "); q(names(v)) }; if (!is.null(dim(v))) cat("dim", dim(v)); cat("\n") }
  else { cat("\n"); print(v) }
}
zz <- tryCatch(suppressWarnings(S(factor(matrix(c(1, 1, 2, 2, 1, 2, 1, 2), 4)))), error = e)

#-- F-list-same
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
f <- function(x, ...) tryCatch(print(factor(x)), error = e)
zz <- f(list(as.Date(1), as.Date(1))); zz <- f(list(as.Date(1), 1)); zz <- f(list(as.Date(1), as.Date(2)))
zz <- f(list(factor("a"), factor("a"))); zz <- f(list(factor("a"), 1L)); zz <- f(list(factor("a"), factor("b")))
zz <- f(list(list(1), list(1))); zz <- f(list(list(1), 1)); zz <- f(list(list(1), list(2))); zz <- f(list(list(1), list(1L)))
zz <- f(list(c(a = 1), c(a = 1))); zz <- f(list(c(a = 1), c(b = 1))); zz <- f(list(c(a = 1), 1)); zz <- f(list(1:2, 1:2, 1:3))
zz <- f(list(NA, NA)); zz <- f(list(NULL, NULL)); zz <- f(list(NULL, NA))
