#!/usr/bin/env python3
"""Fetch the Python Tutorial and capture its examples with CPython 3.14.10."""

import argparse
import html
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

from run import execute

BASE = 'https://docs.python.org/3.14/tutorial/'
HERE = Path(__file__).resolve().parent
PAGES = re.compile(r'class="toctree-l1"><a class="reference internal" href="([^"#]+\.html)"')
BLOCK = re.compile(r'<section id="([^"]+)">|</section>|'
                   r'(?:<div class="highlight-([^ ]+) notranslate"><div class="highlight">)?'
                   r'<pre[^>]*>(.*?)</pre>', re.S)
PROMPT = re.compile(r'^(?:>>> |C> )(.*)$', re.M)

# Standalone examples whose context is supplied by the surrounding tutorial.
SETUP = {
    '03.018': ['03.017:0'],
    **{f'03.{i:03}': ['03.019:0'] for i in (20, 21, 22, 23, 25, 26, 27, 28)},
    '03.031': ['03.030:0'], '03.032': ['03.030:0'],
    '03.034': ['03.033'], '03.036': ['03.035'],
    '04.019': ['04.018', 'var = 2'],
    '04.017': ['point = (2, 3)'], '04.020': ['points = []'],
    '04.021': ['04.020:definition', 'point = Point(2, 2)'],
    '04.025': ['04.024:0'], '04.026': ['04.024:0'],
    '04.034': ['04.033'], '04.035': ['04.033'], '04.038': ['04.037'],
    **{f'04.{i:03}': ['04.041'] for i in (42, 43, 44, 45)},
    '04.047': ['04.046'],
    **{f'05.{i:03}': ['05.011'] for i in (12, 13, 14, 15)},
    '05.017': ['05.016:0'], '05.020': ['05.018:0'],
    '06.003': ['06.002'], '06.004': ['06.002'],
    '06.016': ['import sys'], '06.020': ['06.019', "input, output = 'in', 'out'"],
    '06.022': ['06.021', "input, output = 'in', 'out'"],
    '06.024': ['06.023', "input, output = 'in', 'out'"],
    '07.021': ['07.020'],
    **{f'07.{i:03}': ["f = open('workfile', encoding='utf-8')"] for i in (22, 23, 24)},
    **{f'07.{i:03}': ["f = open('workfile', 'w', encoding='utf-8')"] for i in (25, 26)},
    '07.029': ['07.028:0', '07.028:1', "f = open('workfile', 'w', encoding='utf-8')"],
    '07.030': ['import json', "f = open('workfile', encoding='utf-8')"],
    '08.008': ['import sys'], '08.014': ['exc = ValueError("example")'],
    '08.024': ['from types import SimpleNamespace',
               'tests = [SimpleNamespace(run=lambda: 1 / 0), SimpleNamespace(run=lambda: int("bad"))]'],
    '09.005': ['09.004'], '09.006': ['09.004'],
    '09.007': ['09.004', '09.006', 'MyClass.__init__ = __init__'],
    '09.009': ['09.004', '09.005'], '09.010': ['09.004', '09.005'],
    '09.023': ['09.022'], '09.027': ['09.026'], '09.029': ['09.028'],
    '09.030': ["page = ['a test', 'another test']",
               'from types import SimpleNamespace',
               "graduates = [SimpleNamespace(gpa=4, name='A')]"],
    '10.008': ['import sys'], '10.019': ['10.018:definition'],
    '11.006': ['from string import Template'], '11.007': ['from string import Template'],
    '11.019': ['from decimal import *'], '11.020': ['from decimal import *'],
    **{f'15.{i:03}': ['import math'] for i in (7, 10, 11)},
    **{f'15.{i:03}': ['15.012:0'] for i in (13, 14, 15)},
    '15.017': ['import math', 'from fractions import Fraction'],
    '15.022': ['15.021:0'],
}

STDIN = {'04.001': '42\n', '04.023': 'blue\n', '08.003': 'bad\n42\n',
         '11.007': 'Ashley_%n%f\n'}
ARGS = {'06.011': ['50'], '08.008': ['myfile.txt', 'missing.txt'],
        '10.005': ['one', 'two', 'three'], '10.007': ['-l', '2', 'demo.py']}
OUTPUT_OF = {'04.031': '04.030', '04.039': '04.038', '09.002': '09.001',
             '10.006': '10.005', '11.011': '11.010'}
SKIPS = {
    '02.001': 'Interpreter invocation varies with the installation.',
    '02.002': 'Interpreter startup banner varies with the operating system and build.',
    '02.004': 'Encoding declaration template with a placeholder codec.',
    '03.024': 'String-index diagram.',
    '04.012': 'Infinite loop intended to be interrupted manually.',
    '04.016': 'An isolated match arm.', '04.022': 'An isolated match arm.',
    '04.040': 'Parameter-kind diagram.', '04.049': 'Signature template without a body.',
    '06.009': 'Shell command template with a placeholder argument.',
    '06.018': 'Package layout diagram.',
    '07.014': 'The displayed namespace includes runtime-specific built-ins and metadata.',
    '08.004': 'An isolated except clause.',
    '09.003': 'Class template with placeholder statements.',
    '09.011': 'Infinite loop intended to be interrupted manually.',
    '09.018': 'Class template with placeholder statements.',
    '09.019': 'Class template without a body.',
    '09.020': 'Class template with placeholder statements.',
    '10.002': 'Help text and OS module members vary by interpreter and platform.',
    '10.014': 'Requires live HTTPS and a configured SMTP server.',
    '10.015': 'Uses the current date in its display and date arithmetic.',
    '11.004': 'Requires a Windows locale.',
    '11.015': 'Illustrative algorithm fragment with unspecified graph and visit implementation.',
    '12.002': 'Requires the Windows command shell.',
    '12.003': 'Changes shell state through activation.',
    '12.004': 'Shows a shell activation and install-dependent search paths.',
    '12.005': 'Changes shell state through deactivation.',
    **{f'12.{i:03}': 'Requires a separate pip environment and external package artifacts.'
       for i in range(6, 13)},
    '15.004': 'Truncated binary fraction written with an ellipsis.',
    '15.018': 'Approximation notation in a mathematical derivation.',
    '15.019': 'Approximation notation in a mathematical derivation.',
    '16.002': 'Changes executable permissions through the operating-system shell.',
}

POLICIES = {
    '04.025': 'address', '05.021': 'set', '05.022': 'set',
    '06.013': 'prompts',
    '09.025': 'address', '09.027': 'address', '10.001': 'cwd',
    '10.004': 'glob', '10.012': 'random', '10.017': 'timing',
    '10.019': 'timing', '11.001': 'reprlib-set', '11.009': 'thread-order',
    '11.012': 'gc-count', '16.004': 'site-path',
}

VARIATION = {
    'address': 'Object addresses vary by process.',
    'cwd': 'The working directory varies by process.',
    'gc-count': 'The number of objects collected varies with garbage collection.',
    'glob': 'File traversal order varies with the filesystem.',
    'random': 'The generator starts with an unpredictable seed.',
    'reprlib-set': 'Set iteration order is unspecified.',
    'set': 'Set iteration order is unspecified.',
    'site-path': 'The home directory varies by installation.',
    'thread-order': 'Thread scheduling can change the order of the first two lines.',
    'timing': 'Elapsed time varies with machine load and hardware.',
}

# Use relative names for the tutorial's illustrative absolute paths.
REPLACEMENTS = {'06.014': {"'/ufs/guido/lib/python'": "'extra_modules'"},
                '10.001': {"'/server/accesslogs'": "'accesslogs'"},
                '10.003': {"'/build/executables'": "'executables'"}}
FIBO_IDS = {'06.002', '06.003', '06.004', '06.005', '06.006', '06.007', '06.008',
            '06.010', '06.011', '06.012', '06.015', '06.016'}
PACKAGE_IDS = {f'06.{i:03}' for i in range(19, 29)}


def fetch(page, cache):
    if cache:
        text = (cache / page).read_text(encoding='utf-8')
    else:
        with urlopen(BASE + page, timeout=30) as response:
            text = response.read().decode('utf-8')
    if 'Python 3.14.10 documentation</title>' not in text:
        raise ValueError(f'{page} is not from the Python 3.14.10 tutorial')
    return text


def commands(block):
    """Keep prompted input only, including nonstandard prompts and blank continuations."""
    result = []
    current = None
    for line in block.splitlines():
        if line.startswith(('>>> ', 'C> ')):
            if current is not None:
                result.append('\n'.join(current))
            current = [line.split(' ', 1)[1]]
        elif line in ('>>>', 'C>'):
            if current is not None:
                result.append('\n'.join(current))
                current = None
        elif current is not None and (line.startswith('... ') or line == '...'):
            current.append(line[4:])
    if current is not None:
        result.append('\n'.join(current))
    return result


def extract(page, chapter, document):
    sections = []
    rows = []
    for match in BLOCK.finditer(document):
        section, language, markup = match.groups()
        if section:
            sections.append(section)
        elif markup is None:
            sections.pop()
        else:
            key = f'{chapter:02}.{len(rows) + 1:03}'
            url = BASE + page + '#' + sections[-1]
            source = html.unescape(re.sub(r'<[^>]+>', '', markup)).rstrip('\n')
            for old, new in REPLACEMENTS.get(key, {}).items():
                source = source.replace(old, new)
            row = {'id': key, 'source': url, 'language': language or 'literal',
                   'mode': 'script', 'input': source, 'reference': None}
            first = PROMPT.search(source)
            if first:
                row.update(mode='repl', input=commands(source))
                if key.startswith('09.') and first.start():
                    row['setup'] = source[:first.start()].rstrip()
            if key in OUTPUT_OF:
                row.update(mode='display', input=None, output_of=OUTPUT_OF[key])
            if language in ('console', 'shell-session') or key in {'06.009', '12.001', '12.002', '12.003', '12.005'}:
                shell = re.findall(r'^(?:\(tutorial-env\) )?\$ (.*)$', source, re.M)
                row.update(mode='shell', input='\n'.join(shell) if shell else source)
                if key == '12.004':
                    row['input'] += '\n' + '\n'.join(commands(source))
            if key in SKIPS:
                row['skip'] = SKIPS[key]
            rows.append(row)
    return rows


def configure(rows):
    by_id = {row['id']: row for row in rows}

    def snippet(spec):
        key, _, index = spec.partition(':')
        if key not in by_id:
            return spec
        source = by_id[key]['input']
        if index == 'definition':
            delimiter = '\n\nmatch ' if key == '04.020' else '\nimport doctest'
            return source.split(delimiter, 1)[0]
        if isinstance(source, str):
            return source
        return source[int(index)] if index else '\n'.join(source)

    for row in rows:
        key = row['id']
        setup = [snippet(spec) for spec in SETUP.get(key, ())]
        if 'setup' in row:
            setup.append(row['setup'])
        if setup:
            row['setup'] = '\n\n'.join(setup)
        if key in STDIN:
            row['stdin'] = STDIN[key]
            if row['mode'] == 'repl':
                row['mode'] = 'repl-stdin'
        if key in ARGS:
            row['args'] = ARGS[key]
        if key in POLICIES:
            row['compare'] = POLICIES[key]
            if POLICIES[key] in VARIATION:
                row['variation'] = VARIATION[POLICIES[key]]
        if key in REPLACEMENTS:
            row['adaptation'] = 'Illustrative absolute path replaced with a relative name.'
        if key in FIBO_IDS:
            row['files'] = {'fibo.py': by_id['06.001']['input'] + '\n'}
        if key == '06.010':
            row.update(filename='fibo.py')
            row['setup'] = row.pop('files')['fibo.py']
            row['args'] = ['50']
        if key == '06.011':
            row['files']['fibo.py'] += '\n' + by_id['06.010']['input'] + '\n'
            row.update(mode='invoke', filename='fibo.py')
        if key == '12.001':
            row.update(mode='invoke', module='venv', args=['tutorial-env'], written_scope='top-level')
        if key in PACKAGE_IDS and key not in {'06.025', '06.026'}:
            row['files'] = {
                'sound/__init__.py': '', 'sound/formats/__init__.py': '',
                'sound/effects/__init__.py': "__all__ = ['echo', 'surround', 'reverse']\n",
                'sound/effects/echo.py': 'def echofilter(input, output, delay, atten):\n'
                                         '    print(input, output, delay, atten)\n',
                'sound/effects/surround.py': '', 'sound/effects/reverse.py': '',
                'sound/filters/__init__.py': '', 'sound/filters/equalizer.py': '',
            }
        if key == '06.028':
            row.update(mode='invoke', module='sound.effects.surround')
            row['files']['sound/effects/surround.py'] = row['input'] + '\n'
        if key == '07.020' or key == '07.021':
            row['files'] = {'workfile': 'Example text.\n'}
        if key == '07.022':
            row['files'] = {'workfile': 'This is the entire file.\n'}
        if key in {'07.023', '07.024'}:
            row['files'] = {'workfile': 'This is the first line of the file.\nSecond line of the file\n'}
        if key == '07.027':
            row['files'] = {'workfile': ''}
        if key == '07.030':
            row['files'] = {'workfile': '[1, "simple", "list"]\n'}
        if key in {'08.007', '08.008', '08.020', '08.021', '09.024'}:
            row['files'] = {'myfile.txt': '42\nsecond line\n'}
        if key == '10.001':
            row['files'] = {'accesslogs/': ''}
        if key == '10.003':
            row['files'] = {'data.db': 'example\n', 'executables/tool': 'example\n'}
        if key == '10.004':
            row['files'] = {'one.py': '', 'two.py': '', 'ignore.txt': ''}
        if key == '10.005':
            row['filename'] = 'demo.py'
        if key == '11.008':
            row['zip_fixture'] = True
        if key == '11.009':
            row['files'] = {'mydata.txt': 'Example text.\n'}
        if key == '16.003':
            row['files'] = {'startup.py': "print('tutorial startup')\n"}
            row['env'] = {'PYTHONSTARTUP': 'startup.py'}
        if key in {'04.035', '05.035'}:
            row.update(mode='repl', input=row['input'].splitlines())
        if key in {'15.001', '15.002', '15.003', '15.023', '15.024'}:
            row.update(mode='repl', input=[row['input']])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--html-dir', type=Path, help='use a saved copy of the tutorial HTML')
    parser.add_argument('--jobs', type=int, choices=range(1, 5), default=2)
    args = parser.parse_args()
    if sys.implementation.name != 'cpython' or sys.version_info[:3] != (3, 14, 10):
        parser.error('capture requires CPython 3.14.10')
    pages = PAGES.findall(fetch('index.html', args.html_dir))
    if len(pages) != 16 or len(set(pages)) != len(pages):
        raise SystemExit(f'expected 16 tutorial pages, got {pages}')
    chapters = [extract(page, i, fetch(page, args.html_dir)) for i, page in enumerate(pages, 1)]
    rows = [row for chapter in chapters for row in chapter]
    configure(rows)

    def capture(row):
        if 'skip' in row or row['mode'] == 'display':
            return
        result = execute(row, [sys.executable])
        if result.get('failure'):
            raise RuntimeError(f"{row['id']}: {result}")
        row['reference'] = result

    with ThreadPoolExecutor(args.jobs) as executor:
        list(executor.map(capture, rows))
    for chapter, (page, cases) in enumerate(zip(pages, chapters), 1):
        payload = {'chapter': chapter, 'source': BASE + page, 'oracle': 'CPython 3.14.10', 'cases': cases}
        (HERE / f'{chapter:02}.json').write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n',
                                                encoding='utf-8')
    print(f"{len(rows)} blocks, {sum(row['reference'] is not None for row in rows)} oracle runs")


if __name__ == '__main__':
    main()
