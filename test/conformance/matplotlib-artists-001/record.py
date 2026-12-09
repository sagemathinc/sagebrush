"""Record twice from pinned real public APIs; validate before replacing any artifact."""
import hashlib
import json
import pathlib
import subprocess
import sys
from contract import batch, require

ARTIFACTS = ['golden.json', 'reference-first.json', 'reference-second.json', 'provenance.json']


def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()


def install(first, second, folder, cases, hashes, generator):
    batch(first, cases, hashes, True); batch(second, cases, hashes, True)
    require(first == second, 'repeated real recordings differ')
    golden = json.dumps(first, sort_keys=True, separators=(',', ':')) + '\n'
    provenance = {'format':1, 'reference':first['runtime'], 'generating_source':generator,
                  'cases_sha256':hashes['cases_sha256'], 'observer_sha256':hashes['observer_sha256'],
                  'repeated_recording_sha256':hashlib.sha256(golden.encode()).hexdigest(),
                  'recordings_identical':True, 'method':'Pinned real public API execution; original metadata before coercion; no reference implementation source read.'}
    contents = [golden, golden, golden, json.dumps(provenance, sort_keys=True, indent=2)+'\n']
    # Everything above (versions, schema, count, hashes, determinism) validates
    # before any saved artifact is touched. No assert can disappear under -O.
    import tempfile
    with tempfile.TemporaryDirectory(prefix='.record-stage-', dir=str(folder)) as tmp:
        stage=pathlib.Path(tmp)
        for name, content in zip(ARTIFACTS, contents): (stage/name).write_text(content)
        for name in ARTIFACTS: json.loads((stage/name).read_text())
        for name in ARTIFACTS: (stage/name).replace(folder/name)
    return provenance


def main():
    folder=pathlib.Path(__file__).resolve().parent
    cases_path=folder/'cases.json'; observer=folder/'observe.py'
    with cases_path.open() as f: cases=json.load(f)['cases']
    hashes={'cases_sha256':sha(cases_path),'observer_sha256':sha(observer)}
    generator={name:sha(folder/name) for name in ['cases.json','observe.py','contract.py','record.py']}
    recordings=[]
    for _ in range(2):
        proc=subprocess.run([sys.executable,str(observer),str(cases_path),'--oracle','--cases-sha',hashes['cases_sha256'],'--observer-sha',hashes['observer_sha256']],text=True,capture_output=True,timeout=120)
        require(proc.returncode == 0, 'reference execution rejected: '+proc.stderr)
        require(not proc.stderr, 'unexpected reference stderr')
        recordings.append(json.loads(proc.stdout))
    print(json.dumps(install(recordings[0],recordings[1],folder,cases,hashes,generator),sort_keys=True,indent=2))


if __name__ == '__main__':
    try: main()
    except Exception as e:
        sys.stderr.write(type(e).__name__+': '+str(e)+'\n');sys.exit(1)
