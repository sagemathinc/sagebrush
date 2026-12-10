# Rill corpus: `[`'s drop = argument on vectors and factors. drop = is never a subscript: on a plain vector it
# changes nothing, and on a factor drop = TRUE keeps only the levels the selected elements use, in level order.
#-- drop-factor-positions
ff <- factor(c("a", "b", "c"))
ff[1:2, drop = TRUE]
ff[1:2, drop = FALSE]
#-- drop-factor-empty-subscript
ff <- factor(c("a", "b", "c"))
ff[, drop = TRUE]
ff[, drop = FALSE]
ff[drop = TRUE]
#-- drop-factor-negative-logical
ff <- factor(c("a", "b", "c"))
ff[-1, drop = TRUE]
ff[c(TRUE, FALSE, TRUE), drop = TRUE]
levels(ff[3, drop = TRUE])
#-- drop-factor-na-and-order
ff <- factor(c("b", "a", "b", NA))
ff[c(1, 3, 4), drop = TRUE]
ff[drop = TRUE, 2:3]
#-- drop-factor-ordered
ff <- factor(c("lo", "hi", "lo"), levels = c("lo", "mid", "hi"), ordered = TRUE)
ff[, drop = TRUE]
ff[c(1, 3), drop = TRUE]
#-- drop-factor-names
ff <- factor(c(x = "a", y = "b", z = "c"))
ff[2:3, drop = TRUE]
ff[drop = TRUE]
#-- drop-factor-chained
ff <- factor(c("a", "b", "c", "d"))
nlevels(ff[, drop = TRUE][2:3, drop = TRUE])
#-- drop-vector-ignored
x <- c(10, 20, 30)
x[, drop = TRUE]
x[2, drop = TRUE]
x[2, drop = FALSE]
y <- c(a = 1, b = 2)
y[, drop = FALSE]
letters[1:4][-2, drop = TRUE]
#-- drop-list
l <- list(1, "a")
l[2, drop = TRUE]
