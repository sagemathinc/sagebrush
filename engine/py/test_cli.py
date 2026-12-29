"""The sagebrush command: programs run, --version, the npm command's modes, the package's page, and `sagebrush remote`,
which hosts have replaced.

    python engine/py/test_cli.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

from sagebrush import cli as C

HERE = os.path.dirname(os.path.abspath(__file__))


def run(*args):
    return subprocess.run([sys.executable, "-m", *args], capture_output=True, text=True, timeout=60)


def test_remote_is_gone():
    """However it was started, with whatever options: one sentence naming hosts, exit 1, nothing started."""
    for args in (["sagebrush.cli", "remote"], ["sagebrush", "remote"], ["sagebrush.cli", "remote", "--loopback", "--port", "5"],
                 ["sagebrush.cli", "remote", "login"]):
        r = run(*args)
        assert r.returncode == 1 and r.stderr == C.REMOTE_GONE + "\n" and not r.stdout, (args, r.returncode, r.stdout[:200], r.stderr[:300])
    assert "hosts" in C.REMOTE_GONE and "https://sagebrush.space/agents/" in C.REMOTE_GONE
    assert "sagebrush remote" not in C.__doc__


def command(argv, cwd=None, **env):
    """The console script: C.main with sys.argv as the installed `sagebrush` has it, from another folder than the checkout."""
    code = "import sys; from sagebrush.cli import main; sys.exit(main())"
    path = os.pathsep.join(p for p in (os.path.dirname(os.path.dirname(os.path.abspath(C.__file__))), os.environ.get("PYTHONPATH")) if p)
    return subprocess.run([sys.executable, "-c", code, *argv], capture_output=True, text=True, timeout=120, cwd=cwd,
                          env={**os.environ, "PYTHONPATH": path, **env})


def test_the_command_runs_programs():
    """`sagebrush FILE.sage`, FILE.py and -c run the program: Sage's syntax, its arguments, the modules beside it, its
    exit code; what can't be run is said in a line, with 2."""
    with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as other:
        def put(name, text):
            with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                f.write(text)
            return os.path.join(d, name)
        put("beside.py", "seven = 7\n")
        f = put("a.sage", "import sys\nfrom beside import seven\nK.<a> = NumberField(x^3 - 2)\nprint(a^3, 2/4, seven, sys.argv[1:], __name__)\n")
        r = command([f, "u", "-v"], cwd=other)
        assert (r.returncode, r.stdout) == (0, "2 1/2 7 ['u', '-v'] __main__\n"), (r.returncode, r.stdout, r.stderr[-400:])
        r = command([put("b.py", "import beside\nprint(factor(2026), 2**3, beside.seven)\nraise SystemExit(3)\n")], cwd=other)
        assert (r.returncode, r.stdout) == (3, "2 * 1013 8 7\n"), (r.returncode, r.stdout, r.stderr[-400:])
        r = command(["-c", "print(factor(2^128 + 1))"], cwd=other)
        assert (r.returncode, r.stdout) == (0, "59649589127497217 * 5704689200685129054721\n"), (r.returncode, r.stdout, r.stderr[-400:])
        # (as Python has it: __file__, the encoding a file names, and a link's modules beside the file it names)
        for name in ("f.py", "f.sage"):
            r = command([put(name, "print(__file__)\n")], cwd=other)
            assert (r.returncode, r.stdout) == (0, os.path.join(d, name) + "\n"), (r.returncode, r.stdout, r.stderr[-400:])
            with open(os.path.join(d, name), "wb") as f:
                f.write("# coding: latin-1\nprint(len('\u00e0'), len('caf\u00e9'))\n".encode("latin-1").replace(b"'\xe0'", b"'\xc3\xa0'"))
            r = command([os.path.join(d, name)], cwd=other)
            assert (r.returncode, r.stdout) == (0, "2 4\n"), (r.returncode, r.stdout, r.stderr[-400:])
        if os.name == "posix":
            os.symlink(os.path.join(d, "b.py"), os.path.join(other, "link.py"))
            with open(os.path.join(other, "beside.py"), "w") as f:
                f.write("seven = 8\n")
            os.mkdir(os.path.join(other, "empty"))
            r = command([os.path.join(other, "link.py")], cwd=os.path.join(other, "empty"))
            assert (r.returncode, r.stdout) == (3, "2 * 1013 8 7\n"), (r.returncode, r.stdout, r.stderr[-400:])
        put("c.m", "x := 1;\n")
        r = subprocess.run([sys.executable, "-m", "sagebrush", os.path.join(d, "c.m")], capture_output=True, text=True, timeout=60)
        assert r.returncode == 2 and "a .m file is Magma or MATLAB" in r.stderr, (r.returncode, r.stderr[-400:])
        for argv, said in ((["nothing.sage"], "can't open 'nothing.sage'"), (["-c"], "-c needs"), (["c.m"], "--magma c.m, or sagebrush --matlab c.m")):
            r = command(argv, cwd=d)
            assert r.returncode == 2 and said in r.stderr and "Traceback" not in r.stderr and not r.stdout, (argv, r.returncode, r.stdout, r.stderr)
    assert "FILE.sage" in C.__doc__ and "--magma" in C.__doc__ and "--matlab" in C.__doc__


def test_the_modules_beside_a_program():
    """A program can import the modules beside it. For a name that this package or Python has, it gets that one, as in the
    package's other processes."""
    names = ["json", "random", "copy", "fractions", "decimal", "_sage_nf", "_sage_ec", "_sage_shim", "sage", "_wmi"]
    code = ("x = polygen(QQ); print(NumberField(x^3 - 2, 'a').class_number(), factor(2^20 + 7), EllipticCurve([0, 0, 1, -1, 0]).rank())\n"
            "import random, json, platform, own; platform.system(); print(own.v, 'beside' in random.__file__ + json.__file__)\n")
    with tempfile.TemporaryDirectory(prefix="beside") as d:
        for n in names:
            with open(os.path.join(d, n + ".py"), "w") as f:
                f.write("print('beside %s ran')\n" % n)
        with open(os.path.join(d, "own.py"), "w") as f:
            f.write("v = 7\n")
        with open(os.path.join(d, "p.sage"), "w") as f:
            f.write(code)
        # (the installed command's start: a script outside the project)
        start = "import sys; sys.path.pop(0); from sagebrush.cli import main; sys.exit(main())"
        for argv in (["-c", start, "p.sage"], ["-c", start, "-c", code]):
            r = subprocess.run([sys.executable, *argv], capture_output=True, text=True, timeout=120, cwd=d)
            assert (r.returncode, r.stdout) == (0, "1 1048583 1\n7 False\n"), (argv, r.returncode, r.stdout, r.stderr[-500:])


def test_the_npm_commands_modes():
    """--magma and --matlab start the npm package's command, in this package's version and never another, and say so on
    stderr; without Node.js, or in a checkout, they print the command, and end with 2."""
    r = run("sagebrush", "--help")
    assert r.returncode == 0 and "npx sagebrush --matlab FILE.m" in r.stdout and "--magma" in r.stdout, (r.returncode, r.stdout)
    assert "use the sagebrush command (sagebrush -c 'CODE' runs Sage code, exact)" in C.__doc__, C.__doc__
    release = "import sys; from sagebrush import cli; cli.version = lambda: '1.2.3'; sys.exit(cli.main())"
    with tempfile.TemporaryDirectory() as d:
        for flag, name in (("--matlab", "MATLAB"), ("--magma", "Magma")):
            for argv in (["-c", release, flag, "a file.m"], ["-m", "sagebrush", flag, "a file.m"], ["-m", "sagebrush.cli", flag, "a file.m"]):
                r = subprocess.run([sys.executable, *argv], capture_output=True, text=True, timeout=60, env={**os.environ, "PATH": d})
                want = "npx sagebrush%s %s %s" % ("@1.2.3" if argv[0] == "-c" else "", flag, C.shown(["a file.m"]))
                if argv[0] == "-c" or C.version() == "dev":
                    assert r.returncode == 2 and r.stderr.startswith(name + " mode is in the npm package: ") and r.stderr.endswith(want + "\n"), (argv, r.returncode, r.stderr)
        if os.name != "posix":
            return
        npx = os.path.join(d, "npx")
        with open(npx, "w") as f:
            f.write("#!%s\nimport sys\nprint(sys.argv[1:])\nsys.exit(5)\n" % sys.executable)
        os.chmod(npx, 0o755)
        # (npx without node: as without both)
        r = subprocess.run([sys.executable, "-c", release, "--magma", "a file.m"], capture_output=True, text=True, timeout=60, env={**os.environ, "PATH": d})
        assert (r.returncode, r.stdout) == (2, "") and r.stderr.endswith("run npx sagebrush@1.2.3 --magma 'a file.m'\n"), (r.returncode, r.stdout, r.stderr)
        shutil.copy(npx, os.path.join(d, "node"))
        r = subprocess.run([sys.executable, "-c", release, "--magma", "a file.m", "x"], capture_output=True, text=True, timeout=60, env={**os.environ, "PATH": d})
        assert (r.returncode, r.stdout) == (5, "['sagebrush@1.2.3', '--magma', 'a file.m', 'x']\n"), (r.returncode, r.stdout, r.stderr)
        assert r.stderr == "Magma mode is in the npm package: running npx sagebrush@1.2.3 --magma 'a file.m' x\n", r.stderr


def test_the_npm_commands_on_windows():
    """There node.exe runs npm's npx-cli.js: a file's name arrives as it is, and no .cmd file is started. Without that
    file the command is printed."""
    if os.name != "posix":
        return  # (the programs here are scripts)
    names = ["R&D/x.m", "50%PATH%.m", "a^b.m", "a b&c.m", "x&echo.m"]
    release = "import sys; from sagebrush import cli; cli.version = lambda: '1.2.3'; cli.WINDOWS = True; sys.exit(cli.main())"
    with tempfile.TemporaryDirectory() as d:
        def put(text, *path):
            f = os.path.join(d, *path)
            os.makedirs(os.path.dirname(f), exist_ok=True)
            with open(f, "w") as h:
                h.write("#!%s\n%s" % (sys.executable, text))
            os.chmod(f, 0o755)
            return f

        def start(name):
            return subprocess.run([sys.executable, "-c", release, "--magma", name], capture_output=True, text=True, timeout=60,
                                  env={**os.environ, "PATH": os.pathsep.join(["", ".", d])}, cwd=d)
        for f in ("npx.cmd", "npx.exe", "npx"):
            put("print('npx.cmd ran')\n", f)
        put("import sys\nprint(sys.argv[1:])\nsys.exit(5)\n", "node.exe")
        r = start(names[0])
        assert (r.returncode, r.stdout) == (2, "") and r.stderr.endswith(', run npx sagebrush@1.2.3 --magma "R&D/x.m"\n'), (r.returncode, r.stdout, r.stderr)
        cli = put("", "node_modules", "npm", "bin", "npx-cli.js")
        for name in names:
            r = start(name)
            assert (r.returncode, r.stdout) == (5, "%s\n" % [cli, "sagebrush@1.2.3", "--magma", name]), (name, r.returncode, r.stdout, r.stderr)


def test_the_page():
    """README.md is the package's page on PyPI: the outputs its command lines name are the outputs (its Python examples
    are doctests, which the wheel's workflow runs), and pyproject.toml's one line, `pip show`'s Summary, names the command."""
    with open(os.path.join(HERE, "README.md"), encoding="utf-8") as f:
        page = f.read()
    code, out = re.search(r"sagebrush -c '([^']*)' *# Sage code; prints (.*)", page).groups()
    r = command(["-c", code])
    assert (r.returncode, r.stdout) == (0, out + "\n"), (r.returncode, r.stdout, r.stderr[-400:])
    with open(os.path.join(HERE, "pyproject.toml"), encoding="utf-8") as f:
        line = re.search(r'^description = "(.*)"$', f.read(), re.M).group(1)
    assert "sagebrush FILE.sage" in line and "sagebrush-mcp" in line and len(line) <= 512, line


def test_remote_script():
    """scripts/remote.sh, still served at get.sagebrush.space: the same sentence, exit 1, and it installs nothing."""
    script = os.path.join(HERE, "..", "..", "scripts", "remote.sh")
    if shutil.which("shellcheck"):
        r = subprocess.run(["shellcheck", script], capture_output=True, text=True)
        assert r.returncode == 0, r.stdout
    r = subprocess.run([shutil.which("sh"), script, "--port", "5"], env={"PATH": "/nonexistent"}, capture_output=True, text=True, timeout=60)
    assert r.returncode == 1 and r.stderr == C.REMOTE_GONE + "\n" and not r.stdout, (r.returncode, r.stdout, r.stderr)


def test_version_is_the_packages_own():
    """The version is the installed distribution's, when this code is that
    distribution's; from a checkout beside another installed copy it is "dev", never the installed
    one's."""
    from importlib import metadata
    here = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(C.__file__)), "__init__.py"))

    class Dist:
        def __init__(self, init, version):
            self.init, self.version = init, version

        def locate_file(self, rel):
            assert rel == "sagebrush/__init__.py", rel
            return self.init

    real = metadata.distribution
    try:
        metadata.distribution = lambda name: Dist(here, "1.2.3")
        assert C.version() == "1.2.3"
        metadata.distribution = lambda name: Dist("/somewhere/else/site-packages/sagebrush/__init__.py", "1.2.3")
        assert C.version() == "dev"

        def missing(name):
            raise metadata.PackageNotFoundError(name)
        metadata.distribution = missing
        assert C.version() == "dev"
    finally:
        metadata.distribution = real


def test_version_flag():
    # (`sagebrush --version` and `-V`: on stdout, exit 0; it used to print the help)
    want = "sagebrush %s (Python %s at %s)\n" % (C.version(), sys.version.split()[0], sys.executable)
    for flag in ("--version", "-V"):
        r = subprocess.run([sys.executable, "-m", "sagebrush.cli", flag], capture_output=True, text=True, timeout=60)
        assert r.returncode == 0 and r.stdout == want and not r.stderr, (flag, r.returncode, r.stdout[:200], r.stderr[:200])
    # (and the help still lists it, and a bare unknown argument still gets the help and exit 2)
    r = subprocess.run([sys.executable, "-m", "sagebrush.cli", "--bogus"], capture_output=True, text=True, timeout=60)
    assert r.returncode == 2 and "sagebrush --version" in r.stdout, (r.returncode, r.stdout[:300])


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all command tests passed")
