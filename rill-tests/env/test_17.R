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
#-- again-n1-l
attach(list(b=NULL,b=NULL),name="u"); e <- as.environment("u"); delayedAssign("a",{rm("b",envir=e); 0},assign.env=e); length(as.list(e, sorted = TRUE))
#-- again-n1-e
attach(list(b=NULL,b=NULL),name="u"); e <- as.environment("u"); delayedAssign("a",{rm("b",envir=e); 0},assign.env=e); length(eapply(e, identity))
#-- again-n2-l
e <- new.env(); delayedAssign("a",{rm("a",envir=e); e$B <- 9; 0},assign.env=e); as.list(e, sorted = TRUE)$a
#-- again-n2-e
e <- new.env(); delayedAssign("a",{rm("a",envir=e); e$B <- 9; 0},assign.env=e); eapply(e, identity)$a
#-- again-n3-l
e <- new.env(); delayedAssign("b",{delayedAssign("a",{e$a <- NULL; 2},assign.env=e); 0},assign.env=e); e$a <- NULL; as.list(e, sorted = TRUE)$a
#-- again-n3-e
e <- new.env(); delayedAssign("b",{delayedAssign("a",{e$a <- NULL; 2},assign.env=e); 0},assign.env=e); e$a <- NULL; eapply(e, identity)$a
#-- again-n3b-l
e <- new.env(); delayedAssign("b",{delayedAssign("a",stop("late"),assign.env=e); 0},assign.env=e); e$a <- 1; tryCatch(as.list(e, sorted = TRUE)$a,error=function(c) conditionMessage(c))
#-- again-n3b-e
e <- new.env(); delayedAssign("b",{delayedAssign("a",stop("late"),assign.env=e); 0},assign.env=e); e$a <- 1; tryCatch(eapply(e, identity)$a,error=function(c) conditionMessage(c))
#-- again-n4-l
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); as.list(e, sorted = TRUE)[[1]]; ls(e)
#-- again-n4-e
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); eapply(e, identity)[[1]]; ls(e)
#-- again-n4b-l
e <- new.env(); e$b <- 5; e$c <- 6; delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e, sorted = TRUE); str(r[order(names(r))]); ls(e)
#-- again-n4b-e
e <- new.env(); e$b <- 5; e$c <- 6; delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- eapply(e, identity); str(r[order(names(r))]); ls(e)
#-- again-n4c-l
e <- new.env(); delayedAssign("a",{rm("a",envir=e); e$a <- 7; 1},assign.env=e); as.list(e, sorted = TRUE); e$a
#-- again-n4c-e
e <- new.env(); delayedAssign("a",{rm("a",envir=e); e$a <- 7; 1},assign.env=e); eapply(e, identity); e$a
#-- again-n4d-l
e <- new.env(); e$b <- 5; delayedAssign("a",{rm("a",envir=e); e$a <- 7; 1},assign.env=e); r <- as.list(e, sorted = TRUE); str(r[order(names(r))])
#-- again-n4d-e
e <- new.env(); e$b <- 5; delayedAssign("a",{rm("a",envir=e); e$a <- 7; 1},assign.env=e); r <- eapply(e, identity); str(r[order(names(r))])
#-- again-n4e-l
delayedAssign("a",{rm("a",envir=.GlobalEnv); 1}); e <- .GlobalEnv; as.list(e, sorted = TRUE)$a
#-- again-n4e-e
delayedAssign("a",{rm("a",envir=.GlobalEnv); 1}); e <- .GlobalEnv; eapply(e, identity)$a
#-- again-n5-l
e <- new.env(); i <- 0; z <- list(factor("x")); length.factor <- function(x){i <<- 1; 1L}; delayedAssign("a",length(z[[1]]),assign.env=e); delayedAssign("b",i,assign.env=e); as.list(e, sorted = TRUE)$b; i
#-- again-n5-e
e <- new.env(); i <- 0; z <- list(factor("x")); length.factor <- function(x){i <<- 1; 1L}; delayedAssign("a",length(z[[1]]),assign.env=e); delayedAssign("b",i,assign.env=e); eapply(e, identity)$b; i
#-- again-n5b-l
e <- new.env(); i <- 0; mean.numeric <- function(x){i <<- 1; 1L}; delayedAssign("a",mean(1),assign.env=e); delayedAssign("b",i,assign.env=e); as.list(e, sorted = TRUE)$b; i
#-- again-n5b-e
e <- new.env(); i <- 0; mean.numeric <- function(x){i <<- 1; 1L}; delayedAssign("a",mean(1),assign.env=e); delayedAssign("b",i,assign.env=e); eapply(e, identity)$b; i
#-- again-n5c-l
e <- new.env(); i <- 0; length.data.frame <- function(x){i <<- 1; 1L}; delayedAssign("a",length(data.frame(q=1)),assign.env=e); delayedAssign("b",i,assign.env=e); as.list(e, sorted = TRUE)$b
#-- again-n5c-e
e <- new.env(); i <- 0; length.data.frame <- function(x){i <<- 1; 1L}; delayedAssign("a",length(data.frame(q=1)),assign.env=e); delayedAssign("b",i,assign.env=e); eapply(e, identity)$b
#-- again-n5d-l
e <- new.env(); i <- 0; f <- function() { mean.numeric <- function(x){i <<- 1; 1L}; delayedAssign("a",mean(1),assign.env=e) }; f(); delayedAssign("b",i,assign.env=e); as.list(e, sorted = TRUE)$b; i
#-- again-n5d-e
e <- new.env(); i <- 0; f <- function() { mean.numeric <- function(x){i <<- 1; 1L}; delayedAssign("a",mean(1),assign.env=e) }; f(); delayedAssign("b",i,assign.env=e); eapply(e, identity)$b; i
#-- again-n5e-l
e <- new.env(); i <- 0; attach(list(mean.numeric = function(x){i <<- 1; 1L})); delayedAssign("a",mean(1),assign.env=e); delayedAssign("b",i,assign.env=e); as.list(e, sorted = TRUE)$b; i
#-- again-n5e-e
e <- new.env(); i <- 0; attach(list(mean.numeric = function(x){i <<- 1; 1L})); delayedAssign("a",mean(1),assign.env=e); delayedAssign("b",i,assign.env=e); eapply(e, identity)$b; i
#-- again-n6-l
e <- new.env(); length.foo <- length; z <- list(structure(1,class="foo")); delayedAssign("b",length(z[[1]]),assign.env=e); delayedAssign("a",1+1,assign.env=e); tryCatch(as.list(e, sorted = TRUE)$b,error=function(c) "error")
#-- again-n6-e
e <- new.env(); length.foo <- length; z <- list(structure(1,class="foo")); delayedAssign("b",length(z[[1]]),assign.env=e); delayedAssign("a",1+1,assign.env=e); tryCatch(eapply(e, identity)$b,error=function(c) "error")
#-- again-n7-l
e <- new.env(); i <- 0; delayedAssign("length.foo",{i <- 1; NULL}); z <- list(structure(1,class="foo")); delayedAssign("b",length(z[[1]]),assign.env=e); delayedAssign("a",i,assign.env=e); as.list(e, sorted = TRUE)$a
#-- again-n7-e
e <- new.env(); i <- 0; delayedAssign("length.foo",{i <- 1; NULL}); z <- list(structure(1,class="foo")); delayedAssign("b",length(z[[1]]),assign.env=e); delayedAssign("a",i,assign.env=e); eapply(e, identity)$a
#-- again-n8-l
e <- new.env(); my.list <- function(x) x; print.foo <- function(x) 1; max.n <- 3; delayedAssign("b",max.n + 1,assign.env=e); delayedAssign("a",list(1),assign.env=e); as.list(e, sorted = TRUE)$b
#-- again-n8-e
e <- new.env(); my.list <- function(x) x; print.foo <- function(x) 1; max.n <- 3; delayedAssign("b",max.n + 1,assign.env=e); delayedAssign("a",list(1),assign.env=e); eapply(e, identity)$b
#-- again-n9-l
e <- new.env(); mean.foo <- function(x, ...) 1; delayedAssign("b",mean(c(1,3)),assign.env=e); delayedAssign("a",sum(1:3),assign.env=e); as.list(e, sorted = TRUE)$b
#-- again-n9-e
e <- new.env(); mean.foo <- function(x, ...) 1; delayedAssign("b",mean(c(1,3)),assign.env=e); delayedAssign("a",sum(1:3),assign.env=e); eapply(e, identity)$b
#-- again-n10-l
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("a",{4},assign.env=e); r <- as.list(e, sorted = TRUE); r$b; r$a; length(r)
#-- again-n10-e
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("a",{4},assign.env=e); r <- eapply(e, identity); r$b; r$a; length(r)
#-- again-n11-l
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("b",{4},assign.env=e); r <- as.list(e, sorted = TRUE); r$b; length(r)
#-- again-n11-e
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("b",{4},assign.env=e); r <- eapply(e, identity); r$b; length(r)
#-- again-n12-l
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("b",{rm("b", envir = e); 4},assign.env=e); r <- as.list(e, sorted = TRUE); r$b; length(r)
#-- again-n12-e
attach(list(b=1,b=2,c=3),name="u"); e <- as.environment("u"); delayedAssign("b",{rm("b", envir = e); 4},assign.env=e); r <- eapply(e, identity); r$b; length(r)
#-- again-n13-l
e <- new.env(); e$.h <- 1; delayedAssign("a",{rm(".h",envir=e); 0},assign.env=e); e$c <- 2; r <- as.list(e, sorted = TRUE); str(r[order(names(r))])
#-- again-n13-e
e <- new.env(); e$.h <- 1; delayedAssign("a",{rm(".h",envir=e); 0},assign.env=e); e$c <- 2; r <- eapply(e, identity); str(r[order(names(r))])
#-- again-n14-l
e <- new.env(); e$c <- 2; delayedAssign("a",{e$a; 0},assign.env=e); tryCatch(as.list(e, sorted = TRUE)$a, error = function(c) "recursive")
#-- again-n14-e
e <- new.env(); e$c <- 2; delayedAssign("a",{e$a; 0},assign.env=e); tryCatch(eapply(e, identity)$a, error = function(c) "recursive")
#-- itself-a
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e, sorted = TRUE); str(r); names(r); length(r); is.null(names(r))
#-- itself-b
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- eapply(e, identity); str(r); names(r); length(r)
#-- itself-c
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e); str(r); names(r); length(r)
#-- itself-d
e <- new.env(); e$.h <- 3; delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e); str(r); names(r)
#-- itself-e
e <- new.env(); delayedAssign(".a",{rm(".a",envir=e); 1},assign.env=e); r <- as.list(e, all.names = TRUE, sorted = TRUE); str(r); names(r)
#-- itself-f
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- eapply(e, identity, USE.NAMES = FALSE); str(r); names(r)
#-- itself-g
e <- new.env(); e$b <- 2; delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- eapply(e, identity, USE.NAMES = FALSE); sum(unlist(r)); length(r)
#-- itself-h
attach(list(z = 1), name = "u"); e <- as.environment("u"); rm("z", envir = e); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e); str(r); names(r)
#-- itself-i
e <- new.env(hash = FALSE); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e); str(r); names(r)
#-- itself-j
e <- new.env(hash = FALSE); e$b <- 2; delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- as.list(e); str(r); names(r)
#-- itself-k
e <- new.env(); delayedAssign("a",{rm("a",envir=e); 1},assign.env=e); r <- eapply(e, identity); identical(names(r), ""); is.na(names(r))
#-- makes-another-no-hash
e <- new.env(hash = FALSE); e$b <- 1; delayedAssign("a", {e$c <- 2; 0}, assign.env = e); r <- as.list(e, sorted = TRUE)
#-- makes-hidden-no-hash
e <- new.env(hash = FALSE); e$b <- 1; delayedAssign("a", {e$.c <- 2; 0}, assign.env = e); str(as.list(e, sorted = TRUE))
#-- makes-local
f <- function(x, y) {r <- as.list(environment(), sorted = TRUE); str(r)}; f({z <- 1; z}, 2)
#-- attached-promises
attach(data.frame(x=1:3)); d <- as.environment(2); e <- new.env(); delayedAssign("a", sum(x), eval.env=d, assign.env=e); delayedAssign("b", mean(x), eval.env=d, assign.env=e); r <- as.list(e, sorted=TRUE); c(r$a, r$b)
#-- attached-promises-eapply
attach(data.frame(x=1:3)); d <- as.environment(2); e <- new.env(); delayedAssign("a", sum(x), eval.env=d, assign.env=e); delayedAssign("b", mean(x), eval.env=d, assign.env=e); r <- eapply(e, identity); c(r$a, r$b)
#-- attached-promises-method
length.integer <- function(x) 9L; attach(data.frame(x=1:3)); d <- as.environment(2); e <- new.env(); delayedAssign("a", sum(x), eval.env=d, assign.env=e); delayedAssign("b", mean(x), eval.env=d, assign.env=e); as.list(e, sorted=TRUE)$a
#-- attached-list-method
attach(list(x=1:3, mean.integer=function(x, ...) 42)); d <- as.environment(2); e <- new.env(); delayedAssign("a", sum(x), eval.env=d, assign.env=e); delayedAssign("b", mean(x), eval.env=d, assign.env=e); tryCatch(as.list(e, sorted=TRUE)$b, error=function(e) "err")
#-- method-no-call
mean.numeric <- function(x, ...) 42; x <- 5; y <- 7; e <- new.env(); delayedAssign("a", x, assign.env=e); delayedAssign("b", y, assign.env=e); as.list(e, sorted=TRUE)$a
#-- method-dataset
length.factor <- function(x) 99L; e <- new.env(); delayedAssign("a", length(iris$Species), assign.env=e); delayedAssign("b", 1+1, assign.env=e); as.list(e, sorted=TRUE)$a
#-- dataset-no-method
e <- new.env(); delayedAssign("a", length(iris$Species), assign.env=e); delayedAssign("b", 1+1, assign.env=e); as.list(e, sorted=TRUE)$a
#-- replaces-itself-no-hash
e <- new.env(hash=FALSE); delayedAssign("a", {rm("a", envir=e); e$b <- 2; 3}, assign.env=e); names(as.list(e, sorted=TRUE))
#-- made-again-no-hash
e <- new.env(hash=FALSE); delayedAssign("a", {rm("a", envir=e); e$a <- 2; 3}, assign.env=e); e$b <- 4; r <- as.list(e, sorted=TRUE); c(r$a, r$b)
#-- made-again-no-hash-eapply
e <- new.env(hash=FALSE); delayedAssign("a", {rm("a", envir=e); e$a <- 2; 3}, assign.env=e); e$b <- 4; r <- eapply(e, identity); c(r$a, r$b)
#-- made-again-alone
e <- new.env(hash=FALSE); delayedAssign("a", {rm("a", envir=e); e$a <- 2; 3}, assign.env=e); str(as.list(e))
