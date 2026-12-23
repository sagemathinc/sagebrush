# Rill corpus: lists, A3 (element assignment by several subscripts, `[[<-` on a data frame, NA names, and what a
# zero-length value leaves).  Each case runs in a fresh R session; its recorded output is test_52.out.json (run.py --regen).
#-- list-assign-several
l <- list(a = list(b = 1, c = list(5, 6))); l[[c(1, 2, 2)]] <- 0; l[[c("a", "c", "z")]] <- 1; l[[c(1, 2, 5)]] <- "e"; l[[c("a", "b")]] <- 1:2; l[[c("a", "new")]] <- list(1); str(l)
#-- list-assign-several-null
l <- list(a = list(b = 1, 2)); l[[c("a", "b")]] <- NULL; str(l); l[[c("a", "b")]] <- NULL; l[[c(1, 9)]] <- NULL; l[[c(1, 1)]] <- NULL; str(l)
#-- list-assign-several-vector
l <- list(a = 1:3, 2); l[[c(1, 2)]] <- 9; l[[c("a", "k")]] <- 4; str(l); l[[c(1, 6)]] <- "x"; str(l)
#-- list-assign-several-numbers
l <- list(list(1, 2), 3); l[[c(1, -1)]] <- 0; l[[c(TRUE, TRUE)]] <- 8; str(l); l[[c(-1, 1)]] <- "s"; str(l)
#-- list-assign-several-copies
m <- list(a = list(b = 1)); k <- m; f <- function(x) { x[[c("a", "b")]] <- 9; x }; k[[c("a", "b")]] <- 2; str(f(m)); str(m); str(k)
#-- list-assign-several-zero
l <- list(list(1, 2), 3); l[[c(1, 0)]] <- 1
#-- list-assign-several-vector-too-long
l <- list(a = 1:3); l[[c(1, 2)]] <- 1:2
#-- list-assign-na-name-kept
a <- setNames(list(1, 2), c("", NA)); b <- a; b[["NA"]] <- 3; b$`NA` <- 4; str(b); b[["NA"]] <- NULL; str(b); a[["NA"]] <- NULL; str(a)
#-- list-subassign-empty-into-empty
a <- list(); a[c(3, 8)] <- list(); str(a); a[c(FALSE, FALSE)] <- list(); str(a); a["x"] <- list(); str(a); a[c(FALSE, FALSE)] <- integer(0); str(a)
#-- data-frame-assign-name
d <- data.frame(a = 1:4, b = letters[1:4]); d[["z"]] <- 5:8; d[["a"]] <- 1.5; str(d); d[["b"]] <- NULL; d[["none"]] <- NULL; d[["z"]] <- c("p", "q"); d[["f"]] <- factor(c("u", "v", "u", "v")); d; e <- d; e[["a"]] <- NULL; names(d)
#-- data-frame-assign-number
d <- data.frame(a = 1:4, b = letters[1:4]); d[[2]] <- 4:1; d[[3]] <- 0L; d[[TRUE]] <- 7; d; d[[1]] <- NULL; d[[9]] <- NULL; str(d)
#-- data-frame-assign-element
d <- data.frame(a = 1:4, g = c("x", "y", "x", "y")); d[["a"]][2] <- 9L; d[["a"]][d$g == "x"] <- 0L; d[["g"]][[4]] <- "w"; d; for (k in names(d)) d[[k]] <- rev(d[[k]]); d
#-- data-frame-assign-in-list
l <- list(d = data.frame(a = 1:2)); l$d[["b"]] <- 3:4; l[["d"]]$a[1] <- 0L; l[["d"]][["c"]][2] <- 8; str(l)
#-- data-frame-assign-duplicate-name
d <- data.frame(a = 1:2, a = 3:4, ab = 5:6, check.names = FALSE); d[["a"]] <- 0L; d; d[["a"]] <- NULL; d; d <- data.frame(ab = 1:2); d[["a"]] <- 3:4; d
