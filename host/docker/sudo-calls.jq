# Docker's own list of system calls (github.com/moby/profiles, seccomp/default.json at 8c7b0d24, Apache License 2.0), changed here: no file gets the bits that let a program
# run as its owner or its group (04000, 02000). For SB_SUDO=on.
# A call that gives a mode is allowed where neither bit is in it; else it's refused as Docker refuses, with EPERM. openat2 hides its mode
# from a list, so it's "not there" (ENOSYS), as io_uring is, and libraries take openat. Calls of other kinds of processor are refused whole.
def clean($i): {index: $i, value: 3072, valueTwo: 0, op: "SCMP_CMP_MASKED_EQ"};
def makes_none($i): {index: $i, value: 4194368, valueTwo: 0, op: "SCMP_CMP_MASKED_EQ"};
def allow($names; $arg): {names: $names, action: "SCMP_ACT_ALLOW", args: [$arg]};
["chmod", "fchmod", "creat", "mknod", "fchmodat", "fchmodat2", "mknodat", "open", "openat", "mkdir", "mkdirat"] as $mode
| ["openat2", "io_uring_setup", "io_uring_enter", "io_uring_register"] as $hidden
| .archMap |= map(.subArchitectures = [])
| .syscalls |= (map(.names -= ($mode + $hidden)) | map(select(.names != [])))
| .syscalls += [
    allow(["chmod", "fchmod", "creat", "mknod", "mkdir"]; clean(1)),
    allow(["fchmodat", "fchmodat2", "mknodat", "mkdirat", "open"]; clean(2)),
    allow(["openat"]; clean(3)),
    allow(["open"]; makes_none(1)),
    allow(["openat"]; makes_none(2)),
    {names: $hidden, action: "SCMP_ACT_ERRNO", errnoRet: 38}
  ]
