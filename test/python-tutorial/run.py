#!/usr/bin/env python3
"""Run the Python Tutorial corpus through the Sagebrush CLI and check its pass ratchet."""

import argparse
import ast
import json
import math
import os
import re
import signal
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
# The Numbl ratchet shares manifest and expected-pass validation with this corpus.
ratchet = import_module('numbl-ratchet')
START = '\x1etutorial-start\x1e'
END = '\x1etutorial-end\x1e'
PS1 = '\x1etutorial-primary\x1e'
PS2 = '\x1etutorial-continuation\x1e'
SET_PROMPTS = f"__import__('sys').ps1 = {PS1!r}; __import__('sys').ps2 = {PS2!r}"
# One traceback frame's location line; its source and caret lines follow, indented by four more spaces.
FRAME = re.compile(r'(?P<prefix>[ |+]*?)  File "[^"\n]+", line \d+(?:, in [^\n]+)?\n?')
TRACEBACK = re.compile(r'(?P<prefix>[ |+]*?)Traceback \(most recent call last\):\n?')
GROUP_TRACEBACK = re.compile(r'[ |+]*?(?:\+ )?Exception Group Traceback \(most recent call last\):\n?')
REPEATED = re.compile(r'[ |+]*?  \[Previous line repeated \d+ more times?\]\n?')
# A syntax error's report: its location and source lines with no Traceback header above them.
SYNTAX_ERROR = re.compile(r'[ |+]*?(?:SyntaxError|IndentationError|TabError|_IncompleteInputError)\b')
HEADER = re.compile(r'(?m)^.*?:\d+: ((?:Syntax|Deprecation)Warning: [^\n]+)\n'
                    r'(?:  [^\n]*\n)?')
ADDRESS = re.compile(r'(<[^<>\n]+ at )0x[0-9a-fA-F]+(?=>)')
EXACT_POLICIES = {'exact', 'prompts', 'cwd', 'site-path'}
STRUCTURAL_POLICIES = {'address', 'set', 'glob', 'random', 'reprlib-set', 'thread-order', 'timing', 'gc-count'}


def marker(value):
    return f"print({value!r}); print({value!r}, file=__import__('sys').stderr)"


def transcript(text, prompts):
    # A case that sets its own prompts (06.013's sys.ps1 = 'C> ') keeps every prompt in place,
    # default and custom, so the transcript is compared exactly as the REPL wrote it.
    if not prompts:
        text = text.replace(PS1, '').replace(PS2, '')
    if START + '\n' not in text or END not in text:
        return None
    return text.split(START + '\n', 1)[1].split(END, 1)[0]


def frames(lines, i, kept):
    # Skip the frame run starting at lines[i]: each location line and the source and caret lines
    # under it. "[Previous line repeated ...]" lines inside the run are kept.
    while i < len(lines):
        frame = FRAME.fullmatch(lines[i])
        if frame:
            i += 1
            while i < len(lines) and lines[i].startswith(frame['prefix'] + '    '):
                i += 1
        elif REPEATED.fullmatch(lines[i]):
            kept.append(lines[i])
            i += 1
        else:
            break
    return i


def diagnostics(text):
    # Preserve exception messages, chaining, group separators and notes. Frame lists
    # and source indicators differ between a compiled CLI and the reference REPL, so
    # only real frames are dropped: the run right under a Traceback header, and a syntax
    # error's location block (one location line and the source lines under it) directly
    # above its SyntaxError line. A note that looks like a frame (after the exception line)
    # is kept.
    text = HEADER.sub(r'\1\n', text)
    lines = text.splitlines(keepends=True)
    out = []
    i = 0
    while i < len(lines):
        if TRACEBACK.fullmatch(lines[i]):
            i = frames(lines, i + 1, out)
            continue
        if GROUP_TRACEBACK.fullmatch(lines[i]):
            out.append(lines[i])
            i = frames(lines, i + 1, out)
            continue
        frame = FRAME.fullmatch(lines[i])
        if frame:
            # One location line, the indented source lines under it, then the SyntaxError line.
            j = i + 1
            while j < len(lines) and lines[j].startswith(frame['prefix'] + '    '):
                j += 1
            if i + 1 < j < len(lines) and SYNTAX_ERROR.match(lines[j]):
                i = j
                continue
        out.append(lines[i])
        i += 1
    return ''.join(out)


WRITTEN_SKIP = {'.home', '__pycache__'}


def entry(path):
    # One entry's state without following links, as a structured value (never a marker
    # inside file text): a symlink and its target, a directory, or a file and its bytes.
    if path.is_symlink():
        return {'kind': 'symlink', 'target': os.readlink(path)}
    if path.is_dir():
        return {'kind': 'directory'}
    return {'kind': 'file', 'bytes': path.read_bytes()}


def snapshot(root):
    state = {}
    for path in root.rglob('*'):
        rel = path.relative_to(root)
        if WRITTEN_SKIP & set(rel.parts):
            continue
        state[rel.as_posix()] = entry(path)
    return state


def written(root, before, scope=None):
    # The entries a case created, changed or removed (fixtures and its own script excluded when
    # unchanged), each as {"kind": ...}: a file with its text (or a binary file, by kind only),
    # an entry whose kind changed (a file replaced by a directory) as its new state,
    # a symlink with its target, a new empty directory, or a removed entry. With scope
    # 'top-level' (a venv), only the new top-level entries are recorded, by kind.
    after = snapshot(root)
    found = {}
    for name in sorted(after.keys() | before.keys()):
        state = after.get(name)
        if scope == 'top-level':
            if '/' not in name and state is not None and name not in before:
                found[name] = {'kind': state['kind']}
            continue
        if state is None:
            found[name] = {'kind': 'removed'}
            continue
        old = before.get(name)
        if old == state:
            continue
        if state['kind'] == 'directory':
            # A directory is recorded when it replaces another kind of entry, or is new and empty
            # (a new directory with contents shows through its entries).
            if old is not None or not any(other.startswith(name + '/') for other in after):
                found[name] = state
        elif state['kind'] == 'file':
            try:
                found[name] = {'kind': 'file', 'text': state['bytes'].decode('utf-8')}
            except UnicodeDecodeError:
                found[name] = {'kind': 'binary'}
        else:
            found[name] = state
    return found


def execute(case, cli, timeout=25):
    with tempfile.TemporaryDirectory(prefix='python-tutorial-') as work:
        root = Path(work)
        home = root / '.home'
        home.mkdir()
        for name, content in case.get('files', {}).items():
            path = root / name
            if name.endswith('/'):
                path.mkdir(parents=True, exist_ok=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding='utf-8')
        if case.get('zip_fixture'):
            with zipfile.ZipFile(root / 'myfile.zip', 'w') as archive:
                for name in ('a.txt', 'b.txt', 'c.txt'):
                    archive.writestr(name, name + '\n')
        env = {'PATH': os.environ.get('PATH', os.defpath), 'HOME': str(home), 'TMPDIR': str(root),
               'TMP': str(root), 'TEMP': str(root), 'LC_ALL': 'C.UTF-8', 'TZ': 'UTC', 'TERM': 'dumb',
               'NO_COLOR': '1', 'PYTHON_BASIC_REPL': '1', 'PYTHONHASHSEED': '0',
               'PYTHONDONTWRITEBYTECODE': '1', 'PIP_NO_INDEX': '1', **case.get('env', {})}
        mode = case['mode']
        source = case['input']
        setup = case.get('setup', '')
        prompts = case.get('compare') == 'prompts'
        stdin = case.get('stdin', '')
        if mode == 'repl':
            args = ['-q', '-i']
            lines = [] if prompts else [SET_PROMPTS]
            if setup:
                lines.append(f'exec({setup!r})')
            lines.append(marker(START))
            # Blank lines terminate compound statements. They are harmless after
            # expressions and are sometimes omitted in the published transcript.
            lines.extend(command.rstrip('\n') + '\n' for command in source)
            lines.append(marker(END))
            stdin = '\n'.join(lines) + '\n'
        elif mode == 'invoke':
            args = ['-m', case['module']] if 'module' in case else [case['filename']]
        else:
            if mode == 'repl-stdin':
                source = '\n'.join(source)
            filename = case.get('filename', 'example.py')
            (root / filename).write_text(f'{setup}\n{source}\n' if setup else source + '\n', encoding='utf-8')
            args = [filename]
        args += case.get('args', [])
        before = snapshot(root)
        try:
            result = subprocess.run([*cli, *args], cwd=root, env=env, input=stdin, capture_output=True,
                                    text=True, encoding='utf-8', errors='replace', timeout=timeout)
        except subprocess.TimeoutExpired:
            return {'failure': 'timeout'}
        out = result.stdout.replace(work, '<work>')
        err = result.stderr.replace(work, '<work>')
        files = written(root, before, case.get('written_scope'))
        extra = {'written': files} if files else {}
        if mode == 'repl':
            stdout, stderr = transcript(out, prompts), transcript(err, prompts)
            if result.returncode not in (0, 1, -signal.SIGINT) or stdout is None or stderr is None:
                return {'failure': 'incomplete REPL', 'status': result.returncode,
                        'stdout': out, 'stderr': err}
            # Capture setup failures rather than quietly treating an empty or
            # accidentally matching result as coverage.
            setup_err = err.split(START + '\n', 1)[0]
            setup_err = setup_err.replace(PS1, '').replace(PS2, '').replace('>>> ', '')
            if setup_err.strip():
                return {'failure': 'REPL setup', 'stderr': diagnostics(setup_err),
                        'stdout': stdout, 'case_stderr': diagnostics(stderr)}
            return {'stdout': stdout, 'stderr': diagnostics(stderr), **extra}
        return {'status': result.returncode, 'stdout': out, 'stderr': diagnostics(err), **extra}


def literals(text):
    return [ast.literal_eval(line) for line in text.splitlines()]


def set_display(line):
    # A set display with its element reprs sorted, or None when the line isn't exactly a set's
    # repr ('{' + reprs joined by ', ' + '}'). Element order is the only freedom: True and 1
    # differ, a repeated element is kept, and any other text on the line fails the comparison.
    try:
        tree = ast.parse(line, mode='eval').body
    except SyntaxError:
        return None
    if not isinstance(tree, ast.Set):
        return None
    elements = [ast.get_source_segment(line, element) for element in tree.elts]
    if line != '{' + ', '.join(elements) + '}':
        return None
    for element in elements:
        ast.literal_eval(element)
    return '{' + ', '.join(sorted(elements)) + '}'


def same_sets(a, b):
    # Line by line: set displays as multisets of exact element reprs, every other line exactly.
    x, y = a.split('\n'), b.split('\n')
    if len(x) != len(y):
        return False
    for p, q in zip(x, y):
        if p == q:
            continue
        s, t = set_display(p), set_display(q)
        if s is None or t is None or s != t:
            return False
    return True


def random_examples(stdout):
    fruit, sample, fraction, die = literals(stdout)
    return (fruit in {'apple', 'pear', 'banana'} and type(sample) is list and len(sample) == 10
            and all(type(n) is int and 0 <= n < 100 for n in sample) and len(set(sample)) == 10
            and type(fraction) is float and 0 <= fraction < 1 and type(die) is int and 0 <= die < 6)


def compare(policy, expected, actual):
    if policy in EXACT_POLICIES:
        return expected == actual
    if expected.keys() != actual.keys():
        return False
    expected, actual = expected.copy(), actual.copy()
    a, b = expected.pop('stdout'), actual.pop('stdout')
    try:
        if policy == 'address':
            same = ADDRESS.sub(r'\1<address>', a) == ADDRESS.sub(r'\1<address>', b)
        elif policy == 'set':
            same = same_sets(a, b)
        elif policy == 'glob':
            x, y = ast.literal_eval(a), ast.literal_eval(b)
            same = isinstance(x, list) and isinstance(y, list) and sorted(x) == sorted(y)
        elif policy == 'random':
            same = random_examples(a) and random_examples(b)
        elif policy == 'reprlib-set':
            def abbreviated_set(text):
                (value,) = literals(text)
                match = re.fullmatch(r'\{(.*), \.\.\.\}', value)
                return sorted(ast.literal_eval('[' + match[1] + ']'))
            same = abbreviated_set(a) == abbreviated_set(b)
        elif policy == 'thread-order':
            x, y = a.splitlines(), b.splitlines()
            same = len(x) == len(y) == 3 and x[-1] == y[-1] and sorted(x[:2]) == sorted(y[:2])
        elif policy == 'gc-count':
            x, y = a.splitlines(keepends=True), b.splitlines(keepends=True)
            same = (len(x) >= 2 and len(y) >= 2 and
                    all(re.fullmatch(r'[0-9]+\n', lines[1]) for lines in (x, y)) and
                    x[:1] + x[2:] == y[:1] + y[2:])
        elif policy == 'timing':
            if 'status' in expected:
                for result in (expected, actual):
                    result['stderr'] = re.sub(r'(?m)^(Ran \d+ tests? in )\d+\.\d+s$',
                                              r'\1<seconds>', result['stderr'])
                same = a == b
            else:
                x, y = literals(a), literals(b)
                same = len(x) == len(y) == 2 and all(type(n) is float and math.isfinite(n) and n >= 0
                                                   for n in x + y)
        else:
            raise ValueError(f'unknown comparison: {policy}')
    except (AttributeError, SyntaxError, TypeError, ValueError):
        return False
    return same and expected == actual


def load_cases():
    rows = []
    for chapter in range(1, 17):
        data = json.loads((HERE / f'{chapter:02}.json').read_text(encoding='utf-8'))
        if data['chapter'] != chapter or data['oracle'] != 'CPython 3.14.10':
            raise ValueError(f'incorrect metadata for chapter {chapter}')
        for ordinal, case in enumerate(data['cases'], 1):
            if case['id'] != f'{chapter:02}.{ordinal:03}':
                raise ValueError(f"unexpected case ID {case['id']} in chapter {chapter}")
            if bool('skip' in case or 'output_of' in case) != (case['reference'] is None):
                raise ValueError(f"missing exclusion or reference for {case['id']}")
            policy = case.get('compare', 'exact')
            if policy not in EXACT_POLICIES | STRUCTURAL_POLICIES:
                raise ValueError(f"unknown comparison for {case['id']}: {policy}")
            rows.append(case)
    runnable = {case['id'] for case in rows if case['reference'] is not None}
    for case in rows:
        if 'output_of' in case and case['output_of'] not in runnable:
            raise ValueError(f"unknown output producer for {case['id']}")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cli', type=Path, default=ROOT / 'build/cli/pyjs.cjs')
    parser.add_argument('--node', default='node')
    parser.add_argument('--jobs', type=int, choices=range(1, 5), default=4)
    parser.add_argument('--timeout', type=float, default=25)
    parser.add_argument('--results', type=Path)
    parser.add_argument('--write-expected', action='store_true')
    args = parser.parse_args()
    if not args.cli.is_file():
        parser.error('missing CLI bundle; run node scripts/build-cli.mjs first')
    node = shutil.which(args.node)
    if node is None:
        parser.error('missing Node executable')
    cli = [str(Path(node).resolve()), str(args.cli.resolve())]
    smoke = subprocess.run([*cli, '-c', 'print(2 + 2)'], capture_output=True, timeout=args.timeout)
    if (smoke.returncode, smoke.stdout, smoke.stderr) != (0, b'4\n', b''):
        raise SystemExit('Sagebrush CLI failed the Python smoke check')
    rows = load_cases()
    runnable = [case for case in rows if case['reference'] is not None]
    manifest = [case['id'] for case in runnable]
    expected_path = HERE / 'expected-pass.txt'
    expected = ratchet.read_list(expected_path)

    def one(case):
        actual = execute(case, cli, args.timeout)
        policy = case.get('compare', 'exact')
        return {'id': case['id'], 'source': case['source'], 'input': case['input'],
                'reference': case['reference'], 'sagebrush': actual, 'policy': policy,
                'pass': 'failure' not in actual and compare(policy, case['reference'], actual)}

    start = time.monotonic()
    with ThreadPoolExecutor(args.jobs) as executor:
        results = list(executor.map(one, runnable))
    if args.results:
        with args.results.open('w', encoding='utf-8') as stream:
            for result in results:
                stream.write(json.dumps(result, ensure_ascii=False) + '\n')
    outcomes = {row['id']: row['pass'] for row in results}
    errors, new = ratchet.judge(manifest, expected, manifest, outcomes)
    exact = sum(row['pass'] and row['policy'] in EXACT_POLICIES for row in results)
    passed = sum(outcomes.values())
    skips = sum('skip' in row for row in rows)
    displays = sum('output_of' in row for row in rows)
    print(f'Python Tutorial: {exact}/{len(manifest)} exact, {passed - exact} structural, '
          f'{passed}/{len(manifest)} passed, {len(expected)} expected, '
          f'{skips} skipped, {displays} output-only, {time.monotonic() - start:.2f} s')
    for error in errors:
        print(f'ERROR {error}')
    if errors:
        return 1
    if args.write_expected:
        contents = '# Python Tutorial cases passing on the recorded baseline.\n'
        contents += ''.join(f'{key}\n' for key in sorted(key for key, ok in outcomes.items() if ok))
        expected_path.write_text(contents, encoding='utf-8')
    else:
        for key in new:
            print(f'NEW PASS (add to expected-pass.txt): {key}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
