# Rill corpus: a vector whose names are all "" as a data frame's column, in expand.grid() and prettyNum().  Recorded on R 4.5.3.
#-- empty-names-data-frame
u <- unlist(list(1, a = 2)[1]); data.frame(v = u); data.frame(k = u, v = 2); b <- 2; names(b) <- "b"; data.frame(k = u, v = b); data.frame(k = b, v = u)
w <- c(1, 2); names(w) <- c("", "b"); data.frame(v = w); row.names(data.frame(k = 1:2, v = w)); names(w) <- c("", ""); data.frame(v = w)
row.names(data.frame(v = u)); rbind(data.frame(v = u), data.frame(v = u)); s <- unlist(list("p", a = "q")[1]); data.frame(k = s, n = 1); data.frame(k = u, v = 1:2)
tryCatch({ names(b) <- NA; data.frame(v = b) }, error = function(e) conditionMessage(e))
#-- empty-names-expand-grid
u <- unlist(list(3, 5, a = 2)[1:2]); g <- expand.grid(a = u, b = 1:2); g; names(g$a); g$a; expand.grid(list(u)); expand.grid(unlist(list(1, a = 2)[1]), 1:2)
data.frame(z = g$a); g[g$a > 3, ]; s <- unlist(list("p", "q", a = "r")[1:2]); expand.grid(s, 1:2); expand.grid(k = s, stringsAsFactors = FALSE)$k
#-- names-pretty-num
u <- unlist(list(1, a = 2)[1]); prettyNum(u); v <- c(1234567, 2); names(v) <- c("a", ""); prettyNum(v, big.mark = ","); names(v) <- c("a", NA); prettyNum(v)
w <- 1234567L; names(w) <- "k"; prettyNum(w, big.mark = ","); names(prettyNum(c(1, 2)))
#-- identical-long
a <- as.list(1:200); b <- as.list(1:200); identical(a, b); b[[1]] <- 2L; identical(a, b); b <- a; b[[200]] <- 0L; identical(a, b); names(b) <- 1:200; identical(a, b)
q <- as.call(c(quote(f), a)); r <- as.call(c(quote(f), a)); identical(q, r); r[[2]] <- 9L; identical(q, r); r <- as.call(c(quote(g), a)); identical(q, r)
n <- list(a, list(a, 1)); m <- list(a, list(a, 1)); identical(n, m); m[[2]][[1]][[100]] <- "x"; identical(n, m); e <- as.expression(a); f <- as.expression(a); identical(e, f); f[[70]] <- 1; identical(e, f)
