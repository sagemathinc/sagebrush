# Rill corpus: one row of a frame with a list column, and data.frame() of a list with elements named like its arguments (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- df-22751-1
d<-data.frame(x=1:2)
d$l<-list(3,4)
d[1,,drop=TRUE]
str(d[1,,drop=TRUE])
#-- df-22751-2
d<-data.frame(x=1:3)
d$l<-list(3,"a",1:4)
d[2,,drop=TRUE]
d[2:3,,drop=TRUE]
d[,2,drop=TRUE]
d[3,2,drop=TRUE]
d[3,2:1,drop=TRUE]
#-- df-22751-3
d<-data.frame(x=1:3)
d$l<-list(a=3,b="a",c=1:4)
d[2,,drop=TRUE]
d[,2]
d[2,2]
#-- df-22751-4
d<-data.frame(x=1)
d$l<-list(3)
d[,,drop=TRUE]
d[TRUE,,drop=TRUE]
#-- df-22751-5
d<-data.frame(x=1:2)
d$l<-list(NULL,4)
d[1,,drop=TRUE]
d[1,2]
str(d[1:2,])
#-- df-22751-6
d<-data.frame(x=1:2)
d$l<-list(1,4)
d[0,,drop=TRUE]
str(d[0,])
#-- df-22751-7
names(data.frame(list(row.names=1:2,b=2:3)))
#-- df-22751-8
d<-data.frame(list(row.names=1:2,b=2:3))
d
data.frame(list(a=1,stringsAsFactors=TRUE))
data.frame(list(check.names=1,b=2))
#-- df-22751-9
data.frame(list(a="x",stringsAsFactors=TRUE),stringsAsFactors=TRUE)$a
data.frame(v=list(row.names=1:2,b=2:3))
data.frame(list(row.names=c("a","b")))
#-- df-22751-10
data.frame(list(check.rows=1,fix.empty.names=2,b=2))
data.frame(list(row.names=NULL,b=2))
data.frame(list(list(row.names=1:2,b=1)))
#-- df-22751-11
data.frame(list(row.names=c("a","b"),b=1:2),row.names=c("p","q"))
data.frame(list(row.n=1:2,b=1))
#-- df-22751-12
data.frame(list(check.names=1:2,`a b`=2:3))
data.frame(list(check.names=FALSE,`a b`=2:3),check.names=FALSE)
data.frame(list(stringsAsFactors=FALSE,`a b`="s"),stringsAsFactors=TRUE)[[2]]
