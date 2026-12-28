"""The join of the dates part: the order in which arguments are evaluated, the arguments that aren't evaluated at all,
what the join decided (rill-tests/basis/dates/BASIS.md, J1 to J5), and the part's names (test/rill-part-dates.test.ts)."""
import json
import os

import tools
from _rill.parts import FUNCTIONS, METHODS
from _rill.parts.dates import joined, rdates
from tools import NotSupported

HERE = os.path.dirname(os.path.abspath(__file__))
count, failed = 0, []


def ok(what, got, want):
    global count
    count += 1
    if got != want:
        failed.append((what, got, want))


def shows(src):
    try:
        return tools.run_program(src)
    except NotSupported as e:
        return "REFUSED " + str(e)


# J2: programs whose arguments say their names, and the names in the order R 4.5.3 evaluated them
SAY = """p <- function(w, v) { cat(w, ""); v }
d <- as.Date("2024-03-15"); e <- as.Date("2024-01-31"); s <- as.difftime(90, units = "mins")
"""
with open(os.path.join(HERE, "orders.json")) as f:
    orders = json.load(f)
for call, words in orders:
    ok(call, shows(SAY + "r <- " + call).split("\n")[0].split(), words.split())
# (the methods that can be called by their full name: the order of the generic's calls, whose first argument R's generic asks for)
for call, words in (
        ('seq.Date(from = p("from", d), by = p("by", "month"), length.out = p("length.out", 3))', "from length.out by"),
        ('seq.Date(from = p("from", e), to = p("to", d), by = p("by", "month"))', "from by to"),
        ('seq.Date(from = p("from", e), to = p("to", d), length.out = p("length.out", 3))', "from length.out to"),
        ('seq.Date(from = p("from", e), by = p("by", "week"), along.with = p("along.with", 1:3))', "from along.with by"),
        ('seq.Date(to = p("to", d), by = p("by", "week"), length.out = p("length.out", 3))', "to length.out by"),
        ('cut.Date(breaks = p("breaks", "month"), x = p("x", c(d, e)))', "x breaks"),
        ('cut.Date(right = p("right", FALSE), start.on.monday = p("start.on.monday", FALSE), labels = p("labels", FALSE), breaks = p("breaks", "week"), x = p("x", c(d, e)))',
         "x breaks start.on.monday labels right")):
    ok(call, shows(SAY + "r <- " + call).strip(), words)

# J1: today's date is asked for only where a part of the date is missing, and is refused then
for src, want in (('as.Date("2024 60", "%Y %j")', '[1] "2024-02-29"'), ('as.difftime("1:30:00")', "Time difference of 1.5 hours"), ('as.Date(NA_character_, "%d")', "[1] NA"),
                  ('as.Date("x", "%d")', "[1] NA"), ('as.Date("2024-05", "%Y-%m")', "[1] NA")):
    ok(src, shows(src), want)
for src in ('as.Date("12", "%d")', 'as.Date("2024", "%Y")', 'as.Date("05-12", "%m-%d")', "Sys.Date()"):
    ok(src, "clock is nondeterministic" in shows(src), True)

# R's seq() asks the first argument alone for its class (R 4.5.3 gives errors or bare numbers for these); without a step
# and with two values it is answered as R does
ok("a number's seq() from a date", shows('d <- as.Date("2024-01-01"); seq(3, from = d, length.out = 2)'), "[1] 19723     3")
for src in ('seq("week", from = d, to = d + 9)', 'seq(length.out = 2, from = d, by = "day")', "seq(0, d, length.out = 3)"):
    got = shows(SAY + src)
    ok(src, got.startswith(("REFUSED", "Error")), True)
ok("the end first", shows(SAY + 'seq(to = d, by = "day", length.out = 2)'), '[1] "2024-03-14" "2024-03-15"')

# J4: default labels of n intervals, where each begins with a date of x, in their order
D = 'd <- as.Date("2024-01-01"); '
ok("labels", shows(D + "levels(cut(d + 0:8, 4))"), '[1] "2024-01-01" "2024-01-03" "2024-01-05" "2024-01-07"')
for x in ("d + 0:9, 4", "d + c(8, 0, 2, 4, 6), 4", "d + c(0, 9), 3"):
    ok(x, shows(D + "cut(%s)" % x).startswith("REFUSED"), True)
    ok(x + ", labels", shows(D + "length(cut(%s, labels = FALSE))" % x)[:3], "[1]")

# an assignment to a place that no vector has is an error, and max = Inf prints everything
ok("a place too far", shows(SAY + "x <- c(d, e); x[1e308] <- d"), "Error: a place beyond 2^52 can't be assigned")
ok("max = Inf", shows(SAY + "print(c(d, e), max = Inf)"), '[1] "2024-03-15" "2024-01-31"')
ok("along.with = NULL", shows(SAY + "length(seq(d, by = 1, along.with = NULL))"), "[1] 0")

# J8: beyond the integer years R has a missing or another date, so it is refused; just inside, R's value
for x in ('seq(d, by = "2147481628 years", length.out = 2)', 'seq(d, by = "2147483647 months", length.out = 3)', 'seq(to = d, by = "715827883 quarters", length.out = 2)',
          'seq(as.Date(784351576776), by = "month", length.out = 2)', "as.character(as.Date(784351576777))", "quarters(as.Date(784351576777))",
          'trunc(as.Date(784351576777), "month")', 'cut(as.Date(784351576776), "month")'):
    ok(x, shows(D + x).startswith("REFUSED"), True)
D = 'd <- as.Date("2020-01-31"); '
ok("the longest step", shows(D + 'print(as.numeric(seq(d, by = "2147483647 months", length.out = 2)), digits = 15)'), "[1]       18292 65362709620")
ok("the last day", shows(D + "c(format(as.Date(784351576776)), weekdays(as.Date(784351576776)))"), '[1] "2147483647-12-31" "Tuesday"         ')
ok("a day later", shows(D + 'print(as.numeric(seq(as.Date(784351576776), by = "day", length.out = 2)), digits = 15)'), "[1] 784351576776 784351576777")

ok("after the last year", shows("x <- as.Date(c(0, 784351576777)); x; weekdays(x); format(x, '%d')"), '[1] "1970-01-01" NA          \n[1] "Thursday" NA        \n[1] "01" NA  ')
# J11: inside with() an error names its call
ok("with()", shows('with(list(x = "q"), as.Date(x))').startswith("Error"), True)

# J12: what R answers and Rill can't is refused, never answered with other numbers; and data.frame() doesn't recycle a difference
for src in ('seq(as.difftime(1, units = "days"), as.difftime(48, units = "hours"), length.out = 2)', "factor(as.Date(c(1, Inf)))",
            'library(dplyr, warn.conflicts = FALSE); tibble(a = as.difftime(1:2, units = "days"))',
            'library(dplyr, warn.conflicts = FALSE); glimpse(tibble(a = as.difftime(c(1, NA), units = "days")))'):
    ok(src, shows(src).startswith("REFUSED"), True)
ok("a difference in data.frame()", shows('data.frame(g = c("a", "b"), x = as.difftime(3, units = "days"))'), "Error: arguments imply differing number of rows: 2, 1")

# no value as an end of seq() is R's error, which tryCatch() catches
for call, end in (("seq(s, NULL, length.out = 3)", "to"), ("seq(NULL, s, length.out = 3)", "from"), ("seq(s, NULL)", "to"), ("seq(NULL, s)", "from"), ("seq(s, NULL, length.out = 1)", "to"),
                  ("seq(s, NULL, by = 1)", "to"), ("seq(s, NULL, along.with = 1:3)", "to"), ("seq(NULL, as.Date(1), length.out = 3)", "from"), ("seq(s, s[0], length.out = 3)", "to")):
    ok(call, shows('s <- as.Date(1) - as.Date(0); tryCatch(%s, error = function(e) cat(conditionMessage(e)))' % call), "'%s' must be of length 1" % end)
for end in ('"a"', "list(3)", "1i", "quote(x)", "list()"):
    ok(end, shows("s <- as.Date(1) - as.Date(0); seq(s, %s, length.out = 3)" % end).startswith("REFUSED"), True)
# the name of an array's one extent stands over the values, and missing ones show (R prints the same of array(c(1.5, -Inf, NA), 3, list(k = c("a", "b", "c"))))
ok("a name over the values", shows('d <- as.Date(0) + (table(k = c("a", "b", "c")) * 0 + c(1.5, -Inf, NA)); d - as.Date(0)'), "Time differences in days\nk\n   a    b    c \n 1.5 -Inf   NA ")
# J15: many formats at once, each used where it stands, and an error in any of them is found
ok("formats", shows('t <- paste0("2024-01-", 10:40, "/", 1:31); f <- paste0("%Y-%m-%d/", 1:31); x <- as.Date(t, f); x[c(1, 22, 23)]; format(x[1:3], c("%d", NA, "%m")[c(1, 3)])'),
   '[1] "2024-01-10" "2024-01-31" NA          \n[1] "10" "01" "12"')
ok("a format in turn", shows('nchar(format(as.Date(0:3), c("%300Y %300m", "%d")))'), "[1] 601   2 601   2")

# D10: finite is taken before the first difference alone, and recursive never (R stops too)
SPANS = 'u <- as.difftime(c(3, 1), units = "hours"); d <- as.Date(c(3, 1)); '
for call in ("range(u, finite = TRUE)", "range(finite = TRUE, u, finite = TRUE)", "range(finite = NA, u)", "max(u, finite = TRUE)", "range(recursive = TRUE, u)", "range(recursive = NULL, u)",
             "range(1, u, recursive = TRUE)", "range(recursive = TRUE, d)", "range(recursive = TRUE, 1, 5)", "range(1, 5, recursive = FALSE)", 'range("b", recursive = TRUE)', "range(u, use.names = FALSE)"):
    ok(call, shows(SPANS + call).startswith("Error"), True)
ok("a range of none, beside its two warnings", shows(SPANS + "range(finite = TRUE, u - NA)"), "Time differences in hours\n[1]  Inf -Inf")

# J9: rev() is Rill's own
ok("rev", shows(D + 'x <- rev(c(a = d, b = NA)); x; rev(as.difftime(c(1, 3), units = "hours"))'), '           b            a \n          NA "2020-01-31" \nTime differences in hours\n[1] 3 1')

# joined.py and the part's table have the same names, and each is found
ok("names", set(joined.JOINED), set(rdates.FUNCTIONS))
for name in joined.JOINED:
    ok(name, name in FUNCTIONS or name in METHODS, True)
# the days a text stands for, for the part that assigns
ok("helper", joined.helper("text_to_date")(["2024-02-29", None, "2024-02-30"]), [19782.0, None, None])

for what in failed[:12]:
    print("FAILED", str(what)[:400])
print("the join: %d of %d pass" % (count - len(failed), count))
