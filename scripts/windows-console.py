"""The program in a console of its own on Windows: its prompt, an answer, Ctrl-C in a loop and in the engine, the end.
python scripts/windows-console.py PROGRAM"""
import ctypes, os, subprocess, sys, tempfile, time
from ctypes import wintypes

if len(sys.argv) == 2:
    log = os.path.join(tempfile.mkdtemp(), "log.txt")
    p = subprocess.Popen([sys.executable, __file__, os.path.abspath(sys.argv[1]), log], creationflags=subprocess.CREATE_NEW_CONSOLE)
    try:
        p.wait(240)
    except subprocess.TimeoutExpired:
        p.kill()
        print("the console didn't end")
    text = open(log, encoding="utf-8").read() if os.path.exists(log) else "no log\n"
    print(text)
    sys.exit(0 if "ALL OK" in text else 1)

exe, log = sys.argv[1:]
out = open(log, "w", encoding="utf-8", buffering=1)
k = ctypes.WinDLL("kernel32", use_last_error=True)
k.GetStdHandle.restype = k.CreateFileW.restype = wintypes.HANDLE
k.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
con_in = k.CreateFileW("CONIN$", 0xC0000000, 3, None, 3, 0, None)
con_out = k.CreateFileW("CONOUT$", 0xC0000000, 3, None, 3, 0, None)


class Key(ctypes.Structure):
    _fields_ = [("down", wintypes.BOOL), ("repeat", wintypes.WORD), ("code", wintypes.WORD), ("scan", wintypes.WORD), ("char", wintypes.WCHAR), ("state", wintypes.DWORD)]


class Record(ctypes.Structure):
    _fields_ = [("kind", wintypes.WORD), ("key", Key)]


class Info(ctypes.Structure):
    _fields_ = [("size", wintypes._COORD), ("cursor", wintypes._COORD), ("attr", wintypes.WORD), ("window", wintypes.SMALL_RECT), ("most", wintypes._COORD)]


k.WriteConsoleInputW.argtypes = [wintypes.HANDLE, ctypes.POINTER(Record), wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
k.GetConsoleScreenBufferInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Info)]
k.ReadConsoleOutputCharacterW.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes._COORD, ctypes.POINTER(wintypes.DWORD)]
n = wintypes.DWORD()


def type_(text):
    for c in text:
        for down in (1, 0):
            r = Record(1, Key(down, 1, 13 if c == "\r" else 0, 0, c, 0))
            k.WriteConsoleInputW(con_in, ctypes.byref(r), 1, ctypes.byref(n))


def screen():
    i = Info()
    k.GetConsoleScreenBufferInfo(con_out, ctypes.byref(i))
    size = i.size.X * (i.cursor.Y + 1)
    b = ctypes.create_unicode_buffer(size + 1)
    k.ReadConsoleOutputCharacterW(con_out, b, size, wintypes._COORD(0, 0), ctypes.byref(n))
    return "\n".join(b[a:a + i.size.X].rstrip() for a in range(0, size, i.size.X))


def until(test, seconds=40):
    t = time.time()
    while time.time() - t < seconds:
        if test(screen()):
            return True
        time.sleep(0.1)
    return False


bad = 0


def row(name, ok):
    global bad
    bad += not ok
    out.write(("ok   " if ok else "FAIL ") + name + "\n")
    if not ok:
        out.write(screen()[-1500:] + "\n")


def ctrl_c():
    k.GenerateConsoleCtrlEvent(0, 0)


ends = lambda s: s.rstrip().endswith(">>>")
p = subprocess.Popen([exe])
# (after the start: what is set here is inherited, and the program must still get Ctrl-C)
k.SetConsoleCtrlHandler(None, True)
row("the prompt", until(ends))
type_("6*7\r")
row("an answer", until(lambda s: "\n42\n" in s and ends(s)))
type_("while True: pass\r\r")
time.sleep(2)
ctrl_c()
row("Ctrl-C in a loop, and the prompt again", until(lambda s: "KeyboardInterrupt" in s and ends(s)))
type_("1000+1\r")
row("another answer", until(lambda s: "\n1001\n" in s and ends(s)))
type_("exit()\r")
try:
    row("its end, exit " + str(p.wait(20)), p.returncode == 0)
except subprocess.TimeoutExpired:
    row("its end", False)
    subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
k.SetConsoleCtrlHandler(None, False)
t = os.path.join(os.path.dirname(log), "o.txt")
with open(t, "w") as f:
    p = subprocess.Popen([exe, "--sage", "-c", "print('go', flush=True)\nfactor(2^997 - 1)"], stdout=f, stderr=f)
k.SetConsoleCtrlHandler(None, True)
a = time.time()
while "go" not in open(t).read() and time.time() - a < 40:
    time.sleep(0.05)
time.sleep(1)
a = time.time()
ctrl_c()
try:
    p.wait(10)
except subprocess.TimeoutExpired:
    subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
said = open(t).read()
row(f"Ctrl-C in the engine's own work: {time.time() - a:.1f} s, exit {p.poll()}, {said.strip().splitlines()[-1:]}", time.time() - a < 5 and "KeyboardInterrupt" in said)
out.write("ALL OK\n" if not bad else f"{bad} FAILED\n")
