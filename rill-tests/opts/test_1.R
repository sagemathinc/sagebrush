#-- old-value
op <- options(digits = 3); op
#-- old-value-str
op <- options(digits = 3); str(op)
#-- query
options("digits")
#-- restore
op <- options(digits = 3); pi; options(op); pi; getOption("digits")
#-- old-value-unset
o2 <- options(my.option = 1); o2
#-- two-old-values
x <- options(digits = 4, width = 90); names(x); options(x); getOption("width")
#-- set-from-list
options(list(digits = 5)); getOption("digits"); pi
#-- query-two
options("digits", "width")
#-- getoption
getOption("digits"); getOption("scipen"); getOption("OutDec"); getOption("warnPartialMatchArgs")
#-- getoption-unset
getOption("nosuch"); getOption("nosuch", 5); getOption("nosuch", default = "d")
#-- getoption-user
options(my.opt = "on"); getOption("my.opt")
#-- contrasts-default
getOption("contrasts")
#-- contrasts-query
options("contrasts")
#-- contrasts-set-restore
op <- options(contrasts = c("contr.helmert", "contr.poly")); op; getOption("contrasts"); options(op); getOption("contrasts")
#-- contrasts-default-model-matrix
options(contrasts = c("contr.treatment", "contr.poly")); d <- data.frame(g = factor(c("a", "b", "a"))); model.matrix(~ g, d)
#-- warn-ignore
options(warn = -1); as.integer("x"); sqrt(-1); options(warn = 0)
#-- warn-immediate
options(warn = 1); g <- function() sqrt(-1); g(); cat("after\n"); options(warn = 0)
#-- warn-immediate-top
options(warn = 1); as.integer("x"); log(-1); options(warn = 0)
#-- warn-immediate-long
options(warn = 1); aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa <- 0; invisible(sqrt(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa - 1))
#-- warn-immediate-just-short
options(warn = 1); aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa <- 0; invisible(sqrt(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa - 1))
#-- warn-error
options(warn = 2); sqrt(-1)
#-- warn-error-in-function
options(warn = 2); g <- function() sqrt(-1); g()
#-- warn-stored
options(warn = 1.7); getOption("warn"); options(warn = 3); getOption("warn"); options(warn = -2.5); getOption("warn")
#-- warn-invalid-string
options(warn = "1")
#-- warn-invalid-na
options(warn = NA)
#-- warn-invalid-length
options(warn = c(1, 2))
#-- warn-delete
options(warn = NULL)
#-- warn-old-value
op <- options(warn = 1); op; options(op); getOption("warn")
#-- getoption-default-unforced
getOption("digits", {cat("effect\n"); 99}); getOption("digits", stop("forced"))
#-- getoption-default-forced
getOption("nosuch", {cat("effect\n"); 99})
#-- mixed-set-read
op <- options(my.opt = 1, "my.opt"); op
#-- repeated-set
op <- options(my.opt = 1, my.opt = 2); op; getOption("my.opt"); options(op); getOption("my.opt")
#-- contrasts-invalid-length
options(contrasts = "contr.sum")
#-- contrasts-invalid-keeps-state
r <- tryCatch(options(contrasts = "contr.sum"), error = function(e) conditionMessage(e)); r; getOption("contrasts")
#-- contrasts-empty
options(contrasts = character(0))
#-- contrasts-number
options(contrasts = 1)
#-- contrasts-delete
options(contrasts = NULL); getOption("contrasts")
#-- function-valued-option
options(my.opt = function(x) x + 1); options(my.opt = 2); options(my.opt = NULL); 42
#-- signif-stuck
options(show.signif.stars = NULL); options(show.signif.stars = TRUE); options(show.coef.Pvalues = 1); options(show.coef.Pvalues = TRUE); 42
#-- repeated-set-digits
op <- options(digits = 3, digits = 4); unlist(op); getOption("digits")
#-- read-set-read
options("digits", digits = 3, "digits"); options(digits = 7)
#-- list-set-repeated
unlist(options(list(digits = 3, digits = 4))); options(digits = 7)
#-- list-and-name
options(list(digits = 3), "digits")
#-- list-no-names
options(list(3))
#-- read-named-vector
n <- c(a = "digits"); options(n); n <- c("digits", "width"); options(n)
#-- empty-name
options("")
#-- getoption-empty-name
getOption("")
#-- getoption-na-name
getOption(NA_character_, 12)
#-- forwarded-read
f <- function(...) options(...); f("digits"); do.call("options", list("digits"))
#-- forwarded-list
f <- function(...) options(...); x <- f(list(digits = 3)); unlist(x); getOption("digits"); options(digits = 7)
#-- getoption-invisible-default
getOption("nosuch", invisible(5)); cat("ok\n")
#-- getoption-missing-x
getOption()
#-- getoption-null
getOption(NULL)
#-- signif-named
options(show.signif.stars = c(a = FALSE)); getOption("show.signif.stars"); options(show.signif.stars = NA); getOption("show.signif.stars"); options(show.signif.stars = TRUE)
#-- contrasts-delete-restore
op <- options(contrasts = NULL); getOption("contrasts"); options(op); getOption("contrasts")
#-- warn-logical
options(warn = TRUE); getOption("warn"); options(warn = FALSE); getOption("warn")
#-- warn-date
options(warn = as.Date("1970-01-02")); getOption("warn"); options(warn = 0)
#-- getoption-partial-warning
options(warn = 1, warnPartialMatchArgs = TRUE); getOption("nosuch", d = 5)
#-- parse-warning-warn
options(warn = 1)
1.1L
options(warn = -1)
2.1L
options(warn = 2)
3.1L
