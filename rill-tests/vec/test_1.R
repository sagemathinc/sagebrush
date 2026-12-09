# Rill corpus: vectors and indexing. Seeded from the R feasibility spike (corpus.R, corpus2.R).
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- vec-1
1:10
#-- vec-2
1:30
#-- vec-3
seq(0, 1, by = 0.1)
#-- vec-4
seq(1, 10, length.out = 4)
#-- vec-5
seq_len(5); seq_along(c("a", "b", "c"))
#-- vec-6
rep(1:3, times = 2); rep(1:3, each = 2); rep(c("x", "y"), times = c(2, 3))
#-- vec-7
x <- c(5, 3, 8, 1)
sort(x); order(x); rev(x); sort(x, decreasing = TRUE)
#-- vec-8
x <- c(a = 1, b = 2, c = 3)
x
#-- vec-9
x <- c(a = 1, b = 2, c = 3)
x["b"]; names(x)
#-- vec-10
x <- 1:10
x[x > 5]
#-- vec-11
x <- c(4, 8, 15, 16, 23, 42)
x[-1]; x[c(1, 3)]; x[length(x)]
#-- vec-12
x <- 1:5
x[8] <- 10L
x
#-- vec-13
which(c(FALSE, TRUE, TRUE, FALSE))
#-- vec-14
x <- c(3, 9, 2, 9)
which.max(x); which.min(x); range(x)
#-- vec-15
cumsum(1:10); cumprod(1:6)
#-- vec-16
x <- 101:150
x
#-- vec-17
c(1, "a", TRUE)
#-- vec-18
c(1, TRUE, FALSE)
#-- vec-19
length(NULL); c()
#-- vec-20
1:3 + 1:6
#-- vec-21
x <- c(1, 2, 3)
y <- x
y[1] <- 100
x; y
#-- vec-22
diff(c(1, 4, 9, 16))
#-- vec-23
unique(c(3, 1, 3, 2, 1)); duplicated(c(3, 1, 3, 2, 1))
#-- vec-24
x <- c(2.5, 1.25, 10)
x / 3
#-- vec-25
seq(-1, 1, 0.5)
#-- vec-26
any(c(1, 5) > 4); all(c(1, 5) > 4)
#-- vec-27
5 %in% c(1, 5, 9); match(c("b", "z"), c("a", "b"))
#-- vec-28
head(letters); tail(LETTERS, 3)
#-- vec-29
month.name[1:3]
#-- vec-30
x <- 1:12
x[x %% 2 == 0]
#-- subassign-keeps-matrix
m <- matrix(1:4, 2); m[1] <- 9L; m
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); m[2] <- 0L; m
m <- matrix(1:6, 2); m[m > 3] <- 0L; m
m <- matrix(1:4, 2); m[1] <- "a"; m
m <- matrix(1:4, 2); m[[3]] <- 99L; m
m <- matrix(1:4, 2); m[-1] <- 0L; m
m <- matrix(1:4, 2); m[] <- 0L; m
m <- matrix(1:4, 2); m[6] <- 1L; m
#-- subassign-keeps-factor
f <- factor(c("a", "b", "a")); f[2] <- "a"; f
f <- factor(c("a", "b", "a")); f[c(1, 3)] <- c("b", NA); f
f <- factor(c("a", "b", "a")); f[5] <- "b"; f
f <- factor(c("a", "b"), levels = c("b", "a")); f[1] <- factor("b"); f; as.integer(f)
f <- factor(c("x", "y", "x"), ordered = TRUE); f[3] <- "y"; f
f <- factor(c("a", "b", "a")); f[[2]] <- "a"; f
f <- factor(c("a", "b", "a")); f[] <- "b"; f
#-- subassign-keeps-date
x <- as.Date(1:3); x[2] <- NA; x; class(x)
x <- as.Date(((1:10 * 53) %% 1000)); x[c(4, 9)] <- as.Date(NA); x
d <- as.Date(c(1, 2, 3)); d[2] <- "1971-01-01"; d
d <- as.Date(c(1, 2, 3)); d[2:3] <- c("1971-01-01", NA); d
d <- as.Date(c(1, 2, 3)); d[2] <- 100; d
d <- as.Date(c(1, 2, 3)); d[5] <- as.Date(10); d
d <- as.Date(c(a = 1, b = 2)); d["c"] <- as.Date(3); d
d <- as.Date(c(1, 2, 3)); d[[2]] <- as.Date(50); d
d <- as.Date(c(a = 1, b = 2)); d[["b"]] <- as.Date(30); d
x <- 1:3; x[2] <- as.Date(5); x; class(x)
#-- subassign-keeps-difftime
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[1] <- 10; dt
dt <- as.Date(c(5, 9)) - as.Date(c(1, 1)); dt[2] <- as.Date(3) - as.Date(1); dt
#-- subassign-factor-new-level-refused
f <- factor(c("a", "b", "a")); f[2] <- "z"; f
#-- subassign-date-bad-string-refused
d <- as.Date(c(1, 2, 3)); d[2] <- "nonsense"; d
