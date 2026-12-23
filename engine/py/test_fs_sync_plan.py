#!/usr/bin/env python3
"""fs-sync's pure planner (sagebrush/fs_sync/plan.py; design/fs-sync.md §2.2-§2.4, §3.4): each row of §2.2's table
in each mode, the first sync, conflicts and their copy names, the snapshot rules and the delete guard."""

import itertools
import unicodedata

from sagebrush.fs_sync import plan as P
from sagebrush.fs_sync.plan import Base, Local, Remote

A, B_, C, D = "a" * 64, "b" * 64, "c" * 64, "d" * 64
F1, F2 = "f1" * 8, "f2" * 8


def one(local=None, remote=None, base=None, mode=P.BOTH, path="x.txt", computer="lap"):
    """The plan for one path, with hashes l, r, b (None: absent): its single step, or None."""
    loc = {path: Local(local)} if local else {}
    rem = {path: Remote("file", F1, sha256=remote)} if remote else {}
    row = {path: Base(base, F1)} if base else {}
    # (a base that only has this path still makes it "not a first sync")
    pl = P.plan(loc, rem, row, mode, computer)
    assert len(pl.steps) <= 1, pl.steps
    return pl.steps[0] if pl.steps else None


def kind(step):
    return None if step is None else step.kind


def test_table_rows_both_ways():
    # L = R (any B): nothing, the base takes L
    assert kind(one(A, A, A)) is None
    s = one(A, A, B_)
    assert s.kind == P.RECORD and s.local == A
    assert one(A, A).kind == P.RECORD                     # equal, no base: recorded
    # changed here, unchanged there: upload with base R
    s = one(B_, A, A)
    assert s.kind == P.UPLOAD and s.base == A and s.fid == F1 and s.local == B_
    # unchanged here, changed there: download, replacing the local file
    s = one(A, B_, A)
    assert s.kind == P.DOWNLOAD and s.replaces and s.local == A and s.remote == B_
    # both changed differently: conflict
    s = one(B_, C, A)
    assert s.kind == P.CONFLICT and s.copy == "x (conflict, lap).txt"
    # deleted here, unchanged there: delete there, naming what it planned from
    s = one(None, A, A)
    assert s.kind == P.DELETE_THERE and s.fid == F1 and s.remote == A
    # unchanged here, deleted there: delete here
    s = one(A, None, A)
    assert s.kind == P.DELETE_HERE and s.local == A
    # deleted here, changed there: download (an edit beats a delete), to an absent path
    s = one(None, B_, A)
    assert s.kind == P.DOWNLOAD and not s.replaces
    # changed here, deleted there: upload, create-only
    s = one(B_, None, A)
    assert s.kind == P.UPLOAD and s.base is None
    # deleted on both: the base forgets
    assert one(None, None, A).kind == P.FORGET
    # new here, no base: upload create-only; new there: download
    s = one(A, None, None)
    assert s.kind == P.UPLOAD and s.base is None
    s = one(None, A, None)
    assert s.kind == P.DOWNLOAD and not s.replaces


def test_first_sync_never_deletes():
    loc = {"only-here": Local(A), "both-same": Local(B_), "both-diff": Local(C)}
    rem = {"only-there": Remote("file", F1, A), "both-same": Remote("file", F2, B_), "both-diff": Remote("file", F2, D)}
    pl = P.plan(loc, rem, {}, P.BOTH, "lap")
    assert pl.first
    got = {s.path: s.kind for s in pl.steps}
    assert got == {"only-here": P.UPLOAD, "only-there": P.DOWNLOAD, "both-same": P.RECORD, "both-diff": P.CONFLICT}, got
    assert pl.deletes() == (0, 0)


def test_one_direction():
    # --up: only upload and delete-there; download and delete-here are pending; a conflict touches neither side
    assert one(B_, A, A, P.UP).kind == P.UPLOAD
    assert one(None, A, A, P.UP).kind == P.DELETE_THERE
    s = one(A, B_, A, P.UP)
    assert s.kind == P.PENDING and s.action == P.DOWNLOAD
    s = one(A, None, A, P.UP)
    assert s.kind == P.PENDING and s.action == P.DELETE_HERE
    s = one(B_, C, A, P.UP)
    assert s.kind == P.CONFLICT_NOT_APPLIED and s.copy is None
    # --down: the reverse
    assert one(A, B_, A, P.DOWN).kind == P.DOWNLOAD
    assert one(A, None, A, P.DOWN).kind == P.DELETE_HERE
    s = one(B_, A, A, P.DOWN)
    assert s.kind == P.PENDING and s.action == P.UPLOAD
    s = one(None, A, A, P.DOWN)
    assert s.kind == P.PENDING and s.action == P.DELETE_THERE
    assert one(B_, C, A, P.DOWN).kind == P.CONFLICT_NOT_APPLIED
    # equal sides and both-deleted need no direction
    assert one(A, A, B_, P.UP).kind == P.RECORD and one(None, None, A, P.DOWN).kind == P.FORGET
    try:
        P.plan({}, {}, {}, "sideways")
        raise AssertionError("an unknown mode was accepted")
    except ValueError:
        pass


def test_conflict_names():
    t = lambda *names: (lambda p: p.casefold() in {n.casefold() for n in names})
    assert P.conflict_name("d/notes.tex", "lap", t()) == "d/notes (conflict, lap).tex"
    assert P.conflict_name("Makefile", "lap", t()) == "Makefile (conflict, lap)"                 # no extension
    assert P.conflict_name(".bashrc", "lap", t()) == ".bashrc (conflict, lap)"                   # a dotfile
    assert P.conflict_name("a.tar.gz", "lap", t()) == "a.tar (conflict, lap).gz"                 # several dots
    assert P.conflict_name("p.board.json", "lap", t()) == "p (conflict, lap).board.json"         # the board suffix whole
    taken = t("x (conflict, lap).txt", "X (CONFLICT, LAP) (2).TXT")
    assert P.conflict_name("x.txt", "lap", taken) == "x (conflict, lap) (3).txt"                 # taken, without regard to case
    long = "é" * 300 + ".txt"
    n = P.conflict_name(long, "lap", t())
    assert P._units(n) == P.MAX_NAME and n.endswith(" (conflict, lap).txt")
    emoji = "😀" * 200 + ".txt"                                                                    # never cut through a surrogate pair
    n = P.conflict_name(emoji, "lap", t())
    assert P._units(n) <= P.MAX_NAME and n.endswith(" (conflict, lap).txt") and "�" not in n
    # two conflicts in one plan get different copy names, and none takes a name either side has
    loc = {"x.txt": Local(B_), "x (conflict, lap).txt": Local(D)}
    rem = {"x.txt": Remote("file", F1, C), "x (conflict, lap).txt": Remote("file", F2, D)}
    pl = P.plan(loc, rem, {"x.txt": Base(A, F1), "x (conflict, lap).txt": Base(D, F2)}, P.BOTH, "lap")
    assert [s.copy for s in pl.of(P.CONFLICT)] == ["x (conflict, lap) (2).txt"], pl.steps
    # a name either side has in another case is taken too (a case-insensitive filesystem, or the workspace)
    pl = P.plan({"Notes.txt": Local(B_)}, {"Notes.txt": Remote("file", F1, C), "notes (conflict, lap).txt": Remote("file", F2, D)},
                {"Notes.txt": Base(A, F1)}, P.BOTH, "lap")
    assert [s.copy for s in pl.of(P.CONFLICT)] == ["Notes (conflict, lap) (2).txt"], pl.steps


def snap(local=None, remote_rev=None, base=None, mode=P.BOTH, path="Notes.ipynb", fid=F1):
    loc = {path: Local(local)} if local else {}
    rem = {path: Remote("notebook", fid, revision=remote_rev)} if remote_rev else {}
    row = {path: base} if base else {}
    pl = P.plan(loc, rem, row, mode, "lap")
    assert len(pl.steps) <= 1, pl.steps
    return pl.steps[0] if pl.steps else None


def test_snapshots():
    row = Base(A, F1, snapshot=True, revision="r1")
    # new in the workspace, nothing here: written
    s = snap(remote_rev="r1")
    assert s.kind == P.SNAPSHOT and s.why == "new" and not s.replaces
    # unchanged on both: nothing
    assert snap(A, "r1", row) is None
    # the document changed, the snapshot here as written: replaced (through the holding folder)
    s = snap(A, "r2", row)
    assert s.kind == P.SNAPSHOT and s.replaces and s.why == "changed" and s.local == A
    # another fid at that path counts as changed too
    assert snap(A, "r1", row, fid=F2).kind == P.SNAPSHOT
    # edited here: listed, never written over, deleted or uploaded, whatever the workspace did
    for rev in ("r1", "r2", None):
        s = snap(B_, rev, row)
        assert s.kind == P.NOT_UPLOADED_CHANGED, (rev, s)
    # occupied with no proof fs-sync wrote it (first sync, lost base, a cleared row, a data-file row)
    assert snap(B_, "r1").kind == P.NOT_UPLOADED_OCCUPIED
    assert snap(A, "r1", Base(A, F1)).kind == P.NOT_UPLOADED_OCCUPIED      # a data-file row is no snapshot proof
    # deleted here: written again, saying so
    s = snap(None, "r1", row)
    assert s.kind == P.SNAPSHOT and s.why == "again" and not s.replaces
    # deleted in the workspace, the snapshot unedited: delete here (to the holding folder)
    assert snap(A, None, row).kind == P.DELETE_HERE
    # new here, no document: listed, never uploaded; gone on both: forgotten
    assert snap(B_).kind == P.NOT_UPLOADED_NEW
    assert snap(None, None, row).kind == P.FORGET
    # --up: neither written nor checked; --down: as both ways
    assert snap(remote_rev="r1", mode=P.UP) is None and snap(B_, mode=P.UP) is None
    assert snap(remote_rev="r1", mode=P.DOWN).kind == P.SNAPSHOT


def test_snapshot_name_on_a_data_file():
    # (the hardening review) a workspace data file with a document's name: still download-only and never uploaded, but it comes
    # down as a file's bytes (DOWNLOAD), not through the document snapshot read, under the same proof rules
    rem = lambda sha: {"x.ipynb": Remote("file", F1, sha256=sha)}
    row = {"x.ipynb": Base(A, F1, snapshot=True, revision=None)}
    s = P.plan({}, rem(A), {}, P.BOTH, "lap").steps[0]
    assert s.kind == P.DOWNLOAD and not s.replaces and s.rkind == "file" and s.why == "new", s
    assert P.plan({"x.ipynb": Local(B_)}, rem(A), {}, P.BOTH, "lap").steps[0].kind == P.NOT_UPLOADED_OCCUPIED
    s = P.plan({"x.ipynb": Local(A)}, rem(C), row, P.BOTH, "lap").steps[0]                  # unedited, changed there
    assert s.kind == P.DOWNLOAD and s.replaces and s.remote == C, s
    assert P.plan({"x.ipynb": Local(A)}, rem(A), row, P.BOTH, "lap").steps == []              # unchanged
    assert P.plan({"x.ipynb": Local(B_)}, rem(C), row, P.BOTH, "lap").steps[0].kind == P.NOT_UPLOADED_CHANGED
    # and a document becomes a SNAPSHOT step
    assert P.plan({}, {"x.ipynb": Remote("notebook", F1, revision="r")}, {}, P.BOTH, "lap").steps[0].kind == P.SNAPSHOT


def test_grader_pins():
    # P32: a document is routed by its kind, not only its name: a chat at a path with no snapshot suffix
    chat = {"notes": Remote("chat", F1, revision="r1")}
    s = P.plan({"notes": Local(A)}, chat, {}, P.BOTH, "lap").steps
    assert [x.kind for x in s] == [P.NOT_UPLOADED_OCCUPIED], s
    s = P.plan({"notes": Local(A)}, chat, {"notes": Base(A, F1)}, P.BOTH, "lap").steps     # a data-file row: no proof
    assert [x.kind for x in s] == [P.NOT_UPLOADED_OCCUPIED], s
    # P21: a copy that fits `room` exactly is still named
    p = "a.txt"
    want = "a (conflict, lap).txt"
    pl = P.plan({p: Local(B_)}, {p: Remote("file", F1, C)}, {p: Base(A, F1)}, P.BOTH, "lap", room=P._units(want))
    assert pl.steps[0].kind == P.CONFLICT and pl.steps[0].copy == want, pl.steps
    # P24: two conflicts whose names differ only in case get different copies
    loc = {"A.txt": Local(B_), "a.txt": Local(B_)}
    rem = {"A.txt": Remote("file", F1, C), "a.txt": Remote("file", F2, C)}
    base = {"A.txt": Base(A, F1), "a.txt": Base(A, F2)}
    copies = [s.copy for s in P.plan(loc, rem, base, P.BOTH, "lap").of(P.CONFLICT)]
    assert copies == ["A (conflict, lap).txt", "a (conflict, lap) (2).txt"], copies
    # P28: a snapshot-named data file with no revision records its hash as the version
    s = P.plan({}, {"x.chat": Remote("file", F1, sha256=A)}, {}, P.BOTH, "lap").steps[0]
    assert s.kind == P.DOWNLOAD and s.remote == A, s


def test_snapshot_names_never_upload():
    for name in ("a.ipynb", "A.IPYNB", "b.board.json", "B.Board.JSON", "c.chat", "d/e/C.CHAT"):
        assert P.is_snapshot_name(name), name
        # whatever the base says: a changed local file, a data-file row, a deleted workspace entry
        for base in (None, Base(A, F1), Base(A, F1, snapshot=True, revision="r")):
            for remote in (None, Remote("file", F1, sha256=A)):
                pl = P.plan({name: Local(B_)}, {name: remote} if remote else {}, {name: base} if base else {}, P.BOTH, "lap")
                assert not pl.of(P.UPLOAD, P.DELETE_THERE, P.CONFLICT), (name, base, remote, pl.steps)
                pl = P.plan({}, {name: remote} if remote else {}, {name: base} if base else {}, P.BOTH, "lap")
                assert not pl.of(P.UPLOAD, P.DELETE_THERE, P.CONFLICT), (name, base, remote, pl.steps)
    for name in (".ipynb", "x.ipynb.txt", "board.json", "chat", "x.chats"):
        assert not P.is_snapshot_name(name), name


def test_snapshot_row_keeps_snapshot_rules():
    # (the correctness review) a path whose base row is a snapshot stays under the snapshot rules even if its name or the workspace
    # entry's kind no longer says document: it never uploads or deletes in the workspace
    row = {"plain.txt": Base(A, F1, snapshot=True, revision="r1")}
    for loc in ({"plain.txt": Local(A)}, {"plain.txt": Local(B_)}, {}):
        for rem in ({}, {"plain.txt": Remote("file", F1, sha256=A)}, {"plain.txt": Remote("file", F2, sha256=C)}):
            pl = P.plan(loc, rem, row, P.BOTH, "lap")
            assert not pl.of(P.UPLOAD, P.DELETE_THERE, P.CONFLICT), (loc, rem, pl.steps)
    # the workspace entry gone and the local copy unedited: a delete here, as for any snapshot
    pl = P.plan({"plain.txt": Local(A)}, {}, row, P.BOTH, "lap")
    assert [s.kind for s in pl.steps] == [P.DELETE_HERE], pl.steps


def test_computer_label():
    t = lambda p: False
    assert P.computer_label("lap/../x") == "lap-..-x"
    assert P.computer_label("a\\b\nc\x00d") == "a-b-c-d"
    assert P.computer_label("  ") == "computer" and P.computer_label(None) == "computer"
    assert P._units(P.computer_label("é" * 500)) == P.MAX_LABEL
    pl = P.plan({"a.txt": Local(B_)}, {"a.txt": Remote("file", F1, C)}, {"a.txt": Base(A, F1)})    # no name given
    assert pl.steps[0].copy == "a (conflict, computer).txt", pl.steps
    assert P._units(P.computer_label("😀" * 100)) <= P.MAX_LABEL
    # the conflict copy stays one name in the same folder, at most 255 units, whatever the label
    for label in ("../../etc", "a/b", "x" * 1000, "😀" * 300, "‮ evil"):
        n = P.conflict_name("d/notes.tex", label, t)
        assert n.startswith("d/") and "/" not in n[2:] and P._units(n[2:]) <= P.MAX_NAME, (label, n)
        assert n.endswith(").tex"), n


def test_conflict_path_room():
    # the copy's path must fit what the workspace has left under the synced folder: else the conflict is listed
    p = "d/" + "n" * 240 + ".txt"
    pl = P.plan({p: Local(B_)}, {p: Remote("file", F1, C)}, {p: Base(A, F1)}, P.BOTH, "lap", room=260)
    s = pl.steps[0]
    assert s.kind == P.CONFLICT and P._units(s.copy) <= 260 and s.copy.startswith("d/"), s
    pl = P.plan({p: Local(B_)}, {p: Remote("file", F1, C)}, {p: Base(A, F1)}, P.BOTH, "lap", room=250)
    s = pl.steps[0]
    assert s.kind == P.CONFLICT_NOT_APPLIED and s.why == "no-name", s
    # (nothing is changed on either side for it)
    assert not pl.of(P.UPLOAD, P.DOWNLOAD, P.CONFLICT)


def test_steps_keep_remote_kind():
    # (the correctness review) the planned workspace kind travels with its fid, for the read check at apply time
    pl = P.plan({}, {"n.ipynb": Remote("notebook", F1, revision="r"), "a.txt": Remote("file", F2, A)}, {}, P.BOTH, "lap")
    assert {(s.path, s.rkind, s.fid) for s in pl.steps} == {("n.ipynb", "notebook", F1), ("a.txt", "file", F2)}, pl.steps
    s = one(A, B_, A, P.UP)
    assert s.kind == P.PENDING and s.rkind == "file" and s.replaces          # a pending step keeps what it planned
    s = one(B_, C, A, P.UP)
    assert s.kind == P.CONFLICT_NOT_APPLIED and s.rkind == "file"
    assert one(B_, C, A).rkind == "file" and one(A, None, None).rkind is None


def test_folders_and_clashes():
    folder = Remote("folder", F2)
    # a workspace folder is never planned as a file or a document
    pl = P.plan({}, {"d": folder, "d/a.txt": Remote("file", F1, A)}, {}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.DOWNLOAD, "d/a.txt")], pl.steps
    assert P.plan({}, {"nb": Remote("folder", F2)}, {}, P.BOTH, "lap").steps == []
    # a local file where the workspace has a folder (named, or implied by a path under it): listed, not acted on
    for rem in ({"d": folder}, {"d/x.txt": Remote("file", F1, A)}):
        pl = P.plan({"d": Local(A)}, rem, {"d": Base(A, F1)}, P.BOTH, "lap")
        assert [s.kind for s in pl.steps if s.path == "d"] == [P.TYPE_CLASH], pl.steps
        assert not pl.of(P.DELETE_THERE, P.UPLOAD, P.DELETE_HERE), pl.steps
    # a workspace file where this computer has a folder: the same, and nothing under the clash is acted on (the hardening review)
    pl = P.plan({"d/x.txt": Local(A), "d/e/y.txt": Local(C), "other.txt": Local(D)}, {"d": Remote("file", F1, B_)}, {}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "d"), (P.UPLOAD, "other.txt")], pl.steps
    # a local file where the workspace has files under that path: no download under it either
    pl = P.plan({"d": Local(A)}, {"d/x.txt": Remote("file", F1, B_), "d/e/y.txt": Remote("file", F2, C)}, {}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "d")], pl.steps
    # even with base rows under it (no delete under a clash)
    pl = P.plan({"d": Local(A)}, {"d/x.txt": Remote("file", F1, B_)}, {"d/x.txt": Base(B_, F1), "d/z.txt": Base(C, F2)}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "d")], pl.steps
    # a workspace document where this computer has a folder
    pl = P.plan({"n.ipynb/x": Local(A)}, {"n.ipynb": Remote("notebook", F1, revision="r")}, {}, P.BOTH, "lap")
    assert [s.kind for s in pl.steps if s.path == "n.ipynb"] == [P.TYPE_CLASH], pl.steps


def test_case_clash():
    rem = {"A.txt": Remote("file", F1, A), "a.txt": Remote("file", F2, B_), "b.txt": Remote("file", F1, C)}
    # a case-insensitive filesystem: both names listed, neither downloaded; others as usual
    pl = P.plan({}, rem, {}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "A.txt"), (P.CASE_CLASH, "a.txt"), (P.DOWNLOAD, "b.txt")], pl.steps
    # even with a base and a local file at one of them: nothing is replaced or deleted there
    pl = P.plan({"a.txt": Local(D)}, rem, {"a.txt": Base(D, F2)}, P.BOTH, "lap", case_insensitive=True)
    assert [s.kind for s in pl.steps if s.path in ("a.txt", "A.txt")] == [P.CASE_CLASH, P.CASE_CLASH], pl.steps
    # a case-sensitive filesystem: two ordinary downloads
    pl = P.plan({}, rem, {}, P.BOTH, "lap")
    assert [s.kind for s in pl.steps] == [P.DOWNLOAD] * 3


def test_case_clash_folders():
    # audit B1314: workspace folders whose names differ only in case collapse into one folder here, so both are listed
    # (as folders) and nothing under either is downloaded; a download of both once moved a/y into A/ here, and the
    # next run uploaded A/y and deleted a/y in the workspace (a silent move there)
    folder = Remote("folder", F2)
    for rem in ({"A/x": Remote("file", F1, A), "a/y": Remote("file", F2, B_)},
                {"A": folder, "a": Remote("folder", F1), "A/x": Remote("file", F1, A), "a/y": Remote("file", F2, B_)}):
        pl = P.plan({}, dict(rem, **{"b.txt": Remote("file", F1, C)}), {}, P.BOTH, "lap", case_insensitive=True)
        assert [(s.kind, s.path, s.why) for s in pl.steps] == [
            (P.CASE_CLASH, "A", "folder"), (P.CASE_CLASH, "a", "folder"), (P.DOWNLOAD, "b.txt", None)], pl.steps
        # the folder's own entry is named when the workspace has one
        assert [s.fid for s in pl.steps[:2]] == ([F2, F1] if "A" in rem else [None, None]), pl.steps
    rem = {"A/x": Remote("file", F1, A), "a/y": Remote("file", F2, B_)}
    # the audit's second run: both files here (in the one folder), the base from the bad first run: no upload of A/y
    # and no delete of a/y; nothing under either folder is acted on, on any side
    pl = P.plan({"A/x": Local(A), "A/y": Local(B_)}, rem, {"A/x": Base(A, F1), "a/y": Base(B_, F2)}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "A"), (P.CASE_CLASH, "a")], pl.steps
    # deeper: the clash is named at its top folder only
    pl = P.plan({}, {"d/A/B/x": Remote("file", F1, A), "d/a/B/y": Remote("file", F2, B_), "d/z": Remote("file", F1, C)},
                {}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "d/A"), (P.CASE_CLASH, "d/a"), (P.DOWNLOAD, "d/z")], pl.steps
    # a file and a folder whose names differ only in case: both listed, nothing under the folder acted on
    pl = P.plan({}, {"A": Remote("file", F1, A), "a/y": Remote("file", F2, B_)}, {}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path, s.why) for s in pl.steps] == [(P.CASE_CLASH, "A", None), (P.CASE_CLASH, "a", "folder")], pl.steps
    # a case-sensitive filesystem: ordinary downloads
    pl = P.plan({}, rem, {}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.DOWNLOAD, "A/x"), (P.DOWNLOAD, "a/y")], pl.steps


def test_case_clash_folders_codex():
    # Codex round 1 on the case-clash fix:
    # (1) a third spelling here of a clashing folder is that folder: nothing under it is deleted here
    rem = {"Docs": Remote("folder", F1), "docs": Remote("folder", F2), "Docs/x": Remote("file", F1, A),
           "docs/y": Remote("file", F2, B_)}
    pl = P.plan({"DoCs/old": Local(C)}, rem, {"DoCs/old": Base(C, F1)}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "Docs"), (P.CASE_CLASH, "docs")], pl.steps
    # (2) a listed subfolder implies its parent, which clashes with another spelling of it
    pl = P.plan({}, {"A/empty": Remote("folder", F1), "a/y": Remote("file", F2, B_)}, {}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "A"), (P.CASE_CLASH, "a")], pl.steps
    # (3) a conflict copy's name is free of every folder there, implied ones too, in any case
    rem = {"X": Remote("file", F1, A), "X (conflict, lap)/a": Remote("file", F2, B_),
           "x (conflict, lap)/b": Remote("file", F2, C)}
    pl = P.plan({"X": Local(B_)}, rem, {}, P.BOTH, "lap", case_insensitive=True)
    conflicts = [s for s in pl.steps if s.kind == P.CONFLICT]
    assert [s.copy for s in conflicts] == ["X (conflict, lap) (2)"], pl.steps


def test_conflict_copy_folder_case_codex():
    # Codex's final round: a folder takes a conflict copy's name in any case only where names are compared
    # without case; a local folder counts as a workspace one does
    rem = {"X": Remote("file", F1, A)}
    loc = {"X": Local(B_), "x (conflict, lap)/a": Local(C)}
    # (case-sensitive: the lowercase folder is another name, so the first copy name is free, as on master; with
    # room for that name only, the conflict is still applied)
    for room in (P.MAX_PATH, 19):
        pl = P.plan(loc, rem, {}, P.BOTH, "lap", room=room)
        assert [s.copy for s in pl.steps if s.kind == P.CONFLICT] == ["X (conflict, lap)"], pl.steps
        assert not [s for s in pl.steps if s.kind == P.CONFLICT_NOT_APPLIED], pl.steps
    # (case-insensitive: the local folder X (conflict, lap) takes that name)
    loc = {"X": Local(B_), "X (conflict, lap)/a": Local(C)}
    pl = P.plan(loc, rem, {}, P.BOTH, "lap", case_insensitive=True)
    assert [s.copy for s in pl.steps if s.kind == P.CONFLICT] == ["X (conflict, lap) (2)"], pl.steps


def test_file_under_case_clashing_folders_train():
    # Train HOLD (finding 2): an unchanged local file FOO whose base row was a file, where the workspace now has
    # folders Foo and foo. On a case-insensitive filesystem FOO is the same name as both folders: a file here where
    # the workspace has a folder, so it is a clash, listed, and the file stays (it was a delete-here)
    rem = {"Foo/a": Remote("file", F1, A), "foo/b": Remote("file", F2, B_)}
    for mode in (P.BOTH, P.DOWN, P.UP):
        pl = P.plan({"FOO": Local(C)}, rem, {"FOO": Base(C, F1)}, mode, "lap", case_insensitive=True)
        assert [(s.kind, s.path) for s in pl.steps] == [
            (P.TYPE_CLASH, "FOO"), (P.CASE_CLASH, "Foo"), (P.CASE_CLASH, "foo")], (mode, pl.steps)
        assert not pl.of(P.DELETE_HERE), (mode, pl.steps)
    # one workspace folder in another case than the local file: the same clash, without a case clash
    pl = P.plan({"FOO": Local(C)}, {"foo/b": Remote("file", F2, B_)}, {"FOO": Base(C, F1)}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "FOO")], pl.steps
    # the other way: a workspace file FOO where this computer has a folder foo, nothing under it acted on
    pl = P.plan({"foo/x": Local(A)}, {"FOO": Remote("file", F1, C)}, {"foo/x": Base(A, F2)}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "FOO")], pl.steps
    # a case-sensitive filesystem: FOO and foo/ are different names, so the deleted workspace file is deleted here
    pl = P.plan({"FOO": Local(C)}, {"foo/b": Remote("file", F2, B_)}, {"FOO": Base(C, F1)}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.DELETE_HERE, "FOO"), (P.DOWNLOAD, "foo/b")], pl.steps


def test_case_clash_alias_13546():
    # #13546 (pre-existing on master): on a case-insensitive filesystem a local or base path that names a clashing
    # name in another case is that name here
    # (1) an unchanged local FOO (base row FOO) against workspace FILES Foo and foo: the local file is listed with the
    # clash and stays; it was a delete-here of FOO in both-way and download modes
    rem = {"Foo": Remote("file", F1, A), "foo": Remote("file", F2, B_)}
    for mode in (P.BOTH, P.DOWN, P.UP):
        pl = P.plan({"FOO": Local(C)}, rem, {"FOO": Base(C, F1)}, mode, "lap", case_insensitive=True)
        assert [(s.kind, s.path) for s in pl.steps] == [
            (P.CASE_CLASH, "FOO"), (P.CASE_CLASH, "Foo"), (P.CASE_CLASH, "foo")], (mode, pl.steps)
        assert not pl.of(P.DELETE_HERE), (mode, pl.steps)
    # (2) a base row in another case than a type clash's local file: kept while the clash stands (it was a forget)
    pl = P.plan({"FOO": Local(C)}, {"foo/b": Remote("file", F2, B_)}, {"Foo": Base(C, F1)}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.TYPE_CLASH, "FOO")], pl.steps
    # ... and a base row in another case than clashing workspace files, nothing here: kept too
    pl = P.plan({}, rem, {"FOO": Base(C, F1)}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "Foo"), (P.CASE_CLASH, "foo")], pl.steps
    # a case-sensitive filesystem: FOO is its own name, deleted in the workspace, so deleted here
    pl = P.plan({"FOO": Local(C)}, rem, {"FOO": Base(C, F1)}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.DELETE_HERE, "FOO"), (P.DOWNLOAD, "Foo"), (P.DOWNLOAD, "foo")], pl.steps


def test_case_clash_across_sides_13539():
    # #13539: on a case-insensitive filesystem a file here and a workspace file whose names differ only in case are one
    # file here: both listed, nothing acted on, with or without a base row, whatever the contents, in every mode (it was
    # an upload of one and a download of the other, or a delete of one and a download of the other)
    for here, there in (("FOO", "foo"), ("foo", "FOO")):
        for l, r, rows in itertools.product((A, C), (A, B_), ({}, {here: A}, {there: A}, {"Foo": A}, {here: A, there: A})):
            for mode in P.MODES:
                pl = P.plan({here: Local(l)}, {there: Remote("file", F1, r)}, {p: Base(h, F1) for p, h in rows.items()},
                            mode, "lap", case_insensitive=True)
                assert [(s.kind, s.path, s.local, s.fid) for s in pl.steps] == sorted(
                    [(P.CASE_CLASH, here, l, None), (P.CASE_CLASH, there, None, F1)], key=lambda s: s[1]), (rows, mode, pl.steps)
    # a notebook's snapshot is a file here too
    pl = P.plan({"N.ipynb": Local(A)}, {"n.ipynb": Remote("notebook", F1, revision="r")}, {}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "N.ipynb"), (P.CASE_CLASH, "n.ipynb")], pl.steps
    # a folder: listed once per side at its top, nothing under it acted on (a download went into the folder here, and
    # the next runs listed the clash that this one had made in the workspace)
    for rem in ({"a/y": Remote("file", F1, B_)}, {"a/x": Remote("file", F1, B_)}, {"a": Remote("folder", F2)}):
        for rows in ({}, {"A/x": Base(A, F1)}, {"a/x": Base(A, F1), "a/y": Base(B_, F1)}):
            pl = P.plan({"A/x": Local(A), "b": Local(A)}, rem, rows, P.BOTH, "lap", case_insensitive=True)
            assert [(s.kind, s.path, s.why) for s in pl.steps] == [
                (P.CASE_CLASH, "A", "folder"), (P.CASE_CLASH, "a", "folder"), (P.UPLOAD, "b", None)], (rem, rows, pl.steps)
    # once the names agree, the base takes the new name and forgets the old one: a rename is finished by hand, not stuck
    pl = P.plan({"FOO": Local(A)}, {"FOO": Remote("file", F1, A)}, {"foo": Base(A, F1)}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.RECORD, "FOO"), (P.FORGET, "foo")], pl.steps
    # a case-sensitive filesystem: two files, as before
    pl = P.plan({"FOO": Local(C)}, {"foo": Remote("file", F1, A)}, {}, P.BOTH, "lap")
    assert [(s.kind, s.path) for s in pl.steps] == [(P.UPLOAD, "FOO"), (P.DOWNLOAD, "foo")], pl.steps


def test_case_clash_with_what_is_not_synced():
    # a folder here with no file in it (empty, or holding only what is ignored), or one that was skipped, holds its name:
    # a workspace folder that differs in case would be written into it, and then taken for deleted here
    def steps(names, rem, rows=(), local=(), ci=True, mode=P.BOTH):
        pl = P.plan({p: Local(A) for p in local}, {p: Remote(k, F1, A if k == "file" else None) for p, k in rem.items()},
                    {p: Base(A, F1) for p in rows}, mode, "lap", case_insensitive=ci, names=names)
        return [(s.kind, s.path, s.why) for s in pl.steps]
    both = [(P.CASE_CLASH, "Docs", "folder"), (P.CASE_CLASH, "docs", "folder")]
    for names in ({"Docs": True}, {"Docs": True, "Docs/.DS_Store": False}, {"Docs": True, "Docs/Sub": True}):
        for rem in ({"docs/notes.txt": "file"}, {"docs": "folder"}, {"docs": "folder", "docs/sub/n": "file"}):
            for rows in ((), ("docs/notes.txt",), ("Docs/notes.txt",)):
                for mode in P.MODES:
                    assert steps(names, rem, rows, mode=mode) == both, (names, rem, rows, mode)
    # deeper, with the folders above agreeing
    assert steps({"p": True, "p/Docs": True}, {"p/docs/n": "file", "p/k": "file"}, ("p/docs/n", "p/k"), ("p/k",)) == [
        (P.CASE_CLASH, "p/Docs", "folder"), (P.CASE_CLASH, "p/docs", "folder")]
    # the same name: written into it, and a file deleted here is deleted there, as before
    assert steps({"docs": True}, {"docs/n": "file"}) == [(P.DOWNLOAD, "docs/n", None)]
    assert steps({"docs": True}, {"docs/n": "file"}, ("docs/n",)) == [(P.DELETE_THERE, "docs/n", None)]
    # a disk that tells case apart: two folders
    assert steps({"Docs": True}, {"docs/n": "file"}, ci=False) == [(P.DOWNLOAD, "docs/n", None)]
    # an empty folder nobody else has: nothing
    assert steps({"Docs": True}, {"k": "file"}) == [(P.DOWNLOAD, "k", None)]
    # a file that was skipped here (too big, a link): its name in another case isn't deleted there
    for rows in ((), ("notes.txt",)):
        assert steps({"Notes.txt": False}, {"notes.txt": "file"}, rows) == [
            (P.CASE_CLASH, "Notes.txt", None), (P.CASE_CLASH, "notes.txt", None)], rows
    # an empty folder at a file's name, a link at a folder's: neither side touched, on any disk
    for ci in (True, False):
        for rows in ((), ("foo",)):
            assert steps({"foo": True}, {"foo": "file"}, rows, ci=ci) == [(P.TYPE_CLASH, "foo", None)], (rows, ci)
        assert steps({"foo": False}, {"foo/a": "file"}, ("foo/a",), ci=ci) == [(P.TYPE_CLASH, "foo", None)], ci
    assert steps({"Foo": True}, {"foo": "file"}, ("foo",)) == [(P.TYPE_CLASH, "foo", None)]
    # two names here that this disk tells apart (sharp s): each its own
    assert steps({"Stra\u00dfe": True, "Strasse": True}, {"Strasse/a": "file"}) == [(P.DOWNLOAD, "Strasse/a", None)]
    # a conflict copy takes none of these names
    pl = P.plan({"x": Local(A)}, {"x": Remote("file", F1, B_)}, {}, P.BOTH, "lap", names={"x (conflict, lap)": False, "x (conflict, lap) (2)": True})
    assert [s.copy for s in pl.steps] == ["x (conflict, lap) (3)"], pl.steps


def test_name_key_14514():
    def kinds(here, there, rows=()):
        pl = P.plan({p: Local(C) for p in here}, {p: Remote("file", f, h) for p, f, h in zip(there, (F1, F2), (A, B_))},
                    {p: Base(C, F1) for p in rows}, P.BOTH, "lap", case_insensitive=True)
        return [(s.kind, s.path) for s in pl.steps]
    # an accented Greek letter and its capital, which has no composed form: one file on APFS and on ext4's casefold,
    # two names to str.casefold() alone
    small, cap = "\u0390.txt", "\u03aa\u0301.txt"
    assert small.casefold() != cap.casefold()
    assert kinds([small], [cap]) == [(P.CASE_CLASH, small), (P.CASE_CLASH, cap)]
    assert kinds([], [small, cap]) == [(P.CASE_CLASH, small), (P.CASE_CLASH, cap)]
    # sharp s: one name with ss on APFS and ext4, two on NTFS, exFAT and HFS+: which disk it is isn't known, so refused
    assert kinds([], ["STRASSE", "Stra\u00dfe"]) == [(P.CASE_CLASH, "STRASSE"), (P.CASE_CLASH, "Stra\u00dfe")]
    # dotless i is its own letter on all of them (NTFS's and exFAT's upcase tables map it to itself): k\u0131r and kir,
    # two Turkish words, both sync, and a file deleted in the workspace is an ordinary delete here
    assert kinds([], ["kir", "k\u0131r"]) == [(P.DOWNLOAD, "kir"), (P.DOWNLOAD, "k\u0131r")]
    assert kinds(["f\u0131l"], ["Fil", "fil"], ["f\u0131l"]) == [
        (P.CASE_CLASH, "Fil"), (P.CASE_CLASH, "fil"), (P.DELETE_HERE, "f\u0131l")]
    # ordinary names that only look alike keep syncing
    names = ["cafe", "caf\u00e9", "Muller", "M\u00fcller", "a-b", "a_b", "a b", "o", "\u00f8", "\u0430", "a"]
    assert len({P._name_key(n) for n in names}) == len(names)


def _one_file(rule):
    return lambda p, q: rule(p) == rule(q)


# the case rules of the disks fs-sync meets, written apart from the planner's own: one letter to one capital (NTFS, exFAT;
# dotless i, long s and final sigma have none there), and full folding of the decomposed name (APFS, ext4's casefold)
_UPCASE = _one_file(lambda p: "".join(c.upper() if len(c.upper()) == 1 and c.upper().lower() == c else c for c in p))
_FOLDED = _one_file(lambda p: unicodedata.normalize("NFD", unicodedata.normalize("NFD", p).casefold()))
_WRITES = (P.UPLOAD, P.DOWNLOAD, P.CONFLICT, P.DELETE_THERE, P.DELETE_HERE, P.SNAPSHOT)    # (RECORD and FORGET: the base only)


def _check_one_file(loc, rem, base, mode, same):
    """On a disk whose rule is `same`: no two acting steps on one file, and no local file's only copy lost."""
    pl = P.plan({p: Local(h) for p, h in loc.items()}, {p: Remote("file", "f-" + p, h) for p, h in rem.items()},
                {p: Base(h, "f-" + p) for p, h in base.items()}, mode, "lap", case_insensitive=True)
    why = (loc, rem, base, mode, pl.steps)
    acting = [s for s in pl.steps if s.kind in _WRITES]
    paths = [(s, p) for s in acting for p in (s.path, s.copy) if p]
    for (_, p), (_, q) in itertools.combinations(paths, 2):
        assert not same(p, q), why
    for s, p in paths:
        # (a path acted on goes through no folder or file that is here, or there, under another spelling)
        for q in set(loc) | set(rem):
            for a in [p[:i] for i, c in enumerate(p) if c == "/"] + [p]:
                for b in [q[:i] for i, c in enumerate(q) if c == "/"] + [q]:
                    assert a == b or not same(a, b), why
    for s in acting:
        if s.kind == P.DELETE_HERE:                     # unchanged since the last sync, and deleted there
            assert loc[s.path] == base.get(s.path) and s.path not in rem, why
        if s.kind == P.DOWNLOAD:                        # over nothing, or over a file unchanged since the last sync
            here = [q for q in loc if same(q, s.path)]
            assert here == ([s.path] if s.replaces else []), why
            assert not s.replaces or loc[s.path] == base.get(s.path), why
        if s.kind == P.DELETE_THERE:                    # not while the file is here, in any case
            assert not [q for q in loc if same(q, s.path)], why
    return len(acting)


def test_no_two_steps_on_one_file():
    # every state of a few names on both sides, with and without base rows, in every mode
    def states(names, hashes):
        for hs in itertools.product((None,) + hashes, repeat=len(names)):
            yield {p: h for p, h in zip(names, hs) if h}
    for names, rules in ((("FOO", "Foo", "foo"), (_UPCASE,)),
                         (("A/x", "a/x", "a/y"), (_UPCASE,)),
                         (("A", "a", "A/x"), (_UPCASE,)),
                         (("\u0390", "\u03aa\u0301", "z"), (_FOLDED,)),
                         (("Stra\u00dfe", "STRASSE", "stra\u00dfe"), (_UPCASE, _FOLDED)),
                         (("f\u0131l", "fil", "Fil"), (_UPCASE, _FOLDED))):
        for same in rules:
            acted = 0
            for loc in states(names, (A, B_)):
                # (what one disk can hold: no name twice, no folder in two spellings, no file where a folder is)
                parts = {q for p in loc for q in [p[:i] for i, c in enumerate(p) if c == "/"] + [p]}
                if (any(same(p, q) for p, q in itertools.combinations(parts, 2))
                        or any(q.startswith(p + "/") for p in loc for q in loc)):
                    continue
                for rem in states(names, (A, C)):
                    if any(q.startswith(p + "/") for p in rem for q in rem):
                        continue
                    for base in states(names, (A,)):
                        for mode in P.MODES:
                            acted += _check_one_file(loc, rem, base, mode, same)
            assert acted > 100, (names, acted)          # (the check saw real plans, not only refusals)


def test_base_row_follows_a_case_rename():
    # once a rename that only changed case is made on both sides, the base's row under the old spelling is the new
    # name's base: it moves there first, and the name's own step is planned from it
    def steps(l, r, rows, mode=P.BOTH, p="foo", ci=True):
        pl = P.plan({p: l} if l else {}, {p: r} if r else {}, rows, mode, "lap", case_insensitive=ci)
        return [(s.kind, s.path, s.action or s.old or s.copy) for s in pl.steps]
    file = lambda h, fid=F1: Remote("file", fid, h)
    old = {"FOO": Base(A, F1)}
    moved = (P.RENAME_ROW, "foo", "FOO")
    # an edit on one side goes to the other (each was a conflict copy); on both, a conflict; under a flag, pending
    assert steps(Local(A), file(C), old) == [moved, (P.DOWNLOAD, "foo", None)]
    assert steps(Local(C), file(A), old) == [moved, (P.UPLOAD, "foo", None)]
    assert steps(Local(B_), file(C), old) == [moved, (P.CONFLICT, "foo", "foo (conflict, lap)")]
    assert steps(Local(A), file(C), old, P.UP) == [moved, (P.PENDING, "foo", P.DOWNLOAD)]
    pl = P.plan({"foo": Local(C)}, {"foo": file(A)}, old, P.BOTH, "lap", case_insensitive=True)
    assert pl.steps[1].base == A and pl.steps[1].fid == F1, pl.steps
    # a renamed folder's files, each by its own row
    pl = P.plan({"docs/x": Local(A), "docs/y": Local(C)}, {"docs/x": file(B_), "docs/y": file(A, F2)},
                {"Docs/x": Base(A, F1), "Docs/y": Base(A, F2)}, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path, s.old) for s in pl.steps] == [
        (P.RENAME_ROW, "docs/x", "Docs/x"), (P.DOWNLOAD, "docs/x", None),
        (P.RENAME_ROW, "docs/y", "Docs/y"), (P.UPLOAD, "docs/y", None)], pl.steps
    # a snapshot: it was "already here, and fs-sync can't tell it wrote it" at every later run, whatever the revision
    nb = lambda rev, fid=F1: Remote("notebook", fid, revision=rev)
    row = {"N.ipynb": Base(A, F1, True, "r1")}
    nmoved = (P.RENAME_ROW, "n.ipynb", "N.ipynb")
    assert steps(Local(A), nb("r1"), row, p="n.ipynb") == [nmoved]
    assert steps(Local(A), nb("r2"), row, p="n.ipynb") == [nmoved, (P.SNAPSHOT, "n.ipynb", None)]
    assert steps(Local(B_), nb("r2"), row, p="n.ipynb") == [nmoved, (P.NOT_UPLOADED_CHANGED, "n.ipynb", None)]
    # in doubt the row is forgotten, as before, and nothing is replaced or deleted from it: another workspace entry at
    # the name, or none known; two rows for it; a row under the exact name already
    forget = (P.FORGET, "FOO", None)
    copy = (P.CONFLICT, "foo", "foo (conflict, lap)")
    assert steps(Local(A), file(C, F2), old) == [forget, copy]
    assert steps(Local(A), file(C), {"FOO": Base(A)}) == [forget, copy]
    assert steps(Local(A), Remote("file", None, C), {"FOO": Base(A)}) == [forget, copy]
    assert steps(Local(A), file(C), {"FOO": Base(A, F1), "Foo": Base(A, F1)}) == [forget, (P.FORGET, "Foo", None), copy]
    assert steps(Local(A), file(C), {"FOO": Base(C, F1), "foo": Base(A, F1)}) == [forget, (P.DOWNLOAD, "foo", None)]
    assert steps(Local(A), nb("r2", F2), row, p="n.ipynb") == [
        (P.FORGET, "N.ipynb", None), (P.NOT_UPLOADED_OCCUPIED, "n.ipynb", None)]
    # a name on one side only: deleting the other may be how the clash was settled, so the one left is never deleted
    assert steps(Local(A), None, old) == [forget, (P.UPLOAD, "foo", None)]
    assert steps(None, file(A), old) == [forget, (P.DOWNLOAD, "foo", None)]
    # while the clash stands the row stays where it is; a case-sensitive filesystem has two names
    pl = P.plan({"FOO": Local(A)}, {"foo": file(C)}, old, P.BOTH, "lap", case_insensitive=True)
    assert not pl.of(*P.ACTIONS), pl.steps
    pl = P.plan({"foo": Local(A)}, {"foo": file(C), "Foo": file(A, F2)}, old, P.BOTH, "lap", case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "Foo"), (P.CASE_CLASH, "foo")], pl.steps
    pl = P.plan({"a/x": Local(A)}, {"a/x": file(C), "A/y": file(A, F2)}, {"a/X": Base(A, F1)}, P.BOTH, "lap",
                case_insensitive=True)
    assert [(s.kind, s.path) for s in pl.steps] == [(P.CASE_CLASH, "A"), (P.CASE_CLASH, "a")], pl.steps
    # a data file under a notebook's name keeps its snapshot row too, though both sides are equal
    assert steps(Local(A), file(A), {"N.ipynb": Base(A, F1, True)}, p="n.ipynb") == [nmoved]
    assert steps(Local(A), file(C), old, ci=False) == [forget, copy]


def test_names_this_disk_tells_apart():
    # two names that compare equal by the widest rule, both here: this disk (NTFS) holds them as two files, so both sync
    plan = lambda l, r, rows=(), mode=P.BOTH: [(s.kind, s.path) for s in P.plan(
        {p: Local(h) for p, h in l.items()}, {p: Remote("file", "f-" + p, h) for p, h in r.items()},
        {p: Base(A, "f-" + p) for p in rows}, mode, "lap", case_insensitive=True).steps]
    m, n = "Masse.txt", "Ma\u00dfe.txt"
    both = {m: A, n: A}
    assert plan(both, {}) == [(P.UPLOAD, m), (P.UPLOAD, n)]
    assert plan(both, {m: A}, [m]) == [(P.UPLOAD, n)]
    assert plan(both, both, both) == []
    assert plan({m: C, n: A}, {m: A, n: B_}, both) == [(P.UPLOAD, m), (P.DOWNLOAD, n)]
    assert plan(both, {m: A}, both) == [(P.DELETE_HERE, n)]
    # one of them only in the workspace: it isn't known what this disk does with it, so nothing is acted on
    clash = [(P.CASE_CLASH, m), (P.CASE_CLASH, n)]
    assert plan({m: A}, both, [m]) == plan({m: A}, {n: A}, [m]) == plan({}, both) == clash
    assert plan(both, {"MASSE.txt": A}, both) == [(P.CASE_CLASH, "MASSE.txt")] + clash
    # folders the same: each with its own files, and a name under one isn't the same name under the other
    d, e = "Masse", "Ma\u00dfe"
    assert plan({d + "/x": A, e + "/y": A}, {}) == [(P.UPLOAD, d + "/x"), (P.UPLOAD, e + "/y")]
    assert plan({d + "/x": A, e + "/y": A}, {d + "/x": A, e + "/x": B_}, [d + "/x"]) == [
        (P.DOWNLOAD, e + "/x"), (P.UPLOAD, e + "/y")]
    assert plan({d + "/x": A, e + "/y": A}, {d + "/x": A, "MASSE/x": B_}, [d + "/x"]) == [
        (P.CASE_CLASH, "MASSE"), (P.CASE_CLASH, d)]
    assert plan({d + "/x": A}, {e + "/x": A}) == [(P.CASE_CLASH, d), (P.CASE_CLASH, e)]
    # ... and a file beside a folder
    assert plan({d: A, e + "/y": A}, {e + "/y": A}, [e + "/y"]) == [(P.UPLOAD, d)]
    # a row of a third spelling isn't either one's
    pl = P.plan({m: Local(A), n: Local(A)}, {m: Remote("file", F1, C), n: Remote("file", F2, A)}, {"MASSE.txt": Base(A, F1)},
                P.BOTH, "lap", case_insensitive=True)
    assert not pl.of(P.RENAME_ROW, P.DOWNLOAD), pl.steps
    # #13539 and #13546 as they were: a name only the workspace has is a clash, whatever is here
    assert plan({"FOO": A}, {"Foo": A, "foo": B_}, ["FOO"]) == [(P.CASE_CLASH, p) for p in ("FOO", "Foo", "foo")]
    assert plan({"FOO": A}, {"foo": A}, ["FOO"]) == [(P.CASE_CLASH, "FOO"), (P.CASE_CLASH, "foo")]


class _Sides:
    """A model of one pair, for several runs in a row: a disk that ignores case, the workspace (which doesn't; a rename
    keeps an entry's fid) and the base. `run` plans and applies, stopping after `stop` steps, in the plan's order or
    backwards."""

    def __init__(self, names):
        self.doc = {p for p in names if P.is_snapshot_name(p)}
        self.here = {p: A for p in names}
        self.there = {p: ("f%d" % i, A) for i, p in enumerate(names)}
        self.base = {p: self.row(p) for p in names}
        self.log = []

    def row(self, p):
        fid, h = self.there[p]
        return Base(h, fid, True, "r" + h) if P.is_snapshot_name(p) else Base(h, fid)

    def rename(self, side, new):
        d = getattr(self, side)
        for p in list(d):
            q = next(n for n in new if _FOLDED(n, p))
            d[q] = d.pop(p)

    def edit(self, side, p, h):
        q = next(n for n in getattr(self, side) if _FOLDED(n, p))
        if side == "here":
            self.here[q] = h
        else:
            self.there[q] = (self.there[q][0], h)

    def plan(self, mode=P.BOTH):
        rem = {p: Remote("notebook", f, revision="r" + h) if P.is_snapshot_name(p) else Remote("file", f, h)
               for p, (f, h) in self.there.items()}
        return P.plan({p: Local(h) for p, h in self.here.items()}, rem, dict(self.base), mode, "lap", case_insensitive=True)

    def run(self, mode=P.BOTH, stop=None, backwards=False):
        pl = self.plan(mode)
        steps = [s for s in pl.steps if s.kind in P.ACTIONS]
        for s in (steps[::-1] if backwards else steps)[:stop]:
            self.log.append(s.kind)
            p = s.path
            if s.kind == P.RENAME_ROW:
                old = self.base.pop(s.old)
                self.base.setdefault(p, old)
            elif s.kind == P.FORGET:
                self.base.pop(p)
            elif s.kind == P.RECORD:
                self.base[p] = self.row(p)
            elif s.kind == P.UPLOAD:
                assert (p in self.there) == (s.base is not None) and self.here[p] == s.local, s
                self.there[p] = (s.fid or "new", s.local)
                self.base[p] = self.row(p)
            elif s.kind in (P.DOWNLOAD, P.SNAPSHOT):
                assert [q for q in self.here if _FOLDED(p, q)] == ([p] if s.replaces else []), s
                self.here[p] = self.there[p][1]
                self.base[p] = self.row(p)
            else:
                raise AssertionError((s, self.log))     # (no sequence below has a delete or a conflict in it)
        return pl


def test_case_renames_over_several_runs():
    # from in sync: one side renames in case only, a run, one side edits (or none), the other side renames to match (or
    # the first renames back), a run that may stop halfway or go backwards, then runs to the end. Nothing is stuck, an
    # edit on one side is never a conflict, and the next edit on either side still goes across
    count = 0
    for old, new in ((["FOO"], ["foo"]), (["foo"], ["FOO"]), (["Docs/x", "Docs/y"], ["docs/x", "docs/y"]),
                     (["N.ipynb"], ["n.ipynb"]), (["D/n.ipynb", "D/t"], ["d/n.ipynb", "d/t"]), (["\u0390"], ["\u03aa\u0301"])):
        for first, back, editor, when, stop, backwards, mode in itertools.product(
                ("here", "there"), (False, True), (None, "here", "there"), (0, 1, 2), (None, 0, 1, 2), (False, True),
                P.MODES):
            t = _Sides(old)
            doc = P.is_snapshot_name(old[0])
            if doc and editor == "here":
                continue                                # (a snapshot edited here is left as it is: below)
            why = (old, first, back, editor, when, stop, backwards, mode)
            t.rename(first, new)
            for step in range(3):
                if editor and when == step:
                    t.edit(editor, old[0], C)
                if step == 0:
                    pl = t.run()
                    assert not pl.of(*P.ACTIONS) and pl.of(P.CASE_CLASH), (why, pl.steps)
                if step == 1:
                    t.rename(first if back else "there" if first == "here" else "here", old if back else new)
            t.run(mode, stop, backwards)
            t.run()
            t.run()
            names = old if back else new
            assert t.plan().steps == [], (why, t.plan().steps)
            assert sorted(t.here) == sorted(t.there) == sorted(t.base) == sorted(names), (why, t.__dict__)
            for p in names:
                want = C if editor and _FOLDED(p, old[0]) else A
                assert t.here[p] == t.there[p][1] == t.base[p].sha256 == want, (why, t.__dict__)
            for side in ("there",) if doc else ("here", "there"):
                h = {"here": B_, "there": D}[side]
                t.edit(side, names[0], h)
                t.run()
                assert t.here[names[0]] == t.there[names[0]][1] == h and t.plan().steps == [], (why, t.__dict__)
            count += 1
    assert count > 3000, count
    # a snapshot edited here through the rename: listed as changed, never replaced; put back, it follows again
    t = _Sides(["N.ipynb"])
    t.rename("there", ["n.ipynb"])
    t.edit("here", "N.ipynb", B_)
    t.run()
    t.rename("here", ["n.ipynb"])
    t.edit("there", "n.ipynb", C)
    t.run()
    assert [(s.kind, s.path) for s in t.plan().steps] == [(P.NOT_UPLOADED_CHANGED, "n.ipynb")] and t.here["n.ipynb"] == B_
    t.edit("here", "n.ipynb", A)
    t.run()
    assert t.here["n.ipynb"] == C and t.plan().steps == [], t.__dict__


def test_delete_guard():
    def guard(n_here, n_there, base_files):
        loc, rem, base = {}, {}, {}
        for i in range(base_files):
            p = "f%d" % i
            base[p] = Base(A, F1)
            if i < n_here:                       # deleted there, unchanged here: a delete here
                loc[p] = Local(A)
            elif i < n_here + n_there:           # deleted here, unchanged there: a delete there
                rem[p] = Remote("file", F1, A)
            else:
                loc[p], rem[p] = Local(A), Remote("file", F1, A)
        pl = P.plan(loc, rem, base, P.BOTH, "lap")
        assert pl.deletes() == (n_here, n_there), pl.deletes()
        return P.needs_delete_confirmation(pl, base_files)
    assert not guard(50, 0, 1000) and guard(51, 0, 1000)        # the count, here
    assert not guard(0, 50, 1000) and guard(0, 51, 1000)        # and there
    assert not guard(25, 25, 1000)                              # per side, not summed
    assert not guard(1, 0, 4) and guard(2, 0, 4)                # the share: 25% of 4 is 1
    assert guard(1, 0, 3)                                       # 33% of a small base
    assert not guard(0, 0, 0)


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all fs-sync plan tests passed")
