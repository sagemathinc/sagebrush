# Rill corpus: lists, A3 (review: an empty name never matches; unlist's arguments by the formal they match).
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- list-empty-name-double-bracket
l <- list(a = 1, 2); l[[""]]; list(a = 1)[["", exact = FALSE]]
#-- list-empty-name-dollar
l <- list(a = 1, 2); l$""
#-- list-empty-name-bracket
l <- list(a = 1, 2); l[""]
#-- list-empty-name-bracket-mixed
list(a = 1, 2)[c("", "a")]; list(1, 2)[""]
#-- atomic-empty-name-bracket
c(a = 1, 2)[""]; c(a = 1, 2)[c("a", "")]; c(1, 2)[""]
#-- atomic-empty-name-double-bracket
c(a = 1, 2)[[""]]
#-- atomic-empty-name-double-bracket-inexact
c(a = 1)[["", exact = FALSE]]
#-- unlist-named-arguments
unlist(use.names = FALSE, x = list(a = 1, b = 2)); unlist(x = list(a = 1, b = 2), use.names = TRUE)
#-- unlist-positional-flags
unlist(list(a = 1, b = 2), TRUE, FALSE)
#-- list-names-assign
x <- list(1, 2); names(x) <- c("", "x"); x; names(x) <- c("a", NA); x; names(x) <- "a"; names(x); names(x) <- NULL; x
#-- list-names-assign-coerced
y <- list(1, "b", list(2)); names(y) <- 1:2; y; y <- list(a = 1, b = 2); names(y) <- factor(c("u", "v")); y; names(y) <- c(TRUE, NA); names(y)
#-- list-names-assign-empty
z <- list(); names(z) <- character(0); z; names(z); names(z) <- NULL; z
#-- list-names-assign-subassign
x <- list(1, 2, 3); names(x)[2] <- "m"; x; x$m
#-- data-frame-names-assign
d <- data.frame(a = 1:2, b = 3:4); names(d) <- c("u", "v"); d; names(d) <- c("hello", "v"); d$he; d[["he", exact = FALSE]]; names(d[c(2, 2)]); summary(d)
#-- data-frame-names-assign-empty-name
d <- data.frame(a = 1, b = 2); names(d) <- c("", "b"); d; d$b; names(d[c(1, 1)]); d[[1]]
#-- list-names-assign-too-long
y <- list(1, 2); names(y) <- c("a", "b", "c")
