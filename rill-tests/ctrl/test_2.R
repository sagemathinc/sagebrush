# Control and switch examples adapted from R 4.5.3's published help, with deterministic inputs.
#-- control-range-example
for (i in 1:5) print(1:i)
#-- control-sum-example
for (n in c(2, 5, 10, 20, 50)) {
  x <- 1:n
  cat(n, ": ", sum(x^2), "\n", sep = "")
}
#-- control-factor-example
f <- factor(c("b", "a", "b", NA))
for (i in f) print(i)
#-- control-if-result
x <- 1:5
res <- if (sum(x) > 7.5) mean(x)
res
#-- if-false-no-else
if (FALSE) 1
7
#-- if-no-else-value
x <- if (FALSE) 1
x
#-- if-else-null-visible
if (FALSE) 1 else NULL
#-- if-assignment-invisible
if (TRUE) x <- 3
x
#-- if-branch-lazy
if (TRUE) 7 else stop("untaken")
if (FALSE) stop("untaken") else 8
#-- if-condition-once
x <- 0
if ({ x <- x + 1; x == 1 }) cat("yes\n")
x
#-- if-dangling-else
if (TRUE) if (FALSE) 1 else 2
if (FALSE) if (TRUE) 3 else 4
5
#-- if-chained-else
x <- 2
if (x == 1) "one" else if (x == 2) "two" else "other"
#-- if-body-newline
if (TRUE)
  7
#-- else-top-level
if (TRUE) { 1 }
else { 2 }
#-- else-after-semicolon
if (TRUE) 1; else 2
#-- else-braced-context
{
  if (FALSE) { 1 }
  # else belongs to the conditional inside the block.
  else { 2 }
}
#-- else-parenthesized-context
(if (FALSE) 1
 else 2)
#-- else-in-call
print(if (FALSE) 1
      else 2)
#-- condition-zero-null
if (NULL) 1
#-- condition-zero-logical
if (logical(0)) 1
#-- condition-zero-list
if (list()) 1
#-- condition-many
if (c(NA, TRUE)) 1
#-- condition-many-character
if (c("TRUE", "FALSE")) 1
#-- condition-na
if (NA) 1
#-- condition-na-integer
if (NA_integer_) 1
#-- condition-na-real
if (NA_real_) 1
#-- condition-na-character
if (NA_character_) 1
#-- condition-nan
if (NaN) 1
#-- condition-integer-and-infinity
if (2L) 1
if (Inf) 2
if (0) stop("untaken")
#-- condition-negative
if (-1) 1 else 2
#-- condition-character
if ("tRuE") 1 else 2
#-- condition-character-standard
if ("True") 1
if ("F") 2 else 3
#-- condition-character-invalid
if ("yes") 1
#-- condition-list-one
if (list(TRUE)) 1
#-- condition-symbol
if (quote(x)) 1
#-- condition-complex
if (0+1i) 1
if (0i) 2 else 3
#-- condition-complex-missing
if (NA_complex_) 1
#-- condition-factor-class
if (factor("FALSE")) 1 else 2
#-- for-atomic-types
for (i in c(TRUE, NA, FALSE)) print(i)
for (i in c("a", NA)) print(i)
for (i in c(1+2i, 2i)) print(i)
#-- for-unname
for (i in c(a = 1L, b = 2L)) print(i)
#-- for-list
for (i in list(a = 1L, b = c(2, 3), c = NULL, d = list(TRUE))) print(i)
#-- for-matrix
for (i in matrix(1:4, 2)) print(i)
#-- for-data-frame
for (col in data.frame(a = 1:2, b = c("x", "y"))) print(col)
#-- for-quote
for (i in quote(x)) print(i)
#-- for-empty
i <- 19
for (i in integer(0)) stop("empty")
i
for (j in list()) stop("empty")
j
for (k in NULL) stop("empty")
k
#-- for-sequence-once
x <- 1:3
for (i in { cat("seq\n"); x }) { print(i); x <- 7 }
i
#-- for-sequence-snapshot
x <- 1:3
for (i in x) { print(i); x[2] <- 99L }
x
#-- for-read-old-variable
i <- 1:2
for (i in i) print(i)
#-- for-loop-variable-modified
for (i in 1:2) { print(i); i <- 9 }
i
#-- for-break
for (i in 1:10) { if (i == 3) break; print(i) }
i
#-- for-next-last
for (i in 1:3) { if (i > 1) next; print(i) }
i
#-- for-return
for (i in 1) 7
print(for (j in 1) 7)
(for (k in 1) 7)
#-- while-count
i <- 0
while (i < 3) { i <- i + 1; print(i) }
i
#-- while-skip
while (FALSE) stop("untaken")
print(while (FALSE) 7)
#-- while-na
while (NA) 1
#-- while-length
while (c(TRUE, FALSE)) { print(1) }
#-- while-zero
while (numeric(0)) 1
#-- while-jumps
i <- 0
while (TRUE) {
  i <- i + 1
  if (i == 2) next
  if (i == 4) break
  print(i)
}
i
#-- while-condition-break
while ({ cat("test\n"); break }) stop("untaken")
4
#-- while-condition-next
i <- 0
while ({ i <- i + 1; if (i == 1) next; i < 3 }) print(i)
i
#-- for-sequence-break
for (i in { break; 1:3 }) print(i)
#-- repeat-break
i <- 0
repeat { i <- i + 1; if (i == 3) break }
i
#-- repeat-next
i <- 0
repeat {
  i <- i + 1
  if (i == 4) break
  if (i == 2) next
  print(i)
}
#-- repeat-return
repeat break
print(repeat break)
#-- nested-break-next
for (i in 1:3) {
  if (i == 2) next
  for (j in 1:5) {
    if (j == 2) next
    if (j == 4) break
    cat(i, j, "\n")
  }
}
#-- nested-break-from-sequence
for (i in 1:2) {
  for (j in { break; 1:3 }) print(j)
  stop("untaken")
}
i
#-- break-unwinds-arguments
for (i in 1:2) { print(c(1, { break; 99 })); stop("untaken") }
i
#-- next-unwinds-assignment
x <- 5
for (i in 1:2) x <- { if (i == 2) next; 2 }
x
#-- break-top
break
#-- next-top
next
#-- switch-centre-example
x <- 1:10
switch("mean", mean = mean(x), median = median(x), trimmed = mean(x, trim = .1))
switch("median", mean = mean(x), median = median(x), trimmed = mean(x, trim = .1))
switch("trimmed", mean = mean(x), median = median(x), trimmed = mean(x, trim = .1))
#-- switch-string-example
ccc <- c("b", "QQ", "a", "A", "bb")
for (ch in ccc)
  cat(ch, ":", switch(EXPR = ch, a = 1, b = 2:3), "\n")
#-- switch-fallthrough-example
ccc <- c("b", "QQ", "a", "A", "bb")
for (ch in ccc)
  cat(ch, ":", switch(EXPR = ch, a =, A = 1, b = 2:3, "Otherwise: last"), "\n")
#-- switch-numeric-example
for (i in c(-1:3, 9)) print(switch(i, 1, 2, 3, 4))
#-- switch-visibility-example
switch(1, invisible(pi), pi)
switch(2, invisible(pi), pi)
#-- switch-exact-name
switch("al", alpha = 1, al = 2, 3)
switch("alp", alpha = 1, al = 2, 3)
#-- switch-duplicate-match
switch("a", a = 1, a = 2)
#-- switch-multiple-defaults-with-match
switch("a", 1, 2, a = 3)
#-- switch-double-default
switch("x", 1, a = 3, 2)
#-- switch-early-default
switch("x", 4, a = 3)
#-- switch-fallthrough
switch("cc", a = 1, cc =, cd =, d = 2)
switch("a", a =, 3, b = 4)
#-- switch-trailing-missing
switch("a", 1, a =)
6
#-- switch-no-match-invisible
switch("X", a = 1)
x <- switch("X", a = 1)
x
#-- switch-selected-null-visible
switch("a", a = NULL)
#-- switch-lazy
switch("a", a = { cat("a\n"); 1 }, b = stop("untaken"), stop("untaken"))
switch(2, stop("untaken"), 4)
#-- switch-selector-once
switch({ cat("selector\n"); 2 }, 1, 2, 3)
#-- switch-jump
for (i in 1:4) {
  switch(i, next, print(i), break, stop("untaken"))
}
i
#-- switch-numeric-names
switch(2L, a = "one", b = "two", "three")
switch(2.8, "one", "two")
#-- switch-numeric-missing
switch(1, a =, b = 2)
#-- switch-na-numeric
switch(NA_real_, 2)
switch(NaN, 2)
switch(Inf, 2)
5
#-- switch-na-character
switch(NA_character_, a = 1, 2)
#-- switch-logical
switch(TRUE, 1, 2)
switch(FALSE, 1, 2)
#-- switch-length-zero
switch(NULL, a = 1)
#-- switch-length-many
switch(c("a", "b"), a = 1)
#-- switch-list-selector
switch(list(1), 7)
#-- switch-complex-selector
switch(2+3i, 7, 8)
#-- switch-factor-selector
f <- factor(c("C", "B", "A"), levels = c("C", "B", "A"))
switch(f[1], A = "I am A", B = "Bb..", C = " is C")
#-- switch-no-alternatives
switch("a")
#-- switch-no-selector
switch()
#-- switch-empty-selector
switch(, 1)
#-- switch-partial-selector-name
switch(EX = "a", a = 1)
#-- switch-other-selector-name
switch(x = { cat("selector\n"); "a" }, a = 1)
#-- switch-selector-name-later
switch(a = 1, EXPR = "a")
#-- switch-empty-default
switch("x", a = 1, )
6
#-- switch-quoted-tags
switch("a b", "a b" = 4, 5)
#-- break-if-no-loop
if (TRUE) break
#-- next-arg-no-loop
print(next)
#-- break-call-no-loop
`break`()
#-- break-paren-no-loop
(break)
#-- next-bad-arity
`next`(1)
#-- if-bad-arity
`if`()
#-- while-bad-arity
`while`(TRUE)
#-- for-bad-arity
`for`(a, 1:3)
#-- repeat-bad-arity
`repeat`()
#-- for-bad-variable
`for`("i", { cat("seq"); 1:2 }, print(i))
#-- if-empty-first
`if`(, 1)
#-- if-empty-then
`if`(TRUE, , 2)
#-- if-empty-else
`if`(FALSE, 1, )
#-- for-empty-sequence-arg
`for`(i, , print(i))
#-- switch-unknown-tag-empty
switch(x = , a = 1)
#-- switch-factor-no-alternatives
switch(factor("a"))
#-- switch-zero-no-alternatives
switch(NULL)
#-- switch-complex-range
switch(complex(real = Inf, imaginary = 2), 1)
#-- switch-large-negative
switch(-2147483647.9, 2)
#-- condition-language
if (quote(f(1))) 1
#-- condition-complex-infinite
if (complex(real=Inf, imaginary=0)) 1
#-- loop-lazy-argument
for (i in 1:2) outer(1, 1, "+", break)
i
#-- if-absent-then
`if`(TRUE)
`if`(FALSE)
#-- if-extra-argument
`if`(TRUE, 1, 2, stop("extra"))
`if`(FALSE, 1, 2, stop("extra"))
#-- switch-defaults-after-match
switch("a", a = 3, 1, 2)
#-- switch-duplicate-empty-default
switch("no", 1, , 3)
#-- switch-fallthrough-skips-all-missing
switch("a", a = , b = )
4
#-- switch-positive-range
switch(1e20, 2)
#-- for-quoted-format
quote(for (i in 1:2) break)
#-- repeat-quoted-format
quote(repeat next)
#-- switch-na-character-tag
switch(NA_character_, "NA" = 1, 2)
#-- break-primitive-argument
1 + break
#-- break-primitive-with-formals
sum(break)
#-- break-lazy-no-loop
outer(1, 1, "+", break)
#-- next-closure-in-sequence
for (i in print(next)) 1
