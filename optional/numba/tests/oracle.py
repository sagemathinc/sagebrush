"""The oracle for a test written for numba: the program run by CPython with
NumPy and without numba, its decorator lines removed and its numba import
replaced by prange = range (what numba's JIT, when it is right, leaves the
results as).  Prints the program's output, to be compared with its .out:

    cd optional/numba/tests && python3 -I oracle.py test_simulation.py | diff - test_simulation.out
"""
import re
import subprocess
import sys

path = sys.argv[1]
lines = []
for line in open(path, encoding="utf-8").read().split("\n"):
    if re.match(r"\s*@(njit|jit)\b", line):
        continue
    if line.startswith("from numba import "):
        line = "prange = range"
    lines.append(line)
run = subprocess.run([sys.executable, "-I", "-c", "\n".join(lines)], capture_output=True, text=True)
sys.stdout.write(run.stdout)
sys.stderr.write(run.stderr)
sys.exit(run.returncode)
