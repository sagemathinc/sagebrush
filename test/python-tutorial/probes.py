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



def noted(note):
    return ("try:\n    raise TypeError('bad type')\nexcept Exception as e:\n"
            f"    e.add_note({note!r})\n    raise\n")


# Cases outside the corpus, run on CPython only (it supplies the reference): (what the mutant
# does, the case's input, the mutant's input, a check of the reference).
SYNTHETIC = [
    ('a note shaped like a frame is dropped',
     noted('  File "notes.txt", line 1'), noted('Other'),
     lambda ref: 'notes.txt' in ref['stderr']),
    ('a note shaped like a syntax error location loses its frame line',
     noted('  File "notes.txt", line 1\nSyntaxError: detail'), noted('SyntaxError: detail'),
     lambda ref: 'notes.txt' in ref['stderr']),
    ('a dangling symlink is a regular file',
     "import os\nos.symlink('missing', 'link')\nprint(os.path.islink('link'))",
     "open('link', 'w').close()\nprint(True)",
     lambda ref: ref['written'] == {'link': {'kind': 'symlink', 'target': 'missing'}}),
    ('a dangling symlink is a file holding its old marker text',
     "import os\nos.symlink('missing', 'link')\nprint(os.path.islink('link'))",
     "open('link', 'w').write('<symlink -> missing>')\nprint(True)",
     lambda ref: True),
    ('a fixture file replaced by an empty directory is left alone',
     "import os\nos.remove('slot')\nos.mkdir('slot')", "pass",
     lambda ref: ref['written'] == {'slot': {'kind': 'directory'}}, {'slot': 'fixture\n'}),
    ('a note with two frame-shaped lines above a SyntaxError line loses them',
     noted('  File "a.py", line 1\n  File "b.py", line 2\nSyntaxError: detail'), noted('SyntaxError: detail'),
     lambda ref: 'a.py' in ref['stderr'] and 'b.py' in ref['stderr']),
]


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
    ('05.021', 'the set line has extra text',
     replace('print(basket)', "print(\"{'banana', 'pear', ('apple'), 'orange',} # extra text\")")),
    ('08.025', 'the notes are dropped', drop_notes),
    ('06.013', "the sys.ps1 assignment is ignored", replace("sys.ps1 = 'C> '", 'pass')),
    ('06.013', "the sys.ps1 assignment is ignored and the prompts are printed",
     lambda c: (replace("sys.ps1 = 'C> '", 'pass')(c),
                replace("print('Yuck!')", "print('C> C> C> C> Yuck!')")(c))),
    ('10.003', 'the move copies', replace("shutil.move('executables', 'installdir')",
                                          "shutil.copytree('executables', 'installdir')")),
    ('10.003', "the move copies and leaves the old removal marker in the source",
     replace("shutil.move('executables', 'installdir')",
             "(shutil.copytree('executables', 'installdir'), "
             "open('executables/tool', 'w').write('<removed>'))[0]")),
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
    for what, source, altered, check, *files in SYNTHETIC:
        case = {'id': 'synthetic', 'mode': 'script', 'input': source, 'files': files[0] if files else {}}
        try:
            reference = run.execute(case, cli)
            ok = ('failure' not in reference and check(reference) and passes(case, reference)
                  and not passes(dict(case, input=altered), reference))
        except Exception as error:  # a crash in the runner is a failed probe
            print(f'  {type(error).__name__}: {error}')
            ok = False
        print(f"{'ok  ' if ok else 'FAIL'} synthetic mutant rejected: {what}")
        if not ok:
            failures.append(f'synthetic mutant accepted: {what}')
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
