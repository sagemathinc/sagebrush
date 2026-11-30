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
FRAME = re.compile(r'^(?P<prefix>[ |+]*?)  File "[^"\n]+", line \d+[^\n]*\n'
                   r'(?:(?P=prefix)    [^\n]*\n)*', re.M)
TRACEBACK = re.compile(r'^(?P<prefix>[ |+]*?)Traceback \(most recent call last\):\n', re.M)
HEADER = re.compile(r'(?m)^.*?:\d+: ((?:Syntax|Deprecation)Warning: [^\n]+)\n'
                    r'(?:  [^\n]*\n)?')
ADDRESS = re.compile(r'(<[^<>\n]+ at )0x[0-9a-fA-F]+(?=>)')
EXACT_POLICIES = {'exact', 'prompts', 'cwd', 'site-path'}
STRUCTURAL_POLICIES = {'address', 'set', 'glob', 'random', 'reprlib-set', 'thread-order', 'timing', 'gc-count'}


def marker(value):
    return f"print({value!r}); print({value!r}, file=__import__('sys').stderr)"


def transcript(text, prompts):
    if prompts:
        text = re.sub(r'(?m)^(?:(?:>>> |\.\.\. |C> ))+', '', text)
    else:
        text = text.replace(PS1, '').replace(PS2, '')
    if START + '\n' not in text or END not in text:
        return None
    return text.split(START + '\n', 1)[1].split(END, 1)[0]


def diagnostics(text):
    # Preserve exception messages, chaining, group separators and notes. Frame lists
    # and source indicators differ between a compiled CLI and the reference REPL.
    text = HEADER.sub(r'\1\n', text)
    text = FRAME.sub('', text)
    return TRACEBACK.sub('', text)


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
        try:
            result = subprocess.run([*cli, *args], cwd=root, env=env, input=stdin, capture_output=True,
                                    text=True, encoding='utf-8', errors='replace', timeout=timeout)
        except subprocess.TimeoutExpired:
            return {'failure': 'timeout'}
        out = result.stdout.replace(work, '<work>')
        err = result.stderr.replace(work, '<work>')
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
            return {'stdout': stdout, 'stderr': diagnostics(stderr)}
        return {'status': result.returncode, 'stdout': out, 'stderr': diagnostics(err)}


def literals(text):
    return [ast.literal_eval(line) for line in text.splitlines()]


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
            same = literals(a) == literals(b)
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
