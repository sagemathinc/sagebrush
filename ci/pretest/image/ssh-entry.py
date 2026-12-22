#!/usr/bin/python3 -I
# The forced command for `pretest` (authorized_keys: restrict,command=...): the only two things the controller can do
# over SSH. Words arrive in SSH_ORIGINAL_COMMAND split on single spaces, each from a closed character set, so no word is
# ever a shell string. Never exits 255 (that's ssh's own failure, which the controller reads as infrastructure).
#   run <args...>          worker-run.mjs as the PR uid, its output discarded (the result is result.json)
#   check                  the SEC D2 rule check (check-rules.sh, as root)
#   fetch <name> <max>     one regular file in /var/lib/pretest owned by pr, at most max+1 bytes, to stdout
import os, re, stat, subprocess, sys

WORD = re.compile(r"[A-Za-z0-9._:/=,@+-]{1,200}")
NAME = re.compile(r"[a-z0-9][a-z0-9._-]{0,63}")
DIR = "/var/lib/pretest"
PR_UID = 2000
CHECK_ITEMS = {"check-rules: " + x for x in (
    "resolver query failed", "v4 udp 53 drop missing", "v4 tcp 53 drop missing", "v4 reject missing", "v6 reject missing",
    "resolv.conf isn't the stub", "resolv.conf names the metadata address", "a link's DNS is the metadata address",
    "resolved.conf isn't root's")}


def done(code):
    sys.stdout.flush()
    os._exit(code if code != 255 else 254)


words = os.environ.get("SSH_ORIGINAL_COMMAND", "").split(" ")
if not words or len(words) > 65 or not all(WORD.fullmatch(w) for w in words):
    done(64)
verb, args = words[0], words[1:]
null = subprocess.DEVNULL
if verb == "run":
    r = subprocess.run(["/usr/bin/sudo", "-n", "-u", "pr", "--", "/usr/bin/node", "/opt/pretest/worker-run.mjs", *args],
                       stdin=null, stdout=null, stderr=null, close_fds=True)
    done(r.returncode if r.returncode >= 0 else 128 - r.returncode)
elif verb == "check" and not args:
    r = subprocess.run(["/usr/bin/sudo", "-n", "/opt/pretest/check-rules.sh"], stdin=null, stdout=null, stderr=subprocess.PIPE)
    # (the failed checks' names, check-rules.sh's own fixed text, relayed only when they are exactly one of them)
    if r.returncode != 0:
        for line in r.stderr.decode("ascii", "replace").splitlines()[:16]:
            if line in CHECK_ITEMS:
                sys.stdout.write(line + "\n")
    done(0 if r.returncode == 0 else 1)
elif verb == "fetch" and len(args) == 2 and NAME.fullmatch(args[0]) and args[1].isdigit():
    cap = int(args[1])
    if not 1 <= cap <= 16 << 20:
        done(64)
    try:
        dfd = os.open(DIR, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        fd = os.open(args[0], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dfd)
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != PR_UID or st.st_nlink != 1:
            done(66)
        left = cap + 1
        out = sys.stdout.buffer
        while left > 0:
            b = os.read(fd, min(left, 65536))
            if not b:
                break
            out.write(b)
            left -= len(b)
        done(0)
    except OSError:
        done(66)
done(64)
