# Rill corpus: seq() with string ends, other arguments, names, infinite steps and the errors of its by and length.out; seq_len(), seq_along().
# Each case runs in a fresh R session; its recorded output is test_42.out.json (run.py --regen).
#-- seq-string-ends
seq("1", 10, by = 2)
seq("1", "3")
seq(1, "3")
seq("1", "5", length.out = 3)
seq("1", by = 2, length.out = 3)
seq(to = "5", length.out = 3)
seq("0", "0", by = 2)
seq("1", 1, length.out = 3)
#-- seq-string-types
typeof(seq("1", "5"))
typeof(seq("1", "5", by = 2L))
typeof(seq("1", 5L, length.out = 5))
typeof(seq("3", 3L, by = 1L))
#-- seq-string-bad
seq(1, "a")
#-- seq-strings-bad
seq("a", "b", by = 1)
#-- seq-string-empty
seq("", 5)
#-- seq-string-inf
seq("Inf", 5)
#-- seq-string-length-zero
seq("a", "b", length.out = 0)
#-- seq-ends-before-count
seq("a", 5, by = 1, length.out = 3)
#-- seq-null-to
seq(1, NULL)
#-- seq-null-from
seq(NULL, by = 1)
#-- seq-null-by
seq(1, 5, by = NULL)
#-- seq-null-length-zero
seq(NULL, length.out = 0)
#-- seq-by-string
tryCatch(seq(1, 10, by = "2"), error = function(e) conditionMessage(e))
#-- seq-by-string-equal
tryCatch(seq(1, 1, by = "x"), error = function(e) conditionMessage(e))
#-- seq-by-list
tryCatch(seq(1, 10, by = list(2)), error = function(e) conditionMessage(e))
#-- seq-by-lists
seq(1, 5, by = list(1, 2))
#-- seq-by-string-length
tryCatch(seq(1, by = "a", length.out = 3), error = function(e) conditionMessage(e))
#-- seq-by-string-to
tryCatch(seq(to = 1, by = "2", length.out = 3), error = function(e) conditionMessage(e))
#-- seq-length-string
tryCatch(seq(1, 5, length.out = "3"), error = function(e) conditionMessage(e))
#-- seq-length-strings
tryCatch(suppressWarnings(seq(length.out = c("a", "b"))), error = function(e) conditionMessage(e))
#-- seq-length-list
tryCatch(seq(length.out = list(3)), error = function(e) conditionMessage(e))
#-- seq-length-complex
tryCatch(seq(1, 5, length.out = 3+0i), error = function(e) conditionMessage(e))
#-- seq-length-none
seq(1, 5, length.out = numeric(0))
#-- seq-length-na-of-two
seq(1, 5, length.out = c(NA, 3))
#-- seq-count-zero
seq(1, 5, 2, length.out = 0)
seq(1, 5, 2, along.with = NULL)
#-- seq-other-argument
seq(5, 1, by = -1, bogus = 1)
#-- seq-other-arguments
seq(1, 5, zz = 1, 2, NULL, NULL, 7)
#-- seq-other-unnamed
seq(1, 5, 2, NULL, NULL, 6)
#-- seq-other-unevaluated
seq(1, 10, foo = stop("a"))
#-- seq-other-one-end
seq(5, bogus = 1)
#-- seq-other-long-from
seq(1:3, bogus = 1)
#-- seq-other-then-error
seq("x", 1, bogus = 1)
#-- seq-other-dots
f <- function(...) seq(1, 5, ...)
f(bogus = 1)
#-- seq-other-sapply
sapply(3:4, seq, 5, bogus = 1)
#-- seq-other-do-call
do.call("seq", list(1, 5, bogus = 1))
#-- seq-other-after-warning
{ warning("w"); seq(1, 5, bogus = 1) }
#-- seq-other-suppressed
suppressWarnings(seq(1, 5, bogus = 1))
#-- seq-one-name
seq(c(a = 1), 5, by = 10)
seq(1, 5, by = c(a = 10))
seq(c(a = 1L), 5L, by = c(b = 10L))
seq(c(a = 1), by = 2, length.out = 1)
seq(to = c(a = 1), by = 2, length.out = 1)
seq(c(a = 1), 1 + 1e-15, by = 1)
#-- seq-tiny-span-type
seq(TRUE, 1 + 1e-15, by = 1)
#-- seq-by-inf
seq(TRUE, FALSE, by = -Inf)
seq(TRUE, 5, by = Inf)
seq(c(a = 1), 5, by = c(b = Inf))
seq(1, 5, by = c(a = Inf))
#-- seq-along-lengths
seq(list(1, 2))
seq(list(5))
seq(quote(f(x)))
seq(sum)
seq(along.with = list(1, 2))
seq_along(list(1, 2))
seq_along(quote(f(x)))
seq_along(data.frame(a = 1:3, b = 1))
seq_along(sum)
#-- seq-len-complex
seq_len(3+0i)
#-- seq-len-imaginary
seq_len(2+1i)
#-- seq-len-null
seq_len(NULL)
#-- seq-len-empty
seq_len(integer(0))
#-- seq-len-list
seq_len(list(1, 2))
#-- seq-len-too-long
seq_len(1e16)
#-- seq-date-lengths
seq(as.Date("2020-01-01"), as.Date("2020-01-05"), length.out = c(2, 3))
#-- seq-date-length-na
tryCatch(seq(as.Date("2020-01-01"), as.Date("2020-01-05"), length.out = NA), error = function(e) conditionMessage(e))
#-- seq-date-by-null
seq(as.Date("2020-01-01"), as.Date("2020-01-05"), by = NULL)
#-- seq-length-fraction
seq(1, 3, length.out = -0.5)
seq(0L, by = 2L, length.out = -0.5)
#-- seq-lengths-before-values
seq(NA, character(0))
#-- seq-ends-before-length
seq(NA, length.out = -3)
#-- seq-by-not-finite
seq(1, by = Inf, length.out = 2)
seq(to = 1, by = -Inf, length.out = 3)
seq(1L, by = NA, length.out = 2)
typeof(seq(1L, by = NA, length.out = 2))
seq(1, by = NaN, length.out = 2)
#-- seq-other-constants
seq(5L, zz = f(-1L, NA_real_))
#-- seq-other-after-length
seq(3, zz = 1, length.out = numeric(0))
#-- seq-date-other
seq(as.Date("2020-01-01"), as.Date("2020-01-05"), by = 1, bogus = stop("x"))
