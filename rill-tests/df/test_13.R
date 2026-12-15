# Rill corpus: data frames, A3 (review follow-up, #3106: name repair, nested stringsAsFactors, constructor row counts, row-name provenance, duplicate names under row selection).
# Each case runs in a fresh R session; its recorded output is test_13.out.json (run.py --regen).
#-- repair-keeps-valid-names
d <- data.frame(`a-b` = 1, a.b = 2); names(d); d$a.b
#-- repair-order
names(data.frame(a.b = 2, `a-b` = 1)); names(data.frame(`a-b` = 1, `a b` = 2, a.b = 3)); names(data.frame(`a-b` = 1, `a-b` = 2))
#-- repair-unique-skips-taken
names(data.frame(a = 1, a = 2, a.1 = 3)); names(data.frame(a.1 = 3, a = 1, a = 2)); names(data.frame(`1x` = 1, X1x = 2))
#-- nested-strings-as-factors
is.factor(data.frame(data.frame(a = "x"), stringsAsFactors = TRUE)$a); is.factor(data.frame(data.frame(a = "x"), b = "y", stringsAsFactors = TRUE)$b); is.factor(data.frame(data.frame(a = "x", stringsAsFactors = TRUE))$a)
#-- zero-column-frame-rows
d <- data.frame(a = 1:2)[, 0]; dim(data.frame(d)); data.frame(d); dim(data.frame(d, b = 1:2)); dim(data.frame(d, b = 1))
#-- null-argument-rows
dim(data.frame(NULL)); dim(data.frame(NULL, a = 1:2))
#-- null-argument-rows-after
data.frame(a = 1:2, NULL)
#-- zero-length-argument-rows
dim(data.frame(a = integer(0), b = numeric(0))); data.frame(a = integer(0), b = 1)
#-- missing-row-subscript-keeps-automatic
d <- data.frame(a = 1:2); data.frame(d[, , drop = FALSE], b = c(x = 3, y = 4)); data.frame(d[, "a", drop = FALSE], b = c(x = 3, y = 4)); data.frame(d["a"], b = c(x = 3, y = 4))
#-- row-subscript-makes-explicit
d <- data.frame(a = 1:2); data.frame(d[1:2, , drop = FALSE], b = c(x = 3, y = 4)); data.frame(d[c(TRUE, TRUE), , drop = FALSE], b = c(x = 3, y = 4)); data.frame(head(d), b = c(x = 3, y = 4)); data.frame(d[2:1, , drop = FALSE], b = c(x = 3, y = 4))
#-- missing-row-subscript-explicit-names
d <- data.frame(a = 1:2, row.names = c("p", "q")); data.frame(d[, , drop = FALSE], b = c(x = 3, y = 4))
#-- row-selection-keeps-repeated-names
d <- data.frame(a = 1:2, a = 3:4, check.names = FALSE); names(head(d, 1)); names(tail(d, 1)); names(d[1, ]); names(d[1:2, ])
#-- column-selection-makes-unique
d <- data.frame(a = 1:2, a = 3:4, check.names = FALSE); names(d[, 1:2]); names(d[1:2]); names(d[c(1, 1)]); names(d[, c(1, 1)]); names(d[1, c(2, 2)])
#-- column-selection-unique-distinct
d <- data.frame(a = 1:2, b = 3:4); names(d[c(1, 1)]); names(d[, c(2, 2)]); names(d[1, c(1, 1)])
#-- dup-names-both-subscripts-omitted
d <- data.frame(a = 1:2, a = 3:4, check.names = FALSE)
names(d[, ])
names(d[, , drop = FALSE])
names(d[, , drop = TRUE])
names(d[1:2, ])
names(d[TRUE, ])
#-- dup-names-one-row-list
d <- data.frame(a = 1, a = 2, check.names = FALSE)
y <- d[, , drop = TRUE]
names(y)
y[["a.1"]]
names(d[, 1:2, drop = TRUE])
names(d[1, , drop = TRUE])
names(d[1, 1:2, drop = TRUE])
e <- data.frame(a = 1, b = 2)
names(e[, c(1, 1), drop = TRUE])
names(e[1, c(1, 1), drop = TRUE])
#-- repair-leading-punctuation
names(data.frame(`-a` = 1, X.a = 2))
names(data.frame(` a` = 1, `_a` = 2, `.1a` = 3, `-1` = 4, `a-` = 5, check.names = TRUE))
#-- zero-column-row-names
d <- data.frame(row.names = c("r1", "r2"))
d
dim(d)
attr(d, "row.names")
d$x <- 1:2
d
attr(data.frame(row.names = 1:3), "row.names")
data.frame(row.names = "a")
attr(data.frame(row.names = 7L), "row.names")
dim(data.frame(row.names = character(0)))
dim(data.frame(check.names = FALSE, stringsAsFactors = TRUE, row.names = c("r1", "r2")))
data.frame(data.frame(row.names = c("p", "q")), row.names = c("r1", "r2"))
attr(data.frame(data.frame(row.names = c("p", "q")), row.names = c("r1", "r2")), "row.names")
#-- zero-column-row-names-null-argument
data.frame(NULL, row.names = c("r1", "r2"))
#-- zero-column-row-names-empty-frame
data.frame(data.frame(), row.names = c("r1", "r2"))
#-- row-names-wrong-length
data.frame(a = 1:2, row.names = c("r1", "r2", "r3"))
#-- row-names-wrong-length-before-duplicates
data.frame(a = 1:2, row.names = c("r1", "r1", "r3"))
#-- row-names-wrong-length-empty
data.frame(a = 1:2, row.names = character(0))
