# Rill corpus: merge() of data frames: the order of its rows, several keys, row names as a key, incomparables,
# suffixes and by.  Each case runs in a fresh R session; its recorded output is test_89.out.json (run.py --regen).
#-- unsorted-by-first-in-x
x <- data.frame(k = c(2, 1, 2, 3, 1, 9, 7), i = 1:7)
y <- data.frame(k = c(1, 2, 8, 1, 3, 2, 6), j = 1:7)
merge(x, y, sort = FALSE, all = TRUE)
merge(x, y, all = TRUE)
#-- several-keys-joined-text-order
a <- c("a b", "a", "a.b", "a", "A", "ab"); b <- c("c", "2", "c", "1", "1", "a")
x <- data.frame(a, b, i = 1:6)
merge(x, x, by = c("a", "b"))
merge(x, x[-1, ], by = c("a", "b"), all = TRUE)
#-- several-keys-na-as-text
x <- data.frame(a = c("MA", "NB", NA, "nz"), b = 1, i = 1:4)
merge(x, x, by = c("a", "b"))
merge(x, x[-1, ], by = c("a", "b"), all = TRUE)
#-- date-key-order-by-number
k <- as.Date(c(3e6, 18262.5, 18262, -1e6, NA), origin = "1970-01-01")
merge(data.frame(k, i = 1:5), data.frame(k, j = 1:5))
#-- factor-key-order-by-label-or-code
x <- data.frame(k = factor(c("a", "b"), levels = c("b", "a")), i = 1:2)
merge(x, x, by = "k")
merge(x, x[1, ], by = "k", all = TRUE)
#-- row-names-key-as-text
merge(data.frame(a = 1:11), data.frame(b = 1:11), by = 0)
x <- data.frame(a = 1:2, row.names = c("p", "q"))
str(merge(x, x["q", , drop = FALSE], by = "row.names", all = TRUE))
merge(data.frame(k = "q", z = 1), x, by.x = "k", by.y = 0)
#-- incomparable-one-value
x <- data.frame(k = c(NA, 1, 2), i = 1:3); y <- data.frame(k = c(1, NA, 3), j = 1:3)
merge(x, y)
merge(x, y, incomparables = NA)
merge(x, y, incomparables = NA, all = TRUE)
merge(x, y, incomparables = 1)
#-- incomparable-several-keys
x <- data.frame(a = 1, b = 1)
merge(x, x, incomparables = NA)
#-- no-dups
x <- data.frame(id = c(2, 1), v = 1:2); y <- data.frame(key = 1:2, id = 8:9)
names(merge(x, y, by.x = "id", by.y = "key"))
names(suppressWarnings(merge(x, y, by.x = "id", by.y = "key", no.dups = FALSE)))
#-- repeated-names-kept
a <- data.frame(id = 1:2, v = 1:2)
m <- suppressWarnings(merge(merge(a, a, by = "id"), merge(a, a, by = "id"), by = "id"))
names(m)
m2 <- suppressWarnings(Reduce(function(p, q) merge(p, q, by = "id"), list(a, a, a, a)))
names(m2)
#-- by-empty-logical
merge(data.frame(k = 1), data.frame(k = 1), by = logical(0))
#-- by-list
merge(data.frame(k = 1), data.frame(k = 1), by = list("k"))
#-- incomparables-false-several-keys
x <- data.frame(a = 1, b = 1)
merge(x, x, incomparables = FALSE)
#-- incomparables-false-one-key
x <- data.frame(a = c(TRUE, FALSE, NA), i = 1:3)
merge(x, x, by = "a", incomparables = FALSE)
merge(x, x, by = "a", incomparables = NULL)
#-- incomparables-without-keys
A <- data.frame(a = 1, b = 1)
merge(A, A, by = NULL, incomparables = NA)
#-- repeated-names-warning-one
x <- data.frame(id = c(2, 1), v = 1:2); y <- data.frame(key = 1:2, id = 8:9)
m <- tryCatch(merge(x, y, by.x = "id", by.y = "key", no.dups = FALSE), warning = function(w) cat(conditionMessage(w), "\n"))
names(suppressWarnings(merge(x, y, by.x = "id", by.y = "key", no.dups = FALSE)))
#-- repeated-names-warning-two
a <- data.frame(k = 1, v = 1, w = 2, v = 3, w = 4, check.names = FALSE)
m <- tryCatch(merge(a, data.frame(k = 1), by = "k"), warning = function(w) cat(conditionMessage(w), "\n"))
names(suppressWarnings(merge(a, data.frame(k = 1), by = "k")))
#-- repeated-names-warning-one-name-three-times
a <- data.frame(k = 1, v = 1, v = 2, v = 4, check.names = FALSE)
m <- tryCatch(merge(a, data.frame(k = 1), by = "k"), warning = function(w) cat(conditionMessage(w), "\n"))
names(suppressWarnings(merge(a, data.frame(k = 1), by = "k")))
#-- repeated-names-warning-mixed
a <- data.frame(k = 1, v = 1, w = 2, v = 3, w = 4, v = 5, check.names = FALSE)
m <- tryCatch(merge(a, data.frame(k = 1), by = "k"), warning = function(w) cat(conditionMessage(w), "\n"))
names(suppressWarnings(merge(a, data.frame(k = 1), by = "k")))
#-- repeated-names-warning-not-without-keys
a <- data.frame(k = 1, v = 1, v = 2, check.names = FALSE)
m <- tryCatch(merge(a, data.frame(z = 1), by = NULL), warning = function(w) cat(conditionMessage(w), "\n"))
names(suppressWarnings(merge(a, data.frame(z = 1), by = NULL)))
#-- several-keys-dates-by-day
d <- as.Date("2020-01-01")
merge(data.frame(k = d + c(0, 0.5), j = 1, v = 1:2), data.frame(k = d, j = 1, w = 1))
#-- several-keys-separator
x <- data.frame(a = c("a", "a b"), b = c("b c", "c"), i = 1:2)
merge(x, x, by = c("a", "b"))
#-- by-logical-one-na
A <- data.frame(a = 1, b = 1)
merge(A, A, by = c(NA, TRUE))
#-- by-logical-two-na
A <- data.frame(a = 1, b = 1)
merge(A, A, by = c(NA, NA))
#-- by-x-checked-first-name
A <- data.frame(a = 1, b = 1)
merge(A, A, by.x = "q", by.y = 7)
#-- by-x-checked-first-number
A <- data.frame(a = 1, b = 1)
merge(A, A, by.x = 7, by.y = "q")
#-- repeated-names-in-y
D <- function(...) data.frame(..., check.names = FALSE)
k <- D(k = 1)
merge(k, D(k = 1, v = 2, v = 3))
merge(k, D(k = 1, v = 2, v = 3, v.1 = 4, v = 5))
merge(k, D(v = 1, v = 2, v = 3), by.x = 1, by.y = 1)
merge(D(k = 1, v = 0), D(k = 1, v = 2, w = 3, z = 4, z = 5)[c("k", "w", "z")], by = "k")
names(suppressWarnings(merge(D(k = 1, v = 0), D(k = 1, v = 2, w = 3, w = 4), by = "k")))
names(suppressWarnings(merge(D(k = 1, w = 0, w = 1), D(k = 1, v = 2, v = 4), by = "k")))
names(suppressWarnings(merge(D(k = 1, v.1 = 0), D(k = 1, v = 2, v = 3), by = "k")))
names(suppressWarnings(merge(k, D(z = 1, v = 2, v = 3), by = NULL)))
#-- suffixed-name-is-a-key
D <- function(...) data.frame(..., check.names = FALSE)
merge(D(v.y = 1, v = 2), D(k = 1, v = 3), by.x = "v.y", by.y = "k")
merge(D(v.1 = 1), D(k = 1, v = 2, v = 4), by.x = "v.1", by.y = "k")
merge(D(a = 1), D(k = 1, a = 3, a = 4), by.x = "a", by.y = "k")
merge(D(a = 1, b = 1), D(k = 1, j = 1, a = 3, b = 4), by.x = c("a", "b"), by.y = c("k", "j"))
n <- function(x, y, ...) names(suppressWarnings(merge(x, y, ...)))
n(D(v.y = 1, v = 2), D(k = 1, v = 3), by.x = "v.y", by.y = "k", no.dups = FALSE)
n(D(v.x = 1, v = 2), D(k = 1, v = 3), by.x = "v.x", by.y = "k")
n(D(v.y = 1, v = 2), D(k = 1, v = 3, v.y = 4), by.x = "v.y", by.y = "k")
n(D(v.y.y = 1, v.y = 0, v = 2), D(k = 1, j = 0, v = 3), by.x = c("v.y.y", "v.y"), by.y = c("k", "j"))
#-- another-column-named-as-the-key
D <- function(...) data.frame(..., check.names = FALSE)
x <- D(k = 1, v = 2, v = 3)
suppressWarnings(merge(x, D(k = 2), by.x = 2, by.y = 1))
merge(x, D(k = 2, v = 8), by.x = 2, by.y = 1)
suppressWarnings(merge(x, D(k = c(2, 5)), by.x = 2, by.y = 1, all = TRUE))
suppressWarnings(merge(D(v = 1, v = 5, v = 6), D(z = 5), by.x = 2, by.y = 1))
R <- D(Row.names = 1)
merge(R, R, by = 0)
suppressWarnings(merge(R, D(a = 1), by = 0))
merge(D(a = 1), R, by = 0)
merge(D(a = "1"), D(Row.names = 1, z = 2), by.x = 0, by.y = 1)
#-- by-row-names-beside-such-a-column
r <- data.frame(a = 1); names(r) <- "row.names"
t <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
t(merge(r, r, by = "row.names")); t(merge(data.frame(a = 1), r, by = "row.names")); t(merge(r, r))
t(merge(r, r, by = c("row.names", "zz")))
t(merge(r, r, by = 0)); t(merge(r, r, by = 1))
#-- by-missing-number
x <- data.frame(k = 1:3)
t <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
t(merge(x, x, by = c(NA, 2))); t(merge(x, x, by = c(NaN, -1))); t(merge(x, x, by = c(1, NA))); t(merge(x, x, by = NA_integer_))
#-- by-empty-of-a-wrong-type
x <- data.frame(k = 1:3)
t <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
t(merge(x, x, by = complex(0))); t(merge(x, x, by = 1i)); t(merge(x, x, by = list())); t(merge(x, x, by.x = "k", by.y = complex(0)))
nrow(merge(x, x, by = numeric(0))); nrow(merge(x, x, by = character(0)))
#-- factor-with-an-na-level
f <- data.frame(k = 1:3, v = factor(c("a", NA, "b"), exclude = NULL)); x <- data.frame(k = 2:5)
levels(merge(f, x)$v)
m <- merge(f, x, all = TRUE); m; as.integer(m$v)
m <- merge(x, f, all = TRUE); m; as.integer(m$v)
as.integer(merge(f, f[-1, ], by = "k", all = TRUE)$v.y); as.integer(merge(f[-1, ], f, by = "k", all = TRUE)$v.x)
g <- data.frame(k = 1:3, v = factor(c("a", "c", "b"), levels = c("a", "b", NA), exclude = NULL))
as.integer(g$v); as.integer(merge(g, x, all = TRUE)$v); as.integer(merge(g, g, by = "k")$v.x)
#-- factor-with-an-na-level-as-a-key
f <- data.frame(k = factor(c("a", NA, "b"), exclude = NULL), i = 1:3)
merge(f, f, by = "k")
#-- column-without-a-name
x <- data.frame(k = 1, v = 2); names(x) <- c("k", "")
merge(x, data.frame(k = 1), by = "k")
#-- incomparables-vectors-that-exclude-one-or-none
u <- data.frame(k = 1:4)
for (v in list(integer(0), c(a = 1), NA, TRUE, c(FALSE, FALSE), c(7, 9), c(7, 9, 11))) print(merge(u, u, incomparables = v)$k)
merge(u, u, incomparables = 3, all = TRUE)
s <- data.frame(k = c("a", "b", NA, "1", "TRUE"))
for (v in list("a", NA, character(0))) print(merge(s, s, incomparables = v)$k)
#-- incomparables-several-values
u <- data.frame(k = 1:4)
merge(u, u, incomparables = c(1, 3))$k
#-- incomparables-several-values-one-of-them-a-key
u <- data.frame(k = 1:4)
merge(u, u, incomparables = c(3, 7, 9))$k
#-- incomparables-of-another-type
u <- data.frame(k = 1:4); s <- data.frame(k = c("a", "b", NA, "1", "TRUE")); l <- data.frame(k = c(TRUE, FALSE, NA))
merge(u, u, incomparables = 2.7)$k
merge(s, s, incomparables = 1)$k; merge(s, s, incomparables = TRUE)$k
merge(l, l, incomparables = 1)$k; merge(l, l, incomparables = 0)$k
g <- data.frame(k = factor(c("a", "b", "c"))); d <- data.frame(k = as.Date(c(1, 2, 3)))
merge(g, g, incomparables = "a")$k; merge(g, g, incomparables = 1)$k
merge(d, d, incomparables = 2)$k; merge(d, d, incomparables = "1970-01-02")$k
#-- incomparables-as-the-key-of-x
i <- data.frame(k = 1:4); d <- data.frame(k = c(1, 2, 3, 4)); s <- data.frame(k = as.character(1:4)); l <- data.frame(k = c(TRUE, FALSE))
for (v in list(1.5, 2.7, TRUE)) { print(merge(i, d, incomparables = v)$k); print(merge(d, i, incomparables = v)$k) }
for (v in list(1.5, 2, TRUE)) { print(merge(i, s, incomparables = v)$k); print(merge(s, i, incomparables = v)$k) }
merge(s, i, incomparables = "2")$k
for (v in list(2, 0)) print(merge(l, i, incomparables = v)$k)
merge(i, l, incomparables = 1.5)$k
merge(data.frame(k = NA), data.frame(k = c(NA, 1)), incomparables = NaN)
merge(data.frame(k = c(NA, 1)), data.frame(k = NA), incomparables = NaN)
#-- same-names-that-keep-their-types
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = 1, v = 2L, v = 3.5), D(k = 2), by = "k", all = TRUE)))
str(suppressWarnings(merge(D(k = 1, v = "p", v = "q"), D(k = 2), by = "k", all = TRUE)))
str(suppressWarnings(merge(D(k = 1, v = "p", v = 2), D(k = 2), by = "k", all.x = TRUE)))
str(suppressWarnings(merge(D(k = 1:2, v = 0), D(k = 2:3, v = "p", v = 2), by = "k", all = TRUE)))
str(suppressWarnings(merge(D(k = 1, v.y = "p", v = 1), D(k = 1:2, v = 5), by = "k", all = TRUE)))
#-- same-names-of-two-types
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = 1, v = "p", v = 2), D(k = 2), by = "k", all = TRUE)))
#-- same-names-of-two-types-without-rows
x <- data.frame(k = 1:2, v = 1:2, v = c(1.5, 2), check.names = FALSE)
str(suppressWarnings(merge(x[0, ], data.frame(k = 2L), by = "k", all = TRUE)))
#-- same-names-of-one-type-without-rows
x <- data.frame(k = 1:2, v = 1:2, v = 3:4, check.names = FALSE)
str(suppressWarnings(merge(x[0, ], data.frame(k = 2L), by = "k", all = TRUE)))
#-- same-names-of-two-types-after-the-suffix
str(suppressWarnings(merge(data.frame(k = 1, a = "p", a.x = 2), data.frame(k = 2, a = 1), by = "k", all = TRUE)))
#-- same-names-of-the-key-and-a-column
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = "a", k = 5), D(z = "b"), by.x = 1, by.y = 1, all = TRUE)))
#-- same-names-of-the-row-names-and-a-column
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(Row.names = 1), D(a = 1:2), by = 0, all = TRUE)))
#-- same-names-of-two-factors
D <- function(...) data.frame(..., check.names = FALSE)
levels(suppressWarnings(merge(D(k = 1, v = factor("a"), v = factor("b")), D(k = 2), by = "k", all = TRUE))[[3]])
#-- shared-name-that-is-repeated
D <- function(...) data.frame(..., check.names = FALSE)
names(suppressWarnings(merge(D(k = 1, v = 1, v = 2), D(k = 1, v = 3, v = 4), by = "k")))
names(suppressWarnings(merge(D(k = 1, v = 1), D(k = 1, v = 3, v = 4), by = "k")))
names(suppressWarnings(merge(D(k = 1, v = 1, v = 2), D(k = 1, v = 3), by = "k")))
#-- by-nan
merge(data.frame(k = 1), data.frame(k = 1), by = NaN)
#-- factor-with-an-na-level-not-the-last
f <- data.frame(k = 1:3, v = factor(c("a", NA, "b"), levels = c("a", NA, "b"), exclude = NULL))
as.integer(merge(f, data.frame(k = 2:5), all = TRUE)$v)
f <- data.frame(k = 1:3, v = factor(c("a", NA, "b"), levels = c(NA, "a", "b"), exclude = NULL))
as.integer(merge(f, data.frame(k = 2:5), all = TRUE)$v)
#-- incomparables-a-fraction-beside-a-logical-key
merge(data.frame(k = c(TRUE, FALSE)), data.frame(k = 0:1), incomparables = 0.5)
#-- incomparables-a-fraction-beside-logical-and-double-keys
l <- data.frame(k = c(TRUE, FALSE))
merge(l, data.frame(k = c(0, 1)), incomparables = 0.5); merge(l, l, incomparables = -0.9)
merge(l, data.frame(k = 0:1), incomparables = 2)
#-- incomparables-row-of-y-without-a-match
merge(data.frame(k = 1:2, i = 1:2), data.frame(k = c(1, 2, 3), j = 1:3), incomparables = 1.5, all.y = TRUE)
#-- incomparables-text-beside-numbers
u <- data.frame(k = 1:4)
merge(u, u, incomparables = "2")$k
#-- same-names-of-two-types-no-row-kept
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = 1L, v = 5L, v = 2.5), D(k = 2L), by = "k", all.y = TRUE)))
#-- same-names-of-the-key-and-a-column-no-row-kept
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = TRUE, k = 5L), D(z = 2:3), by.x = 1, by.y = 1, all.y = TRUE)))
#-- same-names-of-two-types-a-row-kept
D <- function(...) data.frame(..., check.names = FALSE)
str(suppressWarnings(merge(D(k = 1L, v = 5L, v = 2.5), D(k = 1:2), by = "k", all.y = TRUE)))
str(suppressWarnings(merge(D(k = 1L, v = 5L, v = 6L), D(k = 2L), by = "k", all.y = TRUE)))
#-- incomparables-true-row-of-y-without-a-match
merge(data.frame(k = 1:2), data.frame(k = "1"), incomparables = TRUE, all.y = TRUE)
#-- empty-name-told-apart
x <- data.frame(k = 1:2, v = 3:4); names(x)[2] <- ""; z <- data.frame(k = 1, v = 2, u = 3); names(z)[2:3] <- ""; a <- data.frame(k = 1, v = 2, .x = 5); names(a)[2] <- ""
merge(x, x, by = "k"); names(suppressWarnings(merge(z, x, by = "k"))); names(suppressWarnings(merge(x, a, by = "k"))); names(merge(x, x, by = NULL)); names(merge(x, x, by = 1, all = TRUE)); names(merge(x, x, by = c(TRUE, FALSE), suffixes = c("a", "b")))
#-- empty-name-left
x <- data.frame(k = 1, v = 2); names(x)[2] <- ""; names(merge(x, data.frame(k = 1, w = 3), by = "k"))
#-- empty-name-and-row-names
x <- data.frame(k = 1, v = 2); names(x)[2] <- ""; names(merge(x, x, by = 0))
#-- arguments-that-do-not-count
x <- data.frame(k = 1); n <- 0; z <- merge(x, x, by = NULL, incomparables = {n <- 1; NA}); z <- merge(x, x, unused = {n <- n + 2; TRUE}); n
#-- merge-reads-in-order
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
z <- merge(x, y, unused = t("unused", 1), sort = t("sort", TRUE), suffixes = t("suffixes", c("a", "b")), no.dups = t("no.dups", TRUE), incomparables = t("incomparables", NULL), all.y = t("all.y", FALSE), all.x = t("all.x", FALSE), all = t("all", NA), by.y = t("by.y", "k"), by.x = t("by.x", "k"), by = t("by", "k")); o
#-- merge-reads-shared-names
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
z <- merge(x, x, by = t("by", "k"), sort = t("sort", TRUE), suffixes = t("suffixes", c("a", "b")), no.dups = t("no.dups", TRUE), all = t("all", TRUE), incomparables = t("incomparables", 2)); o
#-- merge-reads-without-keys
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
z <- merge(x, y, by = t("by", NULL), sort = t("sort", TRUE), suffixes = t("suffixes", c("a", "b")), no.dups = t("no.dups", TRUE), all = t("all", FALSE), incomparables = t("incomparables", 1)); o; o <- character(0); z <- merge(x["k"], x["v"], by = t("by", NULL), sort = t("sort", TRUE), suffixes = t("suffixes", c("a", "b")), no.dups = t("no.dups", TRUE)); o
#-- merge-reads-until-the-error
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
r <- tryCatch(merge(x, y, by.x = t("by.x", "z"), by.y = t("by.y", "k"), all = t("all", TRUE)), error = function(e) conditionMessage(e)); r; o
#-- merge-second-frame-after-the-first
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
z <- merge(y = t("y", y), all = t("all", TRUE), x = t("x", x)); o
#-- empty-name-and-a-column-Row.names
x <- data.frame(Row.names = 1, v = 2); names(x)[2] <- ""; names(merge(x, x, by = "Row.names"))
#-- merge-reads-one-side-first
x <- data.frame(k = 1:2, v = 3:4); y <- data.frame(k = 2:3, w = 5:6); o <- character(0); t <- function(n, v) { o <<- c(o, n); v }
z <- merge(x, y, by = t("by", "k"), by.x = t("by.x", "k"), all = t("all", TRUE), all.x = t("all.x", FALSE)); o; o <- character(0); z <- merge(x, y, by = t("by", "k"), by.y = t("by.y", "k"), all = t("all", TRUE), all.y = t("all.y", FALSE)); o
