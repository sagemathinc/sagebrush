#-- missing-1
tryCatch({ modifyList(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-2
tryCatch({ modifyList(val = stop('v')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-3
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-4
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-5
tryCatch({ modifyList(1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-6
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(val = s('v', list(1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-7
tryCatch({ modifyList(keep.null = stop('k')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-8
tryCatch({ modifyList(val = stop('v'), x = stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-9
tryCatch({ modifyList() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-10
tryCatch({ modifyList(list(a = 1), stop('v'), stop('k')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-11
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list(a = 1)), s('v', list(a = 2)), s('k', TRUE))$a }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-12
s <- function(n, v) { cat(n, ""); v }
tryCatch({ modifyList(s('x', list()), s('v', list()), s('k', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-13
tryCatch({ combn(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-14
tryCatch({ combn(m = stop('m')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-15
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(s('x', 4)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-16
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(m = s('m', 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-17
tryCatch({ combn() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-18
tryCatch({ combn(FUN = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-19
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(m = s('m', 2), x = s('x', 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-20
tryCatch({ combn(4, 5, stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-21
s <- function(n, v) { cat(n, ""); v }
tryCatch({ combn(s('x', 'a'), s('m', -1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-22
tryCatch({ combn('a', stop('m')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-23
tryCatch({ upper.tri() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-24
tryCatch({ upper.tri(diag = stop('d')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-25
s <- function(n, v) { cat(n, ""); v }
tryCatch({ upper.tri(diag = s('d', TRUE), x = s('x', matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-26
s <- function(n, v) { cat(n, ""); v }
tryCatch({ lower.tri(diag = s('d', 'q')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-27
s <- function(n, v) { cat(n, ""); v }
tryCatch({ lower.tri(s('x', 1), s('d', NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-28
tryCatch({ row() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-29
tryCatch({ row(as.factor = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-30
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(as.factor = s('f', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-31
s <- function(n, v) { cat(n, ""); v }
tryCatch({ col(as.factor = s('f', FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-32
tryCatch({ col() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-33
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(s('x', 1:3), s('f', FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-34
tryCatch({ make.names() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-35
tryCatch({ make.names(unique = stop('u')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-36
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(unique = s('u', TRUE), names = s('n', c('a', 'a'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-37
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(allow_ = s('a', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-38
s <- function(n, v) { cat(n, ""); v }
tryCatch({ make.names(s('n', 'a b'), allow_ = s('a', FALSE), unique = s('u', TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-39
tryCatch({ file.path() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-40
tryCatch({ file.path(fsep = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-41
s <- function(n, v) { cat(n, ""); v }
tryCatch({ file.path(s('a', 'a'), s('b', 'b'), fsep = s('f', ':')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-42
s <- function(n, v) { cat(n, ""); v }
tryCatch({ file.path(fsep = s('f', ':'), s('a', 'a'), s('b', 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-43
tryCatch({ file.path(stop('a'), fsep = stop('f')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-44
tryCatch({ rle() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-45
tryCatch({ rle(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-46
tryCatch({ inverse.rle() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-47
tryCatch({ inverse.rle(stop('x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-48
s <- function(n, v) { cat(n, ""); v }
tryCatch({ inverse.rle(s('x', 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-49
tryCatch({ inverse.rle(rle(c(1, 1)), stop('d')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-1
s <- function(n, v) { cat(n, ""); v }
tryCatch({ row(as.factor = s('f', NA), 1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-2
tryCatch({ row(as.factor = 'a', 1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-3
tryCatch({ row(as.factor = c(TRUE, FALSE), matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-4
tryCatch({ row(as.factor = NULL, matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-5
tryCatch({ row(as.factor = 1, matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-6
tryCatch({ row(as.factor = 'TRUE', matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-7
tryCatch({ row(as.factor = 'q', matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-8
tryCatch({ row(as.factor = list(TRUE), matrix(1:4, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-9
tryCatch({ row(1:3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-10
tryCatch({ row(NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-11
tryCatch({ row(data.frame(a = 1:2, b = 1:2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-12
tryCatch({ row(table(c('a', 'b'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-13
tryCatch({ row(table(c('a', 'b'), c('u', 'v'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-14
tryCatch({ row(I(matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-15
tryCatch({ row(factor(c('a', 'b'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-16
tryCatch({ row(as.Date(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-17
tryCatch({ row(list(1, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-18
tryCatch({ row(mean) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-19
tryCatch({ row(array(1:3, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-20
tryCatch({ row(array(1:8, c(2, 2, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-21
tryCatch({ row(matrix(1:4, 2, dimnames = list(c('a', 'b'), NULL)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-22
tryCatch({ col(matrix(1:4, 2, dimnames = list(c('a', 'b'), NULL)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-23
tryCatch({ do.call(row, list(matrix(1:4, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-24
tryCatch({ do.call('col', list(matrix(1:4, 2), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-25
tryCatch({ row(matrix(0, 0, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-26
tryCatch({ f <- function(x) row(x); f() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-27
tryCatch({ f <- function(x, y) modifyList(x, y); f(list(1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-28
tryCatch({ f <- function(x, y) combn(x, y); f(3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-29
tryCatch({ col(array(1:3, 3), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-30
tryCatch({ row(array(1:3, 3, list(c('a', 'b', 'c'))), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-31
tryCatch({ row(table(c('a', 'b')), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-32
tryCatch({ col(array(1:8, c(2, 2, 2), list(1:2, 3:4, 5:6)), TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- kinds-33
tryCatch({ row(1:3, TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-1
tryCatch({ str(modifyList(x = list(' ' = 1), va = list(b = list(c = NULL)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-2
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-3
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(array(1:8, c(2, 2, 2)), s('a', c(TRUE, FALSE)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-4
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(1i, 1i, 2), m = s('m', 2), FUN = s('F', 'sum'), sim = c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-5
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(c('a', 'a', 'b', NA, NA), 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-6
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(1:3, unique = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-7
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = c(TRUE, TRUE, NA), m = 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-8
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = array(1:3, 3, list(c('a', 'b', 'c')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-9
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(c(2, 2, NA, 1), s('d', 'false'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-10
tryCatch({ str(modifyList(list(b = list(c = 5, e = 6), z = 1:3), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-11
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', 2), x = c(2, 2, NA, 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-12
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-13
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 0), m = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-14
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(c(1i, 1i, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-15
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(table(c('a', 'b', 'b'), c('u', 'v', 'v')), as.factor = s('a', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-16
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(x = list(b = 3, a = 'q'), val = s('v', NULL), keep.null = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-17
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(s('x', array(1:3, 3, list(c('a', 'b', 'c')))), diag = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-18
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(' ' = 1)), list(b = 3, a = 'q'), keep.null = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-19
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', noquote(c('a', 'a', 'b'))), '2')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-20
tryCatch({ str(modifyList(c(a = 1), structure(list(a = 1), foo = 'k'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-21
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', array(c(1, 1, 2), 3)), FUN = s('F', function(v) if (v[1] > 1) 'a' else 2L), m = 0, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-22
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(diag(2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-23
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(Inf)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-24
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 2, values = D(1, 1, 1.5)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-25
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('v', list(b = list(c = NULL))), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-26
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = s('n', 4L), unique = s('u', 'x'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-27
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = c(NaN, NA, NA, 0.1 + 0.2, 0.3), diag = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-28
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(matrix(0, 0, 2), s('a', 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-29
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', c(a = 1)), list(b = 3, a = 'q'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-30
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = '2', simplify = NA, factor(c('b', 'a', 'b'), levels = c('b', 'a'), ordered = TRUE), FUN = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-31
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(x = s('x', c('a.b', '1a', '_x', '.1b', 'TRUE', 'NA', '', 'e f', 'e f')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-32
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = c(NaN, NA, NA, 0.1 + 0.2, 0.3), m = s('m', 1), FUN = s('F', function(v) if (v[1] > 1) 'a' else 2L))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-33
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(table(c('a', 'b', 'b')), m = s('m', '2'), FUN = s('F', length))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-34
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-35
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(table(c('a', 'b', 'b')), s('a', 'x'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-36
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(array(c(1, 1, 2), 3), s('m', c(1, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-37
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', NULL), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-38
tryCatch({ str(modifyList(val = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-39
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(array(1:8, c(2, 2, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-40
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(x = s('x', data.frame(a = 1:2, b = c('x', 'y'))), diag = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-41
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-42
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(F = s('F', 3), m = s('m', c(1, 2)), x = list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-43
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(array(c(1, 1, 2), 3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-44
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list()), s('v', list(a = c(x = 1), 7)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-45
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = character(0), m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-46
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(mean, NA, FUN = s('F', rev))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-47
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(4, m = -1, FUN = function(v) if (v[1] > 1) 'a' else 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-48
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(x = NULL, val = s('v', structure(list(a = 1), foo = 'k')), keep.null = s('k', TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-49
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = s('x', diag(2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-50
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(1:4, 2, dimnames = list(NULL, c('u', 'u')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-51
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
tryCatch({ x <- rle(T(1, 1, 2)); str(x); print(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-52
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(1i, 1i, 2), m = s('m', 1), simp = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-53
tryCatch({ str(modifyList(list(' ' = 1), list(b = list(c = 5, e = 6), z = 1:3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-54
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(2, c(a = 1, b = 2, c = 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-55
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(0, m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-56
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = s('x', table(c('a', 'b', 'b'), c('u', 'v', 'v'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-57
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = NULL, values = 0))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-58
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', NA), table(c('a', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-59
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = s('n', array(1:3, 3, list(c('a', 'b', 'c')))), unique = FALSE, allow_ = 'T')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-60
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(Inf, allow_ = s('a', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-61
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = s('x', matrix(0, 0, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-62
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', array(1:3, 3, list(c('a', 'b', 'c')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-63
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', list(1, 'a', 1)), as.fa = s('a', FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-64
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(fsep = ':', 'a', c('a', 'a', 'b', NA, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-65
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle('x y'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-66
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', c(NaN, NA, NA, 0.1 + 0.2, 0.3)), s('m', 0), s('F', function(v) c(p = v[1], q = 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-67
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(' ' = 1)), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-68
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-69
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(1, 2)), list(a = 1), 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-70
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', c(1i, 1i, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-71
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(1, list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-72
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', NULL), s('v', c(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-73
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(TRUE, TRUE, NA), s('m', 2.7), simplify = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-74
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(1:3, 'b', fsep = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-75
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(0, diag(2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-76
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 0), 1, simplify = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-77
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row('x', factor(c('b', 'a', 'b'), levels = c('b', 'a'), ordered = TRUE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-78
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-79
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = 2.5)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-80
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(1:3, 'b', fsep = ':')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-81
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(fsep = ':', 'a', 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-82
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(0, 0, 2)), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-83
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-84
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-85
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(diag = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-86
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(array(1:8, c(2, 2, 2)), c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-87
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = 1.7, values = noquote(c('a', 'a', 'b'))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-88
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(table(c('a', 'b', 'b')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-89
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', matrix(c('a', 'b', NA, 'a'), 2)), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-90
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', Inf), c(1, 2), s('F', length), NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-91
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(s('n', 'if'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-92
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', 3), m = s('m', 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-93
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v')))))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-94
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(val = NULL, s('x', list(a = NULL)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-95
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(data.frame(a = 1:2, b = c('x', 'y')), 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-96
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = s('x', list(a = 1, b = 2)), m = -1, simp = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-97
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(b = 3, a = 'q')), list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-98
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(names = c(TRUE, TRUE, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-99
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', 1:3), FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-100
tryCatch({ str(modifyList(list(b = 3, a = 'q'), list(b = list(c = NULL)), NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-101
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(ke = s('k', 'x'), val = list(a = 1, a = 2), s('x', NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-102
tryCatch({ str(modifyList(val = list(' ' = 1), x = list(b = 3, a = 'q'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-103
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-104
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(4L, 2, s('F', paste), simplify = 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-105
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(x = array(c(1, 1, 2), 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-106
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = s('m', 0), x = c(2, 2, NA, 1), simplif = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-107
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-108
tryCatch({ x <- rle(matrix(1:4, 2, dimnames = list(NULL, c('u', 'u')))); str(x); print(x) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-109
tryCatch({ str(modifyList(list(1, 2), data.frame(a = 1:2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-110
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-111
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = 3, x = s('x', 4))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-112
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-113
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = c(1, 2), values = c('a', 'a', 'b', NA, NA)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-114
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(3, m = c(1, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-115
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(c(1i, 1i, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-116
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('m', NULL), s('x', 3), s('F', 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-117
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(diag(2), s('d', 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-118
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(m = '2', c(TRUE, TRUE, NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-119
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', factor(c('u', 'u', 'v'))), 2.7, simplify = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-120
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', factor(c('u', 'u', 'v'))), 3, simplify = s('s', NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-121
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', matrix(0, 0, 2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-122
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(s('x', I(c(2, 2, 1))), as.factor = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-123
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(a = c(x = 1), 7)), list(b = list(c = 5, e = 6), z = 1:3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-124
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn('if', 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-125
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(make.names(s('n', -1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-126
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(c(TRUE, TRUE, NA), m = 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-127
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(c(1i, 1i, 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-128
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(list(a = 1, b = 2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-129
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(D(1, 1, 1.5), 'b')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-130
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', character(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-131
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(list(lengths = c(a = 1, b = 2), values = numeric(0)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-132
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(D(1, 1, 1.5), diag = 2L)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-133
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(val = s('v', list()), keep.null = s('k', 'x'), list(' ' = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-134
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn('x y', m = s('m', 1), simplify = s('s', FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-135
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(matrix(1:6, 2), TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-136
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(matrix(1:6, 2), 0)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-137
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path('a', factor(c('u', 'u', 'v')))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-138
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(x = 'x y', m = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-139
D <- function(...) as.Date(c(...)); T <- function(..., u = "days") as.difftime(c(...), units = u)
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(file.path(D(1, 1, 1.5), 'b', fsep = 1)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-140
tryCatch({ str(modifyList(val = list(1, 2), x = list(a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-141
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(row(s('x', matrix(0, 0, 2)), c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-142
tryCatch({ str(modifyList(list(b = list(c = 5, e = 6), z = 1:3), val = list(a = NULL))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-143
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(s('x', 'x y'))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-144
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(list(b = list(c = NULL)), val = s('v', list(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-145
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(s('x', list(a = c(x = 1), 7)), va = list())) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-146
s <- function(n, v) { cat(n, ""); v }
tryCatch({ str(modifyList(list(a = 1), s('v', list(a = 1)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-147
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(upper.tri(x = NA)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-148
tryCatch({ str(modifyList(x = list(a = c(x = 1), 7), val = list(a = 1))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-149
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(inverse.rle(rle(3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-150
s <- function(n, v) { cat(n, ""); v }
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(combn(s('x', 4), 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-151
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(col(x = matrix(1:4, 2, dimnames = list(c('a', 'b'), c('u', 'v'))), as.factor = 'x')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- mixed-152
show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\n") }
tryCatch({ show(lower.tri(table(c('a', 'b', 'b'), c('u', 'v', 'v')), 'false')) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- review-1
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NA, 0)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-2
('review', 'tryCatch({ matrix(1:4, 2)[cbind(0, NA)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-3
('review', 'tryCatch({ matrix(1:4, 2)[cbind(0, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-4
('review', 'tryCatch({ matrix(1:4, 2)[cbind(3, 0)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-5
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NA, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-6
('review', 'tryCatch({ matrix(1:4, 2)[cbind(3, NA)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-7
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NA, 0:3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-8
('review', 'tryCatch({ matrix(1:4, 2)[cbind(c(1, NA, 0, 2), c(1, 0, 3, 2))] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-9
('review', 'tryCatch({ matrix(1:4, 2)[cbind(-1, 0)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-10
('review', 'tryCatch({ matrix(1:4, 2)[cbind(0, -1)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-11
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NA, -1)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-12
('review', 'tryCatch({ matrix(1:4, 2)[cbind(-1, NA)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-13
('review', 'tryCatch({ matrix(1:4, 2)[cbind(3, -1)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-14
('review', 'tryCatch({ matrix(1:4, 2)[cbind(-1, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-15
('review', 'tryCatch({ matrix(1:4, 2)[cbind(c(3, 1), c(1, -1))] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-16
('review', 'tryCatch({ matrix(1:4, 2)[cbind(c(1, 3), c(-1, 1))] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-17
('review', 'tryCatch({ matrix(1:4, 2)[cbind(c(0, 3), c(3, 1))] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-18
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NaN, 0)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-19
('review', 'tryCatch({ matrix(1:4, 2)[cbind(0.5, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-20
('review', 'tryCatch({ matrix(1:4, 2)[cbind(-0.5, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-21
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[cbind(NA, 0, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-22
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[cbind(3, NA, 1)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-23
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[cbind(0, 3, NA)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-24
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[cbind(1, NA, 3)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-25
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[cbind(1, 0, 9)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-26
('review', 'tryCatch({ matrix(1:4, 2)[cbind(NA_integer_, 0L)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-27
('review', 'tryCatch({ matrix(1:4, 2)[matrix(c(TRUE, FALSE), 1)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-28
('review', 'tryCatch({ matrix(1:4, 2)[matrix(numeric(0), 0, 2)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-29
('review', 'tryCatch({ matrix(1:4, 2)[drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-30
('review', 'tryCatch({ matrix(1:4, 2)[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-31
('review', 'm <- matrix(1:4, 2, dimnames = list(c(\'a\', \'b\'), c(\'u\', \'v\')))\ntryCatch({ m[drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-32
('review', 'tryCatch({ c(a = 1, b = 2)[drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-33
('review', 'tryCatch({ c(1, 2)[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-34
('review', 'tryCatch({ (1:3)[drop = NA] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-35
('review', 'tryCatch({ (1:3)[drop = stop(\'d\')] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-36
('review', 's <- function(n, v) { cat(n, ""); v }\ntryCatch({ (1:3)[drop = s(\'d\', 2)] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-37
('review', 'tryCatch({ (1:3)[drop = \'a\'] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-38
('review', 'tryCatch({ (1:3)[drop = NULL] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-39
('review', 'tryCatch({ list(1, 2)[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-40
('review', 'tryCatch({ factor(c(\'a\', \'b\'))[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-41
('review', 'tryCatch({ factor(c(\'a\', \'b\'), levels = c(\'a\', \'b\', \'c\'))[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-42
('review', 'tryCatch({ factor(c(\'a\', \'b\'))[1, drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-43
('review', 'tryCatch({ factor(c(\'a\', \'b\'))[drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-44
('review', 'tryCatch({ as.Date(1)[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-45
('review', 'tryCatch({ noquote(\'a\')[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-46
('review', 'tryCatch({ array(1:3, 3)[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-47
('review', 'tryCatch({ array(1:8, c(2, 2, 2))[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-48
('review', 'tryCatch({ NULL[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-49
('review', 'tryCatch({ (1:3)[drop = TRUE, 2] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-50
('review', 'tryCatch({ (1:3)[2, drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-51
('review', 'tryCatch({ (1:3)[2, drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-52
('review', 'tryCatch({ matrix(1:4, 2)[1, , drop = FALSE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-53
('review', 'tryCatch({ matrix(1:4, 2)[exact = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-54
('review', 'tryCatch({ (1:3)[i = 2] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-55
('review', 'tryCatch({ (1:3)[drp = 2] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-56
('review', 'tryCatch({ levels(row(data.frame(a = 1:2, row.names = 3:4), TRUE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-57
('review', 'tryCatch({ levels(row(data.frame(a = 1:2, row.names = 1:2), TRUE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-58
('review', 'tryCatch({ levels(row(data.frame(a = 1:2, row.names = c(2L, 1L)), TRUE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-59
('review', 'tryCatch({ levels(row(data.frame(a = 1:2, row.names = c(\'x\', \'y\')), TRUE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-60
('review', 'tryCatch({ { d <- data.frame(a = 1:3)[2:3, , drop = FALSE]; row(d, TRUE) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-61
('review', 'tryCatch({ { d <- data.frame(a = 1:3)[c(3, 1), , drop = FALSE]; row(d, TRUE) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-62
('review', 'tryCatch({ { d <- data.frame(a = 1:3, b = 1:3); col(d, TRUE) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-63
('review', 'tryCatch({ { row(data.frame(a = 1:2, row.names = c(1e5L, 7L)), TRUE) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-64
('review', 'tryCatch({ { d <- data.frame(a = 1:12, b = 1:12)[9:12, ]; row(d, TRUE) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-65
('review', 'tryCatch({ combn(3, 1, function(x) if (x < 3) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-66
('review', 'tryCatch({ combn(3, 1, function(x) NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-67
('review', 'tryCatch({ combn(3, 1, function(x) if (x == 2) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-68
('review', 'tryCatch({ combn(3, 1, function(x) if (x > 1) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-69
('review', 'tryCatch({ combn(3, 1, function(x) if (x == 3) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-70
('review', 'tryCatch({ combn(4, 1, function(x) if (x %in% c(1, 3)) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-71
('review', 'tryCatch({ combn(4, 1, function(x) if (x == 1) x else NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-72
('review', 'tryCatch({ combn(1, 1, function(x) NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-73
('review', 'tryCatch({ combn(3, 0, function(x) NULL, FALSE) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-74
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1 else numeric() }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-75
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1 else 1:2 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-76
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 2) stop(\'q\') else numeric() }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-77
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); numeric() }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-78
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); NULL }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-79
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1 else NULL }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-80
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1 else \'a\' }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-81
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:2 else 1 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-82
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:2 else 1:4 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-83
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:2 else 1:3 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-84
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:4 else 1:2 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-85
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:4 else 1:3 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-86
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) 1:4 else numeric() }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-87
('review', 'tryCatch({ combn(3, 1, function(x) { cat(x); if (x == 1) matrix(1:4, 2) else 1:3 }) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-88
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(rle(setNames(integer(), character()))$values) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-89
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(rle(setNames(integer(), character()))$lengths) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-90
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(rle(c(a = 1)[0])$values) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-91
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(rle(c(a = \'x\')[0])$values) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-92
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(rle(c(a = 1, b = 1))$values) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-93
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(inverse.rle(rle(c(a = 1)[0]))) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-94
('review', 'tryCatch({ rle(c(a = 1)[0]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-95
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); print(x) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-96
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-97
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'rle\', \'custom\'); x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-98
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); print(x, digits = 3) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-99
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); inverse.rle(x) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-100
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); with(x, lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-101
('review', 'tryCatch({ { x <- rle(1:2); attr(x, \'foo\') <- \'k\'; x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-102
('review', 'tryCatch({ { x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); list(x) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-103
('review', 'tryCatch({ { x <- rle(1:2); list(x) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-104
('review', 'tryCatch({ { print.custom <- function(x, ...) NextMethod(); x <- rle(1:2); class(x) <- c(\'custom\', \'rle\'); print(x) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-105
('review', 'tryCatch({ { x <- list(lengths = 1:2, values = 3:4); class(x) <- \'rle\'; x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-106
('review', 'tryCatch({ { x <- list(a = 1); class(x) <- \'rle\'; x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-107
('review', 'tryCatch({ { x <- list(a = 1); class(x) <- c(\'custom\', \'rle\'); x } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-108
('review', 'm <- matrix(1:4, 2, dimnames = list(c(\'a\', \'b\'), c(\'u\', \'v\')))\ntryCatch({ combn(m = -1) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-109
('review', 'm <- matrix(1:4, 2, dimnames = list(c(\'a\', \'b\'), c(\'u\', \'v\')))\ntryCatch({ combn(m = 5, x = 2) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-110
('review', 'tryCatch({ modifyList(x = 1) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-111
('review', 'tryCatch({ row(stop(\'x\'), NA) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-112
('review', 'tryCatch({ col(stop(\'x\'), NA) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-113
('review', 'tryCatch({ noquote(matrix(1:4, 2))[drop = TRUE] }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-114
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(numeric(0), 0, 2)[matrix(c(-1, NaN, 1.9, 0.5, 1.9, 3, 2, -1), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-115
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(2, -0.5, 1, 0.5, NaN, 1.9, 2, 0), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-116
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(0, -0.5, -1, 0), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-117
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(10L, 9L))[2:1, ]; print(col(d, TRUE)); row(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-118
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(NaN, 0.5, -0.5, NaN), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-119
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 3, function(x) { cat(x, \'\'); if (length(x) == 0) x[1] else if (x[1] == 2) c(1, 2, 3, 4) else 1:2 }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-120
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(1.5, NA, 3, 4), 2)[matrix(c(3, 1), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-121
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(2, 1, 0, 0.5, -1, -0.5, 3, 1.9, 0.5), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-122
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 2, function(x) { cat(x, \'\'); if (length(x) == 0) 1 else if (x[1] == 1) 1:3 else TRUE })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-123
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 2, function(x) { cat(x, \'\'); if (length(x) == 0) rev(x) else if (x[1] == 1) rev(x) else NA }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-124
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = 2:1); print(row(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-125
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(numeric(0), 0, 2)[matrix(c(-1, 1), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-126
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 2, function(x) { cat(x, \'\'); if (length(x) == 0) x[1] else if (x[1] == 2) x[x > 2] else x })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-127
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:8, c(2, 2, 2))[matrix(c(-1, NaN, -1, 3, NaN, 1, 3, NA, 3, 2, NA, NaN), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-128
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(1, 1, function(x) { cat(x, \'\'); if (length(x) == 0) x[1] else if (x[1] == 2) 1:2 else c(1, 2, 3, 4) }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-129
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(-1, 0.5, -0.5, NaN, -1, NaN, 1.9, 0.5, 2), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-130
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(3, 1, 2), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-131
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 2, function(x) { cat(x, \'\'); if (length(x) == 0) c(a = 1) else if (x[1] == 3) 1 else as.Date(1) }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-132
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 0, function(x) { cat(x, \'\'); if (length(x) == 0) 1:2 else if (x[1] == 3) \'a\' else rev(x) })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-133
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(1, 1, function(x) { cat(x, \'\'); if (length(x) == 0) 1 else if (x[1] == 1) 1:2 else numeric(0) }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-134
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(-1, -0.5, 0.5), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-135
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 2, function(x) { cat(x, \'\'); if (length(x) == 0) x else if (x[1] == 3) \'a\' else x }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-136
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 0, function(x) { cat(x, \'\'); if (length(x) == 0) character(0) else if (x[1] == 2) NA else c(1, 2, 3, 4) }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-137
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 4, function(x) { cat(x, \'\'); if (length(x) == 0) NULL else if (x[1] == 2) rev(x) else numeric(0) })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-138
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(1, 1, function(x) { cat(x, \'\'); if (length(x) == 0) 1 else if (x[1] == 1) rev(x) else character(0) }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-139
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:8, c(2, 2, 2))[matrix(c(NA, 3, 0.5, 2, 3, NaN, NA, 0.5, -1, -1, 2, 0), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-140
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 0, function(x) { cat(x, \'\'); if (length(x) == 0) 2L else if (x[1] == 2) c(1, 2, 3, 4) else c(1, 2, 3, 4) }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-141
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 1, function(x) { cat(x, \'\'); if (length(x) == 0) 1 else if (x[1] == 2) as.Date(1) else \'a\' }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-142
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(100000L, 1L))[2:1, ]; print(col(d, TRUE)); row(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-143
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(0, 3), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-144
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:8, c(2, 2, 2))[matrix(c(2, 1.9, -1, -0.5, 1, NaN, NaN, NA, -0.5, 1.9, 1, 1.9), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-145
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(\'x\', \'y\'))[2:1, ]; print(col(d, TRUE)); row(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-146
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = 3:4)[2:1, ]; print(col(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-147
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(c(a = 1)[0]); class(x) <- c(\'custom\', \'rle\'); print(x, digits = 3); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-148
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(1, 0, function(x) { cat(x, \'\'); if (length(x) == 0) x else if (x[1] == 2) stop(\'e\') else 1:2 }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-149
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:6, 2, dimnames = list(c(\'a\', \'b\'), NULL))[drop = \'a\']) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-150
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(1.5, NA, 3, 4), 2)[matrix(c(-1, 0.5), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-151
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 1, function(x) { cat(x, \'\'); if (length(x) == 0) character(0) else if (x[1] == 2) stop(\'e\') else x[x > 2] })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-152
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(numeric(0), 0, 2)[matrix(c(2, -0.5), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-153
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = 3:4)[2:1, ]; print(row(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-154
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(1, 2, -1, 2, NaN, 2), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-155
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(2, 2, 3, NaN, 1, -0.5), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-156
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(2, 3, 1, 0), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-157
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(NaN, 1.9, NaN, 1, NaN, NA, 3, -1, -1), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-158
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(0.5, NA, NaN, 3, 2, 0, -1, -1, 2, NaN, 0, 0.5), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-159
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(0, 0.5), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-160
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(0.5, 1, -1), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-161
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(100000L, 1L))[c(TRUE, FALSE), ]; print(row(d, TRUE)); row(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-162
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(\'b\', \'a\')); print(row(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-163
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(1, 0, function(x) { cat(x, \'\'); if (length(x) == 0) c(a = 1) else if (x[1] == 3) c(1, 2, 3, 4) else NULL }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-164
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(numeric(0), 0, 2)[matrix(c(NaN, -1, 3, 1, 0.5, -0.5, 1.9, NaN), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-165
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(NaN, 3, 0.5, 1, 0, 1), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-166
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(100000L, 1L))[2:1, ]; print(row(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-167
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(c(\'a\', \'a\')); class(x) <- c(\'custom\', \'rle\'); print(x); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-168
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 0, function(x) { cat(x, \'\'); if (length(x) == 0) character(0) else if (x[1] == 1) numeric(0) else c(1, 2, 3, 4) }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-169
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(1:3); class(x) <- c(\'custom\', \'rle\'); print(x); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-170
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 2, function(x) { cat(x, \'\'); if (length(x) == 0) matrix(1:4, 2) else if (x[1] == 2) 2L else x }, simplify = FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-171
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 4, function(x) { cat(x, \'\'); if (length(x) == 0) character(0) else if (x[1] == 1) numeric(0) else TRUE }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-172
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:4, c(1, 2, 2))[matrix(c(-1, NaN, NA), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-173
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(c(x = NA, y = NA)); class(x) <- \'rle\'; print(x, digits = 3); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-174
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(-0.5, 1, 1.9, -0.5), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-175
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(2, -0.5, 0.5, 1.9), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-176
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(NA, NaN, 0.5, 1), 2)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-177
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(2, 2, function(x) { cat(x, \'\'); if (length(x) == 0) 1 else if (x[1] == 3) NULL else 1:2 }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-178
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[drop = \'a\']) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-179
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(1:4, 2)[matrix(c(2, -0.5, NA, 0, 3, 1), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-180
('review', 'tryCatch({ { d <- data.frame(a = 1:2, b = 3:4, row.names = c(\'b\', \'a\'))[1, ]; print(col(d, TRUE)); col(d) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-181
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 2, function(x) { cat(x, \'\'); if (length(x) == 0) c(a = 1) else if (x[1] == 2) matrix(1:4, 2) else x[1] }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-182
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(1:3); class(x) <- c(\'a\', \'b\', \'rle\'); print(x); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-183
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(3, 2, function(x) { cat(x, \'\'); if (length(x) == 0) NULL else if (x[1] == 3) c(1, 2, 3, 4) else stop(\'e\') })) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-184
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(1.5, NA, 3, 4), 2)[matrix(c(-0.5, -1, 1, 0.5, -1, 0.5, NaN, 2), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-185
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:8, c(2, 2, 2))[matrix(c(-0.5, NaN, -0.5, -0.5, 1.9, NaN, 2, 3, 1, -1, NaN, 0.5), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-186
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(1.5, NA, 3, 4), 2)[drop = FALSE]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-187
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ { x <- rle(TRUE[0]); class(x) <- c(\'rle\', \'custom\'); print(x); y <- inverse.rle(x); show(y); show(x$values); show(x$lengths) } }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-188
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(combn(4, 0, function(x) { cat(x, \'\'); if (length(x) == 0) x[1] else if (x[1] == 2) 1 else numeric(0) }, FALSE)) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-189
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(TRUE, 1, 3)[matrix(c(2, 0.5, NaN, -0.5, 3, 3), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-190
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(TRUE, 1, 3)[matrix(c(1.9, 1), 1)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-191
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(matrix(c(\'p\', \'q\', NA, \'s\'), 2)[matrix(c(0, NA, 1.9, 3, -0.5, 3), 3)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
#-- review-192
('review', 'show <- function(v) { print(v); cat(typeof(v), class(v), "/", names(attributes(v)), "\\n") }\ntryCatch({ show(array(1:8, c(2, 2, 2))[matrix(c(NA, -1, 2, 2, 2, 1.9, 0.5, 1, 2, NaN, 2, NaN), 4)]) }, error = function(e) cat(conditionMessage(e), "\\n"))')
