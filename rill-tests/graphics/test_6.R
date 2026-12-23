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
tryCatch({
  boxplot(1:5, 2:9, at=3); print(par("usr"))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-at-names
boxplot(list(a=1:3,b=2:4), at=c(0,10)); print(par("usr"))
#-- boxplot-at-dup
boxplot(1:5, 2:9, at=c(2,2)); print(par("usr"))
#-- boxplot-add
plot(1:10); boxplot(1:5, add=TRUE); print(par("usr"))
#-- boxplot-add-no-page
tryCatch({
  boxplot(1:5, add=TRUE)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-add-at
boxplot(1:5, 2:9); b <- boxplot(3:4, at=1.5, add=TRUE); print(par("usr")); print(b$stats)
#-- boxplot-add-lims
plot(1:10); boxplot(1:5, add=TRUE, ylim=c(0,100), xlim=c(0,5)); print(par("usr"))
#-- boxplot-add-na
tryCatch({
  boxplot(1:5, add=NA)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-notch
tryCatch(suppressWarnings({
  boxplot(1:4, notch=TRUE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-notch-ok
boxplot(1:100, notch=TRUE); print(par("usr"))
#-- boxplot-notch-two
tryCatch(suppressWarnings({
  boxplot(1:4, 1:100, notch=TRUE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-notch-vec
tryCatch({
  boxplot(1:4, 1:100, notch=c(TRUE,FALSE)); print(par("usr"))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-notch-horiz
tryCatch(suppressWarnings({
  boxplot(1:4, notch=TRUE, horizontal=TRUE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-notch-formula
boxplot(len ~ supp, data=ToothGrowth, notch=TRUE); print(par("usr"))
#-- boxplot-notch-na
tryCatch({
  boxplot(1:4, notch=NA)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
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
tryCatch(suppressWarnings({
  boxplot(c(1:4,50), notch=TRUE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-outline-notch-out-hidden
tryCatch(suppressWarnings({
  boxplot(c(1:4,50), notch=TRUE, outline=FALSE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- condition-length
tryCatch({
  hist(1:3, plot = c(TRUE, FALSE))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- condition-length-boxplot
tryCatch({
  boxplot(1:3, plot = c(TRUE, FALSE))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- condition-length-barplot
tryCatch({
  barplot(1:3, plot = c(TRUE, FALSE))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-empty-group
tryCatch(suppressWarnings({
  b <- boxplot(list(a = 1:3, b = numeric(0))); print(b$stats); print(b$names); print(par("usr"))
  boxplot(list(a = 1:9, b = NA_real_, c = 2:6), notch = TRUE); print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
