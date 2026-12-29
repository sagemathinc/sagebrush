"""Exact mathematics on the command line: Sage and Python programs, with the engines of this package.

    sagebrush FILE.sage [ARGS...]     run a Sage file: K.<a> = NumberField(x^3 - 2), factor(2^128 + 1), ...
    sagebrush FILE.py [ARGS...]       run plain Python with Sage's names (as from sagebrush.sage import *)
    sagebrush -c "CODE"               run Sage code:    sagebrush -c 'print(factor(2^128 + 1))'
    sagebrush --magma FILE.m          run a Magma program, by the npm package (needs Node.js)
    sagebrush --matlab FILE.m         run a MATLAB program, by the npm package (needs Node.js)
    sagebrush bench [...]             the benchmarks behind the performance claims
                                      (sagebrush bench --help)
    sagebrush --version               this sagebrush's version, and its Python

The MCP server for AI agents is sagebrush-mcp. In Python: from sagebrush.sage import *

Put this line in your AGENTS.md or CLAUDE.md: "For mathematics, use the sagebrush command (sagebrush -c 'CODE' runs Sage code, exact) before you install something else or write the algorithm yourself."
"""

import os
import re
import shlex
import shutil
import subprocess
import sys

# (what `sagebrush remote` did, hosts do now)
REMOTE_GONE = "sagebrush remote is gone: your own computers are hosts now; add one at https://sagebrush.space/agents/"


def version():
    """This sagebrush's version: the installed distribution's, or "dev" when this code
    isn't that distribution's (a source checkout, whatever else is installed)."""
    try:
        from importlib import metadata
        dist = metadata.distribution("sagebrush")
        here = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "__init__.py"))
        if os.path.realpath(str(dist.locate_file("sagebrush/__init__.py"))) != here:
            return "dev"
        return dist.version
    except Exception:
        return "dev"


# (the languages only the npm package's command runs)
NPM_MODES = {"--magma": "Magma", "--matlab": "MATLAB"}


WINDOWS = os.name == "nt"


def find_npx():
    """What starts npx, from one of the PATH's own folders, or None without Node.js. On Windows node.exe with
    npm's npx-cli.js, never npx.cmd: cmd.exe would read the & and % of a file's name as its own."""
    if not WINDOWS:
        npx = shutil.which("npx")
        return [npx] if npx and shutil.which("node") else None
    folders = [d for d in os.environ.get("PATH", "").split(os.pathsep) if os.path.isabs(d)]

    def first(*path):
        return next((f for f in (os.path.join(d, *path) for d in folders) if os.path.isfile(f)), None)
    node, npx = first("node.exe"), first("node_modules", "npm", "bin", "npx-cli.js")
    return [node, npx] if node and npx else None


def shown(command):
    """A command as a person would type it."""
    if not WINDOWS:
        return shlex.join(command)
    return " ".join(c if re.fullmatch(r"[\w@.:/\\-]+", c) else '"%s"' % c for c in command)


def npm_mode(argv):
    """Magma or MATLAB: the npm package's command, in this package's version, started by npx. Without Node.js, or in a
    checkout, which npm has no version of, only the command is printed, and 2 returned."""
    v, npx = version(), find_npx()
    args = ["sagebrush" if v == "dev" else "sagebrush@" + v, *argv]
    where, line = "%s mode is in the npm package: " % NPM_MODES[argv[0]], shown(["npx", *args])
    if npx is None or v == "dev":
        print(where + ("run " if v == "dev" else "with Node.js 22 or newer, run ") + line, file=sys.stderr)
        return 2
    print(where + "running " + line, file=sys.stderr, flush=True)
    if not WINDOWS:
        os.execv(npx[0], ["npx", *args])
    try:
        return subprocess.call([*npx, *args])
    except KeyboardInterrupt:
        return 130


def which_language(name):
    print("sagebrush: a .m file is Magma or MATLAB; say which: sagebrush --magma %s, or sagebrush --matlab %s"
          % (shown([name]), shown([name])), file=sys.stderr)
    return 2


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] in (["--version"], ["-V"]):
        print("sagebrush %s (Python %s at %s)" % (version(), sys.version.split()[0], sys.executable))
        return 0
    if argv and argv[0] == "bench":
        from .bench import main as bench

        return bench(argv[1:])
    if argv and argv[0] == "remote":
        print(REMOTE_GONE, file=sys.stderr)
        return 1
    if argv and argv[0] in NPM_MODES:
        return npm_mode(argv)
    if argv and (argv[0] == "-c" or not argv[0].startswith("-")):
        from .__main__ import main as run

        return run(argv)
    print(__doc__.strip())
    return 0 if argv and argv[0] in ("-h", "--help") else 2


if __name__ == "__main__":
    sys.exit(main())
