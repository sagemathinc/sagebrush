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
#-- from-r-1
sapply(expression(length(structure(1,class="zz"))),eval); length.zz<-function(x) 5L; sapply(expression(length(structure(1,class="zz"))),eval)
#-- from-r-2
length.a <- function(x) NextMethod(); length.b <- function(x) 9L; attach(list(z=structure(1,class=c("a","b")))); evalq(sapply(list(z),length),as.environment(2))
#-- from-r-3
mean.default <- function(x,...) 91; f <- function(){mean.zz <- function(x,...) mean(unclass(x)); sapply(list(structure(1:3,class="zz")),mean)}; f()
#-- from-r-4
mean.zz <- function(x,...) 9; f <- function(){mean.zz <- function(x,...) 42; sapply(1:2,mean,x=structure(1,class="zz"))}; f()
#-- from-r-5
mean.zz <- function(x,...) 9; z<-structure(1,class="zz"); f <- function(){mean.zz <- function(x,...) 42; c(lapply(1:2,mean,x=z)[[1]],vapply(1:2,mean,1,x=z),do.call(mean,list(x=z)),mean(x=z),(mean)(z),sapply(list(z),mean))}; f()
#-- from-r-6
length.zz <- function(x) 9L; z<-structure(1,class="zz"); f <- function(){length.zz <- function(x) 42L; g<-function(...) length(...); c((length)(z),g(z),Map(length,list(z))[[1]],mapply(length,list(z)),Reduce(function(a,b) length(b),list(1,z)))}; f()
#-- from-r-7
mean.default <- function(x,...) 91; z<-structure(1:3,class="zz"); mean(z); sapply(list(z),mean); do.call(mean,list(z)); mean.zz<-function(x,...) NextMethod(); mean(z); sapply(list(z),mean); do.call(mean,list(z))
#-- from-r-8
length.default <- function(x) 91L; z<-structure(1:3,class="zz"); length(z); sapply(list(z),length); length.zz<-function(x) NextMethod(); length(z); sapply(list(z),length)
#-- from-r-9
median.default <- function(x,na.rm=FALSE,...) 91; z<-structure(1:3,class="zz"); median(z); sapply(list(z),median)
#-- from-r-10
rev.default <- function(x) 91; sort.default <- function(x,decreasing=FALSE,...) 92; unique.default <- function(x,...) 93; z<-structure(1:3,class="zz"); f<-function() c(sapply(list(z),rev),sapply(list(z),sort),sapply(list(z),unique)); rev(z); f()
#-- from-r-11
f <- function(){length.a <- function(x) NextMethod(); length.b <- function(x) 7L; z<-structure(1,class=c("a","b")); c(length(z),do.call(length,list(z)),sapply(list(z),length))}; f()
#-- from-r-12
length.b <- function(x) 9L; f <- function(){length.b <- function(x) 7L; z<-structure(1,class=c("a","b")); c(length(z),sapply(list(z),length))}; length.a <- function(x) NextMethod(); f()
#-- from-r-13
mean.a <- function(x,...) NextMethod(); mean.b <- function(x,...) 9; f <- function(){mean.b <- function(x,...) 7; z<-structure(1,class=c("a","b")); c(mean(z),sapply(list(z),mean),do.call(mean,list(z)))}; f()
#-- from-r-14
Ops.a <- function(e1,e2) 5; f <- function(){Ops.a <- function(e1,e2) 6; z<-structure(1,class="a"); c(z+1,sapply(list(z),"+",1),sapply(1,"+",z),Reduce("+",list(z,1)),outer(1,1,function(i,j) z+1))}; f()
#-- from-r-15
as.character.zz <- function(x,...) "g"; f <- function(){as.character.zz <- function(x,...) "l"; z<-structure(1,class="zz"); c(as.character(z),sapply(list(z),as.character),sapply(1,as.character,x=z))}; f()
#-- from-r-16
rep.zz <- function(x,...) 1; f <- function(){rep.zz <- function(x,...) 2; z<-structure(1,class="zz"); c(rep(z,2),sapply(list(z),rep,2),sapply(2,rep,x=z))}; f()
#-- from-r-17
print.zz <- function(x,...) cat("g\n"); f <- function(){print.zz <- function(x,...) cat("l\n"); z<-structure(1,class="zz"); invisible(lapply(1:2,print,x=z)); print(z)}; f()
#-- from-r-18
summary.zz <- function(object,...) 1; f <- function(){summary.zz <- function(object,...) 2; z<-structure(1,class="zz"); c(sapply(1,summary,object=z),summary(z),sapply(list(z),summary))}; f()
#-- from-r-19
attach(list(length.zz=function(x) 9L)); b<-as.environment(2); attach(list(a=1)); delayedAssign("length.zz",{rm(length.zz,envir=b); 0},assign.env=as.environment(2)); attach(list(z=structure(1,class="zz"))); evalq(length(z),as.environment(2))
#-- from-r-21
max.zz <- function(...,na.rm) 9; f <- function(){max.zz <- function(...,na.rm) 42; z<-structure(1,class="zz"); c(max(z),sapply(list(z),max),sapply(list(z),max,3),sapply(list(1),max,z))}; f()
#-- from-r-22
unlist.zz <- function(x,...) 9; "$.zz" <- function(x,name) 8; f <- function(){unlist.zz <- function(x,...) 42; "[[.zz"<-function(x,i) 4; z<-structure(list(a=1),class="zz"); c(unlist(z),sapply(list(z),unlist),sapply(list(z),"[[",1))}; f()
#-- from-r-23
mean.zz <- function(x,...) 9; f <- function(){mean.zz <- function(x,...) 42; z<-structure(1,class="zz"); mm<-mean; c(mm(z),sapply(1:2,function(i,...) mean(...),x=z),sapply(1,mm,x=z))}; f()
#-- from-r-24
length.zz <- function(x) 5L; sapply(expression(sapply(list(structure(1,class="zz")),length)),eval); sapply(expression(mean(structure(4,class="zz"))),eval)
#-- from-r-25
all.equal.default <- function(target,...) "mine"; format.zz<-function(x,...) "F"; z<-structure(1,class="zz"); sapply(list(z),all.equal,z); f<-function(){format.zz<-function(x,...) "L"; c(format(z),sapply(list(z),format),sapply(1,format,x=z))}; f()
#-- from-r-26
z<-structure(1:3,class="zz"); mean.default<-function(x,...) 91; mean.zz<-function(x,...) {cat("zz "); NextMethod()}; mean(z); do.call(mean,list(z))
#-- from-r-27
z<-structure(list(a=1,b=2),class="zz"); str.default<-function(object,...) cat("mine\n"); str(z); head.default<-function(x,...) "h"; head(z); quantile.default<-function(x,...) "q"; quantile(z)
#-- from-r-28
mean.zz <- function(x,...) 9; z<-structure(1,class="zz"); f <- function(){mean.zz <- function(x,...) 42; vapply(1:2,mean,1,x=z)}; f(); g<-function(){mean.zz <- function(x,...) 42; Map(mean,1,x=list(z))[[1]]}; g()
#-- from-r-29
length.default <- function(x) 91L; z<-structure(1:3,class="zz"); f<-function(){length.default <- function(x) 92L; c(length(z),sapply(list(z),length))}; f()
#-- from-r-30
as.vector.zz <- function(x,mode) 9; f <- function(){as.vector.zz <- function(x,mode) 42; z<-structure(1,class="zz"); as.vector(z)}; f(); cbind.zz <- function(...) 9; f <- function(){cbind.zz <- function(...) 42; rbind.zz<-function(...) 43; z<-structure(1,class="zz"); cbind(z,2)}; f()
#-- from-r-31
f <- function(){unlist.zz <- function(x,...) 42; z<-structure(list(a=1),class="zz"); is.list(z); unlist(list(b=2))}; f(); unlist.a <- function(x,...) NextMethod(); unlist.b <- function(x,...) 9; f <- function(){unlist.b <- function(x,...) 42; unlist(structure(list(1),class=c("a","b")))}; f()
#-- from-r-32
unlist.zz <- function(x,...) 9; attach(list(z=structure(list(1),class="zz"))); evalq(unlist(z),as.environment(2))
#-- from-r-33
with(list(unlist.zz=function(x,...) 3,z=structure(list(1),class="zz")),{is.function(unlist.zz)}); unlist.zz <- function(x,...) 9; with(list(z=structure(list(1),class="zz")),unlist(z))
#-- from-r-34
unlist.zz <- function(x,...) 9; z<-structure(list(1),class="zz"); f<-function(){unlist.zz <- function(x,...) 42; do.call(unlist,list(z))}; f()
