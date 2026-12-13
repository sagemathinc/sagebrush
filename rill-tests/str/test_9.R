# Rill corpus: strings, review fixes for substring, trimws, startsWith and endsWith (arguments by name, empty
# positions, factors, positions outside integer range), and factors in the other string functions. Each case runs
# in a fresh R session; its recorded output is test_9.out.json (run.py --regen).
#-- affix-named-arguments
startsWith(prefix = "a", x = "abc"); endsWith(suffix = "c", x = "abc"); startsWith(x = c("ab", "b"), prefix = "b")
#-- substring-empty-first-error
substring("abc", integer(0))
#-- substring-empty-last-error
substring("abc", 1, integer(0))
#-- substring-empty-text
substring(character(0), integer(0)); substring(character(0), 1, integer(0))
#-- factor-labels
f <- factor(c("abcdef", " a ")); substring(f, 2); trimws(f); substr(f, 1, 2); paste(f); toupper(f)
sprintf("%s", f); sprintf("%d", f); format(f); format(factor(c("a", NA, "bcd"))); substring(factor(c("ab", NA)), 1)
#-- factor-names
f <- factor(c(a = "x ", b = " y")); substr(f, 1, 1); substring(f, 1); trimws(f); toupper(f); tolower(f)
sprintf("%s", f); format(f)
#-- factor-nchar-error
nchar(factor("ab"))
#-- positions-outside-integer-range
substring("abc", 2147483648); substring("abc", 1, 2147483648); substr("abc", 2147483648, 3); substr("abc", 1, Inf)
substring("abc", -Inf); substr("abc", 1, -2147483649); substring("abc", NaN); substr("abc", 1.5, 2.7)
#-- positions-outside-range-warn-per-argument
x <- substr("abc", 2147483648, 2147483649)
substring(c("abc", "de"), c(1, 2147483648, 3e9))
