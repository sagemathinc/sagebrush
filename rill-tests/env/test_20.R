#-- attached-1
attach(data.frame(x=1:3)); d <- as.environment(2); e <- new.env(); a <- 3; delayedAssign('c', {rm('a', envir=globalenv()); 1}, eval.env=d, assign.env=e); print(e$c)
#-- attached-2
attach(data.frame(x=1:3)); d <- as.environment(2); print.numeric <- function(x, ...) cat("mine\n"); evalq(print(1), d)
#-- attached-3
attach(data.frame(x=1:3)); d <- as.environment(2); length.zz <- function(x) 42L; evalq(length(structure(1, class = "zz")), d)
#-- attached-4
attach(data.frame(x=1:3)); d <- as.environment(2); print.zz <- function(x, ...) cat("zz\n"); evalq(print(structure(1, class = "zz")), d)
#-- attached-5
attach(data.frame(x=1:3)); d <- as.environment(2); evalq(print.zz <- function(x, ...) cat("in d\n"), d); evalq(print(structure(1, class = "zz")), d); print(structure(1, class = "zz"))
#-- attached-6
attach(data.frame(x=1:3)); d <- as.environment(2); summary.table <- function(object, ...) "s"; evalq(summary(table(x)), d)
#-- attached-7
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.default <- function(x) "def"; evalq(h(1), d)
#-- attached-8
attach(data.frame(x=1:3)); d <- as.environment(2); "[.zz" <- function(x, i) "sub"; evalq({v <- structure(1:3, class = "zz"); v[1]}, d)
#-- attached-9
attach(list(print.zz = function(x, ...) cat("later\n"))); attach(data.frame(x=1:3)); d <- as.environment(2); evalq(print(structure(1, class = "zz")), d); evalq(length(structure(1:3, class = "zz")), d)
#-- attached-10
attach(list(length.zz = function(x) 42L)); attach(data.frame(x=1:3)); d <- as.environment(2); print(evalq(length(structure(1, class = "zz")), d)); print(length(structure(1, class = "zz")))
#-- attached-11
attach(data.frame(x=1:3)); d <- as.environment(2); evalq(f <- function(v) length(v), d); length.zz <- function(x) 42L; print(f(structure(1, class = "zz")))
#-- attached-12
attach(data.frame(x=1:3)); d <- as.environment(2); f <- function(v) length(v); length.zz <- function(x) 42L; evalq(f(structure(1, class = "zz")), d)
#-- attached-13
attach(data.frame(x=1:3)); d <- as.environment(2); evalq(h <- function(x) UseMethod("h"), d); h.default <- function(x) "def"; print(tryCatch(evalq(h(1), d), error = function(e) "none"))
#-- attached-14
attach(data.frame(x=1:3)); d <- as.environment(2); evalq(h <- function(x) UseMethod("h"), d); h.default <- function(x) "def"; print(tryCatch(h(1), error = function(e) "none"))
#-- attached-15
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.zz <- function(x) c("zz", NextMethod()); h.default <- function(x) "def"; evalq(h(structure(1, class = "zz")), d)
#-- attached-16
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.default <- function(x) "global"; evalq(h.default <- function(x) "in d", d); evalq(h(1), d); h(1)
#-- attached-17
attach(data.frame(x=1:3)); d <- as.environment(2); Ops.zz <- function(e1, e2) "ops"; print(evalq(unclass(structure(1, class = "zz") + 1), d))
#-- attached-18
attach(data.frame(x=1:3)); d <- as.environment(2); "+.zz" <- function(e1, e2) "plus"; print(evalq(unclass(structure(1, class = "zz") + 1), d))
#-- attached-19
attach(data.frame(x=1:3)); d <- as.environment(2); as.character.zz <- function(x, ...) "mine"; print(evalq(paste(structure(1, class = "zz")), d)); print(evalq(as.character(structure(1, class = "zz")), d))
#-- attached-20
attach(data.frame(x=1:3)); d <- as.environment(2); print.zz <- function(x, ...) cat("zz\n"); invisible(evalq(lapply(list(structure(1, class = "zz")), print), d))
#-- attached-21
attach(data.frame(x=1:3)); d <- as.environment(2); format.zz <- function(x, ...) "fmt"; print(evalq(format(structure(1, class = "zz")), d))
#-- attached-22
attach(data.frame(x=1:3)); d <- as.environment(2); length.zz <- function(x) 42L; print(evalq(seq_along(structure(1, class = "zz")), d)); print(evalq(lengths(list(structure(1, class = "zz"))), d))
#-- attached-23
attach(data.frame(x=1:3)); d <- as.environment(2); "$.zz" <- function(x, name) "dollar"; print(evalq({v <- structure(list(a = 1), class = "zz"); v$a}, d))
#-- attached-24
attach(data.frame(x=1:3)); d <- as.environment(2); "[<-.zz" <- function(x, i, value) "assigned"; print(evalq({v <- structure(1:3, class = "zz"); v[1] <- 5L; unclass(v)}, d))
#-- attached-25
attach(data.frame(x=1:3)); d <- as.environment(2); summary.zz <- function(object, ...) "s"; print(evalq(class(summary(structure(1, class = "zz"))), d))
#-- attached-26
attach(data.frame(x=1:3)); d <- as.environment(2); detach(2); length.zz <- function(x) 42L; print(evalq(length(structure(1, class = "zz")), d))
#-- attached-27
attach(data.frame(x=1:3)); d <- as.environment(2); e <- new.env(parent = d); length.zz <- function(x) 42L; print(evalq(length(structure(1, class = "zz")), e))
#-- attached-28
attach(data.frame(x=1:3)); d <- as.environment(2); mean.zz <- function(x, ...) "mean"; print(evalq(mean(structure(1, class = "zz")), d)); rev.zz <- function(x) "rev"; print(unclass(evalq(rev(structure(1, class = "zz")), d)))
#-- attached-29
attach(data.frame(x=1:3)); d <- as.environment(2); c.zz <- function(...) "c"; print(unclass(evalq(c(structure(1, class = "zz"), 2), d)))
#-- attached-30
attach(data.frame(x=1:3)); d <- as.environment(2); print.numeric <- function(x, ...) cat("mine\n"); evalq(for (i in 1) print(1.5), d); print(1.5)
#-- attached-31
attach(data.frame(x=1:3)); d <- as.environment(2); levels.zz <- function(x) "lv"; print(evalq(levels(structure(1, class = "zz")), d)); dim.zz <- function(x) 7L; print(evalq(dim(structure(1, class = "zz")), d))
#-- attached-32
attach(data.frame(x=1:3)); d <- as.environment(2); conditionMessage.zz <- function(c) "msg"; print(evalq(tryCatch(stop(structure(list(message = "m", call = NULL), class = c("zz", "error", "condition"))), error = function(e) conditionMessage(e)), d))
#-- attached-33
attach(data.frame(x=1:3)); d <- as.environment(2); unique.zz <- function(x, ...) "u"; print(unclass(evalq(unique(structure(c(1,1), class = "zz")), d))); sort.zz <- function(x, ...) "s"; print(unclass(evalq(sort(structure(c(2,1), class = "zz")), d)))
#-- attached-34
attach(data.frame(x=1:3)); d <- as.environment(2); as.list.zz <- function(x, ...) list("L"); print(unclass(evalq(as.list(structure(1, class = "zz")), d))); print(evalq(unlist(lapply(structure(1, class = "zz"), function(u) u)), d))
#-- attached-35
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.zz <- function(x) "zz"; evalq(h.default <- function(x) "d default", d); evalq(h(structure(1, class = "zz")), d)
#-- attached-36
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.a <- function(x) "a"; evalq(h.b <- function(x) "b in d", d); evalq(h(structure(1, class = c("a", "b"))), d); evalq(h(structure(1, class = c("b", "a"))), d)
#-- attached-37
attach(data.frame(x=1:3)); d <- as.environment(2); g <- local({h.default <- function(x) "in l"; function(x) UseMethod("h")}); print(tryCatch(evalq(g(1), d), error = function(e) "none")); print(tryCatch(g(1), error = function(e) "none"))
#-- attached-38
attach(data.frame(x=1:3)); d <- as.environment(2); h <- local({h.default <- function(x) "in l"; function(x) UseMethod("h")}); print(tryCatch(evalq(h(1), d), error = function(e) "none")); print(tryCatch(h(1), error = function(e) "none"))
#-- attached-39
attach(data.frame(x=1:3)); d <- as.environment(2); h.default <- function(x) "global"; h <- local(function(x) UseMethod("h")); print(tryCatch(evalq(h(1), d), error = function(e) "none"))
#-- attached-40
attach(data.frame(x=1:3)); d <- as.environment(2); h.default <- function(x) "global"; g <- function(x) UseMethod("h"); print(tryCatch(evalq(g(1), d), error = function(e) "none"))
#-- attached-41
attach(data.frame(x=1:3)); d <- as.environment(2); f <- function() { h <- function(x) UseMethod("h"); h.default <- function(x) "local"; evalq(h(1), list(h = h), enclos = d) }; print(tryCatch(f(), error = function(e) "none"))
#-- attached-42
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.zz <- function(x) c("zz", NextMethod()); evalq(h.default <- function(x) "d default", d); print(tryCatch(evalq(h(structure(1, class = "zz")), d), error = function(e) "none"))
#-- attached-43
attach(data.frame(x=1:3)); d <- as.environment(2); print.zz <- function(x, ...) { cat("zz\n"); NextMethod() }; evalq(print.yy <- function(x, ...) { cat("yy\n"); NextMethod() }, d); invisible(evalq(print(structure(1, class = c("yy", "zz"))), d))
#-- attached-44
attach(data.frame(x=1:3)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.yy <- function(x) c("yy", NextMethod()); h.default <- function(x) "g"; evalq(h.zz <- function(x) c("zz d", NextMethod()), d); print(tryCatch(evalq(h(structure(1, class = c("yy", "zz"))), d), error = function(e) "none"))
#-- attached-45
attach(data.frame(x=1:3)); d <- as.environment(2); print <- function(x, ...) UseMethod("print"); print.zz <- function(x, ...) cat("zz\n"); evalq(print(structure(1, class = "zz")), d)
#-- attached-46
attach(data.frame(x=1:3)); d <- as.environment(2); print.zz <- function(x, ...) cat("zz\n"); evalq(sapply(list(structure(1, class = "zz")), print), d); evalq(do.call(print, list(structure(1, class = "zz"))), d); evalq(do.call("print", list(structure(1, class = "zz"))), d)
#-- attached-47
attach(data.frame(x=1:3)); d <- as.environment(2); length.zz <- function(x) 42L; print(evalq(sapply(list(structure(1, class = "zz")), length), d)); print(evalq(do.call(length, list(structure(1, class = "zz"))), d)); print(evalq(Map(length, list(structure(1, class = "zz"))), d))
#-- attached-48
attach(data.frame(x=1:3)); d <- as.environment(2); length.zz <- function(x) 42L; print(evalq(lengths(structure(list(1, 2), class = "zz")), d)); print(evalq(lengths(list(1, structure(1, class = "zz"))), d))
#-- attached-49
attach(data.frame(x=1:3)); d <- as.environment(2); print.zz <- function(x, ...) cat("zz\n"); evalq(print(list(structure(1, class = "zz"))), d)
#-- attached-50
attach(data.frame(x=1:3)); d <- as.environment(2); format.zz <- function(x, ...) "fmt"; evalq(print(data.frame(a = 1)), d); print(evalq(format(list(structure(1, class = "zz"))), d))
#-- attached-51
attach(data.frame(x=1:3)); d <- as.environment(2); "==.zz" <- function(e1, e2) "eq"; print(evalq(structure(1, class = "zz") == 1, d)); Math.zz <- function(x, ...) "math"; print(evalq(unclass(sqrt(structure(4, class = "zz"))), d)); Summary.zz <- function(..., na.rm) "sum"; print(evalq(sum(structure(4, class = "zz")), d))
#-- attached-52
attach(data.frame(x=1:3)); d <- as.environment(2); "names<-.zz" <- function(x, value) "nm"; print(evalq({v <- structure(1, class = "zz"); names(v) <- "a"; unclass(v)}, d)); "$<-.zz" <- function(x, name, value) "dl"; print(evalq({v <- structure(list(1), class = "zz"); v$a <- 1; length(unclass(v))}, d)); "[[.zz" <- function(x, i) "ii"; print(evalq({v <- structure(list(1), class = "zz"); v[[1]]}, d))
#-- attached-53
attach(data.frame(x=1:3)); d <- as.environment(2); summary.data.frame <- function(object, ...) "s"; print(evalq(class(summary(data.frame(a = 1))), d)); print.table <- function(x, ...) cat("tb\n"); evalq(print(table(c(1, 1))), d)
#-- attached-54
attach(data.frame(x=1:3)); d <- as.environment(2); dim.zz <- function(x) c(2L, 3L); print(evalq(nrow(structure(1, class = "zz")), d)); print(evalq(ncol(structure(1, class = "zz")), d)); length.zz <- function(x) 5L; print(evalq(rev(structure(1:2, class = "zz")), d)[1])
#-- attached-55
h <- function(x) UseMethod("h"); h.default <- function(x) "def"; attach(list(h = h)); d <- as.environment(2); print(tryCatch(evalq(h(1), d), error = function(e) "none")); print(h(1))
#-- attached-56
h <- function(x) UseMethod("h"); h.default <- function(x) "def"; h.zz <- function(x) c("zz", NextMethod()); attach(list(h = h)); d <- as.environment(2); print(tryCatch(evalq(h(structure(1, class = "zz")), d), error = function(e) "none"))
#-- attached-57
h <- function(x) UseMethod("h"); h.zz <- function(x) "zz g"; attach(list(h = h, h.default = function(x) "def d")); d <- as.environment(2); print(tryCatch(evalq(h(structure(1, class = "zz")), d), error = function(e) "none"))
#-- attached-58
h <- function(x) UseMethod("h"); h.default <- function(x) "def g"; attach(list(h = h, h.zz = function(x) c("zz d", NextMethod()))); d <- as.environment(2); print(tryCatch(evalq(h(structure(1, class = "zz")), d), error = function(e) "none"))
#-- attached-59
attach(data.frame(x = 1)); d <- as.environment(2); h <- function(x) UseMethod("h"); h.default <- function(x) "def g"; print(tryCatch(do.call(h, list(1), envir = d), error = function(e) "none")); print(tryCatch(do.call("h", list(1), envir = d), error = function(e) "none"))
#-- attached-60
h <- local({h.default <- function(x) "in l"; function(x) UseMethod("h")}); attach(list(h = h)); d <- as.environment(2); print(tryCatch(evalq(h(1), d), error = function(e) "none")); print(tryCatch(h(1), error = function(e) "none"))
#-- callback-1
f <- function() { length.zz <- function(x) 42L; sapply(list(structure(1, class = "zz")), length) }; print(f())
#-- callback-2
f <- function() { length.zz <- function(x) 42L; do.call(length, list(structure(1, class = "zz"))) }; print(f()); g <- function() { length.zz <- function(x) 42L; do.call("length", list(structure(1, class = "zz"))) }; print(g())
#-- callback-3
f <- function() { length.zz <- function(x) 42L; vapply(list(structure(1, class = "zz")), length, 1L) }; print(f()); g <- function() { length.zz <- function(x) 42L; unlist(Map(length, list(structure(1, class = "zz")))) }; print(g())
#-- callback-4
f <- function() { h <- function(x) UseMethod("h"); h.zz <- function(x) "in f"; h.default <- function(x) "def"; sapply(list(structure(1, class = "zz")), h) }; f()
#-- attached-61
attach(list(length.zz = function(x) 42L)); print(sapply(list(structure(1, class = "zz")), length)); d <- as.environment(2); print(evalq(sapply(list(structure(1, class = "zz")), length), d))
#-- attached-62
attach(data.frame(x = 1)); d <- as.environment(2); mean.zz <- function(x, ...) "mean"; print(evalq(sapply(list(structure(1, class = "zz")), mean), d)); print(evalq(unlist(lapply(list(structure(1, class = "zz")), function(u) mean(u))), d))
#-- attached-63
attach(data.frame(x = 1)); d <- as.environment(2); print.zz <- function(x, ...) cat("zz\n"); evalq(for (v in list(structure(1, class = "zz"))) print(structure(1, class = "zz")), d); evalq(invisible(format(structure(1, class = "zz"))), d); evalq((function() print(structure(1, class = "zz")))(), d)
#-- attached-64
attach(data.frame(x = 1)); d <- as.environment(2); print.default <- function(x, ...) cat("def\n"); evalq(print(1), d); print(1); format.default <- function(x, ...) "fd"; print.default <- NULL; rm(print.default); print(evalq(format(1), d)); summary.default <- function(object, ...) "sd"; print(evalq(class(summary(1)), d))
#-- attached-65
attach(data.frame(x = 1)); d <- as.environment(2); print.data.frame <- function(x, ...) cat("df\n"); evalq(print(data.frame(a = 1)), d); print(data.frame(a = 1)); print.factor <- function(x, ...) cat("fac\n"); evalq(print(factor("a")), d)
#-- attached-66
attach(list(print.zz = function(x, ...) cat("zz d\n"), format.zz = function(x, ...) "fmt d", summary.zz = function(object, ...) "sum d")); d <- as.environment(2); evalq(print(structure(1, class = "zz")), d); print(evalq(format(structure(1, class = "zz")), d)); print(evalq(summary(structure(1, class = "zz")), d)); print(structure(1, class = "zz"))
#-- attached-67
attach(list(print.numeric = function(x, ...) cat("num d\n"))); d <- as.environment(2); evalq(print(1), d); print(1); evalq(sapply(1, print), d)
#-- attached-68
attach(list(a = 1)); d <- as.environment(2); e <- new.env(parent = d); print.zz <- function(x, ...) cat("zz\n"); evalq(print(structure(1, class = "zz")), e); f <- evalq(function(v) print(v), e); f(structure(1, class = "zz")); evalq(print.zz <- function(x, ...) cat("zz e\n"), e); f(structure(1, class = "zz")); evalq(print(structure(1, class = "zz")), d)
#-- callback-5
f <- function() { "+.zz" <- function(e1, e2) "plus"; Reduce("+", list(structure(1, class = "zz"), 2)) }; print(unclass(f()))
#-- callback-6
"+.zz" <- function(e1, e2) "plus"; print(unclass(Reduce("+", list(structure(1, class = "zz"), 2)))); print(outer(1:2, 1:2, "+"))
#-- callback-7
f <- function() { "[.zz" <- function(x, i) "sub"; sapply(list(structure(1:2, class = "zz")), "[", 1) }; print(f()); "[.zz" <- function(x, i) "gsub"; print(f())
#-- callback-8
f <- function() { "[[.zz" <- function(x, i) "sub"; lapply(list(structure(list(1, 2), class = "zz")), "[[", 1) }; print(f()); "$.zz" <- function(x, name) "dl"; print(unlist(lapply(list(structure(list(a = 1), class = "zz")), function(u) u$a)))
#-- callback-9
f <- function() { mean.zz <- function(x, ...) "mean"; sapply(list(structure(1, class = "zz")), mean) }; print(tryCatch(f(), error = function(e) "err")); mean.zz <- function(x, ...) "gmean"; print(f())
#-- callback-10
f <- function() { c.zz <- function(...) "cc"; do.call(c, list(structure(1, class = "zz"), 2)) }; print(unclass(f())); g <- function() { c.zz <- function(...) "cc"; do.call("c", list(structure(1, class = "zz"), 2)) }; print(unclass(g()))
#-- callback-11
f <- function() { c.zz <- function(...) "cc"; Reduce(c, list(structure(1, class = "zz"), 2)) }; print(unclass(f())); g <- function() { c.zz <- function(...) "cc"; mapply(c, list(structure(1, class = "zz")), 2) }; print(unclass(g()))
#-- callback-12
f <- function() { Ops.zz <- function(e1, e2) TRUE; Filter(function(u) u == 2, list(structure(1, class = "zz"))) }; print(length(f()))
#-- callback-13
f <- function() { as.character.zz <- function(x, ...) "ch"; sapply(list(structure(1, class = "zz")), as.character) }; print(f()); as.character.zz <- function(x, ...) "gch"; print(f())
#-- callback-14
f <- function() { unique.zz <- function(x, ...) "un"; lapply(list(structure(1, class = "zz")), unique) }; print(unclass(f()[[1]])); unique.zz <- function(x, ...) "gun"; print(f())
#-- callback-15
f <- function() { length.zz <- function(x) 42L; g <- function(l) sapply(l, function(u) length(u)); g(list(structure(1, class = "zz"))) }; print(f()); h <- function() { length.zz <- function(x) 42L; tapply(1:2, c(1, 1), length) }; print(h())
#-- callback-16
f <- function() { sum.zz <- function(..., na.rm) "sm"; sapply(list(structure(1, class = "zz")), sum) }; print(f()); Math.zz <- function(x, ...) "mt"; print(sapply(list(structure(1, class = "zz")), sqrt)); g <- function() { Math.yy <- function(x, ...) "mt"; sapply(list(structure(4, class = "yy")), sqrt) }; print(g())
#-- callback-17
f <- function() { rev.zz <- function(x) "rv"; r <- sapply(list(structure(1:2, class = "zz")), rev); r }; print(unclass(f())); f2 <- function() { names.zz <- function(x) "nm"; lapply(list(structure(1:2, class = "zz")), names) }; print(f2())
#-- callback-18
f <- function() { summary.zz <- function(object, ...) "s"; sapply(list(structure(1, class = "zz")), summary) }; print(class(f())); summary.zz <- function(object, ...) "gs"; print(f())
#-- callback-19
f <- function() { length.zz <- function(x) 42L; e <- list2env(list(a = structure(1, class = "zz"))); c(eapply(e, length)$a, rapply(list(structure(1, class = "zz")), length), Map(length, list(structure(1, class = "zz")))[[1]], apply(matrix(1:2, 1), 1, length)) }; print(f())
#-- callback-20
f <- function() { length.zz <- function(x) 42L; k <- length; sapply(list(structure(1, class = "zz")), k) }; print(f()); f <- function() { length.zz <- function(x) 42L; sapply(list(structure(1, class = "zz")), "length") }; print(f())
