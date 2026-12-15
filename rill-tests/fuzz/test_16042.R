# Fuzz witness #16042 (R differential fuzzer, nightly Dec 15; signatures 0196ecf2 24a9aad8 983c499e 4da5ca4c): a list
# tag that isn't syntactic prints in backticks with print()'s escapes: \n, \t, \r, a backslash doubled and other
# controls in octal (R 4.5.3).
#-- fuzz-16042-list-tag-newline
list(`a\nb` = 1, `c\td` = 2)
#-- fuzz-16042-list-tag-controls
list(`e\\f` = 3, `i\rj` = 4, `z\033y` = 5, `v\vw` = 6)
#-- fuzz-16042-map-names
Map(paste, c("a\nb", "x"), "!")
#-- fuzz-16042-nested-list-tag
list(a = 1, b = list(`a\nb` = "x", `c d` = "y"))
#-- fuzz-16042-call-symbol
quote(`a\nb` + 1)
#-- fuzz-16042-plain-tags-unchanged
list(`a b` = 1, `if` = 2, ok = 3)
