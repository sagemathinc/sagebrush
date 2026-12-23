# A model frame's columns keep their names when rows or columns are selected, so that identical() sees them.
#-- mfn1
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(identical(m[,], model.frame(y ~ x)))
#-- mfn2
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[,]; names(x) <- NULL; print(identical(r, model.frame(y ~ x)))
#-- mfn3
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); names(x) <- NULL; m <- m[,]; print(identical(m, model.frame(y ~ x)))
#-- mfn4
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); print(identical(n[,], model.frame(yy ~ z)))
#-- mfn5
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[,]; names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)))
#-- mfn6
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(identical(head(m), model.frame(y ~ x)))
#-- mfn7
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- head(m); names(x) <- NULL; print(identical(r, model.frame(y ~ x)))
#-- mfn8
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); names(x) <- NULL; m <- head(m); print(identical(m, model.frame(y ~ x)))
#-- mfn9
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); print(identical(head(n), model.frame(yy ~ z)))
#-- mfn10
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- head(n); names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)))
#-- mfn11
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(identical(m[1:3,], model.frame(y ~ x)))
#-- mfn12
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[1:3,]; names(x) <- NULL; print(identical(r, model.frame(y ~ x)))
#-- mfn13
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); names(x) <- NULL; m <- m[1:3,]; print(identical(m, model.frame(y ~ x)))
#-- mfn14
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); print(identical(n[1:3,], model.frame(yy ~ z)))
#-- mfn15
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[1:3,]; names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)))
#-- mfn16
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(identical(tail(m), model.frame(y ~ x)))
#-- mfn17
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- tail(m); names(x) <- NULL; print(identical(r, model.frame(y ~ x)))
#-- mfn18
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); names(x) <- NULL; m <- tail(m); print(identical(m, model.frame(y ~ x)))
#-- mfn19
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); print(identical(tail(n), model.frame(yy ~ z)))
#-- mfn20
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- tail(n); names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)))
#-- mfn21
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(identical(m[c(TRUE,TRUE,TRUE),], model.frame(y ~ x)))
#-- mfn22
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[c(TRUE,TRUE,TRUE),]; names(x) <- NULL; print(identical(r, model.frame(y ~ x)))
#-- mfn23
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); names(x) <- NULL; m <- m[c(TRUE,TRUE,TRUE),]; print(identical(m, model.frame(y ~ x)))
#-- mfn24
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); print(identical(n[c(TRUE,TRUE,TRUE),], model.frame(yy ~ z)))
#-- mfn25
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[c(TRUE,TRUE,TRUE),]; names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)))
#-- mfn26
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[2:3,]; print(identical(r, model.frame(y ~ x)[2:3,])); names(x) <- NULL; print(identical(r, model.frame(y ~ x)[2:3,]))
#-- mfn27
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[2:3,]; print(identical(r, model.frame(yy ~ z)[2:3,])); names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)[2:3,]))
#-- mfn28
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[c(3,1),]; print(identical(r, model.frame(y ~ x)[c(3,1),])); names(x) <- NULL; print(identical(r, model.frame(y ~ x)[c(3,1),]))
#-- mfn29
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[c(3,1),]; print(identical(r, model.frame(yy ~ z)[c(3,1),])); names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)[c(3,1),]))
#-- mfn30
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[1:2,]; print(identical(r, model.frame(y ~ x)[1:2,])); names(x) <- NULL; print(identical(r, model.frame(y ~ x)[1:2,]))
#-- mfn31
yy <- c(p=1,q=2,r=3); z <- c(4,5,6); n <- model.frame(yy ~ z); r <- n[1:2,]; print(identical(r, model.frame(yy ~ z)[1:2,])); names(yy) <- NULL; print(identical(r, model.frame(yy ~ z)[1:2,]))
#-- mfn32
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- head(m,2); print(names(r$x)); print(rownames(r)); print(r)
#-- mfn33
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- head(m,0); print(names(r$x)); print(rownames(r)); print(r)
#-- mfn34
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- tail(m,2); print(names(r$x)); print(rownames(r)); print(r)
#-- mfn35
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[-1,]; print(names(r$x)); print(rownames(r)); print(r)
#-- mfn36
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[x>1,]; print(names(r$x)); print(rownames(r)); print(r)
#-- mfn37
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[,1:2]; print(names(r$x)); print(rownames(r)); print(r)
#-- mfn38
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[2:3,2,drop=FALSE]; print(names(r$x)); print(rownames(r)); print(r)
#-- mfn39
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- subset(m,x>1); print(names(r$x)); print(rownames(r)); print(r)
#-- mfn40
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); r <- m[order(-m$x),]; print(names(r$x)); print(rownames(r)); print(r)
#-- mfn41
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); print(m[2:3,"x"]); print(m[,"x"]); str(m[1:2,2]); print(with(m[2:3,], x))
#-- mfn42
y <- 1:3; x <- c(a=1,b=2,c=3); m <- model.frame(y ~ x); for (e in m[2:3,]) print(e)
#-- mfn43
y <- 1:3; x <- c(a=1,2,c=3); m <- model.frame(y ~ x); print(names(m[2:3,]$x))
#-- mfn44
y <- 1:3; f <- factor(c(a="u",b="v",c="u")); g <- model.frame(y ~ f); r <- g[2:3,]; print(names(r$f)); print(class(r$f)); print(r$f); print(identical(g[,], g)); print(identical(head(g), g))
#-- mfn45
y <- 1:3; i <- I(c(a=1,b=2,c=3)); g <- model.frame(y ~ i); r <- g[2:3,]; print(names(r$i)); print(class(r$i)); print(r$i); print(identical(g[,], g)); print(identical(head(g), g))
#-- mfn46
y <- 1:3; s <- c(a="u",b="v",c="u"); g <- model.frame(y ~ s); r <- g[2:3,]; print(names(r$s)); print(class(r$s)); print(r$s); print(identical(g[,], g)); print(identical(head(g), g))
#-- mfn47
y <- 1:3; l <- c(a=TRUE,b=FALSE,c=TRUE); g <- model.frame(y ~ l); r <- g[2:3,]; print(names(r$l)); print(class(r$l)); print(r$l); print(identical(g[,], g)); print(identical(head(g), g))
#-- mfn48
yy <- c(p=1,q=2,r=3); w <- c(p=1,q=NA,r=3); k <- model.frame(yy ~ w); print(names(k[2:1,]$w)); print(names(k[2:1,]$yy)); print(rownames(k[2:1,])); print(identical(k[,],k)); print(identical(head(k),k))
#-- mfn49
d <- data.frame(y=1:3); d$x <- c(a=1,b=2,c=3); print(names(d[2:3,]$x)); print(names(d[,"x"])); d <- data.frame(x=c(a=1,b=2,c=3)); print(d[2:3,]); print(names(d$x))
