// A saved copy put back into a folder of a host (host/src/drive/restore.ts): every file as it was saved; what's there is
// never replaced, nothing is written through a link to elsewhere, and a home folder's own settings are left out.
//   bun web/cloud/hostdrive/test-drive-restore.mjs
// ci: checks.3 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plainName, restore } from "../../../host/src/drive/restore.ts";
import { withoutHardLinks } from "../../../host/src/files/place.ts";
import { settings } from "../../../host/src/drive/settings.ts";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-restore");
const root = mkdtempSync(join(tmpdir(), "sbdriveb-"));
const { store, core, put, PASS, volumeStore, saveIn, copyOf } = await workshop(root);

{
  // Two files in one large pack. The core asks for each part separately, the store gives the whole pack.
  const v = await store.volume(), W = join(root, "parts-src"), T = join(root, "parts"), a = randomBytes(1 << 20), b = randomBytes(1 << 20);
  put(W, "a", a); put(W, "b", b); await saveIn(v, W);
  const source = await volumeStore(v, "ro"), get = source.get.bind(source);
  let packs = 0;
  source.get = async (key) => {
    const r = await get(key);
    if (key.startsWith("repo/data/") && r?.body.length > a.length) packs++;
    return r;
  };
  const r = await restore({ folder: T, password: PASS, never: [], homes: [], generation: 0 }, { store: source, core }).catch((error) => ({ error }));
  ok(r.files === 2 && packs === 1 && readFileSync(join(T, "a")).equals(a) && readFileSync(join(T, "b")).equals(b), "two parts restored from one fetch of their pack", [packs, r.error?.kind ?? r]);
}

{
  // folders with nothing in them, and repositories, from a copy that has them and from one that an older program saved
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.org", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.org" };
  const git = (d, ...a) => { const r = spawnSync("git", ["-C", d, ...a], { env, encoding: "utf8" }); return `${r.status} ${(r.stdout + r.stderr).trim()}`; };
  const W = join(root, "repos"), dir = (p) => mkdirSync(join(W, p), { recursive: true });
  dir("packed"); git(join(W, "packed"), "init", "-q", "-b", "main"); put(W, "packed/f", "1\n"); git(join(W, "packed"), "add", "."); git(join(W, "packed"), "commit", "-qm", "one"); git(join(W, "packed"), "tag", "v1"); git(join(W, "packed"), "gc", "-q");
  dir("fresh"); git(join(W, "fresh"), "init", "-q", "-b", "main");
  git(W, "clone", "-q", "--bare", "packed", "bare.git"); git(join(W, "bare.git"), "gc", "-q");
  dir("lost"); git(join(W, "lost"), "init", "-q"); put(W, "lost/.git/packed-refs", "# pack-refs with: peeled fully-peeled sorted\n"); dir("plain/none"); put(W, "notes/HEAD", "ref: refs/heads/main\n");
  const names = ["packed", "fresh", "bare.git"], state = (d) => names.map((n) => [n === "bare.git" ? "" : git(join(d, n), "status", "--short"), git(join(d, n), "log", "--oneline", "--all"), git(join(d, n), "tag"), git(join(d, n), "fsck", "--full")].join("|")).join("\n"), want = state(W);
  const back = async (v, T, o = {}) => restore({ folder: T, password: PASS, never: [], homes: [], generation: 0, ...o.job }, { store: await volumeStore(v, "ro"), core }).catch((e) => ({ error: e }));
  const v = await store.volume(), T = join(root, "repos-new"), s = await saveIn(v, W, { rules: { git: true } }), r = await back(v, T);
  ok(!s.error && !r.missing && r.bare === undefined && r.mended === undefined && state(T) === want && !/fatal/.test(want) && existsSync(join(T, "plain/none")) && existsSync(join(T, "packed/.git/refs/heads")), "an empty folder and repositories, also without a loose file or a commit, come back as they were", [s.error?.message, r, state(T)]);
  put(T, "packed/g", "2\n"); git(join(T, "packed"), "add", "."); ok(git(join(T, "packed"), "commit", "-qm", "two").startsWith("0"), "…and take a commit");
  // (as an older program left it: none of those folders, and no mark)
  const O = join(root, "repos-old"), v2 = await store.volume(); cpSync(W, O, { recursive: true, preserveTimestamps: true });
  const strip = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) strip(join(d, e.name)); if (!readdirSync(d).length) rmSync(d, { recursive: true }); }; strip(O);
  await saveIn(v2, O, { rules: { git: true } });
  { const s = await volumeStore(v2), h = await s.get("HEAD"), x = JSON.parse(new TextDecoder().decode(h.body)); delete x.empty; await s.swap("HEAD", new TextEncoder().encode(JSON.stringify(x)), h.etag); }
  const T2 = join(root, "repos-mended"), r2 = await back(v2, T2);
  ok(r2.bare === true && r2.mended === 3 && r2.partial === 1 && r2.part === "lost/.git" && state(T2) === want && !existsSync(join(T2, "lost/.git/refs")) && !existsSync(join(T2, "notes/refs")) && !existsSync(join(T2, "plain")), "from an older copy: the folders a repository needs are made and that's said; one with more missing is left, and named", [r2, state(T2)]);
  // (only what's never saved is in some of those folders: they aren't empty, and not in the copy, whatever it says)
  const J = join(root, "repos-junk"), v3 = await store.volume(); cpSync(join(W, "packed"), join(J, "packed"), { recursive: true, preserveTimestamps: true }); for (const d of ["heads", "tags"]) writeFileSync(join(J, "packed/.git/refs", d, ".DS_Store"), "x");
  await saveIn(v3, J, { rules: { git: true } }); const TJ = join(root, "repos-junk-back"), rj = await back(v3, TJ);
  ok(rj.bare === undefined && rj.mended === 1 && !git(join(TJ, "packed"), "status").includes("fatal"), "…also where the copy has its empty folders, and these had something in them that isn't saved", rj);
  // (a save that's cut off after each of its steps in turn, and goes on: a repository with loose refs, one packed, one of an older program's copy, and some between. Each
  //  copy is brought back as it is, and as a program without the marks would have left it)
  const plain = async (v) => { const s = await volumeStore(v, "ro"), get = s.get.bind(s); s.get = async (k) => { const r = await get(k); if (k !== "HEAD") return r; const { empty: _e, unfinished: _u, ...h } = JSON.parse(new TextDecoder().decode(r.body)); return { ...r, body: new TextEncoder().encode(JSON.stringify(h)) }; }; return s; };
  await Promise.all(["loose", "packed", "older", "packed and loose", "detached", "two packs"].map(async (kind) => {
    const G = join(root, `repos-cut-${kind.replaceAll(" ", "-")}`), P = join(G, "p"), g = "p/.git", said = [], v = await store.volume(), state = `${G}-state`, own = (d) => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length : 0);
    mkdirSync(P, { recursive: true }); git(P, "init", "-q", "-b", "main"); for (const n of [1, 2]) { put(G, `p/f${n}`, `${n}\n`); git(P, "add", "."); git(P, "commit", "-qm", `c${n}`); if (n === 1 && kind === "packed and loose") git(P, "gc", "-q"); if (n === 1 && kind === "detached") git(P, "checkout", "-q", "--detach"); if (kind === "two packs") git(P, "repack", "-dq"); }
    if (kind === "two packs") git(P, "pack-refs", "--all"); if (kind === "packed and loose") git(P, "branch", "side"); if (["packed", "older"].includes(kind)) git(P, "gc", "-q");
    // (fewer files that say nothing: each step is a copy brought back twice)
    const few = !["loose", "packed", "older"].includes(kind); if (few) rmSync(join(P, ".git/hooks"), { recursive: true, force: true });
    if (kind === "older") { const from = `${G}-from`; cpSync(G, from, { recursive: true, preserveTimestamps: true }); strip(from); await saveIn(v, from, { rules: { git: true } }); const s = await volumeStore(v), h = await s.get("HEAD"), x = JSON.parse(new TextDecoder().decode(h.body)); delete x.empty; await s.swap("HEAD", new TextEncoder().encode(JSON.stringify(x)), h.etag); }
    for (let i = 0; i < (few ? 3 : 12); i++) put(G, `zz/${i}`, `${i}\n`);
    const real = git(P, "log", "--oneline", "--all");
    for (let k = 1, over = false; !over && k < 30; k++) {
      const s = await volumeStore(v), swap = s.swap.bind(s); let n = 0; s.swap = async (...a) => { if (a[0] === "HEAD" && ++n > 1) throw new Error("cut"); return swap(...a); };
      over = !(await saveIn(v, G, { rules: { git: true }, state, step: { files: few ? 3 : 5 }, store: s })).error;
      const h = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)), D = `${G}-back-${k}`, r = await back(v, D), D2 = `${D}-plain`, q = await restore({ folder: D2, password: PASS, never: [], homes: [], generation: 0 }, { store: await plain(v), core });
      const whole = own(join(D, g)) === own(join(G, g));
      said.push([k, over, whole, h.empty, h.unfinished, !!r.unfinished, !!r.bare, r.mended ?? 0, q.mended ?? 0, !q.mended || (whole && git(join(D2, "p"), "log", "--oneline", "--all") === real), !over || git(join(D, "p"), "log", "--oneline", "--all") === real]);
    }
    ok(said.length > 3 && said.at(-1)[1] && said.every(([, over, , empty, un, tells, bare, made, , fine, last]) => (over ? empty === 1 && un === undefined && !tells : empty === 0 && un === 1 && tells) && !bare && !made && fine && last) && said.some((x) => !x[2]) === (kind !== "older") && said.some((x) => x[8]) === ["packed", "older", "two packs"].includes(kind), `cut off after any step, ${kind}: the copy says that its save isn't over, till it is; nothing is made in a repository then; and without that word only where all its files are back`, said);
  }));
  {
    // (copies in which files of a repository are missing, though it has packed refs, or a commit in HEAD, and objects; and the same whole. As a program without the marks left them)
    const made = async (name, f, cut) => {
      const G = join(root, `named-${name}`), P = join(G, "p"), g = join(P, ".git"); mkdirSync(P, { recursive: true }); git(P, "init", "-q", "-b", "main"); const commit = (n) => { put(G, `p/f${n}`, `${n}\n`); git(P, "add", "."); git(P, "commit", "-qm", `c${n}`); }; commit(1); commit(2);
      f((...a) => git(P, ...a), commit, g); const was = [git(P, "log", "--oneline", "--all"), git(P, "log", "--oneline"), git(P, "fsck")].join("|"), out = [];
      for (const how of [null, cut]) {
        how?.(g); strip(G); const v = await store.volume(); await saveIn(v, G, { rules: { git: true } }); const D = join(root, `named-${name}-${how ? "cut" : "all"}`), r = await restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await plain(v), core });
        out.push(r.mended ?? 0, r.partial ?? 0); if (!how) out.push([git(join(D, "p"), "log", "--oneline", "--all"), git(join(D, "p"), "log", "--oneline"), git(join(D, "p"), "fsck")].join("|") === was);
      }
      return out;
    };
    const packs = (g, x) => readdirSync(join(g, "objects/pack")).filter((n) => n.endsWith(x)).map((n) => join(g, "objects/pack", n)), loose = (g) => readdirSync(join(g, "objects")).filter((n) => /^[0-9a-f]{2}$/.test(n)).map((n) => join(g, "objects", n)), rm = (p) => rmSync(p, { recursive: true, force: true });
    const pack = (run) => { run("repack", "-dq"); run("pack-refs", "--all"); }, two = (run, commit) => { run("repack", "-dq"); commit(3); pack(run); };
    const rows = await Promise.all([
      ["a branch that its log says is further on", (run, commit) => { run("gc", "-q"); commit(3); pack(run); }, (g) => writeFileSync(join(g, "packed-refs"), readFileSync(join(g, "packed-refs"), "utf8").replace(/^[0-9a-f]{40}(?= refs\/heads\/main$)/m, readFileSync(join(g, "logs/HEAD"), "utf8").split("\n")[1].slice(41, 81)))],
      ["a branch that only a log has", (run) => { run("branch", "side"); run("pack-refs", "--all"); }, (g) => writeFileSync(join(g, "packed-refs"), readFileSync(join(g, "packed-refs"), "utf8").replace(/^.* refs\/heads\/side\n/m, ""))],
      ["the commit in HEAD, with no pack", (run) => { run("checkout", "-q", "--detach"); run("pack-refs", "--all"); rm(join(root, "named-2/p/.git/logs")); }, (g) => { const id = readFileSync(join(g, "HEAD"), "utf8").trim(); rm(join(g, "packed-refs")); rm(join(g, "objects", id.slice(0, 2), id.slice(2))); }],
      ["a pack without its list, beside a whole one", two, (g) => { rm(packs(g, ".idx")[0]); rm(join(g, "objects/info/packs")); }],
      ["a list without its pack", two, (g) => { rm(packs(g, ".pack")[0]); rm(join(g, "objects/info/packs")); }],
      ["a pack that's noted and isn't there", (run, commit) => { two(run, commit); run("update-server-info"); }, (g) => { const p = packs(g, ".pack")[0]; for (const x of ["pack", "idx", "rev"]) rm(p.replace(/pack$/, x)); }],
    ].map(async ([what, f, cut], i) => [what, ...(await made(String(i), f, cut))]));
    for (const [what, ...x] of rows) ok(x.join() === "1,0,true,0,1", `a repository in a copy without the marks: made whole when all of it is there; not without ${what}`, x);
  }
  {
    // (a submodule's repository is in that of the one it's in; and one with a staged file and no commit)
    const S = join(root, "repos-sub"), O = join(S, "outer"); mkdirSync(O, { recursive: true }); git(O, "init", "-q", "-b", "main"); git(O, "-c", "protocol.file.allow=always", "submodule", "add", "-q", join(W, "packed"), "in"); git(O, "commit", "-qm", "with one"); git(O, "gc", "-q"); git(join(O, "in"), "remote", "set-head", "origin", "-d"); git(join(O, "in"), "gc", "-q");
    mkdirSync(join(S, "staged")); git(join(S, "staged"), "init", "-q", "-b", "main"); put(S, "staged/a", "a\n"); git(join(S, "staged"), "add", ".");
    const sees = (d) => [git(join(d, "outer"), "status", "--short"), git(join(d, "outer"), "submodule", "status"), git(join(d, "outer/in"), "log", "--oneline", "--all"), git(join(d, "outer/in"), "fsck")].join("|"), was = sees(S);
    strip(S); const vs = await store.volume(); await saveIn(vs, S, { rules: { git: true } }); const D = join(root, "repos-sub-back"), r = await restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await plain(vs), core });
    ok(existsSync(join(D, "outer/.git/modules/in/refs/heads")) && r.mended === 2 && r.partial === 1 && r.part === "staged/.git" && sees(D) === was && !was.includes("fatal"), "a submodule's repository is made whole like any other; one with a staged file and no commit is said not to be complete", [r, was, sees(D)]);
  }
  {
    // (what's done in a folder between the look at it and the reading: `at`, one for each time that HEAD is read; `then`, as the first look comes to its end)
    const during = async (v, at, then) => { const s = await volumeStore(v), get = s.get.bind(s), swap = s.swap.bind(s); let n = 0, w = 0; s.get = async (k) => { const r = await get(k); if (k === "HEAD") at[n++]?.(); return r; }; s.swap = async (...a) => { const r = await swap(...a); if (a[0] === "HEAD" && !w++) then?.(); return r; }; return { s, looks: () => n }; };
    const headOf = async (v) => JSON.parse(new TextDecoder().decode((await (await volumeStore(v)).get("HEAD")).body));
    const made = (name) => { const G = join(root, name), P = join(G, "p"); mkdirSync(P, { recursive: true }); git(P, "init", "-q", "-b", "main"); for (const n of [1, 2]) { put(G, `p/f${n}`, `${n}\n`); git(P, "add", "."); git(P, "commit", "-qm", `c${n}`); } return { G, P }; };
    const same = (P, D) => ["log --oneline --all", "fsck --full", "status --short"].every((c) => { const [a, b] = [P, join(D, "p")].map((d) => git(d, ...c.split(" "))); return a === b && a.startsWith("0"); });
    {
      const { G, P } = made("packs-1"), v = await store.volume(), { s, looks } = await during(v, [() => git(P, "gc", "-q", "--prune=now")]), r = await saveIn(v, G, { rules: { git: true }, store: s }), h = await headOf(v), D = join(root, "packs-1-back"), b = await back(v, D);
      ok(!r.error && looks() === 2 && h.empty === 1 && h.unfinished === undefined && !b.unfinished && !b.partial && same(P, D), "git packs a repository while it's saved: the save looks once more, and all of it is there", [r, looks(), h, b, git(join(D, "p"), "log", "--oneline", "--all")]);
    }
    {
      const { G, P } = made("packs-2"), v = await store.volume(), state = join(root, "packs-2-state"), pack = () => git(P, "gc", "-q", "--prune=now");
      const { s, looks } = await during(v, [pack, pack], () => { put(G, "p/f3", "3\n"); git(P, "add", "."); git(P, "commit", "-qm", "c3"); }), r = await saveIn(v, G, { rules: { git: true }, state, store: s }), h = await headOf(v), b = await back(v, join(root, "packs-2-back"));
      const next = await saveIn(v, G, { rules: { git: true }, state }), h2 = await headOf(v), D = join(root, "packs-2-next"), b2 = await back(v, D);
      ok(!r.error && r.again && looks() === 2 && h.unfinished === 1 && h.empty === 0 && b.unfinished && !b.mended, "…and again meanwhile: the copy says that the save isn't over", [r, looks(), h, b]);
      ok(!next.error && h2.unfinished === undefined && h2.empty === 1 && !b2.unfinished && same(P, D), "…till the next one, which has all of it", [next, h2, b2]);
    }
    // (…and what's done while the look goes through the folders: `f`, once in each look, as it comes to `dir`.  A look begins at the top `G`, in which no file is)
    const asLooked = (G, dir, f) => { let on = false; const l = []; l.some = (is) => { if (is(G) && !is(join(G, "p"))) on = true; else if (on && is(dir)) { on = false; f(); } return false; }; return l; };
    const commit = (G, P, n) => { put(G, `p/g${n}`, `${n}\n`); git(P, "add", "."); git(P, "commit", "-qm", `more ${n}`); };
    for (const [name, twice, how] of [["a pack made, with a commit, after the look came to the packs", 1, "walk"], ["refs packed after the look came to them", 1, "refs"], ["a commit between the look and the reading", 1, "read"]].flatMap(([n, , h]) => [[n, false, h], [n, true, h]])) {
      const at = `during-${how}-${twice}`, { G, P } = made(at), v = await store.volume(), state = join(root, `${at}-state`); let k = 0;
      git(P, "branch", "other");
      const act = () => { if (k++ > (twice ? 1 : 0)) return; if (how !== "refs") commit(G, P, k); else { git(P, "update-ref", `refs/heads/new${k}`, "HEAD~1"); git(P, "pack-refs", "--all", "--prune"); } if (how === "walk") git(P, "repack", "-dq"); };
      const { s, looks } = await during(v, how === "read" ? [act, act] : [], twice && how === "read" ? () => commit(G, P, "between") : undefined), rules = { git: true, ...(how === "read" ? {} : { never: asLooked(G, join(P, ".git/refs"), act) }) };
      const r = await saveIn(v, G, { rules, state, store: s }), h = await headOf(v), D = join(root, `${at}-back`), b = await back(v, D), next = twice && (await saveIn(v, G, { rules: { git: true }, state })), h2 = await headOf(v), D2 = join(root, `${at}-next`), b2 = twice && (await back(v, D2));
      if (!twice) ok(!r.error && looks() === 2 && h.empty === 1 && h.unfinished === undefined && !b.unfinished && !b.partial && same(P, D), `${name}: looked at once more, and all of it is there`, [r, looks(), h, b, git(join(D, "p"), "log", "--oneline", "--all"), git(join(D, "p"), "fsck")]);
      else ok(!r.error && r.again && looks() === 2 && h.unfinished === 1 && b.unfinished && !b.mended && !next.error && h2.unfinished === undefined && !b2.unfinished && same(P, D2), `…twice: the copy says that the save isn't over, till the next one`, [how, r, looks(), h, b, next, h2, b2]);
    }
    {
      const { G, P } = made("during-pack"), v = await store.volume(); let k = 0;
      const { s, looks } = await during(v, []), r = await saveIn(v, G, { rules: { git: true, never: asLooked(G, join(P, ".git/refs"), () => { if (!k++) git(P, "repack", "-q"); }) }, store: s }), h = await headOf(v), D = join(root, "during-pack-back"); await back(v, D);
      ok(!r.error && looks() === 2 && h.unfinished === undefined && readdirSync(join(D, "p/.git/objects/pack")).some((n) => n.endsWith(".pack")) && same(P, D), "a new pack alone, all else as it was: looked at once more, and it's there", [r, looks(), h]);
    }
    {
      // (the clock was two hours ahead as git wrote all this, and is right now)
      const { G, P } = made("clock-ahead"), v = await store.volume(), late = () => Date.now() - 2 * 3600_000; git(P, "pack-refs", "--all"); const { s, looks } = await during(v, []), r = await saveIn(v, G, { rules: { git: true }, store: s, now: late }), h = await headOf(v), D = join(root, "clock-ahead-back"), b = await back(v, D);
      ok(!r.error && looks() === 1 && h.unfinished === undefined && !b.unfinished && same(P, D), "a repository written while the clock was ahead: no second look, and the save is over", [r, looks(), h, b]);
      let k = 0; const w = await store.volume(), y = await during(w, [() => { if (!k++) commit(G, P, "ahead"); }]), r2 = await saveIn(w, G, { rules: { git: true }, store: y.s, now: late }), h2 = await headOf(w), D2 = join(root, "clock-ahead-2"); await back(w, D2);
      ok(!r2.error && y.looks() === 2 && h2.unfinished === undefined && same(P, D2), "…but a commit between the look and the reading is seen all the same", [r2, y.looks(), h2]);
    }
    {
      // (refs in tables, as git has them from 2.45 on; this git may be older: the files alone)
      const G = join(root, "tables"), g = "p/.git", v = await store.volume(); for (const [p, t] of [["HEAD", "ref: refs/heads/.invalid\n"], ["config", "[core]\n\trepositoryformatversion = 1\n[extensions]\n\trefstorage = reftable\n"], ["refs/heads", "this repository uses the reftable format\n"], ["reftable/tables.list", "one.ref\n"], ["reftable/one.ref", "one\n"], [`objects/ab/${"c".repeat(38)}`, "x\n"]]) put(G, `${g}/${p}`, t);
      const { s, looks } = await during(v, [() => { put(G, `${g}/reftable/two.ref`, "two\n"); put(G, `${g}/reftable/tables.list`, "two.ref\n"); rmSync(join(G, g, "reftable/one.ref")); }]), r = await saveIn(v, G, { rules: { git: true }, store: s }), h = await headOf(v), D = join(root, "tables-back"), b = await back(v, D);
      ok(!r.error && looks() === 2 && h.unfinished === undefined && !b.mended && !b.partial && !b.bare && readFileSync(join(D, g, "reftable/two.ref"), "utf8") === "two\n" && !existsSync(join(D, g, "reftable/one.ref")), "a repository with its refs in tables: looked at once more when they change, and nothing is said of it", [r, looks(), h, b]);
    }
    {
      const G = join(root, "comes-and-goes"), v = await store.volume(), tmp = (n) => put(G, `t/${n}`, `${n}\n`), out = (n) => () => rmSync(join(G, `t/${n}`)); put(G, "a", "a\n"); put(G, "t/kept", "kept\n"); tmp("one");
      const { s, looks } = await during(v, [out("one"), out("two")], () => tmp("two")), r = await saveIn(v, G, { store: s }), h = await headOf(v), b = await back(v, join(root, "comes-and-goes-back"));
      ok(!r.error && looks() === 2 && h.unfinished === undefined && h.empty === 1 && b.files === 2 && !b.unfinished, "a folder in which files come and go all the time: looked at once more, and the save is over", [r, looks(), h, b]);
    }
  }
  // (an older program saved after a newer one: no mark, and they're in it)
  { const s = await volumeStore(v), h = await s.get("HEAD"), x = JSON.parse(new TextDecoder().decode(h.body)); delete x.empty; await s.swap("HEAD", new TextEncoder().encode(JSON.stringify(x)), h.etag);
    const TU = join(root, "repos-unmarked"), ru = await back(v, TU); ok(ru.bare === true && !ru.mended && existsSync(join(TU, "plain/none")) && state(TU) === want, "a copy that has them, without the mark: they come back", ru); }
  const T3 = join(root, "repos-part"); put(T3, "packed/.git/config", "another\n"); const far = join(root, "repos-far"); mkdirSync(far); mkdirSync(join(T3, "bare.git")); symlinkSync(far, join(T3, "bare.git/refs"));
  const r3 = await back(v2, T3);
  ok(r3.mended === 1 && r3.partial === 3 && !existsSync(join(T3, "packed/.git/refs")) && readdirSync(far).length === 0, "a file of one isn't back, or a link is in the way: nothing is made there", r3);
}

{
  // a copy put back: what's there is never replaced, and nothing is written elsewhere
  const v = await store.volume(), W = join(root, "back-src"), T = join(root, "back"), far = join(root, "far");
  put(W, "a.txt", "alpha\n"); put(W, "sub/b.txt", "beta\n"); put(W, "sub/deep/c.bin", randomBytes(300_000)); put(W, "run.sh", "#!/bin/sh\n"); chmodSync(join(W, "run.sh"), 0o750); put(W, "ro.txt", "ro\n"); chmodSync(join(W, "ro.txt"), 0o400); put(W, "link/d.txt", "delta\n"); put(W, "link/in/e.txt", "eps\n"); put(W, "empty", "");
  const s1 = await saveIn(v, W), g = s1.generation;
  const back = async (folder, o = {}) => restore({ folder, password: PASS, never: [], homes: [], generation: 0, ...o }, { store: await volumeStore(v, "ro"), core }).catch((e) => ({ error: e }));
  const r = await back(T);
  const list = (d, p = "") => readdirSync(join(d, p), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(d, join(p, e.name)) : [join(p, e.name)])).sort();
  ok(r.files === 8 && r.kept === 0 && JSON.stringify(list(T)) === JSON.stringify(list(W)) && list(W).every((p) => { const a = statSync(join(W, p)), b = statSync(join(T, p)); return readFileSync(join(W, p)).equals(readFileSync(join(T, p))) && a.mode === b.mode && Math.floor(a.mtimeMs) === Math.floor(b.mtimeMs); }), "a copy put back: every file, with its time and permissions, and nothing else", r);
  const s2 = await saveIn(v, T);
  ok(s2.steps === 0 && s2.generation === g, "saved from there again by the same host, there's nothing to send", s2);
  const r2 = await back(T);
  ok(r2.files === 0 && r2.had === 8 && r2.kept === 0, "put back once more: all there already", r2);
  rmSync(join(T, "sub/b.txt")); writeFileSync(join(T, "a.txt"), "the person's own, newer\n"); rmSync(join(T, "run.sh")); mkdirSync(join(T, "run.sh"));
  mkdirSync(far); rmSync(join(T, "link"), { recursive: true }); symlinkSync(far, join(T, "link"));
  const r3 = await back(T);
  ok(r3.files === 1 && readFileSync(join(T, "sub/b.txt"), "utf8") === "beta\n" && readFileSync(join(T, "a.txt"), "utf8") === "the person's own, newer\n" && statSync(join(T, "run.sh")).isDirectory() && r3.kept === 4 && r3.names.includes("a.txt"), "over a folder with files: what's missing is put back, what's there stays, and is counted", r3);
  ok(readdirSync(far).length === 0, "a folder that's a link to elsewhere: nothing is written through it", readdirSync(far));
  ok(readdirSync(T, { recursive: true }).every((n) => !/\.restoring$/.test(n)), "no half-written file is left");
  if (process.getuid?.() !== 0) {
    const shut = join(root, "back-shut"); mkdirSync(join(shut, "sub"), { recursive: true }); chmodSync(join(shut, "sub"), 0o555);
    const r4 = await back(shut); chmodSync(join(shut, "sub"), 0o755);
    ok(r4.missing === 2 && r4.kept === 2 && r4.files === 6 && r3.missing === 3, "what couldn't be put back is told apart from what's there under its name", [r4, r3]);
  }
  {
    // the disk fails at a step, each step in turn: it ends there and says so, and another time brings the rest
    const at = async (what, nth, code, folder) => {
      let n = 0;
      const e = await restore({ folder, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, disk: (w) => { if (w === what && ++n === nth) throw Object.assign(new Error(code), { code }); } }).catch((x) => ({ error: x }));
      return e.error ? e.error.code : e.missing ? "missing" : "whole";
    };
    const all = [];
    for (const what of ["folder", "file", "bytes", "name", "sync"]) for (const [code, said] of [["ENOSPC", "room"], ["EDQUOT", "room"], ["EIO", "EIO"], ["EROFS", "EROFS"]]) {
      const D = join(root, `fails-${what}-${code}`), got = [await at(what, 2, code, D), await at("none", 0, "", D)];
      all.push([what, code, got.join(), JSON.stringify(list(D)) === JSON.stringify(list(W))]);
      if (got[0] !== said) all.at(-1).push("FIRST");
    }
    ok(all.every((x) => x.length === 4 && x[2].endsWith(",whole") && x[3]), "no room, a quota, an error of the disk, a disk that's read only, at a folder, a file, its bytes, its name or the end: it stops and says so, and the next time brings the rest", all.filter((x) => x.length > 4 || !x[2].endsWith(",whole") || !x[3]));
    const D = join(root, "fails-one");
    ok((await at("folder", 1, "EACCES", D)) !== "room" && (await at("name", 1, "EACCES", join(root, "fails-two"))) === "missing", "what fails for one of them alone leaves out that one, and it's counted");
    // (looked at before anything is made: room for the bytes, and for the names where the disk has a number of them)
    const has = async (n, free) => { const F = join(root, `has-${n}`), e = await restore({ folder: F, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, free: () => ({ bavail: 1e6, bsize: 4096, files: 1000, ffree: 1000, ...free }) }).catch((x) => ({ error: x })); return [e.error?.code ?? e.files, readdirSync(F).length > 0].join(); };
    const looks = [await has(1, { bavail: 10 }), await has(2, { ffree: 11 }), await has(3, { ffree: 12 }), await has(4, { files: 0, ffree: 0 })];
    ok(looks.join(" ") === "room,false room,false 8,true 8,true", "too few bytes, or too few names left for its files and folders: said before the first is made", looks);
    {
      // the disk fills up while it's put back: asked before each file, and some of it is left. Another time brings the rest
      const F = join(root, "filling"), full = 1e8; let left = 1e9, n = 0, asked = 0;
      const st = await volumeStore(v, "ro"), go = (free) => restore({ folder: F, password: PASS, never: [], homes: [], generation: 0 }, { store: st, core, free }).catch((x) => ({ error: x }));
      const e = await go(() => { if (++n > 3) left = full; return { bavail: left, bsize: 1, files: 0, ffree: 0 }; }), some = Object.keys(list(F)).length;
      const r = await go(() => { asked++; return { bavail: 1e9, bsize: 1, files: 0, ffree: 0 }; });
      ok(e.error?.code === "room" && n > 3 && some > 0 && !r.error && r.had > 0 && r.files > 0 && r.had + r.files === 8 && JSON.stringify(list(F)) === JSON.stringify(list(W)) && asked === r.files + 1, "the disk fills up on the way: it ends there with some of it left free, and another time brings the rest", [e.error?.code ?? e, n, some, r, asked]);
      const size = list(W).reduce((n, p) => n + statSync(join(W, p)).size, 0), tight = async (n) => (await restore({ folder: join(root, `tight-${n}`), password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, free: () => ({ bavail: Math.ceil(size * n), bsize: 1, files: 0, ffree: 0 }) }).catch((x) => ({ error: x }))).error?.code ?? "back";
      const at = [await tight(1.05), await tight(1.2)];
      ok(size > 100 && at.join() === "room,back", "a tenth of what's free stays free", [size, at]);
    }
    {
      // (only what can be put there takes room: not what a file, a link or a folder that can't be written is in the way of)
      const vp = await store.volume(), S = join(root, "room-src"), got = [];
      put(S, "a", "a\n"); put(S, "sub/b", "b\n"); put(S, "sub/in/c", Buffer.alloc(9000)); await saveIn(vp, S);
      const ways = { file: (p) => writeFileSync(p, "a file\n"), link: (p) => symlinkSync(root, p), ...(process.getuid?.() !== 0 ? { shut: (p) => mkdirSync(p, { mode: 0o555 }) } : {}) };
      for (const [n, make] of Object.entries(ways)) {
        const F = join(root, `room-${n}`); mkdirSync(F); make(join(F, "sub"));
        const e = await restore({ folder: F, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(vp, "ro"), core, free: () => ({ bavail: 1, bsize: 4096, files: 1000, ffree: 2 }) }).catch((x) => ({ error: x }));
        got.push(e.error?.code ?? `${e.files} ${e.missing} ${existsSync(join(F, "a"))}`);
      }
      ok(got.every((x) => x === "1 2 true"), "little room, and most of the copy behind something in its way: the rest is put back, and that is counted as missing", got);
    }
    {
      // the disk fails as it's looked at, or its room is asked for: that isn't known then, so it stops, till another time
      const vr = await store.volume(), S = join(root, "look-src"), got = [], T2 = join(root, "deep", "er", "still"), D2 = join(root, "look");
      put(S, "a", "a\n"); put(S, "b", "b\n"); await saveIn(vr, S);
      const go = async (folder, o) => { const r = await restore({ folder, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(vr, "ro"), core, ...o }).catch((x) => ({ error: x })); return r.error?.code ?? `${r.files} ${r.had} ${r.missing} ${r.kept}`; };
      const fail = (what, code, on = "") => ({ disk: (w, p) => { if (w === what && p.endsWith(on)) throw Object.assign(new Error(code), { code }); } });
      await go(D2, {}); rmSync(join(D2, "b"));
      for (const o of [fail("read", "EIO", "a"), fail("look", "EIO", "a"), { free: () => { throw Object.assign(new Error("EIO"), { code: "EIO" }); } }]) got.push(await go(D2, o), existsSync(join(D2, "b")));
      ok(got.join() === "EIO,false,EIO,false,EIO,false" && (await go(D2, {})) === "1 1 0 0", "a file that the disk can't read, or look at, or its room that can't be asked for: it stops and says so, and nothing is taken for back or for another file", got);
      // (a folder on the way that wasn't written out, however often it's tried)
      const s = [await go(T2, fail("sync", "EIO", "deep")), await go(T2, fail("sync", "EIO", "deep")), await go(T2, fail("sync", "ENOSPC", "er")), await go(T2, {})];
      ok(s.join() === "EIO,EIO,room,0 2 0 0", "the folders on the way couldn't be written out: tried again each time, and not done before", s);
      // (a disk without hard links, asked what it can do as it fills up)
      withoutHardLinks(true);
      const p = [];
      for (const nth of [1, 2]) for (const code of ["ENOSPC", "EIO"]) { const F = join(root, `probe-${nth}-${code}`); let n = 0; p.push(await go(F, { disk: (w) => { if (w === "probe" && ++n === nth) throw Object.assign(new Error(code), { code }); } }), readdirSync(F).length, await go(F, {})); }
      withoutHardLinks(false);
      ok(p.join() === "room,0,2 0 0 0,EIO,0,2 0 0 0,room,0,2 0 0 0,EIO,0,2 0 0 0", "a disk without hard links that fails as it's asked for another way: it stops there, leaves nothing, and another time brings all of it", p);
    }
    // (what's put back is on the disk before it's said to be: each folder, after the last file)
    const T2 = join(root, "new", "deep", "back"), did = [];
    await restore({ folder: T2, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, disk: (w, p) => did.push([w, p]) });
    const step = (w, p) => did.findIndex((x) => x[0] === w && x[1] === p), sent = did.filter(([w]) => w === "name");
    ok(sent.length === 8 && sent.every(([, p]) => step("bytes", p) >= 0 && step("bytes", p) < step("name", p)), "a file gets its name once its bytes are on the disk", did);
    const last = did.findLastIndex(([w]) => w !== "sync"), synced = did.slice(last + 1).map(([, p]) => p);
    ok(["", "sub", "sub/deep", "link", "link/in"].every((p) => synced.includes(join(T2, p))) && [root, join(root, "new"), join(root, "new", "deep")].every((p) => synced.includes(p)), "at the end every folder is written out, with the ones made on the way to it", synced);
  }
  {
    // (a copy with something else than files in it, which no host's save writes)
    const more = { ...core, open: async (...a) => { const r = await core.open(...a), list = r.list.bind(r); return Object.assign(Object.create(r), { loadIndex: r.loadIndex.bind(r), snapshot: r.snapshot.bind(r), read: r.read.bind(r), list: async (s, d, f) => (d === "none" ? [] : [...(await list(s, d, f)), ...(d ? [] : [{ name: "none", type: "dir" }, { name: "to", type: "symlink" }])]) }); } };
    const D = join(root, "back-more"), put2 = async () => restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core: more }).catch((e) => ({ error: e }));
    const a = await put2(); rmSync(join(D, "none"), { recursive: true, force: true }); writeFileSync(join(D, "none"), "in its way\n"); const b = await put2();
    ok(a.files === 8 && a.missing === 1 && a.names.join() === "to" && b.missing === 2 && b.names.includes("none"), "a link in a copy, or an empty folder that can't be made: counted as missing, and named", [a.error?.message ?? a, b.error?.message ?? b]);
  }
  {
    // (a list that says a file is bigger than any that's saved: never read into memory)
    const vast = { ...core, open: async (...a) => { const r = await core.open(...a), list = r.list.bind(r); return Object.assign(Object.create(r), { loadIndex: r.loadIndex.bind(r), snapshot: r.snapshot.bind(r), read: (s, p, f) => { if (p === "a.txt") throw new Error("read"); return r.read(s, p, f); }, list: async (...b) => (await list(...b)).map((n) => (n.name === "a.txt" ? { ...n, size: (64 << 20) + 1 } : n)) }); } };
    const r5 = await restore({ folder: join(root, "back-vast"), password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core: vast }).catch((e) => ({ error: e }));
    ok(r5.files === 7 && r5.missing === 1 && r5.names[0] === "a.txt", "a file said to be bigger than any that's saved: left out and named, the rest comes back", r5.error?.message ?? r5);
  }
  {
    // what's in a file's way, whatever it is: nothing is made there, and the file is said to be missing
    const vw = await store.volume(), S = join(root, "way-src"), names = ["sub/a.txt", "sub/in/b.txt", "deep/x/c.txt", "file.txt", "gone.txt", "to/d.txt", "to/in/e.txt", "to/same.txt", "ok.txt"];
    for (const n of names) put(S, n, `${n}\n`);
    await saveIn(vw, S);
    const D = join(root, "way"), inside = join(D, "other");
    mkdirSync(join(D, "deep"), { recursive: true }); mkdirSync(join(D, "file.txt")); mkdirSync(inside);
    writeFileSync(join(D, "sub"), "a file now\n"); writeFileSync(join(D, "deep/x"), "a file now\n"); symlinkSync(join(D, "nowhere"), join(D, "gone.txt")); symlinkSync(inside, join(D, "to"));
    // (behind that link, one just as it was saved: a save doesn't look there, so it isn't back)
    { const t = statSync(join(S, "to/same.txt")); writeFileSync(join(inside, "same.txt"), "to/same.txt\n"); utimesSync(join(inside, "same.txt"), t.atime, new Date(Math.floor(t.mtimeMs))); }
    const w = await restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(vw, "ro"), core }).catch((e) => ({ error: e }));
    ok(w.files === 1 && w.had === 0 && w.missing === 8 && w.kept === 8 && readFileSync(join(D, "ok.txt"), "utf8") === "ok.txt\n", "a file where a folder was, a folder or a link where a file was: none of what was there is taken as put back", w.error?.message ?? w);
    ok(readdirSync(inside).join() === "same.txt" && !existsSync(join(D, "nowhere")) && readFileSync(join(D, "sub"), "utf8") === "a file now\n", "nothing is written through a link, also one that leads to another folder in there", readdirSync(inside));
  }
  {
    // the same file is the same bytes: its size and its time alone don't say so
    const ve = await store.volume(), S = join(root, "same-src"), D = join(root, "same"), text = "0123456789\n", large = randomBytes(5 << 20);
    for (const n of ["same", "bytes", "time", "size"]) put(S, n, text);
    put(S, "large", large); put(S, "large2", large);
    await saveIn(ve, S);
    const again = async () => restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(ve, "ro"), core }).catch((e) => ({ error: e }));
    await again();
    const change = (n, bytes, more = 0) => { const p = join(D, n), t = statSync(p); writeFileSync(p, bytes); utimesSync(p, t.atime, new Date(Math.floor(t.mtimeMs) + 0.5 + more)); };
    const other = Buffer.from(large); other[4 << 20] ^= 1;
    change("bytes", "9876543210\n"); change("time", text, 7000); change("size", text + "more"); change("large2", other);
    const e = await again();
    ok(e.had === 2 && e.kept === 4 && e.missing === 0 && e.files === 0 && ["bytes", "large2", "size", "time"].every((n) => e.names.includes(n)) && readFileSync(join(D, "bytes"), "utf8") === "9876543210\n" && readFileSync(join(D, "large2")).equals(other), "a file with the same size and time and other bytes, with another time, with another size: each stays, and is named", e.error?.message ?? e);
  }
  {
    // (a time in whole milliseconds, as it's saved: kept to that, whatever a file system makes of the fraction)
    const vt = await store.volume(), S = join(root, "ms-src"), D = join(root, "ms"), t0 = Math.floor(Date.now() / 1000) * 1000 - 90_000;
    for (let i = 0; i < 64; i++) { const p = put(S, `f${i}`, `${i}\n`); utimesSync(p, (t0 + i * 37 + 0.5) / 1000, (t0 + i * 37 + 0.5) / 1000); }
    await saveIn(vt, S);
    await restore({ folder: D, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(vt, "ro"), core });
    const off = Array.from({ length: 64 }, (_, i) => [Math.floor(statSync(join(S, `f${i}`)).mtimeMs), Math.floor(statSync(join(D, `f${i}`)).mtimeMs)]).filter(([a, b]) => a !== b);
    // (and in the middle of it, so no rounding on the way, by a runtime or a file system, makes it the one before)
    const edge = Array.from({ length: 64 }, (_, i) => Number(statSync(join(D, `f${i}`), { bigint: true }).mtimeNs % 1_000_000n)).filter((n) => n < 400_000 || n > 600_000);
    ok(off.length === 0 && edge.length === 0, "64 files' times, each of another millisecond: all of them as they were saved, far from the next", [off.slice(0, 5), edge.slice(0, 5)]);
  }
  ok((await back(join(root, "b2"), { generation: g + 1 })).error?.code === "older" && (await back(join(root, "b3"), { password: "q".repeat(43) })).error?.code === "password" && !existsSync(join(root, "b2")) && !existsSync(join(root, "b3")), "an older copy than the last known, another's password: refused, nothing made");
  {
    // the number on a version is the site's word; its time is inside it, and later than that of the one before
    const vo = await store.volume(), D = join(root, "older"), state = join(root, "older-state"), st = await volumeStore(vo);
    put(D, "a.txt", "one\n");
    const one = await saveIn(vo, D, { state }), first = JSON.parse(new TextDecoder().decode((await st.get("HEAD")).body));
    const far = new Date(Date.now() + 86_400_000 * 2).getTime();
    put(D, "a.txt", "two, longer\n");
    const two = await saveIn(vo, D, { state, now: () => far });
    put(D, "a.txt", "three, longer still\n");
    const three = await saveIn(vo, D, { state }), now = await st.get("HEAD");
    ok(one.at > 0 && two.at === far && three.at === far + 1 && (await copyOf(vo)).snap.time_ms === three.at, "each version's time is later than the one's before, whatever the clock says", [one.at, two.at, three.at]);
    ok(await st.swap("HEAD", new TextEncoder().encode(JSON.stringify({ ...first, generation: three.generation + 5 })), now.etag), "(the first version again, under a newer number)");
    const put3 = (folder, o) => restore({ folder, password: PASS, never: [], homes: [], generation: three.generation, ...o }, { store: st, core }).catch((e) => ({ error: e }));
    const e = (await put3(join(root, "older-back"), { at: three.at })).error;
    ok(e?.code === "older" && e.snapshot === first.snapshot && e.time === one.at && !existsSync(join(root, "older-back")), "an older version under a newer number: refused, nothing made, and which one it is", [e?.message, e?.snapshot]);
    // the person's yes: for that one, and only where nothing is
    const E1 = join(root, "older-new"), E2 = join(root, "older-empty"), E3 = join(root, "older-full"); mkdirSync(E2); put(E3, "mine.txt", "mine\n");
    const y1 = await put3(E1, { at: three.at, older: first.snapshot }), y2 = await put3(E2, { at: three.at, older: first.snapshot }), y3 = await put3(E3, { at: three.at, older: first.snapshot }), y4 = await put3(join(root, "older-x"), { at: three.at, older: three.snapshot });
    ok(y1.files === 1 && y2.files === 1 && [E1, E2].every((d) => readFileSync(join(d, "a.txt"), "utf8") === "one\n") && y3.error?.code === "gone" && readdirSync(E3).join() === "mine.txt" && y4.error?.code === "moved" && !existsSync(join(root, "older-x")), "that one with the person's yes: into a new or an empty folder, not beside anything; and a yes for another one opens nothing", [y1, y2, y3, y4].map((r) => r.error?.message ?? r.files));
    // a number says nothing where the time is known; and one of the same time is another one by its name
    const f = async (n, o) => { const r = await put3(join(root, n), o); return r.error?.code ?? r.files; };
    ok(JSON.stringify([await f("n1", { at: one.at, generation: 0 }), await f("n2", { at: one.at, generation: 0, names: [first.snapshot] }), await f("n3", { at: one.at, generation: 0, names: [three.snapshot] }), await f("n4", { generation: three.generation + 6 })]) === JSON.stringify([1, 1, "older", "older"]), "the same time under its own name is that version, under another it's asked about; a number counts where no time is known");
    // saved on from there: later than all that this host saved, also with a clock that is back where it was
    const on = await saveIn(vo, D, { state: join(root, "older-anew"), last: three.at, now: () => 1000 });
    ok(on.at === three.at + 1 && (await copyOf(vo)).snap.time_ms === on.at, "the store put back to an earlier version, and the clock too: the next save is later than the host's own last", [on.at, three.at, on.error?.message]);
  }
  ok((await back(join(T, "sub", "in"), { never: [join(T, "sub")] })).error?.code === "gone", "the host's own folder: refused");
  {
    // a home folder's settings: programs start from them and trust them, so a copy never brings any
    const vs = await store.volume(), S = join(root, "set-src"), H = join(root, "homes", "ann"), above = join(root, "homes"), toHome = join(root, "to-home"), toAbove = join(root, "to-above");
    put(S, ".ssh/authorized_keys", "k\n"); put(S, ".profile", "p\n"); put(S, "ok.txt", "ok\n"); put(S, "sub/.env", "e\n"); put(S, "way/authorized_keys", "k\n"); put(S, "ann/.ssh/authorized_keys", "k\n"); put(S, "ann/.bashrc", "b\n"); put(S, "ann/doc.txt", "d\n"); put(S, "ann/way/x", "x\n"); put(S, "bob/.x", "x\n");
    await saveIn(vs, S);
    mkdirSync(join(H, ".old"), { recursive: true }); symlinkSync(H, toHome); symlinkSync(above, toAbove);
    const inHome = async (folder, o = {}) => restore({ folder, password: PASS, never: [], homes: [H], generation: 0, ...o }, { store: await volumeStore(vs, "ro"), core }).catch((e) => ({ error: e }));
    const clean = () => JSON.stringify(list(H).filter((p) => p.startsWith(".")).concat(readdirSync(H).filter((n) => n.startsWith(".")))) === '[".old"]';
    const h1 = await inHome(H);
    ok(h1.settings === 2 && h1.setting && h1.files === 8 && h1.kept === 0 && clean() && readFileSync(join(H, "sub/.env"), "utf8") === "e\n", "into the home folder: its dot files and folders are left out and counted, no empty folder of theirs made; one deeper comes back", h1);
    rmSync(H, { recursive: true }); mkdirSync(join(H, ".old"), { recursive: true });
    const h2 = await inHome(toHome);
    ok(h2.settings === 2 && clean(), "through a link to the home folder: the same", h2);
    rmSync(H, { recursive: true }); mkdirSync(join(H, ".old"), { recursive: true });
    const h3 = await inHome(above);
    ok(h3.settings === 2 && clean() && existsSync(join(H, "doc.txt")) && existsSync(join(above, ".profile")) && existsSync(join(above, "bob/.x")), "into the folder above it: the home folder's own are left out, the rest comes back", h3);
    const h4 = await inHome(toAbove);
    ok(h4.settings === 2 && clean(), "through a link to that", h4);
    // (a folder there already that leads to them)
    rmSync(join(H, "way"), { recursive: true }); symlinkSync(join(H, ".old"), join(H, "way"));
    const h5 = await inHome(H), h6 = await inHome(above);
    ok(h5.kept === 1 && h5.names[0] === "way/authorized_keys" && h6.kept === 1 && readdirSync(join(H, ".old")).length === 0, "a link in the home folder to one of them: nothing is written through it", [h5, h6]);
    {
      // (a link in some other folder that leads into the home folder, where the settings are)
      const E = join(root, "led"), H2 = join(root, "homes2", "eve"); mkdirSync(E); mkdirSync(join(H2, ".ssh"), { recursive: true });
      symlinkSync(H2, join(E, "ann")); symlinkSync(join(H2, ".ssh"), join(E, "way"));
      const l1 = await inHome(E, { homes: [H2] });
      ok(readdirSync(join(H2, ".ssh")).length === 0 && readdirSync(H2).join() === ".ssh" && !l1.error && l1.missing === l1.kept + l1.settings && l1.kept >= 5, "a link in the folder that leads into a home folder: none of its settings, nor anything else, is written there", l1.error?.message ?? [l1, readdirSync(H2)]);
    }
    const h7 = await inHome(join(H, ".new")), h8 = await inHome(join(H, "way", "in"));
    ok(h7.error?.code === "gone" && h8.error?.code === "gone" && !existsSync(join(H, ".new")) && readdirSync(join(H, ".old")).length === 0, "one of them as the folder chosen: refused, nothing made", [h7, h8]);
    const h9 = await inHome(join(root, "plain"));
    ok(h9.settings === 0 && h9.files === 10 && existsSync(join(root, "plain/.ssh/authorized_keys")), "into any other folder: all of it comes back", h9);
    const at = (p, os, h = "/Users/ann") => settings(p, [h], os);
    ok(at("/Users/ann/Library/LaunchAgents", "darwin") && at("/Users/ann/AppData/x", "win32") && at("/Users/ann/APPDATA. ", "win32") && at("/Users/ann/APPDAT~1", "win32") && at("/Users/ann/\u200c.ssh", "darwin") && !at("/Users/ann", "linux") && !at("/Users/ann/Library", "linux") && !at("/Users/ann/a/.b", "linux") && !at("/Users/anna/.b", "linux") && !at("/Users/ann/a/Library", "darwin"), "what they are on each system, by any name the disk takes for theirs");
  }
  ok(["a", "ü", "..."].every(plainName) && ["", ".", "..", "a/b", "/", "a\u0000", "x".repeat(256), 7].every((n) => !plainName(n)), "a name in the copy that isn't one: refused");
}
{
  // the folder is another one, with a link in its place, once the files are written and before they have their names
  const v = await store.volume(), D = join(root, "swap"), T = join(root, "swap-back"), other = join(root, "swap-other");
  for (const n of ["d/a", "d/b", "e/c"]) put(D, n, `${n}\n`);
  await saveIn(v, D); mkdirSync(other);
  let once = false;
  const r = await restore({ folder: T, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, disk: (w, p) => { if (w !== "bytes" || once || !p.startsWith("d/")) return; once = true; renameSync(join(T, "d"), join(T, "was")); symlinkSync(other, join(T, "d")); } });
  ok(once && readdirSync(other).length === 0 && r.missing === 2 && r.files === 1 && readFileSync(join(T, "e/c"), "utf8") === "e/c\n", "a folder that's changed for a link while its files are written: nothing goes through it, and they're counted as missing", [r, readdirSync(other)]);
}
{
  // …and with a link there to where the folder went: what was in it already stays, and no more goes through it
  const v = await store.volume(), D = join(root, "went"), T = join(root, "went-back"), far = join(root, "went-far");
  for (const n of ["d/a", "d/b"]) put(D, n, `${n}\n`);
  await saveIn(v, D);
  let once = false;
  const r = await restore({ folder: T, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core, progress: ({ files }) => { if (once || files !== 1) return; once = true; renameSync(join(T, "d"), far); symlinkSync(far, join(T, "d")); } });
  ok(once && readdirSync(far).length === 1 && r.files === 1 && r.missing === 1, "a folder moved away after its first file, with a link to it in its place: the next one isn't put there, and nothing is left beside it", [r, readdirSync(far)]);
}
{
  // large files, each fetched by itself: the one before is in its place before the next is asked for, and a disk that's
  // full by then ends it there
  const v = await store.volume(), D = join(root, "big"), T = join(root, "big-back"), bytes = randomBytes(20 << 20);
  for (const n of ["a", "b", "c"]) { bytes[0]++; put(D, n, bytes); }
  await saveIn(v, D);
  const s = await volumeStore(v, "ro"), at = [];
  let names = 0;
  const get = async (k) => { if (k.startsWith("repo/data/")) at.push(existsSync(T) ? readdirSync(T).join() : ""); return s.get(k); };
  const back = (disk) => restore({ folder: T, password: PASS, never: [], homes: [], generation: 0 }, { store: { ...s, names: (...a) => s.names(...a), get }, core, disk }).catch((x) => ({ error: x }));
  const e = await back((w) => { if (w === "name" && ++names === 2) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }), left = readdirSync(T);
  const r = await back();
  ok(e.error?.code === "room" && left.every((n) => !n.startsWith(".")) && left.length >= 1 && r.had === left.length && r.files === 3 - left.length && ["a", "b", "c"].every((n) => readFileSync(join(T, n)).equals(readFileSync(join(D, n)))), "files fetched one by one: no room for the second's name ends it, and another time brings the rest", [e.error?.code, left, r]);
  at.length = 0; rmSync(T, { recursive: true });
  await back();
  ok(at.some((x) => x) && !at.some((x) => x.includes(".restoring")), "…what's written is in its place before the next is asked for", at);
}
{
  // the work for a file doesn't grow with its folder: what the core asks for, of each file that's put back, and compared
  const per = async (n, size) => {
    const v = await store.volume(), D = join(root, `large${n}-${size}`), T = join(root, `large${n}-${size}-back`), seen = { bytes: 0, calls: 0 };
    for (let i = 0; i < n; i++) put(D, `d/in/file-${i}`, randomBytes(size));
    await saveIn(v, D);
    const of = (repo) => Object.fromEntries(Object.entries(repo).map(([k, f]) => [k, (...a) => { const get = a.at(-1); return f(...a.slice(0, -1), async (...x) => { const b = await get(...x); seen.calls++; seen.bytes += b.length; return b; }); }]));
    const counted = { ...core, open: async (...a) => of(await core.open(...a)) }, out = [];
    for (let k = 0; k < 2; k++) {
      seen.bytes = seen.calls = 0;
      const r = await restore({ folder: T, password: PASS, never: [], homes: [], generation: 0 }, { store: await volumeStore(v, "ro"), core: counted });
      out.push({ back: r.files, had: r.had, bytes: Math.round(seen.bytes / n), calls: seen.calls / n });
    }
    return { out, same: readdirSync(join(T, "d/in")).length === n && readFileSync(join(T, "d/in/file-7")).equals(readFileSync(join(D, "d/in/file-7"))) };
  };
  // (…also of files so small that hundreds share a pack)
  for (const [size, n] of [[3000, 200], [200, 100]]) {
  const few = await per(n, size), many = await per(10 * n, size);
  ok(few.same && many.same && many.out[0].back === 10 * n && many.out[1].had === 10 * n && many.out.every((x, i) => x.bytes < few.out[i].bytes + 500 && x.calls <= few.out[i].calls), `ten times the files of ${size} bytes in a folder: no more work for each, put back or found there`, [few.out, many.out]);
  }
}
done();
