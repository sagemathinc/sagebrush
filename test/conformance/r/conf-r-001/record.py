#!/usr/bin/env python3
"""Record public R observations; run explicitly, never in CI. No reference source inspection."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

PRELUDE = r'''local({
  options(width=80, digits=7, scipen=0, OutDec=".")
  q <- function(s) encodeString(as.character(s), quote='"')
  maps <- readLines("/proc/self/maps")
  files <- sort(unique(sub("^.*[[:space:]](/.*)$", "\\1", maps[grepl("/", maps)])))
  files <- files[grepl("libc\\.so|libm\\.so|libicu|LC_CTYPE|openblas|libRblas", files)]
  ns <- sort(loadedNamespaces())
  p <- c(sprintf('"version":%s', q(R.version.string)),
    sprintf('"platform":%s', q(R.version$platform)),
    sprintf('"locale":%s', q(Sys.getlocale())),
    sprintf('"timezone":%s', q(Sys.timezone())),
    sprintf('"loaded_runtime_paths":[%s]', paste(q(files),collapse=",")),
    sprintf('"namespace_versions":{%s}',paste(sprintf('%s:%s',q(ns),q(vapply(ns,function(n) as.character(packageVersion(n)),""))),collapse=",")))
  writeLines(paste0("{",paste(p,collapse=","),"}"), Sys.getenv("CONF_R_PROV"))
  invisible(NULL)
})
'''
ENV = {"LC_ALL":"C.UTF-8", "TZ":"UTC", "OPENBLAS_NUM_THREADS":"1", "OMP_NUM_THREADS":"1", "OPENBLAS_CORETYPE":"Haswell"}

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def run_transcript(command, source, env):
    # Binary pipes avoid universal-newline conversion of CR and CRLF.
    result = subprocess.run(command, input=source.encode("utf-8"),
        capture_output=True, env=env, timeout=45)
    return subprocess.CompletedProcess(result.args, result.returncode,
        result.stdout.decode("utf-8"), result.stderr.decode("utf-8"))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rscript',required=True,help='Rscript or a private-loader-compatible Rscript launcher')
    parser.add_argument('--output',required=True,type=Path,help='New recording directory (must not exist)')
    parser.add_argument('--inputs',type=Path,default=Path(__file__).with_name('inputs.json'))
    args=parser.parse_args()
    data=json.loads(args.inputs.read_text())
    cases=data['cases']
    assert cases and len({c['id'] for c in cases})==len(cases)
    args.output.mkdir(parents=True,exist_ok=False)
    def record(c):
        with tempfile.TemporaryDirectory(prefix='conf-r-record-') as tmp:
            prov=Path(tmp)/'provenance.json'
            env=dict(os.environ,**ENV,CONF_R_PROV=str(prov))
            result=run_transcript([args.rscript,'--vanilla','-'], PRELUDE+c['code'], env)
            if result.returncode not in (0,1) or not prov.exists():
                raise RuntimeError(f"{c['id']}: oracle failed: {result.returncode}: {result.stderr}")
            provenance=json.loads(prov.read_text())
            assert provenance['version']=='R version 4.5.3 (2026-03-11)',provenance
            assert 'LC_CTYPE=C.UTF-8;' in provenance['locale'],provenance
            paths=provenance['loaded_runtime_paths']
            assert any('LC_CTYPE' in p and 'C.utf8' in p for p in paths),paths
            assert any('libicuuc.so.78.3' in p for p in paths),paths
            assert any('libc.so' in p for p in paths) and any('libm.so' in p for p in paths),paths
            raw=dict(id=c['id'],code=c['code'],stdout=result.stdout,stderr=result.stderr,status=result.returncode,provenance=provenance)
            # Preserve the real public transcript, including the stable Rscript footer.
            stderr=result.stderr
            public=dict(stdout=result.stdout,stderr=stderr,status=result.returncode)
            return raw,dict(id=c['id'],expected=public)
    with ThreadPoolExecutor(max_workers=3) as pool:
        records=list(pool.map(record,cases))
    assert all(r[0]['provenance']==records[0][0]['provenance'] for r in records),'runtime provenance drift'
    public_provenance = dict(records[0][0]['provenance'])
    public_provenance['loaded_runtime_files'] = sorted(Path(p).name for p in public_provenance.pop('loaded_runtime_paths'))
    fixture=dict(schema=1,batch=data['batch'],inputs_sha256=sha(args.inputs),
        recorder_sha256=sha(Path(__file__)),environment=ENV,
        blas_scope='No BLAS-dependent operations in this batch; Haswell requested, no runtime-core claim.',
        normalization=[], provenance_observation='Runtime file names only; full mapped paths are retained in the private raw recording. Public transcripts are unchanged.',
        provenance=public_provenance,cases=[r[1] for r in records])
    (args.output/'golden.json').write_text(json.dumps(fixture,indent=2,ensure_ascii=False)+'\n')
    (args.output/'raw.json').write_text(json.dumps([r[0] for r in records],indent=2,ensure_ascii=False)+'\n')
    (args.output/'prelude.R').write_text(PRELUDE)
    print(json.dumps(dict(cases=len(cases),inputs_sha256=sha(args.inputs),golden_sha256=sha(args.output/'golden.json'),raw_sha256=sha(args.output/'raw.json'))))

if __name__=='__main__':main()
