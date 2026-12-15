# Rill corpus: the row names dplyr's verbs give a data frame (#14675).  mutate() and select() keep the frame's own,
# integer ones too; filter() and arrange() keep names (mtcars's) but renumber integer ones; summarise() renumbers.
# data.frame() of a frame keeps its row names' type, so a later filter() still renumbers integer ones (#14728).
# Recorded on R 4.5.3 with dplyr 1.2.1.
#-- same-rows-keep-integer-row-names
suppressPackageStartupMessages(library(dplyr))
z <- data.frame(x = c(-1, 2, 5), g = c("b", "a", "c"))[c(2, 3, 1), ]
mutate(z, y = x + 1)
select(z, g)
select(z, everything())
mutate(z, x = NULL)
z |> mutate(y = 1) |> select(y)
attr(mutate(z, y = 1), "row.names")
#-- same-rows-subset-and-zero-columns
suppressPackageStartupMessages(library(dplyr))
s <- data.frame(x = 1:4)[c(4, 2), , drop = FALSE]
mutate(s, y = x)
mutate(s, x = 3)
a <- select(s, -x)
a
dim(a)
attr(a, "row.names")
mutate(data.frame(x = 1:3)[3, , drop = FALSE], y = 2)
#-- same-rows-names-and-automatic
suppressPackageStartupMessages(library(dplyr))
w <- data.frame(x = c(5, 6), row.names = c("p", "q"))[2:1, , drop = FALSE]
mutate(w, y = x)
select(w, x)
attr(mutate(data.frame(x = 1:3), y = 1), "row.names")
#-- taken-rows-renumber-integer-row-names
suppressPackageStartupMessages(library(dplyr))
z <- data.frame(x = c(-1, 2, 5), g = c("b", "a", "c"))[c(2, 3, 1), ]
filter(z, x > 0)
arrange(z, x)
w <- data.frame(x = 1:2, row.names = c("p", "q"))
filter(w, x > 1)
arrange(w, desc(x))
#-- summarise-renumbers
suppressPackageStartupMessages(library(dplyr))
summarise(data.frame(x = 1, row.names = "p"), m = x)
summarise(data.frame(x = 1:3)[3, , drop = FALSE], m = x)
summarise(data.frame(x = c(1, 2), row.names = c("p", "q")), m = mean(x))
#-- grouped-mutate-row-names
suppressPackageStartupMessages(library(dplyr))
g <- data.frame(x = c(1, 2, 3), k = c(1, 1, 2))[c(3, 1, 2), ]
attr(mutate(group_by(g, k), y = x), "row.names")
#-- data-frame-of-a-result-keeps-integer-row-names
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(x = 1:2)[2:1, , drop = FALSE]
filter(data.frame(select(d, x)), x > 0)
filter(data.frame(mutate(d, y = x)), x > 0)
filter(data.frame(d), x > 0)
f <- function(v) { r <- attr(v, "row.names"); cat(typeof(r), ":", r, "\n") }
f(data.frame(d)); f(data.frame(d, y = 3:4)); f(data.frame(y = 3:4, d)); f(data.frame(a = d))
g <- data.frame(x = 1:3)[c(3, 1), , drop = FALSE]
f(data.frame(g, z = c(p = 1, q = 2))); f(data.frame(z = c(p = 1, q = 2), g))
h <- data.frame(x = 1:2, row.names = c("u", "v"))
f(data.frame(h)); f(data.frame(g, h)); f(data.frame(h, g))
data.frame(d, y = 3:4)
