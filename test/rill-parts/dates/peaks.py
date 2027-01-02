"""The measured peak of the dates part's functions beside what they reserve (design/rill.md §8.5), each on long vectors
of its kinds, and of the functions of Rill that hand on their elements or print a data frame of them: a line of JSON, [label, how, peak, reserved, one byte short, bytes still open].  Run on the host's python3
by test/rill-part-dates.test.ts."""
import gc
import json
import os
import random
import sys
import tracemalloc

# (after the host's own library: lib/decimal.py runs on the engine only)
sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "lib"))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _memguard
from _rill import mem
from _rill.eval import NotSupported, RError
from _rill.base import print_value
from _rill.parse import Parser
from _rill.values import NULL, Lang, RList, sym
from tools import SESSION, BUILTINS, chr_, dbl, factor, int_, lgl

N, rnd = 6000, random.Random(20261226)


def fill(f, n=N): return [f() for _ in range(n)]
def date(v, **more): return type(v)(v.type, v.data, dict(more, **{"class": chr_(["Date"])}))
def span(v, units="hours", **more): return type(v)(v.type, v.data, dict(more, **{"class": chr_(["difftime"]), "units": chr_([units])}))


# (every value an object of its own, as the engine and most programs make them)
day = lambda: float(rnd.randint(-10 ** 5, 10 ** 5))
named = chr_(["n%d" % i for i in range(N)])
d = {"days": date(dbl(fill(day))), "gaps": date(dbl(fill(lambda: None if rnd.random() < .3 else day()))),
     "fractions": date(dbl(fill(lambda: rnd.uniform(-1e5, 1e5)))), "whole": date(int_(fill(lambda: rnd.randint(1000, 10 ** 5)))),
     "named": date(dbl(fill(day)), names=named)}
s = {"spans": span(dbl(fill(lambda: rnd.gauss(0, 100)))), "span gaps": span(dbl(fill(lambda: None if rnd.random() < .3 else rnd.gauss(0, 9)))),
     "span whole": span(int_(fill(lambda: rnd.randint(1000, 10 ** 5)))), "span named": span(dbl(fill(lambda: rnd.gauss(0, 9))), names=named)}
iso = lambda: "%d-%02d-%02d" % (rnd.randint(1900, 2100), rnd.randint(1, 12), rnd.randint(1, 28))
texts = chr_(fill(iso))
one, k, hour = date(dbl([19000.0])), dbl([3.0]), span(dbl([2.0]))
places = int_(fill(lambda: rnd.randint(1, N)))
text = lambda t: chr_([t])
jobs = []
for name, x in d.items():
    jobs += [(f, name, [x]) for f in ("as.Date", "format.Date", "as.character.Date", "print.Date", "weekdays", "months", "quarters", "julian", "summary.Date", "sort.Date",
                                       "diff.Date", "as.list.Date", "mean.Date", "range.Date", "max.Date", "min.Date", "trunc.Date", "round.Date", "c.Date")]
    jobs += [("format.Date", name + " letters", [x, ("format", text("%A, %d %B %Y"))]), ("trunc.Date", name + " month", [x, text("month")]), ("mean.Date", name + " na.rm", [x, ("na.rm", lgl([True]))]),
             ("diff.Date", name + " twice", [x, ("differences", dbl([2.0]))]), ("diff.Date", name + " weeks", [x, ("units", text("weeks"))]), ("sort.Date", name + " down", [x, ("decreasing", lgl([True]))]),
             ("cut.Date", name + " year", [x, text("year")]), ("cut.Date", name + " month", [x, text("month"), ("labels", lgl([False]))]), ("cut.Date", name + " 5", [x, dbl([5.0]), ("labels", lgl([False]))]),
             ("cut.Date", name + " dates", [x, date(dbl([-1e6, 0.0, 50.0, 1e6]))]), ("[.Date", name, [x, places]), ("[<-.Date", name, [x, places, ("value", one)]), ("[<-.Date", name + " many", [x, places, ("value", x)]),
             ("[<-.Date", name + " texts", [x, places, ("value", texts)]), ("[[.Date", name, [x, k]), ("[[<-.Date", name, [x, k, ("value", one)]), ("c.Date", name + " two", [x, x]), ("difftime", name, [x, one]),
             ("difftime", name + " hours", [x, one, ("units", text("hours"))])]
    jobs += [(op + ".Date", name + " number", [x, k]) for op in "+-"] + [("-.Date", name + " date", [x, x]), ("-.Date", name + " span", [x, hour]), ("+.Date", name + " spans", [x, s["spans"]]), ("+.Date", name + " numbers", [dbl(x.data), x])]
    jobs += [(op + ".Date", name + " " + kind, [x, y]) for op in ("==", "<") for kind, y in (("date", x), ("one", one), ("text", text("2020-01-01")), ("texts", texts))]
for name, x in s.items():
    jobs += [(f + ".difftime", name, [x]) for f in ("format", "print", "summary", "sort", "diff", "as.list", "mean", "range", "max", "min", "sum", "trunc", "round", "floor", "abs", "c", "as.double", "-")]
    jobs += [("units", name, [x]), ("units<-", name, [x, ("value", text("days"))]), ("round.difftime", name + " 2", [x, k]), ("signif.difftime", name, [x, k]), ("format.difftime", name + " digits", [x, ("digits", k)]),
             ("as.double.difftime", name + " mins", [x, ("units", text("mins"))]), ("[.difftime", name, [x, places]), ("[<-.difftime", name, [x, places, ("value", hour)]), ("[<-.difftime", name + " many", [x, places, ("value", span(dbl(fill(lambda: 1.5)), "days"))]),
             ("[[.difftime", name, [x, k]), ("c.difftime", name + " two", [x, span(x.__class__(x.type, x.data), "mins")]), ("sum.difftime", name + " na.rm", [x, ("na.rm", lgl([True]))])]
    jobs += [(op + ".difftime", name + " " + kind, [x, y]) for op in ("+", "-", "<", "==") for kind, y in (("number", k), ("span", span(dbl([2.0]), "mins")), ("spans", span(dbl(fill(lambda: 1.5)), "days")))]
    jobs += [(op + ".difftime", name + " number", [x, k]) for op in "*/"]
for form, x in (("%d.%m.%Y", chr_(["%s.%s.%s" % tuple(reversed(t.split("-"))) for t in texts.data])), ("%d %B %Y", chr_(["%d March %d" % (rnd.randint(1, 31), rnd.randint(1, 3000)) for _ in range(N)]))):
    jobs.append(("as.Date", form, [x, text(form)]))
clocks = chr_(fill(lambda: "%d:%02d:%02d" % (rnd.randint(0, 23), rnd.randint(0, 59), rnd.randint(0, 59))))
jobs += [("as.Date", "texts", [texts]), ("as.Date", "factor", [factor(texts)]), ("as.Date", "numbers", [dbl(fill(day)), ("origin", text("1899-12-30"))]), ("as.Date", "bad texts", [chr_(["2024-01-01"] + fill(lambda: "none", N - 1))]),
         ("strftime", "texts", [texts, text("%d/%m")]), ("as.difftime", "texts", [clocks]), ("as.difftime", "numbers", [dbl(fill(day)), ("units", text("mins"))]), ("difftime", "texts", [texts, text("2020-01-01")]),
         ("difftime", "numbers", [dbl(fill(day)), dbl([1.0])])]
# (a wide field; a format for each value, all the same or all different; one long format)
alike, unlike = chr_(["%d.%m.%Y"] * N), chr_(["%%Y-%%m-%%d %d" % i for i in range(N)])
for name, form in (("a wide field", text("%2000Y")), ("wide fields in turn", chr_(["%Y", "%900d %900m", "%c"])), ("words beyond ASCII", text("é" * 200 + "%d")),
                   ("letters beyond 16 bits", text("\U0001f600" * 100)), ("a format for each", alike), ("another format for each", unlike), ("a long format", text("%d" * 900))):
    jobs.append(("format.Date", name, [d["whole"], ("format", form)]))
jobs += [("as.Date", "a format for each", [chr_(["31.01.2024"] * N), alike]), ("as.Date", "another format for each", [chr_(["2024-01-31 %d" % i for i in range(N)]), unlike]), ("as.Date", "one text", [text("31.01.2024"), alike]),
         ("as.Date", "a long format", [chr_(["2024-01-31" + "-31" * 600] * N), text("%Y-%m-%d" + "-%d" * 600)]), ("as.difftime", "a format for each", [clocks, chr_(["%H:%M:%S"] * N)]), ("as.difftime", "another format for each", [clocks, chr_(["%%H:%%M:%%S %d" % i for i in range(N)])]),
         ("format.Date", "another format and the zone", [d["whole"], ("format", unlike), ("usetz", lgl([True]))])]
start, long = date(dbl([-3e5])), ("length.out", dbl([float(N)]))
for by in ("day", "2 weeks", "month", "quarter", "year"):
    jobs.append(("seq.Date", by, [start, ("by", text(by)), long]))
jobs += [("seq.Date", "0.5", [start, ("by", dbl([.5])), long]), ("seq.Date", "equal", [start, one, long]), ("seq.Date", "to", [start, date(dbl([-2.8e5]))]), ("seq.Date", "to by month", [start, date(dbl([3e5])), ("by", text("month"))]),
         ("cut.Date", "far apart", [date(dbl([0.0, 1e6])), text("2 days")]), ("cut.Date", "far apart months", [date(dbl([0.0, 5e6])), text("month")])]


# lapply() and kin, whose results are the elements themselves, each with a class of its own; and a data frame's printing
def program(src):
    SESSION.evaluate(Parser(src).statement())


def frame(col): return RList([col], {"names": chr_(["x"]), "class": chr_(["data.frame"]), "row.names": int_(range(1, len(col.data) + 1))})


program("own <- function(v) v")
program("last <- function(a, b) b")
HANDED = {"lapply": lambda x: [(None, x), (None, sym("own"))], "Map": lambda x: [(None, sym("own")), (None, x)],
          "mapply": lambda x: [(None, sym("own")), (None, x), ("SIMPLIFY", lgl([False]))],
          "Reduce": lambda x: [(None, sym("last")), (None, x), ("accumulate", lgl([True]))]}
for f, call in HANDED.items():
    BUILTINS[f] = lambda sess, _, args, f=f, call=call: SESSION.evaluate(Lang(sym(f), call(args[0][1])))
    jobs += [(f, name, [x]) for name, x in (*d.items(), *s.items())]
BUILTINS["%in%"] = lambda sess, _, args: SESSION.evaluate(Lang(sym("%in%"), args))
jobs += [("%in%", name + " " + kind, [x, y]) for name, x in (*d.items(), *s.items()) for kind, y in (("text", text("2020-01-01")), ("itself", x))]
BUILTINS["print a data frame"] = lambda sess, _, args: print_value(SESSION, args[0][1])
jobs += [("print a data frame", name, [frame(x)]) for name, x in (*d.items(), *s.items()) if "named" not in name]

mem.SMALL_BYTES = mem.UNCOUNTED_BYTES = 0
wide_open = lambda: (1 << 40, None)
mem._allowance = wide_open
reserved, enter = [0], mem.Reservation.__enter__


def spy(self):
    r = enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r


mem.Reservation.__enter__ = spy


def measured(f, args):
    gc.collect()
    SESSION.out.clear()
    SESSION.warnings.clear()
    reserved[0] = 0
    tracemalloc.start()
    try:
        BUILTINS[f](SESSION, None, args)
        how = "ran"
    except (NotSupported, RError) as e:
        how = "refused: " + str(e)[:60]
    except _memguard.SagebrushMemoryError:
        how = "no memory"
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return how, peak, reserved[0]


def cut_off(v):
    if isinstance(v, RList):
        return frame(cut_off(v.data[0]))
    return type(v)(v.type, v.data[:5], {} if v.attrs is None else {a: w for a, w in v.attrs.items() if a != "names"}) if v is not NULL and len(v.data) > 9 else v


# (one more of so many processes: "2/4" takes every fourth job, from the second)
part, of = map(int, sys.argv[1].split("/")) if len(sys.argv) > 1 else (1, 1)
out = []
for f, kind, args in jobs[part - 1::of]:
    args = [a if isinstance(a, tuple) else (None, a) for a in args]
    BUILTINS[f](SESSION, None, [(None if n is None else n, cut_off(v)) for n, v in args if n != "length.out"]) if f not in ("seq.Date", "[<-.Date", "[<-.difftime", "[.Date", "[.difftime") and kind != "far apart" else None
    how, peak, need = measured(f, args)
    mem._allowance = lambda: (need - 1 - mem.open_bytes(), None)
    short = measured(f, args)[0]
    mem._allowance = wide_open
    out.append([f + " " + kind, how, peak, need, short, mem.open_bytes()])
print(json.dumps(out))
