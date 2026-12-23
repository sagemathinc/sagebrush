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
