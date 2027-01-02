import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
const repo = join(__dirname, "../..");
const dir = join(repo, "test/conformance/pandas-003");
const raw = (n: string) => readFileSync(join(dir, n), "utf8");
const read = (n: string) => JSON.parse(raw(n));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function validate(input: any, golden: any, known: any, provenance: any) {
  for (const v of [input, golden, known, provenance]) assert.equal(v.format, 1);
  assert.equal(input.cases.length, 36);
  const ids = input.cases.map((c: any) => c.id);
  assert.equal(new Set(ids).size, 36);
  assert.equal(new Set(input.cases.map((c: any) => c.program + "\n" + c.expression)).size, 36);
  assert.equal(new Set(input.cases.map((c: any) => c.feature)).size, 36);
  assert.deepEqual(golden.cases.map((c: any) => c.id), ids);
  for (const [k, v] of Object.entries({implementation:"CPython",python:"3.14.10",pandas:"3.1.0",numpy:"2.5.1"})) assert.equal(golden.oracle[k], v);
  assert.deepEqual(golden.capability, {module:"pandas",available:true,qcut:true});
  assert.equal(sha(raw("cases.json")), provenance.input_sha256);
  assert.equal(sha(raw("record.py")), provenance.current_recorder_sha256);
  assert.equal(sha(raw("golden.json")), provenance.golden_sha256);
  assert.equal(golden.oracle.recorder_sha256, provenance.generating_recorder_sha256);
  assert.equal(provenance.case_count, 36);
  for (const c of golden.cases) assert.ok(!c.prerequisite_exception && !c.unavailable, c.id);
  for (const [id, e] of Object.entries(known.cases) as [string, any][]) {
    assert.ok(ids.includes(id) && e.area === "pandas" && e.issue === 4162 && e.reason && e.group, `KNOWN registration ${id}`);
    assert.equal(e.observed.id, id);
    assert.ok(!isDeepStrictEqual(e.observed, golden.cases.find((x: any) => x.id === id)), `KNOWN already exact ${id}`);
  }
  for (const gap of Object.values(known.capabilities) as any[]) {
    assert.equal(gap.area, "pandas"); assert.equal(gap.issue,4162); assert.ok(gap.reason);
    assert.deepEqual(gap.ids,ids);
  }
}
function assess(input: any, actual: any, golden: any, known: any) {
  const ids = input.cases.map((c: any) => c.id);
  assert.equal(actual.format,1);
  assert.deepEqual(actual.cases.map((r: any) => r.id),ids,"missing, duplicate, reordered or unexpected observation");
  assert.deepEqual(actual.import_warnings,golden.import_warnings,"import warning contract");
  if (!actual.capability.available || !actual.capability.qcut) {
    const key = !actual.capability.available ? "pandas" : "qcut";
    const gap = known.capabilities[key]; assert.ok(gap,"unregistered capability gap");
    assert.deepEqual(actual.capability,gap.observed,"KNOWN capability drift");
    assert.deepEqual(actual.cases,ids.map((id: string) => ({id,unavailable:key==="pandas"?"pandas":"pandas.qcut"})),"capability row shape");
    return {exact:[] as string[],pinned:ids,fixed:[] as string[],capabilityGaps:1,errorContracts:0};
  }
  assert.deepEqual(actual.capability,golden.capability,"available capability drift");
  assert.deepEqual(actual.import_warnings,golden.import_warnings,"import warning contract");
  const exact: string[]=[],pinned: string[]=[],fixed: string[]=[]; let errorContracts=0;
  for (let i=0;i<ids.length;i++) {
    const id=ids[i], got=actual.cases[i], want=golden.cases[i], entry=known.cases[id];
    if (isDeepStrictEqual(got,want)) {
      if (want.call_exception) errorContracts++;
      (entry || Object.keys(known.capabilities).length ? fixed : exact).push(id);
    } else if(entry) {
      assert.deepEqual(got,entry.observed,`KNOWN drift ${id}`);pinned.push(id);
    } else assert.deepEqual(got,want,`unexpected mismatch ${id}`);
  }
  return {exact,pinned,fixed,capabilityGaps:0,errorContracts};
}
test("pandas qcut: 36 immutable real-reference contracts",async t=>{
  const input=read("cases.json"), golden=read("golden.json"),known=read("KNOWN.json"),provenance=read("provenance.json");
  validate(input,golden,known,provenance);
  const prefix=join(repo,".pandas003-fixture-");const own=mkdtempSync(prefix);
  try {
    const esm=new Function("u","return import(u)");
    const packages=await esm(pathToFileURL(join(repo,"scripts/optional-packages.mjs")).href);
    const id=await packages.buildSet(packages.readOptional(repo,["pandas"]),packages.loadApi(repo),own);
    const stdout=execFileSync(process.execPath,[join(repo,"dist/src/cli.js"),"--pkgset",join(own,"pkgset",id+".json"),join(dir,"record.py"),join(dir,"cases.json"),"--input-sha256",sha(raw("cases.json"))],{encoding:"utf8",timeout:110000,maxBuffer:8*1024*1024});
    const actual=JSON.parse(stdout);if(process.env.PANDAS003_OBSERVATION)writeFileSync(process.env.PANDAS003_OBSERVATION,stdout);
    const counts=assess(input,actual,golden,known);
    for(let i=0;i<input.cases.length;i++)await t.test(input.cases[i].id+": "+input.cases[i].feature,s=>{
      if(counts.pinned.includes(input.cases[i].id))s.todo("KNOWN: "+(known.cases[input.cases[i].id]?.reason||"one capability gap"));
      else assert.deepEqual(actual.cases[i],golden.cases[i]);
    });
    console.log(`pandas-003 cases=36 exact-contracts=${counts.exact.length} KNOWN=${counts.pinned.length} newly-exact=${counts.fixed.length} capability-gaps=${counts.capabilityGaps} exact-error-contracts=${counts.errorContracts}`);
  } finally {assert.ok(own.startsWith(prefix)&&own.length>prefix.length);rmSync(own,{recursive:true,force:true});}
});
test("qcut harness: capability exemptions never hide available wrong values",()=>{
  const input=read("cases.json"),g=read("golden.json"),k=read("KNOWN.json"),p=read("provenance.json");validate(input,g,k,p);
  const no={cases:{},capabilities:{}};assert.equal(assess(input,g,g,no).exact.length,36);
  const wrong=structuredClone(g);wrong.cases[0]={id:input.cases[0].id,result:{wrong:true}};
  assert.throws(()=>assess(input,wrong,g,no));
  const ids=input.cases.map((c:any)=>c.id);const absent={format:1,import_warnings:[],capability:{module:"pandas",available:false},cases:ids.map((id:string)=>({id,unavailable:"pandas"}))};
  const cap={cases:{},capabilities:{pandas:{area:"pandas",issue:4162,reason:"control",ids,observed:absent.capability}}};
  assert.equal(assess(input,absent,g,cap).capabilityGaps,1);
  assert.throws(()=>assess(input,wrong,g,cap));assert.throws(()=>assess(input,absent,g,no));
  assert.equal(assess(input,g,g,cap).fixed.length,36);
});

test("qcut integer payloads: one-unit changes survive JSON transport",()=>{
  // KNOWN without its case exemptions: the one-unit change must surface as a mismatch even while PD310Q-036 is a KNOWN row
  const input=read("cases.json"),g=read("golden.json"),k={...read("KNOWN.json"),cases:{}};
  let changed=0;
  const rounded=structuredClone(g);
  function mutate(x:any) {
    if(!x || typeof x!=="object")return;
    if(x.integer==="9007199254740993"){x.integer="9007199254740992";changed++;}
    for(const v of Object.values(x))mutate(v);
  }
  mutate(rounded);
  assert.ok(changed>0,"actual large-label reference payload must be present");
  assert.throws(()=>assess(input,rounded,g,k),/unexpected mismatch PD310Q-036/);
  const restored=assess(input,g,g,k);
  assert.equal(restored.fixed.length+restored.exact.length,36);
});

test("observer controls: child reference calls keep the effective -O level (#4372)",()=>{
  // Runs the script's own child_optimize_flags in each mode, then a child with those flags and the inherited env.
  const probe="import ast,subprocess,sys\ntree=ast.parse(open(sys.argv[1]).read())\nfn=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='child_optimize_flags']\nif len(fn)!=1:raise SystemExit('child_optimize_flags missing')\nns={'sys':sys};exec(compile(ast.Module(body=fn,type_ignores=[]),sys.argv[1],'exec'),ns)\nchild=subprocess.run([sys.executable,*ns['child_optimize_flags'](),'-c','import sys;print(sys.flags.optimize)'],capture_output=True,text=True,check=True).stdout.strip()\nprint(sys.flags.optimize,child)";
  for(const [flags,optimize,level] of [[[],undefined,0],[["-O"],undefined,1],[["-OO"],undefined,2],[["-O"],"0",1],[[],"0",0],[[],"1",1],[[],"2",2],
    [["-O"],"1",1],[["-O"],"2",2],[["-OO"],"1",2],[["-O"],"",1]] as [string[],string|undefined,number][]){
    const env={...process.env};delete env.PYTHONOPTIMIZE;if(optimize!==undefined)env.PYTHONOPTIMIZE=optimize;
    const out=execFileSync("python3",[...flags,"-c",probe,join(dir,"observer-controls.py")],{env,encoding:"utf8",timeout:30000}).trim();
    assert.equal(out,level+" "+level,`${flags.join(" ")||"no flags"} with PYTHONOPTIMIZE=${optimize}`);
  }
});
