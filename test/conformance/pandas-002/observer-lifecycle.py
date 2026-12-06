"""Owned fixture/process lifetime for the issue #4205 observer controls.

Issue: https://github.com/sagemathinc/sagebrush/issues/4205
Original regression support for PR #4411 review:
https://github.com/sagemathinc/sagebrush/pull/4411#issuecomment-7448126305
Each subprocess starts an owned session. An inherited private journal binds its
leader identity and ancestry, including nested observer/Node/recorder groups.
Linux /proc identities and subreaping keep timeout cleanup scoped and awaitable.
"""
from contextlib import contextmanager
import ctypes
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import sys
import warnings
import time

warnings.formatwarning = lambda message, category, filename, lineno, line=None: (
    json.dumps({'warning_category': category.__name__, 'message': str(message)})+'\n')

REGISTRY = 'PANDAS002_OWNED_PROCESS_JOURNAL'
FIXTURES = ('record.py', 'KNOWN.json', 'provenance.json', 'cases.json',
            'golden.json', 'recorder-integrity.json', 'record.generating.txt')
_critical = False
_pending = None
_closing = False


def require(ok, message):
    if not ok:
        raise ValueError(message)


def identity(pid):
    try:
        fields = Path('/proc', str(pid), 'stat').read_text().rsplit(') ', 1)[1].split()
        return {'pid': pid, 'parent': int(fields[1]), 'group': int(fields[2]),
                'session': int(fields[3]), 'start': fields[19]}
    except FileNotFoundError:
        return None


def records(journal):
    return [json.loads(line) for line in Path(journal).read_text().splitlines()]


def descendants(journal, parent):
    rows = records(journal)[1:]
    selected = {parent}
    while True:
        before = len(selected)
        selected.update(row['pid'] for row in rows if row['parent'] in selected)
        if len(selected) == before:
            return [row for row in rows if row['pid'] in selected]


def group_alive(row):
    leader = identity(row['pid'])
    if leader is not None:
        require(leader['start'] == row['start'] and leader['session'] == row['pid']
                and leader['group'] == row['pid'], 'owned process group identity changed')
    # An exited leader can leave members in its original session. The kernel
    # retains that session/group ID while members exist; it cannot be reused.
    try:
        os.killpg(row['pid'], 0)
        return True
    except ProcessLookupError:
        return False


def reap_groups(rows):
    # Only adopted children in these exact owned groups, never waitpid(-1).
    for row in rows:
        while True:
            try:
                pid, _ = os.waitpid(-row['pid'], os.WNOHANG)
            except ChildProcessError:
                break
            if pid == 0:
                break


def stop_groups(rows):
    for row in reversed(rows):
        if group_alive(row):
            try:
                os.killpg(row['pid'], signal.SIGTERM)
            except ProcessLookupError:
                pass
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline and any(group_alive(row) for row in rows):
        time.sleep(0.02)
    for row in reversed(rows):
        if group_alive(row):
            try:
                os.killpg(row['pid'], signal.SIGKILL)
            except ProcessLookupError:
                pass


def run_owned(command, *, timeout, cwd=None, env=None):
    """A timeout/error remains a failure after terminating the entire subtree."""
    global _critical, _pending, _closing
    journal = os.environ[REGISTRY]
    if env is not None:
        env = dict(env, **{REGISTRY: journal})
    process = None
    try:
        _critical = True
        try:
            process = subprocess.Popen(command, cwd=cwd, env=env, text=True,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       start_new_session=True)
            row = identity(process.pid)
            require(row is not None and row['group'] == row['session'] == process.pid,
                    'owned child session did not start')
            row['parent'] = os.getpid()  # immutable ownership, not later reparenting
            with Path(journal).open('a') as stream:
                stream.write(json.dumps(row) + '\n')
        finally:
            _critical = False
        if _pending is not None:
            number, _pending = _pending, None
            raise InterruptedError('observer controls received signal ' + str(number))
        output, error = process.communicate(timeout=timeout)
        return subprocess.CompletedProcess(command, process.returncode, output, error)
    except BaseException as failure:
        _closing = True
        try:
            if process is not None:
                rows = descendants(journal, process.pid)
                if not any(row['pid'] == process.pid for row in rows):
                    row = identity(process.pid)
                    if row is not None:
                        rows.insert(0, row)
                stop_groups(rows)
                try:
                    output, error = process.communicate(timeout=5)
                except subprocess.TimeoutExpired as drain_error:
                    output, error = drain_error.output or '', drain_error.stderr or ''
                    failure.add_note('owned subtree did not drain after termination')
                output = output.decode(errors='replace') if isinstance(output, bytes) else output
                error = error.decode(errors='replace') if isinstance(error, bytes) else error
                reap_groups(rows)
                if isinstance(failure, subprocess.TimeoutExpired):
                    failure.output, failure.stderr = output, error
        finally:
            _closing = False
        raise
    finally:
        if process is not None:
            for stream in (process.stdout, process.stderr):
                if stream is not None:
                    stream.close()


@contextmanager
def fixture_run(fixture, evidence):
    """Every caller owns an independent byte backup, including aggregate owners."""
    global _closing
    require(Path('/proc/self/stat').is_file(), 'safe observer process cleanup requires Linux /proc')
    fixture = Path(fixture).resolve()
    evidence = Path(evidence).resolve()
    original = {name: (fixture/name).read_bytes() for name in FIXTURES if (fixture/name).exists()}
    inherited = os.environ.get(REGISTRY)
    owner = inherited is None
    # Every supervisor can adopt its own orphaned descendants.
    require(ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) == 0,
            'cannot enable owned-child subreaping')
    if owner:
        fd, journal = tempfile.mkstemp(prefix='.observer-processes-', suffix='.jsonl', dir=evidence)
        with os.fdopen(fd, 'w') as stream:
            stream.write(json.dumps({'owner': os.getpid(), 'fixture': str(fixture)}) + '\n')
        os.environ[REGISTRY] = journal
    else:
        journal = inherited
        require(records(journal)[0]['fixture'] == str(fixture), 'foreign observer process journal')
    (evidence/'lifecycle-context.json').write_text(json.dumps({
        'python_optimization': sys.flags.optimize, 'PYTHONOPTIMIZE': os.environ.get('PYTHONOPTIMIZE'),
        'PYTHONDEVMODE': os.environ.get('PYTHONDEVMODE'), 'python_build': sys.version,
        'pid': os.getpid(), 'journal': journal}, indent=2)+'\n')
    previous = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT)}
    def terminate(number, frame):
        global _pending
        if _closing:
            return
        if _critical:
            _pending = number
        else:
            raise InterruptedError('observer controls received signal ' + str(number))
    for number in previous:
        signal.signal(number, terminate)
    try:
        yield
    finally:
        _closing = True
        try:
            rows = [row for row in descendants(journal, os.getpid())
                    if row['pid'] != os.getpid()]
            try:
                stop_groups(rows)
                reap_groups(rows)
            finally:
                for name, data in original.items():
                    (fixture/name).write_bytes(data)
                require(all((fixture/name).read_bytes() == data for name, data in original.items()),
                        'fixture byte restoration failed')
            # Briefly await adopted, killed descendants in the owned groups.
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline:
                reap_groups(rows)
                if not any(group_alive(row) for row in rows):
                    break
                time.sleep(0.02)
            require(not any(group_alive(row) for row in rows), 'owned process group survived cleanup')
        finally:
            for number, handler in previous.items():
                signal.signal(number, handler)
            if owner:
                os.environ.pop(REGISTRY, None)
            _closing = False
