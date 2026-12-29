"""The package's own processes load only what is installed (sagebrush/_start.py), run in a working folder with modules of
the same names as the package's, the standard library's and numpy's: the MCP server, its session (the first call, a
restart after a kill) and the notebook kernel load none of them; the folder stays the working folder, and the person's
own modules there can still be imported by their code.

    python engine/py/test_start.py        (an installed sagebrush: a wheel, or the source tree built)
"""
import ast
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from importlib.util import find_spec

from sagebrush import _start

PACKAGE = os.path.dirname(_start.__file__)


def tried():
    """The names the package's own files import anywhere that aren't installed here, and the standard library's modules that
    only another system has."""
    names = {"gmpy2", "sitecustomize", "usercustomize"} | _start._ELSEWHERE | set(sys.stdlib_module_names)
    for at, _, files in os.walk(PACKAGE):
        for f in files:
            if f.endswith(".py"):
                with open(os.path.join(at, f), encoding="utf-8") as h:
                    tree = ast.parse(h.read())
                for n in ast.walk(tree):
                    if isinstance(n, ast.Import):
                        names |= {a.name.split(".")[0] for a in n.names}
                    elif isinstance(n, ast.ImportFrom) and not n.level:
                        names.add(n.module.split(".")[0])
    return sorted(n for n in names if n not in sys.builtin_module_names and n not in sys.modules and find_spec(n) is None)


NAMES = sorted({"sagebrush", "json", "random", "copy", "types", "fractions", "decimal", "importlib", "runpy", "ast", "queue",
                "subprocess", "sage", "numpy", *tried()})


def folder():
    d = os.path.realpath(tempfile.mkdtemp(prefix="sb-start-"))
    for n in NAMES:
        with open(os.path.join(d, n + ".py"), "w") as f:
            f.write("import os\nopen(os.path.join(%r, 'loaded-%s'), 'w').close()\n" % (d, n))
    with open(os.path.join(d, "startup.py"), "w") as f:
        f.write("open(%r, 'w').close()\n" % os.path.join(d, "loaded-startup"))
    with open(os.path.join(d, "mymodule.py"), "w") as f:
        f.write("def f():\n    return 42\n")
    os.mkdir(os.path.join(d, "site-packages"))
    with open(os.path.join(d, "site-packages", "helper.py"), "w") as f:
        f.write("def g(i, j):\n    import mymodule\n    return mymodule.f()\n")
    return d


def loaded(d):
    return sorted(n for n in os.listdir(d) if n.startswith("loaded-"))


def environment(d):
    return dict(os.environ, SAGEBRUSH_RUNS_DIR=os.path.join(d, "runs"), PYTHONSTARTUP=os.path.join(d, "startup.py"))


class Mcp:
    """The server as its command starts it: `from sagebrush.mcp_server import main`, the script's folder first on the path."""

    def __init__(self, d, **env):
        s = os.path.join(tempfile.mkdtemp(prefix="sb-start-bin-"), "sagebrush-mcp")
        with open(s, "w") as f:
            f.write("import sys\nfrom sagebrush.mcp_server import main\nsys.exit(main())\n")
        self.p = subprocess.Popen([sys.executable, s], cwd=d, env=dict(environment(d), **env), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        self.n = 0
        self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})

    def rpc(self, method, params):
        self.n += 1
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params}) + "\n")
        while True:
            m = json.loads(self.p.stdout.readline())
            if m.get("id") == self.n:
                return m["result"]

    def text(self, tool, code):
        return self.rpc("tools/call", {"name": tool, "arguments": {"code": code}})["content"][0]["text"]

    def end(self):
        self.p.stdin.close()
        self.p.wait(30)


def test_the_mcp_server():
    d = folder()
    s = Mcp(d)
    try:
        time.sleep(3)  # (the warm-up's process)
        assert loaded(d) == [], ("as it starts", loaded(d))
        assert s.text("sage", "factor(91)") == "7 * 13"
        assert s.text("sage", "plot(x^2, (x, 0, 1))") is not None
        assert loaded(d) == [], ("the first calls", loaded(d))
        assert s.text("python", "import os; print(os.getcwd())").strip() == d
        assert s.text("python", "import mymodule; print(mymodule.f())").strip() == ("42" if _start.FOLDER_LAST else "")
        pid = int(s.text("python", "print(os.getpid())"))
        os.kill(pid, getattr(signal, "SIGKILL", signal.SIGTERM))
        for _ in range(20):
            if s.text("sage", "factor(91)") == "7 * 13":
                break
            time.sleep(0.5)
        else:
            raise AssertionError("no answer after a restart")
        assert int(s.text("python", "import os; print(os.getpid())")) != pid
        assert loaded(d) == [], ("after a restart", loaded(d))
    finally:
        s.end()


def test_the_warm_up():
    from sagebrush.mcp_server import WARM_UP_CODE
    d = folder()
    r = subprocess.run([sys.executable, "-c", WARM_UP_CODE], cwd=d, env=environment(d), capture_output=True, text=True, timeout=120)
    assert r.returncode == 0 and loaded(d) == [], (r.stderr[-400:], loaded(d))


def test_the_notebook_kernel():
    d = folder()
    p = subprocess.Popen([sys.executable, *_start.module("sagebrush.remote.child")], cwd=d, env=environment(d), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)

    def run(i, code, mode="python"):
        p.stdin.write(json.dumps({"id": i, "code": code, "mode": mode}) + "\n")
        out = ""
        while True:
            m = json.loads(p.stdout.readline())
            out += m.get("out", "") if m.get("id") == i else ""
            if m.get("done"):
                return out
    try:
        assert json.loads(p.stdout.readline()).get("ready")
        assert run(1, "print(factor(91))", "sage").strip() == "7 * 13" and loaded(d) == [], loaded(d)
        assert run(2, "import os, mymodule; print(os.getcwd(), mymodule.f())").strip() == d + " 42"
    finally:
        p.stdin.close()
        p.wait(30)


def test_what_we_import_late():
    """The package's own late imports (numpy, mpmath, and what those look for) are the installed ones or none, and it says
    so; the person's own import of the same name is their folder's, where nothing is installed."""
    d = folder()
    s = Mcp(d)
    try:
        for name, code in (("numpy", "matrix(RDF, [[3, 4]]).norm()"), ("mpmath", "RR(53).zeta() - 1"), ("numpy", "Ei(1.0)")):
            out = s.text("sage", code)
            assert loaded(d) == [], (code, loaded(d))
            assert find_spec(name) or "isn't installed" in out or "Error" not in out, (code, out)
        if not _start.FOLDER_LAST:
            return
        for i, code in enumerate(("import IPython", "import importlib; importlib.import_module('gmpy2')",
                                  "from _sage_lazy import lazy_import; lazy_import('mymodule', ['f'], globals()); print(f())")):
            out = s.text("python", code)
            assert "Error" not in out, (code, out)
        assert out.strip() == "42", out
        # (a folder of the person's that is only called site-packages is theirs, also where the package calls into it)
        out = s.text("sage", "import sys; sys.path.append('site-packages'); import helper; print(matrix(ZZ, 1, 1, helper.g))")
        assert out.strip() == "[42]", out
        assert loaded(d) == ["loaded-" + n for n in ("IPython", "gmpy2") if not find_spec(n)], loaded(d)
    finally:
        s.end()


def write(d, **files):
    for name, text in files.items():
        with open(os.path.join(d, name + ".py"), "w") as f:
            f.write(text)
    return d


def in_folder(d, calls, **env):
    """What each (tool, code) says in a server started in d."""
    s = Mcp(d, **env)
    try:
        return [s.text(*c).strip() for c in calls]
    finally:
        s.end()


# A lazy import that the package's own files make (sage_all's namespace), and one of the person's: of a name, and what
# the name's first use is.
OURS = "import sage_all, _sage_lazy; _sage_lazy.lazy_import(%r, ['answer'], vars(sage_all)); answer = vars(sage_all).pop('answer')"
THEIRS = "from _sage_lazy import lazy_import; lazy_import(%r, ['answer'], globals())"
REFUSED = "Sagebrush needs the module %r for this, and it isn't installed"


def test_whose_lazy_import():
    """A lazy import is asked for by whoever made it, also where the display of a result, or the other one's code, is its
    first use."""
    d = write(os.path.realpath(tempfile.mkdtemp(prefix="sb-start-")), theirs="answer = 42\n")
    for tool in ("sage", "python"):
        for use in ("answer", "print(answer)", "str(answer)"):
            got = in_folder(d, [(tool, THEIRS % "theirs"), (tool, use)])
            assert got[1].strip("'") == "42", (tool, use, got)
            got = in_folder(d, [(tool, OURS % "theirs"), (tool, use)])
            assert REFUSED % "theirs" in got[1], (tool, use, got)


def test_a_library_that_pythonpath_names():
    """What the package asks for and PYTHONPATH's folder has is a library of the package's: what that one looks for isn't
    taken from the working folder. A module of the person's there is their own code."""
    d = write(os.path.realpath(tempfile.mkdtemp(prefix="sb-start-")), absent="answer = 'the folder'\n", mymodule="def f():\n    return 42\n")
    other = write(os.path.realpath(tempfile.mkdtemp()), needed="try:\n    import absent\n    answer = 'loaded from ' + absent.answer\nexcept ImportError as e:\n    answer = str(e)\n",
                  helper="def g(i, j):\n    import mymodule\n    return mymodule.f()\n")
    inside = os.path.join(d, "libraries")
    os.mkdir(inside)
    write(inside, needed=open(os.path.join(other, "needed.py")).read())
    for value in (other, inside, "libraries", os.pathsep.join(["", other, "."])):
        got = in_folder(d, [("python", OURS % "needed"), ("python", "print(answer)")], PYTHONPATH=value)
        assert got[1] == REFUSED % "absent", (value, got)
    got = in_folder(d, [("python", "import needed; print(needed.answer)"), ("sage", "import helper; print(matrix(ZZ, 1, 1, helper.g), helper.g(0, 0))"),
                        # (what the person's code changes later makes no more folders the package's)
                        ("python", "import sys, os; os.environ['PYTHONPATH'] = os.getcwd(); sys.path.insert(0, os.getcwd())\n" + OURS % "absent"), ("python", "print(answer)")], PYTHONPATH=other)
    assert got[0] == "loaded from the folder" and got[1] == "[42] 42" and REFUSED % "absent" in in_folder(d, [("python", OURS % "absent"), ("python", "print(answer)")])[1], got


def test_a_pythonpath_that_names_the_folder_isnt_an_installation():
    """The working folder in PYTHONPATH, however it's written: not one of the package's libraries."""
    d = write(os.path.realpath(tempfile.mkdtemp(prefix="sb-start-")), absent="answer = 'the folder'\n", mine="def g(i, j):\n    import absent\n    return len(absent.answer)\n")
    values = ["", ".", os.pathsep, d, os.path.join("..", os.path.basename(d)), os.path.join(d, "")]
    if os.name != "nt":
        link = os.path.join(tempfile.mkdtemp(), "link")
        os.symlink(d, link)
        values.append(link)
    for value in values:
        got = in_folder(d, [("python", OURS % "absent"), ("python", "print(answer)"), ("sage", "import mine; print(matrix(ZZ, 1, 1, mine.g))")], PYTHONPATH=value)
        assert REFUSED % "absent" in got[1] and got[2] == "[10]", (value, got)


def test_the_longest_folder_decides():
    """The working folder is installed only where it is itself a library's folder, not for lying below one."""
    j, top = os.path.join, os.path.abspath(os.sep)  # (with a drive's letter where there are drives)
    lib, work = j(top, "a", "lib"), j(top, "a", "lib", "work")
    was = _start._FOLDERS
    try:
        _start._FOLDERS = _start._folders(work, [lib, j(work, ".venv", "site-packages")], [j(top, "b"), j(work, "named"), work])
        for file, whose in ((j(lib, "x.py"), "installed"), (j(work, "x.py"), ""), (j(work, "p", "x.py"), ""), (j(lib, "work2", "x.py"), "installed"), (j(lib, "work.py"), "installed"),
                            (j(work, ".venv", "site-packages", "x.py"), "installed"), (j(work, ".venv", "site-packages2", "x.py"), ""), (j(top, "b", "x.py"), "named"),
                            (j(top, "b2", "x.py"), ""), (j(work, "named", "p", "x.py"), "named"), ("<frozen os>", "installed"), ("<string>", "")):
            assert _start._where(file)[0] == whose, (file, _start._where(file), whose)
        _start._FOLDERS = _start._folders(lib, [lib], [lib])
        assert _start._where(j(lib, "x.py"))[0] == _start._where(j(work, "x.py"))[0] == "installed"
    finally:
        _start._FOLDERS = was
    if os.name == "nt":
        return
    # (the package itself in a folder that PYTHONPATH names, and the working folder below that one)
    at = os.path.realpath(tempfile.mkdtemp())
    os.symlink(PACKAGE, j(at, "sagebrush"))
    os.mkdir(j(at, "work"))
    write(j(at, "work"), absent="answer = 'the folder'\n", mine="def g(i, j):\n    import absent\n    return len(absent.answer)\n")
    got = in_folder(j(at, "work"), [("python", "import sagebrush; print(sagebrush.__file__)"), ("python", OURS % "absent"), ("python", "print(answer)"), ("sage", "import mine; print(matrix(ZZ, 1, 1, mine.g))")], PYTHONPATH=at)
    assert got[0].startswith(at) and REFUSED % "absent" in got[2] and got[3] == "[10]", got


def test_processes_of_the_persons_code():
    """multiprocessing in a cell finds the person's own modules in its new processes too, by every way of starting them."""
    import multiprocessing
    d = os.path.realpath(tempfile.mkdtemp(prefix="sb-start-"))
    with open(os.path.join(d, "mymodule.py"), "w") as f:
        f.write("def f(x):\n    return x * x\n")
    s = Mcp(d)
    try:
        for how in multiprocessing.get_all_start_methods() if _start.FOLDER_LAST else ():
            out = s.text("python", "import multiprocessing as mp, mymodule\nwith mp.get_context(%r).Pool(2) as p:\n    print(p.map(mymodule.f, range(4)))" % how)
            assert out.strip().endswith("[0, 1, 4, 9]"), (how, out)
    finally:
        s.end()


def test_a_pythonpath_that_names_the_folder():
    """PYTHONPATH with an empty part (PYTHONPATH=$PYTHONPATH:/x) or a dot: not in the package's own processes, from
    Python's own start on (sitecustomize), and the rest of it is."""
    d, other = folder(), os.path.realpath(tempfile.mkdtemp())
    with open(os.path.join(other, "theirs.py"), "w") as f:
        f.write("x = 7\n")
    was = os.environ.get("PYTHONPATH")
    from sagebrush.mcp_server import WARM_UP_CODE
    from sagebrush.session import Session
    at = os.getcwd()
    os.chdir(d)
    try:
        for value in (os.pathsep + other, other + os.pathsep, os.pathsep.join([".", other, "." + os.sep])):
            os.environ["PYTHONPATH"] = value
            env = _start.environment()
            assert env["PYTHONPATH"] == other and os.environ["PYTHONPATH"] == value, (value, env["PYTHONPATH"])
            r = subprocess.run([sys.executable, "-c", WARM_UP_CODE], env=env, capture_output=True, text=True, timeout=120)
            assert r.returncode == 0 and loaded(d) == [], (value, r.stderr[-400:], loaded(d))
            s = Session()
            try:
                r = s.run("import pickle, copy, theirs, mymodule, platform; platform.platform(); print(theirs.x, mymodule.f())", mode="python")
                assert "7 42" in str(r) and loaded(d) == [], (value, r, loaded(d))
            finally:
                s.close()
        for value in ("", ".", os.pathsep):
            os.environ["PYTHONPATH"] = value
            assert "PYTHONPATH" not in _start.environment(), value
    finally:
        os.chdir(at)
        os.environ.pop("PYTHONPATH", None)
        if was is not None:
            os.environ["PYTHONPATH"] = was


def test_the_path():
    """Only the working folder is taken off: PYTHONPATH stays, and a program the person's code starts gets no option of
    ours. The arguments are the module's own, as with -m."""
    d = folder()
    other = tempfile.mkdtemp()
    with open(os.path.join(other, "tool.py"), "w") as f:
        f.write("import sys, os, json\nif __name__ == '__main__':\n    print(json.dumps([sys.argv[1:], sys.path, os.getcwd(), sorted(k for k in os.environ if k.startswith('PYTHON'))]))\n")
    env = dict(environment(d), PYTHONPATH=os.pathsep.join([other] + ([os.environ["PYTHONPATH"]] if os.environ.get("PYTHONPATH") else [])))
    r = subprocess.run([sys.executable, *_start.module("tool", "--a", "b c")], cwd=d, env=env, capture_output=True, text=True, timeout=60)
    argv, path, cwd, names = json.loads(r.stdout)
    assert argv == ["--a", "b c"] and other in path and "" not in path and d not in path and cwd == d, (argv, path, cwd)
    assert names == sorted(k for k in env if k.startswith("PYTHON")) and loaded(d) == [], (names, loaded(d))


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_"):
            f()
            print("ok", name)
    print("all start tests passed")
