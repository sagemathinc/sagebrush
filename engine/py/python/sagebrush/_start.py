"""How the package starts its own Python processes (the session's worker, the MCP server's warm-up, the notebook
kernel): in the person's working folder, but loading only what is installed.  `python -c` and `python -m` put the
working folder first on sys.path; the first statement here takes it off again, before anything is imported.  The same on
every Python (-P is 3.11's), and neither an option nor a variable that the programs a person's code starts would inherit;
PYTHONPATH and the site packages stay as they are."""

import os
import sys

OWN = "import sys; sys.path[:1] == [''] and sys.path.pop(0); "

# The person's own modules in the working folder can be imported by their code: the folder goes last on sys.path, once
# the process has loaded what it needs (False: not at all).
FOLDER_LAST = True


def code(src):
    """The interpreter's arguments that run `src`."""
    return ["-c", OWN + src]


def module(name, *args):
    """The interpreter's arguments that run the installed module `name`, as `-m name args` does."""
    return code("import runpy; runpy.run_module(%r, run_name='__main__', alter_sys=True)" % name) + list(args)


def folder_last():
    """In a process started so, when it is ready for the person's code."""
    if FOLDER_LAST and not getattr(sys.flags, "safe_path", False):
        try:
            here = os.getcwd()
        except OSError:
            return  # (the folder is gone)
        if here not in sys.path:
            sys.path.append(here)
