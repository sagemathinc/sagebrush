"""Structured public artist observations. No reference implementation introspection."""
import json
import sys
import warnings

# Install before importing/configuring reference packages: never open source lines.
def source_free_warning(message, category, filename, lineno, file=None, line=None):
    return category.__name__ + ': ' + str(message) + '\n'
warnings.formatwarning = source_free_warning


def typ(value):
    return {'module': type(value).__module__, 'name': getattr(type(value), '__qualname__', type(value).__name__)}


def encode(value):
    # Original envelopes precede every coercion/iteration.
    original = typ(value)
    if isinstance(value, np.ndarray):
        out = {'kind': 'ndarray', 'type': original, 'dtype': str(value.dtype),
               'shape': encode(value.shape), 'ndim': encode(value.ndim)}
        out['items'] = encode(value[()]) if value.ndim == 0 else [encode(x) for x in value]
        return out
    if isinstance(value, np.generic):
        out = {'kind': 'numpy-scalar', 'type': original, 'dtype': str(value.dtype),
               'shape': encode(value.shape), 'ndim': encode(value.ndim)}
        kind = value.dtype.kind
        if kind in 'iu': plain = int(value)
        elif kind == 'f' and value.dtype.itemsize <= 8: plain = float(value)
        elif kind == 'b': plain = bool(value)
        else: raise TypeError('unsupported observed scalar dtype ' + str(value.dtype))
        out['value'] = encode(plain)
        return out
    if isinstance(value, (tuple, list)):
        return {'kind': type(value).__name__, 'type': original, 'items': [encode(x) for x in value]}
    if value is None: return {'kind': 'none', 'type': original}
    if isinstance(value, bool): return {'kind': 'bool', 'type': original, 'value': value}
    if isinstance(value, str): return {'kind': 'str', 'type': original, 'value': value}
    if isinstance(value, int): return {'kind': 'int', 'type': original, 'value': str(value)}
    if isinstance(value, float):
        import math
        import struct
        return {'kind': 'float64', 'type': original, 'bits': 'nan' if math.isnan(value) else struct.pack('>d', value).hex()}
    raise TypeError('unencodable public value type ' + type(value).__name__)


def error(e, phase):
    return {'type': typ(e), 'message': str(e), 'phase': phase}


def capture(getter, phase, encoder=encode):
    try: value = getter()
    except Exception as e: return {'status': 'error', 'error': error(e, phase)}
    # An encoder failure is infrastructure failure, never a capability KNOWN.
    return {'status': 'ok', 'value': encoder(value)}


def collection(value):
    return {'kind': 'collection-summary', 'type': typ(value), 'length': encode(len(value))}


def axes(ax, phase):
    return {name: capture(lambda name=name: getattr(ax, name)(), phase)
            for name in ['get_xlim', 'get_ylim', 'get_autoscalex_on', 'get_autoscaley_on']}


def counts(ax, phase):
    return {name: capture(lambda name=name: getattr(ax, name), phase, collection)
            for name in ['patches', 'tables']}


def cell_snapshot(cell, phase):
    fields = {}
    for name in ['get_xy', 'get_width', 'get_height', 'get_facecolor', 'get_edgecolor', 'get_linewidth']:
        fields[name] = capture(lambda name=name: getattr(cell, name)(), phase)
    fields['visible_edges'] = capture(lambda: cell.visible_edges, phase)
    fields['path_type'] = capture(lambda: cell.get_path(), phase, lambda x: {'kind': 'class', 'type': typ(x)})
    fields['vertices'] = capture(lambda: cell.get_path().vertices, phase)
    fields['codes'] = capture(lambda: cell.get_path().codes, phase)
    fields['text_type'] = capture(lambda: cell.get_text(), phase, lambda x: {'kind': 'class', 'type': typ(x)})
    for name in ['get_text', 'get_horizontalalignment', 'get_verticalalignment', 'get_visible']:
        fields['text.' + name] = capture(lambda name=name: getattr(cell.get_text(), name)(), phase)
    return {'kind': 'cell', 'type': typ(cell), 'fields': fields}


def cell_map(value, phase):
    original = typ(value)
    keys = list(value.keys())
    if all(isinstance(k, tuple) and len(k) == 2 and all(isinstance(n, int) for n in k) for k in keys):
        keys = sorted(keys)
    return {'kind': 'cell-map', 'type': original, 'length': encode(len(value)),
            'entries': [{'key': encode(k), 'cell': cell_snapshot(value[k], phase)} for k in keys]}


def artist_snapshot(artist, family, phase, mutant, ax):
    fields = {}
    for name in ['get_label', 'get_visible', 'get_zorder']:
        fields[name] = capture(lambda name=name: getattr(artist, name)(), phase)
    fields['registered_identity'] = capture(lambda: any(artist is item for item in getattr(ax, 'patches' if family == 'arrow' else 'tables')), phase)
    if family == 'arrow':
        for name in ['get_closed', 'get_fill', 'get_facecolor', 'get_edgecolor', 'get_linewidth', 'get_alpha']:
            fields[name] = capture(lambda name=name: getattr(artist, name)(), phase)
        def path():
            if mutant in ['getter-refusal', 'limits-and-getter']:
                raise NotImplementedError('control: path getter refused')
            return artist.get_path()
        fields['path_type'] = capture(path, phase, lambda x: {'kind': 'class', 'type': typ(x)})
        fields['vertices'] = capture(lambda: path().vertices, phase)
        fields['codes'] = capture(lambda: path().codes, phase)
        fields['transform_type'] = capture(lambda: artist.get_transform(), phase, lambda x: {'kind': 'class', 'type': typ(x)})
        # Public transform composition cancels display coordinates: no pixels or font metrics.
        fields['data_vertices'] = capture(lambda: (artist.get_transform() - ax.transData).transform(path().vertices), phase)
    else:
        fields['cells'] = capture(lambda: artist.get_celld(), phase, lambda x: cell_map(x, phase))
    return {'status': 'ok', 'type': typ(artist), 'fields': fields}


def observe(case, mutant=None):
    matplotlib.rcdefaults()
    plt.close('all')
    scope = {'plt': plt, 'np': np}
    # Setup is infrastructure, not a function capability exemption.
    exec(case['prepare'], scope)
    ax, fig = scope['ax'], scope['fig']
    row = {'id': case['id'], 'axes_before': axes(ax, 'before'), 'warnings': []}
    phase = 'operation'
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            operation = case['operation']
            if mutant == 'missing-head' and case['id'] == 'MA001-A01': operation = operation.replace('head_width=0.4', 'head_width=0').replace('head_length=0.5', 'head_length=0')
            if mutant == 'ignore-width' and case['id'] == 'MA001-A05': operation = operation.replace('width=0.25,', 'width=0.1,')
            if mutant == 'reverse-direction' and case['id'] == 'MA001-A03': operation = operation.replace('-2, 1, width=', '2, -1, width=')
            if mutant == 'wrong-text' and case['id'] == 'MA001-T01': operation = operation.replace("'A'", "'lost'")
            if mutant == 'wrong-bbox' and case['id'] == 'MA001-T01': operation = operation.replace('0.8, 0.5', '0.4, 0.5')
            if mutant == 'wrong-alignment' and case['id'] == 'MA001-T05': operation = operation.replace("cellLoc='left'", "cellLoc='right'")
            if mutant == 'wrong-current-axes' and case['id'] == 'MA001-A18': operation = operation.replace('plt.arrow(', 'other_ax.arrow(')
            exec(operation, scope)
            if mutant in ['copy-arrow-return', 'copy-table-return'] and case['id'] == ('MA001-A01' if mutant == 'copy-arrow-return' else 'MA001-T01'):
                import copy
                scope['artist'] = copy.copy(scope['artist'])
        except Exception as e: row['operation'] = {'status': 'error', 'error': error(e, phase)}
        else: row['operation'] = {'status': 'ok', 'type': typ(scope['artist'])}
        row['warnings'].extend([{'type': {'module': w.category.__module__, 'name': w.category.__name__}, 'message': str(w.message), 'phase': 'operation'} for w in caught])
        caught.clear()
        phase = 'mutation'
        if 'artist' in scope:
            try:
                exec(case['after'], scope)
                if mutant == 'translated-arrow' and case['id'] == 'MA001-A01':
                    from matplotlib.transforms import Affine2D
                    scope['artist'].set_transform(Affine2D().translate(1, 0) + scope['artist'].get_transform())
                if mutant == 'hidden-cell-text' and case['id'] == 'MA001-T01': scope['artist'].get_celld()[(0, 0)].get_text().set_visible(False)
                if mutant == 'drop-cell' and case['id'] == 'MA001-T01': scope['artist'].get_celld().pop((0, 0))
                if mutant == 'wrong-key' and case['id'] == 'MA001-T01':
                    cells = scope['artist'].get_celld(); cells[(9, 9)] = cells.pop((0, 0))
            except Exception as e: row['mutation'] = {'status': 'error', 'error': error(e, phase)}
            else: row['mutation'] = {'status': 'ok'}
        else: row['mutation'] = {'status': 'not-applicable'}
        if mutant in ['wrong-limits', 'limits-and-getter'] and case['id'] == 'MA001-A01': ax.set_xlim(-9, 9)
        row['warnings'].extend([{'type': {'module': w.category.__module__, 'name': w.category.__name__}, 'message': str(w.message), 'phase': 'mutation'} for w in caught])
        caught.clear()
        row['axes_after'] = axes(ax, 'after')
        row['axes_counts'] = counts(ax, 'after')
        row['other_axes_counts'] = counts(scope['other_ax'], 'after') if 'other_ax' in scope else {'status': 'not-applicable'}
        row['warnings'].extend([{'type': {'module': w.category.__module__, 'name': w.category.__name__}, 'message': str(w.message), 'phase': 'axes-after'} for w in caught])
        caught.clear()
        phase = 'artist'
        row['artist'] = artist_snapshot(scope['artist'], case['family'], phase, mutant, ax) if 'artist' in scope else {'status': 'not-applicable'}
        row['warnings'].extend([{'type': {'module': w.category.__module__, 'name': w.category.__name__}, 'message': str(w.message), 'phase': 'artist'} for w in caught])
        caught.clear()
        phase = 'layout'
        if case['artist_phase'] == 'layout':
            # Independent of operation/getter failure: draw and axes still observed.
            try: fig.canvas.draw()
            except Exception as e: row['layout'] = {'status': 'error', 'error': error(e, phase)}
            else: row['layout'] = {'status': 'ok'}
            row['axes_after_layout'] = axes(ax, 'after-layout')
            row['artist_after_layout'] = artist_snapshot(scope['artist'], case['family'], phase, mutant, ax) if 'artist' in scope else {'status': 'not-applicable'}
        else:
            row['layout'] = {'status': 'not-applicable'}
            row['axes_after_layout'] = {'status': 'not-applicable'}
            row['artist_after_layout'] = {'status': 'not-applicable'}
        row['warnings'].extend([{'type': {'module': w.category.__module__, 'name': w.category.__name__}, 'message': str(w.message), 'phase': 'layout'} for w in caught])
    plt.close(fig)
    if mutant == 'erase-metadata' and case['id'] == 'MA001-A01': del row['axes_after']['get_xlim']['value']['type']
    return row


def main():
    global matplotlib, plt, np
    import hashlib
    import platform
    if len(sys.argv) < 2: raise ValueError('cases path required')
    cases_path = sys.argv[1]
    oracle = '--oracle' in sys.argv
    def option(name):
        if name not in sys.argv: return None
        index = sys.argv.index(name)
        if index + 1 >= len(sys.argv): raise ValueError('option value required')
        return sys.argv[index + 1]
    cases_sha = option('--cases-sha')
    observer_sha = option('--observer-sha')
    mutant = option('--mutant')
    def digest(path):
        with open(path, 'rb') as f: return hashlib.sha256(f.read()).hexdigest()
    if cases_sha and digest(cases_path) != cases_sha: raise ValueError('cases integrity mismatch')
    if observer_sha and digest(__file__) != observer_sha: raise ValueError('observer integrity mismatch')
    with open(cases_path) as f: cases = json.load(f)['cases']
    ids = ['MA001-A%02d' % i for i in range(1, 19)] + ['MA001-T%02d' % i for i in range(1, 16)]
    if [c['id'] for c in cases] != ids: raise ValueError('case inventory mismatch')
    import matplotlib
    import numpy as np
    if oracle:
        if platform.python_version() != '3.14.10': raise ValueError('Python pin mismatch')
        if matplotlib.__version__ != '3.11.1': raise ValueError('Matplotlib pin mismatch')
        if np.__version__ != '2.5.1': raise ValueError('NumPy pin mismatch')
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    rows = [observe(c, mutant) for c in cases]
    print(json.dumps({'format': 1, 'source': {'cases_sha256': digest(cases_path), 'observer_sha256': digest(__file__)},
                      'runtime': {'python': platform.python_version(), 'matplotlib': matplotlib.__version__, 'numpy': np.__version__, 'backend': matplotlib.get_backend()},
                      'cases': rows}, sort_keys=True, indent=2))


if __name__ == '__main__':
    try: main()
    except Exception as e:
        sys.stderr.write(json.dumps({'type': typ(e), 'message': str(e)}) + '\n')
        sys.exit(1)
