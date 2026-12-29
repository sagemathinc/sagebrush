"""The memory this session can see: one collector (item D0).

plan-d-memory-message-r3 §1d, amended by plan-d0-capacity-r2 §0:

- heap_figure(): the TOTAL a memory guard takes its share of (one matrix may
  use 1/4 of it, say).  In pyjs it is the runtime's own figure
  (sys._sagebrush_heap_limit: the old space the session can grow to), exactly
  as before.  In CPython it is the machine's total as this process sees it
  (cgroup, resource limits, physical memory: /proc on Linux, sysctl on
  macOS, GlobalMemoryStatusEx and the job on Windows), from a snapshot at
  most 100 ms old; a nominal 1 GiB when nothing can be read, as before.
- capacity(): the memory observed free now, fresh on each call, with its
  basis and what could not be read.  It decides no admission: it goes in a
  refusal's record and in estimates' `fits`.  An observation, not a
  reservation or a promise that an allocation succeeds.  On macOS its host
  row is "macos-host": host_statistics64's free and inactive pages; on
  Windows, physical available and the job's limit.  A source that can't be
  read is unknown (diagnosis() says why), never a guess.
- capacity()["domains"]: the kinds of memory this observation vouches for
  (plan-d0-domains-r2): each basis row says which DOMAINS its `used` counts
  ("includes") and which its `limit` bounds ("constrains"); a domain is in
  the set when a row with a finite remainder includes it and none with a
  finite remainder constrains it without including it.  The PNG ledger
  absorbs a resident record only for a domain in it (PNG plan r8 §2.1).
- engine_total(): the constrained total of the engine's own memory domain
  (the engine ledger's base, no-cliffs plan C r10 section 1), with its
  status: observed, zero (kept as 0) or nominal.
- engine_totals(): the same by row extent (no-cliffs C r16b): the rows
  bounding one WebAssembly memory's address space, which retired engine
  instances don't occupy, and the shared rows, on which they count.
- poly_share(): the one route that does follow free memory: the default
  budget of a polynomial factorization, floor(effective_guard_bytes / 2),
  or a quarter of what is free when that is more (a small session),
  from a snapshot at most 250 ms old (a burst of small factorizations reads
  the sources once per 250 ms, not once each).

Every figure is in bytes, computed in Python integers.  Nothing here calls
the engine.  The tests replace the sources through _set_sources().
"""

import sys as _sys
try:
    # (pyjs: the runtime's own clock; importing the time module would bring
    # _pytime, _tzrules and their file reading into every mode's start)
    import _time
except ImportError:  # (CPython)
    import time as _time

_NOMINAL = 1 << 30                 # (a host that cannot say: as before D0)
_RESERVE_BASE = 256 << 20
_NO_CEILING = 1 << 62              # (a cgroup v1 "limit" this large is none)
_SNAPSHOT_S = 0.1          # (the CPython total's snapshot)
_POLY_SNAPSHOT_S = 0.25    # (poly's share: the hardening review's 250 ms, D0)

# The kinds of memory a basis row may count or bound (plan-d0-domains-r2):
# CPython's heap; descendant processes; the JS heap's objects; ArrayBuffer
# backing stores; the Sagebrush engine instance's own Memory; any other
# WebAssembly Memory (a raster instance).  One per kind, whatever the
# runtime: a kind that can't occur in one is simply never charged there.
DOMAINS = ("child", "cpython-heap", "js-arraybuffer", "js-heap", "wasm-engine", "wasm-instance")
_ALL = list(DOMAINS)
_SELF = [d for d in DOMAINS if d != "child"]   # (this process's memory)


# ------------------------------------------------------------------ sources

class _Sources:
    """Where the figures are read: the real system, unless a test sets
    others (a fake root for /proc and /sys, fake resource limits, a fake
    Windows API, a fake runtime, a clock)."""

    root = ""
    platform = _sys.platform
    rlimits = None          # None: the resource module; else name -> (soft, hard)
    windows = None          # None: ctypes; else an object with the queries
    mac = None              # None: ctypes (libSystem); else an object with physical() and available()
    runtime = None          # None: _sbengine.capacity_parts() in pyjs
    clock = staticmethod(_time.monotonic)


_src = _Sources()


def _set_sources(**kw):
    """Tests only: replace the sources (keyword names as in _Sources);
    _set_sources() restores the real ones."""
    global _src, _poly_snap, _total_snap, _engine_snap, _totals_snap, _rows_snap, _cg_dirs, _api, _proc_scope
    _src = _Sources()
    _api = {}
    for k, v in kw.items():
        if not hasattr(_Sources, k):
            raise TypeError("no source %r" % k)
        setattr(_src, k, v)
    _poly_snap = _total_snap = _engine_snap = _totals_snap = _rows_snap = _cg_dirs = _proc_scope = None


try:
    # (pyjs: the runtime's own file read; open() would bring _pyjs_open and
    # io into the start of every mode whose start dispatches to the engine,
    # since each dispatch asks for poly's share, D0)
    import _fs
except ImportError:  # (CPython)
    _fs = None


def _read(path):
    try:
        if _fs is not None:
            return _fs.read(_src.root + path).decode("utf-8", "replace")
        with open(_src.root + path) as f:
            return f.read()
    except Exception:
        return None


def _int(text):
    try:
        return int(text.strip())
    except Exception:
        return None


def _kib_field(text, name):
    """A "Name:  1234 kB" field of /proc/meminfo or /proc/self/status, in
    bytes; None if absent."""
    if text is None:
        return None
    for line in text.splitlines():
        if line.startswith(name + ":"):
            parts = line.split()
            if len(parts) >= 2:
                n = _int(parts[1])
                if n is not None:
                    return n * 1024
    return None


# (the directories of this process's memory cgroups, found once: a
# process's cgroup doesn't change under it; their limits and usage are read
# at each call)
_cg_dirs = None


def _cgroup_dirs():
    """[("v2" or "v1", source, dir)] from /proc/self/cgroup, or
    None when it can't be read."""
    global _cg_dirs
    if _cg_dirs is not None:
        return _cg_dirs
    text = _read("/proc/self/cgroup")
    if text is None:
        return None
    out = []
    for line in text.splitlines():
        parts = line.split(":", 2)
        if len(parts) != 3:
            continue
        if parts[0] == "0" and parts[1] == "":
            path = parts[2].strip().rstrip("/")
            seen = 0
            while True:
                # (only the groups that have the controller's files: the
                # others never will under a running process)
                if _read("/sys/fs/cgroup" + path + "/memory.max") is not None:
                    out.append(("v2", "cgroup " + (path or "/"), "/sys/fs/cgroup" + path))
                if path == "" or seen > 64:
                    break
                path = path.rsplit("/", 1)[0]
                seen += 1
        elif "memory" in parts[1].split(","):
            # (v1 too: the group and each ancestor up to the hierarchy's
            # root, each limit against its own usage; a leaf unlimited, or
            # larger, leaves a tighter ancestor in force)
            path = parts[2].strip().rstrip("/")
            seen = 0
            while True:
                d = "/sys/fs/cgroup/memory" + path
                if _read(d + "/memory.limit_in_bytes") is not None:
                    out.append(("v1", "cgroup v1 " + (path or "/"), d))
                if path == "" or seen > 64:
                    break
                path = path.rsplit("/", 1)[0]
                seen += 1
    _cg_dirs = out
    return out


def _cgroups():
    """[(source, limit, used)] for this process's memory cgroup and its
    ancestors, v2 or v1; [] when it has none; None when it can't be read."""
    dirs = _cgroup_dirs()
    if dirs is None:
        return None
    out = []
    for kind, a, *b in dirs:
        if kind == "v2":
            lim = _read(b[0] + "/memory.max")
            if lim is not None and lim.strip() != "max":
                n, used = _int(lim), _less_cache(b[0] + "/memory.current", b[0], "inactive_file")
                if n is not None:
                    out.append((a, n, used))
        else:
            n = _int(_read(b[0] + "/memory.limit_in_bytes") or "")
            if n is not None and n < _NO_CEILING:
                out.append((a, n, _less_cache(b[0] + "/memory.usage_in_bytes", b[0], "total_inactive_file")))
    return out


def _less_cache(usage_path, d, key):
    """A cgroup's usage less the inactive file pages of its memory.stat (key:
    inactive_file for v2, total_inactive_file for v1's hierarchical usage),
    as the engine's ledger measures it (engine/ledger/src/measure.rs, #2770):
    page cache the kernel reclaims before refusing an allocation is not use;
    shmem (tmpfs) and active_file stay counted.  The two files are not one
    snapshot, so the stat is read between two reads of the usage, u1 and u2,
    and its figure c subtracted only when it fits both: max(u1, u2) - c when
    c <= min(u1, u2), else max(u1, u2) (a cache that grew or shrank between
    the reads is never subtracted from a usage it wasn't part of).  The
    usage as it is when the stat or the key can't be read; None when the
    usage can't be."""
    u1 = _int(_read(usage_path) or "")
    if u1 is None:
        return None
    c = None
    for line in (_read(d + "/memory.stat") or "").splitlines():
        k, _, v = line.partition(" ")
        if k == key:
            c = _int(v)
            break
    u2 = _int(_read(usage_path) or "")
    if u2 is None:
        return u1 if c is None else None
    hi = max(u1, u2)
    return hi - c if c is not None and c <= min(u1, u2) else hi


_resource_mod = 0  # (0: not tried yet; None: there is none)


def _resource():
    """The resource module, imported once (pyjs has none)."""
    global _resource_mod
    if _resource_mod == 0:
        try:
            import resource as r
        except Exception:
            r = None
        _resource_mod = r
    return _resource_mod


_PROC_LIMIT_ROWS = {"RLIMIT_AS": "Max address space", "RLIMIT_DATA": "Max data size"}
_PROC_LIMIT_HEAD = ["Limit", "Soft", "Limit", "Hard", "Limit", "Units"]
_DIGITS = frozenset("0123456789")
_proc_scope = None  # {name: None | bytes | False} while one observation (capacity(), _machine_total()) runs


def _proc_value(text, row):
    """One row of /proc/self/limits: None for an "unlimited" soft limit, the
    soft limit in bytes (0 included), or False: the row absent or there
    twice, not exactly soft, hard and "bytes", or either figure anything but
    "unlimited" or ASCII digits."""
    found = [l[len(row):] for l in text.splitlines()[1:] if l.startswith(row) and l[len(row):len(row) + 1] in (" ", "\t")]
    if len(found) != 1:
        return False
    fields = found[0].split()
    if len(fields) != 3 or fields[2] != "bytes":
        return False
    ok = lambda f: f == "unlimited" or (f != "" and set(f) <= _DIGITS)
    if not (ok(fields[0]) and ok(fields[1])):
        return False
    return None if fields[0] == "unlimited" else int(fields[0])


def _proc_rlimit(name):
    """The soft limit `name` (RLIMIT_AS, RLIMIT_DATA) from /proc/self/limits,
    for Linux without the resource module (pyjs on Node or Bun, whose
    /proc/self is the process running it): None, bytes or False as
    _proc_value says; False for everything when the file is missing, denied
    or empty, its header isn't the kernel's columns, or it holds a byte that
    didn't decode.  Read fresh: once per observation (capacity() or
    _machine_total(), both names from that one read, never kept past it, so
    a snapshot over that observation is no older than its own stamp:
    the TESTS review's H1), else once per call.  C delta plan-c-rlimit-pyjs r1."""
    if name not in _PROC_LIMIT_ROWS:
        return False
    if _proc_scope:
        return _proc_scope[name]
    text = _read("/proc/self/limits")
    good = bool(text) and "\ufffd" not in text and text.splitlines()[0].split() == _PROC_LIMIT_HEAD
    got = {n: _proc_value(text, row) if good else False for n, row in _PROC_LIMIT_ROWS.items()}
    if _proc_scope is not None:
        _proc_scope.update(got)
    return got[name]


class _ProcObservation:
    """One observation's /proc/self/limits: read at most once inside it,
    forgotten when it ends (an exception included); nested, the outer one's."""

    def __enter__(self):
        global _proc_scope
        self.outer = _proc_scope
        if _proc_scope is None:
            _proc_scope = {}

    def __exit__(self, *exc):
        global _proc_scope
        _proc_scope = self.outer
        return False


def _proc_observation(f):
    """f (capacity, _machine_total) as one observation: _ProcObservation."""
    def observed(*a, **k):
        with _ProcObservation():
            return f(*a, **k)
    observed.__name__, observed.__doc__ = f.__name__, f.__doc__
    return observed


def _rlimit(name):
    """The soft limit `name` (RLIMIT_AS, RLIMIT_DATA): None for none, or
    False when it can't be read.  Read from the test's figures, else the
    resource module (a getrlimit that fails is False: never /proc), else,
    only on Linux (the platform checked before any read), /proc/self/limits:
    pyjs's; a browser's platform is "browser", and its file system the
    user's, never read."""
    try:
        if _src.rlimits is not None:
            soft = _src.rlimits[name][0]
            inf = -1
        else:
            resource = _resource()
            if resource is None:
                if _src.platform != "linux":
                    return False
                soft = _proc_rlimit(name)
                if soft is None or soft is False:
                    return soft
                inf = -1
            else:
                soft = resource.getrlimit(getattr(resource, name))[0]
                inf = resource.RLIM_INFINITY
    except Exception:
        return False
    if soft == inf or soft < 0 or soft >= _NO_CEILING:
        return None
    return soft


def _windows():
    """The Windows sources: (job_limit or None, job_used, total, available,
    scope), or None when they can't be read (and then nothing finite is
    claimed).  scope: which job limit the figures are, "process" or "job"
    (_job_choice), None when not in a job or the source doesn't say."""
    w = _src.windows
    if w is None:
        w = _ctypes_api("windows", _CtypesWindows)
        if w is None:
            return None
    step = "physical"
    try:
        total, available = w.physical()
        step = "in_job"
        in_job = w.in_job()
        if not in_job:
            return (None, None, total, available, None)
        step = "job_limit"
        got = tuple(w.job_limit())
        # (a source with no scope, as an older one: unknown, read
        # conservatively by _job_domains)
        limit, used, scope = got if len(got) == 3 else got + (None,)
        return (limit, used, total, available, scope)
    except Exception as e:
        _note("windows-job", step, e)
        return None


# (why each source last failed, for diagnosis(): part -> "step: error")
_why = {}
# (the ctypes sources, made once: their library handles and, on macOS, the host port)
_api = {}


def _note(part, step, e):
    _why[part] = "%s: %s" % (step, (str(e) or type(e).__name__)[:200])


def _ctypes_api(name, make):
    """The real source `name`, made once (None, its reason noted, when it can't be)."""
    if name not in _api:
        try:
            _api[name] = make()
        except Exception as e:
            _note({"windows": "windows-job", "mac": "macos-host"}[name], "load", e)
            return None
    return _api[name]


def diagnosis():
    """Why each source the last capacity() could not read failed: {part:
    "step: error"} (the Windows job query, the macOS host statistics); {} when
    every one was read.  For logs and tests: it decides nothing."""
    return dict(_why)


def _mac():
    """macOS: (total, available) bytes of physical memory, or None when they
    can't be read (and then nothing finite is claimed from them)."""
    m = _src.mac
    if m is None:
        m = _ctypes_api("mac", _CtypesMac)
        if m is None:
            return None
    step = "physical"
    try:
        total = int(m.physical())
        if total <= 0:
            raise ValueError("a total of %d bytes" % total)
        step = "available"
        available = int(m.available())
        if available < 0:
            raise ValueError("%d bytes available" % available)
        return total, min(available, total)
    except Exception as e:
        _note("macos-host", step, e)
        return None


class _CtypesMac:
    """macOS through ctypes (libSystem's documented interfaces, no
    subprocess): physical memory from sysctlbyname("hw.memsize"); what is
    available from host_statistics64(HOST_VM_INFO64) as the free and the
    inactive pages times host_page_size.  Inactive pages are the ones the
    system reclaims first.  free_count already includes the speculative
    pages, so they aren't added twice; purgeable pages aren't added, so the
    figure errs low.  The host port is taken once."""

    _HOST_VM_INFO64 = 4

    def __init__(self):
        import ctypes
        import ctypes.util
        c = self.c = ctypes
        lib = self.lib = c.CDLL(ctypes.util.find_library("System") or "/usr/lib/libSystem.B.dylib", use_errno=True)
        lib.sysctlbyname.argtypes = [c.c_char_p, c.c_void_p, c.POINTER(c.c_size_t), c.c_void_p, c.c_size_t]
        lib.sysctlbyname.restype = c.c_int
        lib.mach_host_self.argtypes = []
        lib.mach_host_self.restype = c.c_uint
        lib.host_page_size.argtypes = [c.c_uint, c.POINTER(c.c_size_t)]
        lib.host_page_size.restype = c.c_int
        lib.host_statistics64.argtypes = [c.c_uint, c.c_int, c.c_void_p, c.POINTER(c.c_uint)]
        lib.host_statistics64.restype = c.c_int

        class VMStatistics64(c.Structure):
            # (struct vm_statistics64, as <mach/vm_statistics.h> declares it: counts in pages)
            _fields_ = [(n, c.c_uint) for n in ("free_count", "active_count", "inactive_count", "wire_count")] + \
                [(n, c.c_uint64) for n in ("zero_fill_count", "reactivations", "pageins", "pageouts", "faults", "cow_faults", "lookups", "hits", "purges")] + \
                [(n, c.c_uint) for n in ("purgeable_count", "speculative_count")] + \
                [(n, c.c_uint64) for n in ("decompressions", "compressions", "swapins", "swapouts")] + \
                [(n, c.c_uint) for n in ("compressor_page_count", "throttled_count", "external_page_count", "internal_page_count")] + \
                [("total_uncompressed_pages_in_compressor", c.c_uint64)]
        self.VM = VMStatistics64
        self.host = lib.mach_host_self()
        if not self.host:
            raise OSError("mach_host_self")

    def physical(self):
        c = self.c
        n, size = c.c_uint64(0), c.c_size_t(c.sizeof(c.c_uint64))
        if self.lib.sysctlbyname(b"hw.memsize", c.byref(n), c.byref(size), None, 0) != 0:
            raise OSError(c.get_errno(), "sysctlbyname hw.memsize")
        return n.value

    def available(self):
        c = self.c
        page = c.c_size_t(0)
        kr = self.lib.host_page_size(self.host, c.byref(page))
        if kr != 0 or not page.value:
            raise OSError("host_page_size: kern_return %d" % kr)
        vm = self.VM()
        count = c.c_uint(c.sizeof(vm) // 4)
        kr = self.lib.host_statistics64(self.host, self._HOST_VM_INFO64, c.byref(vm), c.byref(count))
        if kr != 0:
            raise OSError("host_statistics64: kern_return %d" % kr)
        return (int(vm.free_count) + int(vm.inactive_count)) * int(page.value)


_PROCESS_MEMORY, _JOB_MEMORY = 0x100, 0x200   # (JOB_OBJECT_LIMIT_*_MEMORY)


def _job_choice(flags, process_limit, process_used, job_limit, job_used):
    """The job limit a Windows process is under: (limit, used, scope).  A
    per-process limit (ProcessMemoryLimit, against this process's commit)
    or one for the whole job (JobMemoryLimit, against PeakJobMemoryUsed);
    with both, the one with the smaller remainder, the per-process one on a
    tie; (None, None, None) with neither.  scope says which: a per-process
    limit neither counts nor bounds a child's memory, a job's does
    (plan-d0-domains-r2 §1.2a)."""
    best = None
    if flags & _PROCESS_MEMORY:
        best = (process_limit, process_used, "process")
    if flags & _JOB_MEMORY:
        j = (job_limit, job_used, "job")
        if best is None or j[0] - j[1] < best[0] - best[1]:
            best = j
    return best if best is not None else (None, None, None)


def _job_domains(scope):
    """(includes, constrains) of the Windows job row by its scope."""
    if scope == "job":
        return _ALL, _ALL
    if scope == "process":
        return _SELF, _SELF
    return _SELF, _ALL   # (unknown: bounds the child, never seen counting it)


class _CtypesWindows:
    """The Windows API through ctypes: physical memory, and the limit of the
    job this process is in, if any.  A job's limit is set per process
    (ProcessMemoryLimit, against this process's commit) or for the whole job
    (JobMemoryLimit, against PeakJobMemoryUsed: the API gives no current job
    commit, and the peak is at least that, so the figure errs low)."""

    def __init__(self):
        import ctypes
        from ctypes import wintypes as w
        c = ctypes
        self.c, self.w = c, w
        k = self.k32 = c.WinDLL("kernel32", use_last_error=True)
        # (every call typed: a HANDLE is pointer-sized, and an untyped call
        # passes and returns a C int, which on 64-bit Windows isn't one)
        k.GetCurrentProcess.argtypes = []
        k.GetCurrentProcess.restype = w.HANDLE
        k.GlobalMemoryStatusEx.argtypes = [c.c_void_p]
        k.GlobalMemoryStatusEx.restype = w.BOOL
        k.IsProcessInJob.argtypes = [w.HANDLE, w.HANDLE, c.POINTER(w.BOOL)]
        k.IsProcessInJob.restype = w.BOOL
        k.QueryInformationJobObject.argtypes = [w.HANDLE, c.c_int, c.c_void_p, w.DWORD, c.POINTER(w.DWORD)]
        k.QueryInformationJobObject.restype = w.BOOL
        self.psapi = c.WinDLL("psapi", use_last_error=True)
        self.psapi.GetProcessMemoryInfo.argtypes = [w.HANDLE, c.c_void_p, w.DWORD]
        self.psapi.GetProcessMemoryInfo.restype = w.BOOL

    def _fail(self, name):
        return OSError("%s failed: winerror %d" % (name, self.c.get_last_error()))

    def physical(self):
        c = self.c

        class MEMORYSTATUSEX(c.Structure):
            _fields_ = [("dwLength", c.c_ulong), ("dwMemoryLoad", c.c_ulong), ("ullTotalPhys", c.c_ulonglong),
                        ("ullAvailPhys", c.c_ulonglong), ("ullTotalPageFile", c.c_ulonglong), ("ullAvailPageFile", c.c_ulonglong),
                        ("ullTotalVirtual", c.c_ulonglong), ("ullAvailVirtual", c.c_ulonglong), ("ullAvailExtendedVirtual", c.c_ulonglong)]
        m = MEMORYSTATUSEX()
        m.dwLength = c.sizeof(m)
        if not self.k32.GlobalMemoryStatusEx(c.byref(m)):
            raise self._fail("GlobalMemoryStatusEx")
        return int(m.ullTotalPhys), int(m.ullAvailPhys)

    def in_job(self):
        c, w = self.c, self.w
        r = w.BOOL()
        if not self.k32.IsProcessInJob(self.k32.GetCurrentProcess(), None, c.byref(r)):
            raise self._fail("IsProcessInJob")
        return bool(r.value)

    def job_limit(self):
        c = self.c

        class IO_COUNTERS(c.Structure):
            _fields_ = [(n, c.c_ulonglong) for n in ("r", "w", "o", "rb", "wb", "ob")]

        class BASIC(c.Structure):
            _fields_ = [("PerProcessUserTimeLimit", c.c_longlong), ("PerJobUserTimeLimit", c.c_longlong), ("LimitFlags", c.c_ulong),
                        ("MinimumWorkingSetSize", c.c_size_t), ("MaximumWorkingSetSize", c.c_size_t), ("ActiveProcessLimit", c.c_ulong),
                        ("Affinity", c.c_size_t), ("PriorityClass", c.c_ulong), ("SchedulingClass", c.c_ulong)]

        class EXTENDED(c.Structure):
            _fields_ = [("BasicLimitInformation", BASIC), ("IoInfo", IO_COUNTERS), ("ProcessMemoryLimit", c.c_size_t),
                        ("JobMemoryLimit", c.c_size_t), ("PeakProcessMemoryUsed", c.c_size_t), ("PeakJobMemoryUsed", c.c_size_t)]
        info = EXTENDED()
        if not self.k32.QueryInformationJobObject(None, 9, c.byref(info), c.sizeof(info), None):
            raise self._fail("QueryInformationJobObject")
        flags = info.BasicLimitInformation.LimitFlags
        commit = self._commit() if flags & _PROCESS_MEMORY else None
        return _job_choice(flags, int(info.ProcessMemoryLimit), commit, int(info.JobMemoryLimit), int(info.PeakJobMemoryUsed))

    def _commit(self):
        c, w = self.c, self.w

        class PMC(c.Structure):
            _fields_ = [("cb", w.DWORD), ("PageFaultCount", w.DWORD)] + [(n, c.c_size_t) for n in (
                "PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage", "QuotaPagedPoolUsage",
                "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage", "PrivateUsage")]
        p = PMC()
        p.cb = c.sizeof(p)
        if not self.psapi.GetProcessMemoryInfo(self.k32.GetCurrentProcess(), c.byref(p), p.cb):
            raise self._fail("GetProcessMemoryInfo")
        return int(p.PrivateUsage)


def _runtime_parts():
    """pyjs's own parts, from the runtime (never guessed here): [(source,
    limit, used, includes, constrains)]; [] in CPython.  A part with no
    domains, (source, limit, used) from an older engine or a test, gets
    none: it can never widen capacity()["domains"].  Each tuple carries a
    sixth item, True when the part named a constrained domain this module
    doesn't know: it is dropped from the list, but engine_rows must not
    read the rest as engine-only.  A seventh item is the part's extent
    (no-cliffs C r16b section 3.1): "instance" when the part declares that
    it bounds one WebAssembly memory's address space (its sixth field,
    only the runtime's own wasm engine part), else "shared"."""
    if _src.runtime is not None:
        parts = list(_src.runtime())
    elif not hasattr(_sys, "_sagebrush_heap_limit"):
        return []
    else:
        try:
            import _sbengine
            parts = list(_sbengine.capacity_parts())
        except Exception:
            return None
    out = []
    for p in parts:
        p = tuple(p)
        extent = "instance" if len(p) >= 6 and p[5] == "instance" else "shared"
        if len(p) >= 5:
            out.append((p[0], p[1], p[2], [d for d in DOMAINS if d in p[3]], [d for d in DOMAINS if d in p[4]],
                        any(d not in DOMAINS for d in p[4]), extent))
        else:
            out.append((p[0], p[1], p[2], [], [], False, "shared"))
    return out


# ------------------------------------------------------------------ the total

def heap_figure():
    """The total a memory guard takes its share of, in bytes: pyjs's heap
    limit, unchanged; in CPython the least of the cgroup limit, RLIMIT_AS,
    RLIMIT_DATA, the Windows job limit and physical memory, read now; a
    nominal 1 GiB when none can be read."""
    n = getattr(_sys, "_sagebrush_heap_limit", None)
    if n:
        return int(n)
    # (a total, not a usage: a snapshot at most 100 ms old; a
    # read costs about 90 us, and a guard runs at each matrix made)
    global _total_snap
    now = _src.clock()
    if _total_snap is None or now - _total_snap[0] >= _SNAPSHOT_S:
        _total_snap = (now, _machine_total()[0])
    return _total_snap[1]


_total_snap = None


@_proc_observation
def _machine_total():
    """(total, basis): see heap_figure."""
    limits = []
    if _src.platform == "win32":
        w = _windows()
        if w is None:
            return _NOMINAL, ["nominal"]
        job, _, total, _, _ = w
        limits.append(("physical", total))
        if job is not None:
            limits.append(("windows job", job))
    elif _src.platform == "darwin":
        m = _mac()
        if m is not None:
            limits.append(("hw.memsize", m[0]))
        for r in ("RLIMIT_AS", "RLIMIT_DATA"):
            v = _rlimit(r)
            if v is not None and v is not False:
                limits.append((r, v))
    else:
        for name, lim, _ in (_cgroups() or []):
            limits.append((name, lim))
        for r in ("RLIMIT_AS", "RLIMIT_DATA"):
            v = _rlimit(r)
            # (0 is a limit: only none, None, and unreadable, False, are not)
            if v is not None and v is not False:
                limits.append((r, v))
        t = _kib_field(_read("/proc/meminfo"), "MemTotal")
        if t:
            limits.append(("MemTotal", t))
    if not limits:
        return _NOMINAL, ["nominal"]
    m = min(v for _, v in limits)
    return m, [k for k, v in limits if v == m]


# ------------------------------------------------------------------ the engine's total

_native_engine = False  # pyjs with the native engine addon (engine.ts: _set_native_engine)


def _engine_domain():
    """The domain the Sagebrush engine allocates in: its own WebAssembly
    Memory in pyjs; natively, this process's heap (the engine is linked
    into the interpreter, or, in pyjs, loaded as the native addon)."""
    return "wasm-engine" if hasattr(_sys, "_sagebrush_heap_limit") and not _native_engine else "cpython-heap"


def _set_native_engine():
    """pyjs's engine is the native addon from now on (engine.ts, before its
    first call): its allocations are this process's heap, as the CPython
    extension's are, never a WebAssembly Memory."""
    global _native_engine, _engine_snap, _rows_snap
    _native_engine = True
    _engine_snap = _rows_snap = None


# (engine_total's status -> the ledger's status code, as the CPython package's)
_TOTAL_STATUS = {"observed": 0, "zero": 1, "nominal": 2}
# (D0's row names -> the ledger row's usage measure, as the CPython package's)
_MEASURES = {"RLIMIT_AS": "address_space", "RLIMIT_DATA": "data_segment", "MemAvailable": "physical",
             "windows job": "windows_job", "physical available": "windows_physical"}


def native_total_answer():
    """The native addon's total source (design N1 r3.3), the same answer the
    CPython package's _capacity_total gives its extension, as JSON text:
    {"ok": [bytes, status code, joint, [[kind, path or null, figure], ...]]}
    or {"error": text}.  A KeyboardInterrupt goes to the caller (engine.ts
    answers {"interrupted": true})."""
    import json
    try:
        t = engine_total()
        r = engine_rows()
        dirs = {name: (kind, d) for kind, name, d in (_cgroup_dirs() or [])}
        rows = []
        for row in r["rows"]:
            src, figure = row["source"], int(row["figure"])
            if src in dirs:
                kind, d = dirs[src]
                rows.append(["cgroup", d + ("/memory.current" if kind == "v2" else "/memory.usage_in_bytes"), figure])
            elif src in _MEASURES:
                rows.append([_MEASURES[src], None, figure])
            else:
                rows.append(["unknown", None, figure])
        if not r["complete"]:
            rows.append(["unknown", None, 0])
        return json.dumps({"ok": [int(t["bytes"]), _TOTAL_STATUS[t["status"]], bool(t["joint"]), rows]})
    except Exception as e:
        return json.dumps({"error": "%s: %s" % (type(e).__name__, e)})


def engine_total():
    """The constrained TOTAL of the engine's memory domain, for the engine
    ledger (no-cliffs plan C r10 section 1, D0's consumer contract):
    {"bytes", "status", "basis", "joint"}, from a snapshot at most 100 ms
    old.

    - bytes: the least `limit` among the rows that constrain the engine's
      domain (a total, not what is free: the ledger takes its reviewed
      share of it and counts its own live bytes against it);
    - status: "observed"; "zero" when that least limit is 0 (an observed
      zero stays zero); "nominal" when no row constrains the domain (then
      bytes is the nominal 1 GiB, tagged so, as heap_figure's fallback);
    - basis: the sources of the rows at that least limit;
    - joint: whether one of those rows also constrains a host domain (the
      same bytes bound host and engine: the ledger's joint-row check).

    It leaves heap_figure, capacity and poly_share as they are."""
    global _engine_snap
    now = _src.clock()
    if _engine_snap is not None and now - _engine_snap[0] < _SNAPSHOT_S:
        return dict(_engine_snap[1])
    domain = _engine_domain()
    host = [d for d in _SELF if d not in ("wasm-engine", "wasm-instance")]
    rows = [b for b in capacity()["basis"] if domain in b["constrains"]]
    if not rows:
        out = {"bytes": _NOMINAL, "status": "nominal", "basis": ["nominal"], "joint": False}
    else:
        m = min(b["limit"] for b in rows)
        least = [b for b in rows if b["limit"] == m]
        out = {"bytes": m, "status": "zero" if m == 0 else "observed", "basis": [b["source"] for b in least],
               "joint": any(d in host for b in least for d in b["constrains"])}
    _engine_snap = (now, out)
    return dict(out)


_engine_snap = None


def engine_totals():
    """The engine's totals by row extent (no-cliffs C r16b section 3.1):
    {"instance": ..., "shared": ...}, each as engine_total returns it but
    over that extent's applicable rows only, or None when it has none, from
    a snapshot at most 100 ms old.

    - instance: the rows that bound one WebAssembly memory's address space
      (declared by their producer; the runtime's own wasm engine part):
      retired engine instances are outside their scope;
    - shared: every other applicable row (process, cgroup, machine, a
      configured total, any aggregate engine budget, any row whose extent
      is not declared): retired instances count on them.

    When no row applies at all, shared is engine_total's nominal 1 GiB
    record and instance None, as before.  engine_total keeps its meaning
    (the least row over both extents) for D0's other consumers."""
    global _totals_snap
    now = _src.clock()
    if _totals_snap is not None and now - _totals_snap[0] < _SNAPSHOT_S:
        return {k: (None if v is None else dict(v)) for k, v in _totals_snap[1].items()}
    domain = _engine_domain()
    host = [d for d in _SELF if d not in ("wasm-engine", "wasm-instance")]
    rows = [b for b in capacity()["basis"] if domain in b["constrains"]]

    def least(sel):
        if not sel:
            return None
        m = min(b["limit"] for b in sel)
        at = [b for b in sel if b["limit"] == m]
        return {"bytes": m, "status": "zero" if m == 0 else "observed", "basis": [b["source"] for b in at],
                "joint": any(d in host for b in at for d in b["constrains"])}

    if not rows:
        out = {"instance": None, "shared": {"bytes": _NOMINAL, "status": "nominal", "basis": ["nominal"], "joint": False}}
    else:
        out = {"instance": least([b for b in rows if b.get("extent") == "instance"]),
               "shared": least([b for b in rows if b.get("extent") != "instance"])}
    _totals_snap = (now, out)
    return {k: (None if v is None else dict(v)) for k, v in out.items()}


_totals_snap = None


def engine_rows():
    """Every row that constrains the engine's domain, for the ledger's
    certification (no-cliffs plan C r17 section 1.2): {"rows": [{"source",
    "figure", "joint"}], "complete"}, from a snapshot at most 100 ms old.

    - rows: each applicable row (its `constrains` includes the engine's
      domain), joint unless it constrains EXACTLY the engine's domain (any
      other domain, a known one or one this module doesn't know, makes it
      joint: C r17 section 1.2, astra2's CORR-C2A-2);
    - complete: False when a constraint's figure could not be read
      (capacity's unknown parts, other than a row's unread usage) or a
      row's domains are unknown (an older part with none): then the
      ledger is not certified.

    engine_total keeps its contract (the rows at the least figure only);
    this is the view of all of them, which certification needs: a larger
    joint row can bind through its usage."""
    global _rows_snap
    now = _src.clock()
    if _rows_snap is None or now - _rows_snap[0] >= _SNAPSHOT_S:
        domain = _engine_domain()
        rec = capacity()
        complete = all(u.endswith(" usage") for u in rec["unknown_parts"])
        rows = []
        for b in rec["basis"]:
            if not b["constrains"]:
                complete = False  # (its domains unknown: it may constrain the engine)
            elif domain in b["constrains"]:
                joint = bool(b.get("unknown_domains")) or any(d != domain for d in b["constrains"])
                rows.append({"source": b["source"], "figure": b["limit"], "joint": joint})
        _rows_snap = (now, {"rows": rows, "complete": complete})
    out = _rows_snap[1]
    return {"rows": [dict(r) for r in out["rows"]], "complete": out["complete"]}


_rows_snap = None


def engine_uncertified():
    """For the WebAssembly ledger (no-cliffs plan C r17 section 1.3): True
    when some applicable row is joint (the instance has no fresh measure of
    a row that also bounds a host domain) or the classification is
    incomplete; False only when every applicable row is engine-only."""
    r = engine_rows()
    return (not r["complete"]) or any(row["joint"] for row in r["rows"])


# ------------------------------------------------------------------ free now

@_proc_observation
def capacity():
    """The memory observed free now (plan-d-memory-message-r3 §1d):
    {"bytes", "basis", "unknown_parts", "observed_at", "reserve_bytes"}.
    bytes is the least `remaining` over the observed sources (None if none
    is observable, and always None on Windows when its sources can't be
    read); reserve_bytes is 256 MiB + ceil(bytes / 10)."""
    basis, unknown = [], []
    _why.clear()

    def add(source, limit, used, includes=_ALL, constrains=_ALL, **extra):
        if limit is None:
            return
        rem = None if used is None else max(0, int(limit) - int(used))
        # (a usage not read counts nothing)
        row = {"source": source, "limit": int(limit), "used": None if used is None else int(used), "remaining": rem,
               "includes": [] if used is None else list(includes), "constrains": list(constrains), "extent": "shared"}
        row.update(extra)
        basis.append(row)
        if rem is None:
            unknown.append(source + " usage")

    if _src.platform == "win32":
        w = _windows()
        if w is None:
            # (then the figure is unknown, whatever the other parts say: _record)
            unknown.append("windows-job")
        else:
            job, job_used, total, available, scope = w
            add("physical available", total, total - available)
            if job is not None:
                inc, con = _job_domains(scope)
                add("windows job", job, job_used, inc, con, scope=scope)
    elif _src.platform == "darwin":
        m = _mac()
        if m is None:
            unknown.append("macos-host")
        else:
            total, available = m
            add("macos-host", total, total - available)
        # (the process's resource limits, as on Linux; macOS has no
        # /proc/self/status to measure them against, so their usage is
        # unknown: shown, never the binding figure)
        for r in ("RLIMIT_AS", "RLIMIT_DATA"):
            v = _rlimit(r)
            if v is False:
                unknown.append(r)
            elif v is not None:
                add(r, v, None, _SELF, _SELF)
    else:
        groups = _cgroups()
        if groups is None:
            unknown.append("cgroup")
        else:
            for name, lim, used in groups:
                add(name, lim, used)
        status = None  # (read only when a limit is set)
        for r, field in (("RLIMIT_AS", "VmSize"), ("RLIMIT_DATA", "VmData")):
            v = _rlimit(r)
            if v is False:
                unknown.append(r)
            elif v is not None:
                if status is None:
                    status = _read("/proc/self/status") or ""
                used = _kib_field(status, field)
                # (this process's address space: not a child's)
                add(r, v, used, _SELF, _SELF)
        meminfo = _read("/proc/meminfo")
        avail, total = _kib_field(meminfo, "MemAvailable"), _kib_field(meminfo, "MemTotal")
        if avail is None or total is None:
            unknown.append("MemAvailable")
        else:
            add("MemAvailable", total, total - avail)
    parts = _runtime_parts()
    if parts is None:
        unknown.append("runtime")
    else:
        for source, lim, used, inc, con, unnamed, extent in parts:
            if unnamed:
                add(source, lim, used, inc, con, unknown_domains=True, extent=extent)
            else:
                add(source, lim, used, inc, con, extent=extent)
    return _record(basis, unknown)


def _record(basis, unknown):
    rems = [b["remaining"] for b in basis if b["remaining"] is not None]
    # (Windows with its sources unread: unknown, never a finite figure from
    # the others)
    n = None if ("windows-job" in unknown or not rems) else min(rems)
    return {"bytes": n, "basis": basis, "unknown_parts": unknown, "observed_at": _time.time(),
            "reserve_bytes": reserve_bytes(n), "domains": [] if n is None else _domains(basis)}


def _domains(basis):
    """The domains the rows with a finite remainder vouch for: included by
    one of them (observed), and constrained by none that doesn't include
    it (not contradicted) (plan-d0-domains-r2 §1.3)."""
    rows = [b for b in basis if b["remaining"] is not None]
    seen = {d for b in rows for d in b.get("includes", ())}
    blind = {d for b in rows for d in b.get("constrains", ()) if d not in b.get("includes", ())}
    return [d for d in DOMAINS if d in seen and d not in blind]


def reserve_bytes(n):
    """256 MiB + ceil(n / 10): never smaller than stated; 256 MiB for None."""
    return _RESERVE_BASE if n is None else _RESERVE_BASE + -(-n // 10)


def effective_guard_bytes(record):
    """max(0, bytes - reserve_bytes), or None when bytes is None."""
    n = record["bytes"]
    return None if n is None else max(0, n - record["reserve_bytes"])


def less_gaps(record, collect=False):
    """record (capacity()'s), with the gaps in V8's pages (engine.ts: heap_gaps) counted as used; for a guard whose many
    small values can fill the heap until V8 gives up.  The gaps may be pages whose values are gone: before refusing for
    them alone, collect: the record is then made anew after the collection.  A host with no figure: record as it is."""
    gaps = 0
    if hasattr(_sys, "_sagebrush_heap_limit"):
        try:
            import _sbengine
            gaps = _sbengine.heap_gaps(collect)
        except Exception:
            pass
    if collect:
        record = capacity()
    if not record or record["bytes"] is None or not gaps:
        return record
    n = record["bytes"]
    for b in record["basis"]:
        if b["source"] == "js heap" and b["remaining"] is not None:
            n = min(n, max(0, b["remaining"] - gaps))
    return dict(record, bytes=n, reserve_bytes=reserve_bytes(n))


# ------------------------------------------------------------------ poly

_poly_snap = None
# (the age in seconds of the observation poly_share last returned: the
# host's engine.ts reuses a pushed share only until that observation is
# 250 ms old, one freshness budget for both caches, D0)
_poly_age = 0.0


def poly_share():
    """The memory of one default polynomial factorization, in bytes:
    share_of(the bytes observed free), or None (the engine then keeps its
    512 MiB), from a snapshot at most 250 ms old.  The JS heap is left out
    of it: the engine allocates its own (WebAssembly) memory, outside it.

    (Top-level factorizations in one host worker are serialized: one
    interpreter thread calls the engine.  The share is a per-factorization
    cap, not an aggregate one: concurrent native top-level factorizations
    would each get it, and would need their own aggregate admission
    review, daybreak2's D0 r2 condition.)"""
    global _poly_snap, _poly_age
    now = _src.clock()
    if _poly_snap is not None and now - _poly_snap[0] < _POLY_SNAPSHOT_S:
        _poly_age = now - _poly_snap[0]
        return _poly_snap[1]
    # (the engine's memory is its own: the JS heap does not bound it)
    rec = capacity()
    rec = _record([b for b in rec["basis"] if b["source"] != "js heap"], [u for u in rec["unknown_parts"] if u != "js heap usage"])
    share = share_of(rec["bytes"])
    _poly_snap = (now, share)
    _poly_age = 0.0
    return share


def room():
    """The bytes the Python side may still take, read now: the least left
    under any limit seen, less the reserve, but at least a quarter of it
    (the memory ledger's own rule, engine/ledger room_for).  Where nothing
    can be read, a quarter of heap_figure().  In a JavaScript engine at least
    that quarter, as every other guard there: its use counts what it has not
    collected yet, and WebAssembly's memory holds no Python object."""
    rec = capacity()
    n = _record([b for b in rec["basis"] if b["source"] != "wasm engine"], rec["unknown_parts"])["bytes"]
    if n is None:
        return heap_figure() // 4
    free = max(n - reserve_bytes(n), n // 4)
    return max(free, heap_figure() // 4) if hasattr(_sys, "_sagebrush_heap_limit") else free


def share_of(n):
    """The poly share for n bytes observed free (None: None):
    max(floor(max(0, n - reserve_bytes(n)) / 2), floor(n / 4)), between
    floor(n / 4) and floor(n / 2).  The reserve sizes large sessions; a
    small one keeps a quarter of what is free (with the reserve alone,
    under about 284 MiB free every factorization, x^2 - 1 too, would be
    refused: the amendment to D0 r2 §3 and D r3 §1d, daybreak2 and astra).
    0 stays 0 (refused), as None stays None (the default)."""
    if n is None:
        return None
    return max(max(0, n - reserve_bytes(n)) // 2, n // 4)
