// Folders that look like something a program makes again (host/src/drive/walk.ts, "made"), and what's in the saved copy of
// them: nothing leaves it by such a rule, the person is asked, and their word is kept (drive.made), through the host's own
// saving process too.
//   bun web/cloud/hostdrive/test-drive-made.mjs
// ci: checks.8 order=61 runner=bun
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Drive } from "../../../host/src/drive/drive.ts";
import { registerDriveVerbs } from "../../../host/src/verbs/drive.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, until } from "../../../host/test/kit.mjs";
import { startSite, workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-made");
const root = mkdtempSync(join(tmpdir(), "sbmade-"));
const { store, put, copyOf, saveIn } = await workshop(root);
{
  // ---- what's in the copy doesn't leave it because it looks like something a program makes: the person is asked
  const v = await store.volume(), D = join(root, "made"), state = join(root, "made-state"), TAG = "Signature: 8a477f597d28d172789f06886806bc55\n", RULE = {};
  const go = async (o = {}) => { const r = await saveIn(v, D, { state, rules: RULE, away: 86_400_000, ...o }); if (r.error) throw r.error; return r; }, now = async () => (await copyOf(v)).files;
  const env = (d) => { for (const p of ["pyvenv.cfg", "bin/activate", "lib/python3.12/site-packages/pip/a.py"]) put(D, `${d}/${p}`, "x"); };
  const asks = (r) => (r.left.made?.list ?? []).map((x) => `${x.was ? "?" : ""}${x.path}`).join();
  put(D, "top.md", "t"); for (const n of [1, 2, 3, 4, 5]) put(D, `a/b/work/f${n}.txt`, `${n}`);
  await go();
  put(D, "a/b/work/CACHEDIR.TAG", TAG); put(D, "a/b/work/f1.txt", "newer"); put(D, "never/CACHEDIR.TAG", TAG); put(D, "never/x.o", "12345"); env("beside"); put(D, "node_modules/n/i.js", "x");
  const r = await go(), f = await now(), m = r.left.made;
  ok(String(f["a/b/work/f1.txt"]) === "newer" && [2, 3, 4, 5].every((n) => f[`a/b/work/f${n}.txt`]) && !f["never/x.o"] && !Object.keys(f).some((p) => /^(beside|node_modules)/.test(p)), "a mark put into a saved folder, two deep: it goes on being saved, new changes too; what was never saved is left out", Object.keys(f));
  ok(asks(r) === "?a/b/work,never" && m.n === 2 && m.list[0].files === 6 && m.list[1].bytes === TAG.length + 5 && !m.list[1].more, "it's named as asked about, with how much it is, before one that never was; an environment and node_modules aren't asked about", m);
  ok(r.left.out.find((x) => x.why === "made").paths.join() === "never,beside,node_modules", "the marked one is named first, then an environment, then what's left out by its name", r.left.out);
  ok(asks(await go()) === "?a/b/work,never", "it's still asked at the next save");
  // (under another name, by which folder it is)
  renameSync(join(D, "a/b/work"), join(D, "a/b/other")); const r2 = await go();
  ok(asks(r2).startsWith("?a/b/other") && (await now())["a/b/other/f2.txt"], "with another name it's the same folder", asks(r2));
  // (the list lost: it's made again from the copy, and the folder is known by that)
  rmSync(join(state, "saved.sqlite")); const r3 = await go();
  ok(asks(r3) === "?a/b/other,never" && (await now())["a/b/other/f5.txt"], "also with the list of what's saved lost", asks(r3));
  // (an environment in place of what was there, and a folder by a name that programs use)
  put(D, "old/n.txt", "n"); await go(); rmSync(join(D, "old/n.txt")); env("old");
  const r4 = await go();
  ok(asks(r4).split(",").includes("?old"), "a saved folder with nothing but an environment in it now is asked about", asks(r4));
  renameSync(join(D, "a/b/other"), join(D, "a/b/.cache")); const r5 = await go();
  ok(asks(r5).split(",").includes("?a/b/.cache") && (await now())["a/b/.cache/f3.txt"], "a saved folder that takes such a name stays too", asks(r5));
  // (the person's word: each does what it says)
  RULE.keep = ["a/b/.cache", "never"]; RULE.drop = ["old"];
  const r6 = await go(), g = await now();
  ok(asks(r6) === "" && g["a/b/.cache/f4.txt"] && g["never/x.o"] && !Object.keys(g).some((p) => p.startsWith("old/")) && !r6.left.out.find((x) => x.why === "made").paths.includes("never"), "saved too, and left out, by the person's word: nothing more is asked", [asks(r6), Object.keys(g)]);
  RULE.keep = []; RULE.drop = ["a/b/.cache"]; await go(); const h = await now();
  ok(!Object.keys(h).some((p) => p.startsWith("a/b/")) && h["never/x.o"] && h["top.md"], "left out later: it goes with the next save, and what's no more kept by word is asked about again", Object.keys(h));
  // (an environment made in a project under the older rule: its files had left the copy, and come back by themselves)
  put(D, "back/mine.ipynb", "mine"); env("back"); RULE.skip = ["back"]; await go(); const gone = !(await now())["back/mine.ipynb"]; delete RULE.skip; await go();
  ok(gone && String((await now())["back/mine.ipynb"]) === "mine", "a project that wasn't saved for its environment comes back with the first save");
}
{
  // ---- the host: asked in the status, answered by the verb, kept over a restart
  const W = join(root, "host-work"), dir = join(root, "host"), site = startSite(store), vol = await store.volume(), TAG = "Signature: 8a477f597d28d172789f06886806bc55\n";
  put(W, "keep/a.txt", "a"); put(W, "go/b.txt", "b"); put(W, "c.txt", "c");
  const start = () => new Drive({ dir, host: "hostM", home: root, log: () => {}, times: { quiet: 100, gap: 100, longest: 500, start: 100, retry: 200 } });
  let d = start(), verbs = new VerbTable(); registerDriveVerbs(verbs, d);
  const call = (method, params) => verbs.call(method, params, { peer: { kind: "browser" } });
  const files = async () => Object.keys((await copyOf(vol, d.access().password)).files).sort().join(), asked = () => (d.status().made?.list ?? []).filter((x) => x.was).map((x) => x.path).sort().join();
  d.on({ folder: W, site: site.url, volume: vol.volume, grant: site.give(vol), git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  ok(d.status().made === undefined, "nothing to ask: the status doesn't speak of it");
  put(W, "keep/CACHEDIR.TAG", TAG); put(W, "go/CACHEDIR.TAG", TAG); d.saveNow(false);
  ok(await until(() => asked() === "go,keep", 20_000) && (await files()) === "c.txt,go/CACHEDIR.TAG,go/b.txt,keep/CACHEDIR.TAG,keep/a.txt", "both are asked about, and saved meanwhile", d.status().made);
  const l = await d.look({ folder: W, git: false, skip: [] });
  ok(l.files === 5 && !("made" in l), "drive.look counts them, as the save does", l);
  ok((await call("drive.made", { path: "other", keep: true })).error?.data?.reason === "conflict" && (await call("drive.made", { path: "go" })).error && (await call("drive.made", { path: "", keep: true })).error && (await call("drive.made", { path: "go", keep: null })).error, "only for what's asked, and only a word that's one");
  const k = (await call("drive.made", { path: "keep", keep: true })).result, g = (await call("drive.made", { path: "go", keep: false })).result;
  ok(k?.made.n === 1 && k.made.list[0].path === "go" && g?.made.n === 0 && !g.made.list.length && g.made.said.length === 2, "the question goes with the answer, and what was said is told", g?.made);
  ok(await until(async () => (await files()) === "c.txt,keep/CACHEDIR.TAG,keep/a.txt", 20_000, 300), "each does what it says", await files());
  d.close(); d = start(); verbs = new VerbTable(); registerDriveVerbs(verbs, d);
  put(W, "keep/a2.txt", "2");
  ok(await until(async () => (await files()) === "c.txt,keep/CACHEDIR.TAG,keep/a.txt,keep/a2.txt", 20_000, 300) && asked() === "" && d.status().made?.said.length === 2, "kept over a restart of the host", d.status().made);
  await call("drive.made", { path: "keep", keep: null }); d.saveNow(false);
  ok(await until(() => asked() === "keep", 20_000) && d.status().made.said.length === 1, "taken back: asked again, and still in the copy", d.status().made);
  // (left out, then an ordinary folder of that name: saved, and the word is over, so a mark put there later is asked about)
  const env = () => { for (const p of ["pyvenv.cfg", "bin/activate", "lib/python3.12/site-packages/pip/a.py"]) put(W, `room/${p}`, "x"); };
  put(W, "room/x.txt", "x"); d.saveNow(false); await until(async () => (await files()).includes("room/x.txt"), 20_000, 300);
  rmSync(join(W, "room/x.txt")); env(); d.saveNow(false); await until(() => asked().includes("room"), 20_000);
  await call("drive.made", { path: "room", keep: false });
  const out = await until(async () => !(await files()).includes("room/"), 20_000, 300), held = d.status().made.said.some((x) => x.path === "room");
  rmSync(join(W, "room"), { recursive: true }); d.saveNow(false); await until(() => d.status().state === "saved", 20_000); const away = d.status().made.said.some((x) => x.path === "room");
  put(W, "room/paper.tex", "mine"); d.saveNow(false);
  const again = await until(async () => (await files()).includes("room/paper.tex"), 20_000, 300);
  ok(out && held && away && again && await until(() => !d.status().made.said.some((x) => x.path === "room"), 5000), "an environment left out, deleted, and a project made there: it's in the copy, and that word is over", [out, held, away, again, d.status().made]);
  put(W, "room/CACHEDIR.TAG", TAG); d.saveNow(false);
  ok(await until(() => asked().includes("room"), 20_000) && (await files()).includes("room/paper.tex"), "a mark put into it later: asked anew, and it stays in the copy", d.status().made);
  d.close(); site.stop();
}
done();
