# An Introduction to R, version 4.6.2 (2026-10-29), chapter 12.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-12-01
# Manual section #Displaying-multivariate-data-1
# Set up the objects described in the manual.
X <- data.frame(a = 1:4, b = c(4, 1, 3, 2), c = 2:5)
pairs(X)

#-- intro-12-02
# Manual section #Displaying-multivariate-data-1
# Set up the objects described in the manual.
a <- rep(1:4, 4)
b <- a + rep(1:4, each = 4)
c <- rep(1:4, each = 4)
coplot(a ~ b | c)

#-- intro-12-03
# Manual section #Displaying-multivariate-data-1
# Set up the objects described in the manual.
a <- rep(1:4, 4)
b <- a + rep(1:4, each = 4)
c <- rep(1:4, each = 4)
d <- rep(c(1, 2), 8)
coplot(a ~ b | c + d)

#-- intro-12-04
# Manual section #Low_002dlevel-plotting-commands-1
# Set up the objects described in the manual.
x <- 1:3
y <- x^2
names <- c("a", "b", "c")
plot(x, y, type="n"); text(x, y, names)

#-- intro-12-05
# Manual section #Mathematical-annotation-1
# Set up the objects described in the manual.
x <- 1
y <- 1
plot(x, y, type = "n")
text(x, y, expression(paste(bgroup("(", atop(n, x), ")"), p^x, q^{n-x})))

#-- intro-12-06
# Manual section #Mathematical-annotation-1
# Run help examples and demos without echoing their code.
help(plotmath)
example(plotmath, echo = FALSE, ask = FALSE)
demo(plotmath, echo = FALSE, ask = FALSE)

#-- intro-12-07
# Manual section #Hershey-vector-fonts-1
# Run help examples and demos without echoing their code.
help(Hershey)
demo(Hershey, echo = FALSE, ask = FALSE)
help(Japanese)
demo(Japanese, echo = FALSE, ask = FALSE)

#-- intro-12-08
# Manual section #Interacting-with-graphics-1
# Set up the objects described in the manual.
plot(1:3, 1:3)
text(locator(1), "Outlier", adj=0)

#-- intro-12-09
# Manual section #Interacting-with-graphics-1
# Set up the objects described in the manual.
x <- 1:3
y <- x^2
plot(x, y)
identify(x, y)

#-- intro-12-10
# Manual section #Permanent-changes_003a-The-par_0028_0029-function
oldpar <- par(col=4, lty=2)
# ... plotting commands ...
par(oldpar)

#-- intro-12-11
# Manual section #Permanent-changes_003a-The-par_0028_0029-function
oldpar <- par(no.readonly=TRUE)
# ... plotting commands ...
par(oldpar)

#-- intro-12-12
# Manual section #Temporary-changes_003a-Arguments-to-graphics-functions
# Set up the objects described in the manual.
x <- 1:3
y <- x^2
plot(x, y, pch="+")

#-- intro-12-13
# Manual section #Graphical-elements-1
# Set up the objects described in the manual.
plot(1:3, 1:3)
legend(locator(1), as.character(0:25), pch = 0:25)

#-- intro-12-14
# Manual section #Device-drivers-1
postscript()

#-- intro-12-15
# Manual section #Device-drivers-1
# Set up the objects described in the manual.
postscript()
dev.off()

#-- intro-12-16
# Manual section #PostScript-diagrams-for-typeset-documents-1
postscript("file.ps", horizontal=FALSE, height=5, pointsize=10)

#-- intro-12-17
# Manual section #PostScript-diagrams-for-typeset-documents-1
postscript("plot1.eps", horizontal=FALSE, onefile=FALSE,
             height=8, width=6, pointsize=10)
