# Rill corpus: strings, R 4.5.3's collation on the oracle (ICU root in C.UTF-8) for comparisons, sort, order,
# factor levels and max/min: ASCII and the Latin letters U+00C0..U+017F, alone and in random grids. Each case runs
# in a fresh R session; its recorded output is test_13.out.json (run.py --regen).
#-- compare-accented-vs-ascii
"é" < "z"; "é" > "f"; "e" < "é"; "é" < "f"; "z" < "é"; "é" >= "e"; "é" <= "é"
#-- compare-case-before-code-point
"a" < "B"; "B" < "a"; "Z" < "a"; "a" <= "A"; "A" >= "a"; c("b", "a", "B") < "a"
#-- compare-punctuation-and-digits
"_" < "a"; "~" < "0"; "a-b" < "ab"; " " < "!"; "9" < "a"; "Z1" > "z0"
#-- compare-vectors-recycled
x <- c("ä", "b", "ß", "ss", "æ", "ae"); x < "b"; x > rev(x); x <= x
#-- compare-na-and-equal
c("é", NA, "e") < "f"; "é" < NA; "e" == "é"; "é" != "e"
#-- compare-own-letters
"ı" > "iz"; "ı" < "j"; "ŋ" > "nz"; "ŋ" < "o"; "ĸ" > "qz"; "ŧ" > "tz"; "þ" > "zz"; "Þ" > "þ"
#-- compare-expansions
"ae" < "æ"; "æ" < "Æ"; "æ" > "āe"; "æ" < "af"; "ß" > "şs"; "ß" < "ſs"; "ĳ" > "iJ"; "ĳ" < "Ij"; "IJ" < "Ĳ"
#-- compare-expansion-beats-case
"aæ" > "AAE"; "oEœ" > "Oeoe"; "aß" > "Ass"; "aĳ" < "Aij"
#-- compare-accent-order
x <- c("á", "à", "ă", "â", "å", "ä", "ã", "ą", "ā"); x[-9] < x[-1]; "ļ" < "ł"; "ø" < "ō"; "ď" < "đ"; "đ" < "ð"; "ł" < "ŀ"
#-- sort-accented
sort(c("é", "z", "e", "f", "E", "É", "ê")); order(c("é", "z", "e")); sort(c("ä", "b", "a", "ae", "æ", "Æ"), decreasing = TRUE)
#-- factor-levels-accented
factor(c("é", "e", "f", "É", "z")); levels(factor(c("ß", "ss", "st", "sr")))
#-- max-min-accented
max(c("é", "e", "f")); min(c("é", "e", "É")); range(c("ø", "o", "p"))
#-- grid-sort-1
x <- c("ZaőP", "ÎÀ", "aŅu", "ĎøIď", "ĎøiĎ", "-#p", "ÇUu", "aàU", "Îğ", "úĵ", "lŭŶa", "ůÄĉ", "ŷNìü", "iŀ",
  "Ţä", "ŪzvZ", "ģ#SY", "lŬŀa", "lŬOa", "æęñĂ", "ŜNìü", "ă", "ŢČ", "Oĳ", "ŷNìÿ", "Êõ", "lŭOa", "ŮÄĉ", "ůŀ",
  "ř#P", "ŷNĕÜ", "ùĲ", "êŃ", "zaőp", "ŁĈt", "ģŲSY", "ōžĢ", "ÈČ", "ÇÚÑ", "Û#p", "ÈŃ", "ĚE", "ĂŒ", "ÆÔñĂ",
  "ÆĘñĂ", "pzvZ", "ĎOS", "ģ#sY", "-#P", "ăŒ", "Ţč", "lÀ", "ŷNÌü", "U", "çUu", "ĎĉğĎ", "üČ", "ůÄą", "ĊĔ",
  "ŭŀ", "ŷNìÜ", "ÐOs", "ŝ#SY", "Ăœ", "ÁęñĂ", "Ďøiň", "pzvz", "zaőP", "ÇUĄ", "Ďøiď", "êØ", "OĲ", "ĂŬoa",
  "ėOs", "oĲ", "u", "aħ", "aŅU", "ěE", "Łnt", "ŢÄĉ", "aĦ", "ÆęñĂ", "pĘvZ", "dĔ", "ÇUU", "ģ#SÙ", "aŅĸ",
  "Zaőp", "Š#SY", "ýÄĉ", "oĳ", "iù", "lą", "ŁNt")
cat(sort(x), sep = '\n'); cat('\n'); order(x)
#-- grid-compare-1
x <- c("ZaőP", "ÎÀ", "aŅu", "ĎøIď", "ĎøiĎ", "-#p", "ÇUu", "aàU", "Îğ", "úĵ", "lŭŶa", "ůÄĉ", "ŷNìü", "iŀ",
  "Ţä", "ŪzvZ", "ģ#SY", "lŬŀa", "lŬOa", "æęñĂ", "ŜNìü", "ă", "ŢČ", "Oĳ", "ŷNìÿ", "Êõ", "lŭOa", "ŮÄĉ", "ůŀ",
  "ř#P", "ŷNĕÜ", "ùĲ", "êŃ", "zaőp", "ŁĈt", "ģŲSY", "ōžĢ", "ÈČ", "ÇÚÑ", "Û#p", "ÈŃ", "ĚE", "ĂŒ", "ÆÔñĂ",
  "ÆĘñĂ", "pzvZ", "ĎOS", "ģ#sY", "-#P", "ăŒ", "Ţč", "lÀ", "ŷNÌü", "U", "çUu", "ĎĉğĎ", "üČ", "ůÄą", "ĊĔ",
  "ŭŀ", "ŷNìÜ", "ÐOs", "ŝ#SY", "Ăœ", "ÁęñĂ", "Ďøiň", "pzvz", "zaőP", "ÇUĄ", "Ďøiď", "êØ", "OĲ", "ĂŬoa",
  "ėOs", "oĲ", "u", "aħ", "aŅU", "ěE", "Łnt", "ŢÄĉ", "aĦ", "ÆęñĂ", "pĘvZ", "dĔ", "ÇUU", "ģ#SÙ", "aŅĸ",
  "Zaőp", "Š#SY", "ýÄĉ", "oĳ", "iù", "lą", "ŁNt")
n <- length(x); which(x[-n] < x[-1]); which(x[-n] >= x[-1]); which(x > rev(x))
#-- grid-sort-2
x <- c("ōEĨé", "ŲŲ", "ŁŰ", "i=", "lEĨO", "Dø", "dos", "oy", "ňîÆí", "öĞiA", "OY", "0IK", "OEľē", "ÆÑ", "eź",
  "Ō", "ÉŠ", "Ŀ", "0iK", "Ň", "NEúê", "NEún", "Ğ", "Ĭu0", "Łl", "īÑ", "öĞŏa", "öğia", "ĄîÆí", "Ÿ", "éaË",
  "ĸl", "Łù", "Ù", "ňîĝí", "B", "ÉŨ", "S", "Ő", "nĊúŌ", "Éø", "lŭĨO", "öĞČa", "ŁL", "eŹ", "ÛŲ", "Oč", "W",
  "ňÎÆū", "ňĚÆí", "ś", "b", "Ċ", "Đ", "oŲAē", "Å", "LÍĂO", "éAë", "dOý", "ļîÆÍ", "oEAġ", "Ð", "Ü", "Neãn",
  "ûŲ", "eå", "dø", "nłún", "dOS", "ÍÑ", "0ŽK", "ŀ", "ħĜ", "OEaē", "ĭu0", "ö")
cat(sort(x), sep = '\n'); cat('\n'); order(x)
#-- grid-compare-2
x <- c("ōEĨé", "ŲŲ", "ŁŰ", "i=", "lEĨO", "Dø", "dos", "oy", "ňîÆí", "öĞiA", "OY", "0IK", "OEľē", "ÆÑ", "eź",
  "Ō", "ÉŠ", "Ŀ", "0iK", "Ň", "NEúê", "NEún", "Ğ", "Ĭu0", "Łl", "īÑ", "öĞŏa", "öğia", "ĄîÆí", "Ÿ", "éaË",
  "ĸl", "Łù", "Ù", "ňîĝí", "B", "ÉŨ", "S", "Ő", "nĊúŌ", "Éø", "lŭĨO", "öĞČa", "ŁL", "eŹ", "ÛŲ", "Oč", "W",
  "ňÎÆū", "ňĚÆí", "ś", "b", "Ċ", "Đ", "oŲAē", "Å", "LÍĂO", "éAë", "dOý", "ļîÆÍ", "oEAġ", "Ð", "Ü", "Neãn",
  "ûŲ", "eå", "dø", "nłún", "dOS", "ÍÑ", "0ŽK", "ŀ", "ħĜ", "OEaē", "ĭu0", "ö")
n <- length(x); which(x[-n] < x[-1]); which(x[-n] >= x[-1]); which(x > rev(x))
#-- grid-sort-3
x <- c("âć", "telC", "úI", "cï", "iÑçį", "İũŔ", "5ũò", "iñçį", "{ŎŦ", "ŻaŖ", "Á", "ÊA", "çĂ", "NãąZ", "teēc",
  "ÊELc", "oŬ", "ŻAŖ", "Ç", "ÊLt", "nNĠD", "çÅ", "telc", "cÐ", "5śŔ", "ÊlT", "ÇA", "OĔ", "Ĥ", "ŻAŗ", "cð",
  "nãĄZ", "ça", "Êlt", "çţ", "NŁZ", "Ňś`ú", "ŶìP", "ÏOķŝ", "ïÎĶŜ", "ÏOķŜ", "ĤAþ", "ňŚ`ť", "ÏOĶĐ", "nUZ",
  "Īlt", "nuZ", "NNïd", "NþĄZ", "h", "ÚI", "ŻAķ", "ò", "ŴAŖ", "nãÞZ", "mŗ", "Ňś`ť", "nUĆ", "oĔ", "d", "ca",
  "ŶŜa", "Ňň`ł", "I", "Řñçį", "NãĄZ", "ĤAa", "ĠelC", "Ňśŭť", "i", "Cŵ", "TelC", "nNĉD", "5ũŔ", "{ŏŦ", "D",
  "ň", "ðĠĬ", "ũĸ", "ðžP", "ç", "Ŝ", "nNĉd", "ÏOĶŜ", "çA", "ĤAŔ", "ðĠP", "Ś")
cat(sort(x), sep = '\n'); cat('\n'); order(x)
#-- grid-compare-3
x <- c("âć", "telC", "úI", "cï", "iÑçį", "İũŔ", "5ũò", "iñçį", "{ŎŦ", "ŻaŖ", "Á", "ÊA", "çĂ", "NãąZ", "teēc",
  "ÊELc", "oŬ", "ŻAŖ", "Ç", "ÊLt", "nNĠD", "çÅ", "telc", "cÐ", "5śŔ", "ÊlT", "ÇA", "OĔ", "Ĥ", "ŻAŗ", "cð",
  "nãĄZ", "ça", "Êlt", "çţ", "NŁZ", "Ňś`ú", "ŶìP", "ÏOķŝ", "ïÎĶŜ", "ÏOķŜ", "ĤAþ", "ňŚ`ť", "ÏOĶĐ", "nUZ",
  "Īlt", "nuZ", "NNïd", "NþĄZ", "h", "ÚI", "ŻAķ", "ò", "ŴAŖ", "nãÞZ", "mŗ", "Ňś`ť", "nUĆ", "oĔ", "d", "ca",
  "ŶŜa", "Ňň`ł", "I", "Řñçį", "NãĄZ", "ĤAa", "ĠelC", "Ňśŭť", "i", "Cŵ", "TelC", "nNĉD", "5ũŔ", "{ŏŦ", "D",
  "ň", "ðĠĬ", "ũĸ", "ðžP", "ç", "Ŝ", "nNĉd", "ÏOĶŜ", "çA", "ĤAŔ", "ðĠP", "Ś")
n <- length(x); which(x[-n] < x[-1]); which(x[-n] >= x[-1]); which(x > rev(x))
#-- grid-sort-4
x <- c("ĺn#", "ıUĔ", "ĻŎ", "sè", "aĔA", "ç", "ČOį", "Ļŏ", "ò", "öï", "AĕA", "ĦN#", "sÿŀ", "ĳ", "duÑE", "Ā",
  "ūè", "ıŦĔ", "Ŋ", "Õ", "Gžl", "õ", "ØÈ", "čOĮ", "Ŏđľ", "ĂéÂĶ", "ŜÿĿ", "c", "u", "ĲuōE", "êŘ%", "aŨA",
  "duTE", "îæ", "îĎ", "sÈ", "ĪE", "ıuĔ", "duĨE", "ăéÂĶ", "Żè", "Ź", "zn#", "Ļź", "sąĿ", "Ĩ", "ùÏ", "ăéĥī",
  "ųuTe", "ČOĮ", "Ï", "ĞE", "g", "Ô", "ĂéÂķ", "öÏ", "zN#", "Ğe", "êĄ%", "sÿĿ", "t", "ĂÉÂĶ", "gžl", "šoĮ",
  "ažA", "sž", "îÆ", "Ĳ", "ĢÁ", "U")
cat(sort(x), sep = '\n'); cat('\n'); order(x)
#-- grid-compare-4
x <- c("ĺn#", "ıUĔ", "ĻŎ", "sè", "aĔA", "ç", "ČOį", "Ļŏ", "ò", "öï", "AĕA", "ĦN#", "sÿŀ", "ĳ", "duÑE", "Ā",
  "ūè", "ıŦĔ", "Ŋ", "Õ", "Gžl", "õ", "ØÈ", "čOĮ", "Ŏđľ", "ĂéÂĶ", "ŜÿĿ", "c", "u", "ĲuōE", "êŘ%", "aŨA",
  "duTE", "îæ", "îĎ", "sÈ", "ĪE", "ıuĔ", "duĨE", "ăéÂĶ", "Żè", "Ź", "zn#", "Ļź", "sąĿ", "Ĩ", "ùÏ", "ăéĥī",
  "ųuTe", "ČOĮ", "Ï", "ĞE", "g", "Ô", "ĂéÂķ", "öÏ", "zN#", "Ğe", "êĄ%", "sÿĿ", "t", "ĂÉÂĶ", "gžl", "šoĮ",
  "ažA", "sž", "îÆ", "Ĳ", "ĢÁ", "U")
n <- length(x); which(x[-n] < x[-1]); which(x[-n] >= x[-1]); which(x > rev(x))
#-- grid-expansions-sort
x <- c("Ss", "AE", "iJA", "ĲA", "oEa", "ss", "œa", "AEA", "Æa", "oea", "sSA", "Œ", "ß", "sSa", "ĳA", "œ",
  "oeA", "Ĳa", "ĳ", "OeA", "aea", "Ssa", "IJ", "æ", "Ĳ", "iJ", "iJa", "ija", "Ija", "Oea", "ĳa", "æA", "æa",
  "oe", "Ae", "ßA", "aEa", "ssa", "IJa", "AeA", "Aea", "aE", "Æ", "ijA", "ßa", "OE", "ij", "OEa", "SS",
  "AEa", "Oe", "SSa", "aeA", "SsA", "sS", "ŒA", "IJA", "aEA", "ssA", "Ij", "OEA", "œA", "oE", "ae", "oEA",
  "ÆA", "Œa", "SSA", "IjA")
cat(sort(x), sep = '\n'); cat('\n')
#-- compare-whitespace-controls
"\t" < "a"; "\n" <= "\n"; "\v" >= "\v"; "\t" < " "; "\t" < "\n"; "\r" > "\f"; "a\tb" < "a b"; "\t" < "_"
#-- compare-ignored-controls
"a\001b" < "ab"; "ab" < "a\001b"; "a\001" < "a"; "\001" < ""; "" < "\037"; "\177" < "a"; "a\033b" > "a"
#-- sort-controls
x <- c("a", "\ta", "\t", " ", "b", "a\t", "\na", "\001", ""); order(x); sort(c("b\001", "b", "a\001", "\001a"))
#-- sort-order-long-strings
x <- paste0(rep("a", 2000L), collapse = ""); length(sort(rep(x, 2000L))); length(order(rep(x, 2000L))); y <- c(paste0(rep("b", 3000L), collapse = ""), paste0(rep("a", 3000L), collapse = "")); order(y)
#-- factor-levels-controls
levels(factor(c("b", "\ta", "a", "\na"))); max(c("\t", " ", "a"))
#-- factor-long-strings-levels
x <- paste0(rep("a", 3000L), collapse = ""); length(factor(rep(x, 500L), levels = x)); length(levels(factor(rep(x, 500L))))
#-- sort-order-long-distinct-strings
x <- paste0(rep("a", 3000L), collapse = ""); y <- c(paste0(x, "b"), paste0(x, "A"), paste0(x, "a"), paste0(x, " ")); rep(y, 100L)[order(rep(y, 100L))[c(1, 101, 201, 301)]] == y[c(4, 3, 2, 1)]; order(rep(y, 2L)); order(rep(y, 2L), decreasing = TRUE)
#-- order-two-keys-long-strings
s <- paste0(rep("a", 1000L), collapse = ""); x <- paste0(s, (1:1000L * 607L) %% 1009L); order(x, 1000L:1L)[1:10]
#-- factor-long-distinct-levels
a <- paste0(rep("a", 2000L), collapse = ""); x <- rep(paste0(a, 1:20L), 200L); length(factor(x)); nlevels(factor(x))
#-- order-two-keys-shared-prefix-chunks
s <- paste0(rep("a", 1000L), collapse = ""); y <- (1:1000L * 607L) %% 1009L; x <- c(paste0(s, y[1:250]), paste0(s, y[251:500]), paste0(s, y[501:750]), paste0(s, y[751:1000])); order(x, 1000L:1L)[1:10]; order(c(paste0(s, "b"), paste0(s, "B"), paste0("b", s), paste0(s, "á"), s))
#-- order-two-keys-shared-suffix-chunks
s <- paste0(rep("a", 1000L), collapse = ""); y <- (1:1000L * 607L) %% 1009L; x <- c(paste0(y[1:250], s), paste0(y[251:500], s), paste0(y[501:750], s), paste0(y[751:1000], s)); order(x, 1000L:1L)[1:10]
#-- order-two-keys-case-only-variants
s <- paste0(rep("a", 2000L), collapse = ""); x <- rep(paste0(c("aaaa", "Aaaa", "aAaA", "AAAA"), s), 100L); order(x, 400L:1L)[1:10]; order(paste0(c("á", "a", "A", "Á"), s))
