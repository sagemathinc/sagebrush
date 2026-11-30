# Rill corpus: parsing, string escapes as R 4.5.3 reads them: octal and hex escapes past \177 are bytes, read as
# UTF-8 with the text around them; a high surrogate escape right before a low one is their character; octal escapes
# stop at \377; NUL errors name the escape's last character; backtick names take the same escapes but not Unicode
# ones. Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- byte-escapes-utf8
"\xc3\xa9" == "é"; x <- "\xc3\xa9"; x; nchar(x)
#-- octal-escapes-utf8
x <- "\303\251"; x; x == "é"
#-- byte-escapes-in-text
x <- "a\xc3\xa9b"; x; nchar(x); toupper(x)
#-- byte-escapes-three-bytes
"\xe2\x82\xac" == "€"; nchar("\xe2\x82\xac")
#-- byte-escapes-single-quotes
'\xc3\xa9' == "é"
#-- byte-escapes-ascii-unchanged
"\x41\102\x7f" == "AB\177"; "\1234"; "\0400"
#-- octal-limit-error
"\400"
#-- octal-limit-777-error
"\777"
#-- octal-limit-in-text-error
"a\400b"
#-- octal-limit-four-digits-error
"\4000"
#-- nul-u-column-error
"\u0000"
#-- nul-x-column-error
"\x00"
#-- nul-octal-column-error
"\0"
#-- nul-u-after-text-error
"ab\u0000"
#-- nul-U-column-error
"\U00000000"
#-- nul-u-brace-column-error
"\u{0}"
#-- mixing-bytes-and-unicode-error
"\xc3\xa9\u00e9"
#-- surrogate-pair
x <- "\uD83D\uDE00"; x; nchar(x); x == "😀"
#-- surrogate-pair-braced
x <- "\u{D83D}\u{DE00}"; x; nchar(x)
#-- surrogate-pair-U
x <- "\U0000D83D\U0000DE00"; x; "\uD83D\U0000DE00" == x
#-- surrogate-pair-in-text
x <- "a\uD83D\uDE00b"; nchar(x); x == "a\U0001F600b"; substr(x, 2, 2) == "\U0001F600"
#-- surrogate-pair-last-plane
"\uDBFF\uDFFF" == "\U0010FFFF"; "\uD800\uDC00" == "\U00010000"
#-- surrogate-pair-mixing-error
"\uD83D\uDE00\x41"
#-- backtick-newline-escape
names(c(`a\n`="b")); `a\tb` <- 2; `a\tb`; `a	b` + 1
#-- backtick-hex-escape
names(c(`a\x41`="b"))
#-- backtick-byte-escapes
names(c(`a\xc3\xa9`="b")) == "aé"
#-- backtick-escaped-backslash
names(c(`a\\b`="b")); names(c(`a\\`="b"))
#-- backtick-escaped-quotes
names(c(`a\"b`="b")); names(c(`a\'b`="b")); names(c(`a\ b`="b"))
#-- backtick-escaped-backtick-error
names(c(`a\``b`="b"))
#-- backtick-u-escape-error
names(c(`a\u00e9`="b"))
#-- backtick-u-brace-escape-error
names(c(`a\u{e9}`="b"))
#-- backtick-U-escape-error
names(c(`a\U0001F600`="b"))
#-- backtick-unknown-escape-error
names(c(`a\qb`="b"))
#-- backtick-x-no-digits-error
names(c(`a\xg`="b"))
#-- backtick-nul-error
names(c(`a\0`="b"))
#-- backtick-octal-limit-error
names(c(`a\400`="b"))
#-- backtick-name-value
x <- c(`a\nb`=1); x; `a\nb` <- 1; `a\nb` + 1
#-- names-print-escaped
x <- c(1, 2, 3); names(x) <- c("a\nb", "a\\b", "a\"b"); x
#-- names-print-escaped-tab-control
x <- c(1, 2); names(x) <- c("a\tb", "\x01"); x; y <- c("u", "v"); names(y) <- c("a\nb", "c"); y
#-- nul-after-tab-column-error
"	\x00"
#-- octal-limit-after-leading-tab-error
	"\400"
#-- nul-after-two-tabs-column-error
"ab	c	\0"
#-- backtick-octal-limit-after-tab-error
names(c(`	\400`=1))
#-- nul-after-multibyte-column-error
"é\x00"
#-- nul-after-astral-column-error
"😀\0"
