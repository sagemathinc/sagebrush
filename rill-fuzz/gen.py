"""Seeded, typed R programs. The JSON tree is also the shrinker's input."""
import argparse
import json
import random
import re
from pathlib import Path

PRELUDE = r'''.rf_stmt <- function(i, expr) {
  cat("\n#", i, " BEGIN\n", sep="")
  cat("\n#", i, " BEGIN\n", sep="", file=stderr())
  signal <- function(kind, cnd) {
    cat("\n#", i, " ", kind, " ", class(cnd)[1], "\n", sep="")
    cat(conditionMessage(cnd), "\n", sep="", file=stderr())
  }
  tryCatch(withCallingHandlers({
    result <- withVisible(eval(expr, envir=.GlobalEnv))
    if (result$visible) print(result$value)
  }, warning=function(w) {
    signal("WARNING", w)
    invokeRestart("muffleWarning")
  }), error=function(e) signal("ERROR", e))
  cat("\n#", i, " END\n", sep="")
  cat("\n#", i, " END\n", sep="", file=stderr())
  invisible(NULL)
}'''

ATOMS = {
    "integer": ["0L", "1L", "-2L", "NA_integer_", ".Machine$integer.max", "-.Machine$integer.max"],
    "double": ["0", "1.25", "-2.5", "NA_real_", "NaN", "Inf", "-Inf", "-0", "1e-12"],
    "logical": ["TRUE", "FALSE", "NA"],
    "character": ['""', '"a"', '"b"', '" a,b "', '"αβ"', '"a\\nb"', '"a.b"', "NA_character_"],
    "complex": ["0i", "1i", "(1+2i)", "-3i", "NA_complex_"],
}
NUM = ["integer", "double"]
GROUP = {"num": NUM, "arith": NUM + ["logical", "complex"], "atomic": list(ATOMS)}
BOOL = ["TRUE", "FALSE"]
N = ["0L", "1L", "2L", "3L", "5L"]
INDEX = ["1L", "2L", "-1L", "0L", "99L", "NA_integer_", "c(TRUE,FALSE)", '"a"', 'c("x","absent")',
         "matrix(c(1L,2L,1L,1L),ncol=2L)"]
REGEX = ['"a"', '"."', '"[ab]+"', '"^a"', '"b$"']
PATH = ['"data"', '".hidden"', '"rows.csv"']
ROW = ["1:3", "3:1", "c(-1,NA,2)", "c(2L,1L,2L)"]
LABELS = ['c("a","b","a")', 'c("b","a",NA)', 'c("b","b","a")']
REGISTRY = {}


def add(operations, *args, fmt=None, result=None, weight=1, **options):
    """$kind draws a typed operand, a list draws a choice, anything else is fixed.
    @0 etc. are positional children, @? renders the selected named arguments.
    """
    for name in operations.split():
        assert name not in REGISTRY
        template = fmt or name + "(" + ", ".join(f"@{i}" for i in range(len(args))) + "@?)"
        REGISTRY[name] = dict(name=name, area=area, args=args, options=options,
                              fmt=template, result=result, weight=weight)


area = "Atomic values"
for kind in ATOMS:
    add(kind, ":" + kind, fmt="@0", result=kind, weight=2)

area = "Arithmetic"
for op in "+ - * / ^ %% %/% == != < <= > >= & | && ||".split():
    arg = "$arith" if op in "+ - * / ^ == !=".split() else "$num"
    if op in ("&", "|", "&&", "||"):
        arg = "$logical"
    add(op, arg, arg, fmt=f"(@0) {op} (@1)", weight=2)
add("!", "$logical", fmt="!(@0)", result="logical")
add("xor", "$logical", "$logical", result="logical")

area = "Vector builtins"
add("c append", "$atomic", "$atomic")
add("seq", ["-2", "0", "3"], ["1", "4", "-1"], **{"length.out": N})
add("seq_len", N, result="integer")
add("seq_along", "$atomic", result="integer")
add("rep", "$atomic", N, each=N)
add("rev unique", "$atomic")
add("sort order", "$num", decreasing=BOOL, **{"na.last": BOOL + ["NA"]})
add("rank", "$num", **{"ties.method": ['"first"', '"min"', '"average"']})
add("duplicated", "$atomic", result="logical", fromLast=BOOL)
add("which", "$logical", result="integer")
add("which.max", "$num", result="integer")
add("cumsum cumprod cummax trunc ceiling abs sqrt exp log", "$num")
add("diff", "$num", lag=["1L", "2L"])
add("range", "$num", **{"na.rm": BOOL})
add("head tail", "$atomic", n=N + ["-1L"])
add("setdiff union intersect match", "$atomic", "$atomic")
add("%in%", "$atomic", "$atomic", fmt="(@0) %in% (@1)", result="logical")
add("ifelse", "$logical", "$atomic", "$atomic")
add("pmin pmax", "$num", "$num", **{"na.rm": BOOL})
add("round signif", "$num", digits=N + ["-2L"])

area = "Indexing"
add("[", "$atomic", INDEX, fmt="(@0)[@1]")
add("[[", "$list", INDEX, fmt="(@0)[[@1]]")
add("$", "$list", ["a", "b", "absent"], fmt="(@0)$@1")
add("matrix[index]", "$matrix", ["matrix(c(1,2,2,1),2)", "matrix(c(1,1,NA,2),2)"], fmt="(@0)[@1]")
add("[<-", "$atomic", INDEX, "$atomic", fmt="{ z <- @0; z[@1] <- @2; z }")
add("names<-", "$atomic", INDEX, "$character", fmt="{ z <- @0; names(z)[@1] <- @2; z }")
add("[[<-NULL", "$list", INDEX, fmt="{ z <- @0; z[[@1]] <- NULL; z }")
add("levels<-", "$factor", ['c("A","B")', 'c("x","x")'], fmt="{ z <- @0; levels(z) <- @1; z }")
add("dim<-", "$num", ["1L", "2L"], fmt="{ z <- @0; dim(z) <- c(@1,length(z)/@1); z }")
add("attr<-", "$atomic", "$character", fmt='{ z <- @0; attr(z,"tag") <- @1; z }')

area = "Strings"
add("paste", "$atomic", "$atomic", sep=['""', '":"'], collapse=['","', '" "'])
add("paste0", "$atomic", "$atomic", collapse=['""', '"-"'])
add("sprintf", ['"%d"', '"%s"', '"%f"', '"%e"', '"%g"', '"%5.2f"', '"%-8s"', '"%% %s"'], "$integer")
add("format", "$atomic", trim=BOOL, digits=["2L", "7L"])
add("formatC", "$num", format=['"f"', '"g"', '"e"'], digits=N)
add("nchar", "$character", type=['"bytes"', '"chars"', '"width"'])
add("substr substring", "$character", N, N, result="character")
add("toupper tolower trimws", "$character", result="character")
add("strsplit", "$character", REGEX, fixed=BOOL)
add("sub gsub", REGEX, ['""', '"X"'], "$character", fixed=BOOL)
add("grepl", REGEX, "$character", fixed=BOOL, result="logical")
add("regmatches", "$character", REGEX, fmt="regmatches(@0, regexpr(@1,@0@?))", fixed=BOOL)
add("startsWith", "$character", ['"a"', '""'], result="logical")
add("rev(strsplit)", "$character", REGEX, fmt="lapply(strsplit(@0,@1@?),rev)", fixed=BOOL)

area = "Factors"
add("factor", "$character", result="factor", levels=['c("a","b")', 'c("b","a")'],
    labels=['c("A","B")', '"v"'], exclude=["NULL", "NA", '"a"'])
add("levels droplevels table as.integer", "$factor")
add("cut", "$num", ["2L", "c(-Inf,0,1,Inf)"], right=BOOL, **{"include.lowest": BOOL})
add("interaction", "$factor", "$factor", drop=BOOL, sep=['"."', '":"'])

area = "Lists"
add("list", "$atomic", "$atomic", fmt="list(a=@0,b=@1)", result="list")
add("nested.list", "$atomic", "$list", fmt="list(a=@0,b=@1)", result="list")
add("[[<-", "$list", INDEX, "$atomic", fmt="{ z <- @0; z[[@1]] <- @2; z }")
add("unlist", "$list", recursive=BOOL, **{"use.names": BOOL})
add("lapply sapply", "$list", ["length", "rev", "is.na"])
add("vapply", "$list", "length", "integer(1)", **{"USE.NAMES": BOOL})
add("mapply Map", ["c", "paste"], "$atomic", "$atomic")
add("Reduce", ["c", "list"], "$list", right=BOOL)
add("Filter", ["is.numeric", "is.character"], "$list")
add("do.call", ['"list"', '"c"'], "$list")
add("rapply", "$list", ["length", "rev"], how=['"list"', '"unlist"'])
add("setNames", "$atomic", "$character")

area = "Matrices and arrays"
add("matrix", "$num", "2L", "2L", result="matrix", byrow=BOOL,
    dimnames=['list(c("r","s"),c("x","y"))', 'list(NULL,c("a","b"))'])
add("dim t", "$matrix")
add("%*%", "$matrix", "$matrix", fmt="(@0) %*% (@1)")
add("rbind cbind", "$num", "$num")
add("apply", "$matrix", ["1L", "2L"], ["sum", "mean", "rev"])
add("rowSums colMeans", "$matrix", **{"na.rm": BOOL})
add("diag", "$matrix", names=BOOL)
add("outer", "$num", "$num", ['"+"', '"*"', '"-"'])
add("array", "$num", ["c(2,2,1)", "c(1,0,3)", "c(2,1,3)"])

area = "Data frames"
add("data.frame", ROW, LABELS, fmt="data.frame(x=@0,g=@1@?)", result="frame", stringsAsFactors=BOOL)
add("df[i,j]", "$frame", INDEX, ["1L", "-1L", '"g"', "1:2"], fmt="(@0)[@1,@2@?]", drop=BOOL)
add("df$x<-", "$frame", ROW, fmt="{ z <- @0; z$x <- @1; z }")
add("subset", "$frame", ["x>1", "g=='a'"], select=["x", "g"])
add("order[]", "$frame", ["x", "g"], fmt="{ z <- @0; z[order(z$@1@?),] }", decreasing=BOOL)
add("merge", "$frame", "$frame", by=['"g"', '"x"'], all=BOOL)
add("aggregate.formula", "$frame", ["sum", "mean"], fmt="aggregate(x~g,@0,@1)")
add("aggregate.by", "$frame", ["sum", "mean"], fmt="{ z <- @0; aggregate(z$x,by=list(z$g),FUN=@1) }")
add("split", "$frame", fmt="{ z <- @0; split(z,z$g@?) }", drop=BOOL)
add("do.call(rbind)", "$frame", "$frame", fmt='do.call("rbind",list(@0,@1))')
add("nrow ncol names", "$frame")
add("head.df", "$frame", fmt="head(@0@?)", n=N)

area = "dplyr"
add("filter", "$frame", ["x>1", "g=='a'"])
add("select", "$frame", ["x", "g", "g,x"])
add("mutate", "$frame", ["x+1", "x*2"], fmt="mutate(@0,y=@1)")
add("arrange", "$frame", ["x", "desc(x)", "g"])
add("summarise", "$frame", ["sum", "mean"], fmt="summarise(group_by(@0,g),y=@1(x))")
add("group_by", "$frame", ["g", "x"])
add("count", "$frame", ["g", "x"], sort=BOOL)
add("left_join", "$frame", "$frame", by=['"g"', '"x"'])
for pipe in ("%>%", "|>"):
    add(pipe, "$frame", ["g", "x"], fmt=f"(@0) {pipe} count(@1)")

area = "Stats"
add("sum mean median var sd prod", "$num", **{"na.rm": BOOL})
add("quantile", "$num", type=[f"{i}L" for i in range(1, 10)], **{"na.rm": BOOL})
add("cor", "$num", "$num", use=['"everything"', '"complete.obs"'])
add("tabulate", "$integer", N)
add("scale", "$num", center=BOOL, scale=BOOL)
add("max min", ["numeric(0)", "integer(0)"], **{"na.rm": BOOL})

area = "RNG"
add("set.seed", N)
for name in ("sample", "sample.int"):
    add(name, ROW if name == "sample" else "3L", N, replace=BOOL, prob=["c(1,2,1)", "c(0,1,1)"])
add("runif", N, min=["0", "-2"], max=["1", "3"])
add("rnorm", N, mean=["0", "-1"], sd=["0", "2"])
add("rbinom", N, N, ["0", "0.25", "1"])
add("rpois", N, ["0", "0.2", "5"])

area = "Dates"
add("as.Date", ['"2000-02-29"', '"1969-12-31"', '"2024-01-31"', "NA_character_"], result="date")
add("seq.Date", "$date", ['"day"', '"week"', '"month"', '"quarter"', '"year"'], N,
    fmt="seq.Date(@0,by=@1,length.out=@2)")
add("format.Date", "$date", ['"%Y-%m-%d"', '"%a %b %j"'], fmt="format(@0,@1)")
add("difftime", "$date", "$date", units=['"days"', '"weeks"', '"hours"'])
add("weekdays months", "$date", abbreviate=BOOL)
add("Date+", "$date", N, fmt="(@0) + @1")
add("Date-", "$date", "$date", fmt="(@0) - (@1)")

area = "Functions and environments"
add("function", N, "$num", fmt="(function(x=@0,...) sum(x,...))(y=@1)")
add("closure", N, "$num", fmt="(function(x) function(y) x+y)(@0)(@1)")
add("local", "$num", fmt="local({ u <- @0; rev(u) })")
add("<<-", N, fmt="local({ u <- 0; h <- function() u <<- @0; h(); u })")
add("Recall", N, fmt="(function(n) if(n<=0) 1 else n*Recall(n-1))(@0)")
add("missing", ["", "1", "NA"], fmt="(function(x=1) missing(x))(@0)")
add("match.arg", ['"a"', '"b"', '"z"'], fmt='match.arg(@0,c("alpha","beta"))')
add("switch", ['"a"', '"b"', "2L"], fmt="switch(@0,a=1,b=2,3)")
for loop in ("repeat", "while", "for"):
    head = {"repeat": "repeat", "while": "while(i<8)", "for": "for(i in 1:8)"}[loop]
    add(loop, N, fmt="{ i <- 0; " + head + " { i <- i+1; if(i==1) next; if(i>@0) break }; i }")
add("on.exit", "$atomic", fmt='(function(x) { on.exit(cat("exit")); x })(@0)')

area = "Conditions"
for name in ("stop", "warning", "message"):
    add(name, ['"oops"', '"a:b"', '"test"'], **({"call.": BOOL} if name != "message" else {}))
add("tryCatch", ['stop("bad")', 'warning("w")', "1L"],
    fmt='tryCatch(@0,error=function(e) 1,warning=function(w) 2,finally=cat("done"))')
add("withCallingHandlers", ['"w"', '"oops"'],
    fmt='withCallingHandlers(warning(@0), warning=function(w) invokeRestart("muffleWarning"))')
add("try", ['stop("bad")', "1L"], fmt="try(@0,silent=TRUE)")
add("stopifnot", "$logical")

area = "Printing"
add("autoprint", "$atomic", fmt="@0")
add("print", "$atomic", quote=BOOL)
add("cat", "$atomic", sep=['""', '"-"', '"\\n"'], fill=BOOL + ["8L"])
add("str", "$list", **{"max.level": N})
add("print.df", "$frame", fmt="print(@0@?)", **{"row.names": BOOL})
for subject in ("atomic", "factor", "frame"):
    add("summary." + subject, "$" + subject, fmt="summary(@0)")

area = "File I/O"
add("writeLines", "$character", PATH, sep=['"\\n"', '"|"'])
add("readLines", PATH, fmt='{ writeLines("a",@0); readLines(@0@?) }', n=N, warn=BOOL)
add("connection", PATH, ["\"a\"", "\"w\""], "$character",
    fmt="{ con <- file(@0,@1); writeLines(@2,con); close(con); con <- file(@0,'r'); lines <- readLines(con); close(con); lines }")
add("cat.file", "$atomic", PATH, fmt="cat(@0,file=@1@?)", append=BOOL)
add("write.csv", "$frame", PATH, **{"row.names": BOOL}, quote=BOOL)
add("read.csv", "$frame", PATH, fmt="{ write.csv(@0,@1,row.names=FALSE); read.csv(@1@?) }", stringsAsFactors=BOOL)
add("saveRDS", "$list", PATH, compress=BOOL)
add("readRDS", "$atomic", PATH, fmt="{ saveRDS(@0,@1); readRDS(@1) }")
add("file", PATH, fmt="{ con <- file(@0); close(con) }")
add("open", PATH, ['"a"', '"w"'], fmt="{ con <- file(@0); open(con,@1); close(con) }")
add("flush", PATH, ['"a"', '"w"'], "$character",
    fmt="{ con <- file(@0,@1); writeLines(@2,con); flush(con); close(con) }")
add("close", PATH, ['"a"', '"w"'], fmt="{ con <- file(@0,@1); close(con) }")
add("file.exists", PATH)
for name in ("file.remove", "unlink"):
    add(name, PATH, fmt='{ writeLines("a",@0); ' + name + '(@0) }')
for name in ("file.rename", "file.copy"):
    add(name, PATH, ['"copy"', '"backup"'], fmt='{ writeLines("a",@0); ' + name + '(@0,@1) }')
add("dir.create", ['"dir"', '"dir/sub"'], recursive=BOOL)
add("list.files", recursive=BOOL, **{"all.files": BOOL})
add("sink", PATH, "$atomic", fmt="{ sink(@0@?); print(@1); sink() }", append=BOOL)


# Expose known result types even when an operation can signal an error.
for kind, names in {
    "logical": "== != < <= > >= & | && || missing file.exists file.remove file.rename file.copy dir.create",
    "integer": "order match nchar as.integer dim nrow ncol tabulate sample.int rbinom rpois",
    "double": "sqrt exp log mean var sd cor runif rnorm",
    "character": "paste paste0 sprintf format formatC sub gsub levels names format.Date weekdays months readLines list.files",
    "factor": "cut interaction",
    "date": "seq.Date Date+",
    "frame": "df$x<- order[] merge do.call(rbind) head.df read.csv",
    "list": "strsplit rev(strsplit) lapply Map Filter split",
    "matrix": "t %*% rbind cbind outer scale",
}.items():
    for name in names.split():
        REGISTRY[name]["result"] = kind


def literal(value, kind=None):
    if not kind:
        if value in BOOL or value == "NA":
            kind = "logical"
        elif re.fullmatch(r"-?\d+L", value):
            kind = "integer"
        elif re.fullmatch(r"-?[\d.]+", value):
            kind = "double"
        elif value.startswith('"') and value.count('"') == 2:
            kind = "character"
    return {"value": value, "type": kind}


class Generator:
    def __init__(self, seed):
        self.rng = random.Random(seed)
        self.live = {}
        self.may_be_unbound = set()

    def argument(self, spec):
        if isinstance(spec, list):
            return literal(self.rng.choice(spec))
        if spec.startswith(":"):
            kind = spec[1:]
            length = self.rng.choice([0, 1, 1, 2, 3, 4, 5])
            return {"type": kind, "vector": [literal(self.rng.choice(ATOMS[kind]), kind)
                                             for _ in range(length)]}
        if not spec.startswith("$"):
            return literal(spec)
        kind = spec[1:]
        kinds = GROUP.get(kind, [kind])
        matches = [v for v, t in self.live.items() if t in kinds]
        if matches and self.rng.random() < .95:
            name = self.rng.choice(matches)
            return {"var": name, "type": self.live[name], "guard": name in self.may_be_unbound}
        kind = self.rng.choice(kinds)
        constructor = {"date": "as.Date", "frame": "data.frame"}.get(kind, kind)
        return self.draw(constructor)

    def draw(self, name):
        op = REGISTRY[name]
        return {"op": name, "type": op["result"], "fmt": op["fmt"],
                "args": [self.argument(a) for a in op["args"]],
                "options": {k: self.argument(a) for k, a in op["options"].items()
                            if self.rng.getrandbits(1)}}

    def choose(self, files):
        pool = [op for op in REGISTRY.values() if (op["area"] == "File I/O") == files]
        return self.rng.choices([op["name"] for op in pool], [op["weight"] for op in pool])[0]

    def program(self):
        rng = self.rng
        files = rng.randrange(4) == 0
        size = rng.randint(5, 25)
        first_file = rng.randint(1, min(3, size - 1)) if files else None
        body = []
        for i in range(size):
            if i == 0:
                name = rng.choice(list(ATOMS) + ["list", "matrix", "data.frame", "as.Date"])
            else:
                name = self.choose(i == first_file or (files and rng.random() < .25))
            expr = self.draw(name)
            stmt = {"expr": expr}
            if expr["type"] and (not i or rng.random() < .85):
                var = f"v{i}"
                stmt["bind"] = var
                self.live[var] = expr["type"]
                # Only the fixed atomic literal constructors are total. Even
                # a typed call (e.g. factor with invalid labels) can fail.
                if name not in ATOMS:
                    self.may_be_unbound.add(var)
            if REGISTRY[name]["area"] == "RNG" and name != "set.seed":
                stmt["seed"] = rng.randrange(1, 1000000)
            body.append(stmt)
        return body


def generate(seed):
    return Generator(seed).program()


def walk(expr):
    yield expr
    for child in expr.get("vector", []) + expr.get("args", []) + list(expr.get("options", {}).values()):
        yield from walk(child)


def operations(body):
    return [node["op"] for stmt in body for node in walk(stmt["expr"]) if "op" in node]


def render_expr(expr):
    if "var" in expr:
        return expr["var"]
    if "value" in expr:
        return expr["value"]
    if "vector" in expr:
        parts = [render_expr(v) for v in expr["vector"]]
        if not parts:
            return expr["type"] + "(0)"
        return parts[0] if len(parts) == 1 else "c(" + ", ".join(parts) + ")"
    args = [render_expr(a) for a in expr["args"]]
    options = ", ".join(k + "=" + render_expr(v) for k, v in expr["options"].items())
    if options and args:
        options = ", " + options
    return re.sub(r"@(\d+|\?)", lambda m: options if m[1] == "?" else args[int(m[1])], expr["fmt"])


def units(body):
    attached = False
    for stmt in body:
        expr = stmt["expr"]
        line = render_expr(expr)
        if "bind" in stmt:
            line = stmt["bind"] + " <- " + line
        if "seed" in stmt:
            line = "{ set.seed(%d); %s }" % (stmt["seed"], line)
        needed = sorted({n["var"] for n in walk(expr) if n.get("guard")})
        if needed:
            guard = " && ".join(f'exists("{name}")' for name in needed)
            line = f"if ({guard}) {line} else invisible(NULL)"
        if not attached and any(REGISTRY[n["op"]]["area"] == "dplyr" for n in walk(expr) if "op" in n):
            line = "{ suppressPackageStartupMessages(library(dplyr)); " + line + " }"
            attached = True
        yield expr.get("op", expr["type"]), line


# File operations that only read or inspect: refusing one can't leave a file unwritten.
READ_ONLY_FILE_OPS = {"file.exists", "list.files", "readLines", "read.csv", "readRDS"}
# R calls that can create or change a file, matched in the rendered statement
# (templated blocks carry their code as text, so the AST alone can miss them).
# file() alone only makes a connection object: it writes only when opened for
# writing or appending, file("x", "w") / file("x", open = "a") or open(con, "w") (#15184).
WRITER = re.compile(r"(?<![\w.])(?:writeLines|writeBin|write\.csv|write\.table|saveRDS|save|sink|"
                    r"file\.copy|file\.rename|file\.create|file\.append|dir\.create)\s*\(|"
                    r"(?<![\w.])file\s*\([^()]*,\s*(?:open\s*=\s*)?\"[wa]|"
                    r"(?<![\w.])open\s*\(\s*[\w.]+\s*,\s*(?:open\s*=\s*)?\"[wa]|"
                    r"(?<![\w.])cat\s*\(.*\bfile\s*=")
LITERAL = re.compile(r'"((?:[^"\\]|\\.)*)"')


def file_writes(line):
    """The paths a statement may write: its string literals if it calls a writing
    file operation, {"*"} if it does with no literal path, else nothing."""
    if not WRITER.search(line):
        return set()
    return set(LITERAL.findall(line)) or {"*"}


def dataflow(body):
    """Per unit: (names it binds, earlier names it reads, paths it may write)."""
    return [({stmt["bind"]} if "bind" in stmt else set(),
             {n["var"] for n in walk(stmt["expr"]) if "var" in n},
             file_writes(line))
            for stmt, (_, line) in zip(body, units(body))]


def render(body):
    lines = [PRELUDE]
    for i, (_, line) in enumerate(units(body), 1):
        lines.append(f".rf_stmt({i}, quote({line}))")
    return "\n".join(lines) + "\n"


def save(path, seed, body):
    path.write_text(render(body), encoding="utf-8")
    path.with_suffix(".ops.json").write_text(json.dumps(operations(body)) + "\n")
    path.with_suffix(".ast.json").write_text(json.dumps(dict(seed=seed, body=body)) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--registry", action="store_true")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--count", type=int, default=1)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.registry:
        print(json.dumps(list(REGISTRY.values()), indent=2))
        return
    if args.out is None or args.count < 1:
        parser.error("supply --out and a positive --count")
    args.out.mkdir(parents=True, exist_ok=True)
    for i in range(args.count):
        seed = args.seed + i
        save(args.out / f"{args.seed}-{i}.R", seed, generate(seed))


if __name__ == "__main__":
    main()
