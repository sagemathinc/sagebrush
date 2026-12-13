"""The one comparison the Python differential fuzzer's tools share (classify.py, shrink.py, pin.py).

A run's output is a list of lines. A line HELD or FREE (the reference's, gen/files.cjs's R(p)) or "-" (Sagebrush's)
marks the read value after it; other lines are values too. A value the reference marked HELD was read while a writer of
that file was still open there, the accepted held-writer divergence (design/python-deviations.md): it never counts.
Values are compared by position, a missing one (a crash or timeout ended the output early) differing from any value, so
a run that loses later reads differs at each of them whatever the HELD reads before."""

import ast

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
    # (the same files, as many values with the same counted reads, and, when both are recorded, the same exit status)
    r, x = reads(ref_out), reads(out)
    return files == ref_files and len(x) == len(r) and not bad_reads(r, x) and (ref_rc is None or rc is None or ref_rc == rc)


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


def marked_paths(ref, paths):
    # ({position: path} for the reads R(p) marked, in the order of the program's R(p) calls (paths); None when they do
    # not fit)
    where, k = {}, 0
    for i, (m, _) in enumerate(ref):
        if m in ("HELD", "FREE"):
            if paths is None or k >= len(paths):
                return None
            where[i] = paths[k]
            k += 1
    return where


def text_prefix(value, content):
    # (value, a repr of the text R(p) read, is a prefix of the file's final bytes read as R(p) reads them: UTF-8 with
    # newlines translated)
    try:
        v = ast.literal_eval(value)
    except (ValueError, SyntaxError):
        return False
    if not isinstance(v, str) or content is None:
        return False
    return content.decode("utf-8", "replace").replace("\r\n", "\n").replace("\r", "\n").startswith(v)


def held_early(ref, x, positions, ref_files, files, ref_rc=None, rc=None, paths=None, contents=None):
    # (the held-writer class, ruled on December 13: Sagebrush shows a still-held writer's data at a read where CPython's
    # buffer still holds it back. Accepted only as the same bytes shown EARLIER: each differing value is a read R(p)
    # marked FREE, of a path p a read marked HELD came before, and it is a value CPython shows for p later or a prefix of
    # p's final contents (contents: the reference's, {name: bytes}); and the end state is CPython's: the same files once
    # every handle is closed, the same exit status, as many values. Anything else counts. paths: the program's R(p)
    # paths in order; without them nothing is accepted)
    if not positions or len(x) != len(ref) or files != ref_files or not (ref_rc is None or rc is None or ref_rc == rc):
        return False
    where = marked_paths(ref, paths)
    if where is None:
        return False
    for i in positions:
        if ref[i][0] != "FREE" or i not in where:
            return False
        p, v = where[i], x[i][1]
        if not any(ref[j][0] == "HELD" and where.get(j) == p for j in range(i)):
            return False
        later = any(where.get(j) == p and ref[j][1] == v for j in range(i + 1, len(ref)))
        if not (later or text_prefix(v, (contents or {}).get(p))):
            return False
    return True


def reads_fixed(ref, base, head):
    return [i for i in counted(ref) if _at(base, i) != ref[i][1] and _at(head, i) == ref[i][1]]


def rc_regressed(ref_rc, base_rc, head_rc):
    return None not in (ref_rc, base_rc, head_rc) and base_rc == ref_rc and head_rc != ref_rc


def record(row, name):
    # (a run.py record's (files, output lines, exit status); records before the status was kept have None)
    v = row[name]
    return v[0], v[1], (v[2] if len(v) > 2 else None)


def contents(row, name):
    # (the files' final bytes, for files of 64 KiB or less, {name: bytes}; {} in records before they were kept)
    v = row[name]
    return {n: c.encode("latin-1") for n, c in v[3].items()} if len(v) > 3 else {}


def r_paths(program):
    # (the paths of a program's R(p) calls, in order: straight-line code, so its reads come in this order)
    import re
    return re.findall(r"^R\('([^']*)'\)$", program, re.M)
