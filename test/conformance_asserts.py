"""Reject optimization-sensitive validation in owned conformance Python scripts.

All files are operational by default, including new helper names. The only
possible assertion exemptions are explicit relative paths of actual test files;
there are currently none. Recorder debt must never enter that allowlist.
"""
import argparse
import ast
from pathlib import Path

# Exact relative path -> reason proving the file is an actual assertion-based
# test (pytest/unittest), never a recorder, observer, generator or input program.
TEST_ASSERT_ALLOWLIST = {}
ROLES = {'record.py': 'recorder', 'observe.py': 'observer', 'generate.py': 'generator'}


def check(root):
    problems = []
    # Inspect each directory entry before deciding to descend. rglob('*.py')
    # omits symbolic directories, so a per-Python-file check alone is incomplete.
    pending = [root]
    while pending:
        path = pending.pop()
        relative = path.relative_to(root).as_posix()
        role = ROLES.get(path.name, 'operational helper')
        if path.is_symlink():
            kind = 'symbolic Python file' if path.suffix == '.py' else 'symbolic path'
            problems.append(f'{relative}:1: {role}: {kind} is not an owned source path')
            continue
        if path.is_dir():
            pending.extend(reversed(sorted(path.iterdir())))
            continue
        if path.suffix != '.py':
            continue
        try:
            tree = ast.parse(path.read_text(), filename=relative)
        except (SyntaxError, UnicodeError) as error:
            problems.append(f'{relative}:{getattr(error, "lineno", 1)}: {role}: {error}')
            continue
        if relative in TEST_ASSERT_ALLOWLIST:
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Assert):
                problems.append(f'{relative}:{node.lineno}: {role}: bare assert is disabled by optimized Python; use an explicit exception')
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent / 'conformance')
    args = parser.parse_args()
    if not args.root.is_symlink() and not args.root.is_dir():
        parser.error('conformance source root must be an existing directory')
    problems = check(args.root)
    for problem in problems:
        print(problem)
    if problems:
        return 1
    print('Conformance operational assertion check passed')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
