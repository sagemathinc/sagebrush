# Rill corpus: str() and summary(), A3 (vectors, named vectors, factors, lists, data frames).
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- str-atomic
str(1:5); str(c(1.5, 2, 3)); str("a"); str(c(TRUE, NA)); str(NULL)
#-- str-long
str(letters); str(1:100); str((1:40) > 20)
#-- str-numbers
str(3.14159265); str(c(1e10, 1)); str(c(123456.7, 1)); str(c(1.5, 2.25, 3.125, 4.0625)); str(c(10.5, 100.25)); str(c(1, NA, 3))
#-- str-empty
str(numeric(0)); str(character(0)); str(NA); str(-1.5); str(1e-20)
#-- str-strings-budget
str(c("", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "")); str(c("abc", "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww", "z"))
#-- str-named
str(c(a = 1, b = 2))
#-- str-factor
str(factor(c("a", "b", "a"))); str(factor(letters)); str(factor(c("a", NA))); str(factor(character(0))); str(ordered(c("lo", "hi")))
#-- str-factor-levels-budget
str(factor(c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"))); str(factor(c("a", "b", "c", "d", "e"))); str(factor(c("1", "10", "11", "12")))
#-- str-list
str(list(a = 1, b = "x")); str(list(1, list(2, "z"))); str(list())
#-- str-list-padded
str(list(alpha = 1:3, b = c("u", "v"), cc = list(d = TRUE))); str(list(a = NULL))
#-- str-df
str(data.frame(a = 1:2, b = 3:4)); str(data.frame(x = c(1.5, 2), s = c("p", "q"), f = factor(c("u", "v"))))
#-- str-df-edge
str(data.frame()); str(data.frame(x = integer(0))); str(data.frame(longname = 1, b = "x"))
#-- str-df-in-list
str(list(df = data.frame(x = 1)))
