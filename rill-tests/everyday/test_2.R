#-- cross-1
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(rle(t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-2
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(rle(ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-3
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(rle(tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-4
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(rle(dd)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-5
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(rle(da)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-6
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(rle(fi)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-7
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(inverse.rle(rle(t1))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-8
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(inverse.rle(rle(ti))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-9
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(inverse.rle(rle(tc))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-10
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(inverse.rle(rle(dd))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-11
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(inverse.rle(rle(da))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-12
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(inverse.rle(rle(fi))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-13
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(union(t1, t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-14
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(union(ti, ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-15
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(union(tc, tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-16
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(union(dd, dd)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-17
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(union(da, da)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-18
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(union(fi, fi)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-19
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(setdiff(t1, t1[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-20
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(setdiff(ti, ti[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-21
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(setdiff(tc, tc[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-22
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(setdiff(dd, dd[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-23
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(setdiff(da, da[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-24
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(setdiff(fi, fi[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-25
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(intersect(t1, t1[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-26
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(intersect(ti, ti[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-27
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(intersect(tc, tc[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-28
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(intersect(dd, dd[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-29
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(intersect(da, da[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-30
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(intersect(fi, fi[2:3])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-31
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(is.element(t1, t1[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-32
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(is.element(ti, ti[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-33
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(is.element(tc, tc[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-34
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(is.element(dd, dd[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-35
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(is.element(da, da[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-36
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(is.element(fi, fi[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-37
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(noquote(t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-38
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(noquote(ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-39
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(noquote(tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-40
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-41
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(combn(ti, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-42
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(combn(tc, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-43
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(combn(da, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-44
fa <- addNA(factor(c("p", NA, "p")))
tryCatch(print(combn(fa, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-45
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(combn(fi, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-46
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(make.names(t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-47
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(make.names(ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-48
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(make.names(tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-49
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(make.names(da)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-50
fa <- addNA(factor(c("p", NA, "p")))
tryCatch(print(make.names(fa)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-51
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(make.names(fi)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-52
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(file.path(da, 'k')), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-53
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(file.path(fi, 'k')), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-54
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(row(t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-55
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(row(ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-56
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(row(tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-57
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(row(sp)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-58
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(row(dd)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-59
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(row(da)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-60
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(row(ll)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-61
lv <- NULL; for (i in 1:3) lv[[i]] <- i %% 2
tryCatch(print(row(lv)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-62
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(row(fi)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-63
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(upper.tri(t1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-64
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(upper.tri(ti)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-65
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(upper.tri(tc)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-66
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(upper.tri(sp)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-67
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
tryCatch(print(upper.tri(dd)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-68
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(upper.tri(da)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-69
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(upper.tri(ll)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-70
lv <- NULL; for (i in 1:3) lv[[i]] <- i %% 2
tryCatch(print(upper.tri(lv)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-71
fa <- addNA(factor(c("p", NA, "p")))
tryCatch(print(upper.tri(fa)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-72
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(upper.tri(fi)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-73
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[t1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-74
ti <- tapply(1:3, 1:3, sum)
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[ti]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-75
tc <- tapply(c("x", "y", "x"), 1:3, max)
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[tc]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-76
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[dd]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-77
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[da]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-78
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[fi]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-79
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-80
ti <- tapply(1:3, 1:3, sum)
tryCatch(print(combn(ti, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-81
tc <- tapply(c("x", "y", "x"), 1:3, max)
tryCatch(print(combn(tc, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-82
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(combn(sp, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-83
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
tryCatch(print(combn(da, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-84
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(combn(ll, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-85
lv <- NULL; for (i in 1:3) lv[[i]] <- i %% 2
tryCatch(print(combn(lv, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-86
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(modifyList(ll, list(b = NULL))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-87
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(modifyList(ll, list(b = t1))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-88
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(modifyList(ll, list(q = dd))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-89
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(modifyList(ll, list(z = list(1)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-90
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
tryCatch(print(modifyList(ll, list(b = da))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-91
da <- as.Date(c("2024-01-01", "2024-01-01", "2024-03-01"))
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(a = da))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-92
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(b = 1))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-93
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(z = 1:3))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-94
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(z = NULL))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-95
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(a = NULL, b = 1:3))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-96
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(a = fi))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-97
dd <- as.Date("2024-01-05") - as.Date(c("2024-01-01", "2024-01-03", "2024-01-03"))
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(a = dd))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-98
df <- data.frame(a = 1:3, b = c(1.5, 2, 2))
tryCatch(print(modifyList(df, list(`x y` = 0))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-99
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(modifyList(sp, list(`1` = 0L))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-100
ll <- list(a = 1, b = "u"); ll[["z"]] <- 1:2; ll$a <- NULL
x <- modifyList(ll, list(k = 1)); x[['k']] <- NULL; str(x)
#-- cross-101
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
x <- m; x[1] <- 9L; print(x[x > 2])
#-- cross-102
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[t1 > 3]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-103
ti <- tapply(1:3, 1:3, sum)
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[ti]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-104
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(t1[t1 > 2]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-105
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(t1[-1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-106
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(t1[c('a', 'c')]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-107
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(t1['zz']), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-108
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(t1[0]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-109
tryCatch(print(array(1:3, 3, list(c('a','b','c')))[2:3]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-110
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(array(1:8, c(2,2,2))[t1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-111
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(m[cbind(1:2, 1:2)]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-112
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(rev(t1)[1:2]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-113
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(sapply(sp, function(v) rle(v)$lengths)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-114
tryCatch(print(tapply(1:4, c(1,1,2,2), function(v) combn(v, 2)[1])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-115
sp <- split(1:6, c(1, 2, 1, 2, 3, 3))
tryCatch(print(unsplit(sp, c(1,2,1,2,3,3))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-116
tryCatch(print(with(rle(c(1,1,2)), tapply(lengths, values, sum))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-117
x <- c(b = 1); x[make.names(c('1','b'))] <- 2; print(x)
#-- cross-118
m <- matrix(1:6, 2, dimnames = list(c("r1", "r2"), NULL))
tryCatch(print(upper.tri(m)[1:2, ]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-119
tryCatch(print(ave(c(1,2,3), c('a','a','b'))[-1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-120
tryCatch(print(rowsum(c(1,2,3), c('a','a','b'))[1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-121
fa <- addNA(factor(c("p", NA, "p")))
tryCatch(print(setdiff(levels(fa), NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-122
fi <- interaction(c("a", "b", "a"), c("x", "x", "y"))
tryCatch(print(union(levels(fi), 'z')), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-123
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 2, function(v) is.null(dim(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-124
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 1, function(v) is.null(dim(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-125
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 2, names)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-126
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 1, names)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-127
t1 <- tapply(c(5, 2, 9, 2), c("a", "b", "a", "c"), sum)
tryCatch(print(combn(t1, 2, names, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-128
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-129
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 1, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-130
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 0, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-131
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 3, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-132
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-133
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2, sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-134
a0 <- array(1:3, 3)
tryCatch(print(combn(a0, 2, function(v) is.null(dim(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-135
a1 <- array(1:3, 3, list(c("a", "b", "c")))
tryCatch(print(combn(a1, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-136
a1 <- array(1:3, 3, list(c("a", "b", "c")))
tryCatch(print(combn(a1, 2, function(v) length(dim(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-137
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(attributes(combn(tk, 1, simplify = FALSE)[[1]])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-138
tryCatch(print(combn(c(a = 1, b = 2, c = 3), 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-139
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2, function(v) v[1] + v[2])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-140
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2, function(v) v / sum(v))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-141
tk <- tapply(1:3, list(k = c("a", "b", "c")), sum)
tryCatch(print(combn(tk, 2, rev, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-142
tryCatch(print(combn(array(5L, 1, list("a")), 1, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-143
tryCatch(print(combn(array(3, 1, list("a")), 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-144
tryCatch(print(combn(array(3, 1), 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-145
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 2, simplify = FALSE)[[2]] + 1L), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-146
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 3, function(v) names(which.max(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-147
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 2, function(v) paste(names(v), collapse = "-"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-148
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 2, function(v) v * 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-149
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(dim(combn(tk, 2, function(v) v * 2))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-150
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 2, function(v) v[2])), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-151
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk, 2, range)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-152
an <- tapply(c(1.5, NA, 3), list(z = c("a", "b", "c")), sum)
tryCatch(print(combn(an, 2, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-153
an <- tapply(c(1.5, NA, 3), list(z = c("a", "b", "c")), sum)
tryCatch(print(combn(an, 2, sum, na.rm = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-154
an <- tapply(c(1.5, NA, 3), list(z = c("a", "b", "c")), sum)
tryCatch(print(combn(an, 1, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-155
a0 <- array(letters[1:3], 3)
tryCatch(print(combn(a0, 1, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-156
a0 <- array(letters[1:3], 3)
tryCatch(print(combn(a0, 0, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-157
a0 <- array(letters[1:3], 3)
tryCatch(print(combn(a0, 2, paste, collapse = "")), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-158
tl <- tapply(1:4, c(1, 1, 2, 3), function(v) v, simplify = FALSE)
tryCatch(print(combn(tl, 2, length)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-159
tl <- tapply(1:4, c(1, 1, 2, 3), function(v) v, simplify = FALSE)
tryCatch(print(combn(tl, 2, function(v) length(unlist(v)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-160
tl <- tapply(1:4, c(1, 1, 2, 3), function(v) v, simplify = FALSE)
tryCatch(print(combn(tl, 1, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-161
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk > 2, 2, any)), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-162
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk > 2, 2, simplify = FALSE)[[1]]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-163
tk <- tapply(1:4, list(k = c("a", "b", "c", "d")), sum)
tryCatch(print(combn(tk / 2, 2, simplify = FALSE)[[1]]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-164
tryCatch(print(combn(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), 2, simplify = FALSE)[[1]]), error = function(e) cat(conditionMessage(e), "\n"))
#-- cross-165
tryCatch(print(combn(array(1:8, c(2, 2, 2)), 7, simplify = FALSE)[[1]]), error = function(e) cat(conditionMessage(e), "\n"))
