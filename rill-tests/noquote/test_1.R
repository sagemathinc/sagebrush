# noquote() and what the class gives in other functions (R 4.5.3), one case a call
#-- nq001
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- print(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq002
R <- noquote(c("a", "bbb"), right = TRUE)
v <- print(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq003
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- length(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq004
R <- noquote(c("a", "bbb"), right = TRUE)
v <- length(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq005
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- names(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq006
R <- noquote(c("a", "bbb"), right = TRUE)
v <- names(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq007
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- rev(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq008
R <- noquote(c("a", "bbb"), right = TRUE)
v <- rev(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq009
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- unique(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq010
R <- noquote(c("a", "bbb"), right = TRUE)
v <- unique(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq011
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- sort(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq012
R <- noquote(c("a", "bbb"), right = TRUE)
v <- sort(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq013
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- order(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq014
R <- noquote(c("a", "bbb"), right = TRUE)
v <- order(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq015
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- toupper(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq016
R <- noquote(c("a", "bbb"), right = TRUE)
v <- toupper(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq017
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- tolower(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq018
R <- noquote(c("a", "bbb"), right = TRUE)
v <- tolower(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq019
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- nchar(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq020
R <- noquote(c("a", "bbb"), right = TRUE)
v <- nchar(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq021
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.character(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq022
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.character(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq023
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.vector(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq024
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.vector(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq025
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.character(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq026
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.character(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq027
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.na(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq028
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.na(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq029
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- paste(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq030
R <- noquote(c("a", "bbb"), right = TRUE)
v <- paste(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq031
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- c(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq032
R <- noquote(c("a", "bbb"), right = TRUE)
v <- c(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq033
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- unlist(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq034
R <- noquote(c("a", "bbb"), right = TRUE)
v <- unlist(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq035
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- head(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq036
R <- noquote(c("a", "bbb"), right = TRUE)
v <- head(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq037
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- tail(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq038
R <- noquote(c("a", "bbb"), right = TRUE)
v <- tail(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq039
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- t(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq040
R <- noquote(c("a", "bbb"), right = TRUE)
v <- t(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq041
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- dim(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq042
R <- noquote(c("a", "bbb"), right = TRUE)
v <- dim(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq043
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- format(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq044
R <- noquote(c("a", "bbb"), right = TRUE)
v <- format(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq045
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.numeric(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq046
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.numeric(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq047
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.integer(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq048
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.integer(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq049
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.logical(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq050
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.logical(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq051
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- unclass(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq052
R <- noquote(c("a", "bbb"), right = TRUE)
v <- unclass(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq053
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- duplicated(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq054
R <- noquote(c("a", "bbb"), right = TRUE)
v <- duplicated(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq055
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- factor(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq056
R <- noquote(c("a", "bbb"), right = TRUE)
v <- factor(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq057
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- sum(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq058
R <- noquote(c("a", "bbb"), right = TRUE)
v <- sum(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq059
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- max(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq060
R <- noquote(c("a", "bbb"), right = TRUE)
v <- max(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq061
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- min(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq062
R <- noquote(c("a", "bbb"), right = TRUE)
v <- min(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq063
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- any(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq064
R <- noquote(c("a", "bbb"), right = TRUE)
v <- any(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq065
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- all(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq066
R <- noquote(c("a", "bbb"), right = TRUE)
v <- all(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq067
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- trimws(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq068
R <- noquote(c("a", "bbb"), right = TRUE)
v <- trimws(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq069
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- seq_along(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq070
R <- noquote(c("a", "bbb"), right = TRUE)
v <- seq_along(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq071
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- invisible(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq072
R <- noquote(c("a", "bbb"), right = TRUE)
v <- invisible(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq073
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.numeric(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq074
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.numeric(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq075
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- as.list(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq076
R <- noquote(c("a", "bbb"), right = TRUE)
v <- as.list(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq077
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- which(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq078
R <- noquote(c("a", "bbb"), right = TRUE)
v <- which(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq079
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- rownames(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq080
R <- noquote(c("a", "bbb"), right = TRUE)
v <- rownames(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq081
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- colnames(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq082
R <- noquote(c("a", "bbb"), right = TRUE)
v <- colnames(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq083
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- typeof(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq084
R <- noquote(c("a", "bbb"), right = TRUE)
v <- typeof(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq085
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- class(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq086
R <- noquote(c("a", "bbb"), right = TRUE)
v <- class(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq087
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- oldClass(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq088
R <- noquote(c("a", "bbb"), right = TRUE)
v <- oldClass(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq089
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(x))
#-- nq090
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- nrow(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq091
R <- noquote(c("a", "bbb"), right = TRUE)
v <- nrow(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq092
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- ncol(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq093
R <- noquote(c("a", "bbb"), right = TRUE)
v <- ncol(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq094
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.object(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq095
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.object(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq096
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- cat(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq097
R <- noquote(c("a", "bbb"), right = TRUE)
v <- cat(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq098
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- list(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq099
R <- noquote(c("a", "bbb"), right = TRUE)
v <- list(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq100
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.list(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq101
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.list(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq102
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.double(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq103
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.double(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq104
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.null(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq105
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.null(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq106
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- is.function(x); print(v); print(class(v)); print(attributes(v))
#-- nq107
R <- noquote(c("a", "bbb"), right = TRUE)
v <- is.function(R); print(v); print(class(v)); print(attributes(v))
#-- nq108
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- dimnames(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq109
R <- noquote(c("a", "bbb"), right = TRUE)
v <- dimnames(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq110
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- lengths(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq111
R <- noquote(c("a", "bbb"), right = TRUE)
v <- lengths(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq112
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- rbind(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq113
R <- noquote(c("a", "bbb"), right = TRUE)
v <- rbind(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq114
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- cbind(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq115
R <- noquote(c("a", "bbb"), right = TRUE)
v <- cbind(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq116
x <- noquote(c(a = "x", b = "y z", c = NA))
v <- mean(x)
print(v)
print(class(v))
print(attributes(v))
#-- nq117
R <- noquote(c("a", "bbb"), right = TRUE)
v <- mean(R)
print(v)
print(class(v))
print(attributes(v))
#-- nq118
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[2])
#-- nq119
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[-1])
#-- nq120
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(x[2:1]))
#-- nq121
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[c(TRUE, FALSE)])
#-- nq122
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[0])
#-- nq123
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[9])
#-- nq124
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[[2]])
#-- nq125
x <- noquote(c(a = "x", b = "y z", c = NA))
print(rep(x, 2))
#-- nq126
x <- noquote(c(a = "x", b = "y z", c = NA))
print(rep(x, each = 2))
#-- nq127
x <- noquote(c(a = "x", b = "y z", c = NA))
print(head(x, 1))
#-- nq128
x <- noquote(c(a = "x", b = "y z", c = NA))
print(tail(x, 1))
#-- nq129
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(head(x, 1)))
#-- nq130
x <- noquote(c(a = "x", b = "y z", c = NA))
print(tail(x, -1))
#-- nq131
x <- noquote(c(a = "x", b = "y z", c = NA))
print(paste0(x, "!"))
#-- nq132
x <- noquote(c(a = "x", b = "y z", c = NA))
print(paste("<", x, ">"))
#-- nq133
x <- noquote(c(a = "x", b = "y z", c = NA))
print(paste(x, collapse = "+"))
#-- nq134
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x == "a")
#-- nq135
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x == x)
#-- nq136
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x != "b")
#-- nq137
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x < "b")
#-- nq138
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(x == "a"))
#-- nq139
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x %in% "a")
#-- nq140
x <- noquote(c(a = "x", b = "y z", c = NA))
print(match("a", x))
#-- nq141
x <- noquote(c(a = "x", b = "y z", c = NA))
print(c(x, "z"))
#-- nq142
x <- noquote(c(a = "x", b = "y z", c = NA))
print(c("z", x))
#-- nq143
x <- noquote(c(a = "x", b = "y z", c = NA))
print(class(c(x, "z")))
#-- nq144
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(c(x, x)))
#-- nq145
x <- noquote(c(a = "x", b = "y z", c = NA))
print(c(x, 1))
#-- nq146
x <- noquote(c(a = "x", b = "y z", c = NA))
print(c(q = x))
#-- nq147
x <- noquote(c(a = "x", b = "y z", c = NA))
print(attributes(c("z", x)))
#-- nq148
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
W[2] <- "Q"
print(W)
print(attributes(W))
#-- nq149
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
W[[1]] <- "W"
print(W)
print(attributes(W))
#-- nq150
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
W[7] <- "new"
print(W)
print(attributes(W))
#-- nq151
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
W[x == "a"] <- "z"
print(W)
#-- nq152
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
names(W) <- NULL
print(W)
print(attributes(W))
#-- nq153
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
W[2] <- NA
print(W)
#-- nq154
x <- noquote(c(a = "x", b = "y z", c = NA))
w <- c("p", "q", "r")
w[2] <- x[2]
print(w)
print(attributes(w))
#-- nq155
x <- noquote(c(a = "x", b = "y z", c = NA))
w <- c(p = 1)
print(attributes(w[x]))
#-- nq156
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, quote = TRUE)
#-- nq157
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, quote = FALSE)
#-- nq158
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, right = TRUE)
#-- nq159
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, right = FALSE)
#-- nq160
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, digits = 3)
#-- nq161
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x, quote = TRUE, right = TRUE)
#-- nq162
x <- noquote(c(a = "x", b = "y z", c = NA))
x
#-- nq163
x <- noquote(c(a = "x", b = "y z", c = NA))
(x)
#-- nq164
x <- noquote(c(a = "x", b = "y z", c = NA))
print(list(x, 1))
#-- nq165
x <- noquote(c(a = "x", b = "y z", c = NA))
print(list(a = x, b = list(x)))
#-- nq166
x <- noquote(c(a = "x", b = "y z", c = NA))
list(k = x)
#-- nq167
x <- noquote(c(a = "x", b = "y z", c = NA))
for (k in x) print(k)
#-- nq168
x <- noquote(c(a = "x", b = "y z", c = NA))
print(inherits(x, "noquote"))
#-- nq169
x <- noquote(c(a = "x", b = "y z", c = NA))
print(sort(x, decreasing = TRUE))
#-- nq170
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[order(x)])
#-- nq171
x <- noquote(c(a = "x", b = "y z", c = NA))
print(substr(x, 1, 1))
#-- nq172
x <- noquote(c(a = "x", b = "y z", c = NA))
print(substring(x, 1, 1))
#-- nq173
x <- noquote(c(a = "x", b = "y z", c = NA))
print(sub("a", "b", x))
#-- nq174
x <- noquote(c(a = "x", b = "y z", c = NA))
print(gsub("a", "b", x))
#-- nq175
x <- noquote(c(a = "x", b = "y z", c = NA))
print(grepl("a", x))
#-- nq176
x <- noquote(c(a = "x", b = "y z", c = NA))
print(strsplit(x, ""))
#-- nq177
x <- noquote(c(a = "x", b = "y z", c = NA))
print(startsWith(x, "a"))
#-- nq178
x <- noquote(c(a = "x", b = "y z", c = NA))
print(identical(x, x))
#-- nq179
x <- noquote(c(a = "x", b = "y z", c = NA))
print(identical(x, unclass(x)))
#-- nq180
x <- noquote(c(a = "x", b = "y z", c = NA))
cat(x, sep = ",")
#-- nq181
x <- noquote(c(a = "x", b = "y z", c = NA))
cat("k", x, "\n")
#-- nq182
x <- noquote(c(a = "x", b = "y z", c = NA))
print(union(x, "z"))
#-- nq183
x <- noquote(c(a = "x", b = "y z", c = NA))
print(setdiff(x, "a"))
#-- nq184
x <- noquote(c(a = "x", b = "y z", c = NA))
print(intersect(x, "a"))
#-- nq185
x <- noquote(c(a = "x", b = "y z", c = NA))
print(is.element("a", x))
#-- nq186
x <- noquote(c(a = "x", b = "y z", c = NA))
print(union("z", x))
#-- nq187
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
class(W) <- NULL
print(W)
#-- nq188
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
class(W) <- "foo"
print(class(W))
#-- nq189
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
attr(W, "tag") <- 1
print(attr(W, "tag"))
#-- nq190
x <- noquote(c(a = "x", b = "y z", c = NA))
print(ifelse(x == "a", "p", "q"))
#-- nq191
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[x == "a"])
#-- nq192
x <- noquote(c(a = "x", b = "y z", c = NA))
print(which(x == "a"))
#-- nq193
x <- noquote(c(a = "x", b = "y z", c = NA))
print(do.call(paste, list(x, "k")))
#-- nq194
x <- noquote(c(a = "x", b = "y z", c = NA))
print(seq_along(x))
#-- nq195
x <- noquote(c(a = "x", b = "y z", c = NA))
print(toupper(x[1]))
#-- nq196
x <- noquote(c(a = "x", b = "y z", c = NA))
print(cbind(x, x))
#-- nq197
x <- noquote(c(a = "x", b = "y z", c = NA))
print(rbind(x, "k"))
#-- nq198
x <- noquote(c(a = "x", b = "y z", c = NA))
print(format(x, width = 5))
#-- nq199
x <- noquote(c(a = "x", b = "y z", c = NA))
print(sprintf("%s", x))
#-- nq200
x <- noquote(c(a = "x", b = "y z", c = NA))
message(x)
#-- nq201
x <- noquote(c(a = "x", b = "y z", c = NA))
print(rev(x)[1])
#-- nq202
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x[["a"]])
#-- nq203
x <- noquote(c(a = "x", b = "y z", c = NA))
print(x["a"])
#-- nq204
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x["a", ]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq205
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x[1, ]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq206
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x[, 1]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq207
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x[1, 2]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq208
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x[, 1, drop = FALSE]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq209
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(x[]), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq210
x <- noquote(c(a = "x", b = "y z", c = NA))
tryCatch(print(attributes(x[1, , drop = FALSE])), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq211
R <- noquote(c("a", "bbb"), right = TRUE)
print(R[2])
#-- nq212
R <- noquote(c("a", "bbb"), right = TRUE)
print(R[[2]])
#-- nq213
R <- noquote(c("a", "bbb"), right = TRUE)
print(head(R, 1))
#-- nq214
R <- noquote(c("a", "bbb"), right = TRUE)
print(attributes(head(R, 1)))
#-- nq215
R <- noquote(c("a", "bbb"), right = TRUE)
print(c(R, "z"))
#-- nq216
R <- noquote(c("a", "bbb"), right = TRUE)
print(class(c(R, "z")))
#-- nq217
R <- noquote(c("a", "bbb"), right = TRUE)
print(attributes(c(R, R)))
#-- nq218
R <- noquote(c("a", "bbb"), right = TRUE)
print(c(R, 1))
#-- nq219
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
W[2] <- "Q"
print(W)
print(attributes(W))
#-- nq220
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
W[2] <- NA
print(W)
#-- nq221
R <- noquote(c("a", "bbb"), right = TRUE)
w <- c("p", "q", "r")
w[2] <- R[2]
print(w)
print(attributes(w))
#-- nq222
R <- noquote(c("a", "bbb"), right = TRUE)
print(identical(R, unclass(R)))
#-- nq223
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
class(W) <- NULL
print(W)
#-- nq224
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
class(W) <- "foo"
print(class(W))
#-- nq225
R <- noquote(c("a", "bbb"), right = TRUE)
print(rev(R)[1])
#-- nq226
n <- noquote(c(1.5, NA, 3))
print(noquote("a\"b\n\t"))
#-- nq227
print(noquote("é\\"))
#-- nq228
print(noquote(c("日本", "a")))
#-- nq229
print(noquote(c("日本", "a"), right = TRUE))
#-- nq230
print(noquote("a", TRUE))
#-- nq231
print(noquote(obj = "a"))
#-- nq232
print(noquote(right = TRUE, "a"))
#-- nq233
print(noquote(right = TRUE, obj = c("a", "bb")))
#-- nq234
tryCatch({ print(noquote("a", quote = FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- nq235
print(noquote("a", 1))
#-- nq236
print(class(noquote("a", 0)))
#-- nq237
tryCatch({ print(noquote(1, 2, 3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- nq238
print(noquote("a", r = TRUE))
#-- nq239
tryCatch({ print(noquote()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- nq240
print(noquote(1i))
#-- nq241
print(noquote(c(1i, NA)))
#-- nq242
print(noquote(pi), digits = 3)
#-- nq243
print(noquote(letters))
#-- nq244
print(noquote(rep(c("alpha", "be"), 20)))
#-- nq245
print(noquote(rep(c("alpha", "be"), 20), right = TRUE))
#-- nq246
print(noquote(rep(c(k = "alpha", longer = "be"), 9)))
#-- nq247
print(noquote(rep(c(k = "alpha", longer = "be"), 9), right = TRUE))
#-- nq248
print(noquote(""))
#-- nq249
print(noquote(c("", "a")))
#-- nq250
print(noquote(matrix(character(0), 0, 2)))
#-- nq251
print(noquote(matrix(character(0), 2, 0)))
#-- nq252
print(noquote(matrix(character(0), 0, 0)))
#-- nq253
print(noquote(array(letters[1:8], c(2, 2, 2))))
#-- nq254
print(noquote(array(letters[1:3], 3)))
#-- nq255
print(noquote(array(letters[1:3], 3, list(c("u", "v", "w")))))
#-- nq256
R <- noquote(c("a", "bbb"), right = TRUE)
print(noquote(matrix(c("a", NA, "ccc", "d"), 2, dimnames = list(R = c("r", "s"), C = c("x", "longer")))))
#-- nq257
R <- noquote(c("a", "bbb"), right = TRUE)
print(noquote(matrix(c("a", NA, "ccc", "d"), 2, dimnames = list(R = c("r", "s"), C = c("x", "longer"))), right = TRUE))
#-- nq258
print(noquote(matrix(c("a", NA, "ccc", "d"), 2, dimnames = list(NULL, c("x", "longer")))))
#-- nq259
print(noquote(matrix(c("a", NA, "ccc", "d"), 2, dimnames = list(NULL, c("x", "longer"))), right = TRUE))
#-- nq260
print(noquote(matrix(rep("abcdefgh", 24), 2)))
#-- nq261
print(noquote(format(c(1.5, 10, 100))))
#-- nq262
print(noquote(format(matrix(c(1.5, 2, 3, 4), 2))))
#-- nq263
noquote(sprintf("%.2f", pi))
#-- nq264
noquote(paste("item", 1:12))
#-- nq265
print(structure("a", class = "noquote"))
#-- nq266
print(structure(c(a = "a"), class = "noquote"))
#-- nq267
v <- c("a", "b")
class(v) <- "noquote"
print(v)
print(attributes(v))
#-- nq268
f <- function(s) noquote(toupper(s)); f("ab")
#-- nq269
x <- noquote(c(a = "x", b = "y z", c = NA))
f <- function(x, ...) UseMethod("f"); f.noquote <- function(x, ...) "nq"; f.default <- function(x, ...) "d"; print(f(noquote("a"))); print(f("a"))
#-- nq270
x <- noquote(c(a = "x", b = "y z", c = NA))
f <- function(x, ...) UseMethod("f"); f.character <- function(x, ...) "chr"; tryCatch(f(noquote("a")), error = function(e) cat(conditionMessage(e), "\n"))
#-- nq271
print(lapply("a", noquote))
#-- nq272
print(do.call(noquote, list("a")))
#-- nq273
print(do.call("noquote", list("a", right = TRUE)))
#-- nq274
print(identical(noquote("a"), noquote("a")))
#-- nq275
print(identical(noquote("a"), "a"))
#-- nq276
print(identical(noquote("a"), noquote("a", TRUE)))
#-- nq277
if (noquote("a") == "a") print("yes")
#-- nq278
print(switch(noquote("a"), a = "one", "other"))
#-- nq279
print(nchar(noquote("abc")))
#-- nq280
print(names(c(noquote(c(a = "x")), b = "y")))
#-- nq281
print(c(noquote("a"), NULL))
#-- nq282
print(c(NULL, noquote("a")))
#-- nq283
print(is.function(noquote))
#-- nq284
print(noquote(c(TRUE, FALSE)))
#-- nq285
print(noquote(character(0)))
#-- nq286
tryCatch({ print(noquote("a"), quote = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- nq287
print(noquote(c("a", "b")), width = 20)
#-- nq288
print(noquote(letters), width = 20)
#-- nq289
print(letters[noquote(2)])
#-- nq290
print(noquote(1:3)[2] == 2)
#-- nq291
print(t(noquote(c(a = "x", b = "y"))))
#-- nq292
W <- noquote(letters[1:4])
dim(W) <- c(2, 2)
print(W)
print(attributes(W))
#-- nq293
W <- noquote(letters[1:4])
W[["k"]] <- "zz"
print(W)
#-- nq294
W <- noquote(letters[1:4])
W <- W[-2]
print(W)
#-- nq295
W <- noquote(letters[1:2])
names(W)[2] <- "n"
print(W)
#-- nq296
W <- noquote(letters[1:2])
W[3:4] <- c("x", "y")
W[1] <- 5
print(W)
#-- nq297
x <- noquote(c(a = "x", b = "y z", c = NA))
y <- noquote(letters[1:4])
print(substr(start = 1, stop = 1, x = y))
#-- nq298
y <- noquote(letters[1:4])
print(sort(decreasing = TRUE, y))
#-- nq299
x <- noquote(c(a = "x", b = "y z", c = NA))
y <- noquote(letters[1:4])
print(sub(x = y, "a", "b"))
#-- nq300
y <- noquote(letters[1:4])
print(gsub(rep = "b", y, pattern = "a"))
#-- nq301
y <- noquote(letters[1:4])
print(substring(first = 1, y, 1))
#-- nq302
y <- noquote(letters[1:4])
print(trimws(which = "left", y))
#-- nq303
x <- noquote(c(a = "x", b = "y z", c = NA))
print(unlist(use.names = FALSE, x))
#-- nq304
y <- noquote(letters[1:4])
print(c(a = "z", y))
#-- nq305
y <- noquote(letters[1:4])
print(c(a = y[1], "z"))
#-- nq306
y <- noquote(letters[1:4])
print(sub(y[1], "b", "abc"))
#-- nq307
print(substr("abc", noquote(1), 2))
#-- nq308
y <- noquote(letters[1:4])
print(paste(1:4, y, sep = noquote("-")))
#-- nq309
y <- noquote(letters[1:4])
print(paste(as.Date("2024-01-02"), y))
#-- nq310
W <- letters[1:3]
names(W) <- noquote(c("p", "q", "r"))
print(W)
print(attributes(W))
#-- nq311
y <- noquote(letters[1:4])
W <- y
names(W) <- letters[4:1]
print(W)
print(attributes(W))
#-- nq312
x <- noquote(c(a = "x", b = "y z", c = NA))
W <- x
dim(W) <- 3
print(W)
print(attributes(W))
#-- nq313
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
W[["k"]] <- "u"
print(W)
print(attributes(W))
print(class(W))
#-- nq314
R <- noquote(c("a", "bbb"), right = TRUE)
W <- R
names(W) <- c("p", "q")
print(W)
print(class(W))
#-- nq315
y <- noquote(letters[1:4])
l <- noquote(c(TRUE, NA))
i <- noquote(1:3)
print(max(y, "zz"))
print(sum(i, 2))
print(any(l))
print(all(l, na.rm = TRUE))
print(which(l))
#-- nq316
print(c(noquote(1:2), 3L))
print(typeof(c(noquote(1:2), 3L)))
print(c(noquote(1:2), noquote("k")))
#-- nq317
y <- noquote(letters[1:4])
print(table(y, y))
print(factor(y, levels = c("b", "a")))
print(factor(y, labels = noquote(LETTERS[1:4])))
#-- nq318
R <- noquote(c("a", "bbb"), right = TRUE)
n <- noquote(c(1.5, NA, 3))
print(format(noquote(c("a", "bbb")), width = 6))
print(format(n, nsmall = 2))
print(rep(R, times = c(2, 1)))
#-- nq319
y <- noquote(letters[1:4])
print(noquote("a") == noquote("a"))
print("a" < noquote("b"))
print(noquote("a") %in% y)
#-- nq320
y <- noquote(letters[1:4])
R <- noquote(c("a", "bbb"), right = TRUE)
print(startsWith(y, noquote("a")))
print(nchar(R))
print(order(y, decreasing = TRUE))
print(match(y, c("b", "a")))
#-- nq321
y <- noquote(letters[1:4])
N <- noquote(matrix(c("a", "a", "b", "b"), 2))
print(cbind(p = y, q = 1:4))
print(cbind(y, 1:4))
print(rbind(y, k = 1:4))
print(cbind(1:4, N[1, 1]))
#-- nq322
x <- noquote(c(a = "x", b = "y z", c = NA))
y <- noquote(letters[1:4])
R <- noquote(c("a", "bbb"), right = TRUE)
l <- noquote(c(TRUE, NA))
i <- noquote(1:3)
print(mean(i))
print(mean(l))
print(lengths(R))
print(as.list(x))
print(sprintf("<%s>", y))
print(sprintf(noquote("%d"), 3L))
#-- nq323
print(noquote(c(a = "x", b = "y"), right = TRUE))
print(noquote(c(a = "x", b = "y"), right = TRUE)["b"])
