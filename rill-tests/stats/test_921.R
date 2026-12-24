#-- r9-time-unnamed-empty
print(unname(summary(as.difftime(numeric(0), units = "secs"))))
print(unname(summary(as.difftime(c(-Inf, Inf), units = "hours"))))
print(unname(summary(as.difftime(c(1, 2.5), units = "days"))))
#-- r9-rev-class
r <- rev(summary(c(1, NA, 4))); print(class(r)); print(r)
s <- rev(summary(c(1, 2, 4))); print(class(s)); print(s); print(class(rev(unname(summary(1:4)))))
#-- r9-rev-str
str(rev(summary(c(1, 2, 4))))
#-- r9-rev-tail
r <- rev(summary(c(1, NA, 4))); print(tail(r, 2)); print(tail(r, 0)); print(tail(r[1:3], 1)); print(head(r, 2))
#-- r9-rev-kept
r <- rev(summary(c(1, NA, 4)))
f <- function(v, ...) { print(v); print(attributes(v)) }
f(diff(r)); f(pmin(r, 2)); f(quantile(r)); f(setNames(r, seq_along(r))); f(unname(r)); f(zapsmall(r)); f(t(r)); f(median(r))
names(r) <- NULL; f(r)
#-- r9-rev-bare
r <- rev(summary(c(1, NA, 4)))
print(duplicated(r)); print(unique(r)); print(nchar(r)); print(mode(r)); print(table(r)); print(scale(r)); print(cor(r, r))
print(pmin(2, r)); print(findInterval(2, sort(r))); attr(r, "class") <- NULL; print(r)
#-- r9-rev-filter
r <- rev(summary(c(1, 2, 4))); k <- Filter(function(v, ...) v > 2, r); print(k); print(class(k))
#-- r9-rev-assign
r <- rev(summary(c(1, NA, 4))); r[1] <- "z"; print(r); print(class(r))
#-- r9-rev-frame
r <- rev(summary(c(1, NA, 4))); print(tryCatch(data.frame(r), error = function(e, ...) conditionMessage(e)))
#-- r9-rev-summary
print(summary(rev(summary(c(1, NA, 4)))))
#-- r9-rev-split
print(split(rev(summary(c(1, 2, 4))), c(1, 2)))
#-- r9-rev-noquote
print(noquote(rev(summary(c(1, 2, 4)))))
#-- r9-lm-correlation-many
n <- 60; m <- matrix((1:(n * 30) * 7919 + (1:(n * 30))^2 * 13) %% 1009, n); d <- data.frame(y = cos(1:n))
for (j in 1:30) d[[paste0("x", j)]] <- m[, j]
s <- summary(lm(as.formula(paste("y ~", paste(paste0("x", 1:30), collapse = " + "))), d), correlation = TRUE)
print(dim(s$correlation)); print(round(s$correlation[1:3, 1:3], 6))
#-- r9-own-dim-matrix
`dim.default` <- function(x, ...) stop("called"); v <- matrix(c(5, 2, 3, 1), 2)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-dim-date-na
`dim.table` <- function(x, ...) stop("called"); v <- as.Date(c(1, NA))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-dim-date-frame
`dim.Date` <- function(x, ...) stop("called"); v <- data.frame(d = as.Date(1:3))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-isna-matrix
`is.na.default` <- function(x, ...) stop("called"); v <- matrix(c(5, 2, 3, 1), 2)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-unique-numbers
`unique.numeric` <- function(x, ...) stop("called"); v <- c(5, 2, 3)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-unique-logical
`unique.logical` <- function(x, ...) stop("called"); v <- c(TRUE, NA)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-names-date-frame
`names.table` <- function(x, ...) stop("called"); v <- data.frame(d = as.Date(1:3))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-names-date
`names.default` <- function(x, ...) stop("called"); v <- as.Date(1:3)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-dimnames-factor
`dimnames.table` <- function(x, ...) stop("called"); v <- factor(1:3)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-dimnames-logical
`dimnames.default` <- function(x, ...) stop("called"); v <- c(TRUE, FALSE)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-seq-numbers
`seq.numeric` <- function(x, ...) stop("called"); v <- c(5, 2)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-c-factor
`c.table` <- function(x, ...) stop("called"); v <- factor(1:3)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-math-matrix
`Math.table` <- function(x, ...) stop("called"); v <- matrix(c(5, 2, 3, 1), 2)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-asvector-na
`as.vector.table` <- function(x, ...) stop("called"); v <- data.frame(a = c(1, NA))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-isnumeric-text
`is.numeric.summaryDefault` <- function(x, ...) stop("called"); v <- data.frame(a = "x")
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-round-all-na
`round.table` <- function(x, ...) stop("called"); v <- data.frame(a = c(NA_real_, NA))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-length-no-column
`length.default` <- function(x, ...) stop("called"); v <- data.frame(row.names = 1:2)
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-index-date-na
`[.default` <- function(x, ...) stop("called"); v <- as.Date(c(1, NA))
print(tryCatch(summary(v), error = function(e, ...) conditionMessage(e)))
#-- r9-own-lm-index
f <- lm(y ~ x, data.frame(x = c(1, 2, 3, 4), y = c(2, 1, 4, 3))); `[.lm` <- function(x, ...) stop("called")
print(tryCatch(summary(f), error = function(e, ...) conditionMessage(e)))
#-- r9-own-lm
names.default <- function(x, ...) stop("called")
print(tryCatch(lm(y ~ x, data.frame(x = c(1, 2, 3, 4), y = c(2, 1, 4, 3))), error = function(e, ...) conditionMessage(e)))
#-- r9-own-passed-over
unique.integer <- function(x, ...) stop("called"); dim.numeric <- function(x, ...) stop("called")
print(summary(c(5L, 2L, 9L))); print(summary(data.frame(a = c(1, 2.5))))
#-- r10-own-frame-refused
max.table <- function(..., na.rm = FALSE) 1e6; print(summary(data.frame(a = c(1.5, 2.25, 9))))
#-- r10-own-frame-abs-refused
abs.table <- function(x, ...) 1e6; print(summary(data.frame(a = c(1.5, 2.25, 9))))
#-- r10-own-frame-print-refused
s <- summary(data.frame(a = c(1.5, 2.25, 9))); is.na.default <- function(x, ...) stop("called"); print(s)
#-- r10-own-print-refused
is.numeric.summaryDefault <- function(x, ...) stop("called"); print(summary(c(1, 2, 4)))
#-- r10-own-format-refused
s <- summary(c("a", "b")); names.table <- function(x, ...) stop("called"); format(s)
#-- r10-own-rev-refused
rev.summaryDefault <- function(x, ...) "mine"; print(rev(summary(c(1, 2, 4))))
#-- r10-own-passed-over
s <- summary(c(1, 2, 4)); d <- summary(as.Date(c("2020-01-01", "2020-01-04"))); max.numeric <- is.na.summaryDefault <- dim.numeric <- names.numeric <- function(x, ...) stop("called")
print(s); print(format(s)); print(d); print(format(d)); max.default <- function(..., na.rm = FALSE) stop("called"); print(summary(data.frame(a = c(1.5, 2.25, 9))))
#-- r11-own-finite-print-refused
is.finite.summaryDefault <- function(x) "own"; print(summary(c(1, 2)))
#-- r11-own-finite-format-refused
is.finite.default <- function(x) "own"; print(format(summary(c(1, 2))))
#-- r11-own-assign-refused
`[<-.table` <- function(x, i, value) "own"; print(summary(c(1.5, 2)))
#-- r11-own-abs-refused
abs.table <- function(x) "own"; print(summary(c(1.5, 2)))
#-- r11-own-length-difftime-refused
s <- summary(as.difftime(c(1, 2), units = "mins")); length.difftime <- function(x) "own"; print(format(s))
#-- r11-own-passed-over
s <- summary(c(1.5, 2)); d <- summary(as.Date(c("2020-01-01", "2020-01-04"))); abs.summaryDefault <- is.nan.table <- is.infinite.default <- `[<-.numeric` <- function(...) stop("called"); print(s); print(format(s))
length.default <- is.finite.default <- `[<-.default` <- function(...) stop("called"); print(d); print(format(d))
#-- r11-own-frame-assign-refused
v <- data.frame(a = c(1.5, 2, 9)); `[<-.summaryDefault` <- function(x, i, value) stop("called"); summary(v)
#-- r12-own-rev-local-refused
f <- function(s) { rev.summaryDefault <- function(x, ...) "mine"; rev(s) }; print(f(summary(c(1, 2, 4))))
#-- r12-own-rev-print-refused
s <- rev(summary(c(1, 2, 4))); is.na.default <- function(x) stop("called"); print(s)
#-- r12-own-count-print-refused
s <- summary(c(5L, NA)); format.character <- function(x, ...) "own"; print(s)
#-- r12-own-difftime-format-refused
s <- summary(as.difftime(c(1, 2.5), units = "mins")); format.numeric <- function(x, ...) "own"; print(format(s))
#-- r12-own-difftime-names-refused
s <- summary(as.difftime(c(1, 2.5), units = "mins")); names.difftime <- function(x) c("a", "b"); print(s)
#-- r12-own-date-names-refused
s <- summary(as.Date(c("2020-01-01", "2020-01-04"))); names.Date <- function(x) c("a", "b"); print(format(s))
#-- r12-own-passed-over
s <- summary(c(5L, NA)); t <- summary(as.difftime(c(1, 2.5), units = "mins")); d <- summary(as.Date(c("2020-01-01", "2020-01-04"))); names.Date <- names.numeric <- function(...) stop("called")
print(s); print(format(s)); print(t); print(d); format.character <- function(...) stop("called"); print(format(s))
