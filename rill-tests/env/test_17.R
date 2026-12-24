# Listing an environment whose promises, once forced, change it, or reach a method of the program's.
#-- length-method-as-list
e <- new.env(); i <- 0; length.foo <- function(x){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", length(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- length-method-eapply
e <- new.env(); i <- 0; length.foo <- function(x){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", length(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); eapply(e, identity)$a
#-- rebinds-as-list
e <- new.env(); e$b <- 1; delayedAssign("a", {e$b <- 2; 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- rebinds-eapply
e <- new.env(); e$b <- 1; delayedAssign("a", {e$b <- 2; 0}, assign.env=e); eapply(e, identity)$b
#-- rebinds-element
e <- new.env(); e$b <- c(1, 2); delayedAssign("a", {e$b[2] <- 5; 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- rebinds-element-names
e <- new.env(); e$b <- c(1, 2); delayedAssign("a", {names(e$b) <- c("x", "y"); 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- rebinds-list-deep
e <- new.env(); e$b <- list(u=list(v=1)); delayedAssign("a", {e$b$u$v <- 5; 0}, assign.env=e); as.list(e, sorted=TRUE)$b$u$v
#-- rebinds-unsorted
e <- new.env(); e$b <- 1; delayedAssign("a", {e$b <- 2; 0}, assign.env=e); as.list(e)$b
#-- rebinds-assign
e <- new.env(); e$b <- 1; delayedAssign("a", {assign("b", 3, envir=e); 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- rebinds-super
b <- 1; e <- new.env(); delayedAssign("a", {b <<- 2; 0}); as.list(.GlobalEnv, sorted=TRUE)$b
#-- rebinds-by-function
e <- new.env(); e$b <- 1; f <- function(){e$b <- 2; 0}; delayedAssign("a", f(), assign.env=e); as.list(e, sorted=TRUE)$b
#-- makes-another
e <- new.env(); e$b <- 1; delayedAssign("a", {e$c <- 2; 0}, assign.env=e); names(as.list(e, sorted=TRUE))
#-- removes-another
e <- new.env(); e$b <- 1; delayedAssign("a", {rm("b", envir=e); 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- removes-and-makes
e <- new.env(); e$b <- 1; delayedAssign("a", {rm("b", envir=e); e$c <- 2; 0}, assign.env=e); names(as.list(e, sorted=TRUE))
#-- rebinds-hidden
e <- new.env(); e$.b <- 1; e$c <- 3; delayedAssign("a", {e$.b <- 2; 0}, assign.env=e); str(as.list(e, sorted=TRUE)); e$.b
#-- rebinds-hidden-all
e <- new.env(); e$.b <- 1; delayedAssign("a", {e$.b <- 2; 0}, assign.env=e); as.list(e, all.names=TRUE, sorted=TRUE)$.b
#-- rebinds-itself
e <- new.env(); e$b <- 1; delayedAssign("a", {e$a <- 7; 0}, assign.env=e); as.list(e, sorted=TRUE)$a; e$a
#-- changes-elsewhere
e <- new.env(); e$b <- 1; n <- 0; delayedAssign("a", {n <- n+1; cat("once\n"); n}, assign.env=e); str(as.list(e, sorted=TRUE)); str(as.list(e, sorted=TRUE)); n
#-- changes-inner-environment
e <- new.env(); e$b <- new.env(); delayedAssign("a", {e$b$x <- 2; 0}, assign.env=e); as.list(e, sorted=TRUE)$b$x
#-- rebinds-no-hash
e <- new.env(hash=FALSE); e$b <- 1; delayedAssign("a", {e$b <- 2; 0}, assign.env=e); as.list(e, sorted=TRUE)$b
#-- rebinds-no-hash-other
e <- new.env(hash=FALSE); delayedAssign("a", {e$b <- 2; 0}, assign.env=e); e$b <- 1; as.list(e, sorted=TRUE)$b; eapply(e, identity)$b
#-- rebinds-function
f <- function(x, y) {b <- 1; as.list(environment(), sorted=TRUE)}; str(f({b <- 9; 1}, 2))
#-- length-method-top
e <- new.env(); i <- 0; length.foo <- function(x){i <<- i+1; i}; z <- structure(1, class="foo"); delayedAssign("b", length(z), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- ops-method
e <- new.env(); i <- 0; "+.foo" <- function(e1, e2){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", z[[1]]+1, assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- ops-group
e <- new.env(); i <- 0; Ops.foo <- function(e1, e2){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", z[[1]]*1, assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- math-group
e <- new.env(); i <- 0; Math.foo <- function(x, ...){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", sqrt(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- summary-group
e <- new.env(); i <- 0; Summary.foo <- function(..., na.rm){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", max(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- dollar-method
e <- new.env(); i <- 0; "$.foo" <- function(x, name){i <<- i+1; i}; z <- list(structure(list(1), class="foo")); delayedAssign("b", z[[1]]$q, assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- subset-method
e <- new.env(); i <- 0; "[.foo" <- function(x, j){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", z[[1]][1], assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- subset2-method
e <- new.env(); i <- 0; "[[.foo" <- function(x, j){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", z[[1]][[1]], assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- mean-method
e <- new.env(); i <- 0; mean.foo <- function(x, ...){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", mean(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- c-method
e <- new.env(); i <- 0; c.foo <- function(...){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", c(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- names-method
e <- new.env(); i <- 0; names.foo <- function(x){i <<- i+1; "q"}; z <- list(structure(1, class="foo")); delayedAssign("b", names(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
#-- method-a-builtin
e <- new.env(); length.foo <- print; z <- list(structure(1, class="foo")); delayedAssign("b", length(z[[1]]), assign.env=e); delayedAssign("a", length(z[[1]]), assign.env=e); x <- as.list(e, sorted=TRUE)
#-- mget-rebinds
e <- new.env(); e$b <- 1; delayedAssign("a", {e$b <- 2; 0}, assign.env=e); str(mget(c("b", "a"), envir=e)); e2 <- new.env(); e2$b <- 1; delayedAssign("a", {e2$b <- 2; 0}, assign.env=e2); str(mget(c("a", "b"), envir=e2))
#-- plain-classed-values
e <- new.env(); z <- list(structure(1, class="foo")); delayedAssign("b", length(z[[1]]), assign.env=e); delayedAssign("a", length(z), assign.env=e); str(as.list(e, sorted=TRUE))
#-- method-not-reached
e <- new.env(); length.foo <- function(x) 9; z <- list(1, 2); delayedAssign("b", length(z), assign.env=e); delayedAssign("a", z[[1]]+1, assign.env=e); str(as.list(e, sorted=TRUE)); eapply(e, length)$a
#-- eapply-fun-own
e <- new.env(); e$b <- 1; delayedAssign("a", 2, assign.env=e); delayedAssign("d", 1+2, assign.env=e); n <- 0; r <- eapply(e, function(v){n <<- n+1; e$b <- 50; v*2}); str(r[order(names(r))]); n
#-- one-promise-ok
e <- new.env(); e$b <- 1; g <- function(x) x*2; delayedAssign("a", g(e$b), assign.env=e); str(as.list(e, sorted=TRUE))
#-- reads-only-global
b <- 1; delayedAssign("a", {cat("now\n"); b+1}); r <- as.list(.GlobalEnv, sorted=TRUE); str(r); str(mget(c("a", "b")))
#-- local-scratch
e <- new.env(); e$b <- 1; delayedAssign("a", local({b <- 4; b*2}), assign.env=e); str(as.list(e, sorted=TRUE))
#-- after-refused-still-works
e <- new.env(); delayedAssign("b", 1+1, assign.env=e); delayedAssign("a", 2+2, assign.env=e); str(as.list(e, sorted=TRUE)); length.foo <- function(x) 7; length(structure(1, class="foo")); warning("w")
#-- error-in-one
e <- new.env(); e$b <- 1; delayedAssign("a", {e$b <- 2; stop("no")}, assign.env=e); tryCatch(as.list(e, sorted=TRUE), error=function(c) conditionMessage(c)); e$b
#-- attached-rebinds
attach(list(b=1), name="u"); p <- as.environment("u"); delayedAssign("a", {assign("b", 2, pos="u"); 0}, assign.env=p); as.list(p, sorted=TRUE)$b
#-- rev-method
e <- new.env(); i <- 0; rev.foo <- function(x){i <<- i+1; i}; z <- list(structure(1, class="foo")); delayedAssign("b", rev(z[[1]]), assign.env=e); delayedAssign("a", i, assign.env=e); as.list(e, sorted=TRUE)$a
