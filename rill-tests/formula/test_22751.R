# Rill corpus: model frames: the row names a response gives, their terms after a selection, identical() of two of them (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- formula-22751-1
x<-1:3
y<-c(a=1,b=2,c=3)
m<-model.frame(y~x)
rownames(data.frame(m,y))
rownames(m)
m
#-- formula-22751-2
x<-c(p=1,q=2,r=3)
y<-1:3
m<-model.frame(y~x)
rownames(data.frame(m,y))
m
rownames(data.frame(m,x))
rownames(data.frame(m,w=c(k=1,l=2,m=3)))
#-- formula-22751-3
y<-c(a=1,b=NA,c=3)
x<-1:3
m<-model.frame(y~x)
m
rownames(data.frame(m,w=c(k=1,l=2)))
names(attr(m,"na.action"))
#-- formula-22751-4
y<-c(a=1,b=2,a=3)
x<-1:3
tryCatch(model.frame(y~x),error=function(e) conditionMessage(e))
#-- formula-22751-5
y<-c(1,2,3)
x<-1:3
m<-model.frame(y~x)
rownames(data.frame(m,w=c(a=1,b=2,c=3)))
rownames(data.frame(m[,],w=c(a=1,b=2,c=3)))
#-- formula-22751-6
y<-c(a=1,b=2,c=3)
d<-data.frame(x=1:3)
m<-model.frame(y~x,d)
m
d<-data.frame(x=1:3,row.names=c("u","v","w"))
model.frame(y~x,d)
#-- formula-22751-7
y<-factor(c(a="u",b="v",c="u"))
x<-1:3
m<-model.frame(y~x)
m
m<-model.frame(~x+y)
m
#-- formula-22751-8
x<-c(a=1,b=2,c=3)
m<-model.frame(~x)
m
m<-model.frame(log(x)~x)
m
#-- formula-22751-9
y<-c(a=1,b=2,c=3)
x<-1:3
m<-model.frame(y~x)
str(m$y)
names(m$y)
model.matrix(y~x)
names(m[[1]])
#-- formula-22751-10
y<-c(a=1,b=2,c=3)
x<-1:3
m<-model.frame(y~x,data.frame(z=1:3))
m
#-- formula-22751-11
y<-c(a=1,2,c=3)
x<-1:3
m<-model.frame(y~x)
m
#-- formula-22751-12
y<-setNames(c(1,2,3),c("a",NA,"b"))
x<-1:3
tryCatch(rownames(model.frame(y~x)),error=function(e) conditionMessage(e))
#-- formula-22751-13
y<-1:3
x<-4:6
m<-model.frame(y~x)
identical(head(m),m[,])
identical(head(m),m)
identical(m[1:3,],m)
identical(m[1:3,],m[,])
is.null(attr(m[,1:2],"terms"))
is.null(attr(m[,1:2,drop=FALSE],"terms"))
is.null(attr(m[1:2],"terms"))
is.null(attr(m[],"terms"))
is.null(attr(m[1:2,1:2],"terms"))
is.null(attr(m["y"],"terms"))
is.null(attr(m[TRUE,],"terms"))
#-- formula-22751-14
y<-c(1,NA,3,4)
x<-4:7
m<-model.frame(y~x)
for (k in list(m[,],m[,1:2],m[1:2],m[],m[1:2,],m[1:2,1:2],m[,1:2,drop=FALSE])) {print(is.null(attr(k,"terms"))); print(is.null(attr(k,"na.action")))}
#-- formula-22751-15
y<-c(1,NA,3,4)
m<-model.frame(~y)
for (k in list(m[,,drop=FALSE],m[,1,drop=FALSE],m[1:2,,drop=FALSE])) {print(is.null(attr(k,"terms"))); print(is.null(attr(k,"na.action")))}
m[,]
m[1:2,]
#-- formula-22751-16
y<-c(1,NA,3,4)
m<-model.frame(~y)
attr(m,"na.action")
m2<-m
m2$z<-1
is.null(attr(m2,"terms"))
#-- formula-22751-17
y<-1:3
x<-4:6
m<-model.frame(y~x)
identical(head(m,2),head(model.frame(y~x),2))
identical(m,model.frame(y~x))
identical(m,model.frame(x~y))
identical(y~x,y~x)
identical(y~x,y~z)
identical(quote(a+b),quote(a+b))
#-- formula-22751-18
identical(quote(a),quote(a))
identical(quote(a),quote(b))
identical(quote(a),"a")
identical(quote(f(x=1)),quote(f(1)))
identical(quote(f(1)),quote(f(1L)))
identical(quote(f(NaN)),quote(f(NA)))
identical(quote(a+b),quote(b+a))
identical(NULL,quote(a))
identical(quote(f(x,)),quote(f(x)))
#-- formula-22751-19
identical(quote({a;b}),quote({a;b}))
identical(quote(function(x) x),quote(function(x) x))
identical(quote(function(x) x),quote(function(x) y))
identical(quote(f(-1)),quote(f(-1)))
identical(list(quote(a)),list(quote(a)))
identical(quote(if(a) b else c),quote(if(a) b))
#-- formula-22751-20
y<-c(a=1,b=2,c=3)
x<-1:3
m<-model.frame(y~x,data.frame(z=1:2))
m
#-- formula-22751-21
y<-setNames(1:4,c("a","","","a"))
x<-1:4
rownames(model.frame(y~x))
y<-setNames(1:2,c(NA,NA))
rownames(model.frame(y~1))
#-- formula-22751-22
y<-setNames(1:4,c("a","","",""))
x<-1:4
rownames(model.frame(y~x))
y<-setNames(1:4,c("a","a.1","a",""))
x<-1:4
rownames(model.frame(y~x))
#-- formula-22751-23
y<-c(b=2,a=1)
d<-data.frame(y=1:2,row.names=c("p","q"))
d$x<-y
rownames(model.frame(x~y,d))
#-- formula-22751-24
y<-as.Date(c(a=1,b=2))
x<-1:2
rownames(model.frame(y~x))
