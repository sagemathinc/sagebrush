# An Introduction to R, version 4.6.2 (2026-10-29), chapter 1.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-1-01
# Manual section #Using-R-interactively-1
# Shell or prompt display from the manual, retained as input.
$ mkdir work
$ cd work

#-- intro-1-02
# Manual section #Using-R-interactively-1
# Shell or prompt display from the manual, retained as input.
$ R

#-- intro-1-03
# Manual section #Using-R-interactively-1
q()

#-- intro-1-04
# Manual section #Using-R-interactively-1
# Shell or prompt display from the manual, retained as input.
$ cd work
$ R

#-- intro-1-05
# Manual section #Getting-help-with-functions-and-features
help(solve)

#-- intro-1-06
# Manual section #Getting-help-with-functions-and-features
?solve

#-- intro-1-07
# Manual section #Getting-help-with-functions-and-features
help("[[")

#-- intro-1-08
# Manual section #Getting-help-with-functions-and-features
help.start()

#-- intro-1-09
# Manual section #Getting-help-with-functions-and-features
??solve

#-- intro-1-10
# Manual section #Getting-help-with-functions-and-features
example(topic)

#-- intro-1-11
# Manual section #Getting-help-with-functions-and-features
?help

#-- intro-1-12
# Manual section #R-commands_002c-case-sensitivity_002c-etc_002e
# Shell or prompt display from the manual, retained as input.
+

#-- intro-1-13
# Manual section #Executing-commands-from-or-diverting-output-to-a-file-1
source("commands.R")

#-- intro-1-14
# Manual section #Executing-commands-from-or-diverting-output-to-a-file-1
sink("record.lis")

#-- intro-1-15
# Manual section #Executing-commands-from-or-diverting-output-to-a-file-1
sink()

#-- intro-1-16
# Manual section #Data-permanency-and-removing-objects-1
objects()

#-- intro-1-17
# Manual section #Data-permanency-and-removing-objects-1
# Set up the objects described in the manual.
x <- y <- z <- ink <- junk <- temp <- foo <- bar <- 1
rm(x, y, z, ink, junk, temp, foo, bar)
# Observe the result.
objects()
