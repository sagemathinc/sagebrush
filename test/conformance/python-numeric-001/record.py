"""Record mathematical builtin results; execute with CPython 3.14.10."""
import json
import math
import platform
import sys
from pathlib import Path

def run(cases):
    results = []
    for case in cases:
        try:
            value = eval(case['expression'], {'math': math})
            outcome = {'kind': 'value', 'repr': repr(value)}
        except Exception as error:
            outcome = {'kind': 'exception', 'name': type(error).__name__, 'message': str(error)}
        results.append({'id': case['id'], 'outcome': outcome})
    return results

if __name__ == '__main__':
    cases = json.loads(Path(sys.argv[1]).read_text())['cases']
    if '--oracle' in sys.argv:
        if not (platform.python_implementation() == 'CPython'):
            raise AssertionError
        if not (sys.version_info[:3] == (3, 14, 10)):
            raise AssertionError(sys.version)
        output = {
            'schema_version': 1,
            'oracle': {'implementation': platform.python_implementation(),
                       'version': platform.python_version(), 'version_string': sys.version,
                       'system': platform.system(), 'machine': platform.machine()},
            'results': run(cases),
        }
    else:
        output = {'results': run(cases)}
    print(json.dumps(output, ensure_ascii=True, sort_keys=True))
