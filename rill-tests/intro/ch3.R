# An Introduction to R, version 4.6.2 (2026-10-29), chapter 3.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-3-01
# Manual section #Intrinsic-attributes_003a-mode-and-length
z <- 0:9
# Observe the result.
z

#-- intro-3-02
# Manual section #Intrinsic-attributes_003a-mode-and-length
# Set up the objects described in the manual.
z <- 0:9
digits <- as.character(z)
# Observe the result.
digits

#-- intro-3-03
# Manual section #Intrinsic-attributes_003a-mode-and-length
# Set up the objects described in the manual.
z <- 0:9
digits <- as.character(z)
d <- as.integer(digits)
# Observe the result.
d

#-- intro-3-04
# Manual section #Changing-the-length-of-an-object-1
e <- numeric()
# Observe the result.
e

#-- intro-3-05
# Manual section #Changing-the-length-of-an-object-1
# Set up the objects described in the manual.
e <- numeric()
e[3] <- 17
# Observe the result.
e

#-- intro-3-06
# Manual section #Changing-the-length-of-an-object-1
# Set up the objects described in the manual.
alpha <- 1:10
alpha <- alpha[2 * 1:5]
# Observe the result.
alpha

#-- intro-3-07
# Manual section #Changing-the-length-of-an-object-1
# Set up the objects described in the manual.
alpha <- 1:10
alpha <- alpha[2 * 1:5]
length(alpha) <- 3
# Observe the result.
alpha

#-- intro-3-08
# Manual section #Getting-and-setting-attributes-1
# Set up the objects described in the manual.
z <- 1:100
attr(z, "dim") <- c(10,10)
# Observe the result.
dim(z)

#-- intro-3-09
# Manual section #The-class-of-an-object-1
# Set up the objects described in the manual.
winter <- data.frame(day = 1:2, temperature = c(-3, 1))
winter

#-- intro-3-10
# Manual section #The-class-of-an-object-1
# Set up the objects described in the manual.
winter <- data.frame(day = 1:2, temperature = c(-3, 1))
unclass(winter)
