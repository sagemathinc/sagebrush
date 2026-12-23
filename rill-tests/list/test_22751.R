# Rill corpus: lists as text, duplicated(), ==, factor(), sprintf(), format() and ifelse() (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- list-22751-1
list(c(a="hello"))=="hello"
#-- list-22751-2
list(c(a="hello"),"b",c(a=1),c(z=NA_character_),factor("hello"))=="hello"
list(c(a=1))==1
list(c(a=1))=="1"
#-- list-22751-3
as.character(list(c(a="hello"),c(a=1),c(a=TRUE),c(a=1L),c(a=1.5),c(a="x",b="y"),c(a=NA),c(a=NA_character_),c(a=2i)))
#-- list-22751-4
x<-list(c(a="hello"))
paste(x)
match("hello",x)
x %in% "hello"
nchar(x)
toupper(x)
sprintf("%s",x)
"hello"!=x
list(p=c(a="hello"))=="hello"
#-- list-22751-5
as.character(list(factor(c("u","v")),as.Date(1),as.Date(1:2),matrix(1:4,2),matrix("a"),as.Date(c(a=1)),as.Date(c(a=1,b=2))))
#-- list-22751-6
as.character(list(list(a=1),list(c(a=1)),list(c(a="x")),list("x"),list(1L),list(1:2),list(list())))
#-- list-22751-7
list(factor("a"),as.Date(1),c(b="1"),matrix("a"))=="a"
list(factor("a"))=="1"
list(list("a"),"a")=="a"
#-- list-22751-8
list(c(a="b"))<"c"
list(quote(a),"b")=="a"
list(1,"a",TRUE)=="TRUE"
list(c("a","b"),"a")=="a"
list(NULL,"a")=="a"
#-- list-22751-9
list(quote(a+b))=="a+b"
#-- list-22751-10
list(quote(a+b),1)=="a + b"
list(character(0),"a")=="a"
#-- list-22751-11
list(c(1,2),"a")=="a"
#-- list-22751-12
list(list(1),"a")=="a"
list(list("a"),"a")=="list(\"a\")"
#-- list-22751-13
as.character(list(c(a="hello",b="x")))
unlist(list(c(a="hello")))
list(c(a="1"))==1
#-- list-22751-14
ifelse(c(TRUE,FALSE),list(1),NULL)
#-- list-22751-15
ifelse(c(TRUE,FALSE),NULL,list(1))
#-- list-22751-16
ifelse(c(FALSE,FALSE),list(1),NULL)
#-- list-22751-17
ifelse(c(TRUE,FALSE,NA,FALSE),list(1,2),NULL)
ifelse(c(a=TRUE,b=FALSE),list(1),NULL)
#-- list-22751-18
ifelse(c(TRUE,FALSE),list(),NULL)
#-- list-22751-19
ifelse(c(TRUE,FALSE),list(),1)
#-- list-22751-20
ifelse(c(TRUE,FALSE),1,list())
#-- list-22751-21
ifelse(c(TRUE,TRUE),NULL,list(1))
#-- list-22751-22
ifelse(c(FALSE,TRUE,FALSE),list("a",2,3),NULL)
ifelse(matrix(c(TRUE,FALSE,TRUE,TRUE),2),list(1),NULL)
#-- list-22751-23
ifelse(c(TRUE,FALSE,FALSE),1,NULL)
#-- list-22751-24
ifelse(c(TRUE,FALSE),integer(0),1)
ifelse(c(TRUE,FALSE),1,integer(0))
#-- list-22751-25
ifelse(c(TRUE,FALSE),list(1),integer(0))
#-- list-22751-26
ifelse(c(TRUE,FALSE,NA),integer(0),list(1))
#-- list-22751-27
ifelse(c(FALSE,TRUE,FALSE,FALSE),list(1),NULL)
ifelse(c(NA,TRUE,FALSE),list(1),NULL)
#-- list-22751-28
factor(list(1,1))
#-- list-22751-29
factor(list(1))
factor(list("a","a"))
factor(list())
#-- list-22751-30
factor(list(1,1L))
factor(list(1,2))
#-- list-22751-31
factor(list(a=1,b=1))
factor(list(1:2,1:2))
factor(list(NA,NA))
factor(list(NULL,NULL))
#-- list-22751-32
factor(list(1,NA))
#-- list-22751-33
factor(list("a",NA))
#-- list-22751-34
factor(list("a","a"),labels="z")
factor(list(1,1),levels=1)
factor(list(1,2,1),levels=1:2)
#-- list-22751-35
factor(list(TRUE,TRUE))
factor(list(list(1),list(1)))
factor(list(factor("a"),factor("a")))
#-- list-22751-36
factor(list(NA,1,1))
#-- list-22751-37
factor(list(c(NA,1),c(NA,1)))
#-- list-22751-38
factor(list(NaN,NaN))
factor(list(NA_character_,NA_character_))
factor(list(NA,NA_real_))
#-- list-22751-39
ordered(list(1,1))
factor(list(1,1),ordered=TRUE)
factor(list(as.Date(1),as.Date(1)))
#-- list-22751-40
factor(list(NA))
factor(list(a=NULL))
factor(list(a=NA,b=1,c=1))
#-- list-22751-41
factor(list(1i,1i))
factor(list(quote(a),quote(a)))
#-- list-22751-42
sprintf(c("x","%s"),list("a","b"))
#-- list-22751-43
sprintf("x",list("a","b"))
#-- list-22751-44
sprintf(c("%s","x"),list("a","b"))
sprintf(c("%s","%s"),list("a","b"))
sprintf(c("%s","%d"),list("a",1L))
#-- list-22751-45
sprintf(c("%d","%s"),list(1L,"b"))
#-- list-22751-46
sprintf("%s %s",list("a","b"),list("c","d"))
sprintf("%s",list(1,2))
sprintf("%s",list(1:2,"a"))
#-- list-22751-47
sprintf(c("%f","x"),list(1,2))
sprintf(c("%f","%s"),list(1,2))
#-- list-22751-48
sprintf(c("x","%f"),list(1,2))
#-- list-22751-49
sprintf(c("%%","%s"),list("a","b"))
#-- list-22751-50
sprintf(c("%2$s","%1$s"),list("a","b"),"q")
#-- list-22751-51
sprintf(c("%2$s","%1$s"),"q",list("a","b"))
#-- list-22751-52
sprintf(c("%s","%2$s"),"q",list("a","b"))
#-- list-22751-53
sprintf(c("x %1$s","y","%1$s"),list("a","b","c"))
#-- list-22751-54
sprintf(c(NA,"%s"),list("a","b"))
#-- list-22751-55
sprintf(character(0),list("a"))
sprintf("a",list())
sprintf("a",NULL)
#-- list-22751-56
sprintf("%s",list(quote(a),"b"))
#-- list-22751-57
sprintf(c("x","%s"),list("a","b"),1)
#-- list-22751-58
sprintf(c("%s","%s"),"k",list("a","b"))
#-- list-22751-59
sprintf("%s and %d",list("a","b"),1:2)
sprintf(c("%s and %f"),list("a","b"),list(1,2))
#-- list-22751-60
sprintf(c("a","b"),list(1,2))
#-- list-22751-61
sprintf("%s",list(NULL,"a"))
sprintf("%*d",list(3L),1L)
#-- list-22751-62
sprintf(c("x %%","%5s"),list("a","b"))
#-- list-22751-63
sprintf(c("%d"),list(1L,2L))
#-- list-22751-64
format(list(c(1+1i,200+300i)))
#-- list-22751-65
format(list(c(1.5+1i,200+300.25i),c(-1-1i,NA),1i,c(1e10+1i,1+1e-5i)))
format(list(c(a=1+10i,b=100-1i)))
#-- list-22751-66
d<-data.frame(x=1:2)
d$l<-list(c(1+1i,200+300i),2)
d
#-- list-22751-67
format(c(1+1i,200+300i))
format(list(1+0i,NA_complex_,c(NA,1i),complex(real=NaN,imaginary=1),complex(real=Inf,imaginary=-1)))
#-- list-22751-68
format(list(c(1.123456789+1i,2+2i)),digits=3)
format(list(c(0.001+1000i,2+2i)))
#-- list-22751-69
dim(list(1,2)==matrix(numeric(),2,0))
#-- list-22751-70
list(1,2)==matrix(numeric(),2,0)
matrix(numeric(),0,2)==list(1,2)
list()==matrix(numeric(),2,0)
list()==matrix(1:4,2)
list(1)==numeric(0)
#-- list-22751-71
list(1,2)==matrix(character(),2,0)
list(a=1,b=2)==matrix(character(),0,3)
#-- list-22751-72
list(1,2)==array(numeric(),c(1,0,2))
list(1,2)==array(numeric(),0)
#-- list-22751-73
list(1,2)==matrix(numeric(),2,0,dimnames=list(c("a","b"),NULL))
list(1,2)<matrix(logical(),2,0)
#-- list-22751-74
numeric()==matrix(numeric(),2,0)
1:2==matrix(numeric(),2,0)
1:2+matrix(numeric(),2,0)
NULL==matrix(1:4,2)
#-- list-22751-75
list(a=1,b=2)==numeric(0)
list()==c(a=1)
list()==c(a=1)[0]
#-- list-22751-76
list(1,2,3,4)==matrix(1:4,2)
list(1,2)==matrix(1:4,2)
list(a=1,b=2)==array(1:2,2,list(c("x","y")))
#-- list-22751-77
list(1,2)==as.Date(character())
as.Date(character())==list(1)
#-- list-22751-78
list(1,2,3)==matrix(1:4,2)
#-- list-22751-79
x<-list(1)
for(i in 1:1000)x<-list(x)
duplicated(x)
#-- list-22751-80
x<-list(1)
for(i in 1:300)x<-list(x)
nchar(as.character(list(x)))
#-- list-22751-81
x<-list(1)
for(i in 1:3000)x<-list(x)
nchar(as.character(list(x)))
#-- list-22751-82
x<-list(1)
for(i in 1:1000)x<-list(x)
list(x)=="a"
factor(list(x,x))
#-- list-22751-83
x<-list(1)
for(i in 1:1000)x<-list(x)
identical(x,x)
is.na(x)
nchar(paste(x))
#-- list-22751-84
nchar(as.character(list(rep(1,200))))
#-- list-22751-85
x<-as.character(list(rep(1,200)))
x
#-- list-22751-86
as.character(list(rep(c("abc","de"),40)))
as.character(list(c(1:60+0.5)))
#-- list-22751-87
as.character(list(rep(TRUE,300)))
as.character(list(c(1L,5L,rep(3L,250))))
#-- list-22751-88
as.character(list(setNames(1:100,paste0("n",1:100))))
#-- list-22751-89
as.character(list(as.list(1:200)))
#-- list-22751-90
for (n in c(10,50,120,150,160,166,167,168,169,170,171,172,180,300,340,1000,5000)) cat(n,nchar(as.character(list(rep(1,n)))),"\n")
#-- list-22751-91
paste(list(rep(1,200)))
nchar(list(rep(1,200)))
list(rep(1,200))==paste0("c(",paste(rep(1,200),collapse=", "),")")
#-- list-22751-92
x<-list(list(rep(1,200),rep("a",200)))
as.character(x)
as.character(list(rep("a b",150)))
#-- list-22751-93
as.character(list(strrep("a",700)))
as.character(list(c(strrep("a",600),"b","c")))
as.character(list(c("b",strrep("a",600),"b","c")))
#-- list-22751-94
as.character(list(rep(100,200),rep(1000000,200)+0.5,rep(1i,100)))
#-- list-22751-95
s<-as.character(list(rep(1,1000)))
p<-gregexpr("\n",s)[[1]]
as.integer(p)
substring(s,p-4,p+4)
#-- list-22751-96
f<-function(v){s<-as.character(list(v)); p<-gregexpr("\n",s)[[1]]; cat(nchar(s),":",as.integer(p),"\n"); if(p[1]>0) print(substring(s,p-5,p+8))}
f(c(strrep("a",490),rep("b",300)))
for(k in 480:500) f(c(strrep("a",k),"b","c"))
f(c("b",strrep("a",600),"b","c"))
f(c(strrep("a",600),strrep("a",600),"b","c"))
#-- list-22751-97
f<-function(v){s<-as.character(list(v)); p<-gregexpr("\n",s)[[1]]; cat(nchar(s),":",as.integer(p),"\n"); if(p[1]>0) print(substring(s,p-5,p+8))}
x<-list(1)
for(i in 1:300)x<-list(x)
f(x)
#-- list-22751-98
f<-function(v){s<-as.character(list(v)); p<-gregexpr("\n",s)[[1]]; cat(nchar(s),":",as.integer(p),"\n"); if(p[1]>0) print(substring(s,p-5,p+8))}
f(as.list(rep(1,1000)))
f(list(as.list(rep(1,1000))))
f(list(list(list(rep(1,1000)))))
f(list(rep(1,200),rep(1,200)))
#-- list-22751-99
f<-function(v){s<-as.character(list(v)); p<-gregexpr("\n",s)[[1]]; cat(nchar(s),":",as.integer(p),"\n"); if(p[1]>0) print(substring(s,p-5,p+8))}
f(setNames(rep(1,400),rep("n",400)))
f(setNames(as.list(rep(1,400)),rep("n",400)))
f(rep("é",400))
f(rep("\n",400))
f(list(list(1,2,3),rep("q",400),list(rep("z",400))))
#-- list-22751-100
f<-function(v){s<-as.character(list(v)); p<-gregexpr("\n",s)[[1]]; cat(nchar(s),":",as.integer(p),"\n"); if(p[1]>0) print(substring(s,p-5,p+8))}
x<-list(1)
for(i in 1:98)x<-list(x)
f(x)
x<-list(1)
for(i in 1:99)x<-list(x)
f(x)
x<-list(1)
for(i in 1:100)x<-list(x)
f(x)
x<-list(1,2)
for(i in 1:200)x<-list(x,3)
f(x)
x<-list(1,2)
for(i in 1:200)x<-list(a=x,b=3)
f(x)
#-- list-22751-101
as.character(list(list(1:3,c(1L,3L)),c(1L,3L),c(1,NA),c(2,3),NA_integer_,c(NA,NA),c(NA_integer_,NA),c(NA_real_,NA),c(NA_character_,NA),c(NA,2L),list(NA_integer_),list(NA_character_,NA_real_),c(TRUE,NA),1:1,c(a=1L,b=2L),list(1:2+0),c(1,2,3),5:1,list(5:1)))
#-- list-22751-102
f<-function(k,v){s<-as.character(list(list(strrep("a",k),v))); l<-strsplit(s,"\n")[[1]]; cat(k,nchar(l),"\n")}
for(k in 484:496) f(k,c(1,2))
for(k in 484:496) f(k,list(1,2))
for(k in 484:496) f(k,c(aa=1,b=2))
for(k in 484:496) f(k,list(aa=1,b=2))
#-- list-22751-103
duplicated(list(list(1,2),list(list(1,2)),list(1,list(2)),list(1,2),list(),NULL,list(NULL)))
#-- list-22751-104
unique(list(1i,1i,2))
duplicated(list(quote(a),quote(a),quote(a+b),quote(a+b)))
#-- list-22751-105
duplicated(list(c(1,NA),c(1,NaN),c(1,NA)))
duplicated(list(1:3,c(1L,2L,3L),c(1,2,3)))
duplicated(list("a",factor("a"),factor("a")))
#-- list-22751-106
duplicated(list(complex(real=NA,imaginary=1),complex(real=NaN,imaginary=1),complex(real=NaN,imaginary=1),NA_complex_))
#-- list-22751-107
duplicated(list(data.frame(a=1:2),data.frame(a=1:2,row.names=1:2),data.frame(a=1:2,row.names=c("a","b"))))
#-- list-22751-108
duplicated(list(as.Date(1),as.Date(1),1,factor("a"),factor("a"),factor("a",levels=c("a","b")),table("a"),table("a")))
#-- list-22751-109
duplicated(list(quote(f(x=1)),quote(f(1)),quote(f(1)),quote(f(x,)),quote(f(x,)),quote(f())))
#-- list-22751-110
x<-list(1)
for(i in 1:1000)x<-list(x)
y<-list(2)
for(i in 1:1000)y<-list(y)
duplicated(list(x,y,x))
unique(list(1,2,1))
#-- list-22751-111
as.character(list(c(1L,NA),matrix(1:4,2),factor(c("a","b")),c(z="q"),matrix("a"),as.Date(1:2)))
as.character(list(list(c(z="q"),"r",factor("a"))))
