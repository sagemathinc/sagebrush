#-- droplevels-keeps-names
s <- droplevels(factor(c(a = "u", b = "v"))[1]); names(s); levels(s)
#-- droplevels-except-forms
d <- data.frame(p = factor(c("a", "b"))[1], q = factor(c("c", "d"))[1])
str(droplevels(d, except = "q"))
str(droplevels(d, except = 1.9))
str(droplevels(d, except = "zz"))
#-- droplevels-except-past-the-columns-refused
tryCatch(droplevels(data.frame(q = 1:2), except = 5), error = function(e) conditionMessage(e))
