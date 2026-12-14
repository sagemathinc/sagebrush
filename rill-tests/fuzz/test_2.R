# Rill corpus: programs found by the R differential fuzzer (rill-fuzz) that attach dplyr, each shrunk and kept as a
# permanent row once its fix lands.  Each case names its issue.  Recorded on R 4.5.3 with dplyr 1.2.1 (glibc 2.43,
# C.UTF-8, TZ=UTC).
#-- issue-14675-mutate-select-keep-row-names
suppressPackageStartupMessages(library(dplyr))
z <- data.frame(x = c(-1, 2), g = c("b", "a"))
z <- z[order(z$g), ]
z
mutate(z, y = x + 1)
select(z, g)
