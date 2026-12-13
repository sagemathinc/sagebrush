# Rill corpus: the teaching datasets' values as data frames (R 4.5.3). Each case runs in a fresh R session; its
# recorded output is test_2.out.json (run.py --regen).
#-- mtcars-head
head(mtcars)
#-- mtcars-dim-names
dim(mtcars)
names(mtcars)
#-- mtcars-columns
mtcars$mpg[1:5]
sum(mtcars$wt)
mtcars[["cyl"]][30:32]
#-- iris-species
levels(iris$Species)
head(iris, 3)
#-- airquality-na
sum(is.na(airquality$Ozone))
head(airquality)
#-- small-sets
cars[1:3, ]
women
head(faithful, 2)
#-- factor-sets
levels(ToothGrowth$supp)
levels(PlantGrowth$group)
nrow(ToothGrowth)
