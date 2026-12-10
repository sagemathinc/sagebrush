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
#-- subassign-factor-warning-call-long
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
#-- factor-assign-long-invalid-level
f <- factor(c("a", "b")); f[1] <- paste(rep("a", 52), collapse = ""); as.integer(f)
#-- factor-assign-very-long-invalid-level
f <- factor(c("a", "b")); f[1] <- paste(rep("a", 100), collapse = ""); as.integer(f)
#-- factor-assign-warning-call-vector-breaks-after-last
f <- factor(c("a", "b")); f[1:2] <- c(paste(rep("a", 10), collapse = ""), paste(rep("b", 10), collapse = "")); as.integer(f)
#-- factor-assign-warning-call-vector-breaks-after-first
f <- factor(c("a", "b")); f[1:2] <- c(paste(rep("a", 20), collapse = ""), paste(rep("b", 20), collapse = "")); as.integer(f)
#-- factor-assign-warning-call-three-elements
f <- factor(c("a", "b")); f[1:3] <- c("aaaaaaaaaa", "bbbbbbbbbb", "c"); as.integer(f)
#-- factor-assign-warning-call-named-elements
f <- factor(c("a", "b")); f[1:2] <- c(x = "aaaaaaaaaaaaaaaaaaaa", y = "b"); as.integer(f)
#-- factor-assign-warning-call-numbers
f <- factor(c("a", "b")); f[1:3] <- c(1.5, 2.25, 333333333333.125, 4)[1:3]; as.integer(f)
#-- factor-assign-warning-call-long-index
f <- factor(c("a", "b")); iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii <- 1
f[iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii] <- paste(rep("a", 30), collapse = ""); as.integer(f)
#-- factor-assign-by-name-long-value
f <- factor(c("a", "b")); f <- `[<-`(f, 1, value = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"); as.integer(f)
#-- factor-assign-by-name-long-vector
f <- factor(c("a", "b")); f <- `[<-`(f, 1:2, value = c("aaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb")); as.integer(f)
#-- factor-assign-nan-level
f <- factor(c("NaN", "a")); f[2] <- NaN; as.integer(f)
f <- factor(c("NaN", "a", "1")); f[2:3] <- NaN; print(as.integer(f))
f <- factor(c("NaN", "a", "1")); f[2:3] <- c(NaN, 1); print(as.integer(f))
f <- factor(c("NaN", "a")); f[[2]] <- NaN; print(as.integer(f))
g <- factor(c("x", "a")); g[2] <- NaN; print(as.integer(g))
#-- factor-assign-complex-nan-is-na
f <- factor(c("NaN", "a", "1")); f[2:3] <- complex(real = NaN, imaginary = 0); print(as.integer(f))
f <- factor(c("NaN", "a", "1")); f[2:3] <- complex(real = 1, imaginary = NaN); print(as.integer(f))
#-- factor-assign-complex-nan-matches-its-text
f <- factor(c("NaN+0i", "a", "1+NaNi")); f[1] <- complex(real = NaN, imaginary = 0); f[[2]] <- complex(real = 1, imaginary = NaN); print(as.integer(f))
g <- factor(c("NaN", "a")); g[1] <- complex(real = NaN, imaginary = 0); print(as.integer(g))
h <- factor(c("NA", "a")); h[1] <- NA_complex_; print(as.integer(h))
#-- factor-assign-warning-call-named-scalar
f <- factor(c("a", "b")); f[[1]] <- c(y = paste(rep("z", 70), collapse = "")); as.integer(f)
#-- factor-assign-warning-call-named-scalar-single-bracket
f <- factor(c("a", "b")); f[1] <- c(y = paste(rep("z", 70), collapse = "")); as.integer(f)
#-- factor-assign-warning-call-named-pair-long-last
f <- factor(c("a", "b")); v <- c(y = "a", w = paste(rep("z", 70), collapse = "")); f[seq_along(v)] <- v; as.integer(f)
#-- factor-index-drop
ff <- factor(c("a", "b", "c"))[1:2]; print(ff[drop = TRUE]); print(ff[, drop = TRUE]); print(ff[drop = FALSE]); print(ff[2:1, drop = TRUE])
ff <- factor(c("a", "b", "c")); print(ff[c(1, 3), drop = TRUE]); print(ff[0, drop = TRUE]); print(levels(ff[3, drop = TRUE]))
f <- factor(c("x", "y", "x"), levels = c("y", "x", "z")); print(f[drop = TRUE])
o <- factor(c("lo", "hi"), levels = c("lo", "mid", "hi"), ordered = TRUE); print(o[drop = TRUE])
ff <- factor(c("a", "b", NA)); print(ff[, drop = TRUE])
ff <- factor(c(x = "a", y = "b", z = "c")); print(ff[c("x", "z"), drop = TRUE])
#-- vector-index-drop-ignored
x <- 1:3; print(x[2, drop = TRUE]); print(x[drop = TRUE]); print(x[drop = FALSE])
