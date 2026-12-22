"""Rill counterpart of .rf_stmt. Executed by the Sagebrush CLI in Python mode.

Rill lacks withVisible, eval in .GlobalEnv and calling handlers. Its prompt
already evaluates and autoprints in a single session and survives refusals,
which are outside even Rill's tryCatch. Keep that interpreter and its gates.
"""
import sys
import time

import _rill


def boundary(kind):
    line = "\n#%d %s\n" % (i, kind)
    sys.stdout.write(line)
    sys.stderr.write(line)


def warning(message, call=None, *, caller=None):
    # (the session's warn signature: warning() passes the frame it names as caller)
    print("\n#%d WARNING simpleWarning" % i)
    sys.stderr.write(message + "\n")


_rill.host_shows_figures(console=True)
_rill.host_shows_errors()
_rill.session().warn = warning
sys.stderr.write("#rf-ready %s\n" % time.time())
for i, source in enumerate(statements, 1):
    boundary("BEGIN")
    if _rill.run_cell(source):
        print("\n#%d ERROR simpleError" % i)
        sys.stderr.write(_rill.cell_error()[0] + "\n")
    boundary("END")
