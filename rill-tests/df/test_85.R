# Rill corpus: names and attributes data frames keep; as.data.frame() and as.matrix(); visibility of identity(). Each case runs in a fresh R session; its
# recorded output is test_85.out.json (run.py --regen).
#-- hold5-1
attributes(expand.grid(x=1:2,y=3:4)[,])
is.null(attr(expand.grid(x=1:2,y=3:4)[,],"out.attrs"))
names(attributes(expand.grid(x=1:2,y=3:4)[,]))
names(attributes(expand.grid(x=1:2,y=3:4)[1:2,]))
names(attributes(expand.grid(x=1:2,y=3:4)[,1:2]))
names(attributes(expand.grid(x=1:2,y=3:4)[1:2]))
#-- hold5-2
{e<-expand.grid(x=1:2,y=3:4);e$z<-1;names(attributes(e))}
#-- hold5-3
{e<-expand.grid(x=1:2,y=3:4);e[["z"]]<-1;names(attributes(e))}
#-- hold5-4
{e<-expand.grid(x=1:2,y=3:4);e[1,]<-1;names(attributes(e))}
#-- hold5-5
{e<-expand.grid(x=1:2,y=3:4);e[,"z"]<-1;names(attributes(e))}
#-- hold5-6
{e<-expand.grid(x=1:2,y=3:4);e["z"]<-1;names(attributes(e))}
#-- hold5-7
{e<-expand.grid(x=1:2,y=3:4);names(e)<-c("u","v");names(attributes(e))}
#-- hold5-8
names(attributes(expand.grid(x=1:2,y=3:4)[]))
names(attributes(expand.grid(x=1:2,y=3:4)[1:2,1:2]))
names(attributes(expand.grid(x=1:2,y=3:4)[,1,drop=FALSE]))
names(attributes(na.omit(data.frame(a=c(1,NA)))[,,drop=FALSE]))
names(attributes(head(expand.grid(x=1:2,y=3:4),2)))
names(attributes(subset(expand.grid(x=1:2,y=3:4),x>1)))
#-- hold5-9
names(within(data.frame(x=1:2),y<-c(a=3,b=4))$y)
#-- hold5-10
names(within(data.frame(x=1:2),x<-c(a=3,b=4))$x)
#-- hold5-11
s<-function(x){str(x);invisible()}
s(within(data.frame(x=1:2),{y<-c(a=3,b=4);z<-factor(c(p="u",q="v"))}))
#-- hold5-12
t<-as.Date("2020-01-01")
names(within(data.frame(x=1:2),z<-c(a=t,b=t+1))$z)
#-- hold5-13
names(within(data.frame(x=1:2),z<-c(a=1))$z)
#-- hold5-14
d<-data.frame(a=1:2,b=3:4)
{d$y<-c(a=3,b=4);names(d$y)}
#-- hold5-15
d<-data.frame(a=1:2,b=3:4)
{d$a<-c(a=3,b=4);names(d$a)}
#-- hold5-16
d<-data.frame(a=1:2,b=3:4)
{d[["y"]]<-c(a=3,b=4);names(d$y)}
#-- hold5-17
d<-data.frame(a=1:2,b=3:4)
{d["y"]<-c(a=3,b=4);names(d$y)}
#-- hold5-18
d<-data.frame(a=1:2,b=3:4)
{d["y"]<-list(c(a=3,b=4));names(d$y)}
#-- hold5-19
d<-data.frame(a=1:2,b=3:4)
{d[,"y"]<-c(a=3,b=4);names(d$y)}
#-- hold5-20
d<-data.frame(a=1:2,b=3:4)
{d[,"a"]<-c(a=3,b=4);names(d$a)}
#-- hold5-21
d<-data.frame(a=1:2,b=3:4)
{d[,"a"]<-list(c(a=3,b=4));names(d$a)}
#-- hold5-22
d<-data.frame(a=1:2,b=3:4)
{d[1:2,"a"]<-c(a=3,b=4);names(d$a)}
#-- hold5-23
d<-data.frame(a=1:2,b=3:4)
{d[1,"y"]<-c(a=3);names(d$y)}
#-- hold5-24
d<-data.frame(a=1:2,b=3:4)
names(transform(data.frame(x=1:2),y=c(a=3,b=4))$y)
names(data.frame(x=c(a=1,b=2))$x)
row.names(data.frame(x=c(a=1,b=2)))
names(cbind(d,y=c(a=1,b=2))$y)
names(cbind(y=c(a=1,b=2),d)$y)
names(rbind(data.frame(x=c(a=1)),data.frame(x=c(b=2)))$x)
#-- hold5-25
d<-data.frame(a=1:2,b=3:4)
{row.names(d)<-c(p="u",q="v");names(attr(d,"row.names"))}
#-- hold5-26
d<-data.frame(a=1:2,b=3:4)
{rownames(d)<-c(p="u",q="v");names(attr(d,"row.names"))}
#-- hold5-27
d<-data.frame(a=1:2,b=3:4)
{names(d)<-c(p="x",q="y");names(names(d))}
#-- hold5-28
d<-data.frame(a=1:2,b=3:4)
{row.names(d)<-c(p=5,q=7);attr(d,"row.names")}
#-- hold5-29
d<-data.frame(a=1:2,b=3:4)
{row.names(d)<-factor(c("u","v"));attr(d,"row.names")}
#-- hold5-30
d<-data.frame(a=1:2,b=3:4)
{row.names(d)<-c(p="u",q="v");names(row.names(as.matrix(d)))}
#-- hold5-31
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,2L));rownames(as.matrix(x))}
#-- hold5-32
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,-2L));rownames(as.matrix(x))}
#-- hold5-33
{x<-structure(list(x=1:2),class="data.frame",row.names=1:2);rownames(as.matrix(x))}
#-- hold5-34
{x<-structure(list(x=1:2),class="data.frame",row.names=c(3L,5L));rownames(as.matrix(x))}
#-- hold5-35
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,2L));x}
#-- hold5-36
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,2L));dimnames(x)}
#-- hold5-37
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,2L));rownames(as.matrix(x[,,drop=FALSE]))}
#-- hold5-38
{x<-structure(list(x=1:2),class="data.frame",row.names=c(NA,2L));row.names(data.frame(x,y=c(u=1,v=2)))}
#-- hold6-39
rownames(as.data.frame(c(x=1,y=2),row.names=NULL))
rownames(as.data.frame(c(x=1,y=2)))
rownames(as.data.frame(c(x=1,y=2),row.names=c("u","v")))
rownames(as.data.frame(c(x="u",y="v"),row.names=NULL))
rownames(as.data.frame(c(x=1,x=2),row.names=NULL))
rownames(as.data.frame(c(x=1,x=2)))
#-- hold6-40
t<-as.Date("2020-01-01")
rownames(as.data.frame(1:2,row.names=NULL))
rownames(as.data.frame(factor(c(x="a",y="b")),row.names=NULL))
rownames(as.data.frame(c(x=t,y=t),row.names=NULL))
rownames(as.data.frame(list(a=c(x=1,y=2)),row.names=NULL))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("u","v"),NULL)),row.names=NULL))
rownames(data.frame(c(x=1,y=2),row.names=NULL))
#-- hold6-41
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("1","1"),NULL))))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("a","a"),NULL))))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("1","2"),NULL))))
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("1","1","b c"),NULL))))
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("a","a","b c"),NULL))))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("","a"),NULL))))
#-- hold6-42
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("",""),NULL))))
rownames(as.data.frame(matrix(1:3,3,dimnames=list(c("a","a","a.1"),NULL))))
rownames(as.data.frame(matrix(1:2,2,dimnames=list(c("if","if"),NULL))))
rownames(as.data.frame(matrix(c("a","b"),2,dimnames=list(c("1","1"),NULL))))
names(as.data.frame(table(Freq=1:2)))
as.data.frame(table(Freq=1:2))
#-- hold6-43
names(as.data.frame(table(Freq=1:2,Freq=1:2)))
names(as.data.frame(table(a=1:2,Freq=1:2)))
names(as.data.frame(table(n=1:2),responseName="n"))
names(as.data.frame(table(a=1:2,a=1:2)))
names(as.data.frame(table(1:2,3:4)))
names(as.data.frame(table(Freq=1:2),stringsAsFactors=FALSE))
#-- hold6-44
names(data.frame(table(Freq=1:2)))
names(as.data.frame(table("a b"=1:2)))
all.equal(data.frame(),data.frame(x=integer()))
all.equal(data.frame(x=integer()),data.frame())
all.equal(data.frame(),data.frame())
all.equal(data.frame(),data.frame(x=1))
#-- hold6-45
d<-data.frame(a=1:2,b=3:4)
all.equal(data.frame(x=1),data.frame())
all.equal(list(),list(x=1))
all.equal(list(x=1),list())
all.equal(list(1),list(x=1))
all.equal(d,d[1])
all.equal(d[1],d)
#-- hold6-46
d<-data.frame(a=1:2,b=3:4)
all.equal(d,d[2:1])
all.equal(d,d[0])
all.equal(d[0],d)
all.equal(d,d[1,])
all.equal(d,d[0,])
all.equal(1:2,c(a=1L,b=2L))
#-- hold6-47
identity(x<-3)
#-- hold6-48
all.equal(c(a=1L,b=2L),1:2)
all.equal(integer(),c(a=1L))
identity(print(1))
identity(cat("a\n"))
identity(invisible(3))
I(print(1))
#-- hold6-49
{f<-function(x)x;f(print(1))}
#-- hold6-50
{f<-function(x)x;f(invisible(1))}
#-- hold6-51
{f<-function(x){x};f(invisible(1))}
#-- hold6-52
{f<-function(x)return(x);f(invisible(1))}
#-- hold6-53
{f<-function(x)identity(x);f(invisible(1))}
#-- hold6-54
{f<-function(x,...)UseMethod("f");f.default<-function(x,...)x;f(invisible(1))}
#-- hold6-55
{f<-function(...)..1;f(invisible(1))}
#-- hold6-56
{f<-function(...)list(...)[[1]];f(invisible(1))}
#-- hold6-57
{f<-function(x)if(TRUE)x;f(invisible(1))}
#-- hold6-58
{f<-function(x=invisible(1))x;f()}
#-- hold6-59
identity(library(stats))
#-- hold6-60
I(invisible(3))
invisible(print(1))
(print(1))
c(print(1))
unlist(print(1))
as.numeric(print(1))
#-- hold6-61
d<-data.frame(a=1:2,b=3:4)
as.numeric(invisible(1))
as.vector(invisible(1))
as.integer(invisible(1L))
as.data.frame(print(d))
as.data.frame(invisible(d))
as.list(invisible(list(1)))
#-- hold6-62
suppressWarnings(x<-2)
#-- hold6-63
suppressWarnings(invisible(1))
suppressWarnings(print(1))
tryCatch(print(1),error=identity)
try(invisible(1))
try(print(1))
local(invisible(1))
#-- hold6-64
local({x<-1})
#-- hold6-65
d<-data.frame(a=1:2,b=3:4)
local(print(1))
with(d,invisible(a))
with(d,print(a))
within(d,invisible(a))
do.call(identity,list(1))
do.call("invisible",list(1))
#-- hold6-66
do.call(print,list(1))
Reduce(`+`,1:3)
switch("a",a=invisible(1))
if(TRUE)invisible(1)
{invisible(1)}
(invisible(1))
#-- hold6-67
invisible(1)+1
for(i in 1)i
NULL
repeat break
na.omit(invisible(1))
na.omit(print(1))
#-- hold6-68
droplevels(invisible(factor("a")))
structure(invisible(1))
structure(print(1))
rev(invisible(1))
rev(print(1))
max(invisible(1))
#-- hold6-69
max(print(1))
sapply(1,invisible)
lapply(1,invisible)
vapply(1,print,1)
Map(invisible,1)
mapply(invisible,1)
#-- hold6-70
Filter(function(x)TRUE,invisible(1))
head(invisible(1:3),2)
head(print(1:3),9)
sort(invisible(1))
unique(print(1))
as.character(print("a"))
#-- hold6-71
t<-as.Date("2020-01-01")
as.matrix(print(matrix(1)))
as.Date(invisible(t))
as.Date(print(t))
as.logical(print(TRUE))
as.double(invisible(1))
array(invisible(1))
#-- hold6-72
d<-data.frame(a=1:2,b=3:4)
nchar(print("a"))
round(invisible(1))
data.matrix(invisible(matrix(1)))
as.environment(invisible(globalenv()))|>class()
merge(d,d)|>invisible()
subset(invisible(d))
#-- hold6-73
d<-data.frame(a=1:2,b=3:4)
transform(invisible(d))
transform(print(d))
stack(invisible(list(a=1)))
isTRUE(print(TRUE))
stopifnot(print(TRUE))
names(transform(data.frame(a=1:2),c=list(1:2,2:3)))
#-- hold6-74
names(transform(data.frame(a=1:2),c=list(u=1:2,v=2:3)))
names(transform(data.frame(a=1:2),c=list(u=1:2)))
names(transform(data.frame(a=1:2),c=matrix(1:4,2)))
names(transform(data.frame(a=1:2),c=data.frame("p q"=1:2,check.names=FALSE)))
names(cbind(data.frame(a=1:2),c=list(1:2,2:3)))
names(data.frame(a=1:2,c=list(1:2,2:3)))
#-- hold6-75
names(data.frame(data.frame(a=1:2),c=list(1:2,2:3),check.names=FALSE))
#-- hold7-76
t<-as.Date("2020-01-01")
{a<-merge(data.frame(k=t+c(.5,0,1)),data.frame(k=t+c(.25,.75)))$k;as.numeric(a)}
#-- hold7-77
t<-as.Date("2020-01-01")
{a<-merge(data.frame(k=t+c(.5,0,1)),data.frame(k=t+c(.25,.75)),all=TRUE)$k;as.numeric(a)}
#-- hold7-78
t<-as.Date("2020-01-01")
{a<-merge(data.frame(k=t+c(.5,0,1)),data.frame(k=t+c(2.25,1.75)),all=TRUE)$k;as.numeric(a)}
#-- hold7-79
t<-as.Date("2020-01-01")
{a<-merge(data.frame(k=t+c(.5,0,.2)),data.frame(k=t+0:1),sort=FALSE,all=TRUE)$k;as.numeric(a)}
#-- hold7-80
{a<-merge(data.frame(k=as.Date(-1.5)+0:1),data.frame(k=as.Date(-1.2)+0:1),all=TRUE)$k;as.numeric(a)}
#-- hold7-81
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=t+c(0,.5)),data.frame(k=t)))
s(merge(data.frame(k=t),data.frame(k=t+1),all.y=TRUE))
s(merge(data.frame(k=1:2),data.frame(k=3.5),all.y=TRUE))
s(merge(data.frame(k=1.5),data.frame(k=3L),all.y=TRUE))
s(merge(data.frame(k=TRUE),data.frame(k=3L),all.y=TRUE))
s(merge(data.frame(k=2.5),data.frame(k=TRUE),all.y=TRUE))
#-- hold7-82
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=factor("a",levels=c("z","a"))),data.frame(k=factor("b",levels=c("q","b"))),all.y=TRUE))
s(merge(data.frame(k=factor("a"),j=1),data.frame(k=factor("b"),j=1),all.y=TRUE))
s(merge(data.frame(k=factor("a"),j=1),data.frame(k="b",j=1),all.y=TRUE))
s(merge(data.frame(k=factor("a"),v=1),data.frame(k="b",w=2),all.y=TRUE))
s(merge(data.frame(k=factor("a",ordered=TRUE)),data.frame(k=factor("b")),all.y=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=factor("b",ordered=TRUE)),all.y=TRUE))
#-- hold7-83
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=factor(character())),data.frame(k="b"),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=character()),all=TRUE))
s(merge(data.frame(k=factor("a")),data.frame(k=character())))
s(merge(data.frame(k=character()),data.frame(k=factor("a"))))
s(merge(data.frame(k=integer()),data.frame(k=2.5),all=TRUE))
s(merge(data.frame(k=c("b","a")),data.frame(k=factor(c("z","y","x"),levels=c("z","y","x"))),all.y=TRUE))
#-- hold7-84
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=factor("q")),data.frame(k=factor(c("x","y","z"),levels=c("z","y","x"))),all.y=TRUE))
s(merge(data.frame(k=factor("q")),data.frame(k=c("z","y","x")),all.y=TRUE))
s(merge(data.frame(k=factor("q")),data.frame(k=factor(c("x","y","z"),levels=c("z","y","x"))),all.y=TRUE,sort=FALSE))
s(merge(data.frame(k=factor("q"),j=1:2),data.frame(k=factor(c("x","y","z"),levels=c("z","y","x")),j=1:3),all.y=TRUE))
s(merge(data.frame(k=t),data.frame(k=t+c(5.5,1.25)),all.y=TRUE))
as.numeric(merge(data.frame(k=t),data.frame(k=t+c(5.5,1.25)),all.y=TRUE)$k)
#-- hold7-85
t<-as.Date("2020-01-01")
s<-function(x){str(x);invisible()}
s(merge(data.frame(k=1L),data.frame(k=c(3,2.5)),all.y=TRUE))
s(merge(data.frame(k=1L,j=1:2),data.frame(k=c(3,2),j=3:4),all.y=TRUE))
s(merge(data.frame(k=c(1.5,2)),data.frame(k=2:3),all.y=TRUE))
s(merge(data.frame(k=c("a","b"),f=factor(c("u","v"))),data.frame(k="z",g=t),all.y=TRUE))
s(merge(data.frame(k=c("a","b"),f=factor(c("u","v"))),data.frame(k="z",g=t),all.x=TRUE))
s(merge(data.frame(k=as.Date(5L)),data.frame(k=as.Date(2.75)),all.y=TRUE))
#-- hold8-86
cor(c(1,2,NA,4,9),c(2,1,5,7,3),use="pairwise",method="spearman")
print(cor(c(1,2,NA,4,9),c(2,1,5,7,3),use="pairwise",method="spearman"),digits=17)
print(cor(c(1,2,NA,4,9,3,2),c(2,1,5,7,3,3,3),use="pairwise",method="spearman"),digits=17)
print(cor(c(1,2,NA,4,9,3,2),c(2,1,5,7,3,3,3),use="pairwise",method="kendall"),digits=17)
print(cor(c(1,2,3,4,9,3,2,8),c(2,1,5,7,3,3,3,1),use="pairwise",method="spearman"),digits=17)
print(cor(c(1,2,3,4,9,3,2,8),c(2,1,5,7,3,3,3,1),method="spearman"),digits=17)
#-- hold8-87
cor(c(1,1),1:2,use="pairwise")
#-- hold8-88
cor(c(1,1),1:2,use="pairwise",method="spearman")
#-- hold8-89
print(cor(c(1,2,3,4,9,3,2,8,11,4,5),c(2,1,5,7,3,3,3,1,4,2,9),use="pairwise",method="spearman"),digits=17)
print(cor(c(1,2,3,4,9,3,2,8,11,4,5),c(2,1,5,7,3,3,3,1,4,2,9),use="complete",method="spearman"),digits=17)
cor(c(Inf,1),1:2,use="pairwise",method="spearman")
cor(c(Inf,1),1:2,use="pairwise")
cov(c(Inf,1),1:2,use="pairwise")
cov(c(Inf,1),1:2)
#-- hold8-90
cor(c(Inf,Inf),c(1,1),use="pairwise")
#-- hold8-91
cor(c(Inf,Inf),c(1,1))
#-- hold8-92
cor(c(Inf,2),c(1,1),use="complete")
#-- hold8-93
cor(matrix(c(Inf,1,1,1),2),use="pairwise")
#-- hold8-94
cor(matrix(c(Inf,1,1,1),2),use="complete")
#-- hold8-95
cor(matrix(c(Inf,1,1,1),2),use="everything")
#-- hold8-96
cor(matrix(c(NA,1,1,1),2),use="pairwise")
#-- hold8-97
cor(c(Inf,1),1:2,use="complete")
cor(c(Inf,1,1),1:3,use="complete")
cor(c(Inf,-Inf,1),1:3,use="pairwise")
cov(matrix(c(Inf,1,1,1),2),use="pairwise")
cor(matrix(c(1e200,-1e200,1,2),2),use="pairwise")
cor(matrix(c(1e200,-1e200,1,2),2))
#-- hold8-98
var(c(1e16,1e16+2,1e16+2),1:3,use="pairwise")
var(c(1e16,1e16+2,1e16+2),use="pairwise")
var(matrix(c(1e16,1e16+2,1e16+2,1:3),3),use="pairwise")
var(c(1e16,1e16+2,1e16+2),use="complete")
var(data.frame(x=c(1e16,1e16+2,1e16+2)),use="pairwise")
var(c(Inf,1),use="pairwise")
