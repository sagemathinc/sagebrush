# Rill corpus: the workspace (ls, rm, exists) and .Machine with integer overflow (first-hour fh-083, fh-085).  Each case
# runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- env-ls-rm-exists
x <- 1; y <- 2
ls()
rm(x)
exists("x")
exists("y")
ls()
#-- env-ls-sorted
B <- 1; a <- 2; A <- 3; b1 <- 4; b <- 5; `x y` <- 6; .z <- 7; Z2 <- 8; `_u` <- 9
ls()
ls(all.names = TRUE)
ls(all.names = FALSE)
#-- env-ls-empty
ls()
ls(all.names = TRUE)
#-- env-rm-several
z <- 3
a.b <- 1
.hidden <- 2
ls()
ls(all.names = TRUE)
rm(z, a.b)
ls()
#-- env-rm-strings-and-list
x <- 1
rm("x")
exists("x")
x <- 1; y <- 2
rm(x, "y")
ls()
#-- env-rm-list-ls
x <- 1; y <- 2
rm(list = ls())
ls()
rm(list = character(0))
#-- env-rm-returns-null-invisibly
x <- 1
r <- rm(x)
print(r)
#-- env-rm-missing-warns
rm(nosuch)
#-- env-rm-missing-list-warns
rm(list = c("y"))
#-- env-rm-two-missing
rm(a, b)
#-- env-rm-list-then-dots
x <- 1
rm(list = "x", "y")
#-- env-rm-twice
x <- 5
rm(x, x)
#-- env-rm-both-forms
x <- 1
rm("x", list = "x")
#-- env-rm-not-a-name
rm(1)
#-- env-rm-named-argument
rm(x = 1)
#-- env-rm-builtin-shadow
pi <- 3
ls()
rm(pi)
pi
#-- env-exists
exists("sum")
exists("mean")
exists("nosuchthing")
exists("mtcars")
exists("T")
exists("pi")
exists("LETTERS")
exists("rm")
exists(".Machine")
x <- 1
exists("x", inherits = FALSE)
exists("sum", inherits = FALSE)
#-- env-exists-host-names
exists("__import__")
exists("__builtins__")
exists("__class__")
exists("getattr")
exists("exec")
exists("os")
exists("open")
#-- env-exists-two
exists(c("sum", "x"))
#-- env-exists-empty
exists("")
#-- env-exists-na
exists(NA_character_)
#-- env-exists-number
exists(1)
#-- env-exists-none
exists()
#-- env-machine
.Machine$integer.max
.Machine$double.eps
.Machine$double.xmax
.Machine$double.xmin
.Machine[["integer.max"]]
.Machine$integer
.Machine$nope
names(.Machine)
#-- env-machine-print
.Machine
#-- env-machine-types
typeof(.Machine$double.base)
typeof(.Machine$integer.max)
typeof(.Machine$double.eps)
typeof(.Machine$longdouble.eps)
length(.Machine)
sprintf("%.17g", .Machine$double.eps)
sprintf("%.17g", .Machine$longdouble.eps)
#-- env-integer-overflow
2147483647L + 1L
#-- env-integer-overflow-negative
-2147483647L - 1L
#-- env-integer-overflow-machine
.Machine$integer.max + 1L
#-- env-integer-max-plus-double
.Machine$integer.max + 1
