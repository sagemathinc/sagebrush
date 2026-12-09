# Rill corpus: factors and tables. Seeded from the R feasibility spike (corpus.R, corpus2.R).
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- fac-1
f <- factor(c("lo", "hi", "mid", "hi", "lo"))
f
#-- fac-2
f <- factor(c("lo", "hi", "mid", "hi"), levels = c("lo", "mid", "hi"))
f; levels(f); nlevels(f); as.integer(f)
#-- fac-3
table(c("a", "b", "a", "c", "a"))
#-- fac-4
f <- factor(c("x", "y", "x"))
summary(f)
#-- fac-5
x <- c(3, 1, 2, 3, 3)
table(x)
#-- fac-6
f <- factor(c("b", "a"), levels = c("a", "b", "c"))
table(f)
#-- fac-7
as.vector(factor(c("u", "v")))
#-- fac-8
factor(c(1, 2, 1), labels = c("one", "two"))
#-- fac-9
g <- factor(c("a", "b", "a", "b"))
tapply(c(1, 2, 3, 4), g, mean)
#-- fac-10
cut(c(1, 5, 9), breaks = c(0, 3, 6, 10))
#-- fac-11
droplevels(factor(c("a", "b"))[1])
#-- fac-12
f <- factor(c("a", "b", "a"))
levels(f)[2] <- "B"
f
#-- subassign-keeps-factor
f <- factor(c("a", "b", "a")); f[2] <- "a"; f
f <- factor(c("a", "b", "a")); f[c(1, 3)] <- c("b", NA); f
f <- factor(c("a", "b", "a")); f[5] <- "b"; f
f <- factor(c("a", "b"), levels = c("b", "a")); f[1] <- factor("b"); f; as.integer(f)
f <- factor(c("x", "y", "x"), ordered = TRUE); f[3] <- "y"; f
f <- factor(c("a", "b", "a")); f[[2]] <- "a"; f
f <- factor(c("a", "b", "a")); f[] <- "b"; f
#-- subassign-factor-new-level
f <- factor(c("a", "b", "a")); f[2] <- "z"; f
f <- factor(c("a", "b", "a")); i <- 2; f[i] <- "z"; f
f <- factor(c("a", "b", "a")); v <- c("z", "a"); f[2:3] <- v; f
f <- factor(c("a", "b", "a")); f[[2]] <- "z"; f
f <- factor(c("a", "b", "a")); f[5] <- "z"; f
f <- factor(c("a", "b", "a")); f[2] <- c(x = "z"); f
g <- function() { f <- factor(c("a", "b")); f[1] <- "z"; f }; g()
f <- factor(c("a", "b", "a")); f <- `[<-`(f, 2, value = "z"); f
#-- subassign-factor-other-values
f <- factor(c("a", "b", "a")); f[2] <- 1; f
f <- factor(c("1", "2")); f[2] <- 1; f
f <- factor(c("a", "b", "a")); f[2] <- 2L; f
f <- factor(c("a", "b", "a")); f[2] <- TRUE; f
f <- factor(c("a", "b", "a")); f[2:3] <- 7:8; f
f <- factor(c("a", "b", "a")); f[2:3] <- c(1.5, 1e5); f
f <- factor(c("a", "b", "a")); f[2] <- 1i; f
f <- factor(c("a", "b")); f[1:2] <- matrix(c("a", "z")); f
f <- factor(c("1970-01-03", "b")); f[1] <- as.Date(2); f
f <- factor(c("1", "2")); f[1] <- as.Date(2); f
f <- factor(c("a", "b", "a")); f[2] <- as.Date(5) - as.Date(1); f
#-- subassign-factor-warning-call-long-refused
f <- factor(c("a", "b", "a")); f[c(TRUE, FALSE, TRUE)] <- c("q", "r"); f
#-- subassign-factor-nan-and-names
f <- factor(c("a", "b")); f[1] <- NaN; f
f <- factor(c("a", "b")); f[1:2] <- c(NaN, 7); f
f <- factor(c("a", "b")); f[1] <- NA_real_; f
f <- factor(c("a", "b")); f[1:2] <- c(x = "a", y = "z"); f
#-- subassign-factor-by-name-refused
f <- factor(c("a", "b")); `[<-`(f, 2, "z")
#-- subassign-factor-empty-value
f <- factor(c("a", "b")); f[0] <- character(0); f
f <- factor(c("a", "b")); `[[<-`(f, 1, value = "b")
