# Rill corpus: lists, replacing in NULL and in a list by [[<-, $<- and [<-.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- null-double-bracket
x <- NULL; x[[1]] <- 5; x; x <- c(); x[["a"]] <- "b"; x; is.list(x)
#-- null-double-bracket-gap
x <- NULL; x[[3L]] <- 5; x; names(x); x <- NULL; x[[1.9]] <- TRUE; typeof(x); length(x)
#-- null-double-bracket-vector
x <- NULL; x[[1]] <- 1:3; x[["b"]] <- c(k = 2); x; x[[1]] <- numeric(0); x
#-- null-double-bracket-list
x <- NULL; x[["a"]] <- list(1, "b"); x; x[["a"]][["c"]] <- 2; str(x)
#-- null-double-bracket-null
x <- NULL; x[[1]] <- NULL; x; x[["a"]] <- NULL; x; x[[0]] <- NULL; x$a <- NULL; x
#-- null-dollar
x <- NULL; x$a <- 5; x$b <- 1:2; x$`c d` <- "z"; x; x <- NULL; x$a <- character(0); x
#-- null-loop-positions
r <- NULL; for (i in 1:3) r[[i]] <- i^2; r; unlist(r); r <- c(); for (i in 3:1) r[[i]] <- seq_len(i); r
#-- null-loop-names
r <- NULL; for (n in c("a", "b")) r[[n]] <- nchar(n); str(r); r[["a"]] <- r[["a"]] + 1; r$a; is.null(r[["z"]])
#-- null-loop-append
r <- c(); for (i in 1:3) r[[length(r) + 1]] <- i; length(r); is.list(r); sapply(r, function(v) v * 2)
#-- null-loop-in-function
f <- function(n) { out <- NULL; for (i in seq_len(n)) out[[paste0("k", i)]] <- i; out }; f(2)
r <- NULL; g <- function() r[["k"]] <<- 5; g(); r
#-- null-nested
x <- NULL; x[["a"]][["b"]] <- 2; x; x <- NULL; x[[1]][[2]] <- 2; x; x <- NULL; x[["a"]][2] <- 2; x
#-- null-bracket-list
x <- NULL; x[c(1, 3)] <- list("a"); x; x <- NULL; x["a"] <- list(1:3); x; x <- NULL; x[1] <- list(); x; x[] <- list(1); x
#-- null-bracket-then-list
x <- NULL; x[[1]] <- 1; x[2] <- 2; x[["c"]] <- 3; x$d <- 4; x
#-- null-function-form
`[[<-`(NULL, 1, 5); `[[<-`(NULL, "a", value = 5); `$<-`(NULL, "a", 5)
#-- null-zero-index
x <- NULL; x[[0]] <- 1:2
#-- null-negative-index
f <- function() { x <- NULL; x[[-1]] <- numeric(0) }; f()
#-- null-na-index
x <- NULL; x[[NA]] <- 1
#-- null-empty-index
x <- NULL; x[[integer(0)]] <- 1
#-- list-double-bracket
x <- list(a = 1, 2); x[["a"]] <- 1:2; x[[4]] <- "d"; x; x[[-1]] <- 0
#-- list-double-bracket-forms
x <- list(1, 2); x[[-1]] <- "second"; x[[TRUE]] <- "first"; x[[""]] <- 3; x; names(x)
#-- list-double-bracket-null
x <- list(a = 1, b = 2, c = 3); x[[2]] <- NULL; x; x[["z"]] <- NULL; x[[9]] <- NULL; x[["a"]] <- NULL; x$c <- NULL; x
#-- list-dollar
x <- list(abc = 1, a = 2, a = 3); x$a <- 9; x$ab <- 0; y <- x; y$abc <- NULL; x; names(y)
#-- list-dollar-empty-name
x <- list(1); x$"" <- 2
#-- list-bracket
x <- list(1, 2, 3); x[1:2] <- c("u", "v"); x[5] <- list(1:2); x; x[NA] <- 0; x["k"] <- list(NULL); length(x)
#-- list-bracket-recycled
x <- list(1, 2, 3); x[1:2] <- 1:3; x[] <- list("a", "b", "c"); x
#-- list-bracket-null
x <- list(1, 2); x[4] <- NULL; x; x <- list(a = 1, b = 2, c = 3); x[c("a", "z", "c")] <- NULL; x; x[] <- NULL; x
#-- list-bracket-empty-value
x <- list(1, 2, 3); x[0] <- list(); length(x); x[1] <- numeric(0)
