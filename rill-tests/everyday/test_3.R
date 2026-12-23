#-- none-1
tryCatch({ str(modifyList(list(b = TRUE, b = 1L), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-2
tryCatch({ str(modifyList(list(a = 1L, a = 'u'), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-3
tryCatch({ str(modifyList(list(d = 1L, b = 1L, a = TRUE), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-4
tryCatch({ str(modifyList(list(b = NULL), list(), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-5
tryCatch({ str(modifyList(list(), list(a = 2.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-6
tryCatch({ str(modifyList(list(b = NULL, a = NULL, c = NULL), list(b = 2.5, a = TRUE, c = 'u', a = 'u', a = 1L, a = TRUE), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-7
tryCatch({ str(modifyList(list(a = TRUE, 2.5, d = NULL, d = 2.5, c = 'u'), list(b = TRUE, a = NULL, a = NULL, c = NULL, c = 'u', a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-8
tryCatch({ str(modifyList(list(c = 'u', d = TRUE, a = 1L, NULL, a = 2.5, c = 2.5), list(d = NULL, a = 'u', c = NULL, b = 'u'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-9
tryCatch({ str(modifyList(list(b = 2.5, b = NULL, b = TRUE, c = TRUE, b = 2.5), list(), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-10
tryCatch({ str(modifyList(list(b = NULL, a = TRUE), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-11
tryCatch({ str(modifyList(list(c = 'u', b = 'u', d = TRUE, TRUE, a = 'u', d = TRUE), list(c = 2.5, NULL, NULL, b = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-12
tryCatch({ str(modifyList(list(d = 'u', b = 1L, b = 'u', b = 'u', a = TRUE), list(a = 2.5, c = NULL, a = 2.5, d = NULL, a = NULL, b = 1L), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-13
tryCatch({ str(modifyList(list(NULL, d = TRUE, d = TRUE, a = TRUE, b = TRUE, a = 'u'), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-14
tryCatch({ str(modifyList(list(b = 1L, c = NULL, a = 1L), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-15
tryCatch({ str(modifyList(list(a = 2.5, a = 1L, a = 'u', a = TRUE), list(b = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-16
tryCatch({ str(modifyList(list(c = TRUE, a = 1L, TRUE, d = TRUE), list(c = 'u', b = 'u', b = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-17
tryCatch({ str(modifyList(list('u', a = 1L, b = NULL), list(b = 1L, NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-18
tryCatch({ str(modifyList(list(2.5, a = 2.5, b = 2.5, 'u', a = NULL), list(a = NULL, b = TRUE, a = TRUE, TRUE, NULL, b = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-19
tryCatch({ str(modifyList(list(d = 2.5, b = 1L, a = 2.5, d = 2.5), list(b = NULL), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-20
tryCatch({ str(modifyList(list(b = 2.5, c = 1L, b = 1L, b = TRUE, b = 2.5, b = TRUE), list(a = 1L, d = NULL, 'u', 'u'), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-21
tryCatch({ str(modifyList(list(b = 'u', d = 'u', d = 2.5, a = TRUE, d = TRUE, b = 1L), list(b = 2.5, b = 1L, b = NULL, 2.5, a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-22
tryCatch({ str(modifyList(list(a = NULL), list(a = 1L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-23
tryCatch({ str(modifyList(list(b = 'u', d = 'u', 'u', a = 2.5), list(c = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-24
tryCatch({ str(modifyList(list(a = TRUE, 'u'), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-25
tryCatch({ str(modifyList(list(b = NULL, NULL, d = NULL), list(a = 2.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-26
tryCatch({ str(modifyList(list(d = 'u', a = 1L, 'u', b = 'u', d = NULL, b = 1L), list(a = NULL, b = NULL, 'u', a = 1L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-27
tryCatch({ str(modifyList(list(c = 1L), list(a = NULL, a = 1L, 'u', d = NULL, a = TRUE, b = NULL), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-28
tryCatch({ str(modifyList(list(a = TRUE, a = 'u', b = NULL, c = NULL), list(NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-29
tryCatch({ str(modifyList(list(a = TRUE, d = 2.5, a = 'u'), list(a = TRUE, b = NULL, 'u'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-30
tryCatch({ str(modifyList(list(b = 2.5, b = 2.5, b = TRUE, b = 1L, d = TRUE), list(b = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-31
tryCatch({ str(modifyList(list(d = NULL, d = 2.5, d = 'u', c = 2.5, a = 2.5), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-32
tryCatch({ str(modifyList(list(d = TRUE, b = 1L, d = 2.5, a = NULL), list(a = 'u', a = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-33
tryCatch({ str(modifyList(list(), list(c = 1L, 2.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-34
tryCatch({ str(modifyList(list(b = TRUE, 2.5, d = 'u', a = NULL, a = TRUE, b = 2.5), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-35
tryCatch({ str(modifyList(list(), list(b = 2.5, d = 'u', c = 1L, b = 'u', NULL, a = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-36
tryCatch({ str(modifyList(list(1L, d = 1L), list(a = NULL, c = 2.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-37
tryCatch({ str(modifyList(list(b = 'u', a = 'u', c = 1L, b = 'u'), list(b = NULL, a = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-38
tryCatch({ str(modifyList(list(a = 'u', c = 2.5, 1L), list(a = 1L, a = TRUE), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-39
tryCatch({ str(modifyList(list(d = 1L), list(NULL, b = NULL, a = NULL, a = NULL, b = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-40
tryCatch({ str(modifyList(list(b = 'u', d = 2.5), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-41
tryCatch({ str(modifyList(list(), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-42
tryCatch({ str(modifyList(list(b = 1L, a = TRUE, NULL), list(c = TRUE, b = NULL, a = NULL, b = 2.5, c = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-43
tryCatch({ str(modifyList(list(c = 2.5, a = 2.5), list(a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-44
tryCatch({ str(modifyList(list(b = 1L, c = TRUE), list(), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-45
tryCatch({ str(modifyList(list(a = 'u', b = NULL), list(a = 'u', c = 'u', b = NULL, a = 1L, d = 1L, c = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-46
tryCatch({ str(modifyList(list(), list(a = 2.5, b = NULL, NULL, b = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-47
tryCatch({ str(modifyList(list(b = NULL, b = 'u'), list(), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-48
tryCatch({ str(modifyList(list(b = NULL, b = NULL, NULL, a = 1L, NULL), list(b = TRUE, a = 1L, a = 2.5, b = NULL, a = NULL, NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-49
tryCatch({ str(modifyList(list(a = NULL, b = 'u', d = 2.5, a = TRUE, 1L), list(a = 'u', b = 'u', b = NULL, c = 'u', NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-50
tryCatch({ str(modifyList(list('u', b = TRUE, d = TRUE, a = TRUE, b = 2.5), list(a = TRUE, a = 2.5, c = NULL, b = NULL, a = 2.5, a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-51
tryCatch({ str(modifyList(list(c = 1L, b = 'u', b = TRUE), list(b = NULL, d = NULL), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-52
tryCatch({ str(modifyList(list(a = NULL, b = 2.5, a = TRUE, a = 2.5, d = 1L, NULL), list(c = NULL, b = TRUE, a = 'u'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-53
tryCatch({ str(modifyList(list(a = 2.5, c = 'u', a = NULL, c = 1L, b = 2.5), list(d = NULL), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-54
tryCatch({ str(modifyList(list(), list(a = NULL), keep.null = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-55
tryCatch({ str(modifyList(list(c = 'u', d = 2.5, d = 2.5), list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-56
tryCatch({ str(modifyList(list(), list(NULL, NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-57
tryCatch({ str(modifyList(list(b = 1L), list(c = NULL, c = 'u', d = NULL, 'u', c = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-58
tryCatch({ str(modifyList(list(a = 2.5, a = 1L, 2.5, b = 'u', b = 2.5, d = NULL), list(b = NULL, NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-59
tryCatch({ str(modifyList(list(TRUE, a = NULL, b = 1L, a = TRUE, d = NULL, 'u'), list(NULL, d = 1L, a = 2.5, b = NULL, d = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-60
tryCatch({ str(modifyList(list(c = 2.5, d = 'u'), list(d = NULL, a = 2.5))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-61
tryCatch({ str(modifyList(list(a = 1, b = list(c = 2, d = 3, c = 4)), list(b = list(c = NULL, d = NULL)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-62
tryCatch({ str(modifyList(list(a = 1, a = 2, a = 3), list(a = NULL, a = 9))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-63
tryCatch({ str(modifyList(list(a = 1, b = 2), list(a = NULL, a = NULL, b = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-64
tryCatch({ print(modifyList(data.frame(a = 1, b = 2, c = 3), list(a = NULL, c = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-65
tryCatch({ print(combn(5, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-66
tryCatch({ print(dim(combn(5, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-67
tryCatch({ print(typeof(combn(5, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-68
tryCatch({ print(combn(5, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-69
tryCatch({ print(combn(5, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-70
tryCatch({ print(combn(5, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-71
tryCatch({ print(combn(5, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-72
tryCatch({ print(combn(1, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-73
tryCatch({ print(dim(combn(1, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-74
tryCatch({ print(typeof(combn(1, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-75
tryCatch({ print(combn(1, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-76
tryCatch({ print(combn(1, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-77
tryCatch({ print(combn(1, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-78
tryCatch({ print(combn(1, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-79
tryCatch({ print(combn(0L, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-80
tryCatch({ print(dim(combn(0L, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-81
tryCatch({ print(typeof(combn(0L, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-82
tryCatch({ print(combn(0L, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-83
tryCatch({ print(combn(0L, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-84
tryCatch({ print(combn(0L, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-85
tryCatch({ print(combn(0L, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-86
tryCatch({ print(combn(letters[1:3], 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-87
tryCatch({ print(dim(combn(letters[1:3], 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-88
tryCatch({ print(typeof(combn(letters[1:3], 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-89
tryCatch({ print(combn(letters[1:3], 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-90
tryCatch({ print(combn(letters[1:3], 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-91
tryCatch({ print(combn(letters[1:3], 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-92
tryCatch({ print(combn(letters[1:3], 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-93
tryCatch({ print(combn(c(1.5, 2), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-94
tryCatch({ print(dim(combn(c(1.5, 2), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-95
tryCatch({ print(typeof(combn(c(1.5, 2), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-96
tryCatch({ print(combn(c(1.5, 2), 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-97
tryCatch({ print(combn(c(1.5, 2), 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-98
tryCatch({ print(combn(c(1.5, 2), 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-99
tryCatch({ print(combn(c(1.5, 2), 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-100
tryCatch({ print(combn(c(a = 1, b = 2), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-101
tryCatch({ print(dim(combn(c(a = 1, b = 2), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-102
tryCatch({ print(typeof(combn(c(a = 1, b = 2), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-103
tryCatch({ print(combn(c(a = 1, b = 2), 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-104
tryCatch({ print(combn(c(a = 1, b = 2), 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-105
tryCatch({ print(combn(c(a = 1, b = 2), 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-106
tryCatch({ print(combn(c(a = 1, b = 2), 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-107
tryCatch({ print(combn(factor(c('u', 'v')), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-108
tryCatch({ print(dim(combn(factor(c('u', 'v')), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-109
tryCatch({ print(typeof(combn(factor(c('u', 'v')), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-110
tryCatch({ print(combn(factor(c('u', 'v')), 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-111
tryCatch({ print(combn(c(TRUE, NA), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-112
tryCatch({ print(dim(combn(c(TRUE, NA), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-113
tryCatch({ print(typeof(combn(c(TRUE, NA), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-114
tryCatch({ print(combn(c(TRUE, NA), 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-115
tryCatch({ print(combn(c(TRUE, NA), 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-116
tryCatch({ print(combn(c(TRUE, NA), 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-117
tryCatch({ print(combn(c(TRUE, NA), 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-118
tryCatch({ print(combn(as.Date('2024-01-01') + 0:2, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-119
tryCatch({ print(dim(combn(as.Date('2024-01-01') + 0:2, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-120
tryCatch({ print(typeof(combn(as.Date('2024-01-01') + 0:2, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-121
tryCatch({ print(combn(as.Date('2024-01-01') + 0:2, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-122
tryCatch({ print(combn(as.Date('2024-01-01') + 0:2, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-123
tryCatch({ print(combn(as.Date('2024-01-01') + 0:2, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-124
tryCatch({ print(combn(as.Date('2024-01-01') + 0:2, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-125
tryCatch({ print(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-126
tryCatch({ print(dim(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-127
tryCatch({ print(typeof(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-128
tryCatch({ print(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-129
tryCatch({ print(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-130
tryCatch({ print(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-131
tryCatch({ print(combn(tapply(1:3, c('x', 'y', 'z'), sum), 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-132
tryCatch({ print(combn(1e6, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-133
tryCatch({ print(dim(combn(1e6, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-134
tryCatch({ print(typeof(combn(1e6, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-135
tryCatch({ print(combn(1e6, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-136
tryCatch({ print(combn(1e6, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-137
tryCatch({ print(combn(1e6, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-138
tryCatch({ print(combn(1e6, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-139
tryCatch({ print(combn(2147483647, 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-140
tryCatch({ print(dim(combn(2147483647, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-141
tryCatch({ print(typeof(combn(2147483647, 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-142
tryCatch({ print(combn(2147483647, 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-143
tryCatch({ print(combn(2147483647, 0, length)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-144
tryCatch({ print(combn(2147483647, 0, function(v) v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-145
tryCatch({ print(combn(2147483647, 0, function(v) 'k', simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-146
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(NaN, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-147
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(c(1, NaN), 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-148
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(NA, 2)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-149
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(2, c(2, NA))]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-150
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(0, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-151
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(c(0, 2), 2)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-152
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(1.9, 2.9)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-153
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(-1, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-154
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(3, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-155
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(2147483647, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-156
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(c(0, 5), 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-157
tryCatch({ m <- matrix(1:4, 2); print(m[cbind(-0.5, 1)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-158
tryCatch({ print(combn(4, 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-159
tryCatch({ print(combn(4, 4)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-160
tryCatch({ print(combn(c(b = 1, a = 2), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-161
tryCatch({ print(combn(3, 1, function(i) if (i == 3) 'a' else i / 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-162
tryCatch({ print(combn(3, 2, function(v) if (v[1] == 2) c('a', 'b') else 0.1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-163
tryCatch({ options(scipen = 200); print(combn(3, 1, function(i) if (i == 3) 'a' else 1e60)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- none-164
tryCatch({ options(scipen = 200); print(combn(3, 1, function(i) if (i == 3) 'a' else 1e60 + 2i)) }, error = function(e) cat(conditionMessage(e), "\n"))
