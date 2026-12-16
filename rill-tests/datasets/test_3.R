# Rill corpus: the rest of the datasets package (rill-data, design/rill.md §5.6) and data() (R 4.5.3): data frames,
# named vectors, factors, matrices, arrays and tables, and the sets still deferred.  Each case runs in a fresh R
# session; its recorded output is test_3.out.json (run.py --regen).
#-- frames-with-row-names
head(swiss, 3)
head(LifeCycleSavings, 3)
longley[1:2, ]
head(USArrests, 3)
head(USJudgeRatings, 2)
#-- frames-with-factors
head(warpbreaks)
summary(warpbreaks)
head(InsectSprays, 3)
tail(chickwts, 3)
head(OrchardSprays, 3)
sleep[c(1, 11), ]
#-- ordered-factors
head(esoph)
levels(esoph$alcgp)
class(esoph$tobgp)
#-- frames-numeric
head(attitude, 3)
head(attenu)
head(trees, 3)
head(infert, 3)
Puromycin[1:3, ]
#-- column-arithmetic
mean(swiss$Fertility)
sum(USArrests$Murder)
max(attenu$accel)
table(warpbreaks$tension)
#-- named-vectors
precip[1:4]
head(islands)
rivers[1:5]
length(rivers)
sum(islands)
#-- state-sets
state.abb[1:5]
state.name[48:50]
state.area[1:3]
head(state.region)
str(state.center)
dim(state.x77)
sum(state.x77)
#-- arrays-and-tables
dim(gait)
sum(gait)
dim(Titanic)
sum(Titanic)
dim(UCBAdmissions)
sum(UCBAdmissions)
class(UCBAdmissions)
#-- data-loads-into-global
x <- data(infert)
x
exists("infert")
data("women", "sleep")
print(data(list = c("rivers", "precip")))
f <- function() { data(trees); exists("trees", inherits = FALSE) }
f()
exists("trees")
#-- data-state-file
print(data(state))
exists("state.x77")
#-- data-not-found
data(nosuchset)
data(state.x77)
#-- data-package
print(data(cars, package = "datasets"))
print(data(women, package = NULL))
#-- data-copy-is-independent
data(trees)
trees$Girth <- trees$Girth * 0
trees$Girth[1:2]
rm(trees)
trees$Girth[1:2]
#-- data-names-not-evaluated
print(data(paste0("ca", "rs")))
exists("cars")
print(data("women", 3))
print(data(x = trees))
f <- function(...) data(...)
print(f(sleep))
print(data(list = c("rivers", "precip"), swiss))
#-- data-files-of-several-sets
print(data(beaver1))
print(data(stack.loss))
print(data(state))
exists("state.region")
#-- data-list-missing-name
tryCatch(data(list = c(NA_character_, "cars")), error = function(e) cat(conditionMessage(e), "\n"))
print(1L)
#-- data-list-missing-name-after-a-set
trees <- 0
tryCatch(data(list = c("trees", NA_character_)), error = function(e) cat(conditionMessage(e), "\n"))
length(trees)
women <- 0
tryCatch(data(sleep, list = c(NA_character_, "women")), error = function(e) cat(conditionMessage(e), "\n"))
length(women)
exists("sleep")
cars <- 0
tryCatch(data(list = c("nosuchset", "cars", NA_character_, "rivers")), error = function(e) cat(conditionMessage(e), "\n"))
length(cars)
exists("rivers")
#-- datasets-through-get-and-exists
print(head(get("trees"), 2)); print(exists("rivers", mode = "numeric")); print(exists("rivers", mode = "list")); print(exists("trees", mode = "list"))
print(get("rivers", mode = "numeric")[1:3]); print(exists("trees")); print(exists("nosuchdataset"))
#-- exists-mode-call-invalid
exists("rivers", mode = "call")
#-- get-exists-mode-language-and-symbol
f <- quote(a + b); print(exists("f", mode = "language")); print(get("f", mode = "language")); s <- quote(z); print(exists("s", mode = "name")); print(exists("s", mode = "symbol")); print(exists("f", mode = "name"))
#-- exists-mode-data-frame-invalid
exists("trees", mode = "data.frame")
#-- get-mode-symbol-not-found
get("nope", mode = "symbol")
