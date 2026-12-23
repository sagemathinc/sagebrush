# Rill corpus: new columns named by their values; assignments that select nothing; attributes math and na.omit() keep. Each case runs in a fresh R session; its
# recorded output is test_86.out.json (run.py --regen).
#-- hold9-1
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=1,b=2);names(within(d,z<-1)$y)}
#-- hold9-2
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=1,b=2);names(within(d,y<-y)$y)}
#-- hold9-3
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=1,b=2);names(within(d,z<-y)$z)}
#-- hold9-4
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=1,b=2);names(within(d,{})$y)}
#-- hold9-5
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=1,b=2);names(within(d,rm(a))$y)}
#-- hold9-6
names(attributes(model.frame(mpg~wt,mtcars)[,]))
names(attributes(model.frame(mpg~wt,mtcars)[,,drop=FALSE]))
names(attributes(model.frame(mpg~wt,mtcars)[1:2,]))
names(attributes(na.omit(data.frame(a=c(1,NA),b=1:2))[,]))
names(attributes(na.omit(data.frame(a=c(1,NA),b=1:2))[1,]))
names(attributes(na.omit(data.frame(a=c(1,NA),b=1:2))[1:2]))
#-- hold9-7
names(attributes(na.omit(data.frame(a=c(1,NA),b=1:2))[,1:2]))
names(attributes(expand.grid(x=1:2,y=3:4)[,,drop=FALSE]))
names(attributes(expand.grid(x=1:2,y=3:4)[,,drop=TRUE]))
names(as.data.frame(table(a=1:2),responseName="my n"))
names(as.data.frame(table(a=1:2),responseName="a"))
names(as.data.frame(table(a=1:2),responseName="if"))
#-- hold9-8
names(as.data.frame(table(`if`=1:2)))
names(as.data.frame(table(Var1=1:2,3:4)))
names(as.data.frame(table(1:2,Var1=3:4)))
names(data.frame(table("a b"=1:2)))
names(data.frame(x=1,table("a b"=1)))
names(data.frame(table("a b"=1:2),check.names=FALSE))
#-- hold9-9
t<-as.Date("2020-01-01")
names(data.frame(t=table(Freq=1:2),check.names=FALSE))
names(data.frame(table(Freq=1:2),check.names=FALSE))
names(as.data.frame(table(a_b=1:2,`1`=1:2)))
names(as.data.frame(table(mtcars$cyl,mtcars$gear)))
names(transform(data.frame(c.u=1:2),c=list(u=1:2,v=2:3)))
names(transform(data.frame(a=1:2),c=list(u=1:2,u=2:3)))
#-- hold9-10
d<-data.frame(a=1:2,b=3:4)
names(transform(data.frame(a=1:2),c=list("p q"=1:2)))
names(transform(data.frame(a=1:2),c=list(1:2)))
names(transform(data.frame(a=1:2),c=list("a b"=1:2,3)))
names(transform(data.frame(a=1:2),c=matrix(1:4,2,dimnames=list(NULL,c("a b","c d")))))
names(transform(data.frame(a=1:2),c=matrix(1:4,2,dimnames=list(NULL,c("u","u")))))
names(transform(data.frame(a=1:2),a=3,c=list("p q"=1:2,3)))
#-- hold9-11
tryCatch({
d<-data.frame(a=1:2,b=3:4)
names(transform(data.frame(a=1:2),c=data.frame(),d=1:2))
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- hold9-12
{x<-1;f<-function(x){x;identity(x)};f(invisible(1))}
#-- hold9-13
{f<-function(x)c(x);f(invisible(1))}
#-- hold9-14
{f<-function(x)identity(x+1);f(invisible(1))}
#-- hold9-15
{x<-invisible(1);identity(x)}
#-- hold9-16
d<-data.frame(a=1:2,b=3:4)
names(transform(data.frame(a=1:2),c=list(1:2,2:3),d=1))
names(transform(data.frame(a=1:2),c=data.frame(a=1:2)))
names(transform(data.frame(a=1:2),c=data.frame(a=1:2,b=1)))
identity(if(TRUE)invisible(1))
identity({invisible(1)})
identity((invisible(1)))
#-- hold9-17
identity(message("a"))
#-- hold9-18
identity(identity(invisible(1)))
identity(I(invisible(1)))
identity(print("a"))
identity(suppressWarnings(invisible(1)))
identity(c(invisible(1)))
identity(function(x)x)(2)
#-- hold9-19
identity(y<-print(2))
#-- hold9-20
identity({y<-1;y})
#-- hold9-21
identity({y<-1})
#-- hold9-22
identity(x=print(1))
identity(for(i in 1)i)
identity(NULL)
identity(options(digits=4))
identity(set.seed(1))
identity(assign("q",1))
#-- hold9-23
{f<-function()invisible(3);identity(f())}
#-- hold9-24
{f<-function()3;identity(f())}
#-- hold9-25
{f<-function()print(3);identity(f())}
#-- hold9-26
{f<-function(){cat("a\n")};identity(f())}
#-- hold9-27
{f<-function(x)print(x);f(identity(4))}
#-- hold9-28
d<-data.frame(a=1:2,b=3:4)
identity(sapply(1:2,print))
identity(str(1))
identity(plot)|>class()
identity(rm(d))
identity(invisible(3))+1
identity(print(d))
#-- hold9-29
I(y<-1)
#-- hold9-30
{f<-function(x)I(x);f(invisible(1))}
#-- hold9-31
do.call(identity,list(print(1)))
do.call("identity",list(invisible(1)))
sapply(1,identity)
identity(try(invisible(1)))
identity(try(print(1)))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("a","a.1"),NULL))))
#-- hold9-32
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("a","a","a b"),NULL))))
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("a.b","a b","a b"),NULL))))
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("a.b","a b","x"),NULL))))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("1","1"),NULL)),row.names=NULL))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("1","1"),NULL)),row.names=c("p","q")))
as.data.frame(matrix(1:2,2,dimnames=list(c("1","1"),NULL)))
#-- holda-33
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[,3]<-v[1];d}
#-- holda-34
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[3]<-v[1];d}
#-- holda-35
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[3:4]<-v;d}
#-- holda-36
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[,3:4]<-v;d}
#-- holda-37
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[,4:3]<-v;d}
#-- holda-38
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[,2:3]<-v;d}
#-- holda-39
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[2:3]<-v[1];d}
#-- holda-40
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[3:4]<-v[1];d}
#-- holda-41
d<-data.frame(a=1:3,b=4:6)
{d[3]<-list(1:3);d}
#-- holda-42
d<-data.frame(a=1:3,b=4:6)
{d[3]<-list(q=1:3);d}
#-- holda-43
d<-data.frame(a=1:3,b=4:6)
{d[3:4]<-list(q=1:3,1);d}
#-- holda-44
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[3:6]<-v;d}
#-- holda-45
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[1:2,3]<-v[1:2,1,drop=FALSE];d}
#-- holda-46
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[1:2,3:4]<-v[1:2,];d}
#-- holda-47
d<-data.frame(a=1:3,b=4:6)
{d[1:2,3:4]<-list(1,q=2);d}
#-- holda-48
d<-data.frame(a=1:3,b=4:6)
{d[3]<-data.frame(a=1:3);d}
#-- holda-49
d<-data.frame(a=1:3,b=4:6)
{d[3:4]<-list(`a b`=1,`a b`=2);d}
#-- holda-50
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[,"z"]<-v[1];d}
#-- holda-51
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d["z"]<-v[1];d}
#-- holda-52
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[c("z","y")]<-v;d}
#-- holda-53
d<-data.frame(a=1:3,b=4:6)
{d[3]<-c(q=1,r=2,s=3);d}
#-- holda-54
d<-data.frame(a=1:3,b=4:6)
{d[3:4]<-matrix(1:6,3,dimnames=list(NULL,c("q","r")));d}
#-- holda-55
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[4,3]<-v[1,1,drop=FALSE];d}
#-- holda-56
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[-1]<-v[1];d}
#-- holda-57
d<-data.frame(a=1:3,b=4:6)
v<-data.frame(u=7:9,w=1)
{d[-(1:2)]<-v[1];d}
#-- holda-58
d<-data.frame(a=1:3,b=4:6)
{d[1,]<-NULL}
#-- holda-59
d<-data.frame(a=1:3,b=4:6)
{d[integer(),]<-NULL;names(attributes(d))}
#-- holda-60
tryCatch({
d<-data.frame(a=1:3,b=4:6)
t<-as.Date("2020-01-01")
{d$t<-t;d[1:2,c("a","t")]<-integer();d}
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- holda-61
stack(setNames(data.frame(a=1:2,b=3:4),c("x","x")))
stack(list(x=1:2,x=3))
stack(list(x=1:2,x=3,x.1=4))
stack(c(x=1,x=2))
unstack(data.frame(values=1:4,ind=factor(c("a b","a b","1","1"))))
unstack(data.frame(values=1:3,ind=factor(c("a b","a b","1"))))
#-- holda-62
unstack(data.frame(values=1:4,ind=c("if","if","TRUE","TRUE")))
str(as.data.frame(table(c("a","a"),dnn="q")))
str(data.frame(table(c("a","b")),stringsAsFactors=TRUE))
str(data.frame(table(c("a","b")),stringsAsFactors=FALSE))
str(data.frame(table(c("a","b"))))
str(data.frame(summary(data.frame(a=1:3))))
#-- holda-63
d<-data.frame(a=1:3,b=4:6)
{d[c(4,2,3)]<-data.frame(u=1:3,w=4:6,z=7:9);d}
#-- holda-64
d<-data.frame(a=1:3,b=4:6)
{d[c(4,3)]<-data.frame(u=1:3);d}
#-- holda-65
d<-data.frame(a=1:3,b=4:6)
{d[c(5,3,4)]<-list(u=1,7,z=9);d}
#-- holda-66
str(data.frame(x=1:2,table(c("a","b"))))
str(data.frame(summary(data.frame(a=1:3)),stringsAsFactors=TRUE))
str(as.data.frame(summary(data.frame(a=1:3))))
str(as.data.frame(summary(data.frame(a=1:3)),stringsAsFactors=TRUE))
#-- holdb-67
tryCatch({
cov(1:4,letters[1:4])
}, error = function(e) cat("an error\n"))
#-- holdb-68
cor(1:4,letters[1:4])
#-- holdb-69
tryCatch({
cov(letters[1:4],letters[1:4])
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- holdb-70
tryCatch({
cov(1:4,factor(1:4))
}, error = function(e) cat("an error\n"))
#-- holdb-71
cor(1:4,factor(1:4))
#-- holdb-72
tryCatch({
cov(1:4,1:4+0i)
}, error = function(e) cat("an error\n"))
#-- holdb-73
tryCatch({
cov(list(1,2),1:2)
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- holdb-74
cor(1:2,list(1,2))
#-- holdb-75
tryCatch({
t<-as.Date("2020-01-01")
cov(data.frame(x=t+1:3))
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- holdb-76
t<-as.Date("2020-01-01")
cor(data.frame(x=t+1:3))
#-- holdb-77
t<-as.Date("2020-01-01")
cor(data.frame(x=t+1:3),use="pairwise")
#-- holdb-78
tryCatch({
t<-as.Date("2020-01-01")
cov(data.frame(x=t+c(1,NA)),use="complete")
}, error = function(e) cat(conditionMessage(e), "\n"))
#-- holdb-79
var(1:3,letters[1:3])
#-- holdb-80
var(letters[1:3],1:3)
#-- holdb-81
d<-data.frame(a=1:3,b=4:6)
{d[,FALSE]<-1;d}
#-- holdb-82
d<-data.frame(a=1:3,b=4:6)
{d[FALSE]<-1;names(attributes(d))}
#-- holdb-83
d<-data.frame(a=1:3,b=4:6)
{d[FALSE]<-NULL;names(attributes(d))}
#-- holdb-84
d<-data.frame(a=1:3,b=4:6)
{d[,FALSE]<-NULL;names(attributes(d))}
#-- holdb-85
d<-data.frame(a=1:3,b=4:6)
{d[,integer()]<-1;names(attributes(d))}
#-- holdb-86
d<-data.frame(a=1:3,b=4:6)
{d[integer()]<-1;names(attributes(d))}
#-- holdb-87
d<-data.frame(a=1:3,b=4:6)
{d[character()]<-list(1);names(attributes(d))}
#-- holdb-88
d<-data.frame(a=1:3,b=4:6)
{d[1,integer()]<-1;names(attributes(d))}
#-- holdb-89
d<-data.frame(a=1:3,b=4:6)
{d[1,FALSE]<-1;names(attributes(d))}
#-- holdb-90
d<-data.frame(a=1:3,b=4:6)
{d[-(1:2)]<-NULL;names(attributes(d))}
#-- holdb-91
d<-data.frame(a=1:3,b=4:6)
{d[-(1:2)]<-1;names(attributes(d))}
#-- holdb-92
d<-data.frame(a=1:3,b=4:6)
{d[d$a>9,FALSE]<-1;names(attributes(d))}
#-- holdb-93
d<-data.frame(a=1:3,b=4:6)
{d$new<-NULL;names(attributes(d))}
#-- holdb-94
d<-data.frame(a=1:3,b=4:6)
{d[["new"]]<-NULL;names(attributes(d))}
#-- holdb-95
d<-data.frame(a=1:3,b=4:6)
{d["new"]<-NULL;names(attributes(d))}
#-- holdb-96
d<-data.frame(a=1:3,b=4:6)
{d["a"]<-NULL;names(attributes(d))}
#-- holdb-97
d<-data.frame(a=1:3,b=4:6)
{d$a<-NULL;names(attributes(d))}
#-- holdb-98
d<-data.frame(a=1:3,b=4:6)
{d[[9]]<-NULL;names(attributes(d))}
#-- holdc-99
x<-data.frame(k=1:2,v=3:4)
y<-data.frame(k=2:3,w=5:6)
n<-function(r)names(attributes(r))
n(merge(x,y,sort=FALSE))
n(merge(x,y))
n(merge(x,y,by=NULL))
n(merge(x,y,by=NULL,sort=FALSE))
n(merge(x,y,all.x=TRUE,sort=FALSE))
n(merge(x,y,all.y=TRUE,sort=FALSE))
#-- holdc-100
x<-data.frame(k=1:2,v=3:4)
y<-data.frame(k=2:3,w=5:6)
n<-function(r)names(attributes(r))
n(merge(x,data.frame(k=9),sort=FALSE))
n(merge(x,data.frame(k=9)))
n(merge(x[1,],y[1,]))
n(merge(cbind(x,j=1:2),cbind(y,j=1:2),sort=FALSE))
n(merge(cbind(x,j=1:2),cbind(y,j=1:2)))
n(merge(x,data.frame(k=2),by="k"))
#-- holdd-101
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d["n"]<-c(a=t,b=t);s(d)}
#-- holdd-102
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d[,"n"]<-c(a=t,b=t);s(d)}
#-- holdd-103
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d[,"w"]<-c(a=t,b=t);s(d)}
#-- holdd-104
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d["w"]<-c(a=t);s(d)}
#-- holdd-105
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d$n<-c(a=t);s(d)}
#-- holdd-106
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d[["n"]]<-c(a=t);s(d)}
#-- holdd-107
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d["n"]<-list(c(a=t,b=t));s(d)}
#-- holdd-108
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d["n"]<-factor(c(a="u",b="v"));s(d)}
#-- holdd-109
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d["n"]<-factor(c(a="u"));s(d)}
#-- holdd-110
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d["w"]<-factor(c(a="u",b="v"));s(d)}
#-- holdd-111
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d["n"]<-list(factor(c(a="u",b="v")));s(d)}
#-- holdd-112
d<-data.frame(w=1:2)
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
{d[1:2,"n"]<-c(a=t,b=t);s(d)}
#-- holdd-113
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d[1:2,"w"]<-factor(c(a="u",b="v"));s(d)}
#-- holdd-114
d<-data.frame(w=1:2)
s<-function(x){str(x);invisible()}
{d["n"]<-as.difftime(c(a=1,b=2),units="mins");s(d)}
#-- holdd-115
s<-function(x){str(x);invisible()}
s(as.data.frame(matrix(c("a","b"),2,dimnames=list(c("r","r"),NULL))))
s(as.data.frame(matrix(1:2,2,dimnames=list(c("r","r"),NULL)),stringsAsFactors=TRUE))
as.matrix(data.frame(row.names=1:2))|>attributes()
as.matrix(data.frame(row.names=c("u","v")))|>attributes()
as.matrix(data.frame(a=1)[0])|>attributes()
as.matrix(data.frame(a=1)[0,,drop=FALSE])|>attributes()
#-- holdd-116
as.matrix(data.frame(a=1,b=2)[0,0])|>attributes()
as.matrix(data.frame())|>attributes()
all.equal(data.frame(x=c(a=1,b=2)),data.frame(x=1))
all.equal(data.frame(x=c(a=1,b=2)),data.frame(x=1:3))
all.equal(data.frame(x=c(a=1,b=2)),data.frame(x=c(1,2)))
all.equal(data.frame(x=c(1,2)),data.frame(x=c(a=1,b=2)))
#-- holdd-117
all.equal(data.frame(x=c(1,2,3)),data.frame(x=c(a=1,b=2)))
all.equal(c("a","b"),integer())
all.equal(integer(),c("a","b"))
all.equal(c("a","b"),1:3)
all.equal(character(),1:3)
all.equal(character(),1)
#-- holdd-118
all.equal(numeric(),character())
rbind(data.frame(a=1L,b="q"),matrix(1:4,2,dimnames=list(c("u","v"),c("a","b"))))
rbind(data.frame(a=1L,b="q"),matrix(1:4,2,dimnames=list(c("1","2"),c("a","b"))))
NULL[1]
NULL[1,1]
NULL[,1,drop=FALSE]
#-- holdd-119
NULL[["a"]]
NULL[1,1,1]
#-- holde-120
e<-expand.grid(u=1:2,v=3:4)
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
m<-model.frame(mpg~wt,head(mtcars,3))
n<-function(x)names(attributes(x))
n(sqrt(e))
n(sqrt(o))
n(sqrt(m))
n(abs(o))
n(exp(o))
n(cumsum(o))
#-- holde-121
e<-expand.grid(u=1:2,v=3:4)
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
m<-model.frame(mpg~wt,head(mtcars,3))
n<-function(x)names(attributes(x))
h<-data.frame(a=c(1,4),row.names=c("p","q"))
n(round(e))
n(round(o))
n(round(m))
n(round(h))
n(sqrt(h))
n(signif(o))
#-- holde-122
e<-expand.grid(u=1:2,v=3:4)
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
m<-model.frame(mpg~wt,head(mtcars,3))
n<-function(x)names(attributes(x))
n(floor(e))
n(-e)
n(-o)
n(o+1)
n(e*2)
n(m*2)
#-- holde-123
e<-expand.grid(u=1:2,v=3:4)
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
m<-model.frame(mpg~wt,head(mtcars,3))
n<-function(x)names(attributes(x))
n(o+o)
n(1+e)
n(o>1)
n(na.omit(o))
n(na.omit(e))
n(na.omit(m))
#-- holde-124
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
n<-function(x)names(attributes(x))
{o[1,1]<-NA;n(na.omit(o))}
#-- holde-125
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
{o[1,1]<-NA;attributes(na.omit(o))$na.action}
#-- holde-126
e<-expand.grid(u=1:2,v=3:4)
o<-na.omit(data.frame(a=c(1,NA,3),b=1:3))
n<-function(x)names(attributes(x))
h<-data.frame(a=c(1,4),row.names=c("p","q"))
n(na.omit(h))
n(na.omit(data.frame(a=c(1,NA))))
n(na.omit(rbind(e,NA)))
round(e)
sqrt(o)
#-- holdf-127
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[integer(),]<-0;n(d)}
#-- holdf-128
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[character(),]<-0;n(d)}
#-- holdf-129
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[integer(),1]<-0;n(d)}
#-- holdf-130
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[integer(),]<-NULL;n(d)}
#-- holdf-131
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[character(),]<-NULL;n(d)}
#-- holdf-132
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[character(),1]<-0;n(d)}
#-- holdf-133
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[0,1]<-0;n(d)}
#-- holdf-134
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[c(0,0),]<-NULL;n(d)}
#-- holdf-135
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[1,integer()]<-NULL;n(d)}
#-- holdf-136
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[integer(),FALSE]<-1;n(d)}
#-- holdf-137
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[FALSE,integer()]<-1;n(d)}
#-- holdf-138
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[,FALSE]<-NULL;n(d)}
#-- holdf-139
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[1,FALSE]<-NULL;n(d)}
#-- holdf-140
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[1,integer()]<-1;n(d)}
#-- holdf-141
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[integer(),integer()]<-1;n(d)}
#-- holdf-142
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[-(1:2),]<-1;n(d)}
#-- holdf-143
d<-data.frame(a=1:2,b=3:4)
n<-function(x)names(attributes(x))
{d[-(1:2),]<-NULL;n(d)}
