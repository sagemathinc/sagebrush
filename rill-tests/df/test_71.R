# Rill corpus: a data frame with a list column, d$v <- x of a list (R 4.5.3).  Each case runs in a fresh R session; its
# recorded output is test_71.out.json (run.py --regen).
#-- list-column-loop
x <- NULL; for (i in 1:3) x[[i]] <- i^2; d <- data.frame(k = 1:3); d$v <- x; d; str(d); d$v; names(d); dim(d); d$v > 2; sum(unlist(d$v)); mean(d$k)
#-- list-column-shown
d <- data.frame(k = 1:4); d[["v"]] <- list(1/3, 2:3, "a", NULL); d; str(d); d[["v"]][[2]]
#-- list-column-assign
d <- data.frame(k = 1:3); d$v <- list(1, 2, 3); d$w <- list(5); d$k <- 4:6; d$v[[1]] <- "z"; d$k[2] <- 9L; d; d$v <- NULL; d; d$w <- NULL; d[2, ]
#-- list-column-rows
d <- data.frame(k = 1:3, s = c("a", "b", "c")); d$v <- list(1, 2:3, "q"); d[2, ]; d[d$k > 1, ]; d[, "v"]; d[, c("k", "v")]; d["k"]; d[2, "v"]; head(d, 2); tail(d, 1); d[order(-d$k), ]; d[d$k > 5, ]
#-- list-column-copies
d <- data.frame(k = 1:2); e <- d; f <- function(z) { z$v <- list(1, 2); z }; f(d); d; e$v <- list("a", "b"); e$v[1] <- 7; e; d
