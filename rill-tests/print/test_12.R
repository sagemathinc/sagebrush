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
#-- table-null-gap-default
print(table("a"), print.gap=NULL)
#-- table-empty-unused-invalid-gap
print(table(character()), print.gap=-1)
print(table(character()), print.gap=NA)
#-- table-wide-gap-column-blocks
print(table(c("a","b"),c("x","y")), width=10, print.gap=6)
#-- table-gap-wider-than-line-single-column
print(table(c("a","b"),c("x","y")), width=10, print.gap=20)
#-- table-omitted-count-width
print(table(c("a",rep("b",10),"c")), max=1)
#-- table-omitted-name-does-not-widen
print(table(c("a","loooooong","c")), max=1)
#-- table-named-blocks-with-truncation
t <- table(factor(c("a","b","c")),factor(c("x","y","z")),dnn=c("Rows","Cols"))
print(t,width=10,print.gap=3,max=4)
#-- table-exact-width-neighbor-grid
t <- table(c("a","b","a","b"), c("w","x","y","z"))
for (g in 0:2) for (w in 11:13) print(t,width=w,print.gap=g)
#-- table-exact-width-named-truncated
t <- table(c("a","b","a","b"), c("w","x","y","z"),dnn=c("Row","Column"))
for (w in 11:13) print(t,width=w,print.gap=2,max=5)
#-- scipen-repeated-setting-warning-final-zero
options(scipen=-10000,scipen=0)
print(1e10)
#-- scipen-repeated-setting-warning-final-positive
options(scipen=-10000,scipen=9999)
print(1e10)
#-- scipen-warning-final-statement-setting
{options(scipen=-10000);options(scipen=0)}
print(1e10)
