# An Introduction to R, version 4.6.2 (2026-10-29), chapter 6.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-6-01
# Manual section #Lists-1
Lst <- list(name="Fred", wife="Mary", no.children=3,
              child.ages=c(4,7,9))
# Observe the result.
Lst

#-- intro-6-02
# Manual section #Lists-1
# Set up the objects described in the manual.
name <- list(component_name = 1)
name$component_name

#-- intro-6-03
# Manual section #Lists-1
# Set up the objects described in the manual.
Lst <- list(name="Fred", wife="Mary", no.children=3,
              child.ages=c(4,7,9))
x <- "name"; Lst[[x]]

#-- intro-6-04
# Manual section #Constructing-and-modifying-lists-1
# Schematic call. The ellipsis is part of the printed example.
Lst <- list(name_1=object_1, ..., name_m=object_m)
# Observe the result.
Lst

#-- intro-6-05
# Manual section #Constructing-and-modifying-lists-1
# Set up the objects described in the manual.
Lst <- list(name="Fred", wife="Mary", no.children=3,
              child.ages=c(4,7,9))
Mat <- matrix(1:4, nrow = 2)
Lst[5] <- list(matrix=Mat)
# Observe the result.
Lst

#-- intro-6-06
# Manual section #Concatenating-lists-1
# Set up the objects described in the manual.
list.A <- list(a = 1)
list.B <- list(b = 2)
list.C <- list(c = 3)
list.ABC <- c(list.A, list.B, list.C)
# Observe the result.
list.ABC

#-- intro-6-07
# Manual section #Making-data-frames-1
# Set up the objects described in the manual.
state <- c("tas", "sa",  "qld", "nsw", "nsw", "nt",  "wa",  "wa",
             "qld", "vic", "nsw", "vic", "qld", "qld", "sa",  "tas",
             "sa",  "nt",  "wa",  "vic", "qld", "nsw", "nsw", "wa",
             "sa",  "act", "nsw", "vic", "vic", "act")
statef <- factor(state)
incomes <- c(60, 49, 40, 61, 64, 60, 59, 54, 62, 69, 70, 42, 56,
               61, 61, 61, 58, 51, 48, 65, 49, 49, 41, 48, 52, 46,
               59, 46, 58, 43)
factor(cut(incomes, breaks = 35+10*(0:7))) -> incomef
accountants <- data.frame(home=statef, loot=incomes, shot=incomef)
# Observe the result.
accountants

#-- intro-6-08
# Manual section #attach_0028_0029-and-detach_0028_0029-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
# Observe the result.
search()

#-- intro-6-09
# Manual section #attach_0028_0029-and-detach_0028_0029-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
u <- v+w
# Observe the result.
list(u = u, original = lentils$u)

#-- intro-6-10
# Manual section #attach_0028_0029-and-detach_0028_0029-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
lentils$u <- v+w
# Observe the result.
lentils

#-- intro-6-11
# Manual section #attach_0028_0029-and-detach_0028_0029-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
detach()
# Observe the result.
search()

#-- intro-6-12
# Manual section #Attaching-arbitrary-lists-1
# Set up the objects described in the manual.
any.old.list <- list(p = 1:3)
attach(any.old.list)
# Observe the result.
search()

#-- intro-6-13
# Manual section #Managing-the-search-path-1
search()

#-- intro-6-14
# Manual section #Managing-the-search-path-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
search()
ls(2)

#-- intro-6-15
# Manual section #Managing-the-search-path-1
# Set up the objects described in the manual.
lentils <- data.frame(u = 1:3, v = 4:6, w = 7:9)
attach(lentils)
detach("lentils")
search()
