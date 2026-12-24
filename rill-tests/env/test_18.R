#-- review-1a
x<-9; with(list(x=1),lapply("x",get)[[1]])
#-- review-1b
x<-9; subset(data.frame(x=1),lapply("x",get)[[1]]>5)$x
#-- review-1c
x<-9; f<-function(){x<-1;lapply("x",get)[[1]]};f()
#-- review-1d
x<-9; with(list(x=1), sapply("x", get))
#-- review-1e
x<-9; with(list(x=1), Map(get, "x"))
#-- review-1f
x<-9; with(list(x=1), vapply("x", get, 0))
#-- review-1g
x<-9; with(list(x=1), mapply(get, "x"))
#-- review-1h
x<-9; with(list(x=1), do.call(get, list("x")))
#-- review-1i
x<-9; with(list(x=1), do.call("get", list("x")))
#-- review-1j
x<-9; with(list(x=1), Reduce(get, "x"))
#-- review-1k
x<-9; with(list(x=1), lapply("x", function(n) get(n))[[1]])
#-- review-1l
x<-9; with(list(x=1), lapply("x", exists))
#-- review-1m
with(list(xq=1), lapply("xq", exists))
#-- review-1n
x<-9; with(list(x=1), lapply("x", get0))
#-- review-1o
x<-9; with(list(x=1), lapply("x", mget))
#-- review-1p
x<-9; f<-function(){x<-1;sapply("x",get)};f()
#-- review-1q
x<-9; f<-function(){x<-1;Map(get, "x")};f()
#-- review-1r
x<-9; f<-function(){x<-1;mapply(get, "x")};f()
#-- review-1s
x<-9; f<-function(){x<-1;Filter(exists, c("x","nope"))};f()
#-- review-1t
f<-function(){xq<-1;sapply("xq",exists)};f()
#-- review-1u
x<-9; f<-function(){x<-1;lapply("x",get, envir=environment())[[1]]};f()
#-- review-1v
x<-9; f<-function(){x<-1;do.call(get, list("x"))};f()
#-- review-1x
x<-9; f<-function(){x<-1;sapply("y", assign, 5); exists("y")};f()
#-- review-1y
f<-function(){sapply("y", assign, 5); y<-2; lapply("y", rm); y};f()
#-- review-1z
f<-function(){X<-5;lapply("X",get)[[1]]};f()
#-- review-2a
within(data.frame(x=1),lapply("x",assign,value=5))$x
#-- review-2b
f<-function(){x<-1;lapply("x",assign,value=5);x};f()
#-- review-2c
x<-1;invisible(lapply("x",assign,value=5));x
#-- review-2d
lapply("zz",assign,value=5);exists("zz")
#-- review-2e
x<-1;y<-2;sapply(c("x","y"),get)
#-- review-2f
x<-1;sapply(c("x"),function(n) eval(as.name(n)))
#-- review-2g
f<-function(){x<-1;lapply(1,environment)};f()
#-- review-2h
f<-function(){x<-1;sapply("x",function(n) get(n))};f()
#-- review-3a
a<-9; with(list(a=1,a=3),{rm(a);get("a")})
#-- review-3b
with(list(a=2,a=5),ls())
#-- review-3c
a<-9; with(list(a=1,a=3),{get("a")})
#-- review-3d
a<-9; with(list(a=1,a=3),{rm(a);rm(a);get("a")})
#-- review-3e
a<-9; with(list(a=1,a=3),{a<-4;rm(a);get("a")})
#-- review-3f
a<-9; with(list(a=1,a=3),local(a))
#-- review-3g
with(list(a=1,a=3),(function() a)())
#-- review-3h
with(list(a=1,b=2,a=3),{f<-function() a+b; f()})
#-- review-3i
with(list(a=1,a=3),length(environment()))
#-- review-3j
with(list(a=1,a=3),mget("a"))
#-- review-3k
a<-9; eval(quote({rm(a);a}),list(a=1,a=3))
#-- review-4a
f<-function(x){h<-function(y) missing(y);with(NULL,h(x))};f()
#-- review-4b
f<-function(x) with(NULL,(1:3)[x]);f()
#-- review-4c
f<-function(x){h<-function(y) missing(y);with(list(a=1),h(x))};f()
#-- review-4d
f<-function(x) with(list(a=1),(1:3)[x]);f()
#-- review-4e
f<-function(x) with(NULL,missing(x));tryCatch(f(),error=function(e) "err")
#-- review-4f
f<-function(x) with(list(),missing(x));tryCatch(f(),error=function(e) "err")
#-- review-4g
f<-function(x){h<-function(y) missing(y);with(list(),h(x))};f()
#-- review-4h
f<-function(x) with(NULL,{g<-function() 1; (1:3)[x]});f()
#-- review-4i
f<-function(x) with(list(a=1),{g<-function() 1; (1:3)[x]});f()
#-- review-5a
f<-function(...) subset(data.frame(a=1,b=2),...);f(,b,TRUE)
#-- review-5b
f<-function(...) with(list(a=1),...);f(a,extra=)
#-- review-5c
f<-function(...) subset(data.frame(a=1,b=2),...);f(,b)
#-- review-5d
f<-function(...) subset(data.frame(a=1,b=2),...);f(a>0,)
#-- review-5e
f<-function(...) within(data.frame(a=1),...);f(b<-2,)
#-- review-5f
f<-function(...) transform(data.frame(a=1),...);tryCatch(f(b=2,),error=function(e) conditionMessage(e))
#-- review-5g
f<-function(...) with(list(a=1),...);tryCatch(f(),error=function(e) conditionMessage(e))
#-- review-5h
subset(data.frame(a=1,b=2),,b)
#-- review-5i
subset(data.frame(a=1,b=2),,b,TRUE)
#-- review-5j
f<-function(...) transform(data.frame(a=1),...);tryCatch(f(b=),error=function(e) conditionMessage(e))
#-- review-6a
z<-within(list(x=3),{f<-function() x;x<-7});z$f()
#-- review-6b
z<-within(list(x=3),{f<-function() x});z$x;z$f()
#-- review-6c
z<-within(list(x=3),{e<-quote(a);n<-NULL;l<-list(1)});names(z)
#-- review-6d
tryCatch(within(data.frame(x=3),{f<-function() x}),error=function(e) conditionMessage(e))
#-- review-6e
z<-within(list(x=3),{f<-function(n) n+x; y<-f(1); rm(f)});str(z)
#-- review-7a
with(list(x=1),{f<-function(nargs) nargs+x;f(2)})
#-- review-7b
with(list(x=1),{f<-function(match.arg) match.arg+x;f(2)})
#-- review-7c
with(list(x=1),{nargs<-3;f<-function() nargs+x;f()})
#-- review-7d
with(list(x=1),{f<-function(a) nargs();f(2)})
#-- review-7e
with(list(x=1),{f<-function(a) {sys.call<-a; sys.call};f(2)})
#-- review-8a
with(list(a=1),{ls();mean(stop("x"))})
#-- review-8b
with(list(a=1),{ls();sum(stop("x"))})
#-- review-8c
with(list(a=1),{mean(stop("x"))})
#-- review-8d
with(list(a=1),{f<-function(v) mean(v);f(stop("x"))})
#-- review-8e
with(list(a=1),{ls();mean(sqrt(stop("x")))})
#-- review-8f
with(list(a=1),{ls();median(mean(stop("x")))})
#-- review-8g
subset(data.frame(a=1),{ls();mean(stop("x"))})
#-- review-8h
with(list(a=1),{ls();rev(stop("x"))})
#-- review-8i
with(list(a=1),{ls();paste(stop("x"))})
#-- review-9a
tryCatch((function() missing(""))(),error=conditionMessage)
#-- review-9b
g<-get;with(list(x=1),g("x"))
#-- review-9c
g<-get;x<-2;g("x")
#-- review-9d
g<-get;f<-function(){x<-1;g("x")};f()
#-- callback-a1
x<-9; f<-function(){x<-1; outer("x","any",get)}; f()
#-- callback-a2
x<-9; f<-function(){x<-1; Filter(exists,"x")}; f()
#-- callback-a3
xq<-NULL; rm(xq); f<-function(){xq<-1; Filter(exists,"xq")}; f()
#-- callback-a4
x<-9; f<-function(){x<-1; tapply("x",1,get)}; f()
#-- callback-a5
x<-9; f<-function(){x<-1; apply(matrix("x"),1,get)}; f()
#-- callback-a7
x<-9; f<-function(){x<-1; aggregate(data.frame(a="x"),list(1),get)}; f()
#-- callback-a8
x<-9; f<-function(){x<-1; eapply(list2env(list(a="x")),get)}; f()
#-- callback-a9
x<-9; f<-function(){x<-1; rapply(list("x"),get)}; f()
#-- callback-a10
zq<-9; f<-function(){zq<-1; sapply(c(a="zq"),get)}; f()
#-- callback-a11
f<-function(){zq<-1; tryCatch(sapply(c(a="zq"),get),error=function(e) conditionMessage(e))}; f()
#-- callback-a12
f<-function(){zq<-1; tryCatch(Map(get,"zq"),error=function(e) conditionMessage(e))}; f()
#-- callback-a13
c<-5; is.function(lapply("c",get)[[1]])
#-- callback-a14
c<-5; f<-function() lapply("c",get)[[1]]; is.function(f())
#-- callback-a15
sd<-5; lapply("sd",get)[[1]]
#-- callback-a16
T<-5; lapply("T",get)[[1]]
#-- callback-a17
letters<-5; length(lapply("letters",get)[[1]])
#-- callback-a18
f<-function(){zq<-1; sapply("zq",exists,inherits=FALSE)}; f()
#-- callback-a19
zq<-1; sapply("zq",exists,inherits=FALSE)
#-- callback-a20
zq<-1; sapply("zq",exists,where=1)
#-- callback-a21
f<-function(){zq<-1; mapply(assign,c("a","b"),1:2); exists("a")}; f()
#-- callback-a22
f<-function(){mapply(assign,c("a","b"),1:2,MoreArgs=list(envir=environment())); a+b}; f()
#-- callback-a23
mapply(assign,c("a","b"),1:2,MoreArgs=list(envir=globalenv())); a+b
#-- callback-a24
f<-function(){Map(assign,c("a","b"),1:2); exists("b")}; f()
#-- callback-a25
zq<-1; lapply("zq",mget)
#-- callback-a26
f<-function(){zq<-1; lapply("zq",mget,ifnotfound=NA)}; f()
#-- callback-a27
f<-function(){zq<-1; lapply("zq",mget,inherits=TRUE)}; tryCatch(f(),error=function(e) "err")
#-- callback-a28
zq<-1; lapply("zq",mget,inherits=TRUE)
#-- callback-a29
f<-function(){zq<-1; lapply("zq",get0,ifnotfound="none")}; f()
#-- callback-a30
f<-function(){zq<-1; do.call(get,list("zq"))}; f()
#-- callback-a31
f<-function(){zq<-1; do.call("exists",list("zq"))}; f()
#-- callback-a32
f<-function(){zq<-1; h<-function(g) g("zq"); h(get)}; tryCatch(f(),error=function(e) conditionMessage(e))
#-- callback-a33
zq<-5; f<-function(h) {zq<-1; h("zq")}; f(get)
#-- callback-a34
f<-function(){zq<-1; (get)("zq")}; f()
#-- callback-a35
f<-function(){zq<-1; sapply("USE.NAMES",exists)}; f()
#-- callback-a36
sapply(c("X","FUN","USE.NAMES","simplify","answer","i"),exists)
#-- callback-a38
x<-9; f<-function(){x<-1; Map(exists,"x",inherits=FALSE)}; f()
#-- callback-a39
x<-9; f<-function(){x<-1; lapply(1,ls)}; "x" %in% f()[[1]]
#-- callback-a40
f<-function(){xq<-1; lapply(1,function(i) ls())}; f()
#-- callback-a41
x<-9; f<-function(){x<-1; sapply("x",get,mode="numeric")}; f()
#-- callback-a42
x<-"s"; f<-function(){x<-1; tryCatch(sapply("x",get,mode="numeric"),error=function(e) conditionMessage(e))}; f()
#-- callback-a43
x<-9; f<-function(){x<-1; lapply("x",delayedAssign,3); x}; f()
#-- callback-a44
local({zq<-3; sapply("zq",exists)})
#-- callback-a45
f<-function(){zq<-1; Reduce(exists,"zq")}; f()
#-- callback-a46
library(stats); x<-9; f<-function(){x<-1; vapply(c("x","x"),get,1)}; f()
#-- callback-a47
labels<-5; f<-function() is.function(sapply("labels",get)[[1]]); f()
#-- callback-a48
data<-5; sapply("data",get)
#-- callback-a49
f<-function(){zq<-1; g<-get; sapply("zq",function(n) g(n))}; f()
#-- callback-a50
f<-function(){zq<-1; sapply("zq",function(n) exists(n,inherits=FALSE))}; f()
#-- among-b1
f<-function(...) with(list(a=1),...);tryCatch(f(,a),error=function(e) conditionMessage(e))
#-- among-b2
f<-function(...) with(list(a=1),...);tryCatch(f(expr=,a),error=function(e) conditionMessage(e))
#-- among-b3
f<-function(...) within(data.frame(a=1),...);tryCatch(f(,b<-1),error=function(e) conditionMessage(e))
#-- among-b4
f<-function(...) with(list(a=1),...);f(a,,2)
#-- among-b5
f<-function(...) within(list(a=1),...);str(f({b<-2},extra=))
#-- among-b6
f<-function(...) subset(data.frame(a=1:3,b=2),...);f(a>1,,)
#-- among-b7
f<-function(...) subset(data.frame(a=1:3,b=2),...);f(subset=,a)
#-- among-b8
f<-function(...) subset(data.frame(a=1:3,b=2),...);f(select=,a>1)
#-- among-b9
f<-function(...) subset(1:3,...);tryCatch(f(),error=function(e) "err")
#-- among-b10
g<-function(...) subset(data.frame(a=1:3,b=2),...);f<-function(...) g(...);f(,b)
#-- among-b11
f<-function(d,...) subset(d,...);f(data.frame(a=1:3,b=2),,a)
#-- among-c1
for(i in 1:3){with(NULL,if(i==2) break)};i
#-- among-c2
f<-function(){with(NULL,return(1));2};f()
#-- among-c3
f<-function(){with(NULL,y<-5);y};f()
#-- among-c4
with(NULL,y<-5);y
#-- among-c5
f<-function(x){with(NULL,x<-x+1);x};f(1)
#-- among-c6
with(NULL,stop("no"))
#-- among-c7
f<-function() with(NULL,stop("no"));f()
#-- among-c8
tryCatch(with(NULL,stop("no")),error=function(e) conditionMessage(e))
#-- among-c9
with(NULL,mean(as.integer("a")))
#-- among-c10
f<-function(a) with(NULL,warning("w"));f()
#-- among-c11
f<-function(...) with(NULL,sum(...));f(1,2)
#-- among-c13
f<-function(n) with(NULL,on.exit(cat("bye\n")));f();cat("a\n")
#-- among-c14
with(NULL,nope)
#-- among-c15
f<-function(x) with(NULL,x);f()
#-- among-c16
f<-function(x) with(NULL,x);tryCatch(f(),error=function(e) conditionMessage(e))
#-- among-c17
x<-1;with(NULL,{x<<-3;x})
#-- among-c18
f<-function(){x<-1;with(NULL,{x<<-3;x})};f();x
#-- among-c19
with(list(b=1),with(NULL,b))
#-- among-c20
with(list(b=1),{with(NULL,b<-7);b})
#-- among-c21
with(NULL,invisible(3))
#-- among-c22
f<-function(){r<-with(NULL,{for(i in 1:3) if(i==2) break;i});r};f()
#-- among-c23
f<-function(k) with(NULL,function() k);f(4)()
#-- among-c24
f<-function(){g<-function(v) return(v);with(NULL,g(3));4};f()
#-- among-d1
with(list(a=1,a=3),{rm(a);a})
#-- among-d2
with(list(a=1,a=3,a=4),{rm(a);rm(a);a})
#-- among-d3
with(list(a=1,b=2,a=3),{rm(b);a})
#-- among-d4
with(list(a=1,a=3),{a<-8;rm(a);a})
#-- among-d5
with(list(a=1,a=3),sort(ls()))
#-- among-d6
with(list(a=1,a=3),names(environment()))
#-- among-d7
with(list(a=1,a=3),{rm(a);ls()})
#-- among-d8
with(list(a=1,a=3),{rm(a);names(environment())})
#-- among-d9
e<-with(list(a=1,a=3),environment());rm("a",envir=e);e$a
#-- among-d10
e<-with(list(a=1,a=3),environment());e$a<-5;e$a;length(e)
#-- among-d11
with(list(a=1,a=3),{f<-function() {rm("a",inherits=FALSE,envir=parent.env(environment()));a};f()})
#-- among-d12
with(list(a=1,a=3),exists("a"))
#-- among-d13
with(list(a=1,a=3),mget(c("a","a")))
#-- among-d14
with(list(a=1,a=3),eapply(environment(),identity))
#-- among-d15
with(list(a=1,a=3),as.list(environment()))
#-- among-e1
z<-within(list(x=3),{g<-sum;h<-mean});z$g(1:3);z$h(1:3);names(z)
#-- among-e2
z<-within(list(x=3),{x<-function() 1});z$x()
#-- among-e3
z<-within(list(x=3),{s<-quote(a+b);t<-as.name("q")});z
#-- among-e4
z<-within(list(x=1:3,f=2),{f<-function(k) x[k];y<-f(2)});z$y;z$f(3);names(z)
#-- among-e5
z<-within(list(),{f<-function() 1});tryCatch(z$f(),error=function(e) "err")
#-- among-e6
z<-within(list(n=0),{inc<-function() {n<<-n+1;n}});z$inc();z$inc();z$n
#-- among-f1
with(list(x=1),{f<-function(sys.call) sys.call+x;f(2)})
#-- among-f2
with(list(x=1:2),sapply(x,function(Recall) Recall*2))
#-- among-f3
with(list(x=1),{on.exit<-3;g<-function() on.exit+x;g()})
#-- among-f4
with(list(nargs=1),{f<-function() nargs+1;f()})
#-- among-f5
with(list(x=1),{f<-function(...) nargs();f(1,2)})
#-- among-f6
with(list(x=1),{f<-function(a) match.arg(a,"b");f("b")})
#-- more-g1
f<-function(x,y){with(NULL,y)};f(,3)
#-- more-g2
f<-function(x,y){with(NULL,{y<-y+1;y})};f(,3)
#-- more-g3
f<-function(x,y){with(NULL,y<-y+1);y};f(,3)
#-- more-g4
f<-function(x,y){with(NULL,return(y));9};f(,3)
#-- more-g5
f<-function(x,y){for(i in 1:3) with(NULL,if(i==2) break);i};f(,3)
#-- more-g6
f<-function(x,y){tryCatch(with(NULL,stop(y)),error=function(e) conditionMessage(e))};f(,"m")
#-- more-g7
f<-function(x,y){with(NULL,exists("y"))};f(,3)
#-- more-g8
f<-function(x){with(NULL,missing(x))};f()
#-- more-g9
f<-function(x){with(NULL,with(NULL,missing(x)))};f()
#-- more-g10
f<-function(x){with(list(b=2),with(NULL,b))};f()
#-- more-g11
f<-function(x){g<-function(z=5) z;with(NULL,g())};f()
#-- more-g12
f<-function(x){g<-function(z=5) z;with(NULL,g(x))};f()
#-- more-g13
f<-function(x,y){sapply(1:2,function(i) with(NULL,i*y))};f(,3)
#-- more-g14
f<-function(x,y){w<-with(NULL,{y;invisible(2)});w};f(,3)
#-- more-g15
f<-function(x) with(NULL,(1:4)[x]);f(2)
#-- more-g16
f<-function(x) with(NULL,matrix(1:4,2)[x,1]);f()
#-- more-h2
x1<-3;x2<-4;mapply(get,c("x1","x2"))
#-- more-h3
x1<-3;x2<-4;sapply(paste0("x",1:2),get)
#-- more-h4
x1<-3;f<-function() sum(sapply(c("x1","x1"),get));f()
#-- more-h5
x1<-3;f<-function() {x1<-10;sum(sapply(c("x1","x1"),get,envir=environment()))};f()
#-- more-h6
x1<-3;f<-function() {x1<-10;e<-environment();sum(sapply(c("x1","x1"),function(n) get(n,envir=e)))};f()
#-- more-h7
x1<-3;f<-function() {x1<-10;mget("x1")};f()
#-- more-h8
f<-function(){invisible(lapply(c("p1","p2"),function(n) assign(n,1,envir=globalenv())))};f();p1+p2
#-- more-h9
invisible(sapply(c("p1","p2"),assign,7,envir=globalenv()));p1+p2
#-- more-h10
invisible(sapply(c("p1","p2"),assign,7,pos=1));p1+p2
#-- more-h11
invisible(sapply(c("p1","p2"),assign,7,inherits=TRUE));tryCatch(p1+p2,error=function(e) "err")
#-- more-h12
p1<-1;f<-function(){p1<-2;invisible(sapply("p1",assign,7,inherits=TRUE));p1};f();p1
#-- more-h13
library(stats);attach(list(qq=5));f<-function(){qq<-1;sapply("qq",get)};f()
#-- more-h14
f<-function(){m<-function(v) v+1;sapply("m",exists,mode="function")};f()
#-- more-h15
m<-function(v) v+1;f<-function() sapply("m",get)[[1]](2);f()
#-- more-h16
f<-function(){m1<-function(v) v+1;do.call("m1",list(1))};f()
#-- more-h17
f<-function(){m1<-1;sapply("m1",get0)};is.null(f()[[1]])
#-- more-h18
d1<-data.frame(a=1:2);d2x<-data.frame(a=3:4);do.call(rbind,lapply(c("d1","d2x"),get))
#-- more-h19
d1<-data.frame(a=1:2);f<-function(){d1<-data.frame(a=9);lapply("d1",get)[[1]]$a};f()
#-- more-h25
v1<-5;f<-function(){v1<-6;"v1" |> sapply(FUN=get)};f()
#-- more-i1
subset(data.frame(a=1),{ls();rev(stop("x"))})
#-- more-i2
a<-4;eval(quote({rm(a);a}),list(a=1,b=2,a=3))
#-- more-i3
a<-4;evalq({rm(a);b<-a;b},list(a=1,b=2,a=3))
#-- more-i4
a<-4;x<-list(a=1,a=3);r<-eval(quote({a<<-10;a}),x);r;a
#-- more-i5
d<-data.frame(a=1:2,b=3:4,a=5:6,check.names=FALSE);with(d,{rm(a);a})
#-- more-i6
d<-data.frame(a=1:2,a=5:6,check.names=FALSE);tryCatch(within(d,b<-1),error=function(e) "err")
#-- more-i7
d<-data.frame(a=1:2,a=5:6,check.names=FALSE);subset(d,{ls();a>1})
#-- line-243
with(list(a=1),{ls();mean(stop("x"))})
#-- line-244
with(list(a=1),{ls();rev(stop("x"))})
#-- line-245
with(list(a=1),{ls();median(mean(stop("x")))})
#-- line-246
with(list(a=1),{ls();mean(a+"x")})
#-- line-247
with(list(a=1),{ls();sum(mean(stop("x")))})
#-- line-248
with(list(a=1),{ls();mean(sum(stop("x")))})
#-- line-249
with(list(a=1),{ls();paste(stop("x"))})
