# Rill corpus: options() stores a name R itself doesn't use (a user's own, or a package's or front end's
# that isn't loaded); it is set, replaced and removed silently, alongside an option Rill implements.
#-- options-own-name
options(my.flag = TRUE); print(1)
#-- options-front-end-name
options(jupyter.pager_classes = c("help_files_with_topic", "packageIQR")); cat("set\n")
#-- options-two-own-names
options(a.b = 1L, c_d = "x"); cat("two\n")
#-- options-own-name-replaced
options(z = 1); options(z = list(2, "a")); cat("replaced\n")
#-- options-own-name-removed
options(z = 2); options(z = NULL); cat("removed\n")
#-- options-unset-name-removed
options(never.set = NULL); cat("nothing to remove\n")
#-- options-own-name-with-digits
options(my.opt = 5, digits = 3); print(pi)
#-- options-own-name-old-value-kept
old <- options(my.opt = 5); cat("kept\n")
#-- options-own-name-invisible
options(my.opt = 5)
#-- options-own-name-in-function
f <- function() { options(inner.opt = "on"); 42 }; f()
