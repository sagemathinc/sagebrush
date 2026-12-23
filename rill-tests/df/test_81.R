# Rill corpus: row names after rows are added, column names after a column is added. Each case runs in a fresh R session; its
# recorded output is test_81.out.json (run.py --regen).
#-- rownames-1
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
s(d)
d[3,] <- 9L
s(d)
#-- rownames-2
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3:4,"a"] <- 3:4
s(d)
#-- rownames-3
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[nrow(d)+1,] <- list(5L)
s(d)
#-- rownames-4
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d["3","a"] <- 7L
s(d)
#-- rownames-5
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d["x","a"] <- 7L
s(d)
#-- rownames-6
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[4,"a"] <- 7L
s(d)
#-- rownames-7
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[2,"a"] <- 7L
s(d)
#-- rownames-8
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
d[4,] <- 1L
s(d)
#-- rownames-9
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d[1:2,,drop=FALSE]
s(e)
#-- rownames-10
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d[order(d$a),,drop=FALSE]
s(e)
#-- rownames-11
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
d$b <- 1:3
s(d)
#-- rownames-12
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- rbind(d, d)
s(e)
#-- rownames-13
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- rbind(d, data.frame(a=1L))
s(e)
#-- rownames-14
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- cbind(d, z=1)
s(e)
#-- rownames-15
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- cbind(z=1:3, d)
s(e)
#-- rownames-16
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- data.frame(d, z=1)
s(e)
#-- rownames-17
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
row.names(d) <- NULL
s(d)
#-- rownames-18
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- transform(d, b=a)
s(e)
#-- rownames-19
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- within(d, b <- a)
s(e)
#-- rownames-20
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- merge(d, d)
s(e)
#-- rownames-21
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- subset(d, a > 1)
s(e)
#-- rownames-22
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- head(d, 2)
s(e)
#-- rownames-23
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d["a"]
s(e)
#-- rownames-24
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d
e[["a"]] <- 3:1
s(e)
#-- rownames-25
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- as.data.frame(d)
s(e)
names(e) <- "q"
s(e)
#-- rownames-26
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- na.omit(d)
s(e)
e <- unique(d)
s(e)
#-- rownames-27
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d[-1,,drop=FALSE]
s(e)
e <- d[d$a>0,,drop=FALSE]
s(e)
#-- rownames-28
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- lapply(split(d, c(1,1,2)), s)
e <- stack(d)
s(e)
#-- rownames-29
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2,b=3:4)
d[3,"b"] <- 9L
s(d)
is.na(d)
t(d)
as.matrix(d)
apply(d,1,sum)
rowSums(is.na(d))
rowSums(d)
#-- rownames-30
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)[c(2,1),,drop=FALSE]
s(d)
d[3,"a"] <- 1L
s(d)
d[5,"a"] <- 1L
s(d)
#-- rownames-31
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2,row.names=c("x","y"))
d[3,"a"] <- 1L
s(d)
#-- rownames-32
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:3)
e <- d[1:2,,drop=FALSE]
s(e)
e <- d[d$a<9,,drop=FALSE]
s(e)
e <- d[c(1,3),,drop=FALSE]
s(e)
e <- d[3:1,,drop=FALSE]
s(e)
#-- rownames-33
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=integer(0))
s(d)
d[1,"a"] <- 5L
s(d)
d[2,] <- 6L
s(d)
#-- rownames-34
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame()
d[1,"a"] <- 5
s(d)
#-- rownames-35
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
row.names(d) <- 1:2
s(d)
row.names(d) <- c("1","2")
s(d)
row.names(d) <- c(2L,1L)
s(d)
#-- rownames-36
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2, row.names=1:2)
s(d)
d <- data.frame(a=1:2, row.names=c(5L,6L))
s(d)
#-- rownames-38
d <- data.frame(a=1:2)
d[3,1] <- 9L
print(d)
str(d)
summary(d)
identical(d, data.frame(a=c(1L,2L,9L)))
all.equal(d, data.frame(a=c(1L,2L,9L)))
#-- rownames-39
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
d[3:4,] <- data.frame(a=3:4)
s(d)
d <- data.frame(a=1:2)
d[3:5,"b"] <- 1:3
s(d)
#-- rownames-40
s <- function(d) { print(rownames(as.matrix(d))); print(row.names(d)) }
d <- data.frame(a=1:2)
for (i in 1:3) d[nrow(d)+1,] <- i
s(d)
sapply(d, rev)
as.matrix(d)
#-- rownames-41
d <- data.frame(a=1:3)
r <- tryCatch({d[2,] <- NULL; d}, error=function(e) conditionMessage(e))
r
#-- rownames-42
d <- data.frame(a=1:2)
d[3:4,"a"] <- 3:4
rownames(as.matrix(d))
attributes(d)
#-- rownames-43
d <- data.frame(a=1:2)
d[3,] <- 9L
rownames(as.matrix(d))
is.na(d)
attributes(d)
#-- rownames-44
d <- data.frame(a=1:2,b=3:4)
d[nrow(d)+1,] <- list(5L,6L)
dimnames(as.matrix(d))
is.na(d)
t(d)
as.matrix(d)
#-- rownames-45
d <- data.frame(a=1:2)
d <- rbind(d, data.frame(a=3L))
dimnames(as.matrix(d))
t(d)
#-- rownames-46
d <- data.frame(a=1:2)
d <- rbind(d, list(3L))
dimnames(as.matrix(d))
t(d)
#-- rownames-47
d <- data.frame(a=1:4)
e <- d[2:3,,drop=FALSE]
dimnames(as.matrix(e))
t(e)
e <- d[1:2,,drop=FALSE]
dimnames(as.matrix(e))
is.na(e)
#-- rownames-48
d <- data.frame(a=c(3,1,2))
e <- d[order(d$a),,drop=FALSE]
dimnames(as.matrix(e))
t(e)
#-- rownames-49
d <- data.frame(a=1:3)
e <- subset(d,a>0)
dimnames(as.matrix(e))
e <- head(d,2)
dimnames(as.matrix(e))
e <- d[c(TRUE,TRUE,TRUE),,drop=FALSE]
dimnames(as.matrix(e))
#-- rownames-50
d <- data.frame(a=1:2)
d$b <- 5:6
dimnames(as.matrix(d))
d[1,"a"] <- 9L
dimnames(as.matrix(d))
d[["a"]][2] <- 1L
dimnames(as.matrix(d))
#-- rownames-51
d <- data.frame(a=1:2)
d["3","a"] <- 7L
dimnames(as.matrix(d))
d
#-- rownames-52
d <- data.frame(a=1:2)
row.names(d) <- 1:2
dimnames(as.matrix(d))
row.names(d) <- c("1","2")
dimnames(as.matrix(d))
row.names(d) <- 2:3
dimnames(as.matrix(d))
#-- rownames-53
d <- merge(data.frame(k=1:2,a=1:2),data.frame(k=1:2,b=1:2))
dimnames(as.matrix(d))
e <- na.omit(data.frame(a=c(1,NA,2)))
dimnames(as.matrix(e))
e <- expand.grid(a=1:2)
dimnames(as.matrix(e))
#-- rownames-54
d <- data.frame(a=1:3)
d[2:5,"a"] <- 0L
apply(d,1,sum)
rowSums(d)
d <- data.frame(a=1:3)
apply(d,1,sum)
rowSums(d)
#-- rownames-55
d <- data.frame(a=1:2)
d[4,"a"] <- 9L
d
apply(d,1,function(v) v)
rowSums(d)
sapply(d, length)
#-- rownames-56
d <- data.frame(a=c("x","y"))
d[3,"a"] <- "z"
as.matrix(d)
is.na(d)
d[3,1]
which(is.na(d))
nrow(d)
str(d)
#-- rownames-57
d <- data.frame(a=1:2)
d[3,] <- 9L
e <- d
row.names(e) <- NULL
identical(d, e)
all.equal(d, e)
identical(d, data.frame(a=c(1L,2L,9L)))
attributes(d)
#-- rownames-58
d <- data.frame(a=1:2, f=factor(c("u","v")))
d[4,"f"] <- "u"
d
as.matrix(d)
is.na(d)
colSums(is.na(d))
#-- rownames-59
d <- data.frame(a=1:2, b=c("x","y"))
d[nrow(d)+1,] <- list(3L,"z")
d
as.matrix(d)
t(d)
d[d$a>1,]
as.matrix(d[d$a>1,])
paste(d$b)
apply(d, 1, paste, collapse="-")
#-- newcol-60
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["n"] <- 1
names(d)
#-- newcol-61
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["n"]] <- 1
names(d)
#-- newcol-62
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[, "n"] <- 1
names(d)
#-- newcol-63
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[[4]] <- 1
names(d)
#-- newcol-64
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[4] <- 1
names(d)
#-- newcol-65
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d$n <- 1
names(d)
#-- newcol-66
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["y"] <- 1
names(d)
#-- newcol-67
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["y"]] <- 1
names(d)
#-- newcol-68
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[, "y"] <- 1L
names(d)
#-- newcol-69
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[3] <- 1
names(d)
#-- newcol-70
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1] <- 1
names(d)
d
#-- newcol-71
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[2] <- 1
names(d)
d
#-- newcol-72
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1, "y"] <- 1L
names(d)
#-- newcol-73
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1, ] <- 1L
names(d)
#-- newcol-74
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[3, "y"] <- 1L
names(d)
#-- newcol-75
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[3, ] <- 1L
names(d)
#-- newcol-76
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[2:3, 1] <- 1L
names(d)
#-- newcol-77
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["x"] <- 9L
names(d)
d
#-- newcol-78
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1, "x"] <- 9L
names(d)
d
#-- newcol-79
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["y"] <- NULL
names(d)
#-- newcol-80
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[3] <- NULL
names(d)
#-- newcol-81
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["y"]] <- NULL
names(d)
#-- newcol-82
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[d > 5] <- 0L
names(d)
#-- newcol-83
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[] <- 0L
names(d)
#-- newcol-84
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[, 3] <- 0L
names(d)
#-- newcol-85
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1:2, "n"] <- 0L
names(d)
#-- newcol-86
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[1, "n"] <- 0L
names(d)
d
#-- newcol-87
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("n","m")] <- 0L
names(d)
#-- newcol-88
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("y","m")] <- 0L
names(d)
#-- newcol-89
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","a.1","a")
d["n"] <- 1
names(d)
#-- newcol-90
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","a","a.1")
d["n"] <- 1
names(d)
#-- newcol-91
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("n.1","n","n")
d["z"] <- 1
names(d)
#-- newcol-92
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","a","a")
d["V9"] <- 1
names(d)
d["V9"] <- 2
names(d)
#-- newcol-93
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","b","b")
d[4:5] <- 1
names(d)
#-- newcol-94
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","V4","b")
d[4] <- 1
names(d)
#-- newcol-95
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","V4","b")
d[[4]] <- 1
names(d)
#-- newcol-96
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","V4","b")
d[,4] <- 1
names(d)
#-- newcol-97
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("","","b")
d["n"] <- 1
names(d)
#-- newcol-98
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","","b")
d["n"] <- 1
names(d)
#-- newcol-99
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
e <- cbind(d, n = 1)
names(e)
#-- newcol-100
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d <- d[1:2]
d[["n"]] <- 1:2
names(d)
#-- newcol-101
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["n"] <- list(1:2)
names(d)
#-- newcol-102
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d["n"] <- data.frame(q = 1:2)
names(d)
#-- newcol-103
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[c("n","m")] <- d[1:2]
names(d)
#-- newcol-104
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["x"]] <- 0
names(d)
d
#-- newcol-105
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[[2]] <- 0
names(d)
d
#-- newcol-106
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d$x <- 0
names(d)
d
#-- newcol-107
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[3, "n"] <- 1
names(d)
d
#-- newcol-108
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
attributes(d)
d["n"] <- 1
attributes(d)
#-- newcol-109
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["l"]] <- list(1, "a")
names(d)
d
#-- newcol-110
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d$l <- list(1, "a")
names(d)
d[["m"]] <- 1
names(d)
#-- newcol-111
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["zz"]] <- NULL
names(d)
#-- newcol-112
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
names(d) <- c("a","V4","b")
d[["V4"]] <- 1
d[[4]] <- 2
d
#-- newcol-113
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["n"]][1] <- 5
names(d)
#-- newcol-114
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d[["n"]] <- 1:2
d$x
d$x.1
d[["x"]]
#-- newcol-115
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
m <- cbind(d, d)
m["k"] <- 0
names(m)
m
#-- newcol-116
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
l <- list(d)
l[[1]][["n"]] <- 1
names(l[[1]])
#-- newcol-117
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
d$l <- list(1, "a")
d[["l"]] <- 1
names(d)
d[["q"]] <- NULL
names(d)
d[["r"]] <- list(1:2, 3)
names(d)
d
#-- newcol-118
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
x <- list(d)
x[[1]]["n"] <- 1
names(x[[1]])
d[["w"]] <- factor(c("a","b"))
str(d)
#-- newcol-119
d <- data.frame(x = 1:2, x = 5:6, y = 7:8, check.names = FALSE)
e <- d
e[["n"]] <- 1
names(d)
names(e)
#-- newcol-gap
d <- data.frame(a = 1:2)
tryCatch({ d[5] <- 1L }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ d[c(4, 3)] <- 1L }, error = function(e) cat(conditionMessage(e), "\n"))
dim(d)
