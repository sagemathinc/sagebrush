"""End-to-end test of the Sagebrush Jupyter kernel with Jupyter's own client
(jupyter_client, over pyzmq): signed messages, execution and results,
streams, figures (SVG, or a sharp PNG with its size in the metadata), errors, completion, is_complete, interrupts of Python
loops and of the engines, Magma, MATLAB and Python modes, and shutdown.

    pip install jupyter_client
    python test/jupyter_kernel.py [path to the sagebrush bundle or executable]

The kernelspecs are installed into a temporary Jupyter data directory.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

from jupyter_client import KernelManager

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "build", "cli", "pyjs.cjs")
cmd = ["node", target] if target.endswith((".cjs", ".js")) else [target]

data = tempfile.mkdtemp(prefix="sagebrush-jupyter-")
os.environ["JUPYTER_DATA_DIR"] = data
os.environ["JUPYTER_PATH"] = data
out = subprocess.run(cmd + ["--install-jupyter-kernel", "--mode", "all"], capture_output=True, text=True, check=True).stdout
# (every kernel of src/modes.ts KERNEL_MODES, each once, in that order: R since #3828)
DISPLAYS = ["Sagebrush (Sage)", "Sagebrush (Python)", "Sagebrush (Magma)", "Sagebrush (MATLAB)", "Sagebrush (R)"]
assert [l.split('"')[1] for l in out.splitlines() if l.startswith("installed the Jupyter kernel")] == DISPLAYS, out

failures = []


def check(name, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else ": " + str(detail)[:500]))
    if not cond:
        failures.append(name)


def run(kc, code, timeout=60, interrupt_after=None, km=None):
    """Execute; collect (reply content, [iopub messages])."""
    msg_id = kc.execute(code)
    msgs = []
    t0 = time.time()
    interrupted = False
    while True:
        if interrupt_after is not None and not interrupted and time.time() - t0 > interrupt_after:
            km.interrupt_kernel()
            interrupted = True
        try:
            m = kc.get_iopub_msg(timeout=0.5)
        except Exception:
            if time.time() - t0 > timeout:
                raise TimeoutError(code)
            continue
        if m["parent_header"].get("msg_id") != msg_id:
            continue
        msgs.append(m)
        if m["msg_type"] == "status" and m["content"]["execution_state"] == "idle":
            break
    reply = kc.get_shell_msg(timeout=timeout)
    return reply["content"], msgs


def of(msgs, t):
    return [m["content"] for m in msgs if m["msg_type"] == t]


def kernel(name):
    km = KernelManager(kernel_name=name)
    km.start_kernel()
    kc = km.client()
    kc.start_channels()
    kc.wait_for_ready(timeout=60)
    return km, kc


# ---- Sage mode
km, kc = kernel("sagebrush")
info = kc.kernel_info(reply=True)["content"]
check("kernel_info", info["implementation"] == "sagebrush" and info["language_info"]["name"] == "sage", info)
r, m = run(kc, "2^10")
check("execute_result", r["status"] == "ok" and of(m, "execute_result")[0]["data"]["text/plain"] == "1024", m)
check("execute_input + execution_count", of(m, "execute_input")[0]["code"] == "2^10" and r["execution_count"] == 1, r)
r, m = run(kc, "R.<x> = QQ[]\nf = x^4 - 1\nprint('factored:', f.factor())")
check("stream", "".join(c["text"] for c in of(m, "stream")) == "factored: (x - 1) * (x + 1) * (x^2 + 1)\n", m)
r, m = run(kc, "f.degree()")
check("state persists", of(m, "execute_result")[0]["data"]["text/plain"] == "4", m)
# Sage's `time STATEMENT` prefix, as %time: the statement runs (its names kept) and the time is printed
r, m = run(kc, "time t = 2^10")
check("time prefix", r["status"] == "ok" and "".join(c["text"] for c in of(m, "stream")).startswith("Wall time: "), m)
r, m = run(kc, "t + 1")
check("time prefix: the statement ran", [c["data"]["text/plain"] for c in of(m, "execute_result")] == ["1025"], m)
r, m = run(kc, "x = var('x'); plot(sin(x), (x, 0, 3))")
d = of(m, "display_data") + of(m, "execute_result")
check("a figure shows as its SVG (auto)", any("image/svg+xml" in c["data"] and "image/png" not in c["data"] for c in d), [list(c["data"]) for c in d])
r, m = run(kc, "import sagebrush\nsagebrush.figures('png')\nplot(cos(x), (x, 0, 3))")
d = of(m, "display_data") + of(m, "execute_result")
check("...as a PNG at twice the size with its size at once in the metadata, after sagebrush.figures('png')",
      any("image/png" in c["data"] and c["metadata"] == {"image/png": {"width": 640, "height": 480}} for c in d), [(list(c["data"]), c["metadata"]) for c in d])
run(kc, "sagebrush.figures('reset')")
r, m = run(kc, "points([(random(), random()) for _ in range(30000)], size=1)")
d = of(m, "display_data") + of(m, "execute_result")
said = "".join(c["text"] for c in of(m, "stream"))
check("...and auto shows a figure whose SVG would be over 1 MB as that PNG, saying so",
      any("image/png" in c["data"] and "image/svg+xml" not in c["data"] and c["metadata"].get("image/png") for c in d) and said.startswith("Shown as a PNG: its SVG would be"),
      ([(list(c["data"]), c["metadata"]) for c in d], said))
# a big 3D scene goes to a page in .sagebrush/, shown in an iframe: the output
# stays far under the front ends' output limits (CoCalc's is 1 MB per cell)
big = tempfile.mkdtemp(prefix="sagebrush-k3d-")
r, m = run(kc, "import os, k3d, numpy as np\nos.chdir(%r)\nk3d.points(np.random.rand(150000, 3).astype(np.float32))" % big, timeout=120)
d = of(m, "display_data") + of(m, "execute_result")
sizes = [sum(len(v) for v in c["data"].values()) for c in d]
# (in CoCalc an iframe of the page; elsewhere a link to it)
shown = "<iframe" if os.environ.get("COCALC_PROJECT_ID") else ".sagebrush/plot3d-"
check("big 3D scene: an iframe on a saved page", d and max(sizes) < 5000 and shown in d[-1]["data"]["text/html"]
      and not any("application/vnd.sagebrush.scene3d+json" in c["data"] for c in d)
      and len(os.listdir(os.path.join(big, ".sagebrush"))) == 1, (sizes, of(m, "error"), of(m, "stream")))
shutil.rmtree(big, ignore_errors=True)
r, m = run(kc, "show(factor(x^4 - 1))")
check("show() typesets a factorization", any("\\left(x - 1\\right)" in c["data"].get("text/latex", "") for c in of(m, "display_data")), m)
r, m = run(kc, "1/0")
e = of(m, "error")
check("error", r["status"] == "error" and e and e[0]["ename"] == "ZeroDivisionError", (r, e))
check("an error is one error message", len(e) == 1, e)
r, m = run(kc, "import sys\nclass Bad:\n    def __str__(self):\n        raise RuntimeError('no')\nsys.exit(Bad())")
check("an exit status that can't be text: an error reply all the same", r["status"] == "error" and r["ename"] == "SystemExit" and "could not be written" in r["evalue"], r)
r, m = run(kc, "import sys\nsys.exit('x' * 1000000)")
check("a long exit status: bounded", r["status"] == "error" and r["evalue"].endswith("(995904 more characters)") and len(r["evalue"]) < 4200, len(r.get("evalue", "")))
c = kc.complete("fact", 4, reply=True)["content"]
check("complete", "factor" in c["matches"] and c["cursor_start"] == 0, c)
kc.is_complete("for i in range(3):")
c = kc.get_shell_msg(timeout=10)["content"]
check("is_complete (incomplete)", c["status"] == "incomplete", c)
kc.is_complete("1 + 1")
c = kc.get_shell_msg(timeout=10)["content"]
check("is_complete (complete)", c["status"] == "complete", c)
t0 = time.time()
r, m = run(kc, "while True:\n    pass", interrupt_after=1.5, km=km)
e = of(m, "error")
check("interrupt a Python loop", r["status"] == "error" and e and e[0]["ename"] == "KeyboardInterrupt" and time.time() - t0 < 10, (r, e))
t0 = time.time()
r, m = run(kc, "factor(2^512 + 1)", interrupt_after=1.5, km=km)
e = of(m, "error")
check("interrupt the engine (ECM)", r["status"] == "error" and e and e[0]["ename"] == "KeyboardInterrupt" and time.time() - t0 < 10, (r, e))
t0 = time.time()
r, m = run(kc, "import re\nre.match('a*a*a*a*a*a*a*b', 'a' * 400)", interrupt_after=1.5, km=km)
e = of(m, "error")
check("interrupt a call that never checks (a catastrophic re.match): the worker restarted",
      r["status"] == "error" and e and "did not stop when interrupted" in e[0]["evalue"] and time.time() - t0 < 6, (r, e, time.time() - t0))
r, m = run(kc, "factor(2026)")
check("works after interrupts", of(m, "execute_result")[0]["data"]["text/plain"] == "2 * 1013", m)
r, m = run(kc, "K.<a> = NumberField(x^3 - 11)\nK.class_number()")
check("number field (engine)", of(m, "execute_result")[0]["data"]["text/plain"] == "2", m)
# IPython's magics: %time runs Sage's code in the cell, its value the result; a
# function's locals; shell commands are refused
r, m = run(kc, "def g():\n    z = 11\n    %time print(z)\ng()\n%time 2^10")
out = "".join(c["text"] for c in of(m, "stream"))
check("%time (Sage)", of(m, "execute_result")[0]["data"]["text/plain"] == "1024" and out.startswith("11\nWall time: ") and out.count("Wall time") == 2, m)
r, m = run(kc, "!ls")
check("!ls is refused", r["status"] == "error" and "shell commands are not available" in r["evalue"], r)
# @interact: no controls in Jupyter yet (P11b), so the function runs once with
# its defaults, after a note saying so; one that raises prints its traceback and
# the cell succeeds, as Sage's text mode does
r, m = run(kc, "@interact\ndef pairing(u=slider(0,4,1,2), v=slider(0,4,1,1), k=['a', 'b'], g=True):\n    print((2*u+v)/3, k, g)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: a note, then its run at the defaults", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so pairing ran once with its default values: u=2, v=1, k='a', g=True]\n5/3 a True\n", (r["status"], out))
# (the note is bounded: a name past 40 characters, a value past 60, and past 12 values, counted; the correctness review's NOTE-NAME-1)
r, m = run(kc, "interact(lambda **kw: None, **{'v' * 8192: checkbox(True, label=''), 's': input_box('w' * 500), **{'c%d' % i: True for i in range(20)}})")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: its note is bounded", r["status"] == "ok" and len(out) < 1200 and ("v" * 40 + "=True") in out and ("v" * 41) not in out
      and "and 10 more]" in out and "s='" + "w" * 58 + "…," in out, (r["status"], len(out), out[:300]))
# (each kind of control's value as Python writes it: a labelled slider's label, an integer slider rounded, a range
# slider's pair, a quote escaped; buttons and text not listed; a long function name cut at 40; the test review's r796 pins)
r, m = run(kc, "from _interact import button\n@interact\ndef a_function_whose_name_is_longer_than_forty_characters(a=slider(['x', 'yy', 'z'], default='yy'), "
               "b=slider(0, 10, 1, 2.6), r=range_slider(0, 10, 1, (2, 5)), go=button('Go'), t=text_control('hello'), s=input_box(\"it's\")):\n    pass")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: each control's value as Python writes it", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so " + "a_function_whose_name_is_longer_than_forty_characters"[:40] + " ran once with its default values: "
      "a=yy, b=2, r=(2, 5), s='it\\'s']\n", (r["status"], out))  # (an integer slider truncates its default, #2698)
# (a negative default truncated toward zero, as Sage's: -2.6 gives -2, both in the note and to the function, never -3)
# (a widget set from Python runs its interact again below what the cell printed, clearing nothing)
r, m = run(kc, "import ipywidgets as w\nt_ = w.IntSlider(2)\ndef sq(x): print(x * x)\nsq = w.interact(sq, x=t_)\nprint('a')\nt_.value = 3")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("ipywidgets' interact: run again below, nothing cleared", r["status"] == "ok" and out.endswith("]\n4\na\n9\n") and not of(m, "clear_output"), (r["status"], out))

r, m = run(kc, "@interact\ndef neg(b=slider(-10, 10, 1, -2.6)):\n    print(b)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: a negative integer slider default truncated toward zero", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so neg ran once with its default values: b=-2]\n-2\n", (r["status"], out))
# (an integer slider's default past a float's 53 bits: the note says the value the function gets, not its float;
# a range slider's pair too)
r, m = run(kc, "@interact\ndef big(b=slider(9007199254740990, 9007199254741000, 1, 9007199254740993), r=range_slider(0, 2^60, 1, (2^53 + 1, 2^60 - 1))):\n    print(b, r)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: an integer default past 2^53 shown exactly", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so big ran once with its default values: "
      "b=9007199254740993, r=(9007199254740993, 1152921504606846975)]\n9007199254740993 (9007199254740993, 1152921504606846975)\n", (r["status"], out))
# (past 2^53 even where a float holds the value exactly: 2^60, -2^60 and a range of two such ends, written digit for
# digit as the function gets them, never as JavaScript writes the float)
r, m = run(kc, "@interact\ndef exact(a=slider(2^60, 2^60 + 256, 1, 2^60), n=slider(-2^60, 0, 1, -2^60), r=range_slider(0, 2^61, 1, (2^60, 2^60 + 256))):\n    print(a, n, r)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: integer defaults past 2^53 that floats hold exactly shown digit for digit", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so exact ran once with its default values: "
      "a=1152921504606846976, n=-1152921504606846976, r=(1152921504606846976, 1152921504606847232)]\n"
      "1152921504606846976 -1152921504606846976 (1152921504606846976, 1152921504606847232)\n", (r["status"], out))
# (bounds past a float's range: the note and the run, the default exact (a long value cut at 60 characters))
r, m = run(kc, "@interact\ndef huge(b=slider(0, 10^400, 1, 10^399)):\n    print(len(str(b)))")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: a slider past a float's range runs, its default exact", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so huge ran once with its default values: b=1" + "0" * 58 + "\u2026]\n400\n", (r["status"], out))
# (a range's ends each shown in at most 60 characters: two long exact ends both there)
r, m = run(kc, "n = 2^40 * 10^20\n@interact\ndef wide(b=range_slider(-2^110, 2^110, 1, (-n, n))):\n    print(b)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: a range's two long ends both in the note", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so wide ran once with its default values: "
      "b=(-109951162777600000000000000000000, 109951162777600000000000000000000)]\n(-109951162777600000000000000000000, 109951162777600000000000000000000)\n", (r["status"], out))
# (a Control of the notebook's own: its conversion runs once, when the function runs, never for the note)
r, m = run(kc, "from _interact import Control\nclass AuditSlider(Control):\n    def spec(self):\n        return dict(kind='slider', ints=True, value=3, min=0, max=10, step=1)\n"
               "    def convert(self, v):\n        print('convert', v)\n        return v\n@interact\ndef audited(a=AuditSlider(3)):\n    print('body', a)")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: a custom control's conversion runs once, after the note", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so audited ran once with its default values: a=3]\nconvert 3\nbody 3\n", (r["status"], out))
# (past 12 values, the rest counted; a button there is not one of them)
r, m = run(kc, "from _interact import button\ninteract(lambda **kw: None, **{**{'c%d' % i: True for i in range(12)}, 'go': button('Go'), 'c12': True})")
out = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout")
check("@interact: past 12 values, the rest counted, buttons not", r["status"] == "ok" and out.endswith("c11=True, and 1 more]\n"), (r["status"], out))
# (a spec the host can't read: nothing written)
r, m = run(kc, "x = __pyjs_host__('interact', '{')")
check("@interact: a spec that isn't JSON writes nothing", r["status"] == "ok" and not of(m, "stream"), (r["status"], of(m, "stream")))
r, m = run(kc, "@interact\ndef bad(u=slider(0,4,1,2)):\n    1/0")
err = "".join(c["text"] for c in of(m, "stream") if c["name"] == "stderr")
check("@interact whose function raises: its traceback, and the cell succeeds",
      r["status"] == "ok" and not of(m, "error") and "ZeroDivisionError" in err
      and "bad ran once with its default values: u=2]" in "".join(c["text"] for c in of(m, "stream") if c["name"] == "stdout"), (r, m))
km.shutdown_kernel(now=False)
check("shutdown", not km.is_alive())

# ---- Python mode
km, kc = kernel("sagebrush-python")
r, m = run(kc, "2^10, 7/2")
check("python mode", of(m, "execute_result")[0]["data"]["text/plain"] == "(8, 3.5)", m)
# ipywidgets' interact: the same note and run at the defaults
r, m = run(kc, "from ipywidgets import interact\n@interact(n=(1, 10), kind=['sin', 'cos'], x=0.5)\ndef f(n=3, kind='cos', x=0.5):\n    print(n, kind, x)")
out = "".join(c["text"] for c in of(m, "stream"))
check("ipywidgets interact: a note, then its run at the defaults", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show interact controls in Jupyter yet, so f ran once with its default values: n=3, kind='cos', x=0.5]\n3 cos 0.5\n", (r["status"], out))
# widgets passed to display(): the note with their values, and interactive_output's function run with them
r, m = run(kc, "from ipywidgets import IntSlider, Dropdown, VBox, interactive_output\nn = IntSlider(5, 1, 10, description='n')\nd = Dropdown(options=['x', 'y'])\n"
               "o = interactive_output(lambda n, d: print(n * n, d), {'n': n, 'd': d})\nfrom IPython.display import display\ndisplay(VBox([n, d]))")
out = "".join(c["text"] for c in of(m, "stream"))
check("ipywidgets display(): the note, then interactive_output's run", r["status"] == "ok" and out ==
      "[The Sagebrush kernel can't show these widgets' controls in Jupyter yet; they keep their values: n=5, 'x']\n25 x\n", (r["status"], out, of(m, "display_data")))
km.shutdown_kernel(now=True)

# ---- Magma mode
km, kc = kernel("sagebrush-magma")
r, m = run(kc, "x := 2^10;\nx;\nFactorization(2026);")
s = "".join(c["text"] for c in of(m, "stream"))
check("magma mode", "1024" in s and "<2, 1>" in s and "<1013, 1>" in s, s)
# (an error: Magma says it, and Jupyter is told the cell failed; quit is no error)
r, m = run(kc, "y := NotAnIntrinsic(2);")
e = of(m, "error")
check("magma error: an error reply", r["status"] == "error" and r["ename"] == "MagmaError" and "has not been declared" in r["evalue"] and r["traceback"] == [] and len(e) == 1, (len(e), e))
r, m = run(kc, "z := 1 div 0;")
check("magma runtime error: an error reply", r["status"] == "error" and r["evalue"].startswith("Runtime error"), r)
r, m = run(kc, 'error "' + "X" * 5000 + '";')
check("magma error longer than a line's bound: still MagmaError", r["status"] == "error" and r["ename"] == "MagmaError" and r["evalue"].startswith("Runtime error: XXX") and len(r["evalue"]) <= 1001, (r["ename"], r["evalue"][:60], len(r["evalue"])))
r, m = run(kc, "print x + 1;\nquit;")
s = "".join(c["text"] for c in of(m, "stream"))
check("magma quit: no error", r["status"] == "ok" and s == "1025\n" and not of(m, "error"), (r, s))
# (completion in Magma: its intrinsics and the session's variables, never Python's names; the word before the cursor)
c = kc.complete("y := Fac", 8, reply=True)["content"]
check("magma complete", "Factorization" in c["matches"] and c["cursor_start"] == 5 and not {"raise", "range", "False"} & set(c["matches"]), c)
c = kc.complete("x", 1, reply=True)["content"]
check("magma complete: a variable", "x" in c["matches"] and not {"xrange"} & set(c["matches"]), c)
km.shutdown_kernel(now=True)

# ---- MATLAB mode
km, kc = kernel("sagebrush-matlab")
info = kc.kernel_info(reply=True)["content"]
check("matlab kernel_info", info["language_info"]["name"] == "matlab" and info["language_info"]["file_extension"] == ".m", info)
r, m = run(kc, "x = 2^10\nA = magic(3);")
s = "".join(c["text"] for c in of(m, "stream"))
check("matlab mode", r["status"] == "ok" and s == "\nx =\n\n        1024\n\n", repr(s))
r, m = run(kc, "function y = twice(v)\n  y = 2 * v;\nend")
r, m = run(kc, "twice(A(2, :))")
s = "".join(c["text"] for c in of(m, "stream"))
check("matlab state and functions persist", "ans =" in s and "6    10    14" in s, repr(s))
r, m = run(kc, "y = undefined_thing + 1")
e = of(m, "error")
check("matlab error", r["status"] == "error" and e and e[0]["traceback"] == ["Unrecognized function or variable 'undefined_thing'."], (r, e))
r, m = run(kc, "plot(1:3)")
check("matlab figure (SVG)", any("image/svg+xml" in c["data"] for c in of(m, "display_data")), [list(c["data"]) for c in of(m, "display_data")])
r, m = run(kc, "sagebrush_figures('png');\nplot(1:3)")
check("matlab figure as a PNG after sagebrush_figures('png')", any("image/png" in c["data"] and c["metadata"] == {"image/png": {"width": 560, "height": 420}} for c in of(m, "display_data")), [(list(c["data"]), c["metadata"]) for c in of(m, "display_data")])
r, m = run(kc, "x = [1 2")
e = of(m, "error")
check("matlab syntax error", r["status"] == "error" and e and e[0]["ename"] == "MATLAB:syntax", (r, e))
kc.is_complete("if true")
c = kc.get_shell_msg(timeout=10)["content"]
check("matlab is_complete (an open if: incomplete)", c["status"] == "incomplete", c)
kc.is_complete("if true\n  x = 1;\nend")
c = kc.get_shell_msg(timeout=10)["content"]
check("matlab is_complete (complete)", c["status"] == "complete", c)
kc.is_complete("x = 1 ...")
c = kc.get_shell_msg(timeout=10)["content"]
check("matlab is_complete (a line ending in ...: incomplete)", c["status"] == "incomplete", c)
# (completion in MATLAB: its built-ins, keywords and the workspace's variables, never Python's names)
run(kc, "radius = 3;")
c = kc.complete("y = ra", 6, reply=True)["content"]
check("matlab complete", {"rand", "randi", "randn", "radius"} <= set(c["matches"]) and c["cursor_start"] == 4 and not {"raise", "range"} & set(c["matches"]), c)
c = kc.complete("disp('ra", 8, reply=True)["content"]
check("matlab complete: nothing inside a character vector", c["matches"] == [], c)
km.shutdown_kernel(now=True)

# ---- R mode (Rill): cells run, state persists, an error fails the cell
km, kc = kernel("sagebrush-r")
info = kc.kernel_info(reply=True)["content"]
check("r kernel_info", info["language_info"]["name"] == "R" and info["language_info"]["file_extension"] == ".r", info)
r, m = run(kc, "x <- c(1, 2, 3)")
check("r assignment: no output", r["status"] == "ok" and not of(m, "stream") and not of(m, "error"), (r, m))
r, m = run(kc, "sum(x)")
s = "".join(c["text"] for c in of(m, "stream"))
check("r state persists and prints as R's", r["status"] == "ok" and s == "[1] 6\n", (r["status"], repr(s)))
r, m = run(kc, "stop('boom')")
e = of(m, "error")
check("r error", r["status"] == "error" and e and e[0]["traceback"] == ["Error: boom"], (r, e))
km.shutdown_kernel(now=True)

out = subprocess.run(cmd + ["--uninstall-jupyter-kernel", "--mode", "all"], capture_output=True, text=True).stdout
check("uninstall", out.count("removed the Jupyter kernel") == len(DISPLAYS), out)
# (each kernel's directory goes whole: its copied bundle too, about 25 MB each, not only kernel.json)
left = [os.path.join(d, f) for d, _, fs in os.walk(os.path.join(data, "kernels")) for f in fs] + [
    d for d in os.listdir(os.path.join(data, "kernels"))]
check("uninstall leaves no kernel directory or bundle copy", left == [], left)
shutil.rmtree(data, ignore_errors=True)
print("%d failures" % len(failures))
sys.exit(1 if failures else 0)
