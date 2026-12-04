"""Record the published examples through the Sage 10.10 shell."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
import json
import os
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile

from run import HERE, clean_output, compare, prepare_directory


@contextmanager
def system_output():
    with TemporaryFile() as stream:
        fds = [os.dup(fd) for fd in (1, 2)]
        try:
            for fd in (1, 2):
                os.dup2(stream.fileno(), fd)
            yield stream
        finally:
            for fd, old in enumerate(fds, 1):
                os.dup2(old, fd)
                os.close(old)


def capture(section, output):
    sys.tracebacklimit = 0
    from IPython.utils.capture import capture_output
    from sage.all import set_random_seed
    from sage.repl.interpreter import get_test_shell

    rows = json.loads((HERE / "cases.json").read_text())[section]
    prepare_directory(section, Path.cwd())
    shell = get_test_shell()
    initial = {name: value for name, value in shell.user_ns.items() if not name.startswith("_")}
    errors = []

    def remember_exception(*args, **kwargs):
        triple = kwargs.get("exc_tuple")
        error = triple[1] if triple else sys.exc_info()[1]
        if error is not None:
            errors.append(error)

    # Keep Python/Sage tracebacks out of the capture. Only record the exception.
    shell.showtraceback = remember_exception
    shell.showsyntaxerror = remember_exception

    def reset():
        shell.reset(new_session=True)
        shell.user_ns.update(initial)
        shell.exit_now = False
        set_random_seed(0)

    set_random_seed(0)
    with open(output, "w", encoding="utf-8") as log:
        for row in rows:
            if "exclude" in row or "unverified" in row:
                continue
            src = row["input"]
            errors.clear()
            if row.get("restart"):
                reset()
            raw = ""
            with capture_output() as captured:
                try:
                    if src.startswith("!"):
                        with system_output() as stream:
                            shell.run_cell(src, store_history=True)
                            stream.seek(0)
                            raw = stream.read().decode("utf-8", "replace")
                    elif not row.get("eof"):
                        # The test shell can discard indentation errors from its input transformer.
                        if "\n" in src:
                            shell.transform_cell(src)
                        shell.run_cell(src, store_history=bool(src.strip()))
                except IndentationError as error:
                    errors.append(error)
                if row.get("eof") or src.strip() == "quit":
                    reset()
                shell.call_pdb = False
            error = errors[-1] if errors else None
            output_text = captured.stdout + raw
            if captured.stderr.strip():
                output_text += captured.stderr
            for item in captured.outputs:
                if "text/plain" in item.data:
                    output_text += item.data["text/plain"] + "\n"
            # Terminal help goes through the pager even when no pager is attached.
            if error is not None:
                output_text += ("" if not output_text or output_text.endswith("\n") else "\n")
                message = error.msg if isinstance(error, IndentationError) else str(error).strip()
                output_text += type(error).__name__ + ": " + message
            record = {"id": row["id"], "output": clean_output(output_text, Path.cwd())}
            print(json.dumps(record, ensure_ascii=False), file=log, flush=True)


def refresh(args):
    version = subprocess.check_output([args.sage, "--version"], text=True)
    if not version.startswith("SageMath version 10.10,"):
        raise SystemExit("This fixture requires Sage 10.10")
    cases = json.loads((HERE / "cases.json").read_text())
    with TemporaryDirectory(prefix="sage-tutorial-oracle-") as temporary:
        def record(item):
            section, rows = item
            directory = Path(temporary) / section
            directory.mkdir()
            output = directory / ".outputs.jsonl"
            env = {**os.environ, "DOT_SAGE": str(directory / ".sage"), "IPYTHONDIR": str(directory / ".ipython"),
                   "MPLBACKEND": "Agg", "TERM": "dumb", "BROWSER": "true", "PYTHONHASHSEED": "0",
                   "OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1"}
            command = [args.sage, "-python", str(Path(__file__).resolve()), "--section", section, str(output)]
            with subprocess.Popen(command, cwd=directory, env=env, start_new_session=True, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as process:
                try:
                    status = process.wait(timeout=150)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    raise SystemExit(f"{section} timed out") from None
                if status:
                    raise SystemExit(f"{section} oracle exited with status {status}")
            recorded = [json.loads(line) for line in output.read_text().splitlines()]
            expected_ids = [row["id"] for row in rows if "exclude" not in row and "unverified" not in row]
            if [row["id"] for row in recorded] != expected_ids:
                raise SystemExit(f"{section} oracle returned incomplete results")
            return recorded

        with ThreadPoolExecutor(args.jobs) as pool:
            results = [row for recorded in pool.map(record, cases.items()) for row in recorded]
    documented = {row["id"]: row["documented"] for rows in cases.values() for row in rows}
    overrides = {row["id"]: row["output"] for row in results if not compare(row["output"], documented[row["id"]])}
    args.output.write_text(json.dumps(overrides, ensure_ascii=False, indent=1) + "\n")
    if args.results:
        args.results.write_text(json.dumps(results, ensure_ascii=False, indent=1) + "\n")
    print(f"Sage 10.10: {len(results)} recorded, {len(overrides)} differ from the published transcript")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--section"]:
        capture(sys.argv[2], sys.argv[3])
    else:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument("--sage", required=True, type=lambda value: str(Path(value).resolve()))
        parser.add_argument("--jobs", type=int, choices=range(1, 5), default=3)
        parser.add_argument("--output", type=Path, default=HERE / "reference-overrides.json")
        parser.add_argument("--results", type=Path)
        refresh(parser.parse_args())
