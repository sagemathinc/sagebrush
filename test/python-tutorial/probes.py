#!/usr/bin/env python3
"""Mutant probes for the tutorial runner's comparisons.

Each probe alters a case so that its output is wrong in a way a loose comparison would
accept, and checks that the runner rejects it. The unaltered case must still pass.

    python3 test/python-tutorial/probes.py [--cli build/cli/pyjs.cjs] [--cpython python3.14]

With --cli the probes run on the Sagebrush CLI (an unaltered case is checked only when
expected-pass.txt pins it); with --cpython they run on CPython, where every unaltered
case must pass.
"""

import argparse
import copy
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import run  # noqa: E402

NOTE = ("try:\n    raise TypeError('bad type')\nexcept Exception as e:\n"
        "    e.add_note('  File \"notes.txt\", line 1')\n    raise\n")


def replace(old, new):
    def mutate(case):
        source = case['input']
        if isinstance(source, str):
            assert old in source, old
            case['input'] = source.replace(old, new)
        else:
            assert any(old in line for line in source), old
            case['input'] = [line.replace(old, new) for line in source]
    return mutate


def drop_notes(case):
    case['input'] = ['\n'.join(line for line in case['input'][0].split('\n') if 'add_note' not in line)]


# (case, what the mutant does, the mutation)
PROBES = [
    ('05.021', 'membership tests print 1/0 for True/False',
     lambda c: (replace("'orange' in basket", "int('orange' in basket)")(c),
                replace("'crabgrass' in basket", "int('crabgrass' in basket)")(c))),
    ('05.021', 'the set display repeats an element',
     replace('print(basket)', "print(\"{'banana', 'pear', 'apple', 'apple', 'orange'}\")")),
    ('08.025', 'the notes are dropped', drop_notes),
    ('06.013', "the sys.ps1 assignment is ignored", replace("sys.ps1 = 'C> '", 'pass')),
    ('07.029', 'json.dump writes nothing', replace('json.dump(x, f)', 'pass')),
]


def probe(cli, cases, check_unaltered, notes):
    failures = []

    def passes(case, reference):
        actual = run.execute(case, cli)
        return 'failure' not in actual and run.compare(case.get('compare', 'exact'), reference, actual)

    for key, what, mutate in PROBES:
        case = cases[key]
        if check_unaltered(key) and not passes(case, case['reference']):
            failures.append(f'{key}: the unaltered case fails')
        mutant = copy.deepcopy(case)
        mutate(mutant)
        ok = not passes(mutant, case['reference'])
        print(f"{'ok  ' if ok else 'FAIL'} {key} mutant rejected: {what}")
        if not ok:
            failures.append(f'{key}: mutant accepted: {what}')
    if not notes:
        return failures
    # A note that looks like a traceback frame is part of the exception's report (CPython
    # supplies the reference here: it prints notes).
    noted = {'id': 'note', 'mode': 'repl', 'input': [NOTE]}
    reference = run.execute(noted, cli)
    dropped = dict(noted, input=[NOTE.replace("    e.add_note('  File \"notes.txt\", line 1')\n", '')])
    ok = 'failure' not in reference and 'notes.txt' in reference['stderr'] and not passes(dropped, reference)
    print(f"{'ok  ' if ok else 'FAIL'} note shaped like a frame kept and compared")
    if not ok:
        failures.append('a note shaped like a frame is normalized away')
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--cli', type=Path)
    parser.add_argument('--node', default='node')
    parser.add_argument('--cpython')
    args = parser.parse_args()
    if not args.cli and not args.cpython:
        parser.error('give --cli, --cpython or both')
    cases = {case['id']: case for case in run.load_cases()}
    pinned = set(run.ratchet.read_list(HERE / 'expected-pass.txt'))
    failures = []
    if args.cpython:
        print(f'CPython: {args.cpython}')
        failures += probe([args.cpython], cases, lambda key: True, True)
    if args.cli:
        node = shutil.which(args.node) or args.node
        print(f'Sagebrush: {args.cli}')
        failures += probe([node, str(args.cli.resolve())], cases, lambda key: key in pinned, False)
    for failure in failures:
        print(f'ERROR {failure}')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
