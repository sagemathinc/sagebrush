# Rill corpus: rows added to a data frame, columns of one without rows, row names and attributes, messages (an independent search's findings). Each case runs in a fresh R session; its
# recorded output is test_87.out.json (run.py --regen).
#-- edge1-1
d <- data.frame(a=1:2,b=3:4)
d[nrow(d)+1,] <- data.frame(a=5,b=6)
d
#-- edge1-2
d <- data.frame(a=1:2,b=3:4)
d[3:4,] <- data.frame(a=5:6,b=6:7)
d
#-- edge1-3
d <- data.frame(a=1:2,b=3:4)
d[3,] <- data.frame(a=5,b=6,row.names="z")
d
#-- edge1-4
d <- data.frame(a=1:2,b=3:4)
d[5,] <- data.frame(a=5,b=6,row.names="z")
d
#-- edge1-5
d <- data.frame(a=1:2,b=3:4)
d[2:3,] <- data.frame(a=5:6,b=6:7,row.names=c("y","z"))
d
#-- edge1-6
d <- data.frame(a=1:2,b=3:4)
d[3,] <- d[1,]
d
#-- edge1-7
d <- data.frame(a=1:2,b=3:4)
d[4,] <- d[1,]
d
#-- edge1-8
d <- data.frame(a=1:2,b=3:4)
d[4:5,] <- d[2:1,]
d
#-- edge1-9
d <- data.frame(a=1:2,b=3:4)
d[3,1] <- data.frame(a=5,row.names="q")
d
#-- edge1-10
d <- data.frame(a=1:2,b=3:4)
d[3,1:2] <- data.frame(a=5,b=1,row.names="q")
d
#-- edge1-11
d <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
d[3,] <- d[1,]
d
#-- edge1-12
d <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
d[3,] <- data.frame(a=1,b=1)
d
#-- edge1-13
d <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
d["r",] <- data.frame(a=1,b=1)
d
#-- edge1-14
d <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
d["r",] <- data.frame(a=1,b=1,row.names="s")
d
#-- edge1-15
d <- data.frame(a=1:2,b=3:4)
d["r",] <- data.frame(a=1,b=1,row.names="s")
d
#-- edge1-16
d <- data.frame(a=1:2,b=3:4)
d[3,] <- list(a=5,b=6)
d
#-- edge1-17
d <- data.frame(a=1:2,b=3:4)
d[3:4,] <- data.frame(a=5,b=6,row.names="z")
d
#-- edge1-18
d <- data.frame(a=1:2,b=3:4)
d[3:4,] <- data.frame(a=5,b=6)
d
#-- edge1-19
d <- data.frame(a=1:2,b=3:4)
d[3,] <- data.frame(a=5:6,b=6:7)[2,]
d
#-- edge1-20
d <- data.frame(a=1:2,b=3:4)
d[4:3,] <- data.frame(a=5:6,b=6:7,row.names=c("x","y"))
d
#-- edge1-21
d <- data.frame(a=1:2,b=3:4)
d[3,] <- as.matrix(data.frame(a=5,b=6,row.names="z"))
d
#-- edge1-22
d <- data.frame(a=1:3,b=3:5)
e <- na.omit(d)
attributes(e)
rownames(as.matrix(e))
t(e)
rowSums(e)
is.na(e)
apply(e,1,sum)
#-- edge1-23
d <- data.frame(a=1:3,b=c("x","y","z"))
as.matrix(na.omit(d))["2",]
#-- edge1-24
d <- data.frame(a=1:3)
rownames(as.matrix(d[complete.cases(d),,drop=FALSE]))
rownames(as.matrix(d[1:3,,drop=FALSE]))
rownames(as.matrix(d[TRUE,,drop=FALSE]))
rownames(as.matrix(d[order(d$a),,drop=FALSE]))
rownames(as.matrix(d[d$a>0,,drop=FALSE]))
rownames(as.matrix(d[3:1,,drop=FALSE]))
rownames(as.matrix(subset(d,a>0)))
rownames(as.matrix(head(d,3)))
rownames(as.matrix(unique(d)))
rownames(as.matrix(d["a"]))
#-- edge1-25
tryCatch({
d <- data.frame(a=integer(),b=character())
d["a"] <- 1
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge1-26
tryCatch({
d <- data.frame(a=integer(),b=character())
d["a"] <- 1
str(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge1-27
tryCatch({
d <- data.frame(a=integer(),b=character())
d[,"a"] <- 1
str(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge1-28
tryCatch({
d <- data.frame(a=integer(),b=character())
d[["a"]] <- 1
str(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge1-29
d <- data.frame(a=integer(),b=character())
d$a <- 1
str(d)
#-- edge1-30
d <- data.frame(a=integer(),b=character())
d$a <- numeric()
str(d)
#-- edge1-31
d <- data.frame(a=integer(),b=integer())
d[] <- lapply(d,as.character)
str(d)
#-- edge1-32
d <- data.frame(a=integer(),b=integer())
d["a"] <- list(character())
str(d)
#-- edge1-33
tryCatch({
d <- data.frame(a=integer(),b=integer())
d[1] <- NA
str(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge1-34
d <- data.frame(a=integer(),b=integer())
d[c("a","b")] <- lapply(d[c("a","b")],as.numeric)
str(d)
#-- edge1-35
d <- data.frame(a=integer(),b=integer())
d[1,] <- c(1,2)
str(d)
#-- edge1-36
d <- data.frame(a=integer(),b=integer())
d[1,] <- list(1,2)
d
#-- edge1-37
d <- data.frame(a=integer(),b=integer())
d[nrow(d)+1,] <- list(1,2)
d[nrow(d)+1,] <- list(3,4)
d
#-- edge1-38
d <- data.frame(a=integer(),b=integer())
d[d$a>1,"b"] <- 0
str(d)
#-- edge1-39
d <- data.frame(a=integer(),b=integer())
d[d$a>1,"b"] <- "x"
str(d)
#-- edge1-40
d <- data.frame(a=1:2,b=3:4)
d[d$a>9,"b"] <- "x"
str(d)
#-- edge1-41
d <- data.frame(a=1:2,b=3:4)
d[d$a>9,"b"] <- 0.5
str(d)
#-- edge1-42
d <- data.frame(a=1:2,b=3:4)
d[d$a>9,] <- "x"
str(d)
#-- edge2-43
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- v[7,]
r(d)
#-- edge2-44
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[4,] <- v[7,]
r(d)
#-- edge2-45
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- v[7:8,]
r(d)
#-- edge2-46
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[2:3,] <- v[7:8,]
r(d)
#-- edge2-47
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- v[2,]
r(d)
#-- edge2-48
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- v[c(7,2),]
r(d)
#-- edge2-49
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- v[4:3,]
r(d)
#-- edge2-50
v <- data.frame(a=1:9,b=1:9)
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- v[7,]
r(p)
#-- edge2-51
v <- data.frame(a=1:9,b=1:9)
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- v[1,]
r(p)
#-- edge2-52
v <- data.frame(a=1:9,b=1:9)
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- v[3,]
r(p)
#-- edge2-53
v <- data.frame(a=1:9,b=1:9)
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[4,] <- v[7,]
r(p)
#-- edge2-54
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[5,] <- data.frame(a=1,b=1)
r(p)
#-- edge2-55
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3:4,] <- data.frame(a=1:2,b=1)
r(p)
#-- edge2-56
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3:4,] <- p
r(p)
#-- edge2-57
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[2:3,] <- data.frame(a=1:2,b=1)
r(p)
#-- edge2-58
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- data.frame(a=1,b=1,row.names="p")
r(p)
#-- edge2-59
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- data.frame(a=1,b=1,row.names="s")
r(p)
#-- edge2-60
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3:4,] <- data.frame(a=1,b=1,row.names="s")
r(p)
#-- edge2-61
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3:4,] <- data.frame(a=1:2,b=1,row.names=c("s","p"))
r(p)
#-- edge2-62
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- data.frame(a=1:2,b=1,row.names=c("s","1"))
r(d)
#-- edge2-63
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- data.frame(a=1:2,b=1,row.names=c("s","t"))
r(d)
#-- edge2-64
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3:4,] <- data.frame(a=5,b=6,row.names="z")
r(d)
#-- edge2-65
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[4,] <- data.frame(a=5,b=6,row.names="3")
r(d)
#-- edge2-66
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[4,] <- data.frame(a=5,b=6,row.names="z")
r(d)
#-- edge2-67
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[4,1] <- v[7,1,drop=FALSE]
r(d)
#-- edge2-68
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- list(1,2)
r(p)
#-- edge2-69
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- 0
r(p)
#-- edge2-70
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[4,] <- 0
r(p)
#-- edge2-71
p <- data.frame(a=1:2,b=3:4,row.names=c("p","q"))
r <- function(x) print(attr(x,"row.names"))
p[3,] <- as.matrix(data.frame(a=5,b=6,row.names="z"))
r(p)
#-- edge2-72
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- v[3,]
r(d)
#-- edge2-73
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- cbind(d[1,1,drop=FALSE],b=9)
r(d)
#-- edge2-74
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- d[2,]*2
r(d)
#-- edge2-75
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- colSums(d)
r(d)
#-- edge2-76
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[nrow(d)+1,] <- subset(v,a==7)
r(d)
#-- edge2-77
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d["n",] <- v[7,]
r(d)
#-- edge2-78
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d["n",] <- d[1,]
r(d)
#-- edge2-79
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[c("n","m"),] <- v[7:8,]
r(d)
#-- edge2-80
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[-1,] <- v[7,]
r(d)
#-- edge2-81
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[c(1,3),] <- v[7:8,]
r(d)
#-- edge2-82
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[c(1,3),] <- v[7,]
r(d)
#-- edge2-83
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1,] <- v[7,]
r(z)
#-- edge2-84
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1,] <- data.frame(a=1,b=1)
r(z)
#-- edge2-85
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1,] <- list(1,1)
r(z)
#-- edge2-86
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1,] <- d[1,]
z[2,] <- d[2,]
r(z)
z
#-- edge2-87
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[2,] <- d[1,]
r(z)
z
#-- edge2-88
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1:2,] <- d
r(z)
z
#-- edge2-89
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z[1:2,] <- v[7:8,]
r(z)
z
#-- edge2-90
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
z <- d[0,]
z["k",] <- list(1,2)
r(z)
z
#-- edge2-91
d <- data.frame(a=1:2,b=3:4)
z <- d[0,]
z[1,] <- d["zz",]
z
#-- edge2-92
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- data.frame(a=1,b=1,row.names="7")
r(d)
#-- edge2-93
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- data.frame(a=1,b=1,row.names="1")
r(d)
#-- edge2-94
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- v[3,]
r(d)
as.matrix(d)
#-- edge2-95
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d <- v[c(7,3),]
d[3,] <- v[2,]
r(d)
#-- edge2-96
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d <- data.frame(a=integer(),b=integer())
d["a"] <- 1:2
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge2-97
d <- data.frame(a=1:2,b=3:4)
d <- data.frame(a=integer(),b=integer())
d[1:2] <- list(character(),numeric())
str(d)
attributes(d)
#-- edge2-98
d <- data.frame(a=1:2,b=3:4)
d <- data.frame(a=integer(),b=integer())
d["a"] <- data.frame(q=character())
str(d)
#-- edge2-99
d <- data.frame(a=1:2,b=3:4)
d <- data.frame(a=integer(),b=integer())
d["a"] <- list(factor(character(),levels="u"))
str(d)
#-- edge2-100
d <- data.frame(a=1:2,b=3:4)
d <- data.frame(a=integer(),b=integer())
d[,"a"] <- list(as.Date(character()))
str(d)
#-- edge2-101
d <- data.frame(a=1:2,b=3:4)
d <- na.omit(data.frame(a=1:2))
data.frame(d,b=3:4)
rbind(d,d)
cbind(d,q=c(x=1,y=2))
merge(d,d)
str(d)
d[["z"]] <- 1
as.matrix(d)
#-- edge2-102
v <- data.frame(a=1:9,b=1:9)
d <- data.frame(a=1:2,b=3:4)
d <- na.omit(data.frame(a=c(1,NA),row.names=c("u","v")))
as.matrix(d)
e <- na.omit(na.omit(data.frame(a=1:2)))
t(e)
#-- edge3-103
r <- mtcars[0,1:2]
for (i in 1:3) r[nrow(r)+1,] <- mtcars[i*2,1:2]
r
#-- edge3-104
r <- iris[0,]
r[1,] <- iris[1,]
r[2,] <- iris[51,]
r
#-- edge3-105
d <- data.frame(a=1:2,b=3:4)
x <- d[0,]
x[nrow(x)+1,] <- x[1,]
x
attributes(x)
#-- edge3-106
d <- data.frame(a=1:2,b=3:4)
d[3,] <- d[9,]
d
#-- edge3-107
d <- data.frame(a=1:2,b=3:4)
d[3:4,] <- d[8:9,]
d
#-- edge3-108
d <- data.frame(a=1:2,b=3:4)
x <- d[1,]
x[1:2,] <- x[2:1,]
x
#-- edge3-109
lk <- c(a=1,b=2)
k <- c("a","b","zz")
x <- lk[k]
data.frame(n=names(x), v=x)
#-- edge3-110
x <- 1:3
names(x) <- c("a","b")
data.frame(v=x)
#-- edge3-111
x <- 1:3
names(x) <- c("a","b")
d <- data.frame(q=1:3)
cbind(d,x)
#-- edge3-112
x <- 1:3
names(x) <- c("a","b")
data.frame(q=1:3,v=x)
#-- edge3-113
x <- 1:3
names(x) <- c("a","b","a")
data.frame(v=x)
#-- edge3-114
x <- 1:3
names(x) <- c("a",""," ")
data.frame(v=x)
#-- edge3-115
x <- 1:3
names(x) <- c("a","b")
data.frame(v=x,row.names=NULL)
#-- edge3-116
x <- 1:3
names(x) <- c("a","b")
data.frame(v=x,row.names=4:6)
#-- edge3-117
x <- 1:3
names(x) <- c("a",NA,"a")
data.frame(v=x)
#-- edge3-118
x <- 1:3
names(x) <- c("a","b")
data.frame(q=c(u=1,v=2,w=3),v=x)
#-- edge3-119
x <- 1:3
names(x) <- c("a","b")
d <- data.frame(q=1:3)
d$x <- x
d
#-- edge3-120
x <- factor(1:3)
names(x) <- c("a","b")
data.frame(v=x)
#-- edge3-121
x <- as.Date(1:3)
names(x) <- c("a","b")
data.frame(v=x)
#-- edge3-122
tryCatch({
s <- data.frame(m=c("Jan","Feb"), v=c(10,20))
low <- s[s$v<5,]
low[,"v"] <- 0
nrow(low)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge3-123
s <- data.frame(m=c("Jan","Feb"), v=c(10,20))
low <- s[s$v<5,]
low[] <- lapply(low, as.character)
str(low)
#-- edge3-124
s <- data.frame(m=c("Jan","Feb"), v=c(10,20))
low <- s[s$v<5,]
low["v"] <- low["v"]+1
str(low)
#-- edge3-125
tryCatch({
s <- data.frame(m=c("Jan","Feb"), v=c(10,20))
low <- s[s$v<5,]
low[sapply(low,is.numeric)] <- 0
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- edge3-126
d <- data.frame(v=1:4)
row.names(d) <- c("b","a","b","a")
#-- edge3-127
d <- data.frame(v=1:5)
row.names(d) <- c("x 3","X 3","x 3","X 3","10")
#-- edge3-128
d <- data.frame(v=1:6)
rownames(d) <- c("10","9","10","9","_a","_a")
#-- edge3-129
d <- data.frame(v=1:6)
rownames(d) <- c(2,10,10,9,9,2)
#-- edge3-130
d <- data.frame(v=1:4)
dimnames(d) <- list(c("b","a","b","a"),"v")
#-- edge3-131
d <- data.frame(g=c("u","v"), n=1:2)
!d
#-- edge3-132
d <- data.frame(a=1:3)
d$l <- list(1,"b",2)
d[5,]
#-- edge3-133
d <- data.frame(a=1:3)
d$l <- list(1,"b",2)
d[c(1,NA),]
#-- edge3-134
d <- data.frame(a=1:3)
d$l <- list(1,"b",2)
d[c(1,NA),"l"]
#-- edge3-135
d <- data.frame(a=1:3)
d$l <- list(1,"b",2)
d["zz",]
#-- edge3-136
d <- data.frame(a=1:3)
d$l <- list(1,NA,NULL,2)[c(1,2,4)]
d
str(d[4,])
#-- edge3-137
d <- data.frame(a=1:3, g=c("k","l","k"))
attributes(unsplit(split(d,d$g), d$g))
#-- edge3-138
f <- factor(c("u","v"))
f["k"] <- "u"
attributes(f)
#-- edge3-139
f <- factor(c("u","v"))
f[["k"]] <- "u"
attributes(f)
#-- edge3-140
f <- factor(c(a="u",b="v"))
f["k"] <- "u"
attributes(f)
#-- edge3-141
f <- factor(c(a="u",b="v"))
f["a"] <- "v"
attributes(f)
#-- edge3-142
f <- factor(c("u","v"))
f[4] <- "u"
attributes(f)
#-- edge3-143
f <- factor(c("u","v"))
names(f) <- c("a","b")
attributes(f)
#-- edge3-144
f <- factor(c(a="m",b="k"))
attributes(c(f,f))
#-- edge3-145
f <- factor(c(a="m",b="k"))
attributes(c(f))
#-- edge3-146
f <- factor(c(a="m",b="k"))
g <- factor("q")
attributes(c(f,g))
#-- edge3-147
f <- factor(c(a="m",b="k"))
g <- factor("q")
attributes(c(x=g,g))
#-- edge3-148
f <- factor(c(a="m",b="k"))
attributes(f)
attributes(f[2:1])
attributes(rev(f))
#-- edge3-149
e <- data.frame(a=2:3, row.names=c("p","q"))[0,,drop=FALSE]
e[2,"a"] <- 5
attributes(e)
rbind(e, data.frame(a=9))
#-- edge3-150
e <- data.frame(a=2:3, row.names=c("p","q"))[0,,drop=FALSE]
e[1,"a"] <- 5
attributes(e)
#-- edge3-151
e <- data.frame(a=2:3)[0,,drop=FALSE]
e[2,"a"] <- 5
attributes(e)
rbind(e, data.frame(a=9))
#-- edge3-152
e <- data.frame(a=2:3, row.names=c("p","q"))[0,,drop=FALSE]
attributes(e)
e[1,] <- 5
attributes(e)
#-- edge3-153
d <- data.frame(a=2:3, row.names=c("p","q"))
attributes(data.frame(d[0,,drop=FALSE]))
#-- edge3-154
d <- data.frame(a=2:3, row.names=c("p","q"))
attributes(cbind(d[0,,drop=FALSE],b=integer()))
#-- edge3-155
d <- data.frame(a=2:3, row.names=c("p","q"))
attributes(transform(d[0,,drop=FALSE],b=a))
#-- edge3-156
d <- data.frame(a=2:3, row.names=c("p","q"))
attributes(rbind(d[0,,drop=FALSE],d[0,,drop=FALSE]))
attributes(d[0,,drop=FALSE][0,,drop=FALSE])
#-- edge3-157
attributes(as.data.frame(numeric(0)))
attributes(as.data.frame(character(0)))
attributes(as.data.frame(factor(character(0))))
attributes(as.data.frame(as.Date(character(0))))
attributes(as.data.frame(logical(0),nm="q"))
attributes(as.data.frame(list(a=numeric(0))))
#-- edge3-158
attributes(as.data.frame(matrix(0,0,2)))
attributes(data.frame(a=NULL))
attributes(data.frame())
attributes(data.frame(NULL,NULL))
attributes(data.frame(row.names=c("a","b")))
attributes(data.frame(row.names=character()))
#-- edge3-159
d <- data.frame(a=integer(0), b=character(0))
dimnames(d) <- list(NULL, c("u","v"))
d
attributes(d)
#-- edge3-160
d <- data.frame(a=integer(0), b=character(0))
dimnames(d) <- list(character(), c("u","v"))
attributes(d)
#-- edge3-161
d <- data.frame(a=1:2)
dimnames(d) <- list(NULL, "u")
d
#-- edge3-162
d <- data.frame(a=integer(0))
rownames(d) <- NULL
attributes(d)
#-- edge3-163
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("zz","yy"))
#-- edge3-164
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("zz","id"))
#-- edge3-165
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("zz"))
#-- edge3-166
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("id","zz","yy"))
#-- edge3-167
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("zz","id","yy"))
#-- edge3-168
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c("zz","zz"))
#-- edge3-169
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by.x=c("id","v"), by.y=c("id","q"))
#-- edge3-170
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=5)
#-- edge3-171
A <- data.frame(id=1:2,v=3:4)
merge(A, A, by=c(5,6))
#-- edge3-172
f <- factor(c("u","v"))
f[[0]] <- "zz"
#-- edge3-173
f <- factor(c("u","v"))
f[[-1]] <- "zz"
f
#-- edge3-174
f <- factor(c("u","v"))
f[[0]] <- "u"
#-- edge3-175
f <- factor(c("u","v","u"))
f[[-1]] <- "zz"
#-- edge3-176
x <- c(1,2,3)
x[[1]] <- NULL
#-- edge3-177
x <- c(1,2,3)
x[[5]] <- NULL
#-- edge3-178
x <- c(1,2,3)
x[[0]] <- NULL
#-- edge3-179
x <- c(1,2,3)
x[["a"]] <- NULL
#-- edge3-180
x <- c(1,2,3)
x[[integer()]] <- NULL
#-- edge3-181
x <- c(1,2,3)
x[[1]] <- 1:2
#-- edge3-182
attributes(data.frame(list()))
attributes(data.frame(t(data.frame(a=integer()))))
attributes(data.frame(matrix(0,2,0)))
attributes(as.data.frame(matrix(0,2,0)))
attributes(as.data.frame(list()))
attributes(as.data.frame(NULL))
which(c(a=TRUE), arr.ind=TRUE)
#-- edge3-183
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[2,,drop=TRUE]
#-- edge3-184
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[c(2,5),]
d[2,]
#-- edge3-185
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[5,c("s","l")]
#-- edge3-186
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[5,"l"]
#-- edge3-187
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[5,"s"]
#-- edge3-188
f <- factor(c(a="u",b="v"))
f[4] <- "u"
attributes(f)
f[["b"]] <- "u"
attributes(f)
#-- edge3-189
r <- mtcars[0,]
for (n in rownames(mtcars)[1:3]) r[nrow(r)+1,] <- mtcars[n,]
r[,1:3]
#-- edge3-190
d <- data.frame(id=1:3,g=c("a","b","a"))
o <- d[0,]
for (i in 3:1) o[nrow(o)+1,] <- d[i,]
o
str(o)
rowSums(o["id"])
merge(o,d)
o[order(o$id),]
#-- edge3-191
d <- data.frame(a=1:3,s=c("x",NA,"z"))
d$l <- list(1,"b",2)
d[5,,drop=TRUE]
d[c(NA,7),"l"]
d[c("q","r"),c("l","s","l")]
head(d[9,])
d[5,]$l
#-- edge3-192
as.data.frame(list(),row.names=NULL)
attributes(as.data.frame(list(a=1)))
#-- edge4-193
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
f <- data.frame(a=2:3,b=c("x","y"))[0,]
g <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))
attributes(transform(e,a=NULL))
attributes(transform(e,z=a))
attributes(transform(e,a=NULL,z=b))
attributes(transform(f,a=NULL))
attributes(transform(g,a=NULL))
attributes(transform(g,a=1))
#-- edge4-194
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
attributes(within(e,z <- a))
#-- edge4-195
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
g <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))
attributes(transform(g))
attributes(transform(e))
attributes(within(e,rm(a)))
attributes(subset(e,TRUE))
attributes(e[1])
attributes(rbind(e,e))
attributes(rbind(e,g))
attributes(rbind(g,e))
attributes(unique(e))
attributes(na.omit(e))
attributes(head(e))
attributes(merge(e,g))
attributes(e[order(e$a),])
attributes(cbind(e,e))
attributes(cbind(e))
attributes(as.data.frame(e))
attributes(data.frame(e,row.names=NULL))
#-- edge4-196
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
d <- e
d$a <- NULL
attributes(d)
d <- e
d$z <- integer()
attributes(d)
d <- e
d[["z"]] <- character()
attributes(d)
#-- edge4-197
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
d <- e
d["a"] <- list(numeric())
attributes(d)
d <- e
row.names(d) <- NULL
attributes(d)
d <- e
names(d) <- c("u","v")
attributes(d)
#-- edge4-198
e <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))[0,]
g <- data.frame(a=2:3,b=c("x","y"),row.names=c("p","q"))
attributes(stack(e["a"]))
attributes(e[e$a>1,])
attributes(aggregate(a~b,g,sum))
