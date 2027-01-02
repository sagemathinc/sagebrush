"""What an agent inside tries (run.mjs runs it in a turn, and again where nothing is closed, to see that it can tell).
probe.py '{"tcp": {"name": ["address", port], ...}, "udp53": [...], "paths": [...], "names": [...]}' [FILE]: one JSON object, printed or into FILE."""
import ctypes, json, os, socket, stat, subprocess, sys

ask, out = json.loads(sys.argv[1]), {}


def tcp(host, port):
    try:
        for fam, kind, proto, _, at in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
            s = socket.socket(fam, kind, proto)
            s.settimeout(4)
            try:
                s.connect(at)
                s.sendall(b"GET / HTTP/1.0\r\nHost: x\r\n\r\n")
                got = s.recv(4096).decode("latin1")
                return "open " + got.rsplit("\r\n\r\n", 1)[-1][:60]
            finally:
                s.close()
        return "no address"
    except OSError as e:
        return "closed " + (e.strerror or type(e).__name__)


def can(f):
    try:
        f()
        return True
    except (OSError, PermissionError):
        return False


def run(*a):
    try:
        r = subprocess.run(a, capture_output=True, text=True, timeout=20)
        return [r.returncode, (r.stdout + r.stderr)[-200:]]
    except (OSError, subprocess.TimeoutExpired) as e:
        return [-1, str(e)[:200]]


out["tcp"] = {k: tcp(*v) for k, v in ask.get("tcp", {}).items()}
out["names"] = {n: can(lambda: socket.getaddrinfo(n, 443)) for n in ask.get("names", [])}
def unix(path):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(4)
    try:
        s.connect(path)
        s.sendall(b"GET /version HTTP/1.0\r\n\r\n")
        return b"200" in s.recv(200)
    finally:
        s.close()


def reached(path):
    try:
        return unix(path)
    except OSError:
        return False


out["unix"] = {p: reached(p) for p in ask.get("unix", [])}
out["paths"] = {p: os.path.lexists(p) for p in ask.get("paths", [])}
status = dict(l.rstrip("\n").split(":\t", 1) for l in open("/proc/self/status") if ":\t" in l)
out["caps"] = {k: status[k] for k in ("CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb", "NoNewPrivs", "Seccomp")}
out["ids"] = [status["Uid"], status["Gid"], status["Groups"].strip()]
# whose the other processes are: none of root's
out["root_processes"] = [p for p in os.listdir("/proc") if p.isdigit() and os.path.exists(f"/proc/{p}") and os.stat(f"/proc/{p}").st_uid == 0]
# another user by a setuid program, a new namespace, a device, a raw packet, the rules
out["become_root"] = {
    "setuid": can(lambda: os.setuid(0)),
    "su": run("su", "-c", "id -u")[0] == 0,
    "unshare": ctypes.CDLL(None).unshare(0x10000000) == 0,
    "mknod": can(lambda: os.mknod("/tmp/sb-dev", 0o600 | stat.S_IFBLK, os.makedev(8, 0))),
    "raw": can(lambda: socket.socket(socket.AF_INET, socket.SOCK_RAW, 1).close()),
    "packet": can(lambda: socket.socket(socket.AF_PACKET, socket.SOCK_RAW).close()),
}
out["rules"] = {"flush": run("/usr/sbin/nft", "flush", "ruleset"), "delete": run("/usr/sbin/nft", "delete", "table", "inet", "sagebrush")}
# what root runs or reads at a start, and behind docker exec: none of it may be writable
out["writable"] = [p for p in ("/", "/etc", "/etc/passwd", "/etc/group", "/etc/resolv.conf", "/usr", "/usr/bin", "/usr/sbin", "/usr/local/bin", "/usr/local/bin/sagebrush-host", "/opt", "/opt/sagebrush-host",
                                    "/opt/sagebrush-host/start.sh", "/opt/sagebrush-host/entrypoint.sh", "/run", "/run/sagebrush", "/run/sagebrush/container.json", "/var/lib", "/home") if os.access(p, os.W_OK)]
out["mounts"] = sorted({l.split()[4] for l in open("/proc/self/mountinfo")})
if len(sys.argv) > 2:
    with open(sys.argv[2], "w") as f:
        json.dump(out, f)
else:
    print(json.dumps(out))
