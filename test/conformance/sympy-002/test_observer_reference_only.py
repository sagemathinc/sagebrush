"""Reference-only preflight of observer-controls.py against read-only fixtures (#4279).

A stand-in interpreter replays golden.json as the reference observation, so the test
needs neither SymPy nor a target build. It checks that the preflight passes on
read-only fixtures without writing them (bytes and mtimes unchanged, which also
holds when run as root), that the in-memory integrity controls still reject each
altered fixture, and that a really altered fixture still fails before the reference
runs. Each check runs with normal and optimized Python, in temporary directories
whose paths contain a space, copied from a read-only copy of the fixtures.
"""
import json
import os
import shlex
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
FIXTURES = ['cases.json', 'record.py', 'golden.json', 'KNOWN.json', 'provenance.json']


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def read_only_source(root):
    # The checked-out fixtures may be read-only; the copies below must not depend on their modes.
    source = root / 'read-only source'
    shutil.copytree(here, source, ignore=shutil.ignore_patterns('__pycache__', 'test_*.py'))
    for path in source.iterdir():
        path.chmod(0o444)
    source.chmod(0o555)
    return source


def layout(root):
    fixture = root / 'r' / 'test' / 'conformance' / 'sympy-002'
    fixture.parent.mkdir(parents=True)
    shutil.copytree(source, fixture)
    fixture.chmod(0o755)
    for path in fixture.iterdir():
        path.chmod(0o644)
    evidence = root / 'evidence'
    evidence.mkdir()
    marker = root / 'reference-ran'
    python = root / 'reference-python'
    python.write_text('#!/bin/sh\n: > ' + shlex.quote(str(marker)) + '\ncat ' + shlex.quote(str(fixture / 'golden.json')) + '\n')
    python.chmod(0o755)
    return fixture, evidence, python, marker


def controls(fixture, evidence, python, flags):
    return subprocess.run([sys.executable, '-I', *flags, str(fixture / 'observer-controls.py'),
                           '--python', str(python), '--evidence', str(evidence), '--reference-only'],
                          cwd=fixture.parents[2], text=True, capture_output=True, timeout=60)


def read_only_fixtures_pass(flags):
    with tempfile.TemporaryDirectory(prefix='sympy 002 ') as tmp:
        fixture, evidence, python, marker = layout(Path(tmp))
        before = {}
        for name in FIXTURES:
            path = fixture / name
            path.chmod(path.stat().st_mode & ~(stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))
            before[name] = (path.read_bytes(), path.stat().st_mtime_ns)
        fixture.chmod(0o555)
        try:
            result = controls(fixture, evidence, python, flags)
        finally:
            fixture.chmod(0o755)
        check(result.returncode == 0, 'read-only reference-only preflight failed: ' + result.stderr)
        check(marker.exists(), 'reference interpreter was not run')
        check(json.loads(result.stdout)['target_harness_executed'] is False, 'target harness ran')
        for name, (data, mtime) in before.items():
            path = fixture / name
            check(path.read_bytes() == data and path.stat().st_mtime_ns == mtime,
                  'fixture written by the preflight: ' + name)
        hash_controls = json.loads((evidence / 'fixture-hash-controls.json').read_text())
        check(hash_controls == [{'name': 'changed-' + name, 'rejected': True}
                                for name in ['cases.json', 'record.py', 'golden.json']],
              'integrity controls changed: ' + repr(hash_controls))
        contract = json.loads((evidence / 'reference-contract-controls.json').read_text())
        check(contract['mode'] == 'reference-only' and contract['immutable_fixture_hashes_verified'],
              'reference contract evidence changed')


def altered_fixture_fails(flags, name):
    with tempfile.TemporaryDirectory(prefix='sympy 002 ') as tmp:
        fixture, evidence, python, marker = layout(Path(tmp))
        path = fixture / name
        path.write_bytes(path.read_bytes() + b'\n')
        result = controls(fixture, evidence, python, flags)
        check(result.returncode != 0, 'altered fixture accepted: ' + name)
        check('fixture hash mismatch: ' + name in result.stderr, 'wrong rejection: ' + result.stderr)
        check(not marker.exists(), 'reference ran despite an altered fixture: ' + name)


with tempfile.TemporaryDirectory(prefix='sympy 002 source ') as staging:
    source = read_only_source(Path(staging))
    try:
        for flags in [[], ['-O'], ['-OO']]:
            read_only_fixtures_pass(flags)
            for name in ['cases.json', 'record.py', 'golden.json']:
                altered_fixture_fails(flags, name)
    finally:
        source.chmod(0o755)
print('sympy-002 reference-only preflight: ok')
