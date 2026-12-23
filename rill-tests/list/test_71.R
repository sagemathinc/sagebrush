# Rill corpus: a list used where a vector is meant (R 4.5.3), as x <- NULL; for (i in 1:3) x[[i]] <- i^2 makes one.
# Each case runs in a fresh R session; its recorded output is test_71.out.json (run.py --regen).
#-- list-use-loop
x <- NULL; for (i in 1:3) x[[i]] <- i^2; paste("v", x); x > 2; x[1] == 1; if (x[1] == 1) print("one"); x[x > 1]; 4 %in% x; x %in% c(1, 9); ifelse(x > 2, "hi", "lo"); any(x > 8); all(x > 0); which(x == 4)
#-- list-use-as-text
x <- list(1, 2:3, NULL, "b", TRUE, NA, NA_character_, c(1.5, 2), 1e5, list(1, "a"), c(a = 1), character(0)); as.character(x); paste0("<", x, ">"); nchar(x); toupper(list("a", 1.5)); trimws(list(" a ", 1)); substr(list("hello", 12345), 2, 3); paste(list(a = 1), list(2, 3), sep = "-")
#-- list-use-as-text-deparsed
as.character(list(c(1L, 3L), 3:1, c(a = 1L, b = 2L), c(`a b` = 1, 2), c("a\"b", NA), quote(f(x)), quote(z), c(NA, 1), numeric(0), list(), list(x = 2:3), 1/3, c(1/3, 1e-20)))
#-- list-use-as-number
x <- list(a = 1, b = 2L, c = TRUE); as.numeric(x); as.integer(x); as.logical(list(0, "TRUE", "a", NA, 1i)); as.complex(list(1, "2")); as.numeric(list(1, integer(0), list(5))); x == 1; 1 < x; x == "1"
#-- list-use-as-number-warnings
f <- function(v) as.numeric(v); x <- list("a", "b", 3i, "4"); f(x); as.integer(list(3e9, 2.9))
#-- list-use-as-number-longer
x <- list(1, 2:3); as.numeric(x)
#-- list-use-compare-longer
f <- function(v) v > 2; f(list(1, NULL))
#-- list-use-compare-text
x <- list("a", 2); x > 1; x == "a"; list(1, NULL, 2:3) == "2:3"; list() == 1
#-- list-use-compare-recycled
f <- function(v) v == c(1, 2); f(list(1, 2, "x"))
#-- list-use-compare-lists
x <- list(1, 2); x == x
#-- list-use-is-na
is.na(list(a = 1, b = NA, c = NaN, d = c(NA, 1), e = NULL, f = NA_character_)); x <- list(1, NA, 3); x[!is.na(x)]
#-- list-use-sprintf
x <- list(1, 2.5, "a"); sprintf("%s!", x); sprintf("%5s|%-5s|", x, "b"); sprintf("%.2f", list(1, 2L)); sprintf("%s: %.1f", list("a", "b"), list(1, 2))
#-- list-use-sprintf-integer
sprintf("%d", list(1L, 2L))
#-- list-use-format
format(list(a = 1/3, b = c(1.5, 2, 100), c = "x", d = NULL, e = c("a", "bb"), f = NA, g = integer(0))); format(list(1/3, 22/7), digits = 3)
#-- list-use-range-cumsum
x <- list(3, 1, 2); range(x); range(x, 9); range(list("b", 1)); cumsum(x); cummax(list(a = 1, b = 3)); which.max(x); which.min(list(a = 2, b = 1))
#-- list-use-sum
x <- list(1, 2); sum(x)
#-- list-use-max
f <- function(v) max(v, 3); f(list(1, 2))
#-- list-use-mean
x <- list(1, 2); mean(x); mean(as.numeric(x)); mean(unlist(x))
#-- list-use-arithmetic
f <- function(v) v + 1; f(list(1, 2))
#-- list-use-unary
-list(1)
#-- list-use-not
!list(TRUE)
#-- list-use-and
list(TRUE) & TRUE
#-- list-use-any
any(list(FALSE, TRUE)); all(list(1), TRUE); any(list())
#-- list-use-order
order(list(3)); f <- function(v) order(v); f(list(3, 1))
#-- list-use-var
f <- function(v) var(v); f(list(3, 1))
#-- list-use-which
which(list(TRUE))
#-- list-use-is-nan
is.nan(list(1))
#-- list-use-cat
cat("a", list(), "\n"); cat("total", list(1, 2), "\n")
#-- list-use-own-errors
m <- function(e) conditionMessage(e); x <- list(1, 2); tryCatch(sort(x), error = m); tryCatch(median(x), error = m); tryCatch(sd(x), error = m); tryCatch(quantile(x), error = m); tryCatch(diff(x), error = m); tryCatch(factor(x), error = m)
#-- list-use-pick
x <- list(a = 1, b = "z", c = 3); rev(x); head(x, 2); tail(x, 1); str(head(x, -1)); str(rep(x, 2)); str(rep(x, each = 2, length.out = 5)); str(rep(list(), length.out = 2)); str(rep_len(x, 4)); seq_along(x); seq(x)
#-- list-use-c
x <- list(1, 4); str(c(x, 9)); str(c("a", x, 1:2)); str(c(x, k = 5, c(u = 1, v = 2), NULL, list(NULL))); str(c(q = x)); str(c(q = list(a = 1, 2), r = list(3))); str(c(x, factor("a")))
#-- list-use-unique
x <- list(1, "a", 1, 1L, NULL, 1:2, NULL, 1:2, list(1), list(1)); str(unique(x)); duplicated(x); duplicated(list(1, 2, 1), fromLast = TRUE); names(unique(list(a = 1, b = 2)))
#-- list-use-match
match(4, list(4L)); match("1:2", list(1, 1:2)); match(list(1, "b", NULL), c("NULL", "b", "1")); match(NA, list(NA)); match(TRUE, list(1, TRUE)); list(1, "a") %in% list("a"); factor("u") %in% list("u")
#-- list-use-data-frame
x <- list(1, 4, 9); data.frame(v = x); data.frame(x); data.frame(k = 1:2, v = list(a = 5, 6, "b")); data.frame(v = list(5)); data.frame(list(a = 1:2, b = c("x", "y")))
#-- list-use-callbacks
x <- list(1, "b"); do.call(paste, x); sapply(list(x, 1), paste); Reduce(paste, list(x, x)); p <- paste; p(x); for (i in seq_along(x)) cat(x[[i]], "")
#-- list-use-filter
Filter(function(v) v > 1, list(1, 2:3, 4)); Filter(function(v) v > 1, list(1, NULL, 3)); Filter(function(v) v > 1, c(a = 1, b = 3))
#-- list-subassign-function-type
x <- list(1, 2); x[1] <- mean
#-- list-subassign-special-type
x <- list(1, 2); x[1] <- round
