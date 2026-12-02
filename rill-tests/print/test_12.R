# Table control values and truncation boundaries, not just default/whole-fit controls.
#-- table-gap-two
print(table(c("a", "bb")), print.gap=2)
#-- table-gap-zero
print(table(c("a", "bb")), print.gap=0)
#-- table-one-way-max-zero
print(table(c("a", "b")), max=0)
#-- table-one-way-max-one
print(table(c("a", "b", "c")), max=1)
#-- table-one-way-max-plus-one
print(table(c("a", "b", "c")), max=2)
#-- table-two-way-max-zero
t <- table(c("a","b","a","b"), c("x","x","y","y"))
print(t, max=0)
#-- table-two-way-max-one
t <- table(c("a","b","a","b"), c("x","x","y","y"))
print(t, max=1)
#-- table-two-way-max-two
t <- table(c("a","b","a","b"), c("x","x","y","y"))
print(t, max=2)
#-- table-two-way-max-three
t <- table(c("a","b","a","b"), c("x","x","y","y"))
print(t, max=3)
#-- table-two-way-gap-two
t <- table(c("a","b","a","b"), c("x","x","y","y"))
print(t, print.gap=2)
#-- table-three-by-three-named-truncation-grid
t <- table(factor(c("a","b","c")),factor(c("x","y","z")),dnn=c("Rows","Cols"))
for (m in 0:9) print(t,max=m)
#-- table-option-max
options(max.print=1)
print(table(c("a","b","c")))
