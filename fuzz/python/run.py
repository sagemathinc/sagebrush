"""Run the Python differential fuzzer's programs on several interpreters and record what each one left.

    python3 run.py --domain files --seeds 1-1000 --impl ref="python3 -I" --impl master="node master.cjs" [--jobs 14]

Each seed's program (gen/<domain>.cjs, run with node) runs once per interpreter in its own empty directory, with stdin
closed and a 120-second cap. One JSON line per seed: {"s": seed, "<name>": [files, stdout lines, exit status, contents],
...}, where files maps each file the program left to a SHA-1 prefix (the status is "TIMEOUT" past the cap), and
contents holds the bytes of each file of 64 KiB or less, as Latin-1 text (compare.held_early's prefix check). The reference must be first. classify.py reads these lines."""
import argparse, hashlib, json, os, shlex, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))


def program(domain, seed):
    return subprocess.run(["node", os.path.join(HERE, "gen", domain + ".cjs"), str(seed)], capture_output=True, text=True,
                          stdin=subprocess.DEVNULL, check=True).stdout


def run_one(cmd, prog, work):
    d = tempfile.mkdtemp(dir=work)
    f = d + ".py"
    with open(f, "w") as fh:
        fh.write(prog)
    try:
        p = subprocess.run(cmd + [f], cwd=d, capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL)
        out, rc = p.stdout.splitlines(), p.returncode
    except subprocess.TimeoutExpired:
        out, rc = ["TIMEOUT"], "TIMEOUT"
    files, small = {}, {}
    for n in sorted(os.listdir(d)):
        with open(os.path.join(d, n), "rb") as fh:
            data = fh.read()
        files[n] = hashlib.sha1(data).hexdigest()[:10]
        if len(data) <= 65536:
            small[n] = data.decode("latin-1")
    shutil.rmtree(d, ignore_errors=True)
    os.remove(f)
    return files, out, rc, small


def absolute(cmd):
    # (each program runs in its own case directory, so a word of the command naming a file here, "node master.cjs",
    # is made absolute first; a command that is not a file, "python3", is left to PATH)
    return [os.path.abspath(w) if not w.startswith("-") and os.path.exists(w) else w for w in cmd]


def seeds(spec):
    a, _, b = spec.partition("-")
    return range(int(a), int(b or a) + 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--domain", default="files")
    ap.add_argument("--seeds", required=True)
    ap.add_argument("--impl", action="append", required=True, help="name=command; the first is the reference")
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--work", default=None)
    a = ap.parse_args()
    impls = [(n, absolute(shlex.split(c))) for n, _, c in (x.partition("=") for x in a.impl)]
    own = a.work is None
    work = a.work or tempfile.mkdtemp(prefix="pyfuzz-")
    os.makedirs(work, exist_ok=True)

    def one(s):
        prog = program(a.domain, s)
        row = {"s": s}
        for name, cmd in impls:
            row[name] = run_one(cmd, prog, work)
        return row

    try:
        with ThreadPoolExecutor(a.jobs) as ex:
            for row in ex.map(one, seeds(a.seeds)):
                print(json.dumps(row), flush=True)
    finally:
        if own:
            shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
