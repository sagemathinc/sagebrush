// ci: web-runner order=501 runner=bun chrome
// A notebook of this browser's, open beside a chat and just typed in, renamed or moved in another tab: its tab goes with it as
// a text file's does. Nothing is asked, what was typed and what is typed on (with no click in between) is in it where it is
// now, one tab has it, under its new name; another notebook put at its old name is left alone. And where the tab of its new name has what
// was typed in a notebook that went to the Trash since: that stays, to be saved as a copy. In headless Chrome, built pages.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/page/test-notebook-goes-along.mjs
import { check } from "../../host/test/kit.mjs";
import { sleep, J, B, W, PANE, A, until, open, row, end } from "./typed-back-kit.mjs";

const { ok, done } = check("notebook-goes-along"), only = process.env.ONLY;
const code = (f) => A.ev(`${W}.read(${J(f)}).then((r) => r.content.cells[0].code, (e) => "ERR " + e.message)`);
const make = (f, text) => A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: ${J(text)} }] } }).then(() => 1)`);
const FIELD = `(${PANE})?.querySelector(".nb-root .cell textarea")`;
const CASES = {
  "renamed": { f: "/one.ipynb", to: "/won.ipynb" },
  "moved into a folder": { f: "/two.ipynb", to: "/in/two.ipynb", first: `${W}.mkdir("/in")` },
  "in a folder that's renamed": { f: "/old/three.ipynb", to: "/new/three.ipynb", first: `${W}.mkdir("/old")`, move: ["/old", "/new"] },
  "renamed, and another made at its old name": { f: "/four.ipynb", to: "/for.ipynb", again: true },
  "renamed twice": { f: "/five.ipynb", to: "/hive.ipynb", by: "/live.ipynb" },
};
try {
  for (const [how, { f, to, first, move = [f, to], again, by }] of Object.entries(CASES)) {
    if (only && !how.includes(only)) continue;
    const P = await B.tab();
    if (first) await A.ev(`${first}.then(() => 1)`);
    await make(f, "a");
    if (move[0] !== f) { await A.ev(`${W}.rename(${J(f)}, "/three.ipynb").then(() => 1)`); await open(P, "/three.ipynb", false); await A.ev(`${W}.rename("/three.ipynb", ${J(f)}).then(() => 1)`); await sleep(1500); }
    else await open(P, f, false);
    await P.send("Page.bringToFront");
    // (a notebook just opened may draw its cells once more)
    for (let i = 0, on = 0; i < 80 && on < 5; i++) { on = await P.ev(`(() => { const e = ${FIELD}; if (!e || e.readOnly) return false; const was = document.activeElement === e; e.focus(); return was; })()`) ? on + 1 : 0; await sleep(100); }
    await P.ev(`(() => { const e = ${FIELD}; e.setSelectionRange(e.value.length, e.value.length); return 1; })()`);
    await P.send("Input.insertText", { text: "mine" });
    if (by) { await A.ev(`${W}.rename(${J(f)}, ${J(by)}).then(() => 1)`); await A.ev(`${W}.rename(${J(by)}, ${J(to)}).then(() => 1)`); }
    else await A.ev(`${W}.rename(${J(move[0])}, ${J(move[1])}).then(() => 1)`);
    if (again) await make(f, "another");
    await P.send("Input.insertText", { text: "more" });
    const at1 = await until(async () => (await code(to)) === "aminemore");
    await sleep(1500);
    await P.send("Input.insertText", { text: "last" });
    const at2 = at1 && (await until(async () => (await code(to)) === "aminemorelast")), old = await code(f);
    const says = await P.ev(`document.querySelector("#artifacts").innerText`), tabs = await P.ev(`[...document.querySelectorAll("#artifacts .tabs button.tab")].map((t) => t.dataset.tab)`);
    const asks = /is now|moved or removed|isn't saved|Not saved|Another notebook|changed elsewhere/i.test(says);
    ok(at1 && at2 && !asks && (again ? old === "another" : /^ERR/.test(old)) && tabs.filter((t) => t === to).length === 1 && !tabs.includes(f), `a notebook typed in and ${how} in another tab: its tab goes with it, and all that's typed is in it`, { now: await code(to), old, tabs, says: says.slice(0, 250) });
    await P.send("Page.close").catch(() => {});
  }
  if (!only || "taken".includes(only)) {
    const P = await B.tab(), f = "/src.ipynb", to = "/dst.ipynb", tab = (p) => `[...document.querySelectorAll("#artifacts .tabs button.tab")].find((t) => t.dataset.tab === ${J(p)})`;
    await make(f, "source"); await make(to, "dest");
    await open(P, f, false); await P.send("Page.bringToFront");
    await P.until(`(${FIELD})?.value === "source"`, 15_000);
    await P.ev(`(${tab(f)}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), 1)`);
    await P.ev(`(${row(to)}.click(), 1)`);
    await P.until(`(${FIELD})?.value === "dest"`, 15_000);
    for (let i = 0, on = 0; i < 80 && on < 5; i++) { on = await P.ev(`(() => { const e = ${FIELD}; if (!e || e.readOnly) return false; const was = document.activeElement === e; e.focus(); return was; })()`) ? on + 1 : 0; await sleep(100); }
    await P.ev(`(() => { const e = ${FIELD}; e.setSelectionRange(e.value.length, e.value.length); return 1; })()`);
    await P.send("Input.insertText", { text: "mine" });
    await A.ev(`${W}.remove(${J(to)}).then(() => 1)`);
    const copy = `[...document.querySelectorAll("#artifacts button")].some((b) => /Save as a copy/.test(b.textContent) && b.getClientRects().length)`, offered = await until(() => P.ev(copy));
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`);
    await sleep(2500);
    const its = await P.ev(`({ tabs: [...document.querySelectorAll("#artifacts .tabs button.tab")].map((t) => t.dataset.tab), shown: (${FIELD})?.value, copy: ${copy} })`);
    ok(offered && its.shown === "destmine" && its.copy && its.tabs.includes(to) && (await code(to)) === "source", "a notebook renamed to where another was, whose last words are only in its tab: that tab stays, with them and Save as a copy", { offered, ...its, now: await code(to) });
    await P.send("Page.close").catch(() => {});
  }
} finally { await end(); }
done();
