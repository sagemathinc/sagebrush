# Rill corpus: rank(), its ties methods and its na.last forms.
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- rank-default
rank(c(10, 30, 20, 20)); rank(c(1L, 1L, -2L, 0L)); rank(c(TRUE, FALSE, TRUE)); rank(c(-0, 0))
#-- rank-methods
x <- c(3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5); rank(x, ties.method = "first"); rank(x, ties.method = "last"); rank(x, ties.method = "max"); rank(x, ties.method = "min"); rank(x, ties.method = "average")
#-- rank-methods-integer
x <- c(2L, 2L, 1L, 2L); rank(x, ties.method = "first"); rank(x, ties.method = "last"); rank(x, ties.method = "max"); rank(x, ties.method = "min"); typeof(rank(x, ties.method = "min")); typeof(rank(x))
#-- rank-partial-method
rank(c(2, 1, 2), ties.method = "av"); rank(c(2, 1, 2), ties.method = "fi"); rank(c(2, 1, 2), ties.method = NULL); rank(c(2, 1, 2), ties.method = c("average", "first", "last", "random", "max", "min"))
#-- rank-na-last
x <- c(NA, 2, NaN, 1, 2); rank(x); rank(x, na.last = FALSE); rank(x, na.last = NA); rank(x, na.last = "keep"); rank(x, ties.method = "min"); rank(x, na.last = FALSE, ties.method = "max")
#-- rank-na-last-methods
x <- c(NA_real_, NaN, Inf, -Inf); rank(x, na.last = FALSE, ties.method = "first"); rank(x, na.last = TRUE, ties.method = "last"); rank(x, na.last = NA, ties.method = "average"); rank(x, na.last = "keep", ties.method = "max")
#-- rank-na-last-values
x <- c(2, NA, 1); rank(x, na.last = 2); rank(x, na.last = 0); rank(x, na.last = NaN); rank(x, na.last = NA_character_); rank(x, na.last = NA_integer_); rank(x, na.last = 1i); rank(x, na.last = c(a = TRUE)); rank(c(2, 1), na.last = "yes")
#-- rank-na-all
rank(c(NA, NA)); rank(c(NA, NA), na.last = NA); rank(c(NA, NA), na.last = NA, ties.method = "first"); rank(c(NA, NA), na.last = "keep", ties.method = "min")
#-- rank-names
rank(c(b = 2, a = 1, c = 2)); rank(c(b = 2, n = NA, c = 2), na.last = NA); rank(c(a = NA), na.last = NA); rank(c(a = NA, b = 1), na.last = NA); rank(c(a = 1, b = NA), na.last = "keep"); rank(c(x = 3, y = 1), ties.method = "first")
#-- rank-strings
rank(c("b", "A", "a", "_")); rank(c("b", "a", "b", NA), ties.method = "min"); rank(c("a1", "a10", "a2", "a-1", "a 1", "_a", "a_", ".a"), ties.method = "first"); rank(character(0))
#-- rank-strings-accent
rank(c("é", "e"))
#-- rank-complex
rank(c(1+2i, 1+1i, 0+5i)); rank(c(2+1i, 2-1i, 1+2i), ties.method = "last"); rank(c(1i, 1i, 0i), ties.method = "max")
#-- rank-empty
rank(numeric(0)); rank(integer(0), ties.method = "first"); rank(logical(0), na.last = "keep"); rank(TRUE, na.last = FALSE, ties.method = "first")
#-- rank-null
rank(NULL); rank(NULL, ties.method = "min"); rank(NULL, ties.method = "max", na.last = "keep")
#-- rank-null-first
rank(NULL, ties.method = "first")
#-- rank-null-last
rank(NULL, na.last = FALSE, ties.method = "last")
#-- rank-factor
rank(factor(c("b", "a", "a", NA), levels = c("a", "b", "c")), na.last = FALSE, ties.method = "last"); rank(factor(c("b", "a"))); rank(factor(c("b", "a", "a", NA)), na.last = NA)
#-- rank-matrix
rank(matrix(c(1, NA, -1, 2, 3, 4), nrow = 3), na.last = TRUE, ties.method = "max"); rank(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)))
#-- rank-positional
rank(3:1, 2); rank(x = 3:1); rank(c(2, NA, 1), FALSE, "first")
#-- rank-large-values
rank(c(1e300, 1e-300, -1e300)); rank(c(2147483647L, -2147483647L, 0L)); rank(c(5e-324, 0, -5e-324))
#-- rank-error-method
rank(1:3, ties.method = "bogus")
#-- rank-error-method-ambiguous
rank(1:3, ties.method = "m")
#-- rank-error-method-two
rank(1:3, ties.method = c("first", "min"))
#-- rank-error-method-matrix
rank(3:1, ties.method = matrix(c("average", "first", "last", "random", "max", "min"), 2))
#-- rank-method-matrix-one
rank(c(2, 1, 2), ties.method = matrix("first", 1))
#-- rank-error-method-type
rank(1:3, ties.method = 1)
#-- rank-na-last-list-factor
x <- c(2, NA, 1); rank(x, na.last = list(NA)); rank(x, na.last = list(NA_real_)); rank(x, na.last = list("keep")); rank(x, na.last = factor(NA)); rank(x, na.last = factor("keep")); rank(c(2, 1), na.last = list("keep"))
#-- rank-error-na-last-factor
rank(c(2, NA, 1), na.last = factor("a"))
#-- rank-error-na-last-list-one
rank(c(2, NA, 1), na.last = list(1))
#-- rank-error-na-last-before-method
rank(c(2, NA, 1), na.last = NULL, ties.method = "bad")
#-- rank-error-na-last-before-null
rank(NULL, na.last = NULL, ties.method = "first")
#-- rank-na-last-complex-nan
x <- c(2, NA, 1); rank(x, na.last = complex(real = NaN)); rank(x, na.last = complex(real = 1, imaginary = NaN)); rank(x, na.last = list(complex(real = NaN)))
#-- rank-error-na-last-list-factor-keep
rank(c(2, NA, 1), na.last = list(factor("keep")))
#-- rank-na-last-symbol
rank(c(2, 1), na.last = quote(x))
#-- rank-error-null-random
rank(NULL, ties.method = "random")
#-- rank-strings-control
rank(c("\t", "a", "\n"))
#-- rank-na-last-before-x
rank(unknown, na.last = NULL)
#-- rank-error-na-last-two
rank(c(2, NA, 1), na.last = c(TRUE, FALSE))
#-- rank-error-na-last-null
rank(c(2, 1), na.last = NULL)
#-- rank-error-na-last-string
rank(c(2, NA, 1), na.last = "yes")
#-- rank-error-na-last-true-string
rank(c(2, NA, 1), na.last = "TRUE")
#-- rank-error-na-last-list
rank(c(2, NA, 1), na.last = list(TRUE))
#-- rank-random
rank(c(2, 1, 2), ties.method = "random")
#-- rank-list
rank(list(1, 2, NA), na.last = FALSE, ties.method = "max")
#-- rank-error-method-plain-quotes
options(useFancyQuotes = FALSE); rank(1:3, ties.method = "bogus")
#-- order-error-method-plain-quotes
options(useFancyQuotes = FALSE); order(3:1, method = "bogus")
#-- rank-error-method-in-outer
options(useFancyQuotes = FALSE); outer(1, 2, "rank", ties.method = "bogus")
#-- order-error-method-in-outer
options(useFancyQuotes = FALSE); outer(1, 2, "order", method = "bogus")
#-- rank-error-na-last-length-in-outer
outer(1:2, 1, "rank")
#-- rank-error-na-last-type-in-outer
outer(NA, "bad", "rank")
#-- quantile-error-probs-in-outer
outer(1:2, 1:2, "quantile")
