# Rill corpus: strings, substring, trimws, startsWith, endsWith and month.abb.
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- substring-vectorised
substring("abcdef", 1:3, 3:5); substring("abcdef", 2); substring("abc", 1:3)
#-- substring-names-na
substring(c(a = "abc", b = "de"), 2); substring(NA, 1)
#-- trimws-which
trimws("  a b  "); trimws(c("  x", "y  "), which = "left"); trimws(c("  x", "y  "), which = "right")
#-- trimws-names-na
trimws(c(a = " q ")); trimws(NA); trimws("\t tab\n")
#-- startswith-endswith
startsWith(c("apple", "banana", NA), "a"); endsWith("hello", c("lo", "x")); startsWith(c(a = "ab"), "a")
#-- startswith-non-character
startsWith(1, "a")
#-- substring-recycles-text
substring(c("abc", "xyz"), 1:4, 2); substring("abc", 0, 0); substring(character(0), 1)
#-- endswith-na-suffix
endsWith(c("ab", "cb"), c("b", NA)); startsWith(character(0), "a")
#-- month-abb
month.abb; month.abb[c(2, 9)]
