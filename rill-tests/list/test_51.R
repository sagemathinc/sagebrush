# Rill corpus: lists, A3 (element assignment: `$<-`, `[[<-` and `[<-` on a list).
# Each case runs in a fresh R session; its recorded output is test_51.out.json (run.py --regen).
#-- list-dollar-assign
l <- list(a = 1); l$b <- 2; str(l); l$a <- "x"; l$c <- 1:3; l; l$c <- NULL; l$none <- NULL; str(l); names(l)
#-- list-dollar-assign-visible
l <- list(a = 1); (l$b <- 5); print(l$a <- 7); y <- (l$b <- NULL); y; l$z <- l$w <- 4; 7 -> l$c; l$d = 8; str(l)
#-- list-assign-names-created
l <- list(1, 2); l$b <- 3; str(l); names(l); l <- list(1, 2); l$b <- NULL; l[["b"]] <- NULL; names(l); l[["b"]] <- 0; names(l)
#-- list-assign-exact-name
l <- list(abc = 1); l$ab <- 2; str(l); l[["abcd"]] <- 3; l["a"] <- list(4); str(l)
#-- list-assign-duplicate-name
l <- list(a = 1, a = 2, b = 3); l$a <- 9; l[["a"]] <- 8; l["a"] <- 7; str(l); l$a <- NULL; str(l); l[["a"]] <- NULL; str(l)
#-- list-assign-empty-name
l <- list(1, a = 2); l[[""]] <- 5; l[[""]] <- 6; l[""] <- 7; str(l); l[[""]] <- NULL; l[""] <- NULL; length(l)
#-- list-dollar-assign-empty-name
l <- list(a = 1); l$"" <- 5
#-- list-assign-na-name
l <- list(a = 1); l[[NA_character_]] <- 5; is.na(names(l)); l[[NA_character_]] <- 6; l[["NA"]] <- 7; str(l); l$`NA` <- 8; l[NA_character_] <- 9; names(l); l[NA_character_] <- NULL; length(l)
#-- list-dollar-na-name
l <- setNames(list(1, 2), c("a", NA)); l$`NA`; l$N; l[["NA"]] <- NULL; str(l)
#-- list-assign-delete-last
l <- list(a = 1); l$a <- NULL; l; str(l); l <- list(1); l[[1]] <- NULL; l; l <- list(a = 1, 2); l[] <- NULL; str(l)
#-- list-assign-past-end
l <- list(1); l[[4]] <- 5; str(l); names(l); l <- list(a = 1); l[[3]] <- 5; l; l[[9]] <- NULL; length(l); l <- list(); l[[3]] <- "a"; str(l)
#-- list-assign-append-loop
l <- list(); for (i in 1:4) l[[length(l) + 1]] <- i^2; for (n in c("p", "q")) l[[n]] <- toupper(n); str(l)
#-- list-assign-one-number
l <- list(1, 2); l[[1.9]] <- "a"; l[[-1]] <- "b"; l[[TRUE]] <- "c"; str(l); l[[NaN]] <- NULL; l[[Inf]] <- NULL; l[[-2L]] <- NULL; str(l)
#-- list-assign-zero
l <- list(1, 2); l[[0]] <- 5
#-- list-assign-zero-in-function
f <- function(l) { l[[0L]] <- NULL; l }; f(list(1))
#-- list-assign-negative-more
l <- list(1, 2, 3); l[[-1]] <- 5
#-- list-assign-negative-less
l <- list(1); l[[-1L]] <- 5
#-- list-assign-na-more
l <- list(1, 2); l[[NA]] <- 5
#-- list-assign-na-less
l <- list(1); l[[NA_integer_]] <- NULL
#-- list-assign-no-subscript
l <- list(1, 2); l[[integer(0)]] <- 5
#-- list-assign-list-subscript
l <- list(1, 2); l[[list(1)]] <- 5
#-- list-assign-complex-subscript
l <- list(1, 2); l[1i] <- 5
#-- list-assign-value-types
l <- list(a = 1); l$f <- function(x) x + 1; l$d <- data.frame(x = 1:2); l$g <- factor("a"); l$l <- list(); l$n <- integer(0); l$e <- quote(a + b); l$m <- matrix(1:4, 2); l$s <- sum; str(l[c("d", "l", "n")]); l$g; l$m; l$e; l$f(2); l$s(1:3); names(l)
#-- list-assign-copies
a <- list(x = 1); b <- a; b$x <- 2; b$y <- 3; f <- function(l) { l$x <- 100; l[["z"]] <- 1; l[1] <- list(4); l }; r <- f(a); str(a); str(b); str(r); b <- a; a[["x"]] <- 9; str(b)
#-- list-assign-copies-nested
a <- list(x = list(y = 1)); b <- a$x; k <- list(a, a); a$x$y <- 2; str(b); k[[1]]$x$z <- 3; str(k); a$x <- a; str(a)
#-- list-assign-superassign
l <- list(a = 1); f <- function() { l$a <<- 5; l[["c"]] <<- 7; l["d"] <<- list(8); l$a <- 0; l }; str(f()); str(l)
#-- list-assign-nested
l <- list(a = list(b = 1)); l$a$b <- 5; l$a$c$d <- 6; l$a[2] <- 3; l[["a"]][["b"]] <- 1; l$v <- 1:3; l$v[2] <- 9L; l$v[[5]] <- 1.5; names(l)[2] <- "w"; names(l$w)[2] <- "k"; str(l)
#-- list-assign-nested-absent
l <- list(); l$p$q <- 1; l$r[["s"]] <- 1; l$t[[2]] <- 1:2; l[["u"]][["v"]][["w"]] <- "x"; l$n[2] <- 3; l$m["z"] <- 3; l$o[1] <- list(5); str(l)
#-- list-assign-nested-absent-null
l <- list(a = NULL, b = 2); l$c$d <- NULL; l$e[["f"]] <- NULL; l$g[1] <- NULL; l[["h"]][["i"]][["j"]] <- NULL; l$k[0] <- list(); str(l); l$a$x <- NULL; str(l)
#-- list-assign-nested-partial
l <- list(abc = 1:3); l$ab[2] <- 9L; str(l); l <- list(abc = 1:3); l[["ab"]][2] <- 9L; str(l)
#-- list-assign-nested-data-frame
l <- list(d = data.frame(x = 1:2)); l$d$y <- 3:4; l$d$x[2] <- 7L; str(l); d <- l$d; d$x[d$y == 3] <- 0L; d$z[2] <- "k"; d
#-- list-assign-nested-out-of-bounds
l <- list(1); l[[3]]$a <- 1
#-- list-assign-nested-atomic
f <- function(l) { l$a$b$c <- 1; l }; f(list(a = 1))
#-- list-assign-nested-atomic-element
x <- 1:3; x[[5]][2] <- 1
#-- list-assign-nested-environment
e <- list2env(list(a = list(b = 1))); e$a$b <- 2; e$a[["c"]] <- 3; e$n$k <- 4; e$v[2] <- 1; str(e$a); str(e$n); e$v
#-- list-subassign
l <- list(1, 2, 3); l[c(1, 3)] <- list("a", "b"); str(l); l[c(1, 3)] <- 9; l[2:5] <- c(x = "x", y = "y"); str(l); l[-1] <- list(NULL); str(l); l[] <- 1:5; str(l)
#-- list-subassign-names
l <- list(a = 1, b = 2); l["b"] <- list(3); l[c("c", "z", "z")] <- list(7, 8, 9); l[8] <- "end"; str(l); names(l)
#-- list-subassign-null
l <- list(1, 2, 3, 4, 5); l[c(1, 3, 3)] <- NULL; str(l); l[-1] <- NULL; str(l); l["x"] <- NULL; l[NA] <- NULL; l[0] <- NULL; str(l); l[4] <- NULL; str(l); l[c(FALSE, TRUE)] <- NULL; str(l)
#-- list-subassign-logical
l <- list(1, 2, 3); l[c(TRUE, FALSE)] <- "t"; l[c(FALSE, NA, TRUE)] <- 5; l[c(FALSE, FALSE, FALSE, FALSE, TRUE)] <- list(6); str(l); l[sapply(l, is.null)] <- NULL; str(l)
#-- list-subassign-classed-values
l <- list(a = 1); l["f"] <- factor(c("u", "v"))[2]; l["d"] <- as.Date("2020-01-02"); l["e"] <- data.frame(x = 1:2); str(l)
#-- list-subassign-recycle-warning
f <- function(l) { l[1:3] <- list(1, 2); l }; str(f(list()))
#-- list-subassign-empty-value
l <- list(1, 2); l[integer(0)] <- list(); l[c(FALSE, FALSE, FALSE)] <- integer(0); str(l); l[1] <- list()
#-- list-subassign-na
l <- list(1, 2, 3); l[NA_integer_] <- 5; str(l); l[c(1, NA)] <- list(1, 2)
#-- list-subassign-function
l <- list(1, 2); l[1] <- function(x) x
#-- list-subassign-mixed-signs
l <- list(1, 2, 3); l[c(-1, 2)] <- 4
#-- list-assign-by-name
l <- list(a = 1); str(`$<-`(l, "b", 5)); str(`[[<-`(l, "z", 3)); str(`[<-`(l, "z", value = list(3))); str(lapply(list(l), `[[<-`, "b", 5)); str(l)
#-- list-assign-simple-list-class
v <- R.version; v$major <- "9"; v[["nickname"]] <- NULL; v["zz"] <- list(3); class(v); names(v); v$major
#-- list-assign-order
i <- 0; g <- function() { i <<- i + 1; i }; l <- list(1, 2, 3); l[[g()]] <- g(); str(l); i
#-- list-assign-memo
memo <- list(); fib <- function(n) { k <- as.character(n); if (!is.null(memo[[k]])) return(memo[[k]]); v <- if (n < 2) n else fib(n - 1) + fib(n - 2); memo[[k]] <<- v; v }; fib(30); length(memo)
