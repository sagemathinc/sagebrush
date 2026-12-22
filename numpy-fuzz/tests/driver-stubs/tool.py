#!/usr/bin/env python3
"""Local stand-ins for provisioning, remote transport and CLI builds."""
import json
import os
from pathlib import Path
import shutil
import sys
import time

tool = Path(sys.argv[0]).name
args = sys.argv[1:]
root = Path(os.environ["FIXTURE"])
remote = root / "remote"
with (root / "events").open("a") as log:
    print(json.dumps([tool, args, time.time()]), file=log)

if tool == "cheapest.py":
    print(f"OK {args[0]} zone RUNNING stub type=spot $0.137/h")
elif tool == "sbvm.py":
    assert args == ["delete", "fixture"]
    if (root / "fail-once").exists():
        (root / "fail-once").unlink()
        sys.exit(1)
    (root / "deleted").touch()
elif tool in ("ssh", "scp"):
    assert (root / "copy/teardown.log").read_text().startswith("armed ")
    while args[0] == "-o":
        del args[:2]
    if tool == "ssh":
        assert args.pop(0) == "stub"
        if (root / "booting").exists():
            sys.exit(255)
        os.chdir(remote)
        os.environ["HOME"] = str(remote)
        os.execlp("bash", "bash", "-c", " ".join(args))
    assert args[:2] == ["-r", "stub:master/out/."]
    shutil.copytree(remote / "master/out", args[2], dirs_exist_ok=True)
elif tool in ("pnpm", "node"):
    if (root / "fail-build").exists():
        sys.exit(17)
    with Path("build.log").open("a") as log:
        print(tool, *args, file=log)
else:
    raise AssertionError(tool)
