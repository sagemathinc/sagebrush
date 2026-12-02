# Rill corpus: model matrices: model.matrix() of formulas, terms and model frames (factors by treatment contrasts,
# interactions, the intercept). Each case runs in a fresh R session; its outputs are test_3.out.json (run.py --regen).
#-- mm-mtcars
mm <- model.matrix(mpg ~ wt + hp + cyl, mtcars)
mm
dim(mm)
typeof(mm)
attr(mm, "assign")
attr(mm, "contrasts")
#-- mm-factor
d <- data.frame(y = 1:6, x = c(1.5, 2, 3, 4, 5, 6), g = factor(c("a", "b", "c", "a", "b", "c")),
                h = factor(c("u", "u", "v", "v", "u", "v")))
model.matrix(y ~ x + g, d)
#-- mm-no-intercept
d <- data.frame(y = 1:6, x = c(1.5, 2, 3, 4, 5, 6), g = factor(c("a", "b", "c", "a", "b", "c")),
                h = factor(c("u", "u", "v", "v", "u", "v")))
model.matrix(y ~ g - 1, d)
model.matrix(y ~ g + h - 1, d)
model.matrix(y ~ x + g - 1, d)
model.matrix(y ~ 0 + x, d)
#-- mm-interactions
d <- data.frame(y = 1:6, x = c(1.5, 2, 3, 4, 5, 6), g = factor(c("a", "b", "c", "a", "b", "c")),
                h = factor(c("u", "u", "v", "v", "u", "v")))
model.matrix(y ~ x:g, d)
model.matrix(y ~ x * g, d)
model.matrix(y ~ g:h, d)
model.matrix(y ~ g * h, d)
model.matrix(y ~ g:x, d)
model.matrix(y ~ x:g - 1, d)
#-- mm-simple
d <- data.frame(y = 1:6, x = c(1.5, 2, 3, 4, 5, 6))
model.matrix(~ x, d)
model.matrix(y ~ 1, d)
model.matrix(y ~ I(x^2), d)
model.matrix(y ~ ., d)
#-- mm-model-frame
d <- data.frame(y = 1:6, x = c(1.5, 2, 3, 4, 5, 6), g = factor(c("a", "b", "c", "a", "b", "c")))
mf <- model.frame(y ~ x + g, d)
model.matrix(attr(mf, "terms"), mf)
model.matrix(y ~ x + g, mf)
#-- mm-na
d <- data.frame(y = c(1, NA, 3, 4), x = c(2, 3, NA, 5), g = factor(c("a", "b", "a", "b")))
model.matrix(y ~ x, d)
mf <- model.frame(y ~ x, d, na.action = "na.pass")
model.matrix(y ~ x, mf)
model.matrix(y ~ g, data.frame(y = 1:4, g = factor(c("a", NA, "b", "a"))))
#-- mm-logical-character
d <- data.frame(y = c(1, NA, 3, 4), b = c(TRUE, FALSE, TRUE, TRUE), s = c("p", "q", "q", "r"))
model.matrix(y ~ b, d)
model.matrix(y ~ s, d)
model.matrix(y ~ c, data.frame(y = 1:3, c = c(FALSE, TRUE, NA)))
model.matrix(y ~ s, data.frame(y = 1:3, s = c("b", "a", "B")))
#-- mm-levels
d <- data.frame(y = 1:4, g = factor(c("a", "b", "a", "b"), levels = c("b", "a", "z")))
model.matrix(y ~ g, d)
model.matrix(y ~ g - 1, d)
#-- mm-row-names
d <- data.frame(y = c(1, NA, 3), x = c(4, 5, 6), row.names = c("p", "q", "r"))
model.matrix(y ~ x, d)
#-- mm-globals
x <- c(1, 2, 4); y <- c(2, 3, 5)
model.matrix(y ~ x)
#-- mm-object-not-found
d <- data.frame(y = 1:3)
model.matrix(y ~ z, d)
#-- mm-lengths-differ
d <- data.frame(y = 1:3); z <- 1:2
model.matrix(y ~ z, d)
#-- mm-terms-error
d <- data.frame(y = 1:3, x = 1:3)
model.matrix(y ~ x^b, d)
#-- mm-dot-no-data
model.matrix(y ~ .)
#-- mm-contrasts-call-name
d <- data.frame(y = 1:3, g = c("a", "b", "a"))
model.matrix(y ~ factor(g), d)
#-- mm-contrasts-backtick-name
d <- data.frame(y = 1:3, `group type` = factor(c("a", "b", "a")), check.names = FALSE)
model.matrix(y ~ `group type`, d)
#-- mm-no-columns
d <- data.frame(y = 1:3)
m <- model.matrix(y ~ 0, d)
dim(m)
m
#-- mm-no-rows
d <- data.frame(y = c(NA, NA), x = 1:2)
m <- model.matrix(y ~ x, d)
m
dim(m)
#-- mm-frame-with-formula
d <- data.frame(y = 1:3, x = c(1, 2, 3), z = c(4, 5, 7))
m <- model.frame(y ~ x + z, d)
model.matrix(y ~ z, m)
model.matrix(y ~ 0 + x, m)
#-- mm-keep-order-factor-after-interaction
d <- data.frame(y = 1:4, g = factor(c("a", "b", "a", "b")), h = factor(c("u", "u", "v", "v")))
model.matrix(terms(y ~ g:h + g - 1, keep.order = TRUE), d)
#-- mm-na-pass-factor
d <- data.frame(y = 1:3, g = factor(c("a", NA, "b")))
m <- model.frame(y ~ g, d, na.action = "na.pass")
model.matrix(y ~ g, m)
#-- mm-na-pass-character-logical
d <- data.frame(y = 1:3, s = c("p", NA, "q"), b = c(TRUE, NA, FALSE))
m <- model.frame(y ~ s + b, d, na.action = "na.pass")
model.matrix(y ~ s + b, m)
#-- mm-dup-names-no-dot
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
model.matrix(y ~ x + 1, d)
#-- mm-dup-names-dot
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
model.matrix(y ~ ., d)
#-- mm-frame-mismatch-response
d2 <- data.frame(y = c(1, 2, 3), x = c(2, 5, 1))
m <- model.frame(y ~ x, d2)
model.matrix(~ x, m)
model.matrix(z ~ x, m)
#-- mm-frame-mismatch-variable
d2 <- data.frame(y = c(1, 2, 3), x = c(2, 5, 1))
m <- model.frame(y ~ x, d2)
model.matrix(y ~ z, m)
#-- mm-response-dropped
d2 <- data.frame(y = c(1, 2, 3), x = c(2, 5, 1))
m <- model.frame(y ~ x, d2)
model.matrix(y ~ y + x, m)
model.matrix(y ~ y + x, d2)
attr(model.matrix(object = y ~ x + y, data = d2), "assign")
model.matrix(y ~ x:y, d2)
#-- mm-response-only
d2 <- data.frame(y = c(1, 2, 3), x = c(2, 5, 1))
model.matrix(y ~ y, d2)
model.matrix(y ~ y - 1, d2)
#-- mm-contrasts-backslash-name
d3 <- data.frame(y = 1:3, `a\\b` = factor(c("u", "v", "u")), check.names = FALSE)
mm <- model.matrix(y ~ `a\\b`, d3)
names(attr(mm, "contrasts")); nchar(names(attr(mm, "contrasts"))); attr(mm, "contrasts"); attr(mm, "assign")
#-- mm-many-levels
g <- factor(c("1", "2"), levels = as.character(1:12000)); d4 <- data.frame(y = 1:2, g = g)
dim(model.matrix(y ~ g, d4))
#-- mm-full-coding-code2
d <- data.frame(y = c(1, 2, 3), g = factor(c("a", "b", "a")), h = factor(c("v", "w", "v")), x = 1:3)
model.matrix(y ~ x:g + h - 1, d); model.matrix(y ~ h + x:g - 1, d); model.matrix(y ~ x:g - 1, d)
#-- mm-factor-response-interaction
d <- data.frame(g = factor(c("a", "b", "a")), h = factor(c("v", "w", "v")), x = 1:3)
m <- model.frame(g ~ x + h, d)
model.matrix(terms(g ~ g + x:g + h - 1, keep.order = TRUE), m)
#-- mm-unused-response-levels
d <- data.frame(y = factor(c("1", "2"), levels = as.character(1:12000)), x = c(1.5, 2))
m <- model.frame(y ~ x, d)
model.matrix(y ~ x, m)
#-- mm-full-coding-orders
d <- data.frame(y = 1:6, g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")), k = factor(c("p","q","q","p","p","q")), x = c(1,3,2,5,4,7))
attr(model.matrix(terms(y ~ g:h + h - 1, keep.order = TRUE), d), "assign"); attr(model.matrix(terms(y ~ x:g + k + h - 1, keep.order = TRUE), d), "assign")
attr(model.matrix(terms(y ~ x + g + h - 1, keep.order = TRUE), d), "assign"); attr(model.matrix(terms(y ~ g + x:h - 1, keep.order = TRUE), d), "assign")
attr(model.matrix(terms(y ~ g:h:k + g - 1, keep.order = TRUE), d), "assign")
#-- mm-factor-response-interactions
d <- data.frame(g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")), k = c(TRUE, FALSE, FALSE, TRUE, TRUE, FALSE), x = c(1,3,2,5,4,7))
m <- model.frame(g ~ x + h + k, d)
dim(model.matrix(terms(g ~ g:x + g:h + k:h, keep.order = TRUE), m))
#-- mm-factor-response-beside-interaction
d <- data.frame(g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")), x = c(1,3,2,5,4,7))
m <- model.frame(g ~ x + h, d)
dim(model.matrix(terms(g ~ g:x + x:h, keep.order = TRUE), m))
#-- mm-factor-response-interactions-kept
d <- data.frame(g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")), k = c(TRUE, FALSE, FALSE, TRUE, TRUE, FALSE), x = c(1,3,2,5,4,7))
m <- model.frame(g ~ x + h + k, d)
attr(model.matrix(terms(g ~ h + g:h, keep.order = TRUE), m), "assign"); attr(model.matrix(terms(g ~ g:k, keep.order = TRUE), m), "assign")
attr(model.matrix(terms(g ~ x:g:h, keep.order = TRUE), m), "assign"); attr(model.matrix(terms(g ~ g:h - 1, keep.order = TRUE), m), "assign")
#-- mm-numeric-response-interactions
d <- data.frame(y = c(2, 4, 3, 8, 6, 9), h = factor(c("u","u","v","v","w","w")), x = c(1,3,2,5,4,7))
attr(model.matrix(terms(y ~ y:x + x:h, keep.order = TRUE), d), "assign")
#-- mm-response-interaction-alone-kept
d <- data.frame(y = c(2, 4, 3, 8, 6, 9), h = factor(c("u","u","v","v","w","w")), x = c(1,3,2,5,4,7))
attr(model.matrix(terms(y ~ y:x + h, keep.order = TRUE), d), "assign"); attr(model.matrix(terms(y ~ x + y:h, keep.order = TRUE), d), "assign")
#-- mm-numeric-response-interactions-exact
d <- data.frame(y = c(2,4,3,8,6,9), x = c(1,3,2,5,4,7), z = c(1,2,6,3,5,4), g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")))
model.matrix(y ~ y:x + x:z, d)
model.matrix(y ~ y:x + x:z - 1, d)
#-- mm-factor-response-two-interactions
d <- data.frame(y = c(2,4,3,8,6,9), x = c(1,3,2,5,4,7), z = c(1,2,6,3,5,4), g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")))
model.matrix(g ~ g:x + g:h, d)
#-- mm-interaction-within-earlier-term
d <- data.frame(y = c(2,4,3,8,6,9), x = c(1,3,2,5,4,7), z = c(1,2,6,3,5,4), g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")))
model.matrix(~ y:x + x:h, d)
model.matrix(I(y^2) ~ y:x + x:h, d)
#-- mm-removed-term-contrasts
d <- data.frame(y = c(2,4,3,8,6,9), x = c(1,3,2,5,4,7), z = c(1,2,6,3,5,4), g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")))
model.matrix(y ~ y:x + x:h - x:h, d)
attr(model.matrix(y ~ x + g + h - g, d), "contrasts")
#-- mm-interactions-sharing-a-factor
d <- data.frame(a = factor(c("A","B","A","B","B","A","A","B")), b = factor(c("c","c","d","d","c","d","d","c")), c = factor(c("e","f","f","e","e","f","e","f")), x = c(1,3,2,5,4,7,6,8))
model.matrix(~ a:b + a:c, d)
model.matrix(~ a:b + a:c - 1, d)
#-- mm-interactions-subset-rule
d <- data.frame(a = factor(c("A","B","A","B","B","A","A","B")), b = factor(c("c","c","d","d","c","d","d","c")), c = factor(c("e","f","f","e","e","f","e","f")), x = c(1,3,2,5,4,7,6,8))
attr(model.matrix(~ a:b + b:c + a:c, d), "assign"); attr(model.matrix(~ a + b:c + a:b, d), "assign")
attr(model.matrix(~ x:a:b + a:c, d), "assign"); attr(model.matrix(terms(~ a:b:c + a:b, keep.order = TRUE), d), "assign")
model.matrix(~ a:b + c + b:c, d)
model.matrix(~ x + x:a + a:b, d)
#-- terms-factors-subset-rule
attr(terms(~ y:x + x:h), "factors")
attr(terms(g ~ g:x + g:h + k:h), "factors")
attr(terms(~ a:b:c + a:b:d + c:d), "factors")
attr(terms(~ a:c + a:b + b, keep.order = TRUE), "factors")
#-- mm-removed-ordered-contrasts
d <- data.frame(x=1:3, g=c(TRUE,TRUE,FALSE), h=ordered(c("a","b","a")), k=factor(c("p","q","p")))
attr(model.matrix(~ x + g + k + h - h, d), "contrasts")
#-- mm-removed-one-level-refused
d <- data.frame(x=1:2, g=factor(c("a","a")))
attr(model.matrix(~ x + g - g, d), "contrasts")
#-- mm-response-no-intercept-contrasts
d <- data.frame(g = factor(c("a","b","a","b","a","b")), h = factor(c("u","u","v","v","w","w")), x = c(1,3,2,5,4,7), z = c(2,3,5,4,6,1))
model.matrix(g ~ x + g:x + x:z - 1, d)
model.matrix(terms(g ~ x + g:x + h - 1, keep.order = TRUE), d)
model.matrix(terms(h ~ x + g:x - 1, keep.order = TRUE), d)
