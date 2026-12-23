# Rill corpus: replacement functions with a tagged first argument, and missing subscripts (an empty argument in ..., a formal left out) (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- closures-22751-1
`foo<-`<-function(x,y=3,value) x-y+value
a<-1
foo(y=a,5)<-2
a
#-- closures-22751-2
`foo<-`<-function(x,y=3,value) x-y+value
a<-1
foo(a,y=5)<-2
a
a<-1
foo(a)<-2
a
#-- closures-22751-3
`foo<-`<-function(x,y=3,z=0,value) {cat(x,y,z,value,"\n"); x}
a<-1
foo(y=a,5)<-2
foo(z=a,5,7)<-2
foo(val=a,9)<-3
#-- closures-22751-4
`foo<-`<-function(x,y=3,value) {cat(x,y,value,"\n"); x}
a<-1
foo(x=a,5)<-2
foo(y=a,x=5)<-3
#-- closures-22751-5
`foo<-`<-function(x,y=3,value) {cat(x,y,value,"\n"); x}
a<-1
foo(value=a,5)<-2
#-- closures-22751-6
`foo<-`<-function(x,...,value) {cat(x,...,value,"\n"); x}
a<-1
foo(y=a,5)<-2
foo(y=a,x=5)<-2
a
#-- closures-22751-7
a<-1:3
names(x=a)<-c("p","q","r")
a
names(value=a)<-c("u","v","w")
a
#-- closures-22751-8
a<-1:3
`[`(i=a,2)<-9L
a
#-- closures-22751-9
a<-1:3
`[`(x=a,2)<-9L
a
`[[`(x=a,2)<-8L
a
`[[`(i=a,2)<-7L
a
#-- closures-22751-10
`foo<-`<-function(x,y=3,value) x-y+value
a<-c(p=1,q=2)
names(foo(y=a,5))<-c("u","v")
a
a<-1:3
foo(y=a[2],5)<-2
a
#-- closures-22751-11
a<-c(2,3)
attr(which="foo",a)<-1
a
#-- closures-22751-12
f<-function(g) {g<-function(...) 1}
"%o<-%"<-1
d<-c(a=1)
`foo<-`<-function(obj,x,value) {cat(obj,x,value,"\n"); obj}
foo(x=d,2)<-3
foo(d,x=2)<-3
foo(d,2)<-3
#-- closures-22751-13
d<-data.frame(a=1:2,b=3:4)
colnames(value=d)<-c("x","y")
d
#-- closures-22751-14
f<-function(x,...){x[...]<-1;x}
f(1:3,)
#-- closures-22751-15
f<-function(x,...){x[...]}
f(1:3,)
f(1:3)
f(matrix(1:4,2),1,)
f(matrix(1:4,2),,2)
#-- closures-22751-16
f<-function(x,...){x[[...]]<-1;x}
f(1:3,2)
f(1:3,)
#-- closures-22751-17
f<-function(x,...){names(x)[...]<-"z";x}
f(c(a=1,b=2),)
#-- closures-22751-18
f<-function(x,...){x[...]<-NULL;x}
f(list(1,2),)
#-- closures-22751-19
f<-function(x,i){x[i]<-1;x}
f(1:3,)
#-- closures-22751-20
f<-function(x,i){x[i]}
f(1:3,)
f(1:3)
#-- closures-22751-21
f<-function(x,i){x[i]<-9L;x}
f(1:3)
#-- closures-22751-22
`foo<-`<-function(x,...,value) {cat(nargs(),"\n");x}
f<-function(x,...){foo(x,...)<-1;x}
f(1:3,)
f(1:3,2,)
#-- closures-22751-23
foo<-function(x,y=9) {cat("get",x,y,"\n"); x}
`foo<-`<-function(x,y=3,value) {cat("set",x,y,value,"\n"); x}
a<-c(p=1)
names(foo(y=a,5))<-"u"
names(foo(x=a,5))<-"u"
names(foo(a,y=5))<-"u"
a
#-- closures-22751-24
foo<-function(x,y=9) x
`foo<-`<-function(x,y=3,value) {cat("set",x,y,value,"\n"); x+1}
a<-1
foo(foo(y=a,5),y=2)<-7
a
foo(y=foo(y=a,5),2)<-7
a
#-- closures-22751-25
`foo<-`<-function(y,x,value) {cat(y,x,value,"\n"); y}
a<-1
foo(x=a,5)<-2
foo(a,5)<-2
foo(a,x=5)<-2
foo(a,y=5)<-3
#-- closures-22751-26
f<-function(){ `foo<-`<-function(x,y=3,value) x-y+value; a<-1; foo(y=a,5)<-2; a}
f()
a<-10
g<-function(){ `foo<-`<-function(x,y=3,value) x-y+value; foo(y=a,5)<<-2}
g()
a
#-- closures-22751-27
a<-c(x=1)
names(x=a)[1]<-"q"
a
a<-1:3
a[value=2]<-9L
a
#-- closures-22751-28
`foo<-`<-function(x,y=3,value) stop("bad")
a<-1
foo(y=a,5)<-2
#-- closures-22751-29
f<-function(x,i=2) x[i]
f(1:3)
f<-function(x,i=j,j) x[i]
tryCatch(f(1:3),error=function(e) conditionMessage(e))
#-- closures-22751-30
f<-function(x,...) x[...]
g<-function(x,i) f(x,i)
g(1:3)
#-- closures-22751-31
f<-function(x,i) x[i]
g<-function(x,i) f(x,i)
g(1:3)
h<-function(x,k) g(x,k)
h(1:3)
#-- closures-22751-32
f<-function(x,i,j) x[i,j]
m<-matrix(1:4,2)
f(m,1)
f(m,,1)
f(m)
d<-data.frame(a=1:2,b=3:4)
f(d,1)
f(d,,1)
f(d,,"b")
#-- closures-22751-33
f<-function(x,i) x[[i]]
f(1:3)
#-- closures-22751-34
f<-function(x,i) {x[[i]]<-1; x}
f(1:3)
#-- closures-22751-35
x<-1:3
x[[]]<-1
#-- closures-22751-36
x<-1:3
x[[]]
#-- closures-22751-37
f<-function(x,i) x[i+1]
f(1:3)
#-- closures-22751-38
f<-function(x,i) {g<-function() x[i]; g()}
f(1:3)
#-- closures-22751-39
f<-function(x,...) x[[...]]
f(1:3,2)
f(1:3,)
#-- closures-22751-40
f<-function(x,...) {x[...]<-NULL; x}
f(list(1,2),1)
f<-function(x,i) {x[i]<-list(5); x}
f(list(a=1,b=2))
#-- closures-22751-41
f<-function(x,i) x[-i]
f(1:3)
#-- closures-22751-42
f<-function(x,...) x[1,...]
m<-matrix(1:4,2)
f(m,)
f(m,2)
f<-function(x,...) x[...,1]
f(m,)
#-- closures-22751-43
f<-function(x,...) {names(x)[...]}
f(c(a=1,b=2),)
f<-function(x,i) {names(x)[i]<-"q"; x}
f(c(a=1,b=2))
#-- closures-22751-44
f<-function(x,i) {x[i][1]<-9L; x}
f(1:3)
#-- closures-22751-45
f<-function(...) sum(...)
f(1,)
#-- closures-22751-46
f<-function(...) c(...)
f(1,)
#-- closures-22751-47
f<-function(...) list(...)
f(1,)
#-- closures-22751-48
f<-function(x,i) {i; x[i]}
f(1:3)
#-- closures-22751-49
f<-function(x,i) x[i]
sapply(list(1:3),f)
f<-function(x,i) {if(missing(i)) "m" else x[i]}
f(1:3)
#-- closures-22751-50
f<-function(x,i) x[i]
f(list(1,2))
f(NULL)
tryCatch(f(as.Date(1:2)),error=function(e) conditionMessage(e))
tryCatch(f(factor(c("a","b"))),error=function(e) conditionMessage(e))
#-- closures-22751-51
f<-function(x,i) {x[i]<-0; x}
f(NULL)
tryCatch(f(as.Date(1:2)),error=function(e) conditionMessage(e))
#-- closures-22751-52
f<-function(x,...) x$a[...]
f(list(a=1:3),)
f<-function(x,...){x$a[...]<-0;x}
f(list(a=1:3),)
#-- closures-22751-53
f<-function(x,...){x[...]<-1;x}
f(as.Date(1:3),)
f(factor(c("a","b")),)
#-- closures-22751-54
f<-function(x,i) x[i]
f(data.frame(a=1:2,b=3:4))
#-- closures-22751-55
f<-function(x,i) x[i]
tryCatch(f(as.difftime(1:2,units="days")),error=function(e) conditionMessage(e))
#-- closures-22751-56
f<-function(x,i) {x[i]<-0; x}
tryCatch(f(as.difftime(1:2,units="days")),error=function(e) conditionMessage(e))
#-- closures-22751-57
f<-function(x,...) {x[...]}
d<-data.frame(a=1:2,b=3:4)
f(d,)
f(d,1,)
f(d,,1)
f(d,,)
f(as.Date(1:2),)
f(factor(c("a","b")),)
f(NULL,)
#-- closures-22751-58
f<-function(x,...) {x[[...]]}
f(list(1,2),)
#-- closures-22751-59
f<-function(x,i) x[[i]]
tryCatch(f(factor("a")),error=function(e) conditionMessage(e))
#-- closures-22751-60
x<-NULL
x[[]]
#-- closures-22751-61
x<-NULL
x[[]]<-1
x
#-- closures-22751-62
x<-list(1)
x[[]]<-NULL
x
#-- closures-22751-63
f<-function(x,i) {x[[i]]<-1;x}
f(data.frame(a=1))
#-- closures-22751-64
`foo<-`<-function(x,i,value) {x[i]<-value;x}
f<-function(x,i){foo(x,i)<-1;x}
f(1:3)
f(1:3,2)
#-- closures-22751-65
f<-function(x,i,j) x[i,j,drop=FALSE]
m<-matrix(1:4,2)
f(m,1)
f(data.frame(a=1:2,b=3:4),,"a")
#-- closures-22751-66
f<-function(x,i) x[i]
x<-c(a=1,b=2)
f(x)
f(x,"b")
i<-1
f(x)
x[i]
#-- closures-22751-67
f<-function(x,i) {i<-2; x[i]}
f(1:3)
f<-function(x,i) {if(FALSE) i<-2; x[i]<-0L; x}
f(1:3)
#-- closures-22751-68
f<-function(x,i) x[i][2]
f(1:3)
f<-function(x,i) x$a[i]
f(list(a=4:5))
#-- closures-22751-69
f<-function(x,i) `[`(x,i)
f(1:3)
f<-function(x,i) lapply(1:2,function(k) x[[k]][i])
tryCatch(f(list(1,2)),error=function(e) conditionMessage(e))
#-- closures-22751-70
f<-function(x,i) x[i=i]
f(1:3)
f<-function(x,i,j) x[j=j,i]
f(matrix(1:4,2),1)
#-- closures-22751-71
f<-function(x,i){x[i]<-NULL;x}
f(list(1,2))
f<-function(x,i){x[i]<-1:2;x}
f(list(1,2))
f(c(5,6,7,8))
#-- closures-22751-72
f<-function(x,n) head(x[n],1)
f(1:3)
f<-function(x,n) {x[n]<-n; x}
tryCatch(f(1:3),error=function(e) conditionMessage(e))
#-- closures-22751-73
f<-function(x,...){x[..1]}
f(1:3,2)
f(1:3,)
#-- closures-22751-74
f<-function(x,...){x[..1]}
f(1:3)
#-- closures-22751-75
f<-function(x,i) x[[i]]
tryCatch(f(quote(a+b)),error=function(e) conditionMessage(e))
#-- closures-22751-76
x<-c(a=1)
tryCatch(x[[]],error=function(e) conditionMessage(e))
#-- closures-22751-77
f<-function(x,i=NULL) x[i]
f(1:3)
f<-function(x,i) {if(missing(i)) i<-1; x[i]}
f(1:3)
#-- closures-22751-78
f<-function(x,i){g<-function(i) x[i]; g(i)}
f(1:3)
f(1:3,3)
#-- closures-22751-79
f<-function(x,i){sapply(1:2,function(i) x[i])}
f(1:3)
#-- closures-22751-80
f<-function(x,i) {x[[i]]<-1;x}
tryCatch(f(c(a=1)),error=function(e) conditionMessage(e))
#-- closures-22751-81
f<-function(x) x[[]]
f(1:3)
