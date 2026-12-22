# Rill corpus: attach() and detach() of a data frame, list or environment (R-80 environments & scoping).
# Each case runs in a fresh R session; its recorded output is test_6.out.json (run.py --regen).
#-- attach-data-frame
d <- data.frame(height = c(150, 160), weight = c(50, 60))
attach(d); mean(height); search()[1:3]; weight
detach(d); search()[1:2]; exists("height")
#-- attach-global-first
d <- data.frame(height = c(150, 160))
attach(d)
height <- 1; height; rm(height); height
#-- attach-list-named
attach(list(a = 1, b = 2), name = "L"); a + b; search()[2]; detach("L"); exists("a")
#-- attach-environment-copy
e <- new.env(); assign("zz", 9, e); attach(e); zz; detach(); exists("zz")
#-- attach-function-in-list
attach(list(sq = function(x) x^2)); sq(4)
#-- attach-in-function
f <- function() { attach(list(inner = 5)); on.exit(detach()); inner * 2 }
f(); exists("inner")
#-- attach-masked-by-global
a <- 1; attach(list(a = 2, b = 3)); a; b
#-- attach-masks-attached
attach(list(u = 1)); attach(list(u = 2, v = 3)); u
d <- data.frame(height = 1:2, weight = 3:4); attach(d); attach(d); search()[1:4]
#-- attach-pos-and-quiet
attach(list(k = 1), pos = 2); attach(list(k = 2), pos = 3, warn.conflicts = FALSE); k; search()[2:3]
attach(list(u = 1), name = "one"); attach(list(u = 2), name = "two", warn.conflicts = FALSE); detach("two"); u
#-- attach-not-a-list
attach(1:3)
#-- attach-unnamed-element
attach(list(1, z = 2))
#-- detach-unknown-name
detach("nope")
#-- attach-library-and-typed-lookup
attach(list(x = 1)); library(stats)[1]; length(library(stats))
attach(list(mean = 5)); exists("mean", mode = "function")
attach(list(x = "A"), warn.conflicts = FALSE); get("x", mode = "numeric")
#-- detach-name-not-evaluated
attach(list(x = 1), name = "A")
tryCatch(detach(search()[2]), error = function(e) conditionMessage(e)); exists("x")
tryCatch(detach(NA_character_), error = function(e) conditionMessage(e)); exists("x")
d <- list(a = list(z = 1)); attach(d$a); search()[2]; detach(d$a); exists("z")
tryCatch(detach(pos = NA_integer_), error = function(e) conditionMessage(e))
tryCatch(attach(), error = function(e) conditionMessage(e))
#-- attach-detach-through-dots
a <- data.frame(height = c(1, 3)); b <- data.frame(height = c(5, 7))
add <- function(...) attach(..., warn.conflicts = FALSE); removeData <- function(...) detach(...)
add(a); attach(b, warn.conflicts = FALSE); search()[2:3]
removeData("b"); mean(height)
#-- attach-typed-lookup-datasets
attach(data.frame(rivers = c("A", "B")), warn.conflicts = FALSE)
exists("rivers", mode = "numeric"); length(get0("rivers", mode = "numeric"))
#-- attach-detach-dots-names
add <- function(...) attach(..., warn.conflicts = FALSE); rem <- function(...) detach(...)
a <- list(x = 10); add(a); search()[2]
attach(list(z = 1), name = "my data"); `my data` <- list(z = 2); add(`my data`); rem(`my data`); z
add(list(first_column = 1, second_column = 2, third_column = 3, fourth_column = 4, fifth_column = 5))
rem("list(first_column = 1, second_column = 2, third_column = 3, fourth_column = 4, fifth_column = 5)"); exists("first_column")
tryCatch(rem(Inf), error = function(e) conditionMessage(e))
#-- attach-typed-miss-not-found
attach(list(x = 1)); exists("pi", mode = "function"); get0("letters", mode = "numeric", ifnotfound = 42)
tryCatch(get("pi", mode = "character"), error = function(e) conditionMessage(e))
#-- detach-positions-and-long-names
add <- function(...) attach(..., warn.conflicts = FALSE); rem <- function(...) detach(...)
add(list(f = function(x) {x + 1})); rem("list(f = function(x) {     x + 1 })"); exists("f")
p <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
p(rem(99)); p(rem(0)); p(detach(1)); p(detach(-1)); p(detach(pos = 0L)); p(detach(pos = -1))
attach(list(x = 1)); detach(2); exists("x")
