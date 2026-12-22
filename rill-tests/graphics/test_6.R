# boxplot()'s positions, overlays, notches and pars, as R 4.5.3 runs them: par("usr") shows the window each one draws
# in, and the errors and the warning are the drawing function's, which R calls without a name.
#-- boxplot-at-one
boxplot(1:5, at=3); print(par("usr"))
#-- boxplot-at-two
boxplot(1:5, 2:9, at=c(1,4)); print(par("usr"))
#-- boxplot-at-horiz
boxplot(1:5, 2:9, at=c(1,4), horizontal=TRUE); print(par("usr"))
#-- boxplot-at-xlim
boxplot(1:5, 2:9, at=c(1,4), xlim=c(0,10)); print(par("usr"))
#-- boxplot-at-len
boxplot(1:5, 2:9, at=3); print(par("usr"))
#-- boxplot-at-names
boxplot(list(a=1:3,b=2:4), at=c(0,10)); print(par("usr"))
#-- boxplot-at-dup
boxplot(1:5, 2:9, at=c(2,2)); print(par("usr"))
#-- boxplot-add
plot(1:10); boxplot(1:5, add=TRUE); print(par("usr"))
#-- boxplot-add-no-page
boxplot(1:5, add=TRUE)
#-- boxplot-add-at
boxplot(1:5, 2:9); b <- boxplot(3:4, at=1.5, add=TRUE); print(par("usr")); print(b$stats)
#-- boxplot-add-lims
plot(1:10); boxplot(1:5, add=TRUE, ylim=c(0,100), xlim=c(0,5)); print(par("usr"))
#-- boxplot-add-na
boxplot(1:5, add=NA)
#-- boxplot-notch
boxplot(1:4, notch=TRUE); print(par("usr"))
#-- boxplot-notch-ok
boxplot(1:100, notch=TRUE); print(par("usr"))
#-- boxplot-notch-two
boxplot(1:4, 1:100, notch=TRUE); print(par("usr"))
#-- boxplot-notch-vec
boxplot(1:4, 1:100, notch=c(TRUE,FALSE)); print(par("usr"))
#-- boxplot-notch-horiz
boxplot(1:4, notch=TRUE, horizontal=TRUE); print(par("usr"))
#-- boxplot-notch-formula
boxplot(len ~ supp, data=ToothGrowth, notch=TRUE); print(par("usr"))
#-- boxplot-notch-na
boxplot(1:4, notch=NA)
#-- boxplot-notch-single
boxplot(5, notch=TRUE); print(par("usr"))
#-- boxplot-pars
boxplot(1:3, pars=list(ylim=c(0,10))); print(par("usr"))
#-- boxplot-pars-both
boxplot(1:3, ylim=c(0,5), pars=list(ylim=c(0,10))); print(par("usr"))
#-- boxplot-pars-xlim
boxplot(1:3, 4:6, pars=list(xlim=c(0,4))); print(par("usr"))
#-- boxplot-pars-empty
boxplot(1:3, pars=list()); print(par("usr"))
#-- boxplot-outline-notch-out
boxplot(c(1:4,50), notch=TRUE); print(par("usr"))
#-- boxplot-outline-notch-out-hidden
boxplot(c(1:4,50), notch=TRUE, outline=FALSE); print(par("usr"))
#-- condition-length
hist(1:3, plot = c(TRUE, FALSE))
#-- condition-length-boxplot
boxplot(1:3, plot = c(TRUE, FALSE))
#-- condition-length-barplot
barplot(1:3, plot = c(TRUE, FALSE))
#-- boxplot-empty-group
b <- boxplot(list(a = 1:3, b = numeric(0))); print(b$stats); print(b$names); print(par("usr"))
boxplot(list(a = 1:9, b = NA_real_, c = 2:6), notch = TRUE); print(par("usr"))
