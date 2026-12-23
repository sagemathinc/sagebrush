#-- everyday-1
print(make.names("_x", allow_ = FALSE))
#-- everyday-2
print(make.names(".1a"))
#-- everyday-3
print(make.names(".1a", unique = TRUE))
#-- everyday-4
print(make.names("a b", unique = TRUE))
#-- everyday-5
print(make.names(NA))
#-- everyday-6
print(make.names(NA_character_, allow_ = FALSE))
#-- everyday-7
print(make.names("if", allow_ = FALSE))
#-- everyday-8
print(make.names("NULL", unique = TRUE))
#-- everyday-9
print(make.names("a.b"))
#-- everyday-10
print(make.names("a.b", unique = TRUE))
#-- everyday-11
print(make.names("é", unique = TRUE))
#-- everyday-12
print(make.names("日本"))
#-- everyday-13
print(make.names(c("a","a","a.1")))
#-- everyday-14
print(make.names(c("a.1","a","a"), allow_ = FALSE))
#-- everyday-15
print(make.names(c("","",""), allow_ = FALSE))
#-- everyday-16
print(make.names(c(NA,NA)))
#-- everyday-17
print(make.names(1:3, allow_ = FALSE))
#-- everyday-18
print(make.names(c(1.5,-2), allow_ = FALSE))
#-- everyday-19
print(make.names(character(0), unique = TRUE))
#-- everyday-20
print(make.names(character(0), allow_ = FALSE))
#-- everyday-21
print(make.names(NULL))
#-- everyday-22
print(make.names(NULL, unique = TRUE))
#-- everyday-23
print(make.names("..", unique = TRUE))
#-- everyday-24
print(make.names("-1"))
#-- everyday-25
print(make.names("x ", unique = TRUE))
#-- everyday-26
print(make.names("Inf", unique = TRUE))
#-- everyday-27
print(make.names("Inf", allow_ = FALSE))
#-- everyday-28
print(make.names("NA_integer_"))
#-- everyday-29
print(make.names("T", unique = TRUE))
#-- everyday-30
print(make.names("T", allow_ = FALSE))
#-- everyday-31
print(make.names("1", allow_ = FALSE))
#-- everyday-32
print(make.names("%in%"))
#-- everyday-33
print(make.names("a$b"))
#-- everyday-34
print(make.names("é1", unique = TRUE))
#-- everyday-35
print(make.names("else"))
#-- everyday-36
print(make.names("else", unique = TRUE))
#-- everyday-37
print(make.names("ª", unique = TRUE))
#-- everyday-38
print(make.names("ª", allow_ = FALSE))
#-- everyday-39
print(make.names("α1", allow_ = FALSE))
#-- everyday-40
print(make.names("😀", unique = TRUE))
#-- everyday-41
print(make.names("..x"))
#-- everyday-42
print(make.names("..x", allow_ = FALSE))
#-- everyday-43
print(make.names(matrix(c("a b","c"),1), allow_ = FALSE))
#-- everyday-44
print(make.names(c(p="a b"), unique = TRUE))
#-- everyday-45
print(make.names(c(p="a b"), allow_ = FALSE))
#-- everyday-46
print(make.names(as.Date("2024-01-02"), unique = TRUE))
#-- everyday-47
print(make.names(c("break","break."), unique = TRUE))
#-- everyday-48
tryCatch({ print(make.names("a_b", allow_ = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-49
print(make.names("a_b", allow_ = 0))
#-- everyday-50
tryCatch({ print(make.names()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-51
print(make.names(rep(c("a", "b"), 3), TRUE))
#-- everyday-52
print(file.path(c("a", "b", "c"), c("x", "y")))
#-- everyday-53
print(file.path("a/", "b"))
#-- everyday-54
print(file.path("a"))
#-- everyday-55
print(file.path(NULL))
#-- everyday-56
print(file.path("a", 1.5, TRUE))
#-- everyday-57
tryCatch({ print(file.path("a", "b", fsep = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-58
tryCatch({ print(file.path("a", "b", fsep = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-59
tryCatch({ print(file.path("a", "b", fsep = character(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-60
print(sapply(c("x", "y"), function(s) file.path("d", s)))
#-- everyday-61
print(modifyList(list(a = 1, b = 2), list(b = 3)))
#-- everyday-62
print(modifyList(list(a = 1, b = 2), list(c = 3)))
#-- everyday-63
print(modifyList(list(a = 1, b = 2), list(b = NULL)))
#-- everyday-64
print(modifyList(list(a = 1, b = 2), list(b = NULL), keep.null = TRUE))
#-- everyday-65
print(modifyList(list(a = 1, b = 2), list(c = NULL), keep.null = TRUE))
#-- everyday-66
print(modifyList(list(a = 1, b = 2), list(c = NULL)))
#-- everyday-67
print(modifyList(list(a = list(x = 1, y = 2), b = 2), list(a = list(y = 5, z = 6))))
#-- everyday-68
print(modifyList(list(a = list(x = 1, y = 2)), list(a = 7)))
#-- everyday-69
print(modifyList(list(a = 7), list(a = list(x = 1))))
#-- everyday-70
print(modifyList(list(a = list(x = 1, y = 2)), list(a = list(x = NULL))))
#-- everyday-71
print(modifyList(list(a = list(x = 1, y = 2)), list(a = list(x = NULL)), keep.null = TRUE))
#-- everyday-72
print(modifyList(list(a = list(x = 1)), list(a = list(5))))
#-- everyday-73
print(modifyList(list(a = list(x = list(p = 1, q = 2))), list(a = list(x = list(q = 9)))))
#-- everyday-74
print(modifyList(list(a = 1), list(2)))
#-- everyday-75
print(modifyList(list(a = 1), list(2, b = 3)))
#-- everyday-76
print(modifyList(list(1, 2), list(a = 3)))
#-- everyday-77
print(modifyList(list(1, b = 2), list(b = 3)))
#-- everyday-78
print(modifyList(list(a = 1, a = 2), list(a = 3)))
#-- everyday-79
print(modifyList(list(a = 1), list(a = 2, a = 3)))
#-- everyday-80
print(modifyList(list(), list(a = 1)))
#-- everyday-81
print(modifyList(list(a = 1), list()))
#-- everyday-82
print(modifyList(list(), list()))
#-- everyday-83
tryCatch({ print(modifyList(NULL, list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-84
tryCatch({ print(modifyList(list(a = 1), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-85
tryCatch({ print(modifyList(c(a = 1), list(a = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-86
tryCatch({ print(modifyList(list(a = 1), c(a = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-87
tryCatch({ print(modifyList(1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-88
tryCatch({ print(modifyList(list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-89
tryCatch({ print(modifyList()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-90
tryCatch({ print(modifyList(list(a = 1), list(a = 2), 3, 4)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-91
tryCatch({ print(modifyList(list(a = 1), list(a = NULL), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-92
tryCatch({ print(modifyList(list(a = 1), list(a = NULL), "x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-93
print(modifyList(list(a = 1), list(a = NULL), 1))
#-- everyday-94
print(modifyList(list(a = 1), list(a = NULL), TRUE))
#-- everyday-95
print(modifyList(x = list(a = 1), val = list(a = 2)))
#-- everyday-96
print(modifyList(val = list(a = 2), list(a = 1)))
#-- everyday-97
print(modifyList(list(a = 1:3), list(a = 4:5)))
#-- everyday-98
print(modifyList(list(ab = 1), list(a = 2)))
#-- everyday-99
print(modifyList(data.frame(a = 1:2, b = 3:4), list(b = 5:6)))
#-- everyday-100
print(modifyList(data.frame(a = 1:2, b = 3:4), list(b = NULL)))
#-- everyday-101
print(modifyList(data.frame(a = 1:2), list(c = c("u", "v"))))
#-- everyday-102
print(modifyList(list(a = list(p = 1)), list(a = data.frame(p = 3:4))))
#-- everyday-103
print(names(modifyList(list(a = 1, b = 2, c = 3), list(b = NULL, d = 4, a = 5))))
#-- everyday-104
print(modifyList(list(a = 1, `NA` = 2), list(`NA` = 3)))
#-- everyday-105
v <- list(1, 2); names(v) <- c("a", ""); print(modifyList(v, v))
#-- everyday-106
print(modifyList(list(a = 1, b = 2), list(b = list())))
#-- everyday-107
print(modifyList(list(a = list()), list(a = list(x = 1))))
#-- everyday-108
print(modifyList(list(a = list(x = 1)), list(a = list())))
#-- everyday-109
print(modifyList(list(a = sum), list(a = 2)))
#-- everyday-110
v <- list(a = 1); w <- modifyList(v, list(a = 2)); print(v); print(w)
#-- everyday-111
print(modifyList(list(a = NULL, b = 1), list(b = 2)))
#-- everyday-112
print(modifyList(list(a = NULL), list(a = 3)))
#-- everyday-113
print(modifyList(list(a = NULL), list(a = NULL)))
#-- everyday-114
print(modifyList(list(a = NULL), list(a = NULL), keep.null = TRUE))
#-- everyday-115
str(modifyList(list(a = 1, b = list(c = 2, d = 3)), list(b = list(d = 4, e = 5), f = "x")))
#-- everyday-116
tryCatch({ print(make.names("x", unique = NA, allow_ = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-117
print(make.names(c("a_b", "a.b"), TRUE, FALSE)); print(make.names(c("._1", "_1", "__", "_"), allow_ = FALSE)); print(make.names(c("._1", "_1", "__", "_"))); print(make.names(c("if_", "if"), allow_ = FALSE))
#-- everyday-118
print(make.names(c(1e5, 100000, 1e-5, 0.1 + 0.2, NA, Inf, NaN))); print(make.names(c(1i, NA)))
#-- everyday-119
print(modifyList(list(a = 1, a = 2, a = 3), list(a = NULL))); print(modifyList(list(a = 1, a = 2), list(a = NULL, a = NULL)))
#-- everyday-120
print(modifyList(list(a = 1, b = list(k = 1)), list(b = list(k = NULL, j = NULL)))); print(modifyList(list(a = 1), list(b = list(k = NULL)))); print(modifyList(list(a = 1), list(b = list(k = NULL)), keep.null = TRUE))
#-- everyday-121
print(modifyList(list(a = list(1, 2)), list(a = list(3)))); print(modifyList(list(a = list(1, p = 2)), list(a = list(p = 3, q = 4))))
#-- everyday-122
tryCatch({ print(modifyList(list(a = 1), list(b = 2), keep.null = NA)); print(modifyList(list(a = 1), list(b = 2), keep.null = "x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-123
print(make.names(c("·"), unique = TRUE, allow_ = FALSE))
#-- everyday-124
print(make.names(c("", "", "if", "Ж", " 0next€", " 1", "1", "", "..→"), unique = TRUE))
#-- everyday-125
print(make.names(c("", ".", "A_", "", "²·ß", "_😀", "+😀\t", "...", "+\tifα")))
#-- everyday-126
print(make.names(c("_", "ßa9", "", "0\t", "+ ²²", "NA"), allow_ = FALSE))
#-- everyday-127
print(make.names(c("AßTRUE", "日nextfunction", "..", "NA½ñb", "·", "..")))
#-- everyday-128
print(make.names(c("NAz.11", "%", "", "-α..NA", "Z+.1_", "NA", " ", " -ª", " "), unique = TRUE, allow_ = FALSE))
#-- everyday-129
print(make.names(c("-..\t\t", "z -", "function·", "ß²", "%", "b", "", "0ifé..", "1"), allow_ = FALSE))
#-- everyday-130
print(make.names(c("_if·", "ß", "\t"), unique = TRUE))
#-- everyday-131
print(make.names(c("%z", ".", ".__", "½😀.next", "TRUE", " "), unique = TRUE, allow_ = FALSE))
#-- everyday-132
print(make.names(c("日... ", "", ""), unique = TRUE, allow_ = FALSE))
#-- everyday-133
print(make.names(c("zz", "...9_", "α", " 😀Aé", "function", "_", "α", "😀if", "é€")))
#-- everyday-134
print(make.names(c("$.1", "→function", "..._·ª", "", "", "NA")))
#-- everyday-135
print(make.names(c("z9", "0", "", "if ²½", " ßa", "")))
#-- everyday-136
print(make.names(c(".1·")))
#-- everyday-137
print(make.names(c("TRUE", "ñ", "..")))
#-- everyday-138
print(make.names(c("%", "next", "·", "\t1zα", "a", ""), unique = TRUE))
#-- everyday-139
print(make.names(c("", "-", "-")))
#-- everyday-140
print(make.names(c("NA", "Z", "ß", "", "", "", "TRUE", " ", "NA\tzé"), unique = TRUE, allow_ = FALSE))
#-- everyday-141
print(make.names(c("ª😀²", "·", "1next-", "½日", "é", "Ж")))
#-- everyday-142
print(make.names(c("next", "function+", "_-1")))
#-- everyday-143
print(make.names(c("next")))
#-- everyday-144
print(make.names(c("α+", ".", "Ж.·", "....", "-→··", "0"), unique = TRUE))
#-- everyday-145
print(make.names(c("²+ñ", "", "_²", "...+é→", "", "_Z", "ß...α", "", "1"), unique = TRUE, allow_ = FALSE))
#-- everyday-146
print(make.names(c("Ж", "", "functiona1", "function-..", "", "ßß_ ", "日", "$", "αa"), unique = TRUE))
#-- everyday-147
print(make.names(c("0", "", "AA-", "...½NAЖ", ".1_bfunction", "€", "", "zЖ", "αЖñNA"), unique = TRUE))
#-- everyday-148
print(make.names(c(".1ª9²", "²b.α", "a"), unique = TRUE))
#-- everyday-149
print(make.names(c("éaZ", "", "", "a", "$", "_", "NA", "", ""), unique = TRUE))
#-- everyday-150
print(make.names(c(""), unique = TRUE, allow_ = FALSE))
#-- everyday-151
print(make.names(c("α ", " ", "b function", "·TRUEª", "ñ😀", "+", "", "NA", "."), unique = TRUE))
#-- everyday-152
print(make.names(c("", "€", "z..", "", "NA", " →€"), unique = TRUE))
#-- everyday-153
print(make.names(c("+", "日A→9", "z-Ж", "→", "", "a²function日")))
#-- everyday-154
print(make.names(c("α..ñ", "functiona", " ", "", "ЖZ", "²Ж"), unique = TRUE))
#-- everyday-155
print(make.names(c("", "NA$", "€", " ½", "ß", "-A", "ß→ß0", "__-ª", "..z_Z"), unique = TRUE))
#-- everyday-156
print(make.names(c("next", "Ж", "9.1"), allow_ = FALSE))
#-- everyday-157
print(make.names(c("ñ", "0ª", "", "1", "Z", "", "_..ñZ", "_", "TRUEA²²"), unique = TRUE, allow_ = FALSE))
#-- everyday-158
print(make.names(c("ßßZß", "function", "function"), unique = TRUE))
#-- everyday-159
print(make.names(c("nextñZé", "ñ€if\t", "1α...", " →$ ", "ZA", "+."), unique = TRUE, allow_ = FALSE))
#-- everyday-160
print(make.names(c("αz→.1"), unique = TRUE, allow_ = FALSE))
#-- everyday-161
print(make.names(c("z", "", "ª\t", "a", "function", "%"), unique = TRUE, allow_ = FALSE))
#-- everyday-162
print(make.names(c("", "_9", "z.1", "", "z", " ", "Z", "%if→-", ""), unique = TRUE))
#-- everyday-163
print(make.names(c("éЖz$")))
#-- everyday-164
print(make.names(c(".", "A→NA", "a..", "", "", "ßß..9"), allow_ = FALSE))
#-- everyday-165
print(make.names(c(""), unique = TRUE))
#-- everyday-166
print(make.names(c("1", ".1Zß", ""), unique = TRUE, allow_ = FALSE))
#-- everyday-167
print(make.names(c("", "€Z", " 90NA", "0next$next", "", "→", "½日\t", "....\tfunction", ""), unique = TRUE))
#-- everyday-168
print(make.names(c("", "ª·", "next", "é", "$", "A"), unique = TRUE))
#-- everyday-169
print(modifyList(list(a = NULL), list(d = TRUE)))
#-- everyday-170
print(modifyList(list(d = c(x = 1), a = 1), list(1, a = NULL), keep.null = TRUE))
#-- everyday-171
print(modifyList(list(c = list(), c = NULL, a = 2:3, b = NULL), list()))
#-- everyday-172
print(modifyList(list(c = TRUE, c = NULL), list(c(x = 1), a = 2:3, a = 2:3, d = c(x = 1)), keep.null = TRUE))
#-- everyday-173
print(modifyList(list(c = c(x = 1)), list(c = 2:3), keep.null = TRUE))
#-- everyday-174
print(modifyList(list(2:3, "s", b = list(c = NULL, a = list(c = NULL, b = c(x = 1), list(a = 2:3), list()), a = NULL), c = list(d = NULL, a = NULL, list(c = NULL), d = list(2:3, b = NULL, a = list(), c = list()))), list(d = TRUE, d = 2:3)))
#-- everyday-175
print(modifyList(list(), list(list(a = list(a = 1, b = NULL, c = NULL), a = list(c = NULL, c(x = 1), d = 2:3, b = TRUE), d = 1, a = TRUE))))
#-- everyday-176
print(modifyList(list(), list(), keep.null = TRUE))
#-- everyday-177
print(modifyList(list(), list(a = NULL)))
#-- everyday-178
print(modifyList(list(b = TRUE, b = NULL), list(a = 1, b = list(list(a = 2:3, b = NULL, c = "s"), a = list(b = NULL, d = TRUE, 2:3), a = NULL)), keep.null = TRUE))
#-- everyday-179
print(modifyList(list(b = TRUE), list(c = list(), b = list(b = NULL, a = list(a = list(a = "s"), d = TRUE), list("s", b = TRUE, a = list(d = 1, d = c(x = 1))), a = NULL), c(x = 1)), keep.null = TRUE))
#-- everyday-180
print(modifyList(list(b = list(d = list(b = "s", c = NULL))), list(d = 1)))
#-- everyday-181
print(modifyList(list(a = c(x = 1), list(a = "s", a = list(a = "s", a = NULL, b = "s"))), list(c = NULL, list(), b = NULL)))
#-- everyday-182
print(modifyList(list(a = list(), "s", a = "s", "s"), list(a = list(list(c = 1), d = "s", list(a = list(b = c(x = 1), NULL, a = c(x = 1)), b = TRUE, c = list(c = c(x = 1), b = 2:3, d = 2:3, c = "s")))), keep.null = TRUE))
#-- everyday-183
print(modifyList(list(d = NULL), list(2:3)))
#-- everyday-184
print(modifyList(list(a = TRUE, d = c(x = 1)), list(a = 1, NULL, d = TRUE, a = 1)))
#-- everyday-185
print(modifyList(list(a = list(c = 1, a = list(b = c(x = 1), d = 1, b = "s"))), list(b = list(c = TRUE))))
#-- everyday-186
print(modifyList(list(), list(a = NULL, TRUE, list(a = list(), a = list(), a = 1, b = "s")), keep.null = TRUE))
#-- everyday-187
print(modifyList(list(d = NULL, c = list(), a = NULL, b = "s"), list()))
#-- everyday-188
print(modifyList(list(b = list(a = NULL, d = 1), c = 2:3), list(a = TRUE)))
#-- everyday-189
print(modifyList(list(list(a = list(), b = NULL, a = NULL, c = TRUE)), list(2:3, c = c(x = 1))))
#-- everyday-190
print(modifyList(list(1, d = NULL), list()))
#-- everyday-191
print(modifyList(list(a = list(a = NULL, a = NULL, NULL, b = 2:3), a = NULL), list()))
#-- everyday-192
print(modifyList(list(), list(d = list(a = "s", 1, d = NULL, a = list(list(a = 1))), c = list("s", b = 2:3, c = list())), keep.null = TRUE))
#-- everyday-193
print(modifyList(list(d = c(x = 1), a = "s", c = NULL), list(d = 1, list(NULL, a = 2:3, a = 2:3), a = 2:3, b = 2:3)))
#-- everyday-194
print(modifyList(list(b = 1, d = list(a = 1, c = list(a = list(c = 2:3), a = 1, a = 2:3), c = 2:3, d = "s")), list(c = c(x = 1), "s")))
#-- everyday-195
print(modifyList(list("s", c = NULL, NULL), list(a = list(), b = c(x = 1))))
#-- everyday-196
print(modifyList(list(a = 2:3, b = "s", a = list()), list(a = 2:3, 2:3, a = "s")))
#-- everyday-197
print(modifyList(list(a = c(x = 1)), list(NULL, b = 2:3, d = TRUE)))
#-- everyday-198
print(modifyList(list(d = NULL), list(), keep.null = TRUE))
#-- everyday-199
print(modifyList(list(), list(NULL, a = TRUE)))
#-- everyday-200
print(modifyList(list(a = 1), list(c = list(b = 2:3, d = NULL, b = c(x = 1), "s"), a = 2:3)))
#-- everyday-201
print(modifyList(list(d = c(x = 1)), list(c = list(a = list(a = TRUE))), keep.null = TRUE))
#-- everyday-202
print(modifyList(list(c = "s", 1), list(c = NULL)))
#-- everyday-203
print(modifyList(list(d = NULL, c = NULL, a = 2:3), list(d = 1), keep.null = TRUE))
#-- everyday-204
print(modifyList(list(a = TRUE, NULL, c = TRUE, b = list(c = list(a = list(a = c(x = 1), b = NULL), d = list(a = 1, a = 2:3), a = NULL), d = list(d = "s", d = NULL, b = 1, a = list("s", d = 1)), b = NULL, b = "s")), list(a = list(a = c(x = 1), c = 2:3, NULL, a = 2:3), b = 2:3)))
#-- everyday-205
print(modifyList(list(a = NULL, c = c(x = 1)), list(d = 1, d = NULL, a = 1)))
#-- everyday-206
print(modifyList(list(c = list(a = "s"), d = 2:3), list(list(d = 1, NULL))))
#-- everyday-207
print(modifyList(list(a = TRUE), list()))
#-- everyday-208
print(modifyList(list(c = list(), d = NULL, a = list()), list(c = NULL)))
#-- everyday-209
print(modifyList(list(list(list(a = NULL, a = 1, a = NULL), b = 2:3, list(c = NULL, a = list(c = NULL, b = "s", NULL, a = c(x = 1)), d = 1, a = 1)), a = NULL), list(c = 1, NULL, b = TRUE, a = 2:3), keep.null = TRUE))
#-- everyday-210
print(modifyList(list(list(list()), NULL, NULL, c = 1), list(c = NULL, NULL, b = NULL, a = TRUE)))
#-- everyday-211
print(modifyList(list(b = c(x = 1), c = c(x = 1), a = NULL), list(b = list(a = TRUE), a = list(c = c(x = 1))), keep.null = TRUE))
#-- everyday-212
tryCatch({ print(file.path(as.Date(0), 0.1, fsep = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-213
print(file.path("a/", "a/", 0.1, 1:3))
#-- everyday-214
print(file.path(NA))
#-- everyday-215
print(file.path(NULL, TRUE, NA))
#-- everyday-216
print(file.path("", factor(c("u","v")), c("a","b"), NA))
#-- everyday-217
print(file.path(as.Date(0), c(x="p"), 0.1, c("a","b")))
#-- everyday-218
print(file.path(1e5, NA))
#-- everyday-219
print(file.path())
#-- everyday-220
print(file.path(factor(c("u","v")), NULL, ""))
#-- everyday-221
print(file.path(1e5, as.Date(0), TRUE, character(0)))
#-- everyday-222
tryCatch({ print(file.path(c(x="p"), factor(c("u","v")), character(0), fsep = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-223
print(file.path(1e5, 1:3, NULL))
#-- everyday-224
tryCatch({ print(file.path("a", factor(c("u","v")), fsep = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-225
print(file.path("", factor(c("u","v"))))
#-- everyday-226
print(file.path(NULL, "", 0.1))
#-- everyday-227
print(file.path(NA, c("a","b")))
#-- everyday-228
print(file.path(c(x="p"), NA))
#-- everyday-229
print(file.path(fsep = c("+","x")))
#-- everyday-230
print(file.path(0.1, factor(c("u","v")), 0.1))
#-- everyday-231
tryCatch({ print(modifyList(stop("x"), stop("v"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-232
tryCatch({ print(modifyList(1, stop("v"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-233
tryCatch({ print(modifyList(list(), stop("v"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-234
tryCatch({ print(modifyList(list(), 1, stop("k"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-235
tryCatch({ print(modifyList(list(), list(), stop("k"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-236
tryCatch({ print(modifyList(list(), list(1), stop("k"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-237
tryCatch({ print(modifyList(list(), list(a = 1), stop("k"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-238
tryCatch({ print(modifyList(list(a = 1), list(a = NULL), stop("k"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-239
print(modifyList(list(a = 1), list(b = 1), { cat("k "); TRUE }))
#-- everyday-240
print(modifyList(val = { cat("v "); list(b = 1) }, x = { cat("x "); list(a = 1) }))
#-- everyday-241
tryCatch({ print(modifyList(list(a = list(b = 1)), list(a = list(b = 2)), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-242
tryCatch({ print(modifyList(list(a = list(b = 1)), list(a = list()), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-243
tryCatch({ print(modifyList(list(a = 1), list(a = 1), c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-244
tryCatch({ print(modifyList(list(), list(), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-245
tryCatch({ print(modifyList(list(), list(1), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-246
tryCatch({ print(make.names(stop("n"), stop("u"), stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-247
tryCatch({ print(make.names("a", stop("u"), stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-248
tryCatch({ print(make.names("a", stop("u"), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-249
tryCatch({ print(make.names("a", NA, NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-250
tryCatch({ print(make.names("a", NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-251
print(make.names({ cat("n "); "a" }, { cat("u "); TRUE }, { cat("a "); TRUE }))
#-- everyday-252
tryCatch({ print(make.names("a", "x")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-253
print(make.names("a", "TRUE"))
#-- everyday-254
tryCatch({ print(make.names("a", NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-255
print(make.names("a", 2, 1))
#-- everyday-256
tryCatch({ print(make.names("a", c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-257
print(make.names("a", allow_ = c(FALSE, TRUE)))
#-- everyday-258
print(make.names("a_b", allow_ = c(FALSE, TRUE)))
#-- everyday-259
tryCatch({ print(make.names("a_b", allow_ = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-260
print(make.names("a_b", allow_ = "FALSE"))
#-- everyday-261
tryCatch({ print(make.names("a_b", allow_ = character(0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-262
tryCatch({ print(make.names(NULL, NA, NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-263
tryCatch({ print(make.names(NULL, NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-264
tryCatch({ print(file.path(stop("a"), stop("b"), fsep = stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-265
print(file.path({ cat("a "); "a" }, { cat("b "); "b" }, fsep = { cat("s "); "/" }))
#-- everyday-266
print(file.path(fsep = { cat("s "); "/" }, { cat("a "); "a" }, { cat("b "); "b" }))
#-- everyday-267
tryCatch({ print(file.path(fsep = stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-268
print(file.path(fsep = NA))
#-- everyday-269
tryCatch({ print(file.path(character(0), fsep = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-270
tryCatch({ print(modifyList(sum, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- everyday-271
make.names(c(NA, "NA.", NA), unique = TRUE)
#-- everyday-272
make.names(c(NA, "NA."), unique = TRUE); make.names(c(NA, NA), unique = TRUE); make.names(c("NA", "NA.", NA), TRUE)
#-- everyday-273
make.names(c(NA, "NA", "NA."), TRUE); make.names(factor(c(NA, "NA.")), TRUE); make.names(c(NA, 1), TRUE)
#-- everyday-274
make.names(c("NA..1", NA, NA, "NA."), TRUE)
