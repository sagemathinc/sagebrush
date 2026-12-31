"""The processes process PARENT has begun, held so that nothing else can be taken for one of them.

    python3 hold-children.py PARENT

prints {"held": [numbers]} once each is held, then {"gone": number} when one has ended. It asks the system about the very
process it holds (Linux: a pidfd; macOS: a kqueue; Windows: a handle), never about a number again: a number that is free may
be another's. A line "end NUMBER [SIGNAL]" on its standard input ends one that is held and still there (not on macOS, where a
process can't be held). What can't be found out is an error, printed as {"error": words}, and it stops. It ends with its input."""
import json, os, queue, subprocess, sys, threading, time


def say(**what):
    print(json.dumps(what), flush=True)


if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes as w

    k = ctypes.WinDLL("kernel32", use_last_error=True)

    class Entry(ctypes.Structure):
        _fields_ = [("size", w.DWORD), ("usage", w.DWORD), ("pid", w.DWORD), ("heap", ctypes.c_void_p), ("module", w.DWORD),
                    ("threads", w.DWORD), ("parent", w.DWORD), ("priority", w.LONG), ("flags", w.DWORD), ("name", w.WCHAR * 260)]

    k.CreateToolhelp32Snapshot.argtypes, k.CreateToolhelp32Snapshot.restype = [w.DWORD, w.DWORD], w.HANDLE
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = [w.HANDLE, ctypes.POINTER(Entry)]
    k.OpenProcess.argtypes, k.OpenProcess.restype = [w.DWORD, w.BOOL, w.DWORD], w.HANDLE
    k.GetProcessTimes.argtypes = [w.HANDLE] + [ctypes.POINTER(w.FILETIME)] * 4
    k.WaitForSingleObject.argtypes, k.WaitForSingleObject.restype = [w.HANDLE, w.DWORD], w.DWORD
    k.TerminateProcess.argtypes = [w.HANDLE, w.UINT]
    k.CloseHandle.argtypes = [w.HANDLE]

    def fail():
        raise ctypes.WinError(ctypes.get_last_error())

    def listed(parent):
        """(a console's own process, conhost.exe, is a child there too)"""
        snap = k.CreateToolhelp32Snapshot(2, 0)
        if snap in (None, ctypes.c_void_p(-1).value):
            fail()
        try:
            e, found = Entry(), []
            e.size = ctypes.sizeof(Entry)
            more = k.Process32FirstW(snap, ctypes.byref(e))
            if not more:
                fail()
            while more:
                if e.parent == parent and e.name.lower() != "conhost.exe":
                    found.append(e.pid)
                more = k.Process32NextW(snap, ctypes.byref(e))
            if ctypes.get_last_error() != 18:  # ERROR_NO_MORE_FILES
                fail()
            return found
        finally:
            k.CloseHandle(snap)

    def handle(pid):
        h = k.OpenProcess(0x100000 | 0x1000 | 1, False, pid)  # SYNCHRONIZE, QUERY_LIMITED_INFORMATION, TERMINATE
        if not h and ctypes.get_last_error() != 87:  # ERROR_INVALID_PARAMETER: there is none
            fail()
        return h

    def begun(h):
        t = [w.FILETIME() for _ in range(4)]
        if not k.GetProcessTimes(h, *map(ctypes.byref, t)):
            fail()
        return t[0].dwHighDateTime << 32 | t[0].dwLowDateTime

    def ended(h):
        r = k.WaitForSingleObject(h, 0)
        if r not in (0, 258):  # WAIT_OBJECT_0, WAIT_TIMEOUT
            fail()
        return r == 0

    def end(h, _):
        if not k.TerminateProcess(h, 1):
            fail()

    def start(parent):
        # (Windows keeps the number of a parent that is gone and gives it out again: a child is one begun after it)
        p = handle(parent)
        if not p or ended(p):
            raise OSError(f"process {parent} isn't there")
        held = {}
        for pid in listed(parent):
            h = handle(pid)
            if h and pid in listed(parent) and begun(h) >= begun(p):
                held[pid] = h
        return held

elif sys.platform == "linux":
    import select, signal

    def stat(pid):
        """(its state, its parent)"""
        with open(f"/proc/{pid}/stat") as f:
            s = f.read().rpartition(")")[2].split()
        return s[0], int(s[1])

    def ended(fd):
        return bool(select.select([fd], [], [], 0)[0])

    def end(fd, name):
        signal.pidfd_send_signal(fd, getattr(signal, name))

    def start(parent):
        if stat(parent)[0] == "Z":
            raise OSError(f"process {parent} isn't there")
        held = {}
        for pid in (int(p) for p in os.listdir("/proc") if p.isdigit()):
            try:
                if stat(pid)[1] != parent:
                    continue
                fd = os.pidfd_open(pid)
                state, of = stat(pid)
            except (FileNotFoundError, ProcessLookupError):
                continue
            if of == parent and state != "Z":
                held[pid] = fd
        return held

else:
    import select

    kq, over = select.kqueue(), set()

    def listed(parent):
        out = subprocess.run(["ps", "-A", "-o", "ppid=,pid=,stat="], capture_output=True, text=True, check=True).stdout
        rows = [r.split() for r in out.splitlines() if r.strip()]
        if not any(int(r[1]) == parent and r[2][0] != "Z" for r in rows):
            raise OSError(f"process {parent} isn't there")
        return [int(r[1]) for r in rows if int(r[0]) == parent and r[2][0] != "Z"]

    def ended(pid):
        over.update(e.ident for e in kq.control([], 64, 0))
        return pid in over

    def end(pid, _):
        raise OSError("a process can't be held on this system, so none is ended")

    def start(parent):
        watched = []
        for pid in listed(parent):
            try:
                kq.control([select.kevent(pid, select.KQ_FILTER_PROC, select.KQ_EV_ADD | select.KQ_EV_ONESHOT, select.KQ_NOTE_EXIT)], 0)
                watched.append(pid)
            except ProcessLookupError:
                continue
        now = listed(parent)
        return {pid: pid for pid in watched if pid in now}


def main():
    held = start(int(sys.argv[1]))
    say(held=sorted(held))
    asked = queue.Queue()

    def read():
        for line in sys.stdin:
            asked.put(line.split())
        asked.put(None)

    threading.Thread(target=read, daemon=True).start()
    while True:
        for pid in [p for p, h in held.items() if ended(h)]:
            del held[pid]
            say(gone=pid)
        try:
            line = asked.get(timeout=0.01)
        except queue.Empty:
            continue
        if line is None:
            return
        pid = int(line[1])
        if pid in held and not ended(held[pid]):
            end(held[pid], line[2] if len(line) > 2 else "SIGKILL")


try:
    main()
except Exception as e:
    say(error=f"{type(e).__name__}: {e}")
    os._exit(1)  # (its thread may be reading still)
