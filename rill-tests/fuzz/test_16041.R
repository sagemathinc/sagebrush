# Fuzz witness #16041 (R differential fuzzer, nightly run 1, hand-minimized): a list element named NA is a tag:
# unlist() names its leaf NA, or NA1, NA2 and NA.a as the names it builds; str() shows $ NA; c() and do.call() take
# it as the argument name "NA" (R 4.5.3).
#-- fuzz-16041-na-names
l <- Map(paste, NA_character_, Inf)
l
unlist(l)
str(Map(paste, c("b", NA), "x"))
do.call("c", Map(c, c("a", NA), "z"))
#-- fuzz-16041-unlist-na-tag-grid
nl <- function(nms, vals) Map(function(n, v) v, nms, vals)
l1 <- nl(NA_character_, list("x")); l2 <- nl(NA_character_, list(c("x", "y"))); l3 <- nl(NA_character_, list(c(a = "x")))
l7 <- nl(c(NA_character_, NA_character_), list("x", "y"))
for (l in list(l1, l2, l3, l7)) { print(names(unlist(l))); print(names(do.call("c", l))) }
for (l in list(nl(NA_character_, list(list(1, 2))), nl(NA_character_, list(list(a = 1))), nl(NA_character_, list(list(1))))) print(names(unlist(l)))
#-- fuzz-16041-unlist-na-nested
x <- 1:2; names(x) <- c("a", NA)
nl <- function(nms, vals) Map(function(n, v) v, nms, vals)
print(names(unlist(list(d = list(x))))); print(names(unlist(list(d = nl(NA_character_, list("x"))))))
print(names(unlist(list(d = nl(c(NA, "b"), list("x", "y")))))); print(names(unlist(nl(NA_character_, list(list(x))))))
print(names(unlist(list(list(x), 3))))
#-- fuzz-16041-str-and-args
nl <- function(nms, vals) Map(function(n, v) v, nms, vals)
str(nl(NA_character_, list("x"))); str(nl(c("abc", NA), list(1, 2))); str(nl(c(NA, "b"), list(list(1), 2)))
f <- function(...) names(list(...)); print(mapply(f, 1, MoreArgs = nl(NA_character_, list(2))))
print(do.call(f, nl(c("a", NA), list(1, 2))))
#-- fuzz-16041-builtins-ignore-na-tag
a <- Map(function(x) c(3, 1, 2), NA_character_)
print(do.call("cumsum", a)); print(do.call("cumprod", a)); print(do.call("cummin", a)); print(do.call("cummax", a))
print(do.call("order", a))
b <- Map(function(x) 1, NA_character_)
print(mapply(rep, 1:2, MoreArgs = b)); print(mapply(mean, 1:2, MoreArgs = b)); print(mapply(format, 1:2, MoreArgs = b))
print(mapply(head, 1:2, MoreArgs = b)); print(mapply(tail, 1:2, MoreArgs = b)); print(mapply(order, 1:2, MoreArgs = b))
print(do.call(cumsum, a)); f <- function(...) names(list(...)); print(do.call(f, a)); print(do.call("f", a)); print(mapply(f, 1, MoreArgs = b))
print(names(do.call("c", Map(c, c("a", NA), "z")))); print(names(do.call(c, Map(c, c("a", NA), "z")))); print(names(do.call("list", b)))
g <- function() { h <- function(...) names(list(...)); do.call("h", Map(function(x) 1, NA_character_)) }; print(g())
