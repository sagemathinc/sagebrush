# The help texts of library(units) (lib/_rill/parts/units/help.py): every function has one, and every example runs.
# Run by test/rill-units.test.ts; prints "ok" and counts, or each failure.
import _rill
from _rill.parts.units import help, joined

failures, topics, count = [], set(), 0
for text in help.TEXTS.split("\n== ")[1:]:
    names, _, body = text.partition("\n")
    topics |= set(names.split())
    lines = [l[2:] for l in body.split("\n") if l.startswith("> ")]
    count += len(lines)
    r = _rill.run_cases([[0, "library(units)\n" + "\n".join(lines) + "\n"]])[0]
    if r["status"] or r["stderr"]:
        failures.append("%s: %s" % (names, r["stderr"]))
failures += ["no help: " + n for n in list(joined.FUNCTIONS) + ["unitless", "units-package"] if n not in topics or not help.topic(n)]
print("\n".join(failures) or "ok: %d topics, %d lines of examples" % (len(topics), count))
