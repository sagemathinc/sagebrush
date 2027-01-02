"""What a folder of a Mac's does when it's mounted in the container (mac-trial.sh runs it there, as the agents' user):
mac-inside.py FOLDER [VOLUME]: a line for each question. With VOLUME, how long the same work takes in both."""
import ctypes, os, select, shutil, struct, subprocess, sys, time

at = os.path.join(sys.argv[1], "inside")
shutil.rmtree(at, ignore_errors=True)
os.mkdir(at)


def say(what, f):
    try:
        r = f()
    except Exception as e:
        r = f"NO ({type(e).__name__}: {getattr(e, 'strerror', None) or e})"
    print(f"{what}: {r}", flush=True)


def put(name, text="x"):
    p = os.path.join(at, name)
    with open(p, "w") as f:
        f.write(text)
    return p


def fs():
    m = [l.split() for l in open("/proc/self/mountinfo")]
    for l in m:
        if l[4].replace("\\040", " ") == sys.argv[1]:
            return f"{l[l.index('-') + 1]} {l[5]} {l[-1]}"


def rename_big():
    d = os.path.join(at, "big")
    os.mkdir(d)
    for i in range(3000):
        put(f"big/{i}")
    t = time.time()
    os.rename(d, d + "2")
    return f"{(time.time() - t) * 1000:.1f} ms for 3000 files"


def link():
    a = put("one")
    os.link(a, a + "-link")
    return os.stat(a).st_nlink == 2


def xattr():
    a = put("attr")
    os.setxattr(a, "user.sagebrush", b"1")
    return os.getxattr(a, "user.sagebrush") == b"1"


def case():
    put("Case")
    return "two files" if not os.path.exists(os.path.join(at, "case")) else "one file (the Mac takes Case and case for the same)"


def dates():
    a = put("dated")
    os.utime(a, ns=(1_600_000_000_123_456_789, 1_600_000_000_123_456_789))
    return os.stat(a).st_mtime_ns


def rights():
    a, got = put("mode"), []
    for m in (0o600, 0o755, 0o444):
        os.chmod(a, m)
        got.append(oct(os.stat(a).st_mode & 0o7777))
    return " ".join(got)


def flush():
    a = put("flushed", "x" * 1_000_000)
    t, fd = time.time(), os.open(a, os.O_RDONLY)
    os.fsync(fd)
    os.close(fd)
    fd = os.open(at, os.O_RDONLY)
    os.fsync(fd)
    os.close(fd)
    return f"{(time.time() - t) * 1000:.1f} ms"


def symlink():
    p = os.path.join(at, "sym")
    os.symlink("one", p)
    return os.readlink(p)


def watched():
    c = ctypes.CDLL(None, use_errno=True)
    fd = c.inotify_init1(os.O_NONBLOCK)
    if c.inotify_add_watch(fd, at.encode(), 0x00000FFF) < 0:
        raise OSError(ctypes.get_errno(), "inotify_add_watch")
    open(os.path.join(sys.argv[1], "now-the-mac"), "w").close()  # (the Mac's side writes inside/from-the-mac when it sees this)
    end = time.time() + 20
    while time.time() < end:
        if select.select([fd], [], [], 1)[0]:
            b = os.read(fd, 65536)
            while b:
                n = struct.unpack("iIII", b[:16])[3]
                if b[16 : 16 + n].rstrip(b"\0") == b"from-the-mac":
                    return "told at once"
                b = b[16 + n :]
    return "not told" + (", though the file is there" if os.path.exists(os.path.join(at, "from-the-mac")) else ", and the file isn't there either")


def work(d):
    d = os.path.join(d, "speed")
    shutil.rmtree(d, ignore_errors=True)
    os.mkdir(d)
    t = time.time()
    for i in range(3000):
        with open(f"{d}/{i}.c", "w") as f:
            f.write(f"int f{i}(void) {{ return {i}; }}\n")
    a = time.time()
    git = ["git", "-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run(git + ["init", "-q"], check=True)
    subprocess.run(git + ["add", "."], check=True)
    subprocess.run(git + ["commit", "-qm", "x"], check=True)
    b = time.time()
    subprocess.run(["sh", "-c", f"cd '{d}' && for i in $(seq 0 99); do gcc -c $i.c -o $i.o || exit 1; done"], check=True)
    c = time.time()
    shutil.rmtree(d)
    return f"3000 files {a - t:.2f} s, git add and commit {b - a:.2f} s, 100 compiles {c - b:.2f} s, removed {time.time() - c:.2f} s"


say("file sharing", fs)
say("the folder's owner, as seen inside", lambda: f"{os.stat(sys.argv[1]).st_uid}:{os.stat(sys.argv[1]).st_gid}, and I am {os.getuid()}:{os.getgid()}")
say("a file made inside, its owner as seen inside", lambda: os.stat(put("made-inside")).st_uid)
for what, f in (("rename a large folder", rename_big), ("hard links", link), ("extended attributes", xattr), ("names that differ in case", case), ("a date to the nanosecond (1600000000123456789)", dates),
                ("rights (0o600 0o755 0o444)", rights), ("flush to the disk", flush), ("symbolic links", symlink), ("told of a change from the Mac", watched)):
    say(what, f)
if len(sys.argv) > 2:
    say("speed, in the Mac's folder", lambda: work(sys.argv[1]))
    say("speed, in a Docker volume", lambda: work(sys.argv[2]))
