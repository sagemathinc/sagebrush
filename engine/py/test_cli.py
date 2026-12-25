"""The sagebrush command's own words: --version, the npm command's modes, and `sagebrush remote`, which hosts have
replaced.

    python engine/py/test_cli.py
"""
import os
import shutil
import subprocess
import sys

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


def test_the_npm_commands_modes():
    """`python -m sagebrush --help` points to the npm command for MATLAB and Magma, and --matlab or --magma here says so
    rather than failing to open a file of that name: the wheel puts no `sagebrush` that runs code on PATH."""
    r = run("sagebrush", "--help")
    assert r.returncode == 0 and "npx sagebrush --matlab FILE.m" in r.stdout and "--magma" in r.stdout, (r.returncode, r.stdout)
    for flag in ("--matlab", "--magma"):
        r = run("sagebrush", flag, "f.m")
        assert r.returncode == 2 and f"npx sagebrush {flag} FILE.m" in r.stderr and "Traceback" not in r.stderr, (flag, r.returncode, r.stderr)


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
