// ci: web-artifacts-hosts.1 order=13 runner=bun chrome
// Install and run (the sagebrush program put on a paired host once the person says so: page/host-kernel.ts), in headless
// Chromium against the assembled host and a stand-in release address. What changes while the window is open, or while the
// program is downloaded, is as a change to a cell that waits behind another: a cell changed or deleted in the file since Run
// was pressed isn't run, nor is one that needs it. A connection that drops during the download, on a host with no program
// or with an obsolete one: what waited runs once, or not at all if the person cancelled. A command the person set
// themselves that can't run notebooks is said, with what to change, and nothing is downloaded.
//   pnpm run build && SAGEBRUSH_AGENTS=1 bun web/build.ts && node scripts/build-cli.mjs
//   CHROME=google-chrome bun web/agents/test-agents-host-notebook-install.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "../own-home.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { fakeRelease } from "../../host/test/fake-release.mjs";
import { sagebrushCommand } from "../../host/src/kernels/kernels.ts";
import { hostPage } from "./host-page-kit.mjs";

const REAL = process.env.SB_SAGEBRUSH ?? JSON.stringify(["bun", join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build", "cli", "pyjs.cjs")]);
delete process.env.SB_SAGEBRUSH;
const home = mkdtempSync(join(tmpdir(), "sb-nbinstall-")), proj = join(home, "proj"), dir = join(home, ".sagebrush-host");
mkdirSync(proj);
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
const RL = await fakeRelease();
const program = (v) => `#!/bin/sh\n[ "$1" = --version ] && { echo "sagebrush ${v}"; exit 0; }\nexec ${sagebrushCommand("", { SB_SAGEBRUSH: REAL }, () => null).map((w) => `'${w.replaceAll("'", "'\\''")}'`).join(" ")} "$@"\n`;
// (one from before notebooks: it ends at once, or two seconds later while there's a file called late)
const obsolete = join(home, "old-sagebrush"), late = join(home, "late");
writeFileSync(obsolete, `#!/bin/sh\n[ -e '${late}' ] && sleep 2\necho 'The sagebrush command.' >&2\nexit 2\n`, { mode: 0o755 });
// (the host's answers about files this many ms later, as over a slow way: SLOW, for every row)
const SLOW = Number(process.env.SLOW ?? 0), register = VerbTable.prototype.register;
let slow = SLOW;
VerbTable.prototype.register = function (v) { return register.call(this, /^fs\.(stat|read|list)$/.test(v.name) ? { ...v, handler: async (p, c) => { const r = await v.handler(p, c); await new Promise((f) => setTimeout(f, slow)); return r; } } : v); };

/** a cell that writes its word to the file ran.txt and shows it */
const cell = (word, more = "") => `${more}open("ran.txt", "a").write("${word} ")\nprint("shows ${word}")`;
const ran = () => { try { return readFileSync(join(proj, "ran.txt"), "utf8").trim(); } catch { return ""; } };

await hostPage("host-notebook-install page", { ms: 1 }, async (K) => {
  const { ok, ev, seen, until, press, sleep } = K;
  const CUT = `(() => {
    const WS = WebSocket, open = new Set(); let off = false;
    window.WebSocket = class extends WS { constructor(u, p) { super(off ? "ws://127.0.0.1:9/" : u, p); open.add(this); this.addEventListener("close", () => open.delete(this)); } };
    window.__cut = (on) => { off = on; if (on) for (const s of open) s.close(); else window.dispatchEvent(new Event("online")); return true; };
  })()`;
  await K.send("Page.addScriptToEvaluateOnNewDocument", { source: CUT });
  // (its program: the obsolete one while `old`, else the one it installed. A pin of another version each time: none there)
  let old = false, version = 0, H;
  const start = (o = {}) => {
    const port = H?.transport.loopbackPort ?? 0, pin = RL.put(`9.8.${++version}`, program(`9.8.${version}`));
    H?.stop();
    H = K.host("lab box", { home, dir, work: join(home, "work"), port, kernels: { command: () => sagebrushCommand(dir, {}, () => null, home) ?? (old ? [obsolete] : null), program: { pinned: pin.pinned, url: pin.url }, ...o } });
  };
  start();
  const LOC = `machine:${H.transport.keys.id}`, row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const at = (text) => `[...(${nb}?.querySelectorAll('.cell') ?? [])].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(text)})`;
  const says = (text) => ev(`${at(text)}?.innerText ?? ""`), run = (text) => press(`${at(text)}.querySelector('.runb')`);
  const dlg = `document.querySelector("dialog.nb-ask[open]")`, button = (t) => `[...(${dlg}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.startsWith(${JSON.stringify(t)}))`;
  const quiet = `!!${nb} && !${nb}.querySelector(".cell.running, .cell.queued")`;
  /** the cell has run and shows its word, and nothing more runs */
  const done = (text, word) => seen(`!${dlg} && ${at(text)}?.querySelector(".out")?.innerText.includes("shows ${word}") && ${quiet}`, 40000);
  const CHANGED = "not run: changed in the file after you pressed Run", NEEDS = "not run: a cell it needs changed in the file after you pressed Run";
  const onHost = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (f()) return true; return false; };
  let notebooks = 0, file = "";
  const sage = `[...document.querySelectorAll('#artifacts select')].some((s) => s.offsetParent && s.value === "sage")`;
  const PYTHON = { name: "python3", display_name: "Python 3", language: "python" }, SAGE = { name: "sagemath", display_name: "SageMath", language: "sage" };
  const write = (texts, kernelspec = PYTHON) => writeFileSync(file, JSON.stringify({ cells: Object.entries(texts).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec }, nbformat: 4, nbformat_minor: 5 }));
  /** the file written by another program, and shown (asked about first, if the page has something unsaved) */
  const theirs = async (texts, shown, kernelspec) => {
    const reload = `[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`;
    write(texts, kernelspec);
    await until(`!!${reload} || (${shown})`, 15000);
    if (await ev(`!!${reload}`)) await press(reload);
    await until(shown, 15000);
  };
  /** another notebook opened, nothing running */
  const open = async (texts) => {
    for (const k of H.kernels.list({ device: "" }).kernels) H.kernels.stop({ device: "" }, k.id, true);
    // (the ones before closed: each open file is looked at on every change)
    for (let i = 0; i < 5 && await ev(`!!document.querySelector("#artifacts .pane-head .tab-x")`); i++) { await press(`document.querySelector("#artifacts .pane-head .tab-x")`); await sleep(300); }
    for (const f of ["ran.txt", "go"]) rmSync(join(proj, f), { force: true });
    file = join(proj, `n${++notebooks}.ipynb`);
    write(texts);
    for (let i = 0; i < 6 && !(await seen(`!!${row(`n${notebooks}.ipynb`)}`, 8000)); i++) await press(row("proj"));
    await until(`!!${row(`n${notebooks}.ipynb`)}`, 15000);
    await press(row(`n${notebooks}.ipynb`));
    await until(`!!${at(Object.values(texts)[0])}`);
  };
  /** the same on a host without the program (or with an obsolete one: `was`), `go` pressed, the window there */
  const asked = async (texts, was, go) => {
    rmSync(join(dir, "agents"), { recursive: true, force: true });
    old = was;
    await open(texts);
    await go();
    await until(`!!${button("Install and run (")}`, 20000);
  };
  const runAll = () => press(`[...document.querySelectorAll('#artifacts [data-nb="runall"]')].find((b) => b.offsetParent)`);
  /** Install and run, the download stopped half way till the answer is called */
  const half = async () => { let go; RL.hold(new Promise((r) => { go = r; })); await press(button("Install and run (")); await onHost(() => H.kernels.install(false).got > 0); return go; };
  const there = () => onHost(() => H.kernels.install(false).state === "installed");
  const cut = async (on) => { await ev(`window.__cut(${on})`); };

  await K.pair(H);
  await until(`!!${row("proj")}`, 15000);
  await press(row("proj"));
  await sleep(500 + 4 * SLOW); // (listed before anything is written there)

  // ---- changed in the file while the window is open
  const A = cell("a"), A2 = cell("a2"), B = cell("b"), C = cell("c", "v = 1\n"), C2 = cell("c2", "v = 2\n"), D = cell("d", "v\n");
  for (const was of [false, true]) {
    const tag = was ? "-old" : "", on = was ? "a host with an obsolete program" : "a host without the program";
    await asked({ a: A }, was, () => run(A));
    await theirs({ a: A2 }, `!!${at(A2)}`);
    await press(button("Install and run ("));
    const said = await there() && await seen(`!${dlg} && ${at(A2)}?.innerText.includes(${JSON.stringify(CHANGED)}) && ${quiet}`, 30000);
    await sleep(1500);
    ok(`NI-changed${tag}`, said && ran() === "", `${on}: a cell changed in the file while the window is open isn't run, and that's said`, [ran(), await says(A2)]);
    await run(A2);
    ok(`NI-changed-again${tag}`, await onHost(() => ran() === "a2", 40000), "…till Run is pressed again", [ran(), await says(A2)]);
  }

  // ---- Run all, the change made during the download; another Run pressed before the window came is asked for anew too
  await asked({ a: A, c: C, d: D, b: B }, false, runAll);
  let go = await half();
  await theirs({ a: A, c: C2, d: D, b: B }, `!!${at(C2)}`);
  go();
  await done(B, "b");
  await sleep(1000);
  ok("NI-all", ran() === "a b" && (await says(C2)).includes(CHANGED) && (await says(D)).includes(NEEDS), "Run all, a cell changed during the download: it isn't run, nor one that needs it; the others are, once", [ran(), await says(C2), await says(D)]);
  await asked({ a: A, b: B }, false, async () => { await run(A); await run(B); });
  await theirs({ a: A2, b: B }, `!!${at(A2)}`);
  await press(button("Install and run ("));
  await onHost(() => ran() !== "", 40000);
  await sleep(1000);
  ok("NI-two", ran() === "b" && (await says(A2)).includes(CHANGED), "two Runs, the first one's cell changed: the other's runs", [ran(), await says(A2)]);

  // ---- a cell deleted, and one moved
  await asked({ a: A, b: B, c: C }, false, runAll);
  await theirs({ c: C, b: B }, `!${at(A)} && ${nb}.querySelector(".cell textarea").value === ${JSON.stringify(C)}`);
  await press(button("Install and run ("));
  await done(B, "b");
  await sleep(1000);
  ok("NI-deleted", ran() === "c b", "Run all, one cell deleted and the others moved: the deleted one isn't run, the others are, once, in the order they have now", ran());

  // ---- one that a waiting cell needs deleted
  const C1 = "v = 1", E = `open("ran.txt", "a").write("effect ")\nprint(v)`;
  await asked({ c: C1, e: E }, false, () => run(E));
  await theirs({ e: E }, `!!${nb} && !${at(C1)}`);
  await press(button("Install and run ("));
  let told = await seen(`!${dlg} && ${at(E)}?.innerText.includes(${JSON.stringify(NEEDS)}) && ${quiet}`, 20000);
  await sleep(1000);
  ok("NI-needs-deleted", told && ran() === "", "a cell that needs one deleted meanwhile isn't run, and that's said", [ran(), await says(E)]);

  // ---- the notebook's language changed there: alone, and with another cell
  const P = `open("ran.txt", "a").write(str(2^3) + " ")`, X = "x = 1", X2 = "x = 2";
  for (const [id, x] of [["NI-language", X2], ["NI-language-only", X]]) {
    await asked({ p: P, x: X }, false, () => run(P));
    await theirs({ p: P, x }, `${sage} && !!${at(x)}`, SAGE);
    await press(button("Install and run ("));
    told = await seen(`!${dlg} && ${at(P)}?.innerText.includes(${JSON.stringify(CHANGED)}) && ${quiet}`, 20000);
    await sleep(1000);
    ok(id, told && ran() === "", "the notebook's language changed in the file: the cell runs in neither, and that's said", [ran(), await says(P)]);
  }

  // ---- Runs pressed one by one: each by itself, in the order they were pressed; and so with reactive running off
  await asked({ a: A, b: B, x: X }, false, async () => { await run(B); await run(A); });
  await theirs({ a: A, b: B, x: X2 }, `!!${at(X2)}`);
  await press(button("Install and run ("));
  await done(A, "a"); await onHost(() => ran().length >= 3);
  await sleep(1000);
  ok("NI-order", ran() === "b a", "Runs pressed one by one, another cell changed: they run in the order they were pressed", ran());
  await ev(`(localStorage.setItem("sagebrush-reactive", "0"), true)`);
  await asked({ a: A, b: B }, false, async () => { await run(B); await run(A); });
  await theirs({ a: A2, b: B }, `!!${at(A2)}`);
  await press(button("Install and run ("));
  await done(B, "b");
  await sleep(1000);
  ok("NI-classic", ran() === "b" && (await says(A2)).includes(CHANGED), "reactive running off, a cell above changed: one pressed by itself runs", [ran(), await says(A2), await says(B)]);
  await asked({ a: A, b: B, c: C }, false, runAll);
  await theirs({ a: A, c: C }, `!!${nb} && !${at(B)}`);
  await press(button("Install and run ("));
  await done(A, "a");
  await sleep(1000);
  ok("NI-classic-all", ran() === "a" && /not run: a cell above it changed in the file/.test(await says(C)), "…Run all, a cell deleted: those below it aren't run, as what each needs isn't known", [ran(), await says(C)]);
  await ev(`(localStorage.removeItem("sagebrush-reactive"), true)`);

  // ---- the file changed, and the page hasn't been told of it, or hasn't read it, by the time the program is there
  await asked({ a: A, b: B }, false, runAll);
  go = await half();
  slow = 1800;
  write({ a: A2, b: B });
  go();
  await done(B, "b");
  await sleep(1000);
  slow = SLOW;
  ok("NI-slow", ran() === "b" && (await says(A2)).includes(CHANGED), "the file's change comes slowly: it's waited for", [ran(), await says(A2), await says(A)]);
  // (typed here meanwhile, in another cell: kept, and nothing asked)
  const MINE = `${B}\n# mine`;
  await asked({ a: A, b: B }, false, () => run(A));
  go = await half();
  slow = 1000;
  await ev(`(() => { const t = ${at(B)}.querySelector("textarea"); t.value = ${JSON.stringify(MINE)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  write({ a: A2, b: B });
  go();
  told = await seen(`!${dlg} && ${at(A2)}?.innerText.includes(${JSON.stringify(CHANGED)}) && ${quiet}`, 30000);
  slow = SLOW;
  const texts = () => { try { return JSON.parse(readFileSync(file, "utf8")).cells.map((c) => [c.source].flat().join("")).join("|"); } catch { return ""; } };
  ok("NI-typed", told && ran() === "" && await ev(`!!${at(MINE)}`) && await onHost(() => texts() === `${A2}|${MINE}`), "…and what's typed here meanwhile is kept, and saved with it", [ran(), texts(), await says(A2)]);
  // (the same cell typed in here and changed there: the person is asked, and nothing runs before they've chosen)
  await asked({ a: A }, false, () => run(A));
  go = await half();
  await ev(`(() => { const t = ${at(A)}.querySelector("textarea"); t.value = ${JSON.stringify(MINE)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  write({ a: A2 });
  go();
  told = await seen(`!${dlg} && /Not run: .*choose/.test(${at(MINE)}?.innerText) && ${quiet}`, 30000);
  await sleep(1000);
  ok("NI-asked", told && ran() === "" && await ev(`!!${at(MINE)}`), "the cell itself changed on both sides: not run till the person has chosen, which is said", [ran(), await says(MINE)]);
  // (a cell that waits edited here while the file is read again: what was pressed runs, never the text typed since)
  const edit = (from, to) => ev(`(() => { const t = ${at(from)}.querySelector("textarea"); t.value = ${JSON.stringify(to)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const OTHER = cell("other"), EDITED = "not run: changed after you pressed Run", stop = `[...document.querySelectorAll("#artifacts button")].find((b) => b.offsetParent && b.textContent.trim() === "Stop")`;
  for (const was of [false, true]) {
    await asked({ a: A }, was, () => run(A));
    go = await half();
    slow = 1500;
    go();
    await until(`!${dlg}`, 20000); await sleep(400);
    await edit(A, OTHER);
    const early = ran();
    await onHost(() => ran() !== "", 30000);
    await seen(quiet, 20000);
    slow = SLOW;
    await sleep(1000);
    ok(`NI-edited${was ? "-old" : ""}`, early === "" && ran() === "a" && await ev(`!!${at(OTHER)}`), "a waiting cell edited here as the file is read again: what Run was pressed on runs, not the new text, which stays", [early, ran(), await says(OTHER)]);
  }
  // (…and with another cell changed in the file: the edited one isn't run, which is said)
  await asked({ a: A, b: B, x: X }, false, async () => { await run(A); await run(B); });
  await theirs({ a: A, b: B, x: X2 }, `!!${at(X2)}`);
  go = await half();
  slow = 1500;
  go();
  await until(`!${dlg}`, 20000); await sleep(400);
  await edit(A, OTHER);
  await done(B, "b");
  slow = SLOW;
  await sleep(1000);
  ok("NI-edited-both", ran() === "b" && (await says(OTHER)).includes(EDITED), "…another cell changed in the file too: the edited one isn't run, and that's said; the other is", [ran(), await says(OTHER)]);
  // (as the file is read again, after `go`: `then` done, and all of it over)
  const meanwhile = async (then) => {
    go = await half();
    slow = 1500;
    go();
    await until(`!${dlg}`, 20000); await sleep(400);
    const none = ran() === "";
    await then();
    await sleep(500);
    await seen(quiet, 30000); await sleep(4000); await seen(quiet, 20000);
    slow = SLOW;
    return none;
  };
  // (two Runs, the second cell edited; Run all; reactive running off; after a dropped connection)
  await asked({ a: A, b: B }, false, async () => { await run(A); await run(B); });
  let none = await meanwhile(() => edit(B, OTHER));
  ok("NI-edited-second", none && ran() === "a" && (await says(OTHER)).includes(EDITED), "two Runs, the second cell edited: the first runs, the second doesn't, and that's said", [none, ran(), await says(OTHER)]);
  for (const classic of [false, true]) {
    if (classic) await ev(`(localStorage.setItem("sagebrush-reactive", "0"), true)`);
    await asked({ a: A, b: B }, false, runAll);
    none = await meanwhile(() => edit(B, OTHER));
    ok(`NI-edited-all${classic ? "-classic" : ""}`, none && !ran().includes("other") && ran().split(" ")[0] === "a", `Run all${classic ? ", reactive running off" : ""}, a cell edited: its new text isn't run`, [none, ran(), await says(OTHER)]);
    if (!classic) continue;
    await asked({ a: A, b: B }, false, async () => { await run(B); await run(A); });
    none = await meanwhile(() => edit(A, OTHER));
    ok("NI-edited-classic", none && !ran().includes("other") && ran().split(" ")[0] === "b", "…and Runs pressed one by one", [none, ran(), await says(OTHER)]);
    await ev(`(localStorage.removeItem("sagebrush-reactive"), true)`);
  }
  await asked({ a: A }, false, () => run(A));
  go = await half();
  await cut(true); await sleep(500);
  go(); await there();
  slow = 1500;
  await cut(false); await onHost(() => H.kernels.count() > 0); await sleep(400);
  const before = ran();
  await edit(A, OTHER);
  await onHost(() => ran() !== "", 30000); await sleep(2500);
  slow = SLOW;
  ok("NI-edited-drop", before === "" && ran() === "a", "…and after a dropped connection", [before, ran(), await says(OTHER)]);
  // (a cell deleted here: one that needs it isn't run without it, nor is the deleted one)
  const drop = (text) => press(`${at(text)}.querySelector('[data-a="del"]')`);
  await asked({ c: C1, e: E, b: B }, false, async () => { await run(E); await run(B); });
  none = await meanwhile(() => drop(C1));
  ok("NI-dropped-needed", none && !(await says(E)).includes("NameError") && ran() === "b" && (await says(E)).includes("not run: a cell it needs changed after you pressed Run"), "a cell that a waiting one needs deleted here: that one isn't run, and that's said; the others are", [none, ran(), await says(E)]);
  await asked({ a: A, b: B }, false, runAll);
  none = await meanwhile(() => drop(A));
  ok("NI-dropped", none && ran() === "b", "a waiting cell deleted here: it isn't run, the other is", [none, ran()]);
  // (the language chosen here)
  await asked({ x: X, p: P }, false, async () => { await run(X); await run(P); });
  none = await meanwhile(() => ev(`(() => { const s = [...document.querySelectorAll('#artifacts select')].find((s) => s.offsetParent && [...s.options].some((o) => o.value === "sage")); s.value = "sage"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`));
  ok("NI-language-here", none && !ran().includes("8") && await ev(sage), "the language chosen here: nothing pressed before runs in it", [none, ran(), await says(P)]);
  // (Stop then: nothing is sent; Run again runs it)
  await asked({ a: A }, false, () => run(A));
  go = await half();
  slow = 1500;
  go();
  await until(`!${dlg}`, 20000); await sleep(400);
  await press(stop);
  told = await seen(`${at(A)}?.innerText.includes("Not run.") && ${quiet}`, 10000);
  await sleep(4000);
  slow = SLOW;
  const stopped = ran();
  await run(A);
  await done(A, "a");
  ok("NI-stop", told && stopped === "" && ran() === "a", "Stop as the file is read again: nothing runs, and that's said; Run again runs it, once", [told, stopped, ran()]);
  // (the file gone)
  await asked({ a: A }, false, () => run(A));
  go = await half();
  rmSync(file);
  go();
  told = await seen(`!${dlg} && /Not run: /.test(${at(A)}?.innerText) && ${quiet}`, 30000);
  await sleep(1000);
  ok("NI-gone", told && ran() === "", "the notebook's file deleted: not run, and that's said", [ran(), await says(A)]);

  // ---- a cell that waits behind another says the same: its language changed, the one it needs deleted
  const W = `import os.path as p9, time as t9\nwhile not p9.exists("go"): t9.sleep(0.05)\nprint("waited")`;
  for (const [id, all] of [["NI-queued-language", false], ["NI-queued-language-all", true]]) {
    await asked({ w: W, p: P }, false, () => (all ? runAll() : run(W)));
    await press(button("Install and run ("));
    await until(`${at(W)}?.classList.contains("running")`, 40000);
    await sleep(1500);
    if (!all) await run(P);
    await theirs({ w: W, p: P }, `${sage}`, SAGE);
    writeFileSync(join(proj, "go"), "");
    told = await seen(`${at(P)}?.innerText.includes(${JSON.stringify(CHANGED)}) && ${quiet}`, 20000);
    await sleep(1000);
    ok(id, told && ran() === "" && (await says(P)).includes(CHANGED), "a cell waiting behind another as the language is changed: the same", [ran(), await says(P)]);
  }
  await asked({ w: W, c: C1, e: E }, false, () => run(W));
  await press(button("Install and run ("));
  await until(`${at(W)}?.classList.contains("running")`, 40000);
  await run(E);
  await sleep(500);
  await theirs({ w: W, e: E }, `!!${nb} && !${at(C1)}`);
  writeFileSync(join(proj, "go"), "");
  told = await seen(`${at(E)}?.innerText.includes(${JSON.stringify(NEEDS)}) && ${quiet}`, 20000);
  await sleep(1000);
  ok("NI-queued-deleted", told && ran() === "", "a cell waiting behind another, the one it needs deleted: the same", [ran(), await says(E)]);

  // ---- the connection dropped during the download
  for (const was of [false, true]) {
    const tag = was ? "-old" : "", on = was ? "a host with an obsolete program" : "a host without the program";
    await asked({ a: A }, was, () => run(A));
    let go = await half();
    await cut(true); await sleep(1500); await cut(false); await sleep(1500);
    go();
    const ends = await done(A, "a");
    await sleep(1000);
    ok(`NI-drop${tag}`, ends && ran() === "a", `${on}, the connection dropped during the download: the cell runs, once`, [ran(), await says(A)]);
    // (the download over, and the cell changed there, before the page is back)
    await asked({ a: A }, was, () => run(A));
    go = await half();
    await cut(true); await sleep(500);
    go(); await there();
    write({ a: A2 });
    await cut(false);
    const told = await seen(`${at(A2)}?.innerText.includes(${JSON.stringify(CHANGED)}) && ${quiet}`, 40000);
    await sleep(1000);
    ok(`NI-drop-changed${tag}`, told && ran() === "", "…not if it was changed in the file meanwhile, which is said", [ran(), await says(A2), await says(A)]);
    // (…and the file's answers slow, the connection dropped once more as they're waited for)
    await asked({ a: A, b: B }, was, runAll);
    go = await half();
    await cut(true); await sleep(500);
    go(); await there();
    write({ a: A2, b: B });
    slow = 1000;
    await cut(false); await onHost(() => H.kernels.count() > 0); await sleep(500);
    await cut(true); await sleep(500); await cut(false);
    await done(B, "b");
    slow = SLOW;
    await sleep(1000);
    ok(`NI-drop-slow${tag}`, ran() === "b" && (await says(A2)).includes(CHANGED), "…nor if the file is read slowly, and the connection drops again meanwhile; the others run, once", [ran(), await says(A2), await says(A)]);
    await asked({ a: A }, was, () => run(A));
    go = await half();
    await cut(true); await sleep(500);
    await press(button("Cancel"));
    await cut(false); await sleep(500);
    go(); await there(); await sleep(3000);
    ok(`NI-drop-cancel${tag}`, ran() === "" && (await says(A)).includes("Not run.") && H.kernels.count() === 0 && await ev(`!${dlg}`), "…nor if the person cancelled", [ran(), await says(A), H.kernels.count()]);
  }

  // ---- the connection dropped as the obsolete program ends
  {
    writeFileSync(late, "");
    await asked({ a: A }, true, async () => {
      await run(A);
      await onHost(() => H.kernels.count() === 1);
      await cut(true); await onHost(() => H.kernels.count() === 0); await sleep(500); await cut(false);
    });
    rmSync(late);
    await press(button("Install and run ("));
    const ends = await done(A, "a");
    ok("NI-drop-ending", ends && ran() === "a", "the connection dropped as the obsolete program ends: the right one is offered, and the cell runs, once", [ran(), await says(A)]);
  }

  // ---- the page on another connection by the time the program has started (it came back by the relay, and went over to
  //      the host's port): the kernel is taken up there
  {
    await asked({ a: A }, true, () => run(A));
    const start = H.kernels.start;
    H.kernels.start = (page, ...a) => { const r = start(page, ...a); H.kernels.closed(page.id); return r; };
    await press(button("Install and run ("));
    const ends = await done(A, "a");
    H.kernels.start = start;
    ok("NI-other-way", ends && ran() === "a", "the way to the host changed as the program starts: the cell runs, once", [ran(), await says(A)]);
  }

  // ---- the notebook open in two tabs, a Run waiting in each as the connection drops
  /** another tab at this page's address: what's evaluated there, and its end. (Each tab is as if it were in front) */
  const tab = async () => {
    const { targetId } = await K.send("Target.createTarget", { url: "about:blank" });
    const t = (await fetch(`http://127.0.0.1:${K.cdpPort}/json`).then((r) => r.json())).find((x) => x.id === targetId);
    const ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map();
    let n = 0;
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); waiting.delete(m.id); };
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
    const seen = async (expr, ms = 20000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if (await ev(`!!(${expr})`)) return true; return false; };
    const until = async (expr, ms) => { if (!(await seen(expr, ms))) throw new Error("timeout in the second tab: " + expr); };
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: CUT });
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const s of [send, K.send]) await s("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.navigate", { url: await K.ev("location.href") });
    return { ev, seen, until, press: async (expr) => { await until(expr); await ev(`(${expr}.click(), true)`); }, close: () => K.send("Target.closeTarget", { targetId }) };
  };
  let two;
  const inTwo = async () => {
    const name = file.split("/").pop();
    two = await tab();
    if (!(await two.seen(at(B), 8000))) {
      await two.until(row("proj"));
      if (!(await two.ev(`!!${row(name)}`))) await two.press(row("proj"));
      await two.press(row(name));
      await two.until(at(B));
    }
  };
  await asked({ a: A, b: B }, true, async () => {
    await inTwo();
    await two.press(`${at(B)}.querySelector(".runb")`);
    await two.until(button("Install and run ("));
    await run(A);
  });
  go = await half();
  await two.press(button("Install and run ("));
  await cut(true); await two.ev("window.__cut(true)"); await sleep(1500);
  await cut(false); await two.ev("window.__cut(false)"); await sleep(1000);
  go();
  await onHost(() => ran().length >= 3, 40000);
  await sleep(2500);
  ok("NI-tabs", ran().split(" ").sort().join() === "a,b", "open in two tabs, a Run waiting in each: each runs once", ran());
  await two.close();
  // (the second one away from before the obsolete program ended there till the first has installed the right one)
  await asked({ a: A, b: B }, true, async () => {
    await inTwo();
    writeFileSync(late, "");
    await two.press(`${at(B)}.querySelector(".runb")`);
    await onHost(() => H.kernels.count() === 1);
    await two.ev("window.__cut(true)");
    await onHost(() => H.kernels.count() === 0);
    rmSync(late);
    await run(A);
  });
  await press(button("Install and run ("));
  await done(A, "a");
  await two.ev("window.__cut(false)");
  await onHost(() => ran().length >= 3, 30000);
  await sleep(2500);
  ok("NI-tabs-installed", ran() === "a b", "one tab away as the other has the program installed: its Run goes once it's back, once", [ran(), await two.ev(`${at(B)}?.innerText`)]);
  await two.close();

  // ---- a command the person set that can't run notebooks: said, nothing offered or downloaded; one that can: used
  const downloads = () => RL.asked.length;
  const shown = async (what) => {
    file = join(proj, `n${++notebooks}.ipynb`); write({ a: A });
    rmSync(join(proj, "ran.txt"), { force: true }); rmSync(join(dir, "agents"), { recursive: true, force: true });
    await until(`!!${row(`n${notebooks}.ipynb`)}`, 30000);
    await press(row(`n${notebooks}.ipynb`));
    await until(`!!${at(A)}`);
    const n = downloads();
    await run(A);
    const said = await seen(`${what}.test(${at(A)}?.innerText) && ${quiet}`, 20000);
    const window = await ev(`!!${dlg}`), got = downloads() - n;
    return { ok: said && !window && !got, said, window, got, says: await says(A) };
  };
  process.env.SB_SAGEBRUSH = obsolete;
  start({ command: undefined });
  let r = await shown(`/ended with status 2[^]*SB_SAGEBRUSH=[^]*Correct it or take it away, and restart Sagebrush/`);
  ok("NI-set", r.ok && ran() === "", "SB_SAGEBRUSH names an obsolete program: said, with what to change, and nothing is downloaded", r);
  process.env.SB_SAGEBRUSH = REAL;
  start({ command: undefined });
  r = await shown(`/shows a\\n/`);
  ok("NI-set-works", r.ok && ran() === "a" && !/SB_SAGEBRUSH/.test(r.says), "…one that works is used, and nothing is said of it", r);
  delete process.env.SB_SAGEBRUSH;
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "bin", "sagebrush"), readFileSync(obsolete), { mode: 0o755 });
  start({ command: undefined });
  r = await shown(`/ended with status 2[^]*bin\\/sagebrush[^]*move it away/`);
  ok("NI-set-bin", r.ok && readFileSync(join(dir, "bin", "sagebrush"), "utf8") === readFileSync(obsolete, "utf8"), "the host's own bin/sagebrush: the same, and it's left as it is", r);
  RL.close();
});
