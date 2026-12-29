"""How the package starts its own Python processes (the session's worker, the MCP server's warm-up, the notebook
kernel): in the person's working folder, but loading only what is installed.  `python -c` and `python -m` put the
working folder first on sys.path; the first statement here takes it off again, before anything is imported.  The same on
every Python (-P is 3.11's), and not an option that the programs a person's code starts would inherit.  A PYTHONPATH with
an empty part (PYTHONPATH=$PYTHONPATH:/x) or a dot names the working folder too: the processes are started with an
environment without those parts, and the programs their code starts get the same.  What else PYTHONPATH names, a folder
written out in full included, and the site packages stay as they are."""

import importlib
import os
import site
import sys
import sysconfig
from importlib.machinery import PathFinder

OWN = "import sys; sys.path[:1] == [''] and sys.path.pop(0); "

# The person's own modules in the working folder can be imported by their code: the folder goes last on sys.path, once
# the process has loaded what it needs (False: not at all).
FOLDER_LAST = True

# What the standard library's own files look for and hasn't on any system of today, beside sys.stdlib_module_names
# (Jython's, old Windows modules)
_ELSEWHERE = {"org", "java", "vms_lib", "_winreg", "_wmi", "win32api", "win32con", "win32evtlog", "win32evtlogutil", "Mailman"}


def environment():
    """The environment these processes are started with."""
    env = dict(os.environ)
    if "PYTHONPATH" in env:
        keep = [p for p in env["PYTHONPATH"].split(os.pathsep) if os.path.normpath(p) != "."]
        env["PYTHONPATH"] = os.pathsep.join(keep)
        if not keep:
            del env["PYTHONPATH"]
    return env


def code(src):
    """The interpreter's arguments that run `src`."""
    return ["-c", OWN + src]


def module(name, *args):
    """The interpreter's arguments that run the installed module `name`, as `-m name args` does."""
    return code("import runpy; runpy.run_module(%r, run_name='__main__', alter_sys=True)" % name) + list(args)


class _Installed:
    """What the package itself imports late (numpy, mpmath and matplotlib, when they are first needed, and what those
    look for) is the installed one or none, never a module of the working folder, and so is what the standard library's
    own files look for and only have on another system; the person's own code, imports and all, sees the folder as the last entry of
    sys.path."""

    def __init__(self, here):
        self.here = here
        self.installed = any(_same(here, d) for d in _libraries())

    def find_spec(self, name, path=None, target=None):
        if path is not None:
            return None
        ours, library = _asker()
        if not ours and not (library and (name in sys.stdlib_module_names or name in _ELSEWHERE)):
            return None
        find = PathFinder.find_spec
        spec = find(name, [p for p in sys.path if self.installed or not _same(p, self.here)])
        if spec is None and find(name, [self.here]) is not None:
            raise ModuleNotFoundError("Sagebrush needs the module %r for this, and it isn't installed" % name if ours
                                      else "No module named %r" % name, name=name)
        if ours and spec is not None:
            _FOR_US.add(os.path.normcase(name))
        return spec


def _asker():
    """Who asks for the import under way: whether it is the package (of the code that led to it, the innermost that is
    neither the standard library's nor an installed package's), and whether it is a library at all that asks directly.
    A lazy import's name is asked for by whoever made it, whoever uses it first."""
    f, library = sys._getframe(2), None
    while f is not None:
        file = f.f_code.co_filename
        if not (file.startswith("<frozen importlib") or file == importlib.__file__):  # (import_module: its caller asks)
            own = file.startswith(_PACKAGE)
            where, ours = ("installed", True) if own else _where(file)
            library = bool(where) if library is None else library
            if own and os.path.basename(file) == "_sage_lazy.py":
                if f.f_code.co_name == "_get":
                    made = str(f.f_locals["self"]._home.get("__file__")).startswith(_PACKAGE)
                    return made, made
            elif own:
                return True, library
            elif not ours:
                return False, library
        f = f.f_back
    return False, bool(library)


_PACKAGE = os.path.dirname(os.path.abspath(__file__)) + os.sep


def _same(a, b):
    """Whether two paths are one folder: links, and a system that takes no notice of case, included."""
    try:
        return os.path.samefile(a, b)
    except OSError:
        return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def _libraries():
    """The interpreter's own folders, and the one this package was loaded from."""
    dirs = [sysconfig.get_path(k) for k in ("stdlib", "platstdlib", "purelib", "platlib")] + [os.path.dirname(_PACKAGE[:-1])]
    for more in ("getsitepackages", "getusersitepackages"):
        try:
            got = getattr(site, more)()
            dirs += [got] if isinstance(got, str) else got
        except Exception:
            pass  # (an interpreter without them)
    return [d for d in dirs if d]


def _folders(here, libraries, named):
    """Whose the files below each folder are, the longest path first: "installed"; "named", by PYTHONPATH; "", the working
    folder's (`here`), which is installed only if it is itself one of the libraries, not for lying below one, and never
    for PYTHONPATH naming it, in whatever way."""
    of = {}
    for d in [here, os.path.realpath(here)] if here else ():
        of[d] = ""
    for d in named:
        if d and not (here and _same(d, here)):
            of[os.path.abspath(d)] = "named"
    for d in libraries:
        of[d] = "installed"
        if here and _same(d, here):
            of[here] = of[os.path.realpath(here)] = "installed"
    return sorted(((os.path.normcase(os.path.join(d, "")), w) for d, w in of.items()), key=lambda x: -len(x[0]))


# (taken once, before any of the person's code runs: folder_last)
_FOLDERS = _folders(None, _libraries(), ())
# The modules the package has asked for itself: of a folder that PYTHONPATH names these are its libraries (mpmath, for
# one), the others are the person's own code.
_FOR_US = set()


def _where(file):
    """Whose folder a file is in (_folders), and whether what it imports can be asked for by the package."""
    if file.startswith("<frozen "):
        return "installed", True
    file = os.path.normcase(file)
    for folder, where in _FOLDERS:
        if file.startswith(folder):
            return where, where == "installed" or where == "named" and file[len(folder):].split(os.sep)[0].split(".")[0] in _FOR_US
    return "", False


def folder_last(here=None):
    """In a process started so, when it is ready for the person's code. `here`: the folder of the program it runs (the
    `sagebrush` command), else the working folder."""
    try:
        here = here or os.getcwd()
    except OSError:
        return  # (the folder is gone)
    global _FOLDERS
    _FOLDERS = _folders(here, _libraries(), os.environ.get("PYTHONPATH", "").split(os.pathsep))
    _FOR_US.update(os.path.normcase(m.partition(".")[0]) for m in list(sys.modules))
    if FOLDER_LAST and not getattr(sys.flags, "safe_path", False) and here not in sys.path:
        sys.path.append(here)
    sys.meta_path.insert(sys.meta_path.index(PathFinder), _Installed(here))
