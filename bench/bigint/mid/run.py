"""Run from the repository root with python-flint 0.9.0 installed (Linux x86-64)."""
import platform
import random
import subprocess
import sys
import sysconfig
import tempfile
from pathlib import Path

sys.tracebacklimit = 0
SIZES = (64, 128, 256, 512, 1000, 2000, 5000, 10000, 30000, 100000, 250000)


def cases():
    rng = random.Random(1213)

    def bits(n):
        return rng.getrandbits(n) | 1 << (n - 1)

    for n in SIZES:
        a, b = -bits(n), bits(n)
        yield "mul", a, b
        yield "sqr", a, a
        yield "div", -bits(2*n), b
        yield "div", a, bits(64)
    for m, n in [(1000, 100000), (5000, 30000), (250000, 128)]:
        yield "mul", bits(m), -bits(n)
    for n in (31, 64, 128, 192, 256):
        a, b = sorted((bits(n), bits(n)), reverse=True)
        yield "add", -a, b
        yield "sub", -a, b
        if n not in SIZES:
            yield "mul", -a, b
        if n != 64:
            yield "div", -a, b
        else:
            yield "div", -a, -b
        if n == 31:
            yield "word", -a, b


def adversarial():
    rng = random.Random(17)
    for n in (1, 63, 64, 65, 128, 129, 192, 256, 512, 1024, 2048, 8192, 100000):
        p = 1 << n
        for x in (p - 1, p, p + 1, rng.randrange(p, 2*p)):
            for y in (p - 1, p + 3, rng.randrange(p, 2*p)):
                for a, b in ((x, y), (-x, y), (x, -y), (-x, -y)):
                    if n <= 256:
                        yield "add", a, b
                        yield "sub", a, b
                    yield "mul", a, b
                    yield "sqr", a, a
                    yield "div", a*b, b
                    yield "div", a*b - 1, b
                    yield "div", a, b
                    yield "div", a, (1 << 63) + 7
                    yield "div", a, -((1 << 61) + 17)
                    yield "div", a, 3
    for n in (3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 64, 65, 512, 513, 1024, 1025, 4095, 4096, 4097):
        for _ in range(8):
            a = rng.randrange(1 << (64*n - 1), 1 << (64*n))
            b = rng.randrange(1 << (64*n - 1), 1 << (64*n))
            if n <= 17:
                yield "mul", -a, b
                yield "sqr", -a, -a
                yield "div", a*a, -b
                yield "div", -a, b
            yield "div", -a, rng.randrange(3, 1 << 64)


def expected(op, a, b):
    if op == "div":
        q = abs(a) // abs(b)
        if (a < 0) != (b < 0):
            q = -q
        return q, a - q*b
    if op == "add":
        return a + b, 0
    if op == "sub":
        return a - b, 0
    return a*b, 0


def run(exe, rows, check):
    data = "".join(f"{op} {0 if check else 1024 if abs(a).bit_length() <= 5000 else 8} {a:x} {b:x}\n"
                   for op, a, b in rows)
    p = subprocess.run(["taskset", "-c", "1", exe], input=data, text=True, capture_output=True)
    if p.returncode:
        raise RuntimeError(p.stderr or p.returncode)
    times = []
    for row, line in zip(rows, p.stdout.splitlines(), strict=True):
        ns, x, y = line.split()
        if (int(x, 16), int(y, 16)) != expected(*row):
            raise ValueError(f"{exe}: mismatch at row {len(times)}")
        times.append(float(ns))
    return p.stderr.strip(), times


def main():
    check = "--check" in sys.argv
    rows = list(adversarial() if check else cases())
    libs = Path(sysconfig.get_path("platlib")) / "python_flint.libs"
    subprocess.run(["cargo", "build", "-j4", "--release", "-p", "sagebrush-bigint", "--example", "mid"],
                   cwd="engine", check=True)
    with tempfile.TemporaryDirectory() as d:
        ref = Path(d) / "ref"
        subprocess.run(["gcc", "-O3", "bench/bigint/mid/flint.c", *libs.glob("libflint-*.so*"),
                        *libs.glob("libgmp-*.so*"), f"-Wl,-rpath,{libs}", "-o", ref], check=True)
        versions, f = run(ref, rows, check)
        if versions != "FLINT 3.6.0 GMP 6.3.0":
            raise ValueError(versions)
        _, e = run("engine/target/release/examples/mid", rows, check)
    if check:
        print(f"{len(rows)} cases agree with {versions} and Python")
        return
    cpu = next(s.split(":")[1].strip() for s in Path("/proc/cpuinfo").read_text().splitlines()
               if s.startswith("model name"))
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    rust = subprocess.check_output(["rustc", "-V"], cwd="engine", text=True).strip()
    gcc = subprocess.check_output(["gcc", "-dumpfullversion"], text=True).strip()
    print(f"# {cpu}, CPU 1, {head}, {rust}, gcc {gcc}, Python {platform.python_version()}, {versions}")
    print("op\ta_bits\tb_bits\tengine_ns\tfmpz_ns\tratio")
    for (op, a, b), x, y in zip(rows, e, f, strict=True):
        print(f"{op}\t{a.bit_length()}\t{b.bit_length()}\t{x:.4f}\t{y:.4f}\t{x/y:.3f}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.exit(f"{type(exc).__name__}: {exc}")
