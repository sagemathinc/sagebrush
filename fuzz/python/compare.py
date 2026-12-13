"""The one comparison the Python differential fuzzer's tools share (classify.py, shrink.py, pin.py).

A run's output is a list of lines. A line HELD or FREE (the reference's, gen/files.cjs's R(p)) or "-" (Sagebrush's)
marks the read value after it; other lines are values too. A value the reference marked HELD was read while a writer of
that file was still open there, the accepted held-writer divergence (design/python-deviations.md): it never counts.
Values are compared by position, a missing one (a crash or timeout ended the output early) differing from any value, so
a run that loses later reads differs at each of them whatever the HELD reads before."""

MISSING = None


def reads(out):
    # ([(mark, value)]: mark HELD, FREE, "-" or None)
    vals, i = [], 0
    while i < len(out):
        if out[i] in ("HELD", "FREE", "-") and i + 1 < len(out):
            vals.append((out[i], out[i + 1]))
            i += 2
        else:
            vals.append((None, out[i]))
            i += 1
    return vals


def _at(rs, i):
    return rs[i][1] if i < len(rs) else MISSING


def counted(ref):
    # (the positions that count: every value the reference did not mark HELD)
    return [i for i, (m, _) in enumerate(ref) if m != "HELD"]


def bad_reads(ref, x):
    # (positions where x differs from the reference, HELD reads aside; a value past the reference's last is extra output
    # and differs too)
    bad = [i for i in counted(ref) if _at(x, i) != ref[i][1]]
    return bad + list(range(len(ref), len(x)))


def agrees(ref_files, ref_out, files, out, ref_rc=None, rc=None):
    # (the same files, the same counted reads, and, when both are recorded, the same exit status)
    return files == ref_files and not bad_reads(reads(ref_out), reads(out)) and (ref_rc is None or rc is None or ref_rc == rc)


def files_regressed(cf, bf, hf):
    # (a file the reference and the base leave alike and the head leaves otherwise, or not at all)
    return sorted(f for f in set(cf) | set(bf) | set(hf) if bf.get(f) == cf.get(f) and hf.get(f) != cf.get(f))


def reads_regressed(ref, base, head):
    # (positions where the base reads what the reference does and the head does not, HELD reads aside; extra output
    # from the head where the base has none)
    bad = [i for i in counted(ref) if _at(base, i) == ref[i][1] and _at(head, i) != ref[i][1]]
    if len(head) > len(ref) and len(base) <= len(ref):
        bad.append(len(ref))
    return bad


def held_early(ref, x, positions, ref_files, files, ref_rc=None, rc=None):
    # (the held-writer class, ruled on December 13: Sagebrush shows a still-held writer's data at a read where CPython's
    # buffer holds it back, so a later read differs too. Such differences are accepted only when every one comes after a
    # read the reference marked HELD and the end state is CPython's: the same files once every handle is closed (the
    # program closes them, and the interpreter flushes the rest at exit) and the same exit status. The data then was
    # shown earlier, never different nor lost; any other difference counts, and so does a run that printed fewer values
    # or more (a crash, a timeout) than the reference)
    return bool(positions) and len(x) == len(ref) and files == ref_files and (ref_rc is None or rc is None or ref_rc == rc) and \
        all(any(m == "HELD" for m, _ in ref[:i]) for i in positions)


def reads_fixed(ref, base, head):
    return [i for i in counted(ref) if _at(base, i) != ref[i][1] and _at(head, i) == ref[i][1]]


def rc_regressed(ref_rc, base_rc, head_rc):
    return None not in (ref_rc, base_rc, head_rc) and base_rc == ref_rc and head_rc != ref_rc


def record(row, name):
    # (a run.py record's (files, output lines, exit status); records before the status was kept have None)
    v = row[name]
    return v[0], v[1], (v[2] if len(v) > 2 else None)
