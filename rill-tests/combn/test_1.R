#-- combn-1
v <- combn(4, 2); print(v)
#-- combn-2
v <- combn(5, 3); print(v)
#-- combn-3
v <- combn(letters[1:4], 2); print(v)
#-- combn-4
v <- combn(c(x = 1, y = 2, z = 3), 2); print(v)
#-- combn-5
v <- combn(4, 4); print(v)
#-- combn-6
v <- combn(4, 1); print(v)
#-- combn-7
v <- combn(4, 0); print(v)
#-- combn-8
tryCatch({ v <- combn(4, 5); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-9
v <- combn(0, 0); print(v)
#-- combn-10
v <- combn(1, 1); print(v)
#-- combn-11
v <- combn(1, 0); print(v)
#-- combn-12
v <- combn(c(5), 2); print(v)
#-- combn-13
tryCatch({ v <- combn(5.7, 2); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-14
v <- combn(5, 2.7); print(v)
#-- combn-15
tryCatch({ v <- combn(5, -1); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-16
tryCatch({ v <- combn(-3, 2); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-17
v <- combn(c(-3, 2), 2); print(v)
#-- combn-18
v <- combn(NA, 1); print(v)
#-- combn-19
tryCatch({ v <- combn(5, NA); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-20
tryCatch({ v <- combn(NULL, 1); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-21
tryCatch({ v <- combn(NULL, 0); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-22
v <- combn("a", 1); print(v)
#-- combn-23
tryCatch({ v <- combn("a", 2); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-24
v <- combn(c(TRUE, FALSE, NA), 2); print(v)
#-- combn-25
v <- combn(TRUE, 1); print(v)
#-- combn-26
v <- combn(4, 2, sum); print(v)
#-- combn-27
v <- combn(4, 2, FUN = sum); print(v)
#-- combn-28
v <- combn(4, 2, FUN = range); print(v)
#-- combn-29
v <- combn(4, 2, FUN = function(x) x * 2); print(v)
#-- combn-30
v <- combn(4, 2, FUN = function(x) paste(x, collapse = "-")); print(v)
#-- combn-31
v <- combn(4, 2, FUN = function(x) c(a = x[1], b = x[2])); print(v)
#-- combn-32
tryCatch({ v <- combn(4, 2, FUN = function(x) if (x[1] == 1) 1 else x); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-33
tryCatch({ v <- combn(4, 2, FUN = function(x) NULL); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-34
v <- combn(4, 2, simplify = FALSE); print(v)
#-- combn-35
v <- combn(4, 2, sum, simplify = FALSE); print(v)
#-- combn-36
v <- combn(4, 2, sum, FALSE); print(v)
#-- combn-37
v <- combn(letters[1:3], 2, paste, collapse = ""); print(v)
#-- combn-38
v <- combn(letters[1:3], 2, FUN = paste, collapse = "+"); print(v)
#-- combn-39
v <- combn(4, 2, FUN = function(x) matrix(x, 1)); print(v)
#-- combn-40
v <- combn(4, 3, FUN = function(x) outer(x, x)); print(v)
#-- combn-41
v <- combn(4, 4, FUN = sum); print(v)
#-- combn-42
v <- combn(4, 4, FUN = function(x) x); print(v)
#-- combn-43
v <- combn(4, 1, FUN = function(x) x); print(v)
#-- combn-44
v <- combn(3, 3, simplify = FALSE); print(v)
#-- combn-45
v <- combn(factor(c("u", "v", "w")), 2); print(v)
#-- combn-46
v <- combn(as.Date(c("2024-01-01", "2024-01-05", "2024-02-01")), 2); print(v)
#-- combn-47
v <- combn(as.Date(c("2024-01-01", "2024-01-05", "2024-02-01")), 2, diff); print(v)
#-- combn-48
v <- combn(list(1, "a", TRUE), 2, simplify = FALSE); print(v)
#-- combn-49
v <- combn(1:3, 2, c); print(v)
#-- combn-50
v <- combn(c(1.5, 2.5, 3.5), 2); print(v)
#-- combn-51
v <- combn(c(1i, 2i, 3i), 2); print(v)
#-- combn-52
tryCatch({ v <- combn(4, c(2, 3)); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-53
v <- combn(4, 2, NULL); print(v)
#-- combn-54
tryCatch({ v <- combn(4, 2, "sum"); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-55
tryCatch({ v <- combn(4, 2, "nosuch"); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-56
tryCatch({ v <- combn(4, 2, simplify = NA); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-57
tryCatch({ v <- combn(4, "2"); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-58
tryCatch({ v <- combn("4", 2); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-59
tryCatch({ v <- combn(); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-60
tryCatch({ v <- combn(4); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-61
tryCatch({ v <- combn(4, 2, function(x) stop("boom")); print(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-62
v <- combn(matrix(1:4, 2), 2); print(v)
#-- combn-63
v <- combn(3, 2, FUN = function(x) c(TRUE, NA)); print(v)
#-- combn-64
v <- combn(3, 2, FUN = function(x) if (x[2] == 3) "a" else 1); print(v)
#-- combn-65
v <- typeof(combn(4, 2)); print(v)
#-- combn-66
v <- typeof(combn(c(1, 2, 3), 2)); print(v)
#-- combn-67
v <- typeof(combn(3, 2, sum)); print(v)
#-- combn-68
v <- attributes(combn(c(x = 1, y = 2, z = 3), 2)); print(v)
#-- combn-69
v <- attributes(combn(4, 4)); print(v)
#-- combn-70
v <- dim(combn(4, 1, FUN = function(x) x)); print(v)
#-- combn-71
v <- dim(combn(20, 10)); print(v)
#-- combn-72
v <- ncol(combn(10, 3)); print(v)
#-- combn-73
v <- sum(combn(12, 5)); print(v)
#-- combn-74
v <- apply(combn(4, 2), 2, sum); print(v)
#-- combn-75
v <- combn(x = 4, m = 2); print(v)
#-- combn-76
v <- combn(m = 2, 4); print(v)
#-- combn-77
v <- combn(1:4, 2)[, 3]; print(v)
#-- combn-78
v <- combn(3, 2, FUN = invisible); print(v)
#-- combn-79
v <- combn(3, 2, FUN = function(x, k) x + k, k = 10); print(v)
#-- combn-80
v <- combn(3, 2, function(x, k) x + k, TRUE, 10); print(v)
#-- combn-81
v <- combn(2:3, 2, tabulate, nbins = 3); print(v)
#-- combn-82
v <- combn(6, 2, FUN = prod); print(v)
#-- combn-83
v <- combn(3, 2, mean); print(v)
#-- combn-84
v <- combn(3L, 2L, FUN = max); print(v)
#-- combn-85
print(attributes(combn(4, 0))); print(typeof(combn(4, 0)))
#-- combn-86
print(attributes(combn(letters[1:3], 0))); print(typeof(combn(letters[1:3], 0)))
#-- combn-87
print(combn(4, 0, FUN = length))
#-- combn-88
print(combn(4, 0, simplify = FALSE))
#-- combn-89
print(combn(c(x = 1, y = 2, z = 3), 2, FUN = names))
#-- combn-90
print(combn(c(x = 1, y = 2, z = 3), 2, simplify = FALSE))
#-- combn-91
print(combn(factor(c("u", "v", "w")), 1))
#-- combn-92
print(attributes(combn(factor(c("u", "v", "w")), 2)))
#-- combn-93
tryCatch({ print(combn(5, -0.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-94
print(combn(5, 0.5))
#-- combn-95
print(combn(factor("u"), 1))
#-- combn-96
print(combn(3, 2, FUN = as.Date))
#-- combn-97
print(combn(3, 2, FUN = function(x) if (x[1] == 1) x else 9))
#-- combn-98
tryCatch({ print(combn(3, 2, FUN = function(x) if (x[1] == 1) 9 else x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-99
tryCatch({ print(combn(3, 2, FUN = function(x) if (x[2] == 3) NULL else x)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-100
print(combn(3, 2, FUN = function(x) numeric(0)))
#-- combn-101
print(combn(3, 1, FUN = function(x) numeric(0)))
#-- combn-102
print(combn(3, 2, FUN = function(x) if (x[2] == 3) TRUE else 1L));
#-- combn-103
print(typeof(combn(3, 2, FUN = function(x) if (x[2] == 3) 1.5 else TRUE)))
#-- combn-104
print(combn(3, 2, FUN = function(x) if (x[1] == 1) "z" else 2.5))
#-- combn-105
print(combn(3, 2, FUN = function(x) if (x[1] == 1) 0.1 else "z"))
#-- combn-106
print(combn(3, 2, FUN = function(x) if (x[1] == 1) TRUE else "z"))
#-- combn-107
print(combn(3, 2, FUN = function(x) array(x, 2)))
#-- combn-108
print(combn(1e0, 1)); print(typeof(combn(3, 1))); print(typeof(combn(3L, 1)))
#-- combn-109
tryCatch({ print(combn(NaN, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-110
tryCatch({ print(combn(3, Inf)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-111
print(combn(3, 2L, simplify = 1))
#-- combn-112
tryCatch({ print(combn(3, 2, simplify = "a")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-113
print(combn(as.Date(c("2024-01-01", "2024-01-05")), 1, FUN = format))
#-- combn-114
tryCatch({ print(combn(3, TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-115
print(combn(4, 0, FUN = function(v) v))
#-- combn-116
print(combn(4, 1, FUN = function(v) rev(v)))
#-- combn-117
print(combn(4, 2, FUN = function(v, k) paste(v, k), k = 'q'))
#-- combn-118
print(combn(4, 2, FUN = sum, simplify = FALSE))
#-- combn-119
print(combn(5L, 2, FUN = function(v) if (is.na(v[1])) 'na' else 1L))
#-- combn-120
print(combn(5L, 2, FUN = function(v) matrix(1:4, 2)))
#-- combn-121
print(combn(letters[1:4], 1, FUN = max))
#-- combn-122
print(combn(letters[1:4], 0, FUN = paste))
#-- combn-123
print(combn(letters[1:4], 2, FUN = function(v) matrix(1:4, 2), simplify = FALSE))
#-- combn-124
print(combn(letters[1:4], 2, FUN = function(v) rev(v), simplify = FALSE))
#-- combn-125
print(combn(c(x = 1, y = 2, z = 3), 1, FUN = mean, simplify = FALSE))
#-- combn-126
print(combn(c(x = 1, y = 2, z = 3), 0, FUN = class))
#-- combn-127
print(combn(c(TRUE, NA, FALSE), 3, FUN = function(v) if (length(v) > 1 && !is.na(v[1]) && v[1] == 1) TRUE else 2.5))
#-- combn-128
print(combn(c(1.5, 2.5, 3.5, NA), 2, FUN = function(v) c(p = 1, q = 2)))
#-- combn-129
print(combn(c(1.5, 2.5, 3.5, NA), 0, FUN = class))
#-- combn-130
print(combn(c(1.5, 2.5, 3.5, NA), 0, FUN = function(v) v))
#-- combn-131
print(combn(c(1.5, 2.5, 3.5, NA), 0, FUN = mean))
#-- combn-132
print(combn(factor(c("u","v","u")), 0))
#-- combn-133
print(combn(as.Date(c("2024-01-01","2024-03-05","2025-01-01")), 0, FUN = mean))
#-- combn-134
print(combn(as.Date(c("2024-01-01","2024-03-05","2025-01-01")), 2, FUN = max))
#-- combn-135
tryCatch({ print(combn(c(2i, 1), 2, FUN = max)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-136
print(combn(c(2i, 1), 2, FUN = function(v) if (length(v) > 1 && !is.na(v[1]) && v[1] == 1) TRUE else 2.5))
#-- combn-137
print(combn(c(2i, 1), 2, FUN = function(v) matrix(1:4, 2)))
#-- combn-138
print(combn(c(2i, 1), 2, FUN = class))
#-- combn-139
print(combn(c(2i, 1), 0, FUN = function(v) v, simplify = FALSE))
#-- combn-140
print(combn(c(2i, 1), 0, FUN = mean, simplify = FALSE))
#-- combn-141
print(combn(6:3, 3, FUN = paste))
#-- combn-142
print(combn(6:3, 0, FUN = function(v) c(p = 1, q = 2), simplify = FALSE))
#-- combn-143
print(combn(6:3, 2, FUN = range))
#-- combn-144
print(combn(6:3, 1, FUN = max))
#-- combn-145
print(combn(6:3, 2, FUN = function(v, k) paste(v, k), k = 'q'))
#-- combn-146
print(combn(6:3, 2, FUN = class))
#-- combn-147
tryCatch({ print(combn(1, 2, FUN = function(v, k) paste(v, k), k = 'q')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-148
tryCatch({ print(combn(1, 3, FUN = function(v) if (length(v) > 1 && !is.na(v[1]) && v[1] == 1) TRUE else 2.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-149
tryCatch({ print(combn(1, 2, FUN = function(v) if (is.na(v[1])) 'na' else 1L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-150
tryCatch({ print(combn(0, 2, FUN = function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-151
print(combn(0, 1, FUN = function(v) matrix(1:4, 2), simplify = FALSE))
#-- combn-152
tryCatch({ print(combn(0, 2, FUN = mean)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-153
print(combn(list(1, 'a', 2:3), 1, FUN = function(v) matrix(1:4, 2)))
#-- combn-154
f <- function(n) combn(n, 2, function(v) v[1] * n); f(4)
#-- combn-155
ncol(combn(20, 3))
#-- combn-156
t(combn(4, 2))
#-- combn-157
apply(combn(4, 2), 2, sum)
#-- combn-158
combn(letters[1:3], 2)[1, ]
#-- combn-159
tryCatch({ combn(4, 2, simplify = c(TRUE, FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-160
tryCatch({ print(combn(stop("x"), stop("m"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-161
tryCatch({ print(combn(x = stop("x"), m = "a")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-162
tryCatch({ print(combn(x = stop("x"), m = -1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-163
tryCatch({ print(combn(stop("x"), 2, stop("f"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-164
tryCatch({ print(combn(4, 5, stop("f"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-165
tryCatch({ print(combn(4, 2, stop("f"), stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-166
tryCatch({ print(combn(4, 2, 3, stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-167
tryCatch({ print(combn(4, 2, NULL, stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-168
print(combn(4, 2, NULL, TRUE, stop("d")))
#-- combn-169
tryCatch({ print(combn(4, 2, sum, TRUE, stop("d"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-170
print(combn({ cat("x "); 4 }, { cat("m "); 2 }, { cat("f "); sum }, { cat("s "); TRUE }))
#-- combn-171
print(combn({ cat("x "); 4 }, { cat("m "); 2 }, { cat("f "); sum }, { cat("s "); FALSE }, { cat("d "); 1 }))
#-- combn-172
tryCatch({ print(combn(4, -1, stop("f"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-173
tryCatch({ print(combn(4, c(1, 2), stop("f"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-174
tryCatch({ print(combn(4, 2, function(v) stop("in"), stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-175
tryCatch({ print(combn(4, 5, sum, stop("s"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-176
tryCatch({ print(combn(4, 2, simplify = NA, FUN = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-177
tryCatch({ print(combn(4, 5, FUN = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-178
tryCatch({ print(combn(4, 2, sum, NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-179
tryCatch({ print(combn(4, 2, function(v) { cat("call "); 1 }, NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-180
tryCatch({ print(combn(NULL, 0, stop("f"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-181
tryCatch({ print(combn("a", "b")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-182
tryCatch({ print(combn(NaN, "b")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-183
tryCatch({ print(combn(NaN, -1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-184
tryCatch({ print(combn(NaN, 1, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-185
suppressWarnings(tryCatch(combn(60, 30), error = function(e) cat(conditionMessage(e), "\n")))
#-- combn-186
suppressWarnings(tryCatch(combn(1200, 600), error = function(e) cat(conditionMessage(e), "\n")))
#-- combn-187
suppressWarnings(tryCatch(combn(20000, 10000), error = function(e) cat(conditionMessage(e), "\n")))
#-- combn-188
tryCatch(combn(1200, 600, FUN = stop("f")), error = function(e) cat(conditionMessage(e), "\n"))
#-- combn-189
suppressWarnings(tryCatch(combn(65537, 2), error = function(e) cat(conditionMessage(e), "\n")))
#-- combn-190
ncol(combn(2000, 1999)); ncol(combn(5, 5)); ncol(combn(1000, 0)); ncol(combn(100, 2))
