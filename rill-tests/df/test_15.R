# Rill corpus: subset() of data frames and vectors (R-80 family #10). Each case runs in a fresh R session; its
# recorded output is test_15.out.json (run.py --regen).
#-- subset-1
d <- data.frame(a = c(1, NA, 3, 4), b = c("x", "y", "z", "w"), c = 4:1)
subset(d, a > 1)
subset(d, a > 9)
subset(d, c(TRUE, FALSE))
subset(d)
x <- 2
subset(d, c > x)
nrow(subset(d, b != "y"))
subset(d, sub = c > 2)
#-- subset-2
d <- data.frame(a = c(1, NA, 3, 4), b = c("x", "y", "z", "w"), c = 4:1)
subset(d, a > 1, select = c(a, c))
subset(d, select = b:c)
subset(d, select = -b)
subset(d, a > 1, b)
subset(d, a > 1, select = "b")
subset(d, a > 1, select = c(1, 3))
subset(d, a > 1, select = b, drop = TRUE)
#-- subset-3
subset(1:5, c(TRUE, NA, FALSE, TRUE, TRUE))
subset(1:5, 1:5 > 2)
subset(c(a = 1, b = 2, c = 3), c(1, 2, 3) > 1)
subset(letters[1:4], letters[1:4] > "b")
subset(factor(c("u", "v", "u")), c(TRUE, FALSE, TRUE))
#-- subset-4
subset(airquality, Temp > 80, select = c(Ozone, Temp)) |> head(4)
subset(airquality, Day == 1, select = -Temp)
subset(airquality, select = Ozone:Wind) |> head(3)
mtcars |> subset(cyl == 4, select = c(mpg, cyl)) |> head(3)
mtcars |> subset(cyl == 4) |> nrow()
#-- subset-5
d <- data.frame(a = 1:3, c = 4:6)
subset(d, c)
#-- subset-6
subset(1:5, 2)
#-- subset-7
d <- data.frame(a = 1:3, c = c(4, 2, 9))
subset(d, log(c - 3) > 0)
#-- subset-8
d <- data.frame(a = 1:3, b = 4:6)
subset(1:3, s = 1:3 > 1)
dim(subset(d[0]))
dim(subset(d[FALSE, ]))
names(subset(d, , b))
subset(d, , b)
#-- subset-9
rowMeans(subset(iris, select = -Species))["1"]
names(rowSums(subset(data.frame(a = 1:2, b = 3:4), select = a)))
rownames(subset(data.frame(a = 1:3)))
dim(subset(data.frame(a = 1:3)[0]))
#-- subset-10
names(rowSums(subset(data.frame(a = 1:2))))
names(subset(data.frame(a = 1:2, a = 3:4, check.names = FALSE), TRUE))
