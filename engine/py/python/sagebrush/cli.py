"""The sagebrush command.

    sagebrush bench [...]     the benchmarks behind the performance claims
                              (sagebrush bench --help)
    sagebrush --version       this sagebrush's version, and its Python

Sage files run with python -m sagebrush FILE.sage; the MCP server is
sagebrush-mcp."""

import os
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
    print(__doc__.strip())
    return 0 if argv and argv[0] in ("-h", "--help") else 2


if __name__ == "__main__":
    sys.exit(main())
