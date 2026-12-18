# An Introduction to R, version 4.6.2 (2026-10-29), chapter 2.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-2-01
# Manual section #Vectors-and-assignment-1
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
# Observe the result.
x

#-- intro-2-02
# Manual section #Vectors-and-assignment-1
assign("x", c(10.4, 5.6, 3.1, 6.4, 21.7))
# Observe the result.
x

#-- intro-2-03
# Manual section #Vectors-and-assignment-1
c(10.4, 5.6, 3.1, 6.4, 21.7) -> x
# Observe the result.
x

#-- intro-2-04
# Manual section #Vectors-and-assignment-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
1/x

#-- intro-2-05
# Manual section #Vectors-and-assignment-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
y <- c(x, 0, x)
# Observe the result.
y

#-- intro-2-06
# Manual section #Vector-arithmetic-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
y <- c(x, 0, x)
v <- 2*x + y + 1
# Observe the result.
v

#-- intro-2-07
# Manual section #Vector-arithmetic-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
sum((x-mean(x))^2)/(length(x)-1)

#-- intro-2-08
# Manual section #Vector-arithmetic-1
sqrt(-17)

#-- intro-2-09
# Manual section #Vector-arithmetic-1
sqrt(-17+0i)

#-- intro-2-10
# Manual section #Generating-regular-sequences-1
seq(-5, 5, by=.2) -> s3
# Observe the result.
s3

#-- intro-2-11
# Manual section #Generating-regular-sequences-1
s4 <- seq(length=51, from=-5, by=.2)
# Observe the result.
s4

#-- intro-2-12
# Manual section #Generating-regular-sequences-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
s5 <- rep(x, times=5)
# Observe the result.
s5

#-- intro-2-13
# Manual section #Generating-regular-sequences-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
s6 <- rep(x, each=5)
# Observe the result.
s6

#-- intro-2-14
# Manual section #Logical-vectors-1
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
temp <- x > 13
# Observe the result.
temp

#-- intro-2-15
# Manual section #Missing-values-1
z <- c(1:3,NA);  ind <- is.na(z)
# Observe the result.
ind

#-- intro-2-16
# Manual section #Missing-values-1
0/0

#-- intro-2-17
# Manual section #Missing-values-1
Inf - Inf

#-- intro-2-18
# Manual section #Character-vectors-1
labs <- paste(c("X","Y"), 1:10, sep="")
# Observe the result.
labs

#-- intro-2-19
# Manual section #Character-vectors-1
c("X1", "Y2", "X3", "Y4", "X5", "Y6", "X7", "Y8", "X9", "Y10")

#-- intro-2-20
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
y <- x[!is.na(x)]
# Observe the result.
y

#-- intro-2-21
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
(x+1)[(!is.na(x)) & x>0] -> z
# Observe the result.
z

#-- intro-2-22
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
x[1:10]

#-- intro-2-23
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
c("x","y")[rep(c(1,2,2,1), times=4)]

#-- intro-2-24
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
y <- x[-(1:5)]
# Observe the result.
y

#-- intro-2-25
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
fruit <- c(5, 10, 1, 20)
names(fruit) <- c("orange", "banana", "apple", "peach")
lunch <- fruit[c("apple","orange")]
# Observe the result.
lunch

#-- intro-2-26
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
x <- c(10.4, 5.6, 3.1, 6.4, 21.7)
x[2] <- NA
x[is.na(x)] <- 0
# Observe the result.
x

#-- intro-2-27
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
y <- c(-2, 0, 3, -4)
y[y < 0] <- -y[y < 0]
# Observe the result.
y

#-- intro-2-28
# Manual section #Index-vectors_003b-selecting-and-modifying-subsets-of-a-data-set
# Set up the objects described in the manual.
y <- c(-2, 0, 3, -4)
y <- abs(y)
# Observe the result.
y
