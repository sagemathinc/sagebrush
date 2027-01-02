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
import base64
import fcntl
import uuid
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
LOCK_FD = 'PANDAS002_FIXTURE_LOCK_FD'
_state = None
FIXTURES = ('record.py', 'KNOWN.json', 'provenance.json', 'cases.json',
            'golden.json', 'recorder-integrity.json', 'record.generating.txt')
_critical = False
_pending = None
_closing = False


class SignalInterrupt(BaseException):
    """SIGTERM/SIGINT. Not an OSError: selectors (and so Popen.communicate)
    catch InterruptedError and keep waiting, which swallowed the signal."""


def deliver_pending():
    """Raise a signal deferred by a critical section, once that section ends."""
    global _pending
    if _pending is not None and not _closing:
        number, _pending = _pending, None
        raise SignalInterrupt('observer controls received signal ' + str(number))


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
    lock_fd = int(os.environ[LOCK_FD])
    if env is not None:
        env = dict(env, **{REGISTRY: journal, LOCK_FD: str(lock_fd)})
    process = None
    try:
        _critical = True
        try:
            process = subprocess.Popen(command, cwd=cwd, env=env, text=True,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       start_new_session=True, pass_fds=(lock_fd,))
            row = identity(process.pid)
            require(row is not None and row['group'] == row['session'] == process.pid,
                    'owned child session did not start')
            row['parent'] = os.getpid()  # immutable ownership, not later reparenting
            with Path(journal).open('a') as stream:
                stream.write(json.dumps(row) + '\n')
        finally:
            _critical = False
        deliver_pending()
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


# Original concurrency repair for issue #4205 and the final review findings:
# https://github.com/sagemathinc/sagebrush/pull/4411#issuecomment-7449841515
# The lock file is never unlinked: flock ownership follows the open description,
# including explicitly inherited descriptors, without stale-PID assumptions.
def acquire_lock(fixture):
    path = fixture/'.observer.lock'
    inherited = os.environ.get(LOCK_FD)
    if inherited is not None:
        try:
            fd = int(inherited)
            opened, named = os.fstat(fd), path.stat()
            if (opened.st_dev, opened.st_ino) == (named.st_dev, named.st_ino):
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return os.dup(fd), True
        except (ValueError, OSError):
            pass
    fd = os.open(path, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        raise ValueError('fixture busy: another full/mode-check owns this copy') from None
    return fd, False


def append_write(event):
    with _state['writes'].open('a') as stream:
        stream.write(json.dumps(event)+'\n')
        stream.flush()
        os.fsync(stream.fileno())


def atomic_bytes(path, data):
    fd, name = tempfile.mkstemp(prefix='.observer-write-', dir=path.parent)
    try:
        os.fchmod(fd, path.stat().st_mode & 0o777)
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def pending_writes():
    events = records(_state['writes']) if _state['writes'].exists() else []
    restored = {event['restored'] for event in events if 'restored' in event}
    written = {event['written'] for event in events if 'written' in event}
    return [{**event, 'completed': event['id'] in written} for event in events
            if 'id' in event and event['id'] not in restored]


def write_fixture(name, data):
    """Journal ownership before replacement, so an aggregate can undo a killed child."""
    global _critical
    require(_state is not None and name in (*FIXTURES, 'observer-lifecycle.py'),
            'owned fixture write required')
    require(type(data) is bytes, 'owned fixture write requires bytes')
    path = _state['fixture']/name
    before = path.read_bytes()
    expected = _state['original'].get(name, before)
    for event in pending_writes():
        if event['name'] == name:
            expected = base64.b64decode(event['after'])
    require(before == expected, 'fixture conflict: '+name+'; saved bytes preserved')
    event = {'id': uuid.uuid4().hex, 'scope': _state['scope'], 'pid': os.getpid(),
             'name': name, 'before': base64.b64encode(before).decode(),
             'after': base64.b64encode(data).decode()}
    _critical = True
    try:
        append_write(event)
        atomic_bytes(path, data)
        append_write({'written': event['id']})
    finally:
        _critical = False
    deliver_pending()


def restore_owned():
    """Undo only this scope/descendants' unchanged writes; retain conflicts for recovery."""
    global _critical
    require(_state is not None, 'owned fixture restoration required')
    child_pids = {row['pid'] for row in descendants(_state['journal'], os.getpid())
                  if row['pid'] != os.getpid()}
    conflicts = set()
    for event in reversed(pending_writes()):
        if event['scope'] != _state['scope'] and event['pid'] not in child_pids:
            continue
        name = event['name']
        if name in conflicts:
            continue
        path = _state['fixture']/name
        before, after = [base64.b64decode(event[key]) for key in ('before', 'after')]
        current = path.read_bytes() if path.exists() else None
        if current != after and (event['completed'] or current != before):
            conflicts.add(name)
            continue
        _critical = True
        try:
            if current == after:
                atomic_bytes(path, before)
            append_write({'restored': event['id']})
        finally:
            _critical = False
        deliver_pending()
    for name, data in _state['original'].items():
        path = _state['fixture']/name
        if not path.exists() or path.read_bytes() != data:
            conflicts.add(name)
    require(not conflicts, 'fixture conflict: '+','.join(sorted(conflicts))+
            '; saved bytes preserved; recovery journal: '+str(_state['writes']))


@contextmanager
def fixture_run(fixture, evidence):
    """Lock before snapshots; supervise descendants before conditional restoration."""
    global _closing, _pending, _state
    require(Path('/proc/self/stat').is_file(), 'safe observer process cleanup requires Linux /proc')
    fixture, evidence = Path(fixture).resolve(), Path(evidence).resolve()
    lock_fd, joined = acquire_lock(fixture)
    saved_env = {key: os.environ.get(key) for key in (REGISTRY, LOCK_FD)}
    old_state = _state
    previous = {}
    try:
        # No fixture snapshot or lifecycle evidence exists before lock admission.
        original = {name: (fixture/name).read_bytes() for name in FIXTURES if (fixture/name).exists()}
        require(ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) == 0,
                'cannot enable owned-child subreaping')
        inherited = os.environ.get(REGISTRY) if joined else None
        if inherited is None:
            fd, journal = tempfile.mkstemp(prefix='.observer-processes-', suffix='.jsonl', dir=evidence)
            with os.fdopen(fd, 'w') as stream:
                stream.write(json.dumps({'owner': os.getpid(), 'fixture': str(fixture)})+'\n')
        else:
            journal = inherited
            require(records(journal)[0]['fixture'] == str(fixture), 'foreign observer process journal')
        os.environ.update({REGISTRY: journal, LOCK_FD: str(lock_fd)})
        _state = {'fixture': fixture, 'original': original, 'scope': uuid.uuid4().hex,
                  'journal': journal, 'writes': Path(journal+'.writes.jsonl')}
        (evidence/'lifecycle-context.json').write_text(json.dumps({
            'python_optimization': sys.flags.optimize, 'PYTHONOPTIMIZE': os.environ.get('PYTHONOPTIMIZE'),
            'PYTHONDEVMODE': os.environ.get('PYTHONDEVMODE'), 'python_build': sys.version,
            'pid': os.getpid(), 'journal': journal}, indent=2)+'\n')
        previous = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT)}
        def terminate(number, frame):
            global _pending
            if _closing or _critical:
                # Cleanup and critical sections finish first; the signal is raised after.
                _pending = number
            else:
                raise SignalInterrupt('observer controls received signal '+str(number))
        for number in previous:
            signal.signal(number, terminate)
        try:
            yield
        finally:
            failure = sys.exception()
            _closing = True
            rows = [row for row in descendants(journal, os.getpid()) if row['pid'] != os.getpid()]
            try:
                stop_groups(rows)
                reap_groups(rows)
                deadline = time.monotonic()+2
                while time.monotonic() < deadline:
                    reap_groups(rows)
                    if not any(group_alive(row) for row in rows):
                        break
                    time.sleep(0.02)
                require(not any(group_alive(row) for row in rows), 'owned process group survived cleanup')
            finally:
                try:
                    restore_owned()
                except ValueError as conflict:
                    if failure is not None:
                        failure.add_note(str(conflict))
                        raise failure
                    raise
    finally:
        for number, handler in previous.items():
            signal.signal(number, handler)
        _state = old_state
        for key, value in saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        os.close(lock_fd)
        _closing = False
        if previous:
            # A signal received during cleanup/restoration (or left by a failed
            # critical section) belongs to this scope; never carry it into the next.
            number, _pending = _pending, None
            if number is not None:
                if sys.exception() is None:
                    raise SignalInterrupt('observer controls received signal '+str(number))
                sys.exception().add_note('observer controls received signal '+str(number)+' during cleanup')
