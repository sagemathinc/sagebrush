# Rill corpus: removing columns by name and by position, fractional subscripts. Each case runs in a fresh R session; its
# recorded output is test_83.out.json (run.py --regen).
#-- removed-1
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["n"] <- NULL
names(d)
#-- removed-2
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["n"]] <- NULL
names(d)
#-- removed-3
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d$n <- NULL
names(d)
#-- removed-4
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[, "n"] <- NULL
names(d)
#-- removed-5
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("y", "n")] <- NULL
names(d)
#-- removed-6
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("x", "n")] <- NULL
names(d)
#-- removed-7
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("n", "m")] <- NULL
names(d)
#-- removed-8
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("x", "y")] <- NULL
names(d)
#-- removed-9
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[integer(0)] <- NULL
names(d)
#-- removed-10
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["y"]] <- NULL
names(d)
#-- removed-11
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c(1, 3)] <- NULL
names(d)
#-- removed-12
e <- data.frame(x = 1:2)
e["n"] <- NULL
names(e)
attributes(e)
#-- removed-13
e <- data.frame(x = 1:2)
e[c("x", "n")] <- NULL
dim(e)
#-- removed-14
e <- data.frame(x = 1:2)
e[3.0, "x"] <- 1L
e
#-- removed-15
e <- data.frame(x = 1:2)
e[1.9, ] <- 1L
e
#-- removed-16
e <- data.frame(x = 1:2)
e[0.5, "x"] <- 0L
e
#-- removed-17
e <- data.frame(x = 1:2)
e[-1.5, "x"] <- 0L
e
#-- removed-18
e <- data.frame(x = 1:2)
e[[2.5]] <- 0L
names(e)
#-- removed-19
e <- data.frame(x = 1:2)
e[[1.5]] <- 0L
e
#-- removed-20
e <- data.frame(x = 1:2)
e[2.0, 2.0] <- 0L
e
