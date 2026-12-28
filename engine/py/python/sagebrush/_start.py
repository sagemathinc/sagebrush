"""How the package starts its own Python processes (the session's worker, the MCP server's warm-up, the notebook
kernel): in the person's working folder, but loading only what is installed.  `python -c` and `python -m` put the
working folder first on sys.path; the first statement here takes it off again, before anything is imported.  The same on
every Python (-P is 3.11's), and neither an option nor a variable that the programs a person's code starts would inherit;
PYTHONPATH and the site packages stay as they are."""

import os
import re
import sys
import sysconfig
from importlib.machinery import PathFinder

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


class _Installed:
    """What the package itself imports late (numpy, mpmath and matplotlib, when they are first needed, and what those
    look for) is the installed one or none, never a module of the working folder; the person's own code, imports and
    all, sees the folder as the last entry of sys.path."""

    def __init__(self, here):
        self.here = here

    def find_spec(self, name, path=None, target=None):
        if path is not None or not _asked_by_us():
            return None
        find = PathFinder.find_spec
        spec = find(name, [p for p in sys.path if p != self.here])
        if spec is None and find(name, [self.here]) is not None:
            raise ModuleNotFoundError("Sagebrush needs the module %r for this, and it isn't installed" % name, name=name)
        return spec


def _asked_by_us():
    """Whether the import under way is the package's: of the code that led to it, the innermost that is neither the
    standard library's nor an installed package's is this package's."""
    f = sys._getframe(2)
    while f is not None:
        file = f.f_code.co_filename
        if file.startswith(_PACKAGE):
            if os.path.basename(file) != "_sage_lazy.py":  # (lazy_import imports for whoever uses the name)
                return True
        elif not (file.startswith(_LIBRARIES) or _SITE.search(file)):
            return False
        f = f.f_back
    return False


_PACKAGE = os.path.dirname(os.path.abspath(__file__)) + os.sep
_LIBRARIES = ("<frozen ", *{os.path.join(sysconfig.get_path(k), "") for k in ("stdlib", "platstdlib")})
_SITE = re.compile(r"[\\/](site|dist)-packages[\\/]")


def folder_last():
    """In a process started so, when it is ready for the person's code."""
    if FOLDER_LAST and not getattr(sys.flags, "safe_path", False):
        try:
            here = os.getcwd()
        except OSError:
            return  # (the folder is gone)
        if here not in sys.path:
            sys.path.append(here)
            sys.meta_path.insert(sys.meta_path.index(PathFinder), _Installed(here))
