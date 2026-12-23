# Rill corpus: subscripts, values and names of data frame assignment; cor() with missing values; merge() keys; what a function's result shows. Each case runs in a fresh R session; its
# recorded output is test_84.out.json (run.py --regen).
#-- hold1-1
d <- data.frame(a=1:2,b=3:4)
d[1,]<-factor("red")
d
#-- hold1-2
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,1]<-factor("red")
d
s(d)
#-- hold1-3
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1:2,1]<-factor("red")
d
s(d)
#-- hold1-4
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1]<-factor(c("u","v"))
s(d)
#-- hold1-5
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1]<-factor(c("u","v"))
s(d)
#-- hold1-6
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1:2]<-factor(c("u","v"))
s(d)
#-- hold1-7
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[["a"]]<-factor(c("u","v"))
s(d)
#-- hold1-8
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,]<-as.Date("2020-01-01")
s(d)
#-- hold1-9
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,1]<-as.Date("2020-01-01")
s(d)
#-- hold1-10
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1:2]<-factor("y")
s(d)
#-- hold1-11
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1:2]<-as.Date("2020-01-01")
s(d)
#-- hold1-12
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1]<-as.Date("2020-01-01")
s(d)
#-- hold1-13
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1]<-as.Date("2020-01-01")
s(d)
#-- hold1-14
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1:2]<-as.Date("2020-01-01")
s(d)
#-- hold1-15
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d["n"]<-factor("y")
s(d)
#-- hold1-16
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[c("n","m")]<-factor("y")
s(d)
#-- hold1-17
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[c("n","m")]<-as.Date("2020-01-01")+0:1
s(d)
#-- hold1-18
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,"n"]<-as.Date("2020-01-01")
s(d)
#-- hold1-19
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[3,]<-factor("q")
s(d)
#-- hold1-20
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[3,"a"]<-as.Date("2020-01-01")
s(d)
#-- hold1-21
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1,]<-factor("v")
s(f)
#-- hold1-22
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1,"f"]<-factor("v")
s(f)
#-- hold1-23
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[,"f"]<-factor(c("v","w"))
s(f)
#-- hold1-24
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1:2,"f"]<-factor(c("v","u"),levels=c("v","u"))
s(f)
#-- hold1-25
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1:2,"f"]<-c("v","u")
s(f)
#-- hold1-26
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1,]<-list("v",9L)
s(f)
#-- hold1-27
s <- function(x) str(x)
f<-data.frame(f=factor(c("u","v")),n=1:2)
f[1,]<-f[2,]
s(f)
#-- hold1-28
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,]<-data.frame(a=factor("z"),b=2)
s(d)
#-- hold1-29
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1:2]<-matrix(5:8,2)
s(d)
#-- hold1-30
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1:2]<-matrix(5:8,2)
s(d)
#-- hold1-31
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,]<-matrix(5:6,1)
s(d)
#-- hold1-32
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1:2,1]<-matrix(5:6,2)
s(d)
#-- hold1-33
tryCatch({
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[,1:2]<-integer()
s(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-34
tryCatch({
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,]<-integer()
s(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-35
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[1,1]<-integer()
s(d)
#-- hold1-36
tryCatch({
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d[["a"]]<-integer()
s(d)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-37
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
d$a<-integer()
s(d)
#-- hold1-38
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[1,1]<-4:6
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-39
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[,1]<-4:6
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-40
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[1:2,1]<-4:6
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-41
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[,1:2]<-1:3
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-42
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[1]<-1:3
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-43
d <- data.frame(a=1:2,b=3:4)
d[,4:3]<-5:8
d
#-- hold1-44
d <- data.frame(a=1:2,b=3:4)
d[4:3]<-list(1,2)
d
#-- hold1-45
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[c(5,3)]<-1
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-46
d <- data.frame(a=1:2,b=3:4)
d[1,4:3]<-5:6
d
#-- hold1-47
d <- data.frame(a=1:2,b=3:4)
d[,c(3,1)]<-5:8
d
#-- hold1-48
d <- data.frame(a=1:2,b=3:4)
d[c(0,1),]<-7
d
#-- hold1-49
d <- data.frame(a=1:2,b=3:4)
d[0,]<-7
d
#-- hold1-50
d <- data.frame(a=1:2,b=3:4)
d[1.5,]<-7
d
#-- hold1-51
d <- data.frame(a=1:2,b=3:4)
d[,1.5]<-7
d
#-- hold1-52
d <- data.frame(a=1:2,b=3:4)
d[-1.5,]<-7
d
#-- hold1-53
d <- data.frame(a=1:2,b=3:4)
d[,-1.5]<-7
d
#-- hold1-54
d <- data.frame(a=1:2,b=3:4)
d[-1,]<-7
d
#-- hold1-55
d <- data.frame(a=1:2,b=3:4)
d[-1]<-7
d
#-- hold1-56
d <- data.frame(a=1:2,b=3:4)
d[,-(1:2)]<-7
d
#-- hold1-57
d <- data.frame(a=1:2,b=3:4)
d[-(1:2),]<-7
d
#-- hold1-58
d <- data.frame(a=1:2,b=3:4)
d[-5,]<-7
d
#-- hold1-59
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[c(TRUE,NA),]<-7
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-60
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[c(TRUE,NA),1]<-7
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-61
d <- data.frame(a=1:2,b=3:4)
d[TRUE]<-7
d
#-- hold1-62
d <- data.frame(a=1:2,b=3:4)
d[FALSE]<-7
d
#-- hold1-63
tryCatch({
d <- data.frame(a=1:2,b=3:4)
d[NA,1]<-7
d
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold1-64
d <- data.frame(a=1:2,b=3:4)
s <- function(x) str(x)
class(data.frame(list(d=data.frame(a="x")),stringsAsFactors=TRUE)$a)
s(data.frame(list(a="x"),stringsAsFactors=TRUE))
s(data.frame(data.frame(a="x"),b="y",stringsAsFactors=TRUE))
s(data.frame(list(d=list(a="x")),stringsAsFactors=TRUE))
s(data.frame(list(d=data.frame(a="x"),e="z"),stringsAsFactors=TRUE))
#-- hold2-65
d <- data.frame(a=1:2,b=3:4)
d[matrix(c(-1,1),1,2)]
#-- hold2-66
d <- data.frame(a=1:2,b=3:4)
d[matrix(c(5,1),1,2)]
#-- hold2-67
d <- data.frame(a=1:2,b=3:4)
d[matrix(c(NA,1),1,2)]
d[matrix(c(0,1),1,2)]
d[matrix(c(1.9,1.9),1,2)]
d[matrix(c(NaN,1),1,2)]
d[Inf,]
d[1e12,]
#-- hold2-68
d <- data.frame(a=1:2,b=3:4)
d[Inf]
#-- hold2-69
d <- data.frame(a=1:2,b=3:4)
d[1,c(TRUE,NA)]
#-- hold2-70
d <- data.frame(a=1:2,b=3:4)
d[c(FALSE,NA)]
#-- hold2-71
d <- data.frame(a=1:2,b=3:4)
d[,c(FALSE,NA)]
#-- hold2-72
d <- data.frame(a=1:2,b=3:4)
d[1,NA]
#-- hold2-73
d <- data.frame(a=1:2,b=3:4)
d[NA]
#-- hold2-74
d <- data.frame(a=1:2,b=3:4)
d[,NA]
#-- hold2-75
d <- data.frame(a=1:2,b=3:4)
d[2.9,]
d[NaN,]
d[[Inf]]
d[1,c(FALSE,NA)]
d[1,NA_integer_]
d[1,c(FALSE,FALSE)]
#-- hold2-76
d <- data.frame(a=1:2,b=3:4)
d[1,c(FALSE,NA),drop=FALSE]
#-- hold2-77
m <- merge(data.frame(k=c(0.1+0.2,1),v=1:2),data.frame(k=c(0.3,1),w=1:2))
m
m$k == 0.3
#-- hold2-78
t<-as.Date("2020-01-01")
s <- function(x) str(x)
nrow(merge(data.frame(k=t+c(0,.5)),data.frame(k=t)))
merge(data.frame(k=t+c(0,.5),v=1:2),data.frame(k=t,w=1))
merge(data.frame(k=c(1,2),v=1:2),data.frame(k=1:2,w=1:2))
s(merge(data.frame(k=1:2,v=1:2),data.frame(k=c(1,2.5),w=1:2),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k="b"),all.y=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k="b"),all.x=TRUE))
#-- hold2-79
s <- function(x) str(x)
s(merge(data.frame(k=factor("a")),data.frame(k="b"),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k="b")))
s(merge(data.frame(k=factor("a")),data.frame(k="a")))
s(merge(data.frame(k="b"),data.frame(k=factor("a")),all.y=TRUE))
s(merge(data.frame(k="b"),data.frame(k=factor("a")),all=TRUE))
s(merge(data.frame(k="a"),data.frame(k=factor("a"))))
#-- hold2-80
s <- function(x) str(x)
s(merge(data.frame(k=factor("a")),data.frame(k=factor("b")),all.y=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=factor("b")),all.x=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=factor("b")),all=TRUE))
s(merge(data.frame(k=factor(c("a","b"))),data.frame(k=factor(c("b","c")))))
s(merge(data.frame(k=factor(c("a","b"))),data.frame(k=factor(c("b","c"))),all=TRUE))
s(merge(data.frame(k=factor(c("a","b"))),data.frame(k=factor(c("b","c"))),all.x=TRUE))
#-- hold2-81
s <- function(x) str(x)
s(merge(data.frame(k=factor(c("a","b"))),data.frame(k=factor(c("b","c"))),all.y=TRUE))
s(merge(data.frame(k=factor(c("a","b")),j=1:2),data.frame(k=c("b","c"),j=2:3),all=TRUE))
s(merge(data.frame(k=factor(c("a","b")),j=1:2),data.frame(k=factor(c("b","c")),j=2:3),all=TRUE))
s(merge(data.frame(k=c(TRUE,FALSE)),data.frame(k=1L),all=TRUE))
s(merge(data.frame(k=c(NA,1)),data.frame(k=c(NA,2)),all=TRUE))
s(merge(data.frame(k=factor(c(NA,"a"))),data.frame(k=c(NA,"b")),all=TRUE))
#-- hold2-82
t<-as.Date("2020-01-01")
s <- function(x) str(x)
s(merge(data.frame(k=1:2,f=factor(c("u","v"))),data.frame(k=2:3,g=t+0:1),all=TRUE))
#-- hold3-83
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=t+c(0,.5)),data.frame(k=t)))
s(merge(data.frame(k=t),data.frame(k=t+1),all.y=TRUE))
s(merge(data.frame(k=1:2),data.frame(k=3.5),all.y=TRUE))
s(merge(data.frame(k=1.5),data.frame(k=3L),all.y=TRUE))
s(merge(data.frame(k=TRUE),data.frame(k=3L),all.y=TRUE))
s(merge(data.frame(k=2.5),data.frame(k=TRUE),all.y=TRUE))
#-- hold3-84
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=factor("a",levels=c("z","a"))),data.frame(k=factor("b",levels=c("q","b"))),all.y=TRUE))
s(merge(data.frame(k=factor("a"),j=1),data.frame(k=factor("b"),j=1),all.y=TRUE))
s(merge(data.frame(k=factor("a"),j=1),data.frame(k="b",j=1),all.y=TRUE))
s(merge(data.frame(k=factor("a"),v=1),data.frame(k="b",w=2),all.y=TRUE))
s(merge(data.frame(k=factor("a",ordered=TRUE)),data.frame(k=factor("b")),all.y=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=factor("b",ordered=TRUE)),all.y=TRUE))
#-- hold3-85
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(3,1),1,2)]
#-- hold3-86
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(1,3),1,2)]
#-- hold3-87
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=factor(character())),data.frame(k="b"),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=character()),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=character())))
s(merge(data.frame(k=character()),data.frame(k=factor("a"))))
s(merge(data.frame(k=integer()),data.frame(k=2.5),all=TRUE))
d[matrix(c(1,NA),1,2)]
#-- hold3-88
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(0,1,1,2),2,2)]
d[matrix(c(1.7,2.2),1,2)]
(1:3)[Inf]
(1:3)[1e12]
(1:3)[c(-1,-1e12)]
(1:3)[-Inf]
#-- hold3-89
d<-data.frame(a=1:2,b=3:4)
d[1,c(NA,NA)]
#-- hold3-90
d<-data.frame(a=1:2,b=3:4)
d[1,c(NA,TRUE)]
#-- hold3-91
d<-data.frame(a=1:2,b=3:4)
d[,c(TRUE,NA)]
#-- hold3-92
d<-data.frame(a=1:2,b=3:4)
d[1,c(TRUE,FALSE,TRUE)]
#-- hold3-93
d<-data.frame(a=1:2,b=3:4)
d[,c(FALSE,FALSE,TRUE)]
#-- hold3-94
d<-data.frame(a=1:2,b=3:4)
d[1,c(NA,FALSE)]
d[1:2,c(FALSE,NA)]
d[1,c(FALSE,FALSE,TRUE)]
d[1,c(FALSE,FALSE,NA)]
d[1,FALSE]
d[1,c(0,NA)]
#-- hold3-95
d<-data.frame(a=1:2,b=3:4)
d[1,3:4]
#-- hold3-96
d<-data.frame(a=1:2,b=3:4)
d[1,c(NA,0)]
d[1,c(0,3)]
d[1,c(3,0)]
d[1,0]
d[1,-3]
d[1,c(-1,-2)]
#-- hold3-97
d<-data.frame(a=1:2,b=3:4)
d[1,c("a","z")]
#-- hold3-98
d<-data.frame(a=1:2,b=3:4)
d[1,c("z",NA)]
#-- hold3-99
d<-data.frame(a=1:2,b=3:4)
d[1,character()]
d[1,NULL]
d[,NULL]
d[1,1.9]
d[1,2.9]
d[1,3.1]
#-- hold3-100
d<-data.frame(a=1:2,b=3:4)
d[0.5,]
d[1,0.5]
d[,0.5]
d[,-0.5]
d[-0.5,]
d[-1.9,]
#-- hold3-101
d<-data.frame(a=1:2,b=3:4)
d[,1e12]
#-- hold3-102
d<-data.frame(a=1:2,b=3:4)
d[1e12]
#-- hold3-103
d<-data.frame(a=1:2,b=3:4)
d[[1e12]]
#-- hold3-104
d<-data.frame(a=1:2,b=3:4)
{d[FALSE,]<-0;names(attributes(d))}
#-- hold3-105
d<-data.frame(a=1:2,b=3:4)
{d[1,]<-0;names(attributes(d))}
#-- hold3-106
d<-data.frame(a=1:2,b=3:4)
{d[0,1]<-0;names(attributes(d))}
#-- hold3-107
d<-data.frame(a=1:2,b=3:4)
{d[,1]<-0;names(attributes(d))}
#-- hold3-108
d<-data.frame(a=1:2,b=3:4)
{d[1]<-0;names(attributes(d))}
#-- hold3-109
d<-data.frame(a=1:2,b=3:4)
{d[["a"]]<-0;names(attributes(d))}
#-- hold3-110
d<-data.frame(a=1:2,b=3:4)
{d$a<-0;names(attributes(d))}
#-- hold3-111
d<-data.frame(a=1:2,b=3:4)
{d$z<-0;names(attributes(d))}
#-- hold3-112
d<-data.frame(a=1:2,b=3:4)
{d[3,]<-0;names(attributes(d))}
#-- hold3-113
d<-data.frame(a=1:2,b=3:4)
{d[FALSE,1]<-9;d}
#-- hold3-114
d<-data.frame(a=1:2,b=3:4)
{d[integer(),2]<-9;d}
#-- hold3-115
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
{d[d$a>5,]<-NA;s(d)}
#-- hold3-116
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
{d[d$a>5,"b"]<-"x";s(d)}
#-- hold3-117
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
{d[FALSE,]<-list();s(d)}
#-- hold3-118
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
{d[FALSE,]<-1:3;s(d)}
#-- hold3-119
{m<-matrix(1:4,2);m[c(NA,1),1]<-1:3;m}
#-- hold3-120
{m<-matrix(1:4,2);m[c(NA,1),1]<-1:2;m}
#-- hold3-121
{m<-matrix(1:4,2);m[c(NA,1),1]<-9L;m}
#-- hold3-122
{m<-matrix(1:4,2);m[1,c(NA,1)]<-1:3;m}
#-- hold3-123
{m<-matrix(1:4,2);m[c(NA,1),]<-1:3;m}
#-- hold3-124
{m<-matrix(1:4,2);m[c(NA,1),1]<-integer();m}
#-- hold3-125
{m<-matrix(1:4,2);m[c(NA,TRUE),1]<-1:3;m}
#-- hold3-126
{m<-matrix(1:4,2);m[c(NA,TRUE),1]<-1:2;m}
#-- hold3-127
{m<-matrix(1:4,2);m[1:2,1]<-1:3;m}
#-- hold3-128
tryCatch({
{m<-matrix(1:4,2);m[c("a","b"),1]<-1:3;m}
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold3-129
tryCatch({
{m<-matrix(1:4,2);m[3,1]<-1:3;m}
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold3-130
{x<-1:3;x[c(NA,1)]<-1:3;x}
#-- hold3-131
{x<-1:3;x[c(NA,1)]<-1:2;x}
#-- hold3-132
{x<-1:3;x[c(NA,1)]<-9L;x}
#-- hold3-133
{x<-1:3;x[c(NA,1)]<-integer();x}
#-- hold3-134
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(3,NA),1,2)]
#-- hold3-135
d<-data.frame(a=1:2,b=3:4)
d[-1e12,]
d[c(1,1e12),1]
d[[1.9]]
d[[2,1.9]]
d[matrix(c(NA,3),1,2)]
d[matrix(c(0,3),1,2)]
#-- hold3-136
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(3,0),1,2)]
#-- hold3-137
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(0,1,1,5),2,2)]
#-- hold3-138
d<-data.frame(a=1:2,b=3:4)
d[matrix(c(NA,-1),1,2)]
d[matrix(c(0,-1),1,2)]
d[matrix(c(0,NA),1,2)]
d[matrix(c(NA,0),1,2)]
d[matrix(c(1,0,1,1),2,2)]
data.frame(a=1:2)[1,NA]
#-- hold3-139
data.frame(a=1:2)[1,c(TRUE,TRUE)]
#-- hold3-140
d<-data.frame(a=1:2,b=3:4)
data.frame(a=1:2)[1,TRUE]
data.frame(a=1:2)[1,c(FALSE,TRUE)]
data.frame(a=1:2)[1,c(FALSE,FALSE)]
d[1,c(0,NaN)]
d[1,c(0,Inf)]
d[1,c(0,-Inf)]
#-- hold3-141
{m<-matrix(1:6,2);m[-1,-1]<-9L;m}
#-- hold3-142
{m<-matrix(1:6,2);m[c(-1,0),-1]<-9L;m}
#-- hold3-143
{m<-matrix(1:6,2);m[-1,]<-1:3;m}
#-- hold3-144
d<-data.frame(a=1:2,b=3:4)
{d["n"]<-0;d[,c("p","q")]<-1:4;d}
#-- hold3-145
d<-data.frame(a=1:2,b=3:4)
d[1,c(0,0.5,3)]
d[1,c(0.5,1.5)]
#-- hold4-146
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
s(data.frame(list(d=data.frame(a="x"),b="y"),stringsAsFactors=TRUE))
s(data.frame(list(a="x"),stringsAsFactors=TRUE))
s(data.frame(d=data.frame(a="x"),stringsAsFactors=TRUE))
s(data.frame(data.frame(a="x"),b="y",stringsAsFactors=TRUE))
s(data.frame(list(a="x",l=list(b="y")),stringsAsFactors=TRUE))
s(as.data.frame(list(d=data.frame(a="x")),stringsAsFactors=TRUE))
#-- hold4-147
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
s(as.data.frame(list(a="x"),stringsAsFactors=TRUE))
s(data.frame(list(d=data.frame(a="x")),stringsAsFactors=FALSE))
s(data.frame(matrix(c("a","b"),1),stringsAsFactors=TRUE))
s(data.frame(list(matrix(c("a","b"),1)),stringsAsFactors=TRUE))
s(data.frame(list(list(d=data.frame(a="x"))),stringsAsFactors=TRUE))
s(data.frame(list(d=data.frame(a="x",n=1),e=data.frame(a="z")),stringsAsFactors=TRUE))
#-- hold4-148
cor(data.frame(x=1e16+c(0,2,2),y=1:3),use="pairwise.complete.obs")
cov(data.frame(x=1e16+c(0,2,2),y=1:3),use="pairwise.complete.obs")
cor(data.frame(x=1e16+c(0,2,2),y=1:3))
cov(data.frame(x=1e16+c(0,2,2),y=1:3))
cov(data.frame(x=1e16+c(0,2,2),y=1:3),use="complete.obs")
cov(1e16+c(0,2,2),1:3,use="pairwise.complete.obs")
#-- hold4-149
cov(1e16+c(0,2,2),1:3)
cor(1e16+c(0,2,2),1:3,use="pairwise.complete.obs")
print(cov(data.frame(x=c(1/3,.7,NA,9.1),y=c(.1,.2,.3,.45)),use="pairwise.complete.obs"),digits=17)
print(cor(data.frame(x=c(1/3,.7,NA,9.1),y=c(.1,.2,.3,.45)),use="pairwise.complete.obs"),digits=17)
print(cor(data.frame(x=c(1/3,.7,5,9.1),y=c(.1,.2,.3,.45)),use="pairwise.complete.obs"),digits=17)
print(cov(data.frame(x=c(1/3,.7,5,9.1),y=c(.1,.2,.3,.45)),use="pairwise"),digits=17)
#-- hold4-150
print(cov(mtcars[1:3],use="pairwise"),digits=17)
print(cor(mtcars[1:3],use="pairwise"),digits=17)
print(cor(airquality[1:4],use="pairwise"),digits=17)
print(cov(airquality[1:4],use="pairwise"),digits=17)
print(cor(as.matrix(airquality[1:4]),use="pairwise"),digits=17)
print(cor(iris[1:4],use="pairwise"),digits=17)
#-- hold4-151
cor(data.frame(x=c(Inf,1)),use="pairwise.complete.obs")
cor(data.frame(x=c(Inf,1,2),y=1:3),use="pairwise.complete.obs")
cor(data.frame(x=c(Inf,1,2),y=1:3))
cov(data.frame(x=c(Inf,1,2),y=1:3))
cov(data.frame(x=c(Inf,1,2),y=1:3),use="pairwise.complete.obs")
cor(data.frame(x=c(Inf,1,2),y=1:3),use="complete.obs")
#-- hold4-152
cor(data.frame(x=c(1,1),y=1:2),use="pairwise.complete.obs")
#-- hold4-153
cor(data.frame(x=c(1,1),y=1:2))
#-- hold4-154
cor(data.frame(x=c(Inf,1,2),y=1:3),use="na.or.complete")
cor(data.frame(x=c(Inf,1,2),y=1:3),use="all.obs")
cor(c(Inf,1,2),1:3)
cor(c(Inf,1,2),1:3,use="pairwise")
cor(data.frame(x=c(1,NA),y=1:2),use="pairwise.complete.obs")
cor(data.frame(x=c(NaN,1,2),y=1:3),use="pairwise.complete.obs")
#-- hold4-155
cor(data.frame(x=c(NA_real_,NA),y=1:2),use="pairwise.complete.obs")
cov(data.frame(x=c(NA_real_,NA),y=1:2),use="pairwise.complete.obs")
cor(data.frame(x=1),use="pairwise.complete.obs")
cor(data.frame(x=1))
cor(data.frame(x=1e308*c(1,-1),y=1:2),use="pairwise")
cor(data.frame(x=1e-200*c(1,2,4),y=1:3),use="pairwise")
#-- hold4-156
cor(data.frame(x=1e-200*c(1,2,4),y=1:3))
#-- hold4-157
cor(data.frame(x=c(NA,NA),y=c(1,2)),use="complete.obs")
#-- hold4-158
cor(data.frame(x=c(1,NA),y=c(1,2)),use="all.obs")
#-- hold4-159
cor(data.frame(x=c(1,NA,3),y=3:1,z=c(2,5,NA)),use="everything")
cor(data.frame(x=c(1,NA,3),y=3:1,z=c(2,5,NA)),use="complete.obs")
cor(data.frame(x=c(1,NA,3),y=3:1,z=c(2,5,NA)),use="na.or.complete")
cor(data.frame(x=c(1,NA,3,7),y=c(4,3:1),z=c(2,5,NA,1)),use="pairwise")
cor(data.frame(x=c(NA,NA),y=c(1,2)),use="na.or.complete")
dim(unstack(data.frame(x=1:3,g=factor(rep(NA,3),levels=c("a","b")))))
#-- hold4-160
s<-function(x){str(x);invisible()}
unstack(data.frame(x=1:3,g=factor(rep(NA,3),levels=c("a","b"))))
s(unstack(data.frame(x=1:3,g=factor(rep(NA,3),levels=c("a","b")))))
s(unstack(data.frame(x=1:3,g=factor(rep(NA,3)))))
s(unstack(data.frame(x=1:3,g=factor(c("a","a","a"),levels=c("a","b")))))
s(unstack(data.frame(x=1:2,g=factor(c("a","c"),levels=c("a","b","c")))))
s(unstack(data.frame(x=1:3,g=factor(c("a",NA,"a")))))
#-- hold4-161
d<-data.frame(a=1:2,b=3:4)
s<-function(x){str(x);invisible()}
s(unstack(data.frame(x=1:4,g=c("a","b","a","b"))))
s(unstack(data.frame(x=1:3,g=c("a","b","a"))))
s(unstack(data.frame(x=1:3,g=NA)))
s(unstack(data.frame(x=1,g="a")))
s(unstack(data.frame(x=1:2,g=c("a","b"))))
s(data.frame(list(a="x",m=matrix(c("a","b","c","d"),2)),stringsAsFactors=TRUE))
#-- hold4-162
s<-function(x){str(x);invisible()}
s(data.frame(list(a="x",e=data.frame(z=c("p","q"))),b=c("u","v"),stringsAsFactors=TRUE))
s(data.frame(a=c("x",NA),list(b=c(NA,"q")),stringsAsFactors=TRUE))
s(data.frame(table(c("u","v")),stringsAsFactors=TRUE))
s(as.data.frame(matrix(c("u","v"),2),stringsAsFactors=TRUE))
s(data.frame(list(a="x"),b=1:2,stringsAsFactors=TRUE))
s(data.frame(list(a=c(u="x",v="y")),stringsAsFactors=TRUE))
#-- hold4-163
s<-function(x){str(x);invisible()}
s(data.frame(list(a=character()),stringsAsFactors=TRUE))
s(data.frame(matrix(character(),0,2),stringsAsFactors=TRUE))
data.frame(matrix(c("b","a","b","a"),2,dimnames=list(c("r","s"),NULL)),stringsAsFactors=TRUE)
#-- merge-tied-rows
merge(data.frame(k = rep(1:3, 3), v = 1:9), data.frame(k = 1:3, w = 4:6))$v
#-- merge-tied-rows-unsorted
merge(data.frame(k = rep(1:3, 3), v = 1:9), data.frame(k = 1:3, w = 4:6), sort = FALSE)$v
