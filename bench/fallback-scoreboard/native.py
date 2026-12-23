"""The native side of oracle.mjs. Only Jupyter messages enter the scoreboard."""
import base64
import hashlib
import io
import json
import platform
import sys
import tempfile
import time
from importlib.metadata import version
from pathlib import Path

from jupyter_client import KernelManager
from PIL import Image

sys.tracebacklimit = 0


def image(data):
    with Image.open(io.BytesIO(data)) as im:
        rgba = im.convert("RGBA")
        rgb = Image.new("RGB", im.size, "white")
        rgb.paste(rgba, mask=rgba.getchannel("A"))
        return dict(width=im.width, height=im.height, nonblank=any(a != b for a, b in rgb.getextrema()))


def execute(kernel, client, code, stop=False):
    mid = client.execute(code, allow_stdin=False)
    out = []
    deadline = time.monotonic() + 60
    while True:
        msg = client.get_iopub_msg(timeout=max(0, deadline - time.monotonic()))
        if msg["parent_header"].get("msg_id") != mid:
            continue
        kind, c = msg["msg_type"], msg["content"]
        if kind == "status" and c["execution_state"] == "idle":
            return out
        if kind == "stream":
            if out and c["name"] in out[-1]:
                out[-1][c["name"]] += c["text"]
            else:
                out.append({c["name"]: c["text"]})
            if stop and "running" in c["text"]:
                time.sleep(0.25)
                kernel.interrupt_kernel()
        if kind in ("display_data", "execute_result"):
            data = c["data"]
            if "image/png" in data:
                out.append({"image": image(base64.b64decode(data["image/png"]))})
            else:
                out.append(data)
        if kind == "error":
            out.append({"error": c["ename"], "message": c["evalue"]})


# Agg like the worker. Ask IPython to publish the open figures after the cell.
FIGURES = """
import io, sys
from IPython.display import display
if 'matplotlib.pyplot' in sys.modules:
    import matplotlib.pyplot as plt
    for number in plt.get_fignums():
        buf = io.BytesIO()
        plt.figure(number).savefig(buf, format='png', dpi=100, bbox_inches='tight')
        display({'image/png': buf.getvalue()}, raw=True)
    plt.close('all')
"""


def run(row, folder):
    for name, content in row.get("files", {}).items():
        (folder / name).write_text(content, encoding="utf-8")
    kernel = KernelManager(kernel_name="python3")
    kernel.start_kernel(cwd=str(folder))
    client = kernel.blocking_client()
    client.start_channels()
    try:
        client.wait_for_ready(timeout=30)
        setup = execute(kernel, client, "import sys\nsys.tracebacklimit = 0\nprint(sys.executable)")
        if setup != [{"stdout": sys.executable + "\n"}]:
            raise RuntimeError("ipykernel must run in this venv")
        cells = []
        for code in row["code"]:
            outputs = execute(kernel, client, code, row.get("stop"))
            if row["category"] == "matplotlib":
                outputs.extend(execute(kernel, client, FIGURES))
            cells.append(outputs)
        errors = [o["error"] for cell in cells for o in cell if "error" in o]
        if row["compare"] == "error-class":
            if len(errors) != 1 or not cells[-1] or "error" not in cells[-1][-1]:
                raise ValueError("Expected one final exception")
            if row.get("stop") and errors != ["KeyboardInterrupt"]:
                raise ValueError(errors)
            if row["category"] == "memory" and errors[0] not in ("MemoryError", "_ArrayMemoryError"):
                raise ValueError(errors)
        elif errors:
            raise ValueError(errors)
        if row["compare"].startswith("image(") and not any(
            o.get("image", {}).get("nonblank") for cell in cells for o in cell
        ):
            raise ValueError("Native kernel produced no nonblank figure")
        if row["compare"].startswith("numeric(") and not any("text/plain" in o for cell in cells for o in cell):
            raise ValueError("Native kernel produced no numeric result")
        writes = {}
        for name in row.get("writes", []):
            data = (folder / name).read_bytes()
            writes[name] = image(data) if name.endswith(".png") else hashlib.sha256(data).hexdigest()
        return dict(cells=cells, writes=writes)
    finally:
        client.stop_channels()
        kernel.shutdown_kernel(now=True)


def main():
    request = json.load(sys.stdin)
    if sys.version_info[:2] != (3, 14) or platform.python_implementation() != "CPython" or sys.prefix == sys.base_prefix:
        raise RuntimeError("Expected a CPython 3.14 venv")
    for p, v in request["versions"].items():
        if version(p) != v:
            raise RuntimeError(f"Expected {p}=={v}, got {version(p)}")
    expected = {}
    for row in request["corpus"]:
        print(row["id"], file=sys.stderr, flush=True)
        try:
            with tempfile.TemporaryDirectory() as folder:
                expected[row["id"]] = run(row, Path(folder))
        except BaseException as e:
            print(type(e).__name__, str(e), file=sys.stderr)
            sys.exit(1)
    json.dump(dict(python=platform.python_version(), ipykernel=version("ipykernel"),
                   jupyter_client=version("jupyter_client"), expected=expected), sys.stdout)


if __name__ == "__main__":
    main()
