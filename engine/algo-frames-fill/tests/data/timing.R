.libPaths(c(commandArgs(TRUE)[1],.libPaths())); suppressMessages(library(zoo)); set.seed(1)
for(n in c(1e5,1e6)){v<-round(runif(n,-100,100),4);v[runif(n)<.3]<-NA;x<-cumsum(as.numeric(sample.int(1e9,n,TRUE))); b<-function(f) min(sapply(1:5,function(i) system.time(f())[3]))*1e3
cat(n,"locf0",b(function() na.locf0(v)),"approx x",b(function() na.approx(v,x=x,na.rm=FALSE)),"\n")}
