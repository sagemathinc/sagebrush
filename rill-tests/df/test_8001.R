# Rill corpus: a model frame's row names are given ones, not automatic, and its rows keep its terms (#8001, #8002).
# Each case runs in a fresh R session; its recorded output is test_8001.out.json (run.py --regen).
#-- mf00
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(as.character(attr(data.frame(m, w = c(a=1L,b=2L,c=3L)), "row.names")))
#-- mf01
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(data.frame(m, w = 1:6))
#-- mf02
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(data.frame(w = c(a=1L,b=2L,c=3L), m))
#-- mf03
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(data.frame(m, w = 1:3))
#-- mf04
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); cat(typeof(attr(m,"row.names")), "\n"); print(rownames(m))
#-- mf05
m <- data.frame(y=1:3,row.names=c("1","2","3")); print(data.frame(m, w = c(a=1L,b=2L,c=3L)))
#-- mf06
m <- data.frame(y=1:3,row.names=c("p","q","r")); print(data.frame(m, w = 1:6))
#-- mf07
m <- data.frame(y=1:3); print(data.frame(m, w = c(a=1L,b=2L,c=3L)))
#-- mf08
m <- data.frame(y=1:4)[2:4,,drop=FALSE]; print(data.frame(m, w = c(a=1L,b=2L,c=3L)))
#-- mf09
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z,data.frame(y=1:3,z=4:6)); print(data.frame(m, w = c(a=1L,b=2L,c=3L)))
#-- mf10
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z,data.frame(y=1:3,z=4:6)); cat(typeof(attr(m,"row.names")),"\n"); print(data.frame(m, w=1:6))
#-- mf11
y <- c(1,NA,3); z <- 0:2; m <- model.frame(y ~ z); print(data.frame(m, w = c(a=1L,b=2L)))
#-- mf12
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(data.frame(q=m, w = c(a=1L,b=2L,c=3L)))
#-- mf13
y <- 1:3; z <- 0:2; m <- model.frame(y ~ z); print(data.frame(m[1:2,], w = c(a=1L,b=2L)))
#-- mf14
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m)
#-- mf15
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:2,])
#-- mf16
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:2,,drop=FALSE])
#-- mf17
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[m$z>0,])
#-- mf18
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:2,1:2])
#-- mf19
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:2,"y",drop=FALSE])
#-- mf20
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[,1:2])
#-- mf21
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[,2:1])
#-- mf22
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m["y"])
#-- mf23
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:2])
#-- mf24
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[2:1])
#-- mf25
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[])
#-- mf26
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[1:3,])
#-- mf27
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[-1,])
#-- mf28
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[0,])
#-- mf29
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[,1,drop=FALSE])
#-- mf30
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(head(m,2))
#-- mf31
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(subset(m,z>0))
#-- mf32
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); a(m[order(m$z),])
#-- mf33
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); print(data.frame(m[1:2,],w=c(a=1L,b=2L)))
#-- mf34
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); print(data.frame(m[1:2,],w=1:4))
#-- mf35
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); d<-data.frame(y=1:3,z=4:6); m<-model.frame(y~z,d); print(data.frame(m[1:2,],w=c(a=1L,b=2L))); print(data.frame(m[3:2,],w=c(a=1L,b=2L)))
#-- mf36
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); names(m)<-c("u","v"); a(m)
#-- mf37
y <- c(1,NA,3,5); z <- 0:3; m <- model.frame(y ~ z); a <- function(d) cat(is.null(attr(d,"terms")), is.null(attr(d,"na.action")), "\n"); print(m[1:2,])
#-- mf38
y <- c(1,2,4,5); x <- 0:3; m <- model.frame(y ~ x); print(attr(m[2:3,],"terms"))
