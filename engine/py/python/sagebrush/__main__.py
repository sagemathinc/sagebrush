"""Run Sage code natively: the Rust engines compiled for this machine (all
cores where they use threads), Sage syntax through the preparser.

    sagebrush FILE.sage [ARGS...]    # a Sage file (sys.argv = [FILE, ARGS...])
    sagebrush -c "CODE"              # Sage code from the command line
    sagebrush FILE.py                # plain Python with sagebrush.sage's names
    sagebrush --matlab FILE.m        # MATLAB or Magma (--magma): runs the npm package's command, npx sagebrush --matlab FILE.m

Module paths of code written for Sage resolve to Sagebrush's names
(sage.rings.ideal.Katsura, from sage.all import *, ...), so a real Sage
installed in the same Python is not used by this command.
"""

import os
import sys
import tokenize
import types


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv and argv[0] == "remote" and not os.path.isfile("remote"):
        # (python -m sagebrush remote ...: gone, said by the command)
        from sagebrush.cli import main as cli_main
        return cli_main(argv)
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__.strip())
        return 0
    if argv[0] in ("--matlab", "--magma"):
        # (not a file to open: the npm package's command runs them)
        from sagebrush.cli import npm_mode
        return npm_mode(argv)
    if argv[0].endswith(".m"):
        from sagebrush.cli import which_language
        return which_language(argv[0])
    from sagebrush import sage as S  # sets up the library's import paths
    from sagebrush.preparse import preparse
    import _sage_shim

    _sage_shim.install()
    import sage as _sage_pkg

    if argv[0] == "-c":
        if len(argv) < 2:
            print("sagebrush: -c needs the code to run", file=sys.stderr)
            return 2
        name, src, sage_syntax = "<string>", argv[1], True
        sys.argv = ["-c"] + argv[2:]
    else:
        name = argv[0]
        try:
            # (read as Python reads a program: UTF-8, or what a "# coding:" line says)
            with tokenize.open(name) as f:
                src = f.read()
        except OSError as e:
            print(f"sagebrush: can't open {name!r}: {e.strerror}", file=sys.stderr)
            return 2
        sage_syntax, file = not name.endswith(".py"), os.path.abspath(name)
        sys.argv = argv
    # what the program can import: the modules beside it (a link's: beside the file it names, as in Python), after this
    # package's and Python's own
    from sagebrush import _start
    _start.folder_last(None if name == "<string>" else os.path.dirname(os.path.realpath(name)))
    main_mod = types.ModuleType("__main__")
    sys.modules["__main__"] = main_mod
    ns = main_mod.__dict__
    ns.update({k: getattr(S, k) for k in S.__all__})
    ns["sage"] = _sage_pkg
    ns["preparse"] = preparse
    if name != "<string>":
        ns["__file__"] = file
    code = preparse(src) if sage_syntax else src
    exec(compile(code, name, "exec"), ns)
    return 0


if __name__ == "__main__":
    sys.exit(main())
