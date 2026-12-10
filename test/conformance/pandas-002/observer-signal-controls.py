"""Signal delivery controls for observer-lifecycle.py (issue #4522).

Issue: https://github.com/sagemathinc/sagebrush/issues/4522
SIGTERM/SIGINT sent to a supervisor blocked in run_owned's subprocess wait must
interrupt it promptly and stop the owned child; a signal deferred by a fixture
write's critical section must be raised when that section ends. Linux only;
any CPython 3.11+ (no pinned packages), in private temporary directories:

    python test/conformance/pandas-002/observer-signal-controls.py
"""
import json
import os
from pathlib import Path
import runpy
import signal
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent


def require(ok, message):
    if not ok:
        raise ValueError(message)


def supervise(fixture, evidence, ready):
    """Child mode: block in run_owned on a long child until signalled."""
    life = runpy.run_path(str(HERE/'observer-lifecycle.py'))
    script = 'import os,sys,time;open(sys.argv[1],"w").write(str(os.getpid()));time.sleep(30)'
    started = time.monotonic()
    try:
        with life['fixture_run'](fixture, evidence):
            life['run_owned']([sys.executable, '-c', script, ready], timeout=60)
        outcome = 'returned'
    except BaseException as failure:
        outcome = type(failure).__name__+': '+str(failure)
    print(json.dumps({'outcome': outcome, 'elapsed': time.monotonic()-started}))


def wait_interrupted(root, number):
    fixture, evidence = root/'fixture', root/'evidence'
    fixture.mkdir()
    evidence.mkdir()
    ready = root/'ready'
    supervisor = subprocess.Popen([sys.executable, __file__, '--supervise', str(fixture), str(evidence), str(ready)],
                                  stdout=subprocess.PIPE, text=True)
    try:
        deadline = time.monotonic()+20
        while not (ready.exists() and ready.read_text()) and time.monotonic() < deadline:
            time.sleep(0.02)
        require(ready.exists(), 'owned child did not start')
        child = int(ready.read_text())
        start = Path('/proc', str(child), 'stat').read_text().rsplit(') ', 1)[1].split()[19]
        sent = time.monotonic()
        supervisor.send_signal(number)
        try:
            output, _ = supervisor.communicate(timeout=20)
        except subprocess.TimeoutExpired:
            output = json.dumps({'outcome': 'swallowed (no result after 20 s)'})
        took = time.monotonic()-sent
    finally:
        if supervisor.poll() is None:
            supervisor.kill()
            supervisor.wait()
            if ready.exists() and ready.read_text():
                try:
                    os.killpg(int(ready.read_text()), signal.SIGKILL)
                except ProcessLookupError:
                    pass
    result = json.loads(output)
    expected = 'SignalInterrupt: observer controls received signal '+str(int(number))
    require(result['outcome'] == expected, number.name+' was not delivered: '+result['outcome'])
    # Cleanup may wait stop_groups' 2 s grace; the child alone would run 30 s.
    require(took < 10, number.name+' interrupted only after %.1f s' % took)
    try:
        alive = Path('/proc', str(child), 'stat').read_text().rsplit(') ', 1)[1].split()[19] == start
    except FileNotFoundError:
        alive = False
    require(not alive, number.name+' left the owned child running')
    return took


def deferred_write(root):
    """A signal during write_fixture's critical section is raised after the write."""
    fixture, evidence = root/'fixture', root/'evidence'
    fixture.mkdir()
    evidence.mkdir()
    (fixture/'cases.json').write_bytes(b'before\n')
    life = runpy.run_path(str(HERE/'observer-lifecycle.py'))
    original = life['atomic_bytes']

    def signalled(path, data):
        os.kill(os.getpid(), signal.SIGTERM)
        original(path, data)
    outcome = None
    with life['fixture_run'](fixture, evidence):
        # write_fixture resolves atomic_bytes in the module globals.
        life['write_fixture'].__globals__['atomic_bytes'] = signalled
        try:
            life['write_fixture']('cases.json', b'after\n')
            outcome = 'returned'
        except life['SignalInterrupt'] as failure:
            outcome = str(failure)
            require((fixture/'cases.json').read_bytes() == b'after\n', 'deferred signal interrupted the write')
        finally:
            life['write_fixture'].__globals__['atomic_bytes'] = original
    require(outcome == 'observer controls received signal 15', 'deferred SIGTERM was swallowed: '+str(outcome))
    require((fixture/'cases.json').read_bytes() == b'before\n', 'fixture not restored after deferred signal')
    # run_path returns a copy; the functions share the module's real globals.
    require(life['write_fixture'].__globals__['_pending'] is None, 'deferred signal still pending')


def main():
    if sys.argv[1:2] == ['--supervise']:
        supervise(*sys.argv[2:5])
        return
    require(sys.platform.startswith('linux'), 'observer controls require Linux /proc')
    life = runpy.run_path(str(HERE/'observer-lifecycle.py'))
    require(not issubclass(life['SignalInterrupt'], Exception),
            'SignalInterrupt must not be an Exception (selectors swallow InterruptedError)')
    with tempfile.TemporaryDirectory(prefix='observer-signal-') as temporary:
        for index, number in enumerate((signal.SIGTERM, signal.SIGINT)):
            root = Path(temporary)/str(index)
            root.mkdir()
            print(number.name, 'interrupted run_owned in %.2f s' % wait_interrupted(root, number))
        root = Path(temporary)/'write'
        root.mkdir()
        deferred_write(root)
        print('deferred SIGTERM raised after write_fixture')
    print('observer signal controls: ok')


if __name__ == '__main__':
    main()
