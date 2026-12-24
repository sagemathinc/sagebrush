"""The names Rill holds that are in R 4.5.3's base package, not another of its packages (catalog/rill/upstream.txt and
upstream-more.txt): what a lookup that reaches only base finds (envs.py).  A name missing here is refused there."""

BASE = frozenset("""
  ! != $ $<- %% %*% %/% %in% %o% %x% & && ( * + - .GlobalEnv .Machine .Platform .pretty / : < <- <<- <= = == > >= Arg
  Conj Exec F Filter I Im LETTERS Map Mod R.Version R.home R.version R.version.string RNGkind Re Recall Reduce
  Sys.Date Sys.getenv Sys.getlocale Sys.setenv Sys.sleep Sys.time Sys.unsetenv T Tailcall [ [<- [[ [[<- ^ abs acos all
  all.equal all.vars any apply array arrayInd as.Date as.character as.complex as.double as.environment as.factor
  as.integer as.list as.logical as.numeric as.ordered as.raw as.table as.vector asin assign atan attach attr baseenv
  basename break bzfile c callCC capabilities casefold cat cbind ceiling character chol chol2inv choose class close
  col colMeans colSums
  colnames colnames<- commandArgs complex computeRestarts conditionCall conditionMessage cos cospi crossprod cummax
  cummin cumprod cumsum cut data.frame delayedAssign det detach diag diff difftime dim dim<- dimnames dimnames<-
  dirname do.call double droplevels duplicated eapply emptyenv endsWith environment environmentName errorCondition
  exists exp expm1 factor factorial fifo file file.exists file.path floor for force format format.Date format.pval
  formatC function gamma get get0 geterrmessage gl globalenv gzcon gzfile identical identity if ifelse inherits
  intToUtf8 integer interactive intersect inverse.rle invisible invokeRestart is.array is.character is.complex
  is.double is.element is.environment is.factor is.finite is.function is.infinite is.integer is.list is.logical is.na
  is.nan is.null is.numeric is.ordered is.table is.vector isFALSE isTRUE julian kronecker l10n_info labels lapply
  length letters levels library list list2env local log log10 log1p log2 logical lower.tri ls make.names make.unique
  mapply match match.arg match.call matrix max max.col mean merge message mget min missing month.abb month.name months
  names names<- nargs nchar ncol new.env next nlevels noquote nrow numeric on.exit options order ordered outer
  parent.env parent.frame paste paste0 path.expand pi pipe plot pos.to.env pretty prettyNum print proc.time prod
  prop.table proportions quote range rank rapply raw rbind readLines rep rep_len repeat require return rev rle rm
  round row rowMeans rowSums rownames rownames<- sample sample.int sapply scan search searchpaths seq seq_along
  seq_len set.seed setdiff sign signalCondition signif simpleCondition simpleError simpleMessage simpleWarning sin
  sinpi solve sort sprintf sqrt startsWith stderr stdout stop stopifnot strftime strtrim subset substr substring sum
  summary suppressPackageStartupMessages suppressWarnings switch sys.nframe sys.on.exit system.time t table tan tanpi
  tcrossprod tempdir tempfile textConnection tolower topenv toupper transform trimws trunc try tryCatch typeof union
  unique units unlist unz upper.tri url utf8ToInt vapply version warning warningCondition warnings weekdays which
  which.max which.min while with withCallingHandlers withRestarts writeLines xzfile zapsmall zstdfile { | || ~
""".split())
