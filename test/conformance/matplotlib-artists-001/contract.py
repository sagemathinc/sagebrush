"""Fail-closed operational validation; safe under optimized Python."""
import re
IDS = ['MA001-A%02d' % i for i in range(1, 19)] + ['MA001-T%02d' % i for i in range(1, 16)]
AXES = ['get_xlim', 'get_ylim', 'get_autoscalex_on', 'get_autoscaley_on']
ROW = ['id', 'operation', 'mutation', 'axes_before', 'axes_after', 'axes_counts', 'other_axes_counts', 'artist', 'layout', 'axes_after_layout', 'artist_after_layout', 'warnings']


def require(condition, message):
    if not condition: raise ValueError(message)


def keys(value, expected):
    require(isinstance(value, dict) and set(value) == set(expected), 'missing/extra schema fields')


def original(value):
    keys(value, ['module', 'name'])
    require(all(isinstance(value[k], str) and value[k] for k in value), 'invalid original type')


def exception(value):
    keys(value, ['type', 'message', 'phase']); original(value['type'])
    require(isinstance(value['message'], str) and isinstance(value['phase'], str), 'invalid exception')


def encoded(v):
    require(isinstance(v, dict), 'missing encoded value')
    original(v.get('type'))
    kind = v.get('kind')
    if kind in ['class', 'none']: keys(v, ['kind', 'type'])
    elif kind in ['str', 'bool', 'int']:
        keys(v, ['kind', 'type', 'value'])
        require(isinstance(v['value'], bool) if kind == 'bool' else isinstance(v['value'], str), 'wrong encoded scalar')
        if kind == 'int': require(re.fullmatch(r'-?[0-9]+', v['value']) is not None, 'bad integer encoding')
    elif kind == 'float64':
        keys(v, ['kind', 'type', 'bits']); require(isinstance(v['bits'], str) and re.fullmatch(r'nan|[0-9a-f]{16}', v['bits']) is not None, 'bad float encoding')
    elif kind in ['list', 'tuple']:
        keys(v, ['kind', 'type', 'items']); require(isinstance(v['items'], list), 'bad sequence')
        for x in v['items']: encoded(x)
    elif kind in ['ndarray', 'numpy-scalar']:
        keys(v, ['kind', 'type', 'dtype', 'shape', 'ndim', 'items' if kind == 'ndarray' else 'value'])
        require(isinstance(v['dtype'], str) and bool(v['dtype']), 'bad dtype')
        encoded(v['shape']); encoded(v['ndim'])
        require(v['shape']['kind'] == 'tuple' and v['ndim']['kind'] == 'int', 'missing original shape/ndim')
        require(str(len(v['shape']['items'])) == v['ndim']['value'], 'shape/ndim mismatch')
        if kind == 'numpy-scalar':
            require(v['ndim']['value'] == '0', 'scalar dimensionality'); encoded(v['value'])
        elif isinstance(v['items'], list):
            for x in v['items']: encoded(x)
        else: encoded(v['items'])
    elif kind == 'collection-summary': keys(v, ['kind', 'type', 'length']); encoded(v['length'])
    elif kind == 'cell':
        keys(v, ['kind', 'type', 'fields']); validate_fields(v['fields'], CELL_FIELDS)
    elif kind == 'cell-map':
        keys(v, ['kind', 'type', 'length', 'entries']); encoded(v['length'])
        require(isinstance(v['entries'], list) and v['length']['value'] == str(len(v['entries'])), 'cell count mismatch')
        seen=[]
        for pair in v['entries']:
            keys(pair, ['key', 'cell']); encoded(pair['key']); encoded(pair['cell'])
            require(pair['key'] not in seen, 'duplicate cell key'); seen.append(pair['key'])
    else: raise ValueError('unknown encoded kind')


def channel(v):
    require(isinstance(v, dict), 'missing channel')
    if v.get('status') == 'ok': keys(v, ['status', 'value']); encoded(v['value'])
    elif v.get('status') == 'error': keys(v, ['status', 'error']); exception(v['error'])
    else: raise ValueError('invalid getter status')


def validate_fields(v, names):
    keys(v, names)
    for x in v.values(): channel(x)


CELL_FIELDS = ['get_xy', 'get_width', 'get_height', 'get_facecolor', 'get_edgecolor', 'get_linewidth', 'visible_edges', 'path_type', 'vertices', 'codes', 'text_type', 'text.get_text', 'text.get_horizontalalignment', 'text.get_verticalalignment', 'text.get_visible']
ARROW_FIELDS = ['get_label', 'get_visible', 'get_zorder', 'get_closed', 'get_fill', 'get_facecolor', 'get_edgecolor', 'get_linewidth', 'get_alpha', 'path_type', 'vertices', 'codes', 'registered_identity', 'transform_type', 'data_vertices']
TABLE_FIELDS = ['get_label', 'get_visible', 'get_zorder', 'cells', 'registered_identity']


def simple(v, operation=False):
    require(isinstance(v, dict), 'missing phase result')
    if v.get('status') == 'error': keys(v, ['status', 'error']); exception(v['error'])
    elif v.get('status') == 'ok' and operation: keys(v, ['status', 'type']); original(v['type'])
    elif v.get('status') in ['ok', 'not-applicable']: keys(v, ['status'])
    else: raise ValueError('invalid phase status')


def artist(v, family):
    if v.get('status') == 'not-applicable': keys(v, ['status']); return
    keys(v, ['status', 'type', 'fields']); require(v['status'] == 'ok', 'invalid artist status'); original(v['type'])
    validate_fields(v['fields'], ARROW_FIELDS if family == 'arrow' else TABLE_FIELDS)


def row(v, case):
    keys(v, ROW); require(v['id'] == case['id'], 'row ID mismatch')
    simple(v['operation'], True); simple(v['mutation']); simple(v['layout'])
    validate_fields(v['axes_before'], AXES); validate_fields(v['axes_after'], AXES)
    validate_fields(v['axes_counts'], ['patches', 'tables']); artist(v['artist'], case['family'])
    if case['id'] == 'MA001-A18': validate_fields(v['other_axes_counts'], ['patches', 'tables'])
    else:
        keys(v['other_axes_counts'], ['status']); require(v['other_axes_counts']['status'] == 'not-applicable', 'unexpected other axes')
    if v['operation']['status'] == 'ok':
        require(v['artist']['status'] == 'ok', 'successful operation requires artist')
        require(v['operation']['type'] == v['artist']['type'], 'returned artist type differs from operation type')
        require(v['mutation']['status'] in ['ok', 'error'], 'successful operation requires attempted mutation')
        if case['artist_phase'] == 'layout': require(v['artist_after_layout']['status'] == 'ok', 'successful operation requires post-layout artist')
    if v['artist']['status'] == 'not-applicable': require(v['mutation']['status'] == 'not-applicable', 'mutation without artist')
    else: require(v['mutation']['status'] in ['ok','error'], 'artist requires attempted mutation')
    if case['artist_phase'] == 'layout':
        require(v['layout']['status'] in ['ok', 'error'], 'layout case requires attempted draw')
        require(v['artist_after_layout']['status'] == v['artist']['status'], 'layout must retain artist applicability')
    else:
        require(v['layout']['status'] == 'not-applicable', 'construction case must not draw')
        require(v['artist_after_layout']['status'] == 'not-applicable', 'construction case has no post-layout artist')
    if case['artist_phase'] == 'layout': validate_fields(v['axes_after_layout'], AXES); artist(v['artist_after_layout'], case['family'])
    else: keys(v['axes_after_layout'], ['status']); require(v['axes_after_layout']['status'] == 'not-applicable', 'unexpected layout axes'); artist(v['artist_after_layout'], case['family'])
    require(isinstance(v['warnings'], list), 'missing warnings')
    for w in v['warnings']:
        keys(w, ['type', 'message', 'phase']); original(w['type']); require(isinstance(w['message'], str) and isinstance(w['phase'], str), 'bad warning')


def batch(v, cases, hashes, reference):
    keys(v, ['format', 'source', 'runtime', 'cases']); require(v['format'] == 1, 'bad format')
    keys(v['source'], ['cases_sha256', 'observer_sha256'])
    require(v['source'] == hashes, 'source integrity mismatch')
    keys(v['runtime'], ['python', 'matplotlib', 'numpy', 'backend'])
    if reference:
        require(v['runtime'] == {'python':'3.14.10', 'matplotlib':'3.11.1', 'numpy':'2.5.1', 'backend':'Agg'}, 'reference version/backend mismatch')
    require([c['id'] for c in cases] == IDS, 'input inventory mismatch')
    require(isinstance(v['cases'], list) and [r.get('id') for r in v['cases']] == IDS, 'output inventory mismatch')
    for got, case in zip(v['cases'], cases): row(got, case)


def main():
    import hashlib
    import json
    import pathlib
    import sys
    folder=pathlib.Path(__file__).resolve().parent
    with (folder/'cases.json').open() as f: cases=json.load(f)['cases']
    hashes={'cases_sha256':hashlib.sha256((folder/'cases.json').read_bytes()).hexdigest(),
            'observer_sha256':hashlib.sha256((folder/'observe.py').read_bytes()).hexdigest()}
    document=json.load(sys.stdin)
    batch(document,cases,hashes,'--reference' in sys.argv)
    print('validated')


if __name__=='__main__':
    import sys
    try:main()
    except Exception as e:
        sys.stderr.write(type(e).__name__+': '+str(e)+'\n');sys.exit(1)
