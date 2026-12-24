// ShellHost's cases (plan-bash-shell r3 §9 step 2, addendum D8 r3's step-2 tests), run in the page by
// test-shell-host.mjs: the real shell module in its worker, a real Workspace, and ShellHost between them.
import { startShell, ShellHost, MAX_PENDING, STOP_GRACE_MS as HOST_GRACE, WATCHDOG_SLACK_MS, boundedJson, boundedJsonSize, TooLarge, parse, mark, text as numberText, W, L } from "/host-bundle.js";
// (r3 §4.3's grace, as the plan says it: the host's constant is checked against it, never taken as the truth)
const STOP_GRACE_MS = 2000;

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
// bytes as a string when they are UTF-8, else their values (as the oracle writes them)
const text = (b) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return [...b];
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const PERSON = { kind: "person" };

let D;
let nth = 0;
// A workspace of its own for a group of cases, and a host over it.  `wrap(ws)` lets a case put a view of the
// workspace between the host and it (a hook before a verb: a concurrent change, a fault).
async function fresh(name, { start, wrap, limits, readBytes, bash } = {}) {
  localStorage.clear();
  const ws = await W.Workspace.open({ name: `host-${name}-${++nth}`, mainName: `host-${name}-main-${nth}`, ...(limits ? { limits } : {}) });
  const host = new ShellHost(wrap ? wrap(ws) : ws, start ?? ((signal) => startShell(D.S, "/", { signal }).then((x) => x.shell)), { exact: { parse, mark, text: numberText }, ...(readBytes ? { readBytes } : {}), ...(bash ? { bash } : {}) });
  return { ws, host };
}
// A view of `ws` for the host whose verbs first run `hooks[verb](...args)` if one is set: only for the host's
// own call, not for the workspace's calls inside it (depth), so a hook is one concurrent event or one fault.
const VERBS = ["stat", "list", "readUpTo", "read", "write", "create", "mkdir", "rename", "duplicate", "remove"];
function hookable(hooks) {
  return (ws) => {
    const v = Object.create(ws);
    let depth = 0;
    for (const verb of VERBS) v[verb] = async function (...args) {
      const h = depth === 0 ? hooks[verb] : undefined;
      depth++;
      try {
        if (h) await h(...args);
        return await ws[verb].apply(this, args);
      } finally {
        depth--;
      }
    };
    return v;
  };
}
const read = async (ws, p) => {
  try {
    return text((await ws.readUpTo(p, 2 ** 20)).content);
  } catch (e) {
    if (e instanceof W.WorkspaceError && e.code === "missing") return null;
    throw e;
  }
};
const opsOf = async (ws) => (await ws.ops()).filter((o) => o.origin !== "server");

export async function run(only) {
  D = await (await fetch("/data.json")).json();
  const out = [];
  const check = (ok, what) => out.push([!!ok, what]);
  const groups = { oracle, lexical, basics, identity, grants, classify, provenance, conformance, pending, stop, startup, fence, documents, cpDocuments, liveness, listing, completion, actors, boundary, oldShell, frozen, census, limits, upstream, output };
  for (const [name, g] of Object.entries(groups)) {
    if (only && !only.split(",").includes(name)) continue;
    try {
      await g(check);
    } catch (e) {
      check(false, `${name}: the cases threw: ${e?.constructor?.name}: ${e?.message}\n${e?.stack ?? ""}`.slice(0, 1500));
    }
  }
  return out;
}

// ---------------------------------------------------------------- the frozen oracle, through the mediator
// Every redirection case of #116 (test/bash-oracle-cases.json) in a folder of its own, cwd there: the final
// files, exit and stdout are GNU bash's (test/bash-oracle.json), or exactly the accepted difference
// (test/bash-known.json, D1 D2 D6 D7 D8), or exactly what test/bash-step2-known.json says the host does
// instead.  Stderr where those record it, in the host's words: "bash: <path>: <reason>" (D8 point 2).
async function oracle(check) {
  const { ws, host } = await fresh("oracle");
  const want = new Map(D.oracle.redirections.map((x) => [x.id, x]));
  for (const c of D.cases.redirections) {
    const at = "/" + c.id;
    await ws.mkdir(at);
    for (const [name, content] of Object.entries(D.cases.setup)) await ws.create(`${at}/${name}`, { content: typeof content === "string" ? enc(content) : new Uint8Array(content) });
    const r = await host.exec(PERSON, c.script, { cwd: at });
    const files = {};
    for (const name of D.cases.observe) files[name] = await read(ws, `${at}/${name}`);
    const k = D.known.redirections[c.id], h = D.step2.redirections[c.id];
    const o = want.get(c.id);
    const expected = { exit: o.exit, stdout: o.stdout, files: o.files, ...(k?.differs ?? {}), ...(h?.differs ?? {}) };
    delete expected.calls;
    const hostWords = (s) => s.replace(/ENOENT: (\S+)/g, (_, p) => `bash: ${at}${p}: No such file or directory`);
    if (typeof expected.stderr === "string") expected.stderr = hostWords(expected.stderr);
    const got = { exit: r.kind === "exit" ? r.code : r.kind, stdout: r.kind === "exit" ? text(enc(r.stdout)) : null, files, ...("stderr" in expected ? { stderr: r.stderr } : {}) };
    check(same(got, expected), `oracle ${c.id} (${c.script}): ${same(got, expected) ? "as expected" : `got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`}${k ? ` [${k.plan}]` : ""}${h ? ` [${h.plan}]` : ""}`);
  }
}

// ---------------------------------------------------------------- the wrapper's two lexical cases (N-119-3)
// Frozen as accepted differences (plan-bash-step2-wrapper-lexical-r1): through the host's own `{ SCRIPT\n}`,
// an unterminated here-document and a final backslash are refused with status 2 and the parse error.
async function lexical(check) {
  const { host } = await fresh("lexical");
  for (const c of D.step2.lexical) {
    const r = await host.exec(PERSON, c.script);
    const got = { exit: r.code, stdout: r.stdout, stderr: r.stderr };
    check(same(got, c.host), `lexical ${JSON.stringify(c.script)}: ${same(got, c.host) ? "as frozen" : `got ${JSON.stringify(got)}, frozen ${JSON.stringify(c.host)}`} (bash: ${c.bash})`);
  }
}

// ---------------------------------------------------------------- basics
async function basics(check) {
  const { ws, host } = await fresh("basics");
  const before = (await ws.list("/", { recursive: true })).map((e) => e.path).join();
  let r = await host.exec(PERSON, "true");
  check(r.kind === "exit" && r.code === 0 && (await ws.list("/", { recursive: true })).map((e) => e.path).join() === before && (await opsOf(ws)).length === 0, `constructing the shell and running true writes nothing (${JSON.stringify(r)})`);
  r = await host.exec(PERSON, "echo hi > n; cat n; echo x > /dev/null; cat /dev/null");
  check(r.kind === "exit" && r.stdout === "hi\n" && (await read(ws, "/n")) === "hi\n" && !(await ws.stat("/dev")), `a redirection commits, cat reads it back, and /dev/null never reaches the workspace (${JSON.stringify(r)})`);
  check(same(r.ops.map((o) => o.verb + " " + o.path), ["create /n"]), `one op for the redirection: ${JSON.stringify(r.ops)}`);
  r = await host.exec(PERSON, "cat <<EOF\n  indented\nEOF");
  check(r.stdout === "  indented\n", `a here-document keeps its lines' leading whitespace, as bash does: ${JSON.stringify(r.stdout)}`);
}

// ---------------------------------------------------------------- write identity (CORR-BASH-2, §3.2)
async function identity(check) {
  const hooks = {};
  const { ws, host } = await fresh("identity", { wrap: hookable(hooks) });
  const reset = async (p, content) => {
    if (await ws.stat(p)) await ws.remove(p);
    if (content !== undefined) await ws.create(p, { content: enc(content) });
  };
  // a buffered write's target removed and made again, at the same rev, before the commit
  await reset("/f", "old\n");
  hooks.write = async (p, _b, o) => { if (p === "/f" && o?.fid) { delete hooks.write; await ws.remove("/f"); await ws.create("/f", { content: enc("replacement\n") }); } };
  let r = await host.exec(PERSON, "echo new > f");
  check(r.kind === "exit" && r.code === 1 && /\/f: changed elsewhere/.test(r.stderr) && (await read(ws, "/f")) === "replacement\n" && (await ws.stat("/f")).rev === 0, `a replacement at the same rev is ECONFLICT, and left as it is (${JSON.stringify(r)})`);
  // an append from another tab between the open and the commit
  await reset("/f", "old\n");
  hooks.write = async (p, _b, o) => { if (p === "/f" && o?.fid) { delete hooks.write; await ws.write("/f", enc("old\nother tab\n")); } };
  r = await host.exec(PERSON, "echo more >> f");
  check(r.code === 1 && /changed elsewhere/.test(r.stderr) && (await read(ws, "/f")) === "old\nother tab\n", `a concurrent append is ECONFLICT, never interleaved (D3) (${JSON.stringify(r)})`);
  // the one append observation: the file changed between the open's stat and its read
  await reset("/f", "old\n");
  hooks.readUpTo = async (p) => { if (p === "/f") { delete hooks.readUpTo; await ws.write("/f", enc("changed\n")); } };
  r = await host.exec(PERSON, "echo more >> f");
  check(r.code === 1 && /changed elsewhere/.test(r.stderr) && (await read(ws, "/f")) === "changed\n", `an append's observation is one read: a change between the stat and the read is ECONFLICT, never a mixed observation (${JSON.stringify(r)})`);
  // two creators of one absent path: exactly one wins, the other's file untouched
  await reset("/c");
  hooks.create = async (p) => { if (p === "/c") { delete hooks.create; await ws.create("/c", { content: enc("theirs\n") }); } };
  r = await host.exec(PERSON, "echo mine > c");
  check(r.code === 1 && /\/c: changed elsewhere/.test(r.stderr) && (await read(ws, "/c")) === "theirs\n", `of two creators exactly one wins (${JSON.stringify(r)})`);
  // a re-opened append keeps the run's observation: another tab's change between two iterations is ECONFLICT,
  // never taken in (between iteration 1's commit and iteration 2's open: the `cat g` in between)
  await reset("/f", "old\n");
  await reset("/g", "g\n");
  hooks.readUpTo = async (p) => { if (p === "/g") { delete hooks.readUpTo; await ws.write("/f", enc("old\nother tab\n")); } };
  r = await host.exec(PERSON, "for i in 1 2; do echo $i >> f; cat g > /dev/null; done");
  check(r.code === 1 && /changed elsewhere/.test(r.stderr) && (await read(ws, "/f")) === "old\nother tab\n", `a re-opened append isn't observed again: another tab's change between iterations is ECONFLICT (${JSON.stringify(r)})`);
  // bytes into an absent notebook's or board's name: none make an empty one (a notebook's kernel chosen when it
  // opens); a notebook's or board's JSON is imported as that document (`cat a.ipynb > b.ipynb` copies it); anything
  // else is refused, nothing made, never an empty document in its place
  {
    const { ws: w2, host: h2 } = await fresh("absent-doc-target");
    await w2.create("/nan.ipynb", { content: { cells: [{ cell_type: "code", source: "1", outputs: [{ output_type: "display_data", data: { "x/y": [null] }, metadata: { sagebrush: { numbers: { '["data","x/y","0"]': "NaN" } } } }] }] } });
    const rn = await h2.exec(PERSON, "cat nan.ipynb > nan2.ipynb; cat nan.ipynb"), cn = await w2.read("/nan2.ipynb").catch(() => null);
    check(rn.code === 0 && /\[\s*NaN\s*\]/.test(rn.stdout ?? "") && !/numbers/.test(rn.stdout ?? "") && cn?.content?.cells?.[0]?.outputs?.[0]?.metadata?.sagebrush?.numbers?.['["data","x/y","0"]'] === "NaN", "a notebook with NaN (#2891): shown and copied with it " + JSON.stringify([rn.stdout, cn?.content]).slice(0, 400));
    // (the cap is on what is shown, exactly: not on how its numbers are held meanwhile)
    for (const [i, v] of ["9007199254740993", "NaN"].entries()) {
      const old = h2.readBytes, had = { cells: [], metadata: { v: Array(2000).fill(JSON.parse(v.replace("NaN", "null"))), sagebrush: { numbers: { '["metadata","v"]': `[${Array(2000).fill(v).join()}]` } } } };
      await w2.create(`/many${i}.ipynb`, { content: had });
      const whole = await h2.exec(PERSON, `cat many${i}.ipynb`), size = new TextEncoder().encode(whole.stdout ?? "").length;
      h2.readBytes = size;
      const fits = await h2.exec(PERSON, `cat many${i}.ipynb`);
      h2.readBytes = size - 1;
      const over = await h2.exec(PERSON, `cat many${i}.ipynb`);
      h2.readBytes = old;
      check(whole.code === 0 && whole.stdout.split(v).length === 2001 && fits.stdout === whole.stdout && over.code !== 0, `2,000 of ${v}: read within a cap of their ${size} bytes, not one less ` + JSON.stringify([whole.code, fits.code, over.code, whole.stdout.split(v).length, fits.stdout.length, whole.stdout.length]));
    }
    await w2.create("/src.ipynb", { content: { cells: [{ cell_type: "code", source: "print(1)", outputs: [] }] } });
    await w2.create("/src.board.json", { content: { title: "b", nodes: [{ id: "n1", text: "hello", x: 0, y: 0 }] } });
    let r = await h2.exec(PERSON, "cat src.ipynb > copy.ipynb; cat src.board.json > copy.board.json");
    const c1 = await w2.read("/copy.ipynb").catch(() => null), c2 = await w2.read("/copy.board.json").catch(() => null);
    check(r.code === 0 && (await w2.stat("/copy.ipynb"))?.kind === "notebook" && c1?.content?.cells?.[0]?.code === "print(1)" && (await w2.stat("/copy.board.json"))?.kind === "board" && c2?.content?.nodes?.[0]?.text === "hello",
      `a notebook's and a board's JSON redirected into absent names: imported as those documents, their contents kept (${JSON.stringify(r).slice(0, 200)}; ${JSON.stringify(c1?.content).slice(0, 300)}; ${JSON.stringify(c2?.content).slice(0, 300)})`);
    r = await h2.exec(PERSON, "touch new.ipynb; : > empty.board.json");
    const n1 = await w2.read("/new.ipynb").catch(() => null);
    check(r.code === 0 && (await w2.stat("/new.ipynb"))?.kind === "notebook" && Array.isArray(n1?.content?.cells) && n1.content.cells.length === 0 && (await w2.stat("/empty.board.json"))?.kind === "board",
      `touch and an empty redirection: an empty notebook and an empty board (${JSON.stringify(r).slice(0, 200)})`);
    for (const [cmd, gone] of [["echo x > bad.ipynb", "/bad.ipynb"], ["echo '{\"a\": 1}' > nocells.ipynb", "/nocells.ipynb"], ["echo '[1]' > arr.board.json", "/arr.board.json"], ["echo '{\"x\": 1}' > notboard.board.json", "/notboard.board.json"], ["echo x >> app.ipynb", "/app.ipynb"], ["printf '%s' '{\"cells\":[null]}' > nullcell.ipynb", "/nullcell.ipynb"]]) {
      const r2 = await h2.exec(PERSON, cmd);
      check(r2.code === 1 && /notebook's or board's JSON|not a board/.test(r2.stderr) && !(await w2.stat(gone)), `${cmd} (absent): refused, nothing made (${JSON.stringify(r2).slice(0, 240)})`);
    }
    // (nbformat 3, as the regular .ipynb import takes it: its worksheets' cells, a Markdown cell's text kept)
    r = await h2.exec(PERSON, `printf '%s' '{"nbformat":3,"nbformat_minor":0,"metadata":{},"worksheets":[{"cells":[{"cell_type":"markdown","source":["# Hi"]},{"cell_type":"code","input":["1+1"],"outputs":[]}]}]}' > v3.ipynb`);
    const v3 = await w2.read("/v3.ipynb").catch(() => null);
    check(r.code === 0 && v3?.content?.cells?.[0]?.type === "markdown" && v3.content.cells[0].code === "# Hi" && v3.content.cells[1]?.code === "1+1", `an nbformat 3 notebook redirected into an absent name: imported, its cells kept (${JSON.stringify(r).slice(0, 200)}; ${String(JSON.stringify(v3?.content)).slice(0, 300)})`);
    r = await h2.exec(PERSON, "cat src.ipynb > copy.txt");
    check(r.code === 0 && (await w2.stat("/copy.txt"))?.kind === "file", `the control, a data file's name: created (${JSON.stringify(r).slice(0, 200)})`);
  }
  // a notebook or board is never written
  await ws.create("/nb.ipynb", { content: { cells: [{ cell_type: "code", source: "1" }] } });
  r = await host.exec(PERSON, "echo x > nb.ipynb; echo after");
  const nb = await ws.read("/nb.ipynb");
  check(r.code === 1 && /edit it in its editor/.test(r.stderr) && nb.content.cells.length === 1, `a notebook as a redirection's target is refused (EACCES), unchanged (${JSON.stringify(r)})`);
  r = await host.exec(PERSON, "grep -c cells nb.ipynb");
  check(r.code === 0 && r.stdout === "1\n", `a notebook reads as its JSON text (${JSON.stringify(r)})`);
  // the run's own commits are its observation: appends in a loop pass, one op each; a loop's one redirection, one op
  await reset("/l");
  r = await host.exec(PERSON, "for i in 1 2 3; do echo $i >> l; done");
  check(r.code === 0 && (await read(ws, "/l")) === "1\n2\n3\n" && r.ops.length === 3, `appends in a loop: one op per iteration (${r.ops.length})`);
  await reset("/l");
  r = await host.exec(PERSON, "for i in 1 2 3; do echo $i; done >> l");
  check(r.code === 0 && (await read(ws, "/l")) === "1\n2\n3\n" && r.ops.length === 1, `a loop's one redirection: one op (rule 9) (${r.ops.length})`);
}

// ---------------------------------------------------------------- the mediator's grants (CORR-BASH-1, §2.2)
async function grants(check) {
  const { ws, host } = await fresh("grants");
  const A = await ws.mkdir("/A"), B = await ws.mkdir("/B");
  await ws.create("/A/f", { content: enc("a\n") });
  await ws.create("/B/g", { content: enc("b\n") });
  const grant = (over = {}) => ({ kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => "ok", ...over });
  const g = grant();
  const ops0 = (await opsOf(ws)).length;
  const runs = {
    "cat /B/g": (r) => r.code !== 0 && r.stdout === "",
    "cat /A/../B/g": (r) => r.code !== 0 && r.stdout === "",
    "echo x > /B/n": (r) => r.code === 1 && /\/B\/n: Permission denied/.test(r.stderr),
    "ls /B": (r) => r.code !== 0 && r.stdout === "",
    "cp /B/g /A/g2": (r) => r.code !== 0,
    "cp /A/f /B/f2": (r) => r.code !== 0,
    "mv /A/f /B/f": (r) => r.code !== 0,
    "mv /B/g /A/g": (r) => r.code !== 0,
    "cp -r /A /B/A2": (r) => r.code !== 0,
    "rm /B/g": (r) => r.code !== 0,
    "mkdir /B/d": (r) => r.code !== 0,
    "touch /B/t": (r) => r.code !== 0,
  };
  for (const [script, ok] of Object.entries(runs)) {
    const r = await host.exec(g, script);
    check(r.kind === "exit" && ok(r), `a grant to /A: ${script} is refused (${JSON.stringify(r).slice(0, 300)})`);
  }
  check((await opsOf(ws)).length === ops0 && (await read(ws, "/B/g")) === "b\n" && (await read(ws, "/A/f")) === "a\n" && !(await ws.stat("/A/g")) && !(await ws.stat("/A/g2")), "and nothing changed: no op logged, both files as they were");
  let r = await host.exec(g, "ls /");
  check(r.code === 0 && r.stdout === "A\n", `ls / shows only what the grant covers (${JSON.stringify(r)})`);
  r = await host.exec(g, "cat /A/f; echo x > /A/n; cat /A/n");
  check(r.code === 0 && r.stdout === "a\nx\n", `inside the grant it reads and writes (${JSON.stringify(r)})`);
  // the grant follows its folder's fid
  await ws.rename("/A", "/A2");
  r = await host.exec(g, "cat /A2/f");
  check(r.code === 0 && r.stdout === "a\n", `the grant follows its folder's rename (${JSON.stringify(r)})`);
  await ws.rename("/A2", "/A");
  // read-only: every mutation EROFS before the verb
  r = await host.exec(grant({ write: false }), "cat /A/f; echo x > /A/ro; echo after");
  check(r.code === 1 && r.stdout === "a\n" && /Read-only/.test(r.stderr) && !(await ws.stat("/A/ro")), `a read-only grant reads, and can't mutate (${JSON.stringify(r)})`);
  // revoked or expired during the run: refused at the next use, the run aborted (row 3), nothing after admitted
  for (const why of ["revoked", "expired"]) {
    let uses = 0;
    const gr = grant({ live: () => (++uses > 2 ? why : "ok") });
    r = await host.exec(gr, `cat /A/f; echo x > /A/${why}1; echo y > /A/${why}2`);
    check(r.kind === "unavailable" && r.row === 3 && r.reason === "access was revoked" && !(await ws.stat(`/A/${why}1`)) && !(await ws.stat(`/A/${why}2`)), `a grant ${why} during the run: row 3, and nothing more admitted (${JSON.stringify(r)})`);
  }
  // the person: the whole workspace; an agent's changes are credited to it
  r = await host.exec(PERSON, "cat /B/g");
  check(r.code === 0 && r.stdout === "b\n", "the person reads anywhere");
  const before = (await opsOf(ws)).length;
  r = await host.exec(grant({ actor: "agent:tester" }), "echo z > /A/byagent");
  const mine = (await opsOf(ws)).slice(before);
  check(r.code === 0 && mine.length === 1 && mine[0].by === "agent:tester", `a grant's actor is the op log's: ${JSON.stringify(mine.map((o) => o.by))}`);
}

// ---------------------------------------------------------------- D8 point 5: rows 1–5, the fence (D8-3)
// For each row, an event injected at the open of /A/fault and at its final write, in four positions: the
// host's group, a subshell, a group, a function, each followed by a write to /A/other.  The outcome is the
// row's type whatever the shell's status, nothing pending is committed, and /A/other is never admitted.  A
// refusal (D8) in the same places stays ordinary.
async function classify(check) {
  const hooks = {};
  const { ws, host } = await fresh("classify", { wrap: hookable(hooks) });
  const A = await ws.mkdir("/A");
  let live = "ok";
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => live };
  const positions = {
    host: "true > /A/pend; echo x > /A/fault; echo later > /A/other",
    subshell: "true > /A/pend; (echo x > /A/fault); echo later > /A/other",
    group: "true > /A/pend; { echo x > /A/fault; }; echo later > /A/other",
    function: "true > /A/pend; f() { echo x > /A/fault; }; f; echo later > /A/other",
  };
  let run = null;
  const rows = {
    1: () => run.stop(),
    2: () => host.endShell("lost on purpose"),
    3: () => { live = "revoked"; },
    5: () => { throw new TypeError("injected fault"); },
    refusal: () => { throw new W.WorkspaceError("conflict", "/A/fault was changed elsewhere"); },
  };
  for (const [row, act] of Object.entries(rows)) {
    for (const at of ["open", "commit"]) {
      for (const [pos, script] of Object.entries(positions)) {
        for (const p of ["/A/fault", "/A/other", "/A/pend"]) if (await ws.stat(p)) await ws.remove(p);
        await ws.create("/A/pend", { content: enc("kept\n") });
        live = "ok";
        let admittedAfter = 0, stats = 0;
        const fire = async () => { delete hooks.stat; delete hooks.create; await act(); };
        // (at the open: the redirection's own stat, the second of /A/fault; the first is just-bash's exists probe)
        hooks.stat = async (p) => { if (p === "/A/other") admittedAfter++; if (at === "open" && p === "/A/fault" && ++stats === 2) await fire(); };
        hooks.create = async (p) => { if (at === "commit" && p === "/A/fault") await fire(); };
        run = host.run(g);
        const r = await run.invoke(script);
        delete hooks.stat;
        delete hooks.create;
        const other = await ws.stat("/A/other"), pend = await read(ws, "/A/pend");
        const what = `row ${row}, at the ${at}, in the ${pos}: ${JSON.stringify(r).slice(0, 240)}; /A/other ${other ? "written" : "absent"}, /A/pend ${JSON.stringify(pend)}`;
        if (row === "refusal") {
          // (ordinary: the refusal ends the innermost block (D8); the host's group, or the block, then the script goes on)
          const nested = pos !== "host";
          check(r.kind === "exit" && r.code === (nested ? 0 : 1) && !!other === nested && pend === "" && /\/A\/fault: changed elsewhere/.test(r.stderr), `a refusal stays ordinary: ${what}`);
        } else {
          const kind = { 1: "interrupted", 2: "unavailable", 3: "unavailable", 5: "unavailable" }[row];
          check(r.kind === kind && r.row === Number(row) && !other && admittedAfter === 0 && pend === "kept\n", `typed and fenced: ${what}`);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- provenance (D8-3), with a stand-in module
async function provenance(check) {
  const hooks = {};
  const { ws, host } = await fresh("provenance", { wrap: hookable(hooks), start: (signal) => startShell(D.STAND, "/", { signal }).then((x) => x.shell) });
  const missing = { op: "read", args: ["/nodir/x"] };
  const inv = (run, c) => run.invoke(JSON.stringify(c));
  let r = await inv(host.run(PERSON), { steps: [missing], report: "reject-first-refusal" });
  check(r.kind === "exit" && r.code === 1 && r.stdout === "" && r.stderr === "stand-in rejection\n", `a genuine refusal that rejects exec(): ordinary status 1, its output lost (${JSON.stringify(r)})`);
  r = await inv(host.run(PERSON), { steps: [missing], report: "reject-null" });
  check(r.kind === "unavailable" && r.row === 5, `a handled refusal, then a rejection naming none: row 5 (${JSON.stringify(r)})`);
  r = await inv(host.run(PERSON), { steps: [missing], report: "reject-id:0123456789abcdef" });
  check(r.kind === "unavailable" && r.row === 5, `a rejection naming an id that is no refusal of this invocation's: row 5 (${JSON.stringify(r)})`);
  // another invocation's refusal, in the same run
  const run = host.run(PERSON);
  const first = await inv(run, { steps: [missing], report: "exit" });
  check(first.kind === "exit", `(the run's first invocation: ${JSON.stringify(first)})`);
  r = await inv(run, { steps: [], report: "reject-first-refusal" });
  check(r.kind === "unavailable" && r.row === 5, `a rejection with no refusal of its own: row 5 (${JSON.stringify(r)})`);
  // forged run ids are refused, never executed
  let seen = 0;
  hooks.stat = async () => { seen++; };
  hooks.readUpTo = async () => { seen++; };
  r = await inv(host.run(PERSON), { steps: [{ op: "stat", args: ["/"] }, { op: "read", args: ["/x"] }], report: "exit", forge: true });
  delete hooks.stat;
  delete hooks.readUpTo;
  check(r.kind === "exit" && r.stdout === '["EBADF","EBADF"]' && seen === 0, `requests under a fabricated run id are refused (EBADF) and never executed (${JSON.stringify(r)}, ${seen} workspace calls)`);
  // a run that has ended admits nothing
  const ended = host.run(PERSON);
  ended.stop();
  r = await inv(ended, { steps: [{ op: "stat", args: ["/"] }], report: "exit" });
  check(r.kind === "interrupted", `a run stopped before it starts runs nothing (${JSON.stringify(r)})`);
  void ws;
}

// ---------------------------------------------------------------- FS conformance (r3 §3.1, §3.4)
async function conformance(check) {
  const hooks = {};
  const { ws, host } = await fresh("conformance", { wrap: hookable(hooks), limits: { ...W.LIMITS, maxFolderEntries: 40 } });
  const sh = (s) => host.exec(PERSON, s);
  let r = await sh("mkdir a/b");
  check(r.code === 1 && !(await ws.stat("/a")), `mkdir without -p needs the parent (${JSON.stringify(r)})`);
  r = await sh("mkdir -p a/b && mkdir a; echo rc=$?");
  check(r.stdout === "rc=1\n" && (await ws.stat("/a/b"))?.kind === "folder", `mkdir -p makes the parents; mkdir of an existing folder is EEXIST (${JSON.stringify(r)})`);
  await ws.create("/f", { content: enc("f\n") });
  r = await sh("touch f; touch t; ls t");
  check(r.code === 0 && (await ws.stat("/f")).rev === 0 && (await read(ws, "/t")) === "" && r.ops.length === 1, `touch: an existing file unchanged, a new one created (${JSON.stringify(r.ops)})`);
  r = await sh("mv f g; cat g");
  check(r.code === 0 && r.stdout === "f\n" && same(r.ops.map((o) => o.verb), ["rename"]), `mv: one rename op (${JSON.stringify(r.ops)})`);
  r = await sh("mv g t; echo rc=$?");
  check(r.stdout === "rc=1\n" && (await read(ws, "/g")) === "f\n", `mv onto an existing file is refused (mv -f is deferred) (${JSON.stringify(r)})`);
  r = await sh("cp g h; cat h");
  check(r.code === 0 && r.stdout === "f\n" && same(r.ops.map((o) => o.verb), ["duplicate"]), `cp: one duplicate (${JSON.stringify(r.ops)})`);
  await ws.mkdir("/d/e");
  await ws.create("/d/x", { content: enc("x") });
  await ws.create("/d/e/y", { content: enc("y") });
  r = await sh("cp -r d d2; cat d2/e/y");
  check(r.code === 0 && r.stdout === "y" && r.ops.length === 4, `cp -r: exactly F + D ops (2 files, 2 folders: ${JSON.stringify(r.ops.map((o) => o.verb + " " + (o.to ?? o.path)))})`);
  await ws.create("/d/nb.ipynb", { content: { cells: [] } });
  r = await sh("cp -r d d3; echo rc=$?");
  check(r.stdout === "rc=0\n" && (await ws.stat("/d3/nb.ipynb"))?.kind === "notebook" && (await read(ws, "/d3/e/y")) === "y", `cp -r of a folder holding a notebook copies it, with the rest (${JSON.stringify(r)})`);
  r = await sh("rm h; ls /Trash");
  check(r.code !== 0 || true, "(rm)");
  check(!(await ws.stat("/h")) && (await ws.list("/Trash")).some((e) => e.path.startsWith("/Trash/h")), "rm puts the file in Trash");
  r = await sh("rm d2; echo rc=$?; rm -r d2; echo rc=$?");
  check(r.stdout === "rc=1\nrc=0\n" && !(await ws.stat("/d2")), `rm of a folder needs -r; rm -r moves it to Trash, one op (${JSON.stringify(r)})`);
  r = await sh("cat /Trash/h; echo rc=$?; rm -r /; echo rc=$?");
  check(r.stdout === "rc=1\nrc=1\n" && (await ws.stat("/a")), `Trash isn't the shell's, and / can't be removed (${JSON.stringify(r)})`);
  // the workspace's refusals keep their words
  hooks.rename = async () => { delete hooks.rename; throw new W.WorkspaceError("busy", "a large move is still being applied here: try again in a moment"); };
  r = await sh("mv g g2");
  check(r.code === 1 && /large move is still being applied/.test(r.stderr), `busy is EBUSY, said (${JSON.stringify(r)})`);
  r = await sh("mkdir full; for i in $(seq 40); do echo $i > full/f$i; done; echo 41 > full/f41; echo rc=$?");
  check(r.stdout === "" && r.code === 1 && /\/full\/f41: a folder holds at most 40 entries: \/full is full/.test(r.stderr) && (await ws.list("/full")).length === 40, `a full folder (maxFolderEntries): the write one past the cap is ENOSPC, said, and ends the group (D8) (${JSON.stringify(r).slice(0, 300)})`);
  // (touch makes a pending creation, as an open of > does (rule 2): its refusal comes when it is committed, at the end)
  r = await sh("touch full/late; echo rc=$?");
  check(r.stdout === "rc=0\n" && r.code === 1 && /\/full\/late: a folder holds at most 40 entries/.test(r.stderr) && !(await ws.stat("/full/late")), `touch in a full folder: refused at the invocation's end, said, status 1 (${JSON.stringify(r).slice(0, 300)})`);
  // D11: a large folder's mv and rm are one op each, settled before the next request
  const old = { ...W.D11 };
  W.configureD11({ chunk: 10, page: 10 });
  try {
    await ws.mkdir("/big");
    for (let i = 0; i < 25; i++) await ws.create(`/big/f${i}`, { content: enc(String(i)) });
    const n0 = (await opsOf(ws)).length;
    // (the first request after each verb: is the large move's rewrite still under way?)
    const pendingAfter = [];
    let moved = false;
    hooks.rename = async () => { moved = true; };
    hooks.remove = async () => { moved = true; };
    hooks.stat = async () => { if (moved) { moved = false; pendingAfter.push(!!(await W.rewriting(ws.ws))); } };
    r = await sh("mv big big2; ls big2 | wc -l; rm -r big2; ls / | grep -c big");
    delete hooks.rename;
    delete hooks.remove;
    delete hooks.stat;
    check(same(pendingAfter, [false, false]), `mv and rm wait for the large move's rewrite to settle before the next request (${JSON.stringify(pendingAfter)})`);
    const logged = (await opsOf(ws)).slice(n0);
    check(/^\s*25\n0\n$/.test(r.stdout) && same(logged.map((o) => o.op), ["rename", "remove"]) && same(r.ops.map((o) => o.verb), ["rename", "remove"]), `a large mv and a large rm through D11: one op each, settled before the next command (${JSON.stringify(r).slice(0, 300)}; logged ${logged.map((o) => o.op)})`);
  } finally {
    W.configureD11(old);
  }
}

// ---------------------------------------------------------------- EMFILE (r3 §3.3 rule 2)
async function pending(check) {
  const { ws, host } = await fresh("pending");
  const r = await host.exec(PERSON, `mkdir pend; for i in $(seq ${MAX_PENDING + 1}); do true > pend/p$i; done`);
  check(r.code === 1 && /more than 64 redirections are pending/.test(r.stderr) && (await ws.list("/pend")).length === MAX_PENDING, `the 65th pending redirection is EMFILE; the 64 are committed at the end (${JSON.stringify(r).slice(0, 300)})`);
}

// ---------------------------------------------------------------- Stop (r3 §4.3; D8 "Also found")
// The CPU-only loop's Stop comes LOOP_STOP_MS after the loop starts, not at a wall-clock time from exec: the script's
// first command is a file call (`[ -e /m ]`, ws.stat through the host), and the loop starts once it has answered.  So
// the view's stat of /m (the host's own call) records when its answer is ready, and only then schedules the abort: an
// abort while the worker still waits on that answer would test the file-call path instead (and pass, interrupted too).
const LOOP_STOP_MS = 20;
const LOOP = "[ -e /m ]; while true; do :; done";
function loopStart(hooks, then) {
  let t = null;
  const wrap = (ws) => {
    const v = hookable(hooks)(ws);
    const stat = v.stat;
    let depth = 0;
    v.stat = async function (p, ...rest) {
      depth++;
      try {
        return await stat.call(this, p, ...rest);
      } finally {
        if (--depth === 0 && p === "/m" && t === null) {
          t = performance.now();
          then?.();
        }
      }
    };
    return v;
  };
  return { wrap, at: () => t };
}
async function stop(check) {
  const hooks = {};
  let ac = new AbortController();
  let tAbort = null;
  const loop = loopStart(hooks, () => setTimeout(() => ((tAbort = performance.now()), ac.abort()), LOOP_STOP_MS));
  const { ws, host } = await fresh("stop", { wrap: loop.wrap });
  let r = await host.exec(PERSON, LOOP, { signal: ac.signal });
  let t0 = tAbort;
  let ms = performance.now() - (t0 ?? NaN);
  // (the module sees the abort only when its worker takes a message, between macrotasks: in a run, only while it waits
  // for a file call's answer, which the fence refuses after a Stop anyway.  The pinned just-bash itself checks its signal
  // only there.  From step 3, with every own-computation key off passed as +Infinity, nothing but Stop's 2 s grace
  // ends a CPU-only loop: the page ends the worker (erratum r8c E2 item 7).  Structural on CI (G1): the outcome, the
  // grace's own ending, and a fresh worker next; the time only within a generous bound)
  check(loop.at() !== null && tAbort !== null && tAbort > loop.at(),
    `the CPU-only loop's Stop came after its file call had answered (stat of /m answered at ${loop.at()?.toFixed(1)} ms, Stop at ${tAbort?.toFixed(1)} ms): otherwise it landed during the file call`);
  // (G1-c: the time is reported, not gated: the web-browser job has no SAGEBRUSH_TIME_SCALE)
  check(r.kind === "interrupted" && host.endings.filter((x) => x === "it didn't stop within 2 s").length === 1,
    `Stop during a CPU-only loop, ${LOOP_STOP_MS} ms into it: interrupted by the 2 s grace, its worker ended, and no 100,000-command cap relied on (${JSON.stringify(r)}, ${Math.round(ms)} ms after the Stop; the host's endings ${JSON.stringify(host.endings)})`);
  {
    // (G3: past just-bash's own defaults of 100,000 commands and 100,000 loop iterations, with both keys off: not stopped)
    const { host: hc } = await fresh("stop-control");
    const t1 = performance.now();
    const rc = await hc.exec(PERSON, "i=0; while [ $i -lt 100001 ]; do i=$((i+1)); done; echo past $i");
    check(rc.kind === "exit" && rc.code === 0 && rc.stdout === "past 100001\n",
      `with bash.commands and bash.loop_iterations off, a run past just-bash's 100,000-command and 100,000-iteration defaults isn't stopped (G3: ${Math.round(performance.now() - t1)} ms on this runner) (${JSON.stringify(rc).slice(0, 200)})`);
  }
  r = await host.exec(PERSON, "echo fresh");
  check(r.kind === "exit" && r.stdout === "fresh\n", `and the next run works (${JSON.stringify(r)})`);
  ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  t0 = performance.now();
  r = await host.exec(PERSON, "i=0; while true; do echo $i >> n; i=$((i+1)); done", { signal: ac.signal });
  ms = performance.now() - t0;
  const n = (await opsOf(ws)).length;
  // (Stop latches the fence, so the loop's next append is refused: it ends within a request, abort or not)
  check(r.kind === "interrupted" && ms < 1500, `Stop during a loop of appends ends it at once (${Math.round(ms)} ms)`);
  await new Promise((res) => setTimeout(res, 300));
  check(r.kind === "interrupted" && (await opsOf(ws)).length === n, `Stop during a loop of appends: interrupted, and nothing admitted after it (${JSON.stringify(r).slice(0, 200)})`);
  // a shell that doesn't unwind (a stand-in that never answers): the worker is ended after the 2 s grace
  const { host: h2 } = await fresh("stop-grace", { start: (signal) => startShell(D.STAND, "/", { signal }).then((x) => x.shell) });
  ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  t0 = performance.now();
  r = await h2.exec(PERSON, JSON.stringify({ steps: [], report: "hang" }), { signal: ac.signal });
  ms = performance.now() - t0;
  check(r.kind === "interrupted" && ms >= STOP_GRACE_MS && ms < STOP_GRACE_MS + 600, `a shell that doesn't unwind within 2 s: its worker ended at the grace, interrupted (${JSON.stringify(r)}, ${Math.round(ms)} ms after a Stop at 300 ms)`);
  r = await h2.exec(PERSON, JSON.stringify({ steps: [], report: "exit" }));
  check(r.kind === "exit" && r.stdout === "[]", `and the next run gets a fresh worker (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- r2: Stop covers startup (CORR-BASH-S2-1, LIMIT-BASH-S2-1)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A start of the real shell after `delay` ms (or never), each shell counted: its exec calls and its end.
function counted(delay) {
  const c = { starts: 0, dispatched: 0, ended: 0, shells: [], signals: [] };
  // (this start ignores its signal, as a start that can't be cancelled would: the host must still end what comes)
  c.start = async (signal) => {
    c.starts++;
    c.signals.push(signal);
    if (delay === Infinity) await new Promise(() => {});
    await sleep(delay);
    const { shell } = await startShell(D.S, "/");
    const w = {
      S: shell.S, version: shell.version, hostReq: shell.hostReq,
      get state() { return shell.state; },
      exec: (...a) => { c.dispatched++; return shell.exec(...a); },
      configure: (i) => shell.configure(i),
      terminate: () => { c.ended++; shell.terminate(); },
    };
    c.shells.push(w);
    return w;
  };
  return c;
}
async function startup(check) {
  check(HOST_GRACE === STOP_GRACE_MS, `the host's Stop grace is r3 §4.3's 2 s (${HOST_GRACE} ms)`);
  const stopAt = (ms) => { const ac = new AbortController(); setTimeout(() => ac.abort(), ms); return ac.signal; };
  // a start that never answers: settled at the grace, nothing dispatched
  {
    const c = counted(Infinity);
    const { host } = await fresh("start-never", { start: c.start });
    const t0 = performance.now();
    const r = await host.exec(PERSON, "echo never", { signal: stopAt(300) });
    const ms = performance.now() - t0;
    check(r.kind === "interrupted" && c.dispatched === 0 && ms >= 300 + STOP_GRACE_MS - 50 && ms < 300 + STOP_GRACE_MS + 600, `Stop during a start that never answers: interrupted at the grace, nothing dispatched (${JSON.stringify(r)}, ${Math.round(ms)} ms, ${c.dispatched} dispatched)`);
    check(c.signals.length === 1 && c.signals[0].aborted, `...and its start's signal is aborted at the grace (${c.signals.map((x) => x.aborted)})`);
  }
  // a real start whose worker never says ready: the grace cancels it, and its worker is ended (the page's
  // count of live workers); the next run's start is another, with its own signal, and runs
  {
    const signals = [];
    const start = (signal) => (signals.push(signal), startShell(signals.length === 1 ? D.NEVER : D.S, "/", { signal }).then((x) => x.shell));
    const { host } = await fresh("start-never-real", { start });
    const before = { ...window.workers };
    let r = await host.exec(PERSON, "echo never", { signal: stopAt(300) });
    await sleep(100);
    const after = { ...window.workers };
    check(r.kind === "interrupted" && signals[0].aborted && after.made === before.made + 1 && after.live === before.live,
      `Stop during a real start that never gets ready: interrupted at the grace, its signal aborted, its worker ended (${JSON.stringify(r)}, workers ${JSON.stringify(before)} -> ${JSON.stringify(after)})`);
    r = await host.exec(PERSON, "echo next");
    check(r.kind === "exit" && r.stdout === "next\n" && signals.length === 2 && !signals[1].aborted && window.workers.live === after.live + 1,
      `the next run starts a fresh worker, its own signal untouched by the first's abort (${JSON.stringify(r)}, ${signals.map((x) => x.aborted)})`);
    host.endShell("the case is over");
    check(window.workers.live === after.live, `and ending it ends that worker (${window.workers.live} live)`);
  }
  // a real start whose fetch never answers: the grace cancels it, and the fetch is closed (the server's count)
  {
    const { host } = await fresh("start-hang", { start: (signal) => startShell(D.HANG, "/", { signal }).then((x) => x.shell) });
    const before = { ...window.workers };
    const r = await host.exec(PERSON, "echo hang", { signal: stopAt(300) });
    let h = null;
    for (let i = 0; i < 40; i++) {
      h = await (await fetch("/hang-state")).json();
      if (h.open === 0) break;
      await sleep(50);
    }
    check(r.kind === "interrupted" && h.total === 1 && h.open === 0 && window.workers.made === before.made,
      `Stop during a start whose fetch never answers: interrupted, the fetch closed, no worker made (${JSON.stringify(r)}, ${JSON.stringify(h)})`);
  }
  // a start that answers after the grace: settled at the grace; the late worker is ended when it comes, never installed
  {
    const c = counted(3000);
    const { host } = await fresh("start-late", { start: c.start });
    const t0 = performance.now();
    let r = await host.exec(PERSON, "echo late", { signal: stopAt(300) });
    const ms = performance.now() - t0;
    check(r.kind === "interrupted" && c.dispatched === 0 && ms < 300 + STOP_GRACE_MS + 600, `Stop during a start that comes late: interrupted at the grace (${Math.round(ms)} ms)`);
    await sleep(3500 - ms);
    check(c.shells.length === 1 && c.ended === 1 && c.shells[0].state === "closed" && c.dispatched === 0, `the late worker is ended when it comes, and runs nothing (${c.ended} ended, ${c.dispatched} dispatched)`);
    r = await host.exec(PERSON, "echo next");
    check(r.kind === "exit" && r.stdout === "next\n" && c.starts === 2, `the next run starts a fresh shell (${c.starts} starts)`);
  }
  // a start that answers within the grace: settled as it comes, not dispatched; that worker is ended
  {
    const c = counted(800);
    const { host } = await fresh("start-within", { start: c.start });
    const t0 = performance.now();
    const r = await host.exec(PERSON, "echo within", { signal: stopAt(300) });
    const ms = performance.now() - t0;
    check(r.kind === "interrupted" && c.dispatched === 0 && c.ended === 1 && ms < 1500, `Stop during a start that answers within the grace: interrupted when it comes, nothing dispatched, its worker ended (${Math.round(ms)} ms)`);
  }
  // an already-aborted signal: nothing started at all
  {
    const c = counted(0);
    const { host } = await fresh("start-aborted", { start: c.start });
    const ac = new AbortController();
    ac.abort();
    const r = await host.exec(PERSON, "echo x", { signal: ac.signal });
    check(r.kind === "interrupted" && c.starts === 0 && c.dispatched === 0, `an already-aborted Stop: interrupted, no start (${c.starts} starts)`);
  }
}

// ---------------------------------------------------------------- r2: the fence per workspace verb (CORR-BASH-S2-2)
// "After its admit": the hook wraps the verb's admit so Stop comes once the verb is admitted, while it runs.
const afterAdmit = (opts, then) => {
  const orig = opts.admit;
  opts.admit = (c) => { orig(c); then(c); };
};
async function fence(check) {
  const hooks = {};
  const { ws, host } = await fresh("fence", { wrap: hookable(hooks) });
  let run;
  // finalization: Stop during the first pending commit: that one finishes, the second is never made
  hooks.create = (p, o) => { if (p === "/a") { delete hooks.create; afterAdmit(o, () => run.stop()); } };
  run = host.run(PERSON);
  let r = await run.invoke("true > a; true > b");
  check(r.kind === "interrupted" && (await ws.stat("/a")) && !(await ws.stat("/b")) && same(r.ops.map((x) => x.path), ["/a"]), `Stop in the first pending commit: /a (admitted) committed, /b not, typed (${JSON.stringify(r)})`);
  // Stop during the last pending commit: it finishes, and the outcome is still typed, never ordinary
  hooks.create = (p, o) => { if (p === "/c") { delete hooks.create; afterAdmit(o, () => run.stop()); } };
  run = host.run(PERSON);
  r = await run.invoke("true > c");
  check(r.kind === "interrupted" && (await ws.stat("/c")), `Stop during the last pending commit: committed, and typed (${JSON.stringify(r)})`);
  // cp -r stopped in its mkdir: the mkdir finishes, no duplicate follows
  await ws.mkdir("/src");
  await ws.create("/src/x", { content: enc("x") });
  await ws.create("/src/y", { content: enc("y") });
  hooks.mkdir = (p, o) => { if (p === "/dst") { delete hooks.mkdir; afterAdmit(o, () => run.stop()); } };
  run = host.run(PERSON);
  r = await run.invoke("cp -r src dst; echo after > after");
  check(r.kind === "interrupted" && (await ws.stat("/dst")) && !(await ws.stat("/dst/x")) && !(await ws.stat("/dst/y")) && !(await ws.stat("/after")), `cp -r stopped in its mkdir: no duplicate after it (${JSON.stringify(r.ops)})`);
  // the flush before a mv: Stop in it, the mv never happens
  hooks.create = (p, o) => { if (p === "/f") { delete hooks.create; afterAdmit(o, () => run.stop()); } };
  run = host.run(PERSON);
  r = await run.invoke("true > f; mv f g");
  check(r.kind === "interrupted" && (await ws.stat("/f")) && !(await ws.stat("/g")), `Stop in the flush before mv: the mv never happens (${JSON.stringify(r.ops)})`);
  // Stop during cp -r's preflight walk: nothing copied
  hooks.list = (p) => { if (p === "/src") { delete hooks.list; run.stop(); } };
  run = host.run(PERSON);
  r = await run.invoke("cp -r src dst2");
  check(r.kind === "interrupted" && !(await ws.stat("/dst2")), `Stop during cp -r's walk: nothing copied (${JSON.stringify(r)})`);
  // a request waiting for the workspace's lock when Stop comes does nothing once it gets it
  let release;
  const held = ws.locked(() => new Promise((res) => (release = res)));
  run = host.run(PERSON);
  const going = run.invoke("echo x > waited");
  await sleep(400);
  run.stop();
  await sleep(100);
  release();
  await held;
  r = await going;
  check(r.kind === "interrupted" && !(await ws.stat("/waited")), `a verb waiting for the lock when Stop comes changes nothing (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- r2: document reads (F10; CORR-BASH-S2-3, LIMIT-BASH-S2-2, D3-1)
async function documents(check) {
  // the serializer: exactly JSON.stringify(v, null, 1) + "\n", and it stops at the cap
  const docs = [{ cells: [{ cell_type: "code", source: "print('é')", outputs: [] }], metadata: { k: [1, 2.5, null, true, "x\ny"] } }, { title: "b", nodes: [], empty: {}, list: [] }, { a: undefined, b: () => 1, c: [undefined, 1], d: new Date(0) }];
  for (const d of docs) check(new TextDecoder().decode(boundedJson(d, 1e6)) === JSON.stringify(d, null, 1) + "\n", `boundedJson is JSON.stringify(v, null, 1) + "\\n": ${JSON.stringify(d).slice(0, 60)}`);
  let reads = 0;
  const big = { cells: Array.from({ length: 2000 }, (_, i) => ({ cell_type: "code", source: "x".repeat(100) + i })) };
  const counting = new Proxy(big.cells, { get(t, k) { if (typeof k === "string" && /^\d+$/.test(k)) reads++; return t[k]; } });
  let err = null;
  try { boundedJson({ cells: counting }, 2000); } catch (e) { err = e; }
  check(err instanceof TooLarge && reads > 0 && reads < 50, `over the cap, the walk stops there: ${reads} of 2000 cells read before TooLarge`);
  // a document over the shell's read cap is a limit (step 3: bash.read_bytes, row 4), never read out whole
  const { ws, host } = await fresh("documents", { readBytes: 2000 });
  await ws.create("/nb.ipynb", { content: big });
  // (and its whole text is never made: no JSON.stringify in the page produces more than a cell's worth meanwhile)
  const stringify = JSON.stringify;
  let longest = 0;
  JSON.stringify = function (...a) { const t = stringify.apply(this, a); if (typeof t === "string") longest = Math.max(longest, t.length); return t; };
  let r;
  try {
    r = await host.exec(PERSON, "wc -c < nb.ipynb");
  } finally {
    JSON.stringify = stringify;
  }
  check(r.kind === "limit" && r.key === "read_bytes" && r.value === 2000 && r.code === 125 && longest < 2000, `a notebook over the read cap isn't read, nor serialized whole: bash.read_bytes, typed (the longest JSON text made meanwhile: ${longest} chars) (${JSON.stringify(r).slice(0, 200)})`);
  // (the host's own answer to the read, through the stand-in: EDQUOT, the run latched at row 4)
  const { ws: w1, host: h1 } = await fresh("documents-cap", { readBytes: 2000, start: (signal) => startShell(D.STAND, "/", { signal }).then((x) => x.shell) });
  await w1.create("/nb.ipynb", { content: big });
  r = await h1.run(PERSON).invoke(JSON.stringify({ steps: [{ op: "read", args: ["/nb.ipynb"] }], report: "exit" }));
  check(r.kind === "limit" && r.key === "read_bytes", `the host answers a read of it with the limit, and the run ends typed (${JSON.stringify(r)})`);
  await ws.create("/small.board.json", { content: { title: "s", nodes: [] } });
  r = await host.exec(PERSON, "cat small.board.json");
  check(r.code === 0 && r.stdout === JSON.stringify((await ws.read("/small.board.json")).content, null, 1) + "\n", `a board under the cap reads as its JSON text (${JSON.stringify(r).slice(0, 160)})`);
  // revoked between the host's stat and the document's read: no bytes, row 3
  const hooks = {};
  const { ws: w2, host: h2 } = await fresh("documents-race", { wrap: hookable(hooks) });
  const A = await w2.mkdir("/A");
  await w2.create("/A/nb.ipynb", { content: { cells: [{ cell_type: "code", source: "SECRET" }] } });
  let live = "ok";
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => live };
  hooks.read = (p) => { if (p === "/A/nb.ipynb") { delete hooks.read; live = "revoked"; } };
  r = await h2.exec(g, "cat /A/nb.ipynb");
  check(r.kind === "unavailable" && r.row === 3 && !JSON.stringify(r).includes("SECRET"), `revoked between the stat and the read: row 3, no bytes (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- cp of notebooks and boards
// cp and cp -r copy a notebook or a board as the file browser's Duplicate does: each measured first (one locked read,
// bound to the walk, its JSON's bytes counted up to the smallest room left), then duplicated under a snapshot of the
// record measured, written_bytes charged with that size.
async function cpDocuments(check) {
  const sizeOf = async (ws, p) => boundedJson((await ws.read(p)).content, 2 ** 30).length;
  // boundedJsonSize: boundedJson's length, for every shape boundedJson's cases use; the same cap, inclusive; a number
  {
    const shapes = [{ cells: [{ cell_type: "code", source: "print('é')", outputs: [] }], metadata: { k: [1, 2.5, null, true, "x\ny"] } }, { title: "b", nodes: [], empty: {}, list: [] }, { a: undefined, b: () => 1, c: [undefined, 1], d: new Date(0) }, { cells: Array.from({ length: 50 }, (_, i) => ({ cell_type: "code", source: "x".repeat(100) + i })) }, "s", 1, null, [], ["😀"]];
    for (const v of shapes) {
      const n = boundedJson(v, 2 ** 30).length, m = boundedJsonSize(v, 2 ** 30);
      let under = null;
      try { boundedJsonSize(v, n - 1); } catch (e) { under = e; }
      check(typeof m === "number" && m === n && boundedJsonSize(v, n) === n && under instanceof TooLarge, `boundedJsonSize is boundedJson's length (${m} vs ${n}), passes at that cap and is refused one under: ${JSON.stringify(v)?.slice(0, 50)}`);
    }
  }
  // one notebook, one board: as Duplicate makes them (content, mode, provenance), one op, written_bytes its size
  {
    const { ws, host } = await fresh("cpdocs-one");
    await ws.create("/nb.ipynb", { content: { cells: [{ cell_type: "code", source: "print(1)", outputs: [] }], metadata: { k: 1 } } });
    await ws.create("/b.board.json", { content: { title: "b", nodes: [] } });
    const strip = (c) => { const { id: _i, rev: _r, updated: _u, ...x } = c ?? {}; return x; };
    const prov = async (e) => (e?.kind === "board" ? JSON.stringify(await ws.boardProvenance(e.ref)) : "");
    for (const [src, dst, ref] of [["/nb.ipynb", "/c.ipynb", "/ref.ipynb"], ["/b.board.json", "/c.board.json", "/ref.board.json"]]) {
      const size = await sizeOf(ws, src);
      await ws.duplicate(src, ref);
      const run = host.run(PERSON);
      const r = await run.invoke(`cp ${src.slice(1)} ${dst.slice(1)}`);
      const a = await ws.read(dst), b = await ws.read(ref), sa = await ws.stat(dst), sb = await ws.stat(ref), led = run.ledger();
      const content = same(strip(a.content), strip(b.content)) || same({ ...strip(a.content), name: 0 }, { ...strip(b.content), name: 0 });
      check(r.kind === "exit" && r.code === 0 && sa.kind === sb.kind && sa.mode === sb.mode && same(sa.made, sb.made) && content && (await prov(sa)) === (await prov(sb)) && led.ops === 1 && led.written_bytes === size && same(r.ops.map((o) => `${o.verb} ${o.path} ${o.to}`), [`duplicate ${src} ${dst}`]),
        `cp of a ${sa?.kind}: as Duplicate makes it (content, mode, made, provenance), one op, written_bytes ${led.written_bytes} = its JSON's ${size} bytes (${show(r)})`);
    }
    // a destination that would change the kind (W1's words)
    for (const [cmd, words, gone] of [["cp nb.ipynb y.txt", "cp: cannot copy 'nb.ipynb': a notebook's copy must end in .ipynb, not 'y.txt'\n", "/y.txt"], ["cp b.board.json y.txt", "cp: cannot copy 'b.board.json': a board's copy must end in .board.json, not 'y.txt'\n", "/y.txt"], ["cp nb.ipynb y.board.json", "cp: cannot copy 'nb.ipynb': a notebook's copy must end in .ipynb, not 'y.board.json'\n", "/y.board.json"]]) {
      const r = await host.exec(PERSON, cmd);
      check(r.kind === "exit" && r.code === 1 && r.stderr === words && r.ops.length === 0 && !(await ws.stat(gone)), `${cmd}: refused in so many words, nothing made (${show(r)})`);
    }
    // the old refusal is gone from the host
    const src = await (await fetch("/host-bundle.js")).text();
    check(!src.includes("copy it in the file browser") && src.includes("edit it in its editor"), "the old words (\"copy it in the file browser\") are gone; write's (\"edit it in its editor\") stay");
  }
  // cp of one document past both read_bytes and the room in written_bytes: refused by the smaller, named, nothing copied
  {
    const { ws } = await fresh("cpdocs-one-caps");
    await ws.create("/big.ipynb", { content: { cells: Array.from({ length: 20 }, () => ({ cell_type: "code", source: "z".repeat(40), outputs: [] })) } });
    await ws.create("/big.board.json", { content: { title: "z".repeat(800), nodes: [] } });
    for (const p of ["/big.ipynb", "/big.board.json"]) {
      const S = await sizeOf(ws, p), to = p.replace("big", "copy");
      for (const [key, opts] of [["written_bytes", { readBytes: S - 1, bash: { written_bytes: S - 10 } }], ["read_bytes", { readBytes: S - 10, bash: { written_bytes: S - 1 } }]]) {
        const host = new ShellHost(ws, (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), opts);
        const run = host.run(PERSON);
        const r = await run.invoke(`cp ${p.slice(1)} ${to.slice(1)}`);
        check(typed(r, key) && !(await ws.stat(to)) && run.ledger().ops === 0 && run.ledger().written_bytes === 0,
          `cp of ${p.slice(1)} (${S} bytes) past both caps, ${key} the smaller room: refused naming ${key}, nothing copied (${show(r)})`);
        host.endShell("case done");
      }
    }
  }
  // a board's pictures (#1872): its copy gets its picture files, each charged on its own (one op and its bytes);
  // counted before anything is copied, so a limit they'd pass refuses the copy with nothing made; one the copy
  // can't get (no file for a name the document gives) is said, as cp's error, once the rest is copied
  {
    const png = (fill, n) => { const u = new Uint8Array(n).fill(fill); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return u; };
    const N3 = "i" + "c3".repeat(16);
    // (each picture named by its content, as a board names it: a file is copied only if its bytes are its name's)
    const nm = async (u) => "i" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", u)).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const U = [null, png(1, 100), png(2, 250), png(3, 120), png(4, 90), png(5, 80), png(6, 90), png(7, 70), png(8, 60)];
    const M = [null]; for (let i = 1; i < U.length; i++) M.push(await nm(U[i]));
    const N1 = M[1], N2 = M[2];
    const board = async (ws, p, names) => {
      const e = await ws.create(p, { content: { title: "pics", nodes: [], images: Object.fromEntries(names.map((n) => [n, { w: 1, h: 1 }])) } });
      return e.ref;
    };
    const { ws, host } = await fresh("cpdocs-pics");
    const ref = await board(ws, "/p.board.json", [N1, N2]);
    await ws.create(`/Attachments/board-${ref}/${N1}.png`, { content: U[1] });
    await ws.create(`/Attachments/board-${ref}/${N2}.png`, { content: U[2] });
    const size = await sizeOf(ws, "/p.board.json");
    let run = host.run(PERSON);
    let r = await run.invoke("cp p.board.json q.board.json");
    let led = run.ledger();
    const q = await ws.stat("/q.board.json");
    const got = q ? (await ws.list(`/Attachments/board-${q.ref}`).catch(() => [])).map((e) => e.path).sort() : [];
    check(r.kind === "exit" && r.code === 0 && same(got, [`/Attachments/board-${q?.ref}/${N1}.png`, `/Attachments/board-${q?.ref}/${N2}.png`].sort()) && led.ops === 3 && led.written_bytes === size + 350,
      `cp of a board with two pictures: both copied to its copy's folder, each charged: ops 3, written_bytes ${led.written_bytes} = ${size} + 100 + 250 (${show(r)}; ${JSON.stringify(led)}; ${JSON.stringify(got)})`);
    for (const [key, bash] of [["ops", { ops: 2 }], ["written_bytes", { written_bytes: size + 349 }]]) {
      const h = new ShellHost(ws, (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), { bash });
      const run2 = h.run(PERSON);
      const r2 = await run2.invoke("cp p.board.json r.board.json");
      check(typed(r2, key) && !(await ws.stat("/r.board.json")) && run2.ledger().ops === 0 && run2.ledger().written_bytes === 0,
        `cp of that board with room for the board but not its pictures (${key}): refused before anything is copied (${show(r2)})`);
      h.endShell("case done");
    }
    // cp -r: the pictures in cp_entries, cp_bytes, ops and written_bytes too (each board's picture folder an entry)
    await ws.mkdir("/t2");
    const ref2 = await board(ws, "/t2/b.board.json", [M[3]]);
    await ws.create(`/Attachments/board-${ref2}/${M[3]}.png`, { content: U[3] });
    const s2 = await sizeOf(ws, "/t2/b.board.json");
    run = host.run(PERSON);
    r = await run.invoke("cp -r t2 t3");
    led = run.ledger();
    const c2 = await ws.stat("/t3/b.board.json");
    check(r.kind === "exit" && r.code === 0 && !!c2 && !!(await ws.stat(`/Attachments/board-${c2.ref}/${M[3]}.png`)) && led.cp_entries === 2 + 2 && led.cp_bytes === s2 + 120 && led.written_bytes === s2 + 120 && led.ops === 3,
      `cp -r of a folder with a board and its picture: copied; cp_entries ${led.cp_entries}, cp_bytes = written_bytes = ${s2} + 120, ops ${led.ops} (${show(r)}; ${JSON.stringify(led)})`);
    // a name with no file: the copy is made, and cp says what it lacks
    const ref3 = await board(ws, "/m.board.json", [M[4], N3]);
    await ws.create(`/Attachments/board-${ref3}/${M[4]}.png`, { content: U[4] });
    r = await host.exec(PERSON, "cp m.board.json n.board.json; echo rc=$?");
    const n = await ws.stat("/n.board.json");
    check(!!n && !!(await ws.stat(`/Attachments/board-${n.ref}/${M[4]}.png`)) && /rc=1/.test(r.stdout) && /without 1 of its pictures/.test(r.stderr),
      `cp of a board one of whose pictures has no file: copied with the other, and cp says one is missing, status 1 (${show(r)})`);
    // a picture the board keeps itself (an https: address, embedded data) isn't one its files must hold
    await ws.create("/s.board.json", { content: { title: "src", nodes: [], images: { ihttps: { w: 1, h: 1, src: "https://example.com/p.png" }, idata: { w: 1, h: 1, src: "data:image/png;base64,iVBORw0KGgo=" }, [N3]: { w: 1, h: 1 } } } });
    r = await host.exec(PERSON, "cp s.board.json s2.board.json; echo rc=$?");
    check(!!(await ws.stat("/s2.board.json")) && /rc=1/.test(r.stdout) && /without 1 of its pictures/.test(r.stderr),
      `cp of a board with an https: picture, an embedded one and one with neither a source nor a file: only the last is missing (${show(r)})`);
    // cp -r's picture budget, kept: ops at the exact boundary (mkdir, board, picture: 3) and one below; cp_entries
    // (file, folder, picture, picture folder: 4) one below; cp_bytes one below; refused, nothing made
    for (const [what, bash, key] of [["ops 3", { ops: 3 }, null], ["ops 2", { ops: 2 }, "ops"], ["cp_entries 3", { cp_entries: 3 }, "cp_entries"], ["cp_bytes one short", { cp_bytes: s2 + 119 }, "cp_bytes"], ["written_bytes one short", { written_bytes: s2 + 119 }, "written_bytes"]]) {
      const h = new ShellHost(ws, (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), { bash });
      const run2 = h.run(PERSON), dst = "/t" + what.replace(/\W+/g, "");
      const r2 = await run2.invoke(`cp -r t2 ${dst.slice(1)}`);
      const made = await ws.stat(dst);
      check(key === null ? r2.kind === "exit" && r2.code === 0 && !!made && run2.ledger().ops === 3 : typed(r2, key) && !made && run2.ledger().ops === 0,
        `cp -r of a board with a picture, ${what}: ${key === null ? "copied, at the exact boundary" : "refused naming " + key + ", nothing made"} (${show(r2)}; ${JSON.stringify(run2.ledger())})`);
      h.endShell("case done");
    }
    // the pictures copied are those measured: one grown after the measurement, refused (ECONFLICT) with nothing
    // copied; one whose file appeared after it, not copied (not charged) and said missing
    {
      const gref = await board(ws, "/g.board.json", [M[5]]);
      await ws.create(`/Attachments/board-${gref}/${M[5]}.png`, { content: U[5] });
      const h = new ShellHost(hookable({ duplicate: async () => { await ws.write(`/Attachments/board-${gref}/${M[5]}.png`, png(5, 160)); } })(ws), (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const run2 = h.run(PERSON);
      const r2 = await run2.invoke("cp g.board.json g2.board.json");
      check(r2.kind === "exit" && r2.code === 1 && /changed/.test(r2.stderr) && !(await ws.stat("/g2.board.json")) && run2.ledger().written_bytes === 0, `a picture grown after cp measured it: refused, nothing copied (${show(r2)})`);
      h.endShell("case done");
      const lref = await board(ws, "/l.board.json", [M[6]]);
      const h2 = new ShellHost(hookable({ duplicate: async () => { await ws.create(`/Attachments/board-${lref}/${M[6]}.png`, { content: U[6] }); } })(ws), (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const run3 = h2.run(PERSON);
      const r3 = await run3.invoke("cp l.board.json l2.board.json");
      const l2 = await ws.stat("/l2.board.json");
      check(r3.kind === "exit" && r3.code === 1 && /without 1 of its pictures/.test(r3.stderr) && !!l2 && !(await ws.stat(`/Attachments/board-${l2.ref}/${M[6]}.png`)) && run3.ledger().ops === 1,
        `a picture file that appeared after cp measured the board: not copied, not charged, said missing (${show(r3)}; ${JSON.stringify(run3.ledger())})`);
      h2.endShell("case done");
    }
    // a same-size rewrite of a picture after duplicate's check and before its read (the same file, the same size, a
    // new revision, other bytes): refused (ECONFLICT), never a copy that would show the picture missing
    {
      const U9 = png(9, 64), M9 = await nm(U9);
      const xref = await board(ws, "/x.board.json", [M9]);
      const pic = `/Attachments/board-${xref}/${M9}.png`;
      await ws.create(pic, { content: U9 });
      const v = Object.create(ws);
      let done = false;
      v.readUpTo = async function (p, ...rest) { if (p === pic && !done) { done = true; await ws.write(pic, png(10, 64)); } return ws.readUpTo.apply(this, [p, ...rest]); };
      const h = new ShellHost(v, (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const r2 = await h.exec(PERSON, "cp x.board.json x2.board.json; echo rc=$?");
      const x2 = await ws.stat("/x2.board.json");
      check(done && /rc=1/.test(r2.stdout) && /changed/.test(r2.stderr) && !/without/.test(r2.stderr) && !(x2 && (await ws.stat(`/Attachments/board-${x2.ref}/${M9}.png`))),
        `a same-size rewrite of a picture between duplicate's check and its read: refused (ECONFLICT), the picture not copied (${show(r2)})`);
      h.endShell("case done");
    }
    // a same-size picture replaced (a new file under the same name) after cp measured it: refused, nothing copied
    {
      const fref = await board(ws, "/f.board.json", [M[5]]);
      const fpic = `/Attachments/board-${fref}/${M[5]}.png`;
      await ws.create(fpic, { content: U[5] });
      const h = new ShellHost(hookable({ duplicate: async () => { await ws.remove(fpic); await ws.create(fpic, { content: png(9, 80) }); } })(ws), (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const run2 = h.run(PERSON);
      const r2 = await run2.invoke("cp f.board.json f2.board.json");
      check(r2.kind === "exit" && r2.code === 1 && /changed/.test(r2.stderr) && !(await ws.stat("/f2.board.json")) && run2.ledger().written_bytes === 0, `a same-size picture replaced after cp measured it: refused, nothing copied (${show(r2)})`);
      h.endShell("case done");
    }
    // a revocation or a fence exactly at a picture's admit: the typed outcome (unavailable, row 3; interrupted, row 1),
    // the board already made, no picture committed (kept from the tests review)
    for (const mode of ["revoke", "fence"]) {
      const { ws: w2 } = await fresh("pics-admit-" + mode);
      const pu = png(4, 60), pn = await nm(pu);
      const aa = await w2.mkdir("/AA");
      const e = await w2.create("/AA/a.board.json", { content: { title: "admit", nodes: [], images: { [pn]: { w: 1, h: 1 } } } });
      await w2.create(`/Attachments/board-${e.ref}/${pn}.png`, { content: pu });
      const att = await w2.stat("/Attachments");
      let live = "ok", hits = 0, run2;
      const v = Object.create(w2);
      v.duplicate = async function (p, to, o) {
        const pa = o.pictures.admit;
        return w2.duplicate.call(this, p, to, { ...o, pictures: { ...o.pictures, admit: (bytes) => { const a = pa(bytes); return (c) => { if (!hits++) { if (mode === "revoke") live = "revoked"; else run2.latch({ row: 1 }); } a(c); }; } } });
      };
      const h = new ShellHost(v, (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const g = { kind: "grant", actor: "agent:test", folders: new Set([aa.fid, att.fid]), write: true, live: () => live };
      run2 = h.run(mode === "revoke" ? g : PERSON);
      const answer = await run2.invoke("cp /AA/a.board.json /AA/b.board.json");
      const b = await w2.stat("/AA/b.board.json");
      const files = b ? await w2.list(`/Attachments/board-${b.ref}`).catch(() => []) : [];
      check(hits === 1 && !!b && files.length === 0 && run2.ledger().ops === 1 && (mode === "revoke" ? answer.kind === "unavailable" && answer.row === 3 : answer.kind === "interrupted" && answer.row === 1),
        `a ${mode === "revoke" ? "revocation" : "fence"} exactly at a picture's admit: the typed outcome, the board made, no picture committed (${show(answer)})`);
      h.endShell("case done");
    }
    // one cp's missing pictures are its own: a cp -r that loses a picture and then fails (a later board's picture
    // changed), followed by a whole cp in the same run, which says nothing missing
    {
      await ws.mkdir("/w");
      await board(ws, "/w/a.board.json", [N3]);
      const zref = await board(ws, "/w/z.board.json", [M[7]]);
      await ws.create(`/Attachments/board-${zref}/${M[7]}.png`, { content: U[7] });
      await ws.create("/plain.board.json", { content: { title: "plain", nodes: [] } });
      let k = 0;
      const h = new ShellHost(hookable({ duplicate: async () => { if (++k === 2) await ws.write(`/Attachments/board-${zref}/${M[7]}.png`, png(7, 75)); } })(ws), (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), {});
      const run2 = h.run(PERSON);
      const r2 = await run2.invoke("cp -r w w2; echo rc1=$?; cp plain.board.json plain2.board.json; echo rc2=$?");
      check(r2.kind === "exit" && /rc1=1/.test(r2.stdout) && /rc2=0/.test(r2.stdout) && !/without/.test(r2.stderr) && !!(await ws.stat("/plain2.board.json")),
        `a cp -r that lost a picture and then failed, then a whole cp: the later cp says nothing missing (${show(r2)})`);
      h.endShell("case done");
    }
    // a picture copy's own admission refused (outside the agent's grant): the refusal as it is, never "missing"
    {
      const A = await ws.mkdir("/AA");
      const aref = await board(ws, "/AA/p.board.json", [M[8]]);
      await ws.create(`/Attachments/board-${aref}/${M[8]}.png`, { content: U[8] });
      const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => "ok" };
      const r2 = await host.exec(g, "cp /AA/p.board.json /AA/q.board.json; echo rc=$?");
      check(/rc=1/.test(r2.stdout) && /Permission denied/.test(r2.stderr) && !/without/.test(r2.stderr), `a picture copy outside the agent's grant: refused as such (Permission denied), not said missing (${show(r2)})`);
    }
  }
  // cp -r: a tree of files, folders, a notebook and a board, every entry copied; the ledger charged with the documents'
  // sizes, checked against boundedJson's own
  {
    const { ws, host } = await fresh("cpdocs-tree");
    await ws.mkdir("/t/s");
    await ws.create("/t/a", { content: enc("abc") });
    await ws.create("/t/s/nb.ipynb", { content: { cells: [{ cell_type: "code", source: "1", outputs: [] }] } });
    await ws.create("/t/b.board.json", { content: { title: "t", nodes: [] } });
    const B = 3 + (await sizeOf(ws, "/t/s/nb.ipynb")) + (await sizeOf(ws, "/t/b.board.json")), F = 3, D = 2;
    const run = host.run(PERSON);
    const r = await run.invoke("cp -r t u");
    const led = run.ledger();
    check(r.kind === "exit" && r.code === 0 && (await read(ws, "/u/a")) === "abc" && (await ws.stat("/u/s/nb.ipynb"))?.kind === "notebook" && (await ws.stat("/u/b.board.json"))?.kind === "board" && same((await ws.read("/u/s/nb.ipynb")).content.cells, (await ws.read("/t/s/nb.ipynb")).content.cells) && led.ops === F + D && led.cp_entries === F + D && led.cp_bytes === B && led.written_bytes === B,
      `cp -r of a tree with a notebook and a board: all copied; ops = cp_entries = ${F + D}, cp_bytes = written_bytes = ${B} (${show(r)}; ${JSON.stringify(led)})`);
  }
  // the preflight: one read per document, in path order, never two at once, the first over the smallest room refusing
  // the copy with no later read and nothing copied
  {
    const { ws } = await fresh("cpdocs-pre");
    await ws.mkdir("/p");
    await ws.create("/p/a", { content: enc("abc") });
    await ws.create("/p/n1.ipynb", { content: { cells: [] } });
    await ws.create("/p/n2.ipynb", { content: { cells: Array.from({ length: 20 }, () => ({ cell_type: "code", source: "y".repeat(40), outputs: [] })) } });
    await ws.create("/p/z.board.json", { content: { title: "z", nodes: [] } });
    const n1 = await sizeOf(ws, "/p/n1.ipynb"), n2 = await sizeOf(ws, "/p/n2.ipynb"), z = await sizeOf(ws, "/p/z.board.json");
    let k = 0;
    const attempt = async (opts, hooks = {}) => {
      const log = { reads: [], active: 0, max: 0 };
      const view = (w) => {
        const v = hookable(hooks)(w), inner = v.read;
        v.read = async function (...a) { log.reads.push(a[0]); log.max = Math.max(log.max, ++log.active); try { return await inner.apply(this, a); } finally { log.active--; } };
        return v;
      };
      const host = new ShellHost(view(ws), (signal) => startShell(D.S, "/", { signal }).then((x) => x.shell), opts);
      const run = host.run(PERSON), to = `/q${++k}`;
      const r = await run.invoke(`cp -r p ${to.slice(1)}`);
      const out = { r, to, log, led: run.ledger(), made: !!(await ws.stat(to)) };
      host.endShell("case done");
      return out;
    };
    let x = await attempt({});
    check(x.r.code === 0 && same(x.log.reads, ["/p/n1.ipynb", "/p/n2.ipynb", "/p/z.board.json"]) && x.log.max === 1 && x.led.written_bytes === 3 + n1 + n2 + z,
      `cp -r reads each document exactly once, in path order, one at a time (${JSON.stringify(x.log)}; ${JSON.stringify(x.led)})`);
    for (const [what, opts, key, reads] of [
      ["cp_bytes room smaller than the first document", { bash: { cp_bytes: 3 + n1 - 1 } }, "cp_bytes", ["/p/n1.ipynb"]],
      ["written_bytes room smaller than the first document", { bash: { written_bytes: 3 + n1 - 1 } }, "written_bytes", ["/p/n1.ipynb"]],
      ["cp_bytes room ending inside the second document", { bash: { cp_bytes: 3 + n1 + n2 - 1 } }, "cp_bytes", ["/p/n1.ipynb", "/p/n2.ipynb"]],
      ["a document past read_bytes (the first exactly at it)", { readBytes: n1 }, "read_bytes", ["/p/n1.ipynb", "/p/n2.ipynb"]],
    ]) {
      x = await attempt(opts);
      check(typed(x.r, key) && same(x.log.reads, reads) && !x.made && x.led.ops === 0 && x.led.cp_entries === 0 && x.led.cp_bytes === 0 && x.led.written_bytes === 0,
        `${what}: refused there, typed ${key}, no later read, nothing copied (${show(x.r)}; ${JSON.stringify(x.log.reads)}; ${JSON.stringify(x.led)})`);
    }
    x = await attempt({ bash: { cp_bytes: 3 + n1 + n2 + z } });
    check(x.r.code === 0 && x.led.cp_bytes === 3 + n1 + n2 + z, `cp_bytes exactly the total: copied (${show(x.r)}; ${JSON.stringify(x.led)})`);
    // a document replaced between the walk and its read: ECONFLICT before anything is copied
    let once = 0;
    x = await attempt({}, { read: async (p) => { if (p === "/p/n2.ipynb" && !once++) { await ws.remove(p); await ws.create(p, { content: { cells: [] } }); } } });
    check(x.r.kind === "exit" && x.r.code === 1 && /\/p\/n2\.ipynb: changed during the copy/.test(x.r.stderr) && !x.made && x.led.ops === 0 && x.led.cp_entries === 0 && same(x.log.reads, ["/p/n1.ipynb", "/p/n2.ipynb"]),
      `a document replaced between the walk and its read: ECONFLICT, nothing copied, no later read (${show(x.r)}; ${JSON.stringify(x.log.reads)})`);
    // a document edited between its measurement and its duplicate: ECONFLICT at that duplicate, earlier copies kept,
    // nothing after it
    const e1 = await ws.read("/p/n1.ipynb");
    once = 0;
    x = await attempt({}, { duplicate: async (p) => { if (p === "/p/n1.ipynb" && !once++) { const c = await ws.read(p); await ws.write(p, { cells: [{ cell_type: "code", source: "edited", outputs: [] }] }, { base: c.rev }); } } });
    check(x.r.kind === "exit" && x.r.code === 1 && /\/p\/n1\.ipynb: changed during the copy/.test(x.r.stderr) && x.made && (await read(ws, `${x.to}/a`)) === "abc" && !(await ws.stat(`${x.to}/n1.ipynb`)) && !(await ws.stat(`${x.to}/n2.ipynb`)) && !(await ws.stat(`${x.to}/z.board.json`)) && same(x.r.ops.map((o) => `${o.verb} ${o.path}`), [`mkdir ${x.to}`, "duplicate /p/a"]),
      `a document edited after its measurement: ECONFLICT at its duplicate, the copies before it kept, nothing after (${show(x.r)}; ${JSON.stringify(x.r.ops)})`);
    void e1;
    // the same, a record-only edit of a board (its size unchanged)
    once = 0;
    x = await attempt({}, { duplicate: async (p) => { if (p === "/p/z.board.json" && !once++) { const c = await ws.read(p); await ws.write(p, c.content, { base: c.rev }); } } });
    check(x.r.code === 1 && /\/p\/z\.board\.json: changed during the copy/.test(x.r.stderr) && (await ws.stat(`${x.to}/n2.ipynb`)) && !(await ws.stat(`${x.to}/z.board.json`)),
      `a board saved again unchanged after its measurement (a new record revision): ECONFLICT at its duplicate (${show(x.r)})`);
  }
  // grants: a document outside the grant refuses the copy in the walk (no read); one inside is copied
  {
    const { ws, host } = await fresh("cpdocs-grant");
    const G = await ws.mkdir("/G");
    await ws.mkdir("/G/sub");
    await ws.mkdir("/H");
    await ws.create("/G/sub/nb.ipynb", { content: { cells: [] } });
    await ws.create("/H/nb.ipynb", { content: { cells: [] } });
    const g = { kind: "grant", actor: "agent:test", folders: new Set([G.fid]), write: true, live: () => "ok" };
    let r = await host.exec(g, "cp -r /H /G/h2");
    check(r.code !== 0 && !(await ws.stat("/G/h2")) && r.ops.length === 0, `a grant: a tree outside it, with a notebook, is refused, nothing made (${show(r)})`);
    r = await host.exec(g, "cp -r /G/sub /G/sub2; cp /G/sub/nb.ipynb /G/one.ipynb");
    check(r.code === 0 && (await ws.stat("/G/sub2/nb.ipynb"))?.kind === "notebook" && (await ws.stat("/G/one.ipynb"))?.kind === "notebook", `a grant: notebooks inside it are copied, by cp -r and cp (${show(r)})`);
    r = await host.exec(g, "cp /H/nb.ipynb /G/two.ipynb");
    check(r.code !== 0 && !(await ws.stat("/G/two.ipynb")), `a grant: a notebook outside it isn't copied (${show(r)})`);
  }
}

// ---------------------------------------------------------------- r2: liveness on every path, write and kind at the commit (CORR-BASH-S2-3)
async function liveness(check) {
  const hooks = {};
  const { ws, host } = await fresh("liveness", { wrap: hookable(hooks) });
  const A = await ws.mkdir("/A");
  let live = "ok", write = true;
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), get write() { return write; }, live: () => live };
  // the top's fast path: a revoked grant's `test -d /` is row 3
  live = "revoked";
  let r = await host.exec(g, "test -d / && echo y");
  check(r.kind === "unavailable" && r.row === 3, `stat of the top with a revoked grant: row 3 (${JSON.stringify(r)})`);
  // (one request at a time, through the stand-in: stat of the top, and exists of the top)
  for (const op of ["stat", "exists"]) {
    const { host: hs } = await fresh("liveness-" + op, { start: (signal) => startShell(D.STAND, "/", { signal }).then((x) => x.shell) });
    const gr = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => "revoked" };
    const q = await hs.run(gr).invoke(JSON.stringify({ steps: [{ op, args: ["/"] }], report: "exit" }));
    check(q.kind === "unavailable" && q.row === 3, `${op} of the top alone, with a revoked grant: row 3 (${JSON.stringify(q)})`);
  }
  // a pending path's fast path: revoked after the open, the next probe of it is row 3
  live = "ok";
  hooks.stat = (p, o) => { if (p === "/A/p") { delete hooks.stat; afterAdmit(o, () => (live = "revoked")); } };
  r = await host.exec(g, "true > /A/p; test -e /A/p && echo y");
  check(r.kind === "unavailable" && r.row === 3 && !(await ws.stat("/A/p")), `a pending path probed after a revocation: row 3, nothing committed (${JSON.stringify(r)})`);
  // write withdrawn between the open and the commit: refused at the commit
  live = "ok";
  hooks.create = (p) => { if (p === "/A/w") { delete hooks.create; write = false; } };
  r = await host.exec(g, "echo x > /A/w");
  check(r.kind === "exit" && r.code === 1 && r.stderr === "bash: /A/w: Read-only file system (this shell may only read)\n" && !(await ws.stat("/A/w")), `write withdrawn between the open and the commit: refused at the commit, once (${JSON.stringify(r)})`);
  write = true;
  // revoked at the final flush of a pending creation: row 3, not 5
  hooks.create = (p) => { if (p === "/A/z") { delete hooks.create; live = "revoked"; } };
  r = await host.exec(g, "true > /A/z");
  check(r.kind === "unavailable" && r.row === 3 && !(await ws.stat("/A/z")), `revoked at the final commit: row 3 (${JSON.stringify(r)})`);
  live = "ok";
  // a copy's source replaced after the walk: the duplicate's own admit refuses it
  await ws.mkdir("/A/src");
  await ws.create("/A/src/x", { content: enc("x") });
  hooks.duplicate = async (p) => { if (p === "/A/src/x") { delete hooks.duplicate; await ws.remove("/A/src/x"); await ws.mkdir("/A/src/x"); } };
  r = await host.exec(g, "cp -r /A/src /A/dst");
  check(r.kind === "exit" && r.code === 1 && !(await ws.stat("/A/dst/x")), `a copy's source replaced by a folder after the walk isn't duplicated (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- r2: listing filters only what is out of scope (D3-2, the sync client agent's note)
async function listing(check) {
  const hooks = {};
  const { ws, host } = await fresh("listing", { wrap: hookable(hooks) });
  const A = await ws.mkdir("/A");
  await ws.create("/A/one", { content: enc("1") });
  await ws.mkdir("/A/sub");
  await ws.create("/A/sub/two", { content: enc("2") });
  let live = "ok", fault = false;
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => { if (fault) throw new TypeError("a fault in the check"); return live; } };
  // revoked during the children's checks: row 3, never a shorter listing
  hooks.list = (p, o) => { delete hooks.list; afterAdmit(o, (c) => { if (c.role === "target") live = "revoked"; }); };
  let r = await host.exec(g, "ls /A");
  check(r.kind === "unavailable" && r.row === 3, `revoked during ls's child checks: row 3 (${JSON.stringify(r)})`);
  live = "ok";
  hooks.list = (p, o) => { delete hooks.list; afterAdmit(o, (c) => { if (c.role === "target") fault = true; }); };
  r = await host.exec(g, "ls /A");
  fault = false;
  check(r.kind === "unavailable" && r.row === 5, `a fault in ls's child checks: row 5 (${JSON.stringify(r)})`);
  // the same in cp -r's walk: and no destination made
  hooks.list = (p, o) => { delete hooks.list; afterAdmit(o, (c) => { if (c.role === "target") live = "revoked"; }); };
  r = await host.exec(g, "cp -r /A/sub /A/sub2");
  check(r.kind === "unavailable" && r.row === 3 && !(await ws.stat("/A/sub2")), `revoked during cp -r's walk: row 3, nothing made (${JSON.stringify(r)})`);
  live = "ok";
  hooks.list = (p, o) => { delete hooks.list; afterAdmit(o, (c) => { if (c.role === "target") fault = true; }); };
  r = await host.exec(g, "cp -r /A/sub /A/sub3");
  fault = false;
  check(r.kind === "unavailable" && r.row === 5 && !(await ws.stat("/A/sub3")), `a fault during cp -r's walk: row 5, nothing made (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- Tab's listing (plan-term-help-tab r3.1 §3, §5 H1-H6, H4b)
// ShellHost.complete: `ls`'s own checks, no invocation, no worker, nothing written, nothing carried across calls.
// Each case's line starts with its id ("H1: ..."), which the control runs (K*) compare.
async function completion(check) {
  const hooks = {};
  let starts = 0;
  const mutated = [];
  const spy = (ws) => {
    const v = hookable(hooks)(ws);
    for (const verb of ["write", "create", "mkdir", "rename", "duplicate", "remove"]) {
      const orig = v[verb];
      v[verb] = async function (...args) { mutated.push(verb); return orig.apply(this, args); };
    }
    return v;
  };
  const { ws, host } = await fresh("completion", { wrap: spy, start: (signal) => { starts++; return startShell(D.S, "/", { signal }).then((x) => x.shell); } });
  const A = await ws.mkdir("/A");
  await ws.create("/A/one", { content: enc("1") });
  await ws.mkdir("/A/sub");
  await ws.create("/A/nb.ipynb", { content: { cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 } });
  await ws.mkdir("/B");
  await ws.create("/B/secret", { content: enc("s") });
  let live = "ok";
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => live };
  const names = (r) => (r.entries ? r.entries.map((e) => e.name).sort().join(",") : JSON.stringify(r));
  mutated.length = 0;
  starts = 0;
  // H1: exactly what the shell's own ls lists, for the same principal and folders
  const lsOf = async (p) => { const r = await host.exec(g, `ls -1 ${p}`); return r.code === 0 ? r.stdout.trim().split("\n").filter(Boolean).sort().join(",") : `exit ${r.code}`; };
  const c1 = await host.complete(g, "/"), c2 = await host.complete(g, "/A"), c3 = await host.complete(g, "/B");
  const l1 = await lsOf("/"), l2 = await lsOf("/A"), l3 = await lsOf("/B");
  check(names(c1) === "A" && names(c1) === l1 && names(c2) === l2 && names(c2) === "nb.ipynb,one,sub" && !!c3.refused && l3.startsWith("exit"),
    `H1: complete() lists what ls lists (/ ${names(c1)} vs ${l1}; /A ${names(c2)} vs ${l2}; /B ${JSON.stringify(c3)} vs ${l3})`);
  check(JSON.stringify(c2.entries?.find((e) => e.name === "nb.ipynb")) === JSON.stringify({ name: "nb.ipynb", kind: "notebook" }) && c2.entries?.find((e) => e.name === "sub")?.kind === "folder",
    `H1k: the workspace's kinds kept for the colours (${JSON.stringify(c2.entries)})`);
  // H3: Tab's calls start no worker and change nothing: a host of its own on which nothing has run yet, so a call
  // that invoked the shell would have to start one
  let starts3 = 0;
  const mutated3 = [];
  const spy3 = (w) => { const v = Object.create(w); for (const verb of ["write", "create", "mkdir", "rename", "duplicate", "remove"]) v[verb] = async function (...a) { mutated3.push(verb); return w[verb].apply(this, a); }; return v; };
  const host3 = new ShellHost(spy3(ws), (signal) => { starts3++; return startShell(D.S, "/", { signal }).then((x) => x.shell); });
  for (let i = 0; i < 5; i++) { await host3.complete(g, "/A"); await host3.complete(PERSON, "/"); }
  check(starts3 === 0 && mutated3.length === 0 && host3.endings.length === 0, `H3: ten complete() calls on a fresh host: no worker started (${starts3}), no mutating verb (${mutated3.join(",")}), no ending`);
  host3.endShell("H3 done");
  // H2: past bash.list_entries (its floor, 100): "too many", never a partial list
  const { ws: ws2, host: host2 } = await fresh("completion-many", { bash: { list_entries: 100 } });
  await ws2.mkdir("/M");
  for (let i = 0; i < 101; i++) await ws2.create(`/M/f${i}`, { content: enc("") });
  const many = await host2.complete(PERSON, "/M");
  await ws2.remove("/M/f0");
  const enough = await host2.complete(PERSON, "/M");
  check(many.tooMany === true && enough.entries?.length === 100, `H2: 101 entries past list_entries 100: too many (${JSON.stringify(many).slice(0, 80)}); 100: listed (${enough.entries?.length})`);
  // H4: revoked during one call, after the folder's own admit, while its entries are checked (each under the
  // workspace's transaction): refused, never a shorter listing
  hooks.list = (p, o) => { if (p === "/A") { delete hooks.list; afterAdmit(o, (c) => { if (c.role === "target") live = "revoked"; }); } };
  const h4 = await host.complete(g, "/A");
  delete hooks.list;
  live = "ok";
  check(!!h4.refused && !h4.entries, `H4: revoked during the call's entry checks: refused (${JSON.stringify(h4)})`);
  // H4b: revoked between two calls: the second is refused (nothing carried across calls)
  const first = await host.complete(g, "/A");
  live = "revoked";
  const second = await host.complete(g, "/A");
  live = "ok";
  check(!!first.entries && !!second.refused && !second.entries, `H4b: a call, a revocation, a call: the second refused (${JSON.stringify(second)})`);
  // H5: the folder replaced (same path, a new folder) before the call reaches it: refused
  hooks.stat = async (p) => { if (p === "/A") { delete hooks.stat; await ws.rename("/A", "/A-old"); await ws.mkdir("/A"); await ws.create("/A/new", { content: enc("n") }); } };
  const h5 = await host.complete(g, "/A");
  delete hooks.stat;
  check(!!h5.refused && !h5.entries, `H5: /A replaced by another folder: refused, never its names (${JSON.stringify(h5)})`);
  // H6: Trash: refused at and inside it, whatever the principal; the top may list it
  await ws.create("/gone", { content: enc("g") });
  await ws.remove("/gone");
  const t1 = await host.complete(PERSON, "/Trash"), t2 = await host.complete(PERSON, "/Trash/x"), top = await host.complete(PERSON, "/");
  check(!!t1.refused && !!t2.refused && !!top.entries, `H6: /Trash and inside it refused (${JSON.stringify(t1)}, ${JSON.stringify(t2)}); the top listed (${names(top)})`);
}

// ---------------------------------------------------------------- r2: attribution is explicit (ID-BASH-STEP2-D3-1)
async function actors(check) {
  const { ws, host } = await fresh("actors");
  const A = await ws.mkdir("/A");
  const base = { kind: "grant", folders: new Set([A.fid]), write: true, live: () => "ok" };
  for (const actor of [undefined, "", "bob", "agent:", "agent:a b", "Person"]) {
    let err = null;
    try { await host.exec({ ...base, ...(actor === undefined ? {} : { actor }) }, "echo x > /A/never"); } catch (e) { err = e; }
    check(err instanceof TypeError && !(await ws.stat("/A/never")), `a grant whose actor is ${JSON.stringify(actor)} is refused before any work (${err?.message})`);
  }
  const before = (await opsOf(ws)).length;
  await host.exec({ ...base, actor: "person" }, "echo p > /A/byperson");
  await host.exec({ ...base, actor: "agent:claude-1" }, "echo a > /A/byagent");
  const by = (await opsOf(ws)).slice(before).map((o) => `${o.path} ${o.by}`);
  check(same(by, ["/A/byperson person", "/A/byagent agent:claude-1"]), `the op log's author is the grant's actor, exactly: ${JSON.stringify(by)}`);
}

// ---------------------------------------------------------------- r2: each invocation ends clean (F9; CORR-BASH-S2-4)
async function boundary(check) {
  const hooks = {};
  const { ws, host } = await fresh("boundary", { wrap: hookable(hooks) });
  // a pending creation refused at the end (another creator won): the next invocation sees the winner, no retry
  let creates = 0;
  hooks.create = async (p) => { if (p === "/a") { creates++; if (creates === 1) await ws.create("/a", { content: enc("theirs\n") }); } };
  const run = host.run(PERSON);
  let r = await run.invoke("true > a");
  check(r.kind === "exit" && r.code === 1 && /\/a: changed elsewhere/.test(r.stderr), `invocation 1: the pending creation is refused at its end (${JSON.stringify(r)})`);
  r = await run.invoke("cat a");
  check(r.kind === "exit" && r.code === 0 && r.stdout === "theirs\n" && creates === 1, `invocation 2 reads the winner's bytes, and nothing is tried again (${JSON.stringify(r)}, ${creates} creates)`);
  delete hooks.create;
  // a pending truncation refused at the end (changed elsewhere): the next invocation reads the file as it is
  await ws.create("/f", { content: enc("old\n") });
  let writes = 0;
  hooks.write = async (p, b, o) => { if (p === "/f" && o?.admit) { writes++; if (writes === 1) await ws.write("/f", enc("new\n")); } };
  r = await run.invoke("true > f");
  check(r.kind === "exit" && r.code === 1 && /\/f: changed elsewhere/.test(r.stderr), `invocation 3: the pending truncation is refused at its end (${JSON.stringify(r)})`);
  r = await run.invoke("cat f");
  check(r.code === 0 && r.stdout === "new\n" && writes === 1, `invocation 4 reads the file as it is, and nothing is tried again (${JSON.stringify(r)}, ${writes} writes)`);
  delete hooks.write;
  // observations don't carry over: another writer between two invocations isn't a conflict (each is its own bash -c)
  await ws.create("/g", { content: enc("x\n") });
  r = await run.invoke("echo a >> g");
  await ws.write("/g", enc("y\n"));
  r = await run.invoke("echo b >> g");
  check(r.code === 0 && (await read(ws, "/g")) === "y\nb\n", `an append in a later invocation opens the file afresh (${JSON.stringify(r)}, g ${JSON.stringify(await read(ws, "/g"))})`);
  // (F7) a pending creation is visible to the rest of its own invocation
  r = await run.invoke("touch t; test -e t && echo y; ls t");
  check(r.code === 0 && r.stdout === "y\nt\n" && (await ws.stat("/t")), `a new touch is seen by later commands of the invocation, and committed at its end (${JSON.stringify(r)})`);
}

// ---------------------------------------------------------------- r2: an old shell is refused on the workspace (F12; CORR-BASH-S2-5)
async function oldShell(check) {
  let dispatched = 0;
  const { ws, host } = await fresh("old-shell", { start: (signal) => startShell(D.OLD, "/", { signal }).then(({ shell }) => ({ S: shell.S, version: shell.version, hostReq: shell.hostReq, get state() { return shell.state; }, exec: (...a) => { dispatched++; return shell.exec(...a); }, terminate: () => shell.terminate() })) });
  const r = await host.exec(PERSON, "echo x > n");
  check(r.kind === "unavailable" && r.row === 2 && /older shell; update the set/.test(r.reason) && dispatched === 0 && !(await ws.stat("/n")), `a 0.1.0 shell (host_req 1) is refused before dispatch on the workspace (${JSON.stringify(r)})`);
  // (the loader alone still starts it: the refusal is the workspace surface's, not the loader's)
  const { shell } = await startShell(D.OLD, "/");
  check(shell.hostReq === 1 && shell.version === "0.1.0", `the loader still starts it standalone (host_req ${shell.hostReq}, ${shell.version})`);
  shell.terminate();
  // (step 3: step 2's 0.2.0 shell (host_req 2) can't take the limits, so it would run with just-bash's own: refused
  // too, before dispatch and before any init)
  {
    let sent = 0;
    const { ws: w2, host: h2 } = await fresh("old-shell-2", { start: (signal) => startShell(D.OLD2, "/", { signal }).then(({ shell }) => ({ S: shell.S, version: shell.version, hostReq: shell.hostReq, get state() { return shell.state; }, exec: (...a) => { sent++; return shell.exec(...a); }, configure: (...a) => { sent++; return shell.configure(...a); }, terminate: () => shell.terminate() })) });
    const r2 = await h2.exec(PERSON, "echo x > n");
    check(r2.kind === "unavailable" && r2.row === 2 && /older shell; update the set/.test(r2.reason) && sent === 0 && !(await w2.stat("/n")), `a 0.2.0 shell (host_req 2) is refused before its init and before dispatch (${JSON.stringify(r2)})`);
  }
  const { shell: cur } = await startShell(D.S, "/");
  check(cur.hostReq === 4 && cur.version === "0.4.0", `the current shell's verified host_req is 4, its version 0.4.0 (${cur.hostReq}, ${cur.version})`);
  cur.terminate();
}

// ---------------------------------------------------------------- the test review's G-S2-1: the host's own accepted differences, exactly
// Each row of test/bash-step2-known.json's "host", run through ShellHost and compared on exit, stdout and stderr.
// A row with no "frozen" yet is reported with what the host gives, to freeze.
async function frozen(check) {
  for (const row of D.step2.host) {
    const { ws, host } = await fresh("frozen-" + row.id, row.id === "touch-full-and" ? { limits: { ...W.LIMITS, maxFolderEntries: 40 } } : {});
    await ws.create("/g", { content: enc("g\n") });
    await ws.create("/t", { content: enc("t\n") });
    let principal = PERSON;
    if (row.id === "touch-full-and") {
      await ws.mkdir("/full");
      for (let i = 1; i <= 40; i++) await ws.create(`/full/f${i}`, { content: enc("") });
    }
    if (row.principal === "grant-A") {
      const A = await ws.mkdir("/A");
      await ws.mkdir("/B");
      await ws.create("/B/g", { content: enc("secret\n") });
      principal = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => "ok" };
    }
    const r = await host.exec(principal, row.script);
    const got = { exit: r.kind === "exit" ? r.code : r.kind, stdout: r.stdout, stderr: r.stderr };
    if (!row.frozen) check(false, `RECORD host ${row.id}: ${JSON.stringify(got)}`);
    else check(same(got, row.frozen), `host ${row.id} (${row.script}): ${same(got, row.frozen) ? "as frozen" : `got ${JSON.stringify(got)}, frozen ${JSON.stringify(row.frozen)}`} [${row.plan}]`);
  }
}

// ---------------------------------------------------------------- the test review's G-S2-2: a missing-path and refused-path census per command
async function census(check) {
  const { ws, host } = await fresh("census");
  await ws.mkdir("/cen");
  await ws.create("/cen/f", { content: enc("f\n") });
  const A = await ws.mkdir("/A");
  await ws.create("/A/f", { content: enc("f\n") });
  await ws.mkdir("/B");
  await ws.create("/B/secret", { content: enc("secret\n") });
  const g = { kind: "grant", actor: "agent:test", folders: new Set([A.fid]), write: true, live: () => "ok" };
  // (by script: a command may have more than one refused row, as rm has for a path that exists and one that doesn't)
  const recorded = new Map((D.step2.census.refused ?? []).map((x) => [x.script, x]));
  const exercised = new Set();
  for (const b of D.step2.census.baseline) {
    // missing, as the person: what step 1 showed on InMemoryFs (the test review's baseline), exactly
    const r = await host.exec(PERSON, b.script, { cwd: "/cen" });
    const got = { stderr: r.stderr, exit: r.code };
    if (b.stderr === null) check(!!b.frozen && same(got, b.frozen), `census missing ${b.command}: ${JSON.stringify(got)}${b.frozen ? ` (frozen ${JSON.stringify(b.frozen)})` : " RECORD"}`);
    else check(same(got, { stderr: b.stderr, exit: b.exit }), `census missing ${b.command} (${b.script}): ${same(got, { stderr: b.stderr, exit: b.exit }) ? "as in step 1" : `got ${JSON.stringify(got)}, step 1 ${JSON.stringify({ stderr: b.stderr, exit: b.exit })}`}`);
    // refused: the same command on a path outside a grant, recorded
    const script = b.script.replace(/\bmissing\b/, "/B/secret").replace(/ f$/, " /A/f");
    const q = await host.exec(g, script, { cwd: "/A" });
    const gotR = { script, stderr: q.stderr, exit: q.code };
    const want = recorded.get(script);
    exercised.add(script);
    if (!want || want.command !== b.command) check(false, `RECORD census refused ${b.command}: ${JSON.stringify(gotR)}`);
    else check(same(gotR, { script: want.script, stderr: want.stderr, exit: want.exit }), `census refused ${b.command} (${script}): ${same(gotR, { script: want.script, stderr: want.stderr, exit: want.exit }) ? "as recorded" : `got ${JSON.stringify(gotR)}, recorded ${JSON.stringify(want)}`}`);
  }
  // the other recorded rows (rm of an absent path outside the grant), each run as recorded
  for (const [script, want] of recorded) {
    if (exercised.has(script)) continue;
    const q = await host.exec(g, script, { cwd: "/A" });
    const gotR = { script, stderr: q.stderr, exit: q.code };
    check(same(gotR, { script: want.script, stderr: want.stderr, exit: want.exit }), `census refused ${want.command} (${script}): ${same(gotR, { script, stderr: want.stderr, exit: want.exit }) ? "as recorded" : `got ${JSON.stringify(gotR)}, recorded ${JSON.stringify(want)}`}`);
  }
  // rm tells nothing about what exists outside the grant: an absent path's refusal is an existing one's, its name aside
  const gone = recorded.get("rm /B/nosuch"), there = recorded.get("rm /B/secret");
  check(!!gone && !!there && gone.exit === there.exit && gone.stderr === there.stderr.replaceAll("/B/secret", "/B/nosuch"),
    `rm of an absent and an existing path outside the grant: the same words and status (${JSON.stringify(gone)}, ${JSON.stringify(there)})`);
}

// ---------------------------------------------------------------- step 3: the config, the init, and the 12 typed keys (r8c E2)
// Expectations are computed from the inputs (G8); nothing is timed on CI beyond generous bounds (G1).
const u8 = (s) => new TextEncoder().encode(s).length;
const typed = (r, key) => r.kind === "limit" && r.row === 4 && r.key === key && r.code === 125 && r.stderr === `bash: bash.${key} exceeded (${r.value})\n`;
const show = (r) => JSON.stringify(r).slice(0, 240);
async function limits(check) {
  // the config's five refusals, each naming its key (r3 §4.1), before any worker starts
  {
    const { ws } = await fresh("config");
    let starts = 0;
    const start = (signal) => (starts++, startShell(D.S, "/", { signal }).then((x) => x.shell));
    const cases = [[{ nope: 1 }, "nope", "unknown key"], [{ ops: 1.5 }, "ops", "not an integer"], [{ ops: 100_001 }, "ops", "outside"], [{ ops: 0 }, "ops", "outside"], [{ ops: null }, "ops", "only for own-computation keys"], [{ script_ms: 999 }, "script_ms", "outside"], [{ x: "y".repeat(L.CONFIG_MAX_BYTES) }, "bash", "over 4096 bytes"]];
    for (const [cfg, key, words] of cases) {
      let err = null;
      try { new ShellHost(ws, start, { bash: cfg }); } catch (e) { err = e; }
      check(err instanceof L.BashConfigError && err.key === key && err.message.includes(words), `the config ${JSON.stringify(cfg).slice(0, 60)} is refused, naming ${key} (${err?.message})`);
    }
    const ok = new ShellHost(ws, start, { bash: { commands: null, script_ms: 1000, ops: 1 } });
    check(ok.limits.commands === null && ok.limits.script_ms === 1000 && ok.limits.ops === 1 && ok.limits.output_bytes === L.BASH_RANGES.output_bytes.def && starts === 0, `a valid config resolves, its absent keys at their defaults, and starts nothing (${JSON.stringify(ok.limits).slice(0, 200)})`);
    check(L.LIMIT_KEYS.length === 18 && Object.isFrozen(L.BASH_RANGES) && L.LIMIT_KEYS.every((k) => Object.isFrozen(L.BASH_RANGES[k])), `BASH_RANGES: exactly the 18 keys, immutable`);
    check(L.MAX_FILE_BYTES === W.LIMITS.maxFileBytes && L.BASH_RANGES.read_bytes.max === W.LIMITS.maxFileBytes && L.BASH_RANGES.write_bytes.max === W.LIMITS.maxFileBytes, `read_bytes' and write_bytes' upper bound is the workspace's maxFileBytes (${L.MAX_FILE_BYTES})`);
  }
  // the init: one per worker, before any exec (r3 §4.1)
  {
    const init = { limits: L.executionLimitsOf(L.validateBash()), pipelineWidth: 16 };
    const { shell } = await startShell(D.S, "/");
    const before = await shell.exec("echo hi", { allowance: 100 });
    const first = await shell.configure(init).then((v) => ({ v }), (e) => ({ e: String(e.message) }));
    const second = await shell.configure(init).then((v) => ({ v }), (e) => ({ e: String(e.message) }));
    check("rejected" in before && /isn't configured/.test(before.rejected.message), `an exec before the init is refused by the module (${show(before)})`);
    check(first.v && /already configured/.test(second.e ?? ""), `the first init is taken, a second refused (${show(second)})`);
    // the census (r3 §4.2 "Fixed, not keys"): the names just-bash resolved are exactly the mapped and the fixed
    const names = Object.keys(first.v ?? {}).sort(), want = [...L.MAPPED_LIMITS, ...L.FIXED_LIMITS].sort();
    const differ = L.MAPPED_LIMITS.filter((k) => first.v?.[k] !== init.limits[k]);
    check(same(names, want) && !differ.length, `the pinned just-bash's limits are exactly the mapped and the fixed ones, the mapped as sent (${names.length} names; differ: ${differ.join(", ") || "none"}; extra ${names.filter((k) => !want.includes(k))}; missing ${want.filter((k) => !names.includes(k))})`);
    check(first.v?.maxCommandCount === Infinity && first.v?.maxLoopIterations === Infinity && first.v?.maxWorkUnits === Infinity && first.v?.maxExecutionTimeMs === Infinity && first.v?.maxOutputSize === L.OUTPUT_BACKSTOP,
      `class A off is exactly +Infinity in just-bash, and its output bound is the fixed backstop (${show({ c: first.v?.maxCommandCount, l: first.v?.maxLoopIterations, w: first.v?.maxWorkUnits, t: first.v?.maxExecutionTimeMs, o: first.v?.maxOutputSize })})`);
    shell.terminate();
  }
  // (r2, the correctness review B3-A5-1: an init answered malformed ends the start, settled, nothing dispatched; an init never answered is
  // ended by Stop's grace, its worker with it)
  {
    const { host } = await fresh("init-bad", { start: (signal) => startShell(D.CONF_BAD, "/", { signal }).then((x) => x.shell) });
    const r = await host.exec(PERSON, "echo x");
    check(r.kind === "unavailable" && r.row === 2 && /broke the shell protocol/.test(r.reason), `a malformed init answer: the start fails, settled, at row 2 (${show(r)})`);
  }
  {
    const live0 = window.workers.live;
    const { host } = await fresh("init-never", { start: (signal) => startShell(D.CONF_NEVER, "/", { signal }).then((x) => x.shell) });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    const r = await host.exec(PERSON, "echo x", { signal: ac.signal });
    await sleep(200);
    check(r.kind === "interrupted" && host.endings.includes("it didn't stop within 2 s") && window.workers.live === live0, `Stop during an init that never answers: interrupted at the grace, and the worker taking its init is ended (${show(r)}; live workers ${live0} -> ${window.workers.live}; endings ${JSON.stringify(host.endings)})`);
  }
  // invocations: charged before dispatch, a refused one too; the next is never dispatched
  {
    const c = counted(0);
    const { host } = await fresh("invocations", { start: c.start, bash: { invocations: 2 } });
    const run = host.run(PERSON);
    const a = await run.invoke("echo 1"), b = await run.invoke("echo 2"), x = await run.invoke("echo 3");
    check(a.code === 0 && b.code === 0 && typed(x, "invocations") && x.value === 2 && c.dispatched === 2 && run.ledger().invocations === 3, `bash.invocations 2: two run, the third is refused before dispatch, typed, and still counted (${show(x)}; dispatched ${c.dispatched}; ledger ${JSON.stringify(run.ledger())})`);
    check(typed(await run.invoke("echo 4"), "invocations"), `and the run stays latched`);
  }
  // source_bytes: the script's UTF-8, before dispatch
  {
    const c = counted(0);
    const { host } = await fresh("source", { start: c.start, bash: { source_bytes: 1024 } });
    const at = ": " + "é".repeat(511), past = at + "a";
    const r1 = await host.exec(PERSON, at), r2 = await host.exec(PERSON, past);
    check(u8(at) === 1024 && r1.kind === "exit" && r1.code === 0 && typed(r2, "source_bytes") && c.dispatched === 1, `bash.source_bytes 1024: a script of ${u8(at)} UTF-8 bytes runs, one of ${u8(past)} is refused before dispatch (${show(r1)}; ${show(r2)})`);
    check(u8(L.wrap("")) === L.WRAPPER_BYTES && u8(L.wrap(at)) === u8(at) + L.WRAPPER_BYTES, `the host's wrapper adds exactly ${L.WRAPPER_BYTES} bytes, which just-bash's maxSourceBytes allows for`);
  }
  // a sourced file is a read, bounded by bash.read_bytes (typed), not by source_bytes: the pinned just-bash checks
  // maxSourceBytes in exec() and transform() only, and its `source`/`.` parses what it read with no size check
  // (PR 279's first CI, run 40757814227 job 123062107940: a sourced file past source_bytes + the wrapper ran)
  {
    const { ws, host } = await fresh("source-file", { readBytes: 2000, bash: { source_bytes: 1024 } });
    const body = (n) => ": " + "a".repeat(n - 3) + "\n";
    await ws.create("/over-source.sh", { content: enc(body(1500)) });
    await ws.create("/at-read.sh", { content: enc(body(2000)) });
    await ws.create("/over-read.sh", { content: enc(body(2001)) });
    const r1 = await host.exec(PERSON, ". ./over-source.sh; echo SENTINEL"), r2 = await host.exec(PERSON, ". ./at-read.sh; echo SENTINEL");
    check(u8(body(1500)) === 1500 && r1.kind === "exit" && r1.code === 0 && r1.stdout === "SENTINEL\n", `a sourced file of 1500 bytes, over bash.source_bytes 1024, runs: source_bytes bounds only the script the page sends (${show(r1)})`);
    check(u8(body(2000)) === 2000 && r2.kind === "exit" && r2.code === 0 && r2.stdout === "SENTINEL\n", `a sourced file of exactly bash.read_bytes (2000 bytes) runs (${show(r2)})`);
    const r3 = await host.exec(PERSON, ". ./over-read.sh; echo SENTINEL");
    check(u8(body(2001)) === 2001 && typed(r3, "read_bytes") && r3.value === 2000, `one of 2001 bytes is bash.read_bytes, typed: the read is refused before just-bash parses it (${show(r3)})`);
  }
  // pipeline_width: the module's own pre-parse, before anything runs
  {
    const { ws, host } = await fresh("pipeline", { bash: { pipeline_width: 2 } });
    const r1 = await host.exec(PERSON, "echo a | cat"), r2 = await host.exec(PERSON, "echo x > wide; echo a | cat | cat");
    check(r1.code === 0 && r1.stdout === "a\n" && typed(r2, "pipeline_width") && r2.value === 2 && !(await ws.stat("/wide")), `bash.pipeline_width 2: a 2-stage pipeline runs; a 3-stage one is refused whole, before anything runs (${show(r2)})`);
    const forged = await host.exec(PERSON, `echo "bash: bash.pipeline_width exceeded (2)" >&2; exit 125`);
    check(forged.kind === "exit" && forged.code === 125, `a script's own matching words and status stay an ordinary exit (${show(forged)})`);
  }
  // list_entries
  {
    const { ws, host } = await fresh("list", { bash: { list_entries: 100 } });
    await ws.mkdir("/d");
    for (let i = 0; i < 100; i++) await ws.create(`/d/f${i}`, { content: enc("") });
    const r1 = await host.exec(PERSON, "ls d | wc -l");
    await ws.create("/d/f100", { content: enc("") });
    const r2 = await host.exec(PERSON, "ls d > /dev/null; echo after > after");
    check(r1.code === 0 && r1.stdout.trim() === "100" && typed(r2, "list_entries") && !(await ws.stat("/after")), `bash.list_entries 100: 100 entries list, 101 are a limit and nothing after runs (${show(r2)})`);
  }
  // read_bytes and write_bytes (64 KiB, their minimum)
  {
    const K = 65536;
    const { ws, host } = await fresh("rw", { bash: { read_bytes: K, write_bytes: K } });
    await ws.create("/at", { content: new Uint8Array(K).fill(97) });
    await ws.create("/past", { content: new Uint8Array(K + 1).fill(97) });
    const r1 = await host.exec(PERSON, "wc -c < at"), r2 = await host.exec(PERSON, "wc -c < past");
    check(r1.code === 0 && r1.stdout.trim() === String(K) && typed(r2, "read_bytes") && r2.value === K, `bash.read_bytes ${K}: a file of ${K} bytes reads, one of ${K + 1} is a limit (${show(r2)})`);
    const w1 = await host.exec(PERSON, `printf '%${K}s' > w1`), w2 = await host.exec(PERSON, `printf '%${K + 1}s' > w2`);
    check(w1.code === 0 && (await ws.stat("/w1"))?.size === K && typed(w2, "write_bytes") && !(await ws.stat("/w2")), `bash.write_bytes ${K}: a commit of ${K} bytes is made, one of ${K + 1} is a limit and nothing is written (${show(w2)}; w2 ${JSON.stringify(await ws.stat("/w2"))})`);
  }
  // ops and written_bytes: each mutating transaction at its own admit; reads and probes charge nothing
  {
    const { ws, host } = await fresh("ops", { bash: { ops: 3, written_bytes: 10 } });
    await ws.create("/a", { content: enc("aaa") });
    let run = host.run(PERSON);
    const reads = await run.invoke("cat a; ls; stat a > /dev/null; test -e a; echo *; wc -c < a");
    check(reads.code === 0 && run.ledger().ops === 0 && run.ledger().written_bytes === 0, `reads, listings, stats, probes and globs charge neither ops nor written_bytes (${JSON.stringify(run.ledger())})`);
    const made = await run.invoke("printf 12345 > b; printf 12345 > c; mkdir m");
    check(made.code === 0 && run.ledger().ops === 3 && run.ledger().written_bytes === 10, `three mutations, ten bytes: charged exactly (${JSON.stringify(run.ledger())})`);
    const over = await run.invoke("touch d");
    check(typed(over, "ops") && over.value === 3 && !(await ws.stat("/d")) && run.ledger().ops === 3, `the fourth mutation is refused at its admit, typed, before anything changes (${show(over)}; ledger ${JSON.stringify(run.ledger())})`);
    run = host.run(PERSON);
    const bytes = await run.invoke("printf 1234567890 > e; printf x > f");
    check(typed(bytes, "written_bytes") && (await read(ws, "/e")) === "1234567890" && !(await ws.stat("/f")) && run.ledger().written_bytes === 10, `bash.written_bytes 10: ten bytes written, the eleventh refused before its commit (${show(bytes)}; ${JSON.stringify(run.ledger())})`);
  }
  // a mutation refused after its admit (a concurrent change) still consumed its charge: never refunded
  {
    const hooks = {};
    const { ws, host } = await fresh("ops-refused", { wrap: hookable(hooks) });
    await ws.create("/g", { content: enc("old") });
    const run = host.run(PERSON);
    hooks.write = async () => { delete hooks.write; const e = await ws.stat("/g"); await ws.write("/g", enc("theirs"), { base: e.rev, fid: e.fid }); };
    const r = await run.invoke("echo mine > g");
    check(r.kind === "exit" && r.code !== 0 && (await read(ws, "/g")) === "theirs" && run.ledger().ops === 1, `a write refused after its admit (changed elsewhere) keeps its ops charge (${show(r)}; ${JSON.stringify(run.ledger())})`);
  }
  // cp -r's limit-dependent preflight: before the first mutation; refused, nothing copied (r3 §3.4, §9)
  {
    const setup = async (ws) => {
      await ws.mkdir("/src");
      await ws.mkdir("/src/sub");
      await ws.create("/src/a", { content: enc("abc") });
      await ws.create("/src/sub/b", { content: enc("defg") });
    };
    // (F = 2 files, D = 1 folder inside + the copy itself = 2; bytes = 3 + 4)
    const F = 2, D = 2, B = 7;
    for (const [cfg, key] of [[{ cp_entries: F + D }, null], [{ cp_entries: F + D - 1 }, "cp_entries"], [{ cp_bytes: B }, null], [{ cp_bytes: B - 1 }, "cp_bytes"], [{ ops: F + D }, null], [{ ops: F + D - 1 }, "ops"], [{ written_bytes: B }, null], [{ written_bytes: B - 1 }, "written_bytes"]]) {
      const { ws, host } = await fresh("cp-" + Object.keys(cfg)[0], { bash: cfg });
      await setup(ws);
      const run = host.run(PERSON);
      const n0 = (await opsOf(ws)).length;
      const r = await run.invoke("cp -r src dst");
      const after = (await opsOf(ws)).length - n0;
      if (key === null) check(r.kind === "exit" && r.code === 0 && (await read(ws, "/dst/sub/b")) === "defg" && after === F + D && run.ledger().ops === F + D && run.ledger().written_bytes === B && run.ledger().cp_entries === F + D && run.ledger().cp_bytes === B, `cp -r at ${JSON.stringify(cfg)}: copied, F + D = ${F + D} ops, ${B} bytes, cp_entries ${F + D} and cp_bytes ${B} reserved (${show(r)}; ${JSON.stringify(run.ledger())})`);
      else check(typed(r, key) && !(await ws.stat("/dst")) && after === 0 && run.ledger().ops === 0 && run.ledger().cp_entries === 0, `cp -r one past ${JSON.stringify(cfg)}: refused by the preflight, typed ${key}, nothing copied (${show(r)}; ops logged ${after}; ${JSON.stringify(run.ledger())})`);
    }
  }
  // (r2, the hardening review BASH3-D3-1: a source grown between the walk and its duplicate is refused at the duplicate's own admit,
  // so no byte past the reservation is copied; the copy stops there, and what was copied is what the result lists)
  {
    const hooks = {};
    const { ws, host } = await fresh("cp-grow", { wrap: hookable(hooks), bash: { cp_bytes: 7 } });
    await ws.mkdir("/src");
    await ws.create("/src/a", { content: enc("abc") });
    await ws.create("/src/b", { content: enc("defg") });
    let grown = 0;
    hooks.duplicate = async (p) => { if (p === "/src/a" && !grown++) { const e = await ws.stat("/src/a"); await ws.write("/src/a", enc("abc".repeat(100)), { base: e.rev, fid: e.fid }); } };
    const run = host.run(PERSON);
    const r = await run.invoke("cp -r src dst");
    // (r3, the hardening review BASH3-D3-2: the exact ledger: F = 2, D = 1 (the copy itself) reserved; one op (its mkdir), nothing written)
    const led = run.ledger();
    check(grown === 1 && r.kind === "exit" && r.code !== 0 && (await ws.stat("/dst")) && !(await ws.stat("/dst/a")) && !(await ws.stat("/dst/b")) && led.cp_entries === 3 && led.cp_bytes === 7 && led.ops === 1 && led.written_bytes === 0 && same(r.ops.map((o) => o.verb + " " + o.path), ["mkdir /dst"]),
      `a source grown after cp -r's walk is refused at its duplicate's admit: nothing past the 7 reserved bytes copied (${show(r)}; ${JSON.stringify(run.ledger())})`);
  }
  // script_ms: G2's three cases, and the watchdog's own (structural on CI, G1)
  {
    // (G2 (a), G1-a: a cap no runner stall reaches, so only the structure is asserted)
    const BIG = 600_000;
    const { host: hq } = await fresh("script-ms-a", { bash: { script_ms: BIG } });
    const qrun = hq.run(PERSON);
    const quick = await qrun.invoke("echo quick");
    check(quick.code === 0 && qrun.watchdogFired === 0 && qrun.ledger().script_ms > 0 && qrun.ledger().script_ms < BIG, `G2 (a): an invocation that ends in time: the watchdog doesn't fire, its time is debited from the page's clock (${qrun.ledger().script_ms.toFixed(1)} ms of ${BIG})`);
    const { host } = await fresh("script-ms", { bash: { script_ms: 1000 } });
    let run = host.run(PERSON);
    const cpu = await run.invoke("while true; do :; done");
    check(typed(cpu, "script_ms") && run.ledger().script_ms >= 1000, `G2 (b): a CPU-only loop is stopped at the run's time, typed bash.script_ms, by just-bash's deadline or the watchdog (watchdog fired ${run.watchdogFired}; debited ${run.ledger().script_ms.toFixed(0)} ms, never refunded) (${show(cpu)})`);
    // (a latched run admits nothing and so charges nothing: invoke() returns the typed outcome before the invocations
    // charge, so the ledger keeps the one invocation that ran (PR 279's first CI, run 40757814227 job 123062107940))
    const again = await run.invoke("echo again");
    check(typed(again, "script_ms") && run.ledger().invocations === 1, `nothing more is admitted once the time is spent, nor charged (${show(again)}; ${JSON.stringify(run.ledger())})`);
    // (G2 (c), G1-b: a cap far past Stop and its grace, so only Stop ends it)
    const { host: hc } = await fresh("script-ms-c", { bash: { script_ms: BIG } });
    const crun = hc.run(PERSON);
    setTimeout(() => crun.stop(), 200);
    const stopped = await crun.invoke("while true; do :; done");
    check(stopped.kind === "interrupted" && crun.watchdogFired === 0, `G2 (c): Stop during an invocation with script_ms set: one terminal outcome, interrupted, the watchdog not fired (${show(stopped)}; watchdog ${crun.watchdogFired})`);
  }
  // (r3, the correctness review: a run out of time commits nothing more.  (1) the shell stopped by its deadline with a redirection
  // pending: the pending creation is dropped, typed script_ms.)
  {
    const { ws, host } = await fresh("script-ms-pending", { bash: { script_ms: 1000 } });
    const r = await host.exec(PERSON, "true > late; while true; do :; done");
    check(typed(r, "script_ms") && !(await ws.stat("/late")), `out of time with a redirection pending: typed bash.script_ms, and the pending creation is never committed (${show(r)})`);
  }
  // ((2a) the time runs out BEFORE a pending commit is admitted: the seam holds /a's create, before its admission, past
  // the remaining time (script_ms 5000, held 6000: the test review's G1 margin), so out of time is the fence at /a's own admission:
  // neither /a nor /b is made)
  {
    const hooks = {};
    const { ws, host } = await fresh("script-ms-before-admit", { wrap: hookable(hooks), bash: { script_ms: 5000 } });
    let held = 0;
    hooks.create = async (p) => { if (p === "/a") { held++; await sleep(6000); } };
    const r = await host.exec(PERSON, "true > a; true > b");
    check(held === 1 && typed(r, "script_ms") && !(await ws.stat("/a")) && !(await ws.stat("/b")), `out of time before /a's admission: neither /a nor /b is made, typed bash.script_ms (held ${held}; ${show(r)})`);
  }
  // ((2b) the time runs out INSIDE an admitted verb: the seam holds /a's create after its admission passed (in the
  // admit, within the workspace's locked section), past the remaining time.  The admitted verb finishes (D8's one
  // allowance): /a IS made; the next pending commit is refused: /b is not)
  {
    let held = 0;
    const holdInside = (ws) => {
      const v = Object.create(ws);
      v.create = function (p, o = {}) {
        if (p === "/a" && typeof o.admit === "function") {
          const inner = o.admit;
          o = { ...o, admit: (c) => {
            inner(c);
            if (c.role === "target") { held++; const end = performance.now() + 6000; while (performance.now() < end) {} }
          } };
        }
        return ws.create.call(this, p, o);
      };
      return v;
    };
    const { ws, host } = await fresh("script-ms-inside-admit", { wrap: holdInside, bash: { script_ms: 5000 } });
    const r = await host.exec(PERSON, "true > a; true > b");
    check(held === 1 && typed(r, "script_ms") && (await ws.stat("/a")) && !(await ws.stat("/b")), `out of time inside /a's admitted create: /a is made (the admitted verb finishes), /b is not, typed bash.script_ms (held ${held}; ${show(r)})`);
  }
  // (r2, the correctness review R2: one debit from dispatch through finalization: a pending commit held 300 ms by the seam is charged,
  // and the next invocation is sent only what is left)
  {
    const hooks = {}, sent = [];
    const c = counted(0);
    const start = (signal) => c.start(signal).then((w) => ({ ...w, get state() { return w.state; }, exec: (script, o) => (sent.push(o?.limits?.maxExecutionTimeMs), w.exec(script, o)) }));
    const BIG = 600_000;
    const { host } = await fresh("script-ms-final", { wrap: hookable(hooks), start, bash: { script_ms: BIG } });
    const run = host.run(PERSON);
    let held = 0;
    hooks.create = async (p) => { if (p === "/late") { delete hooks.create; held++; await sleep(300); } };
    const r1 = await run.invoke("true > late");
    const after1 = run.ledger().script_ms;
    const r2 = await run.invoke("true");
    check(r1.code === 0 && held === 1 && after1 >= 300 && sent.length === 2 && sent[0] === BIG + 1 && sent[1] <= Math.ceil(BIG - after1) + 1,
      `the pending commit's 300 ms (held by the seam) is in the invocation's debit (${after1.toFixed(0)} ms), and the next invocation is sent only the rest (${JSON.stringify(sent)})`);
  }
  {
    // (a shell that never answers: only the watchdog can end it, at the time + WATCHDOG_SLACK_MS; a fresh worker next)
    const { host } = await fresh("watchdog", { bash: { script_ms: 1000 }, start: (signal) => startShell(D.STAND, "/", { signal }).then((x) => x.shell) });
    const run = host.run(PERSON);
    const r = await run.invoke(JSON.stringify({ steps: [], report: "hang" }));
    check(typed(r, "script_ms") && run.watchdogFired === 1 && host.endings.includes("its script_ms ran out"), `the watchdog ends a worker that doesn't stop: typed, its counter 1 (${show(r)}; endings ${JSON.stringify(host.endings)})`);
    const next = await host.exec(PERSON, JSON.stringify({ steps: [], report: "exit" }));
    check(next.kind === "exit" && next.stdout === "[]", `and the next run gets a fresh worker (${show(next)})`);
  }
}

// ---------------------------------------------------------------- step 3: the 6 upstream keys, the explicit exception
// (the coordinator's amended ruling, the correctness review's wording): commands, loop_iterations, work_units, memory_bytes, call_depth and
// glob_paths keep the pinned just-bash's own scope and command behaviour and are ORDINARY outcomes, never typed and
// never classified from their text.  The non-vacuous pattern (the test review): a script with its own observable end (SENTINEL);
// the boundary found from the inputs; at it, SENTINEL; one past, exit 126 and no SENTINEL; the same one-past script
// with the key off, SENTINEL (past just-bash's own default where there is one).
// (G8-a: just-bash's own boundary for each script below, exact: frozen from the first CI run, which records them while
// these are null.  They aren't derivable from the minified vendor code alone: its counters also count what the
// host's wrapper and the script's own commands consume.  Frozen from PR 279's first CI (run 40757814227, job
// 123062107940, web-browser (notebook)): "RECORD BOUNDARIES.commands = 48 (bash.commands 50)", "RECORD
// BOUNDARIES.loop_iterations = 49 (bash.loop_iterations 50)", "RECORD BOUNDARIES.call_depth = 7 (bash.call_depth 8)",
// "RECORD BOUNDARIES.glob_paths = 50 (bash.glob_paths 100)".)
// (glob_paths maps to both maxGlobOperations and maxBraceExpansionResults (limits.ts executionLimitsOf); its probe
// below is brace expansion, and its stop is just-bash's "brace expansion: brace_operations work limit exceeded", so
// the 50 is the BRACE side only.  The glob side (maxGlobOperations) has no probe: an open measurement, not measured.)
const BOUNDARIES = { commands: 48, loop_iterations: 49, call_depth: 7, glob_paths: 50 };
async function upstream(check) {
  // the boundary of `script(k)` under `bash`: the largest k (lo..hi) whose run ends with SENTINEL
  const boundary = async (name, bash, script, lo, hi) => {
    const { host } = await fresh("up-" + name, { bash });
    const ends = async (k) => (await host.exec(PERSON, script(k))).stdout?.endsWith("SENTINEL\n") ?? false;
    if (!(await ends(lo)) || (await ends(hi))) return { host, k: null };
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (await ends(m)) lo = m;
      else hi = m;
    }
    return { host, k: lo };
  };
  const cases = [
    ["commands", { commands: 50 }, (k) => `${"true; ".repeat(k)}echo SENTINEL`, 1, 100, 50],
    ["loop_iterations", { loop_iterations: 50 }, (k) => `i=0; while [ $i -lt ${k} ]; do i=$((i+1)); done; echo SENTINEL`, 1, 100, 50],
    ["call_depth", { call_depth: 8 }, (k) => `f() { if [ $1 -lt ${k} ]; then f $(( $1 + 1 )); fi; }; f 0; echo SENTINEL`, 1, 40, 8],
    ["glob_paths", { glob_paths: 100 }, (k) => `echo {1..${k}} > /dev/null; echo SENTINEL`, 1, 400, 100],
  ];
  for (const [key, bash, script, lo, hi, value] of cases) {
    const { host, k } = await boundary(key, bash, script, lo, hi);
    const past = k === null ? null : await host.exec(PERSON, script(k + 1));
    // (the boundary is just-bash's own count of what the script does: within a few of the configured value)
    // (one past: just-bash's own stop, an ordinary exit, usually 126; its exact status and words are just-bash's)
    if (BOUNDARIES[key] === null) check(false, `RECORD BOUNDARIES.${key} = ${k} (bash.${key} ${value})`);
    check(k !== null && k === BOUNDARIES[key] && past.kind === "exit" && past.code !== 0 && !past.stdout.includes("SENTINEL"),
      `bash.${key} ${value}: just-bash's own boundary at ${k}, exactly the frozen ${BOUNDARIES[key]} (SENTINEL there); one past, an ORDINARY exit (${past?.code}), no SENTINEL, never typed (${show(past)})`);
    const { host: off } = await fresh("up-off-" + key);
    const free = k === null ? null : await off.exec(PERSON, script(k + 1));
    check(free?.code === 0 && free.stdout.endsWith("SENTINEL\n"), `bash.${key} at its default: the same script ends with SENTINEL (${show(free)})`);
  }
  // work_units and memory_bytes: their counts aren't the script's to state; the contract only: ordinary, never typed
  for (const [key, bash, script] of [["work_units", { work_units: 1 }, "seq 1000 | sort -n | tail -1; echo SENTINEL"], ["memory_bytes", { memory_bytes: 16 * 2 ** 20 }, `x=$(printf '%${16 * 2 ** 20 + 1}s'); echo SENTINEL`]]) {
    const { host } = await fresh("up-" + key, { bash });
    const r = await host.exec(PERSON, script);
    check(r.kind === "exit", `bash.${key} past its value: an ordinary outcome, never typed (${show(r)})`);
  }
  // a command that converts the error itself (awk) and shell control flow that goes on: an ordinary exit, even 0
  {
    const { host } = await fresh("up-awk", { bash: { loop_iterations: 5 } });
    const r = await host.exec(PERSON, "echo x | awk '{ for (i = 0; i < 100; i++) n++ } END { print n }'; echo AFTER");
    check(r.kind === "exit" && r.code === 0 && r.stdout.endsWith("AFTER\n"), `awk's own limit is awk's error; the script goes on to AFTER and exit 0: upstream behaviour, never typed (${show(r)})`);
  }
  // nested: a substitution, a pipeline stage, a condition; with an observable command after
  {
    const { ws, host } = await fresh("up-nested", { bash: { loop_iterations: 50 } });
    const loop = "i=0; while [ $i -lt 100 ]; do i=$((i+1)); done";
    for (const [name, script] of [["substitution", `x=$(${loop}; echo in); echo SENTINEL > sub`], ["pipeline", `{ ${loop}; echo in; } | cat; echo SENTINEL > pipe`], ["condition", `if ${loop}; then echo in; fi; echo SENTINEL > cond`]]) {
      const r = await host.exec(PERSON, script);
      const after = await read(ws, "/" + { substitution: "sub", pipeline: "pipe", condition: "cond" }[name]);
      // (the actual scope, recorded: whether the command after ran is just-bash's, and the outcome stays ordinary)
      check(r.kind === "exit", `a loop limit inside a ${name}: an ordinary outcome (exit ${r.code}); the command after it ${after === null ? "did not run" : "ran"} (upstream scope) (${show(r)})`);
    }
  }
  // the script's own words and status are never a limit
  {
    const { host } = await fresh("up-forged", { bash: { commands: 50 } });
    const r = await host.exec(PERSON, `echo "bash: too many commands executed (>50), increase executionLimits.maxCommandCount" >&2; exit 126`);
    check(r.kind === "exit" && r.code === 126, `a user-forged just-bash limit message with 126 stays an ordinary exit (${show(r)})`);
  }
}

// ---------------------------------------------------------------- step 3: output_bytes (ruling C, with the correctness review's conditions)
// The module counts in the worker and sends at most the remaining allowance, with {producedBytes, deliveredBytes,
// exceeded}; the page charges deliveredBytes, types `exceeded`, and the run stays latched.  Past the fixed backstop
// (32 MiB) a result is just-bash's own ordinary 126 (the OUTPUT-BACKSTOP exception).
async function output(check) {
  const K = 65536;
  // one command, one result: at the allowance delivered whole; one past, typed, nothing delivered
  {
    const { ws, host } = await fresh("out-one", { bash: { output_bytes: K } });
    await ws.create("/at", { content: new Uint8Array(K).fill(97) });
    await ws.create("/past", { content: new Uint8Array(K + 1).fill(97) });
    let run = host.run(PERSON);
    const r1 = await run.invoke("cat at");
    check(r1.code === 0 && u8(r1.stdout) === K && run.ledger().output_bytes === K, `a cat of exactly the allowance (${K} bytes) is delivered whole and charged (${u8(r1.stdout ?? "")} bytes; ${JSON.stringify(run.ledger())})`);
    run = host.run(PERSON);
    const r2 = await run.invoke("cat past");
    check(typed(r2, "output_bytes") && !("stdout" in r2) && run.ledger().output_bytes <= K, `a cat of the allowance + 1 is typed bash.output_bytes; nothing is delivered, at most the allowance charged (${show(r2)}; ${JSON.stringify(run.ledger())})`);
    check(typed(await run.invoke("echo more"), "output_bytes"), `and the run stays latched: the next invocation is refused`);
    // the same in small chunks
    run = host.run(PERSON);
    const r3 = await run.invoke(`i=0; while [ $i -lt ${Math.ceil(K / 16) + 1} ]; do echo 0123456789abcde; i=$((i+1)); done`);
    check(typed(r3, "output_bytes"), `small chunks crossing the allowance: the same typed outcome (${show(r3)})`);
  }
  // across invocations: the remainder rule
  {
    const { host } = await fresh("out-remainder", { bash: { output_bytes: K } });
    const run = host.run(PERSON);
    const a = await run.invoke("printf '%40000s'");
    const b = await run.invoke("printf '%30000s'");
    check(a.code === 0 && u8(a.stdout) === 40000 && typed(b, "output_bytes") && run.ledger().output_bytes === K, `40000 bytes, then 30000 of the 25536 left: the second typed, the run charged exactly ${K} (${JSON.stringify(run.ledger())})`);
  }
  // a scalar at the cut: 2 bytes left before a 3-byte scalar; nothing of it delivered, the run latched anyway
  {
    const { host } = await fresh("out-scalar", { bash: { output_bytes: K } });
    const run = host.run(PERSON);
    const a = await run.invoke(`printf '%${K - 2}s'`);
    const b = await run.invoke("printf '€'");
    const c = await run.invoke("true");
    check(u8(a.stdout) === K - 2 && typed(b, "output_bytes") && run.ledger().output_bytes === K - 2 && typed(c, "output_bytes"), `2 bytes left, then a 3-byte scalar: none of it delivered, deliveredBytes 0 charged, typed, and even an invocation with no output is refused after (${JSON.stringify(run.ledger())}; ${show(c)})`);
  }
  // stdout then stderr, at a scalar boundary
  {
    const { host } = await fresh("out-order", { bash: { output_bytes: K } });
    const run = host.run(PERSON);
    const a = await run.invoke(`printf '%${K - 4}s'`);
    const b = await run.invoke("printf ab; printf cd >&2; printf ef >&2");
    check(a.code === 0 && typed(b, "output_bytes") && run.ledger().output_bytes === K, `stdout's 2 bytes, then 2 of stderr's 4: the prefix within the allowance, in that order (${JSON.stringify(run.ledger())})`);
  }
  // forged text stays ordinary
  {
    const { host } = await fresh("out-forged", { bash: { output_bytes: K } });
    const r = await host.exec(PERSON, `echo "bash: bash.output_bytes exceeded (${K})" >&2; exit 125`);
    check(r.kind === "exit" && r.code === 125, `a script's own output_bytes words with 125 stay an ordinary exit (${show(r)})`);
  }
  // (r2, the correctness review B3-A5-2: just-bash stops a result after a full backstop of output, and the result carries that stdout
  // AND its diagnostic: the whole of what is sent stays within the backstop, ordinary, marked truncated, never typed)
  {
    const { host } = await fresh("out-backstop-total", { bash: { output_bytes: 512 * 2 ** 20 } });
    const r = await host.exec(PERSON, `printf '%${L.OUTPUT_BACKSTOP}s'; echo x`);
    const total = u8(r.stdout ?? "") + u8(r.stderr ?? "");
    check(r.kind === "exit" && r.code !== 0 && r.truncated === true && total <= L.OUTPUT_BACKSTOP, `a full backstop of stdout, then just-bash's stop: stdout + stderr together within ${L.OUTPUT_BACKSTOP} bytes, ordinary (exit ${r.code}), marked truncated, never typed (${total} bytes delivered)`);
  }
  // past the fixed backstop: just-bash's own stop, ordinary, never typed or attributed (the OUTPUT-BACKSTOP exception)
  {
    const { host } = await fresh("out-backstop", { bash: { output_bytes: 512 * 2 ** 20 } });
    const tb = performance.now();
    const r = await host.exec(PERSON, `printf '%${L.OUTPUT_BACKSTOP + 1}s'; echo after`);
    const msb = performance.now() - tb, heap = performance.memory?.usedJSHeapSize;
    check(r.kind === "exit" && r.code === 126 && u8(r.stdout) <= L.OUTPUT_BACKSTOP, `a result past the ${L.OUTPUT_BACKSTOP}-byte backstop is just-bash's own 126: ordinary, never typed (${Math.round(msb)} ms; the page's used heap after: ${heap ?? "n/a"} bytes) (${show({ kind: r.kind, code: r.code, bytes: u8(r.stdout ?? ""), stderr: r.stderr })})`);
  }
}
