#!/usr/bin/env python3
"""Replay the Sage Tutorial through the CLI and enforce its expected-pass list."""
import argparse
import ast
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import select
import signal
import subprocess
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
EXCEPTION = re.compile(r"^(?:(?:\w+)\.)*(\w*(?:Error|Exception|Interrupt|Exit))(?::.*)?$")
PATH = re.compile(r"""(?<![\w/:])/(?:scratch|home|tmp|usr|dev|etc|opt|var|root|bin|run|mnt|proc|sys)(?:/[^\s'"<>),;]*)?""")


FIGURE = re.compile(r"Graphics(?:3d Object| object consisting of \d+ graphics primitives?)$")
DURATION = r"\d+(?:\.\d+)?\s*(?:ns|[µu]s|ms|min|s)"
TIMING = re.compile(DURATION)
TIMING_LINE = re.compile(r"^(?:CPU times:|Wall time:|\d+ loops?, best of \d+:)")
QUIT_LINE = re.compile(r"Exiting Sage \(CPU time .+, Wall time .+\)\.?$")


def clean_output(text, directory=""):
    text = ANSI.sub("", text).replace("\r\n", "\n")
    if directory:
        text = text.replace(str(directory), "<work>")
    text = PATH.sub("<path>", text)
    text = re.sub(r"\b0x[0-9a-fA-F]{6,}\b", "<address>", text)
    lines = []
    for line in text.split("\n"):
        line = line.rstrip()
        for prefix in ("Launched png viewer for ", "Launched html viewer for "):
            if line.startswith(prefix) and FIGURE.fullmatch(line[len(prefix):]):
                line = line[len(prefix):]
        if lines and FIGURE.fullmatch(lines[-1]) and line.startswith("Saved <path> ("):
            continue
        if line == "(figures are removed when sagebrush exits; sagebrush --figures DIR keeps them)":
            continue
        if TIMING_LINE.match(line):
            line = TIMING.sub("<duration>", line)
        if QUIT_LINE.fullmatch(line):
            line = "Exiting Sage"
        lines.append(line)
    for index, line in enumerate(lines):
        trace = line.startswith(("Traceback (most recent call last):", '  File "<stdin>", line '))
        if trace:
            for end in range(index + 1, len(lines)):
                error = EXCEPTION.fullmatch(lines[end])
                if error:
                    lines[end] = lines[end][error.start(1):]
                    del lines[index:end]
                    break
            break
    return "\n".join(lines).strip("\n")


def compare(actual, expected):
    def fold_sequence_lines(text):
        text = text.strip()
        if text.startswith(("[", "(")):
            return re.sub(r",\n[ \t]*", ", ", text)
        return text

    return fold_sequence_lines(actual) == fold_sequence_lines(expected)


def outcome(actual, expected, source):
    exception = next((m for line in actual.splitlines() if (m := EXCEPTION.fullmatch(line))), None)
    equal = compare(actual, expected)
    if exception:
        if equal:
            return "match"
        if (exception[1] == "NotImplementedError"
                or exception[1] == "UsageError" and any(text in actual for text in ("not found", "not available"))
                or any(text in actual for text in ("not supported", "not implemented"))):
            return "refused"
        return "error"
    if (source.lstrip().startswith(("%time ", "time ", "timeit("))
            and not equal and TIMING_LINE.match(actual) and TIMING_LINE.match(expected)):
        return "design"
    if "# random" in source and source.lstrip().startswith("G.random_element()"):
        if all(re.fullmatch(r"(?:\([0-9,]*\))+", value) for value in (actual, expected)):
            return "design"
    if actual.startswith("{") and expected.startswith("{"):
        try:
            left, right = (ast.parse(value, mode="eval").body for value in (actual, expected))
        except SyntaxError:
            return "match" if equal else "wrong"
        if (isinstance(left, ast.Set) and isinstance(right, ast.Set)
                and len(left.elts) > 1
                and {ast.dump(element) for element in left.elts} == {ast.dump(element) for element in right.elts}):
            return "design"
    return "match" if equal else "wrong"


class Session:
    def __init__(self, command, directory, timeout):
        # A flushed fragment of user output can look just like a normal prompt.
        # Frame prompts with a session-specific token that also works mid-line.
        token = uuid.uuid4().hex
        self.primary = f"<{token}:1>".encode()
        self.continuation = f"<{token}:2>".encode()
        setup = (f"__import__('sys').ps1 = {self.primary.decode()!r}; "
                 f"__import__('sys').ps2 = {self.continuation.decode()!r}")
        self.process = subprocess.Popen([*command, "-c", setup], cwd=directory, start_new_session=True,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        env={**os.environ, "NO_COLOR": "1", "TERM": "dumb",
                                             "XDG_DATA_HOME": str(directory / ".state")})
        self.timeout = timeout
        self.pending = b""

    def receive(self, deadline):
        while True:
            for prompt in (self.primary, self.continuation):
                if self.pending.endswith(prompt):
                    data, self.pending = self.pending[:-len(prompt)], b""
                    return data, prompt
            if not select.select([self.process.stdout], [], [], max(0, deadline - time.monotonic()))[0]:
                raise TimeoutError
            chunk = os.read(self.process.stdout.fileno(), 65536)
            if not chunk:
                if self.process.wait(timeout=max(0, deadline - time.monotonic())):
                    raise RuntimeError("CLI exited unsuccessfully")
                data, self.pending = self.pending, b""
                return data, None
            self.pending += chunk
            if len(self.pending) > 4 * 1024 * 1024:
                raise ValueError("CLI output limit")

    def execute(self, source):
        deadline = time.monotonic() + self.timeout
        outputs = []
        prompt = None
        for line in source.split("\n"):
            self.process.stdin.write((line + "\n").encode())
            self.process.stdin.flush()
            output, prompt = self.receive(deadline)
            outputs.append(output)
            if prompt is None:
                break
        if prompt == self.continuation:
            self.process.stdin.write(b"\n")
            self.process.stdin.flush()
            output, prompt = self.receive(deadline)
            outputs.append(output)
        if prompt == self.continuation:
            raise ValueError("CLI still requests continuation")
        return b"".join(outputs).decode("utf-8", "replace"), prompt

    def eof(self):
        self.process.stdin.close()
        output, prompt = self.receive(time.monotonic() + self.timeout)
        return output.decode("utf-8", "replace"), prompt

    def stop(self):
        if self.process.poll() is None:
            try:
                os.killpg(self.process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        self.process.wait()
        self.process.stdin.close()
        self.process.stdout.close()


def prepare_directory(section, directory):
    if section == "programming":
        (directory / "example.sage").write_text('print("Hello World")\nprint(2^3)\n')
        (directory / "test.c").write_text('int add_one(int n) { return n + 1; }\n')
        (directory / "test.spyx").write_text(
            'cdef extern from "test.c":\n    int add_one(int n)\n\ndef test(n):\n    return add_one(n)\n')


def replay(section, rows, references, command, timeout):
    with tempfile.TemporaryDirectory(prefix="sage-tutorial-") as working:
        directory = Path(working)
        prepare_directory(section, directory)
        session = None
        try:
            for row in rows:
                case = {"id": row["id"], "input": row["input"]}
                if "exclude" in row:
                    yield dict(case, outcome="excluded", reason=row["exclude"])
                    continue
                if "unverified" in row:
                    yield dict(case, outcome="design", reason=row["unverified"])
                    continue
                if row.get("restart") and session is not None:
                    session.stop()
                    session = None
                source = row["input"]
                expected = references.get(row["id"], clean_output(row["documented"]))
                case["reference"] = expected
                try:
                    if session is None:
                        session = Session(command, directory, timeout)
                        _, prompt = session.receive(time.monotonic() + timeout)
                        if prompt is None:
                            raise RuntimeError("CLI exited before the startup prompt")
                    eof = row.get("eof", False)
                    output, prompt = session.eof() if eof else session.execute(source)
                    actual = clean_output(output, directory)
                    should_exit = eof or source.strip() == "quit"
                    if (prompt is None) != should_exit:
                        reason = "CLI exited during input" if prompt is None else "CLI did not exit"
                        yield dict(case, outcome="error", sagebrush=actual, reason=reason)
                    else:
                        result = dict(case, outcome=outcome(actual, expected, source), sagebrush=actual)
                        if result["outcome"] == "design":
                            result["reason"] = "timing or nondeterministic display"
                        yield result
                    if prompt is None:
                        session.stop()
                        session = None
                except (TimeoutError, subprocess.TimeoutExpired, ValueError, BrokenPipeError, RuntimeError) as error:
                    if session is not None:
                        session.stop()
                        session = None
                    status = "timeout" if isinstance(error, (TimeoutError, subprocess.TimeoutExpired)) else "error"
                    reason = "per-input timeout" if status == "timeout" else str(error)
                    yield dict(case, outcome=status, reason=reason)
        finally:
            if session is not None:
                session.stop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, default=ROOT / "build/cli/pyjs.cjs")
    parser.add_argument("--node", default="node")
    parser.add_argument("--jobs", type=int, choices=range(1, 5), default=4)
    parser.add_argument("--timeout", type=float, default=15)
    parser.add_argument("--results", type=Path)
    parser.add_argument("--expected", type=Path, default=HERE / "expected-pass.txt")
    parser.add_argument("--measure", action="store_true", help="measure without checking the expected-pass list")
    args = parser.parse_args()

    cases = json.loads((HERE / "cases.json").read_text())
    references = json.loads((HERE / "reference-overrides.json").read_text())
    ids = {row["id"] for rows in cases.values() for row in rows}
    if len(ids) != sum(map(len, cases.values())) or not references.keys() <= ids:
        parser.error("invalid or duplicate case IDs")
    if args.timeout <= 0:
        parser.error("--timeout must be positive")
    if not args.cli.is_file():
        parser.error("the Sagebrush CLI must be built first")
    expected_list = [] if args.measure else [
        line for line in args.expected.read_text().splitlines() if line and not line.startswith("#")]
    expected = set(expected_list)
    if not args.measure and (not expected_list or len(expected_list) != len(expected)):
        parser.error("expected-pass list is empty or has duplicates")
    command = [args.node, str(args.cli.resolve()), "--sage", "-q", "-i"]

    def run_section(item):
        section, rows = item
        return list(replay(section, rows, references, command, args.timeout))

    with ThreadPoolExecutor(args.jobs) as workers:
        results = [row for rows in workers.map(run_section, cases.items()) for row in rows]
    if args.results:
        document = {"cases": results}
        args.results.write_text(json.dumps(document, ensure_ascii=False, indent=1) + "\n")

    passes = {row["id"] for row in results if row["outcome"] == "match"}
    counts = Counter(row["outcome"] for row in results)
    print("Sage Tutorial:", ", ".join(f"{count} {name}" for name, count in sorted(counts.items())))
    if args.measure:
        return 0
    for case in sorted(passes - expected):
        print(f"NEW PASS {case}")
    by_id = {row["id"]: row for row in results}
    for case in sorted(expected - passes):
        row = by_id.get(case)
        if row is None:
            print(f"REGRESSION {case} missing")
        else:
            print(f"REGRESSION {case} {row['outcome']}: Sage 10.10 {row.get('reference')!r}, "
                  f"Sagebrush {row.get('sagebrush', row.get('reason'))!r}")
    return int(not expected <= passes)


if __name__ == "__main__":
    raise SystemExit(main())
