"""The texts library(dplyr) and library(tidyverse) write to stderr, from what is attached (packages.py calls these
once the package is attached).

dplyr 1.2.1 on R 4.5.3 (recorded as a black box): a blank line, "Attaching package: ‘dplyr’", a blank line, then
for each package on the search path whose objects dplyr masks, "The following objects are masked from
‘package:stats’:", a blank line, the names indented by four spaces and a blank line.  Only names Rill's dplyr
exports are listed: a name dplyr has and Rill doesn't yet masks nothing.

tidyverse 2.0.0's banner is ruled to list only the core packages Rill provides (rlead, Dec 7 2026), with one line
naming those it doesn't yet, and its conflicts for the names Rill's packages mask: a KNOWN difference from R, whose
banner lists all nine (rill-tests/dplyr/KNOWN).
"""

from .. import library, packages

# (R 4.5.3 + dplyr 1.2.1: the names dplyr exports that stats and base also have)
MASKED = (("stats", ("filter", "lag")), ("base", ("intersect", "setdiff", "setequal", "union")))
CORE = ("dplyr", "forcats", "ggplot2", "lubridate", "purrr", "readr", "stringr", "tibble", "tidyr")
RULE = "─"


def _exports(sess, name):
    return library.namespace(sess, name).entries


def dplyr_startup(sess):
    exports = _exports(sess, "dplyr")
    out = ["\nAttaching package: ‘dplyr’\n\n"]
    for pkg, names in MASKED:
        masked = [n for n in names if n in exports]
        if not masked:
            continue
        out.append("The following object%s masked from ‘package:%s’:\n\n" %
                   (" is" if len(masked) == 1 else "s are", pkg))
        out.append("    " + ", ".join(masked) + "\n\n")
    return "".join(out)


def _rule(left, right, width):
    """"── left ───…─── right ──", width characters."""
    head = RULE * 2 + " " + left + " "
    tail = (" " + right + " " + RULE * 2) if right else ""
    return head + RULE * max(width - len(head) - len(tail), 0) + tail


def tidyverse_startup(sess):
    width = sess.options["width"]
    have = [p for p in CORE if p in packages.PACKAGES]
    missing = [p for p in CORE if p not in packages.PACKAGES]
    for p in ("tibble", "tidyr", "dplyr", "ggplot2"):
        if p in have:
            library.attach(sess, p)
    lines = [_rule("Attaching core tidyverse packages", "tidyverse 2.0.0", width)]
    versions = {p: packages.PACKAGES[p].version or "" for p in have}
    nw = max(len(p) for p in have)
    vw = max(len(versions[p]) for p in have)
    cells = ["✔ " + p.ljust(nw) + " " + versions[p].ljust(vw) for p in have]
    rows = (len(cells) + 1) // 2
    for r in range(rows):
        right = cells[r + rows] if r + rows < len(cells) else ""
        lines.append(cells[r] + "     " + right)
    if missing:
        lines.append("ℹ Not available in Sagebrush yet: " + ", ".join(missing))
    conflicts = []
    for pkg in have:
        exports = _exports(sess, pkg)
        for base_pkg, names in MASKED[:1]:
            for n in names:
                if n in exports:
                    conflicts.append((pkg, n, base_pkg))
    seen, uniq = set(), []
    for c in conflicts:
        if c[1] not in seen:
            seen.add(c[1])
            uniq.append(c)
    if uniq:
        lines.append(_rule("Conflicts", "tidyverse_conflicts()", width))
        lw = max(len("%s::%s()" % (p, n)) for p, n, _ in uniq)
        for p, n, b in uniq:
            lines.append("✖ " + ("%s::%s()" % (p, n)).ljust(lw) + " masks %s::%s()" % (b, n))
        lines.append("ℹ Use the conflicted package (<http://conflicted.r-lib.org/>) to force all conflicts to "
                     "become errors")
    return "\n".join(lines) + "\n"
