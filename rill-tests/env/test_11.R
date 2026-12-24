# Rill corpus: environments listed with their values: the order promises are forced in, and names an attached list repeats.
#-- promises-order-shows
e <- new.env(); x <- 1; delayedAssign("b", x, assign.env = e); delayedAssign("a", {x <- 2; x}, assign.env = e); unlist(as.list(e, sorted = TRUE))
#-- promises-order-writes
e <- new.env(); delayedAssign("b", {cat("b"); 1}, assign.env = e); delayedAssign("a", {cat("a"); 2}, assign.env = e); str(as.list(e, sorted = TRUE))
#-- promises-quiet
e <- new.env(); delayedAssign("b", 1 + 1, assign.env = e); delayedAssign("a", c(3, 4), assign.env = e); str(as.list(e, sorted = TRUE))
#-- promises-one
e <- new.env(); delayedAssign("b", {cat("b"); 1}, assign.env = e); assign("a", 1, envir = e); str(as.list(e, sorted = TRUE)); str(as.list(e, sorted = TRUE))
#-- promises-unhashed
e <- new.env(hash = FALSE); delayedAssign("b", {cat("b"); 1}, assign.env = e); delayedAssign("a", {cat("a"); 2}, assign.env = e); str(as.list(e, sorted = TRUE))
#-- promises-function
f <- function(x, y) str(as.list(environment(), sorted = TRUE)); f({cat("x"); 1}, {cat("y"); 2})
#-- attached-repeated-24
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:22) assign(paste0("c", i), i, envir = e); attach(e, name = "copy", warn.conflicts = FALSE); get("a", "copy"); c(as.list(e, sorted = TRUE)$a, eapply(e, identity)$a)
#-- attached-repeated-25
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:23) assign(paste0("c", i), i, envir = e); as.list(e, sorted = TRUE)$a
#-- attached-repeated-25-copy
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:23) assign(paste0("c", i), i, envir = e); attach(e, name = "copy", warn.conflicts = FALSE); get("a", "copy")
