# Rill corpus: the numeric summaries and cumulative functions on factors, and their trim and na.rm forms.
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- mean-factor
mean(factor("a"))
#-- mean-ordered
mean(ordered(c("a", "b")))
#-- mean-factor-empty
mean(factor(character(0)))
#-- mean-factor-trim
mean(factor("a"), trim = 0.1)
#-- sum-factor
sum(factor("a"))
#-- sum-factor-codes
sum(factor(c("a", "b", "a")))
#-- sum-factor-na
sum(factor(c("a", NA)))
#-- sum-factor-empty
sum(factor(character(0)))
#-- sum-factor-run
sum(factor(c("c", "b", "a"), levels = c("a", "b", "c")))
#-- sum-factor-gap
sum(factor(c("a", "c"), levels = c("a", "b", "c")))
#-- sum-factor-all-na
sum(factor(c(NA, NA), levels = "a"))
#-- sum-factor-letters
sum(factor(letters))
#-- sum-factor-long
sum(factor(rep(c("a", "b"), 20)))
#-- sum-factor-large
sum(factor(rep(c("a", "b"), 50000)))
#-- sum-factor-large-run
sum(factor(1:30000))
#-- sum-factor-more-args
f <- factor(c("b", "a")); sum(f, 2)
#-- sum-factor-named
sum(x = factor("a"))
#-- sum-factor-na-rm
sum(factor("a"), na.rm = TRUE)
#-- sum-factor-na-rm-string
sum(factor("a"), na.rm = "yes")
#-- sum-factor-na-rm-number
sum(factor("a"), na.rm = 1)
#-- sum-factor-vector-arg
sum(factor("a"), c(1, 2))
#-- sum-factor-string-arg
sum(factor("a"), "x")
#-- sum-factor-int-arg
sum(factor("a"), 1:3)
#-- sum-factor-null-arg
sum(factor("a"), NULL)
#-- sum-factor-logical-arg
sum(factor("a"), TRUE)
#-- sum-factor-not-first
sum(1, factor("a")); max(1, factor("a"))
#-- range-factor-not-first
range(1, factor("a"))
#-- sum-ordered
sum(ordered("a"))
#-- prod-ordered
prod(ordered(c("a", "b")))
#-- prod-factor
prod(factor(c(NA, "a")))
#-- max-factor
max(factor("a"))
#-- min-factor
min(factor("a"), 2)
#-- max-factor-na-rm-string
max(factor("a"), na.rm = "yes")
#-- range-factor
range(factor("a"))
#-- range-factor-finite
range(factor("a"), finite = TRUE)
#-- range-factor-second
range(factor("a"), 1)
#-- range-factor-na-rm
range(factor("a"), na.rm = TRUE)
#-- max-ordered
max(ordered(c("a", "b")))
#-- cumsum-factor
cumsum(factor(c("a", "b")))
#-- cumprod-factor
cumprod(factor(c("a", "b")))
#-- cummax-factor
cummax(factor(c("a", "b")))
#-- cummin-factor
cummin(factor(c("a", "b")))
#-- cumsum-factor-symbol
x <- factor("a"); cumsum(x)
#-- cumsum-ordered
cumsum(ordered("a"))
#-- cummax-ordered
cummax(ordered(c("a", "b")))
#-- factor-codes-controls
f <- factor(c("b", "a", "b")); mean(as.integer(f)); sum(as.integer(f)); cumsum(as.integer(f)); which.max(f)
#-- mean-trim-negative
mean(1:3, trim = -0.1); mean(1:3, trim = -Inf); mean(c(1, 5, 100), trim = -0.4); mean(c(1, NA, 3), trim = -1); mean(c(1, NA, 3), trim = -1, na.rm = TRUE); mean(c(TRUE, FALSE, TRUE), trim = -0.2)
#-- sum-na-rm-coerced
x <- c(1, NA_real_); sum(x, na.rm = 1); sum(x, na.rm = 0); sum(x, na.rm = 2.5); sum(x, na.rm = "TRUE"); sum(x, na.rm = "T"); sum(x, na.rm = "True"); sum(x, na.rm = "false"); sum(x, na.rm = "F"); sum(x, na.rm = 1L); sum(x, na.rm = 1i); sum(x, na.rm = 0i); sum(x, na.rm = factor("a")); sum(x, na.rm = factor("0"))
#-- summaries-na-rm-coerced
x <- c(1, NA_real_); prod(x, na.rm = 1); max(x, na.rm = "TRUE"); min(x, na.rm = 2.5); prod(x, na.rm = 0); max(x, na.rm = "F")
#-- sum-na-rm-error-string
sum(c(1, NA_real_), na.rm = "yes")
#-- sum-na-rm-error-na
sum(c(1, NA_real_), na.rm = NA)
#-- sum-na-rm-error-nan
sum(c(1, NA_real_), na.rm = NaN)
#-- sum-na-rm-error-two
sum(c(1, NA_real_), na.rm = c(TRUE, FALSE))
#-- sum-na-rm-error-three
sum(c(1, NA_real_), na.rm = c(TRUE, TRUE, TRUE))
#-- sum-na-rm-error-empty
sum(c(1, NA_real_), na.rm = logical(0))
#-- sum-na-rm-error-null
sum(c(1, NA_real_), na.rm = NULL)
#-- sum-na-rm-error-list
sum(c(1, NA_real_), na.rm = list(TRUE))
#-- sum-na-rm-error-na-string
sum(c(1, NA_real_), na.rm = NA_character_)
#-- prod-na-rm-error
prod(c(1, NA_real_), na.rm = "yes")
#-- max-na-rm-error
max(c(1, NA_real_), na.rm = NA)
#-- min-na-rm-error
min(c(1, NA_real_), na.rm = c(TRUE, FALSE))
#-- mean-na-rm-forms
x <- c(1, NA_real_); mean(x, na.rm = 1); mean(x, na.rm = "TRUE"); mean(x, na.rm = 0); mean(x, na.rm = "yes"); mean(x, na.rm = NA); mean(x, na.rm = NaN); mean(x, na.rm = c(TRUE, FALSE)); mean(x, na.rm = c(TRUE, TRUE)); mean(x, na.rm = logical(0)); mean(x, na.rm = NULL); mean(x, na.rm = list(TRUE)); mean(x, na.rm = 1L); mean(x, na.rm = c(a = TRUE)); mean(c(1, 2), na.rm = "yes")
#-- range-na-rm-coerced
x <- c(1, NA_real_); range(x, na.rm = 1); range(x, na.rm = 0); range(x, na.rm = 2.5); range(x, na.rm = "TRUE"); range(x, na.rm = "T"); range(x, na.rm = "false"); range(x, na.rm = 1i); range(x, na.rm = 0i); range(x, na.rm = factor("a")); range(x, na.rm = "yes", finite = TRUE); range(c("b", NA), na.rm = 1); range(c(TRUE, NA), na.rm = 1)
#-- range-na-rm-error-string
range(c(1, NA), na.rm = "yes")
#-- range-na-rm-error-na
range(c(1, NA), na.rm = NA)
#-- range-na-rm-error-nan
range(c(1, NA), na.rm = NaN)
#-- range-na-rm-error-na-real
range(c(1, NA), na.rm = NA_real_)
#-- range-na-rm-error-na-integer
range(c(1, NA), na.rm = NA_integer_)
#-- range-na-rm-error-na-string
range(c(1, NA), na.rm = NA_character_)
#-- range-na-rm-error-two
range(c(1, NA), na.rm = c(TRUE, FALSE))
#-- range-na-rm-error-empty
range(c(1, NA), na.rm = logical(0))
#-- range-na-rm-error-null
range(c(1, NA), na.rm = NULL)
#-- range-na-rm-error-list
range(c(1, NA), na.rm = list(TRUE))
#-- range-na-rm-error-chr
range(c("b", NA), na.rm = "yes")
#-- range-na-rm-error-chr-two
range(c("b", NA), na.rm = c(TRUE, FALSE))
#-- range-na-rm-error-lgl
range(c(TRUE, NA), na.rm = "yes")
#-- outer-factor-sum
outer(factor("a"), 1, "sum")
#-- outer-factor-range
outer(factor("a"), 1, "range")
#-- outer-range-na-rm
outer(1, 2, "range", na.rm = NA)
#-- outer-sum-na-rm-length
outer(1, 2, "sum", na.rm = c(TRUE, FALSE))
#-- mean-malformed-factor
f <- factor(c("a", "a")) / ordered(c("a", "b"))
mean(f)
#-- sum-malformed-factor
f <- factor(c("a", "a")) / ordered(c("a", "b"))
sum(f)
#-- mean-factor-trim-na
mean(factor("a"), trim = NA)
#-- range-finite-first
range(finite = TRUE, factor("a"))
#-- range-finite-first-na-rm
range(finite = FALSE, na.rm = TRUE, factor("a"))
#-- range-na-rm-first
range(na.rm = TRUE, factor(c(x = "a")))
#-- mean-trim-null
mean(1:3, trim = NULL)
#-- mean-trim-list
mean(1:3, trim = list(0.1))
#-- diff-factor-nothing-left
x <- diff(factor(c("a", "b", "c")), lag = 1.5, differences = 2); length(x)
d <- diff(factor("a"))
range(7L, d)
c(7L, d)
unlist(list(7L, d))
matrix(d, nrow = 0L)
dim(rbind(d, integer(0)))
d == "a"
diff(factor("a"), lag = 0)
#-- diff-double-factor-refused
o <- ordered(c("b", "a")) / factor(c("a", "b"))
diff(o, lag = 2)
#-- range-date-first-factor-na-rm
tryCatch(range(as.Date(0), "invalid date", finite = TRUE, na.rm = factor("remove")), error = function(e) 0L)
tryCatch(range(factor("a"), finite = TRUE), error = function(e) conditionMessage(e))
range(as.Date(c(0, NA, 3)), finite = TRUE)
range(c(1, NA, 3), finite = TRUE, na.rm = factor("x"))
#-- range-finite-first-date-factor-refused
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3, Inf)), na.rm = factor("remove")))
#-- range-finite-first-date
range(finite = TRUE, as.Date(c(0, 3)))
range(finite = TRUE, as.Date(c(0, NA, 3, Inf)))
range(finite = TRUE, as.Date(c(-Inf, 0, NaN, 3)))
range(finite = FALSE, as.Date(c(0, NA, 3)))
range(finite = TRUE, as.Date(c(0, NA, 3)), na.rm = FALSE)
range(finite = TRUE, as.Date(c(0, 3)), as.Date(10))
range(finite = TRUE, c(a = as.Date(0), b = as.Date(5)))
as.numeric(range(as.Date(c(0, NA, 3, Inf)), finite = TRUE, na.rm = factor("remove")))
#-- range-finite-first-date-invalid-caught
tryCatch(range(finite = TRUE, as.Date(0), "invalid date", na.rm = factor("remove")), error = function(e) 99L)
tryCatch(range(finite = TRUE, as.Date(0), "invalid date"), error = function(e) conditionMessage(e))
range(finite = TRUE, as.Date(0), "1970-01-05")
#-- range-finite-first-date-na-rm-grid
for (fin in c(TRUE, FALSE)) for (nr in list(TRUE, FALSE, NULL)) for (x in list(as.Date(c(0, NA, 3, Inf)), as.Date(c(0, NA, 3)), as.Date(c(0, 3)))) {
  r <- if (is.null(nr)) range(finite = fin, x) else range(finite = fin, x, na.rm = nr)
  print(r)
  r2 <- if (is.null(nr)) range(finite = fin, x, as.Date(10)) else range(finite = fin, x, as.Date(10), na.rm = nr)
  print(r2)
}
#-- range-finite-first-date-as-before
as.numeric(range(finite = TRUE, 2, as.Date(c(0, 3))))
as.numeric(range(finite = TRUE, NULL, as.Date(c(0, 3))))
as.numeric(range(finite = TRUE, 2, as.Date(c(0, 3, Inf))))
as.numeric(range(finite = FALSE, as.Date(c(NA_real_, NaN))))
as.numeric(range(finite = c(yes = TRUE), as.Date(c(0, NA, 3))))
as.numeric(range(finite = c(yes = TRUE), as.Date(c(0, NA, 3, Inf))))
as.numeric(range(finite = TRUE, as.Date(c(NA, Inf))))
tryCatch(range(finite = TRUE, as.Date(0), "invalid date", na.rm = "TRUE"), error = function(e) 99L)
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3)), na.rm = c(remove = TRUE)))
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3)), na.rm = matrix(TRUE)))
as.numeric(range(finite = matrix(TRUE), as.Date(c(0, NA, 3, Inf))))
as.numeric(range(finite = FALSE, as.Date(c(0, NA, 3, Inf)), na.rm = matrix(TRUE)))
#-- range-finite-first-date-na-rm-string-refused
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3, Inf)), na.rm = "TRUE"))
#-- range-finite-first-date-matrix-na-rm
for (fin in c(TRUE, FALSE)) for (nr in list(matrix(TRUE), matrix(FALSE), c(remove = TRUE))) for (x in list(as.Date(c(0, NA, 3, Inf)), as.Date(c(0, NA, 3)))) print(as.numeric(range(finite = fin, x, na.rm = nr)))
as.numeric(range(finite = TRUE, 2, as.Date(c(0, 3, Inf)), na.rm = matrix(TRUE)))
as.numeric(range(finite = FALSE, NULL, as.Date(c(0, NA, 3)), na.rm = 1L))
#-- range-number-first-difftime-date
range(2, as.Date(3) - as.Date(1), as.Date(4))
range(NULL, as.Date(3) - as.Date(1), as.Date(4))
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3)), Inf, na.rm = TRUE))
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3)), 9, na.rm = 1L))
#-- range-finite-first-separate-inf-refused
as.numeric(range(finite = TRUE, as.Date(c(0, NA, 3)), Inf, na.rm = 1L))
#-- range-use-names-na-rm-refused
range(2, (as.Date(3) - as.Date(1)), as.Date(4), use.names = FALSE, na.rm = 1L)
#-- range-use-names-date-error-caught
tryCatch(range(as.Date(0), "invalid date", use.names = FALSE, na.rm = 1L), error = function(e) 99L)
tryCatch(range(finite = TRUE, as.Date(0), "invalid date", use.names = FALSE, na.rm = NA), error = function(e) 99L)
