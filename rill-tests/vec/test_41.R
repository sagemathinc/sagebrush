# Rill corpus: rep() and rep_len() with string, complex or list counts, other arguments, lists, and the errors of their methods.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- rep-string
rep(1:2, "2")
rep(1:2, c("1", "2"))
rep(1:2, "2.9")
rep(1:2, "-0.5")
rep(1:2, "0x2")
rep(1:2, " 2 ")
rep(c(a = 1, b = 2), c("2", "1"))
rep(c(a = 1), "0")
#-- rep-string-kinds
rep(factor(c("u", "v")), "2")
rep(as.Date("2020-01-01"), "2")
rep(matrix(1:4, 2), "2")
rep("ab", "3")
rep(1i, "3")
#-- rep-string-bad
rep(1, "x")
#-- rep-string-one-bad
rep(1, times = c("x", "2"))
#-- rep-string-one-warning
rep(1:3, times = c("a", "b"))
#-- rep-string-empty
rep(1, times = "")
#-- rep-string-na
rep(1:2, NA_character_)
#-- rep-string-negative
rep(1:2, "-1")
#-- rep-string-inf
rep(1:2, "Inf")
#-- rep-string-em-space
rep(1, times = "\u2003")
#-- rep-string-none
rep(1:2, character(0))
#-- rep-string-in-function
f <- function(x, n) rep(x, n)
f(1:2, "a")
#-- rep-string-suppressed
suppressWarnings(rep(1:2, "x"))
#-- rep-complex
rep(1:2, 2+0i)
rep(1:2, c(1+0i, 2+0i))
rep(1:2, each = 2+0i)
rep(1:2, length.out = 3+0i)
#-- rep-complex-imaginary
rep(1:2, c(1+1i, 2+1i))
#-- rep-complex-negative
rep(1:2, -3+2i)
#-- rep-list-times
rep(1:2, list(2))
rep(1:2, list(1, "2"))
rep(1:2, list(1L, TRUE))
#-- rep-list-times-bad
rep(1:2, list("a", "b"))
#-- rep-list-times-imaginary
rep(1:2, list(1i, 2i))
#-- rep-each-string
rep(1:2, each = "2")
rep(1:2, each = "")
rep(1:2, each = NA_character_)
rep(1:2, times = c("1", "2", "1", "2"), each = "2")
#-- rep-each-string-bad
rep(1:2, each = "a")
#-- rep-each-strings
rep(1:2, each = c("a", "2"))
#-- rep-each-null
rep(1:2, each = NULL)
#-- rep-each-negative
rep(1:2, each = "-1")
#-- rep-counts-ignored
rep(1:2, each = Inf)
rep(1:2, each = -Inf)
rep(1:2, length.out = Inf)
rep(1:2, each = list(2))
rep(1:2, length.out = list(3))
rep(1:2, each = complex(real = 2, imaginary = NaN))
#-- rep-length-string
rep(1:2, length.out = "3")
rep(1:2, length.out = "")
rep(1:2, times = "2", length.out = NA)
rep(integer(0), length.out = "2")
#-- rep-length-string-bad
rep(1:2, length.out = "a")
#-- rep-length-strings
rep(1:2, length.out = c("3", "a"))
#-- rep-length-imaginary
rep(1:2, length.out = 3+1i)
#-- rep-three-warnings
rep(1:2, length.out = "a", each = "b", times = "c")
#-- rep-too-long
rep(1:2, 4e15)
#-- rep-times-too-long
rep(1:2, c(1, 1e300))
#-- rep-each-too-long
rep(1:2, each = 1e16)
#-- rep-length-too-long
rep(1:2, length.out = 1e16)
#-- rep-null-each
rep(NULL, length.out = 2, each = c(1, 2))
#-- rep-null-negative
rep(NULL, each = -1)
#-- rep-other-arguments
rep(1, a = 0)
rep(1:2, 2, 3, 4, 5)
rep(1:2, times = 2, tim = 3)
rep(1:2, lengthy = 3)
rep(a = 1, 5)
rep(1:2, a = 3, 2)
#-- rep-other-arguments-order
rep(foo = {cat("f"); 3}, {cat("x"); 1}, times = {cat("t"); 2})
#-- rep-other-argument-error
rep(1, a = stop("unused"))
#-- rep-other-argument-lookup
rep(1:2, a = nosuch)
#-- rep-other-dots
f <- function(...) rep(1:2, ...)
f(each = 2, z = 1)
f("2")
#-- rep-nothing
rep()
#-- rep-no-x
rep(times = 2)
#-- rep-call
rep(quote(f(x)), 2)
#-- rep-closure
rep(function(x) x, 2)
#-- rep-list
rep(list(1, "a"), 2)
rep(list(1, "a"), c(1, 2))
rep(list(a = 1, b = "a"), each = 2)
rep(list(1), length.out = 3)
rep(list(), length.out = 2)
rep(list(a = 1), length.out = 0)
#-- rep-list-frame
rep(data.frame(a = 1:2, b = 3:4), each = 2)
#-- rep-list-bad
rep(list(1, 2), "x")
#-- rep-factor-string
tryCatch(suppressWarnings(rep(factor(c("u", "v")), "x")), error = function(e) conditionMessage(e))
#-- rep-factor-imaginary
suppressWarnings(rep(factor("u"), times = 2+1i))
#-- rep-date-string
tryCatch(suppressWarnings(rep(as.Date("2020-01-01"), "x")), error = function(e) conditionMessage(e))
#-- rep-callbacks
lapply(1:2, rep, times = "2")
mapply(rep, 1:2, c("2", "1"))
do.call(rep, list(1:2, a = 3))
#-- rep-len-string
rep_len(1:2, "3")
rep_len("a", "2")
rep_len(1:2, "2.9")
rep_len(1:2, 3+0i)
rep_len(factor(c("a", "b")), "3")
rep_len(NULL, "0")
#-- rep-len-string-bad
f <- function(n) rep_len(1:2, n)
f("a")
#-- rep-len-negative
f <- function(n) rep_len(1:2, n)
f(-1)
#-- rep-len-imaginary
rep_len("a", 3+1i)
#-- rep-len-too-long
rep_len(1:2, 1e16)
#-- rep-len-list
rep_len(list(a = 1, b = 2), 3)
rep_len(list(), 2)
rep_len(list(a = 1), 0)
#-- rep-len-empty-names
rep_len(c(a = 1)[0], 0)
rep_len(list(a = 1)[0], 0)
