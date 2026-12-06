# Rill corpus: the vectors audits' silent wrong results (P1): seq's ends, rev of an empty array, sort and unique of
# factors, complex sort's order, order(), which(arr.ind = TRUE), match and %in% with factors.
# Each case runs in a fresh R session; its recorded output is test_9.out.json (run.py --regen).
#-- seq-from-sign
1/seq(-0, length.out = 1); 1/seq(-0, length.out = 2); typeof(seq(-0, length.out = 2)); 1/seq(0, length.out = 1)
#-- seq-to-length
sprintf("%.17g", seq(to = 0.1, length.out = 3)); typeof(seq(to = 0.1, length.out = 3)); sprintf("%.17g", seq(to = 1, by = 0.3, length.out = 4)); seq(to = 5L, length.out = 3); typeof(seq(to = 3, length.out = 3))
#-- seq-along-null-length
typeof(seq(length.out = NULL, along.with = 1L)); seq(length.out = NULL, along.with = c(5, 6, 7)); seq(length.out = NULL, along.with = character(0)); typeof(seq(along.with = 1L))
#-- rev-empty-attrs
rev(matrix(logical(0), 0, 1)); rev(matrix(numeric(0), 2, 0)); rev(c(a = 1)[0]); rev(matrix(1:4, 2))
#-- sort-factor
x <- factor(c("b", NA, "a", "b"), levels = c("b", "a")); sort(x); sort(x, decreasing = TRUE); sort(x, na.last = TRUE); sort(ordered(c("z", "y"))); f <- factor(c(p = "b", q = "a")); sort(f); is.factor(sort(factor("a")))
#-- sort-complex-shell
sprintf("%.17g", Re(sort(c(1i, rep(0i, 7L), complex(real = -0)))[1])); x <- c(complex(real = -0), 0i); 1/Re(sort(x)); 1/Re(sort(rev(x))); s <- sort(c(1i, rep(0i, 7L), complex(real = -0), 2i, rep(complex(real = -0), 3)), decreasing = TRUE); 1/Re(s)
#-- sort-complex-na
sort(c(2+1i, NA, 1i, 3)); sort(c(2+1i, NA, 1i, 3), decreasing = TRUE, na.last = TRUE); sort(c(b = 2, a = 1, c = NA))
#-- order-no-keys
order(); is.null(order())
#-- which-arr-ind
m <- matrix(c(TRUE, FALSE, TRUE, TRUE), 2, dimnames = list(c("a", "b"), c("x", "y"))); which(m, arr.ind = TRUE); which(matrix(c(FALSE, TRUE, TRUE, NA), 2), arr.ind = TRUE); which(matrix(FALSE, 2, 2), arr.ind = TRUE); which(c(a = TRUE, b = FALSE), arr.ind = TRUE); which(m, arr.ind = TRUE, useNames = FALSE); which(matrix(TRUE), arr.ind = TRUE)
#-- match-factor
f <- factor(c("a", "b", "a")); match(f, c("b", "a")); match("a", f); f %in% c("a"); match(f, factor("b")); match(1L, f); match(factor("a"), 1L); factor("a") %in% "a"; match(factor(c("x", NA)), NA)
#-- unique-factor
f <- factor(c("a", "b", "a")); unique(f); unique(factor(c("b", NA, "b"), levels = c("a", "b"))); duplicated(f); unique(ordered(c("z", "y", "z"))); is.factor(unique(factor("a")))
#-- sort-complex-named-stable
x <- c(a = 1i, b = 0i, c = 0i, d = 0i, e = 0i, f = 0i, g = 0i, h = 0i, i = 0i); names(sort(x)); names(sort(x, decreasing = TRUE))
#-- which-arr-ind-empty-rownames
which(matrix(FALSE, dimnames = list("a", NULL)), arr.ind = TRUE)
#-- sort-na-first
sort(factor(c(NA, "a")), na.last = FALSE); sort(c(3, NA, 1), na.last = FALSE); sort(c(b = NA, a = 2), na.last = FALSE)
#-- dup-vector-unchanged
duplicated(c(1, 1, 2, 2, 1))
unique(c(3, 3, 1, 2, 1))
duplicated(c("a", "b", "a"), fromLast = TRUE)
