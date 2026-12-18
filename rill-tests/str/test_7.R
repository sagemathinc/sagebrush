# Rill corpus: strings, fifth review fixes (sprintf's space flag on NA and NaN, format's trim with a width and
# with strings, formatC's NA, NaN and Inf fields and its strings' common width). Each case runs in a fresh R
# session; its recorded output is test_7.out.json (run.py --regen).
#-- sprintf-space-flag-na-nan
sprintf("[% G|% f|% e|% g|%+f|% 5.1f|%- 5f|% d|% s]", NA_real_, NA_real_, NA_real_, NA_real_, NA_real_, NA_real_, NA_real_, NA_integer_, NA)
sprintf("[% f|% 6f|%+ f]", NaN, NaN, NaN); sprintf("[%+ f|%+ 6.1f|% +e]", Inf, -Inf, Inf)
#-- format-trim-width
format("a", width = 3, trim = TRUE); format(1, width = 3, trim = TRUE); format(c("a", "bb"), trim = TRUE)
format(c(1, 10), trim = TRUE); format(c(1, 10), width = 4, trim = TRUE); format(c(TRUE, NA), trim = TRUE); format(c(1L, 10L), trim = TRUE)
#-- formatC-nonfinite-fields
formatC(Inf); formatC(Inf, width = 6); formatC(Inf, width = 6, flag = "-"); formatC(Inf, flag = "+"); formatC(Inf, flag = " ")
formatC(Inf, width = 6, flag = "0"); formatC(Inf, format = "f"); formatC(Inf, digits = 3); formatC(Inf, width = -6); formatC(Inf, format = "e", flag = "+", width = 7)
formatC(-Inf, digits = 3); formatC(NaN, width = 6, flag = "0"); formatC(NA_real_, digits = 3); formatC(NA_integer_, flag = "+")
#-- formatC-nonfinite-common-width
formatC(c(1, Inf, NA)); formatC(c(1, Inf, NA), width = 0); formatC(c(-1, NaN), flag = " "); formatC(c(1, NA)); formatC(c(NaN, NA))
formatC(c(-Inf, NA)); formatC(c(1, -Inf, NA, NaN)); formatC(c(Inf, 2.5, NA), width = 2); formatC(c(-Inf, NA), flag = "-"); formatC(c(1L, NA))
formatC(c(Inf, NA), format = "f", digits = 1); formatC(c(123456, NA, Inf)); formatC(c(Inf, NA), width = 5); formatC(c(-Inf, Inf, NaN))
formatC(c(-Inf, NA, NaN), width = 2, flag = "-"); formatC(c(1, 22.5, NA)); formatC(c(1L, 333L, NA)); formatC(c(1, NA), format = "f")
#-- formatC-strings-common-width
formatC(c("abc", "d")); formatC(c("abc", "d"), flag = "-"); formatC(c("abc", NA)); formatC(c("abc", NA), width = 5); formatC(NA_character_, flag = "-", width = 4)
formatC(c("abc", "d", NA)); formatC(c("a", NA)); formatC(c("abcd", NA, "b")); formatC(c("abc", NA), flag = "-"); formatC(c("abc", "d", NA), width = 2)
#-- formatC-words-justify-flags
formatC(c(1, Inf, NA), flag = "-0", width = 2); formatC(c(1, Inf, NA), flag = "0-", width = 5); formatC(c(1, Inf, NA), flag = "-", width = 5)
formatC(c(1L, NA), flag = "-0", width = 4); formatC(c("ab", NA), flag = "-0", width = 4); formatC(c(NaN, -Inf), flag = "-0", width = 6)
formatC(c(1, NA), flag = "- 0", width = 5); formatC(c(1, NA), flag = "-+", width = 5); formatC(c(1, NA), flag = "- ", width = 5)
formatC(c(1, NA), flag = "-#", width = 5); formatC(c("ab", NA), flag = "-+", width = 5); formatC(c("ab", NA), flag = "--", width = 5)
formatC(c(1L, NA), flag = "#-", width = 5); formatC(c("ab", NA), flag = "+", width = -5); formatC(c(1, NA), flag = "-", width = -5)
sprintf("[%-05f|%0-6f|%-05d|%-05s]", Inf, NaN, NA_integer_, NA)
#-- format-formatC-display-width
formatC(c("\u65e5\u672c", "abc")); formatC(c("\u65e5\u672c", "a"), width = 5); formatC(c("\u65e5\u672c", "a"), flag = "-"); format(c("\u65e5\u672c", "abc"))
format("\u65e5\u672c", width = 5); format(c("\u65e5\u672c", NA)); formatC(c("e\u0301", "ab")); format(c("e\u0301", "ab")); format(c("\u00e9", "ab"))
formatC(c("a\\b", "abcd")); formatC(c("a\"b", "abcd")); format(c("a\\b", "abcd")); format(c("a\tb", "abcde")); formatC(c("a\001b", "abcdef"))
formatC(c("a\tb", "abcde")); formatC(c("\u200b", "ab")); formatC(c("\U0001F600", "abc"))
#-- format-formatC-escape-widths
nchar(formatC(c("\uffff", "abc"))); nchar(format(c("\uffff", "abc"))); nchar(formatC(c("\ufffe", "abc"))); nchar(format(c("\ufffe", "abc"))); nchar(formatC(c("\ufdd0", "abc"))); nchar(format(c("\ufdd0", "abc")))
nchar(formatC(c("\U0010FFFF", "abc"))); nchar(format(c("\U0010FFFF", "abc"))); nchar(formatC(c("\u0378", "abc"))); nchar(format(c("\u0378", "abc"))); nchar(formatC(c("\ue000", "abc"))); nchar(format(c("\ue000", "abc")))
nchar(formatC(c("\U0001FFFE", "abc"))); nchar(format(c("\U0001FFFE", "abc"))); nchar(formatC(c("\ud7ff", "abc"))); nchar(format(c("\ud7ff", "abc"))); nchar(formatC(c("\u0080", "abc"))); nchar(format(c("\u0080", "abc")))
nchar(formatC(c("\u009f", "abc"))); nchar(format(c("\u009f", "abc"))); nchar(formatC(c("\u00ad", "abc"))); nchar(format(c("\u00ad", "abc"))); nchar(formatC(c("\u2028", "abc"))); nchar(format(c("\u2028", "abc")))
