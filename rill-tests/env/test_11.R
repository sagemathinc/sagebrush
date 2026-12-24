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
#-- promises-global-order-shows
x <- 1; delayedAssign("b", x); delayedAssign("a", {x <- 2; x}); as.list(.GlobalEnv, sorted = TRUE)$b
#-- promises-global-eapply-order-shows
x <- 1; delayedAssign("b", x); delayedAssign("a", {x <- 2; x}); eapply(.GlobalEnv, identity)$b
#-- promises-global-quiet
x <- 1; delayedAssign("b", x + 1); delayedAssign("a", x); str(as.list(.GlobalEnv, sorted = TRUE))
#-- promises-through-another-order-shows
e <- new.env(); x <- 1; delayedAssign("y", {x <- 2; x}); delayedAssign("b", x, assign.env = e); delayedAssign("a", y, assign.env = e); as.list(e, sorted = TRUE)$b
#-- promises-through-another-quiet
e <- new.env(); x <- 1; delayedAssign("y", x + 1); delayedAssign("b", x, assign.env = e); delayedAssign("a", y, assign.env = e); str(as.list(e, sorted = TRUE))
#-- promises-constant-beside-call
e <- new.env(); delayedAssign("b", abs(-1), assign.env = e); delayedAssign("a", 2, assign.env = e); unlist(as.list(e, sorted = TRUE))
#-- promises-error-beside-constant
e <- new.env(); delayedAssign("b", stop("b"), assign.env = e); delayedAssign("a", 2, assign.env = e); tryCatch(as.list(e, sorted = TRUE), error = conditionMessage)
#-- promises-two-errors
e <- new.env(); delayedAssign("b", abs("b"), assign.env = e); delayedAssign("a", -"a", assign.env = e); tryCatch(as.list(e, sorted = TRUE), error = conditionMessage)
#-- promises-own-function
e <- new.env(); abs <- function(x) { cat("abs\n"); x }; delayedAssign("b", abs(1), assign.env = e); delayedAssign("a", 1 + 1, assign.env = e); str(as.list(e, sorted = TRUE))
#-- attached-repeated-25-removed
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:23) assign(paste0("c", i), i, envir = e); rm(c1, envir = e); c(as.list(e, sorted = TRUE)$a, eapply(e, identity)$a)
#-- attached-repeated-25-removed-copy
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:23) assign(paste0("c", i), i, envir = e); rm(c1, envir = e); attach(e, name = "copy", warn.conflicts = FALSE); get("a", "copy")
#-- attached-repeated-24-removed
e <- attach(list(a = 1, a = 2, b = 3)); for (i in 1:22) assign(paste0("c", i), i, envir = e); rm(c1, envir = e); as.list(e, sorted = TRUE)$a
#-- promises-nested-listing
p <- new.env(); delayedAssign("x", 1 + 1, assign.env = p); delayedAssign("y", 2 + 2, assign.env = p); delayedAssign("data", as.list(p, sorted = TRUE)); e <- new.env(); delayedAssign("a", .GlobalEnv$data$x, assign.env = e); delayedAssign("b", 1 + 2, assign.env = e); as.list(e, sorted = TRUE)$a
#-- promises-nested-listing-by-name
p <- new.env(); delayedAssign("x", 1 + 1, assign.env = p); delayedAssign("y", 2 + 2, assign.env = p); delayedAssign("data", as.list(p, sorted = TRUE)); e <- new.env(); delayedAssign("a", data$x, assign.env = e); delayedAssign("b", 1 + 2, assign.env = e); str(as.list(e, sorted = TRUE)); as.integer("q")
#-- promises-nested-listing-warns
p <- new.env(); delayedAssign("x", as.integer("u"), assign.env = p); delayedAssign("y", 2 + 2, assign.env = p); delayedAssign("data", as.list(p, sorted = TRUE)); e <- new.env(); delayedAssign("a", .GlobalEnv$data$y, assign.env = e); delayedAssign("b", 1 + 2, assign.env = e); as.list(e, sorted = TRUE)$a
#-- promises-through-environment-order-shows
e <- new.env(); p <- new.env(); x <- 1; delayedAssign("y", {x <- 2; x}, assign.env = p); delayedAssign("b", x, assign.env = e); delayedAssign("a", p$y, assign.env = e); as.list(e, sorted = TRUE)$b
#-- promises-through-environments
e <- new.env(); p <- new.env(); q <- new.env(); p$q <- q; p$self <- p; delayedAssign("y", 2 + 3, assign.env = q); delayedAssign("b", 1 + 1, assign.env = e); delayedAssign("a", p$self$q$y, assign.env = e); str(as.list(e, sorted = TRUE))
