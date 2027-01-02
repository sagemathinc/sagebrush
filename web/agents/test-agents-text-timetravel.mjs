// ci: web-artifacts.1 order=58 runner=bun chrome
// TimeTravel of text files beside a chat (web/timetravel/): Markdown and code of a host and of this browser, and the LaTeX
// editor's. What is typed and what an agent writes are versions; an old one is looked at, as it
// looked, as its source and by what changed, and made the file's again as one more; a rename and a reload keep them.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-text-timetravel.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { file, H, ok, sleep, suite } from "./notebook-behind-rig.mjs";

const proj = dirname(file), put = (n, t) => writeFileSync(join(proj, n), t), has = (n) => readFileSync(join(proj, n), "utf8");
const MD = "# Notes\n\nThe *first* line.\n\n- one\n- two\n", PY = "def f(x):\n    return x\n", TEX = "\\documentclass{article}\n\\begin{document}\nHello there.\n\\end{document}\n";
put("notes.md", MD); put("prog.py", PY); put("first.py", PY); put("second.py", PY); put("gone.py", "z = 0\n"); put("next.py", PY); put("paper.tex", TEX); put("only-read.md", "# Read\n"); put("both.py", "a = 1\nb = 2\nc = 3\nd = 4\ne = 5\n"); put("away.py", "was = 1\n"); put("late.py", "X\nb\nc\n"); put("late2.py", "X\nb\nc\n");
// (the host's answers for these files wait, till they are let go)
let hold = null;
const call = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, ...a) { if (hold && /late2?\.py/.test(JSON.stringify(a[0] ?? ""))) await hold.promise; return call.call(this, name, ...a); };

await suite(async ({ ev, seen, until, send, press, rename, go, row, exceptions, chats, newChat }) => {
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(400); writeFileSync(join(process.env.SHOTS, `tt-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  // (…and the page laid out for it)
  const size = async (width, height = 900) => { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); await until(`innerWidth === ${width}`, 5000); await ev(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => r(true), 100))))`); };
  const pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`, q = (s) => `${pane}?.querySelector(${JSON.stringify(s)})`;
  const openFile = async (n) => { if (!(await seen(`!!${row(n)}`, 2500))) { await until(`!!${row("proj")}`, 15000); await press(row("proj")); } await until(`!!${row(n)}`, 10000); await press(row(n)); await until(`${q(".place-name")}?.textContent === ${JSON.stringify(n)}`, 10000); };
  // (every history in this browser: its key, and how many versions)
  // (a host's: of the account that is in, notebook/stores.js)
  const kept = () => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => ok({}); r.onsuccess = () => { const a = r.result.transaction("history").objectStore("history").getAllKeys(); a.onsuccess = () => { const o = {}; for (const [k] of a.result) { const n = k.replace(/^(of:[^:]*:)?place:machine:[^:]*:/, "host:"); if (/^(place|file|host):/.test(n)) o[n] = (o[n] ?? 0) + 1; } r.result.close(); ok(o); }; }; })`);
  const keptIs = async (k, n) => { for (const t = Date.now(); Date.now() - t < 5000; await sleep(100)) if ((await kept())[k] === n) return true; return false; };
  const D = (inFrame) => (inFrame ? `${q("iframe")}.contentDocument` : "document"), P = (f, s) => `(${f ? D(f) : pane}?.querySelector(".tt-panel:not([hidden])")${s ? `?.querySelector(${JSON.stringify(s)})` : ""})`;
  const more = (f) => (f ? `${D(f)}.querySelector(".tex-more")` : q(".place-more"));
  const travel = async (f) => { await until(`!!${more(f)} && !${more(f)}.hidden`, 15000); await press(more(f)); await until(`!!${D(f)}.querySelector('[data-f="timetravel"]')`, 3000); await press(`${D(f)}.querySelector('[data-f="timetravel"]')`); await until(`!!${P(f)} && /Version/.test(${P(f, ".tt-info")}.textContent)`, 10000); };
  const info = (f) => ev(`${P(f, ".tt-info")}?.textContent`), body = (f) => ev(`${P(f, ".tt-body")}?.innerText`);
  const older = (f) => press(P(f, 'button[title="Older version"]')), leave = (f) => press(P(f, 'button[aria-label="Close TimeTravel"]')), look = (v, f) => press(P(f, `[data-view="${v}"]`));
  const turn = `[...(${pane}?.querySelectorAll(".mode-toggle") ?? [])].find((b) => !b.hidden && /Edit$|^View$/.test(b.textContent))`;
  const edit = async () => { await until(`!!${turn}`, 10000); if (await ev(`/Edit/.test(${turn}.textContent)`)) await press(turn); };
  const FIELD = `[...document.querySelectorAll('#artifacts textarea.lf-edit, #artifacts textarea.code-edit, #artifacts .mb-edit textarea')].find((x) => x.offsetParent !== null)`;
  const saved = () => until(`${q(".saved")}?.textContent === "Saved"`, 10000);
  const typeAtEnd = async (t) => {
    if (!(await ev(`!!${FIELD}`))) { const [x, y] = await ev(`(() => { const r = [...${pane}.querySelectorAll(".mb-block")].at(-1).getBoundingClientRect(); return [r.x + 40, r.y + r.height - 6]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await until(`!!${FIELD}`, 5000); }
    await ev(`(() => { const t = ${FIELD}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: t });
    await sleep(800); await saved();
  };

  // ---- only read: nothing kept, and nothing of it fetched
  await openFile("only-read.md"); await until(`!!${q(".place-view h1")}`, 10000); await sleep(700);
  ok("TT-read", !Object.keys(await kept()).length && !(await ev(`performance.getEntriesByType("resource").some((r) => /\\/timetravel\\.js/.test(r.name))`)), "a file that's only read: no history, and nothing fetched for one", await kept());

  // (…nor where it was changed while it was closed; the text it had here before is there once TimeTravel is opened)
  await openFile("away.py"); await until(`/was = 1/.test(${q(".file-body")}?.innerText ?? "")`, 10000); await sleep(500);
  put("away.py", "now = 2\n"); await go(await ev("location.href"));
  await openFile("away.py"); await until(`/now = 2/.test(${q(".file-body")}?.innerText ?? "")`, 15000); await sleep(1500);
  ok("TT-read-changed", !Object.keys(await kept()).length && !(await ev(`performance.getEntriesByType("resource").some((r) => /\\/timetravel\\.js/.test(r.name))`)), "changed elsewhere since it was last read here: reading it still keeps and fetches nothing", await kept());
  await travel(); await look("source"); const newer = [await info(), await ev(`${P(0, ".tt-body pre")}.textContent`)]; await older();
  ok("TT-read-before", /^Version 2 of 2/.test(newer[0]) && newer[1] === "now = 2\n" && /^Version 1 of 2/.test(await info()) && await ev(`${P(0, ".tt-body pre")}.textContent`) === "was = 1\n", "…and TimeTravel, once it's opened, has the text this browser had of it before", [newer, await info(), await ev(`${P(0, ".tt-body pre")}?.textContent`)]);
  await leave();

  // (TimeTravel opened, or something typed, while the file is still being read again, which another program changed: nothing is
  //  kept till it's known what the file has, and nothing it never had)
  const source = () => ev(`${P(0, ".tt-body pre")}.textContent`), all = async () => { const l = [await source()]; for (let i = 0; i < 30 && !(await ev(`${P(0, 'button[title="Older version"]')}.disabled`)); i++) { await older(); await sleep(50); l.unshift(await source()); } return l; };
  for (const n of ["late.py", "late2.py"]) { await openFile(n); await until(`/X/.test(${q(".file-body")}?.innerText ?? "")`, 10000); }
  await sleep(500); put("late.py", "a\nb\nc\n"); put("late2.py", "a\nb\nc\n"); hold = Promise.withResolvers(); await go(await ev("location.href"));
  await openFile("late.py"); await until(`/X/.test(${q(".file-body")}?.innerText ?? "")`, 15000);
  await until(`!!${more()} && !${more()}.hidden`, 10000); await press(more()); await until(`!!document.querySelector('[data-f="timetravel"]')`, 3000); await press(`document.querySelector('[data-f="timetravel"]')`); await until(`!!${P(0)}`, 10000); await sleep(800);
  const early = await kept();
  hold.resolve(); hold = null;
  await until(`/^Version/.test(${P(0, ".tt-info")}.textContent) && /a\\nb/.test(${P(0, ".tt-body pre")}.textContent)`, 15000); await leave();
  await edit(); await until(`!!${FIELD}`, 5000);
  const lineThree = (t) => ev(`(() => { const f = ${FIELD}; f.focus(); f.value = f.value.replace("\\nc", "\\n${t}"); f.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await lineThree("Y"); await sleep(1000); await saved(); await travel(); await look("source"); const late = await all(); await leave();
  ok("TT-while-read", !early["host:/proj/late.py"] && has("late.py") === "a\nb\nY\n" && late.join("|") === "X\nb\nc\n|a\nb\nc\n|a\nb\nY\n", "TimeTravel opened while the file is still read: what this browser had of it, the file as it is, the edit, and nothing it never had", [early, late]);
  hold = Promise.withResolvers(); await go(await ev("location.href"));
  await openFile("late2.py"); await until(`/X/.test(${q(".file-body")}?.innerText ?? "")`, 15000); await edit(); await until(`!!${FIELD}`, 5000);
  await lineThree("Y"); await sleep(900); const typed = await kept();
  hold.resolve(); hold = null;
  await until(`/^a\\nb\\nY/.test(${FIELD}.value)`, 15000); await sleep(1000); await saved(); await travel(); await look("source"); const late2 = await all(); await leave();
  ok("TT-typed-while-read", !typed["host:/proj/late2.py"] && has("late2.py") === "a\nb\nY\n" && late2.join("|") === "X\nb\nc\n|X\nb\nY\n|a\nb\nc\n|a\nb\nY\n", "…or typed then: each as it was, here or in the file, once it's known", [typed, late2]);

  // ---- Markdown of a host
  await openFile("notes.md"); await edit(); await typeAtEnd(" and a half");
  ok("TT-typed", await keptIs("host:/proj/notes.md", 2) && /^# Notes and a half\n/.test(has("notes.md")), "typed: the text as it was, and as it is now", await kept());
  const A = H.chats.create("claude", "").id;
  H.transport.notify("chat.list", { chats: H.chats.list() });
  await travel();
  ok("TT-shown", /^Version 2 of 2 · /.test(await info()) && /Notes and a half/.test(await body()) && await ev(`${q(".file-body")}.hidden && !!${P(0, ".tt-body h1")}`), "⋯ ▸ TimeTravel: the last version, as it looks", [await info(), await body()]);
  ok("TT-saved-none", await ev(`${P(0, ".tt-saved")}.hidden && !/earlier versions/.test(${P(0)}.innerText)`), "not a word of versions saved elsewhere, where none are", await ev(`${P(0)}.innerText.slice(0, 300)`));
  await shot("md-looks");
  await look("changes");
  ok("TT-changes", await ev(`[...${P(0, ".tt-body")}.querySelectorAll(".del, .add")].map((x) => x.textContent).join("|")`) === "- # Notes|+ # Notes and a half", "Changes: what is new since the version before", await body());
  await shot("md-changes");
  await older();
  ok("TT-older", /^Version 1 of 2/.test(await info()) && await ev(`${P(0, '[data-view="changes"]')}.getAttribute("aria-pressed") === "true"`), "the version before, looked at the same way", await info());
  await look("source");
  ok("TT-source", (await ev(`${P(0, ".tt-body pre")}.textContent`)) === MD, "its source, as it was", await body());
  await size(1000, 700); await shot("md-source-1000"); await size(390, 760); await shot("md-source-390"); await size(1600);
  await press(P(0, "button.primary"));
  ok("TT-revert", await seen(`!${P(0)} && !${q(".file-body")}.hidden`, 3000) && await until(`true`) && await (async () => { for (const t = Date.now(); Date.now() - t < 5000; await sleep(100)) if (has("notes.md") === MD) return true; return false; })() && await keptIs("host:/proj/notes.md", 3), "Revert: the file has that text again, as one more version", [has("notes.md"), await kept()]);
  ok("TT-revert-edit", !/half/.test(await ev(`${q(".file-body")}.innerText`)), "…and so has its editor", await ev(`${q(".file-body")}.innerText`));

  // ---- an agent of that host writes it, while it's open
  await go(`${await ev("location.origin")}/agents/?editor=plain&speed=20&chat=${A}`);
  await until(`document.querySelector('#threads .thread[data-thread="${A}"]')?.classList.contains("on")`, 15000);
  await openFile("notes.md"); await until(`!!${q(".place-view h1")}`, 10000); await sleep(500);
  H.chats.send(A, { id: "m1", text: `tool ${join(proj, "notes.md")}` });
  await until(`/written by the stub/.test(${q(".file-body")}?.innerText ?? "")`, 15000);
  ok("TT-agent", await keptIs("host:/proj/notes.md", 4), "what an agent writes is a version", await kept());
  await travel();
  ok("TT-agent-name", /^Version 4 of 4 · .* · changed by Claude Code on lab box$/.test(await info()), "…with its name", await info());
  await shot("agent"); await size(390, 760); await shot("agent-390"); await size(1600);
  const where = () => ev(`JSON.stringify([...${P(0)}.querySelectorAll(".tt-bar button, .tt-bar input")].map((b) => [b.getBoundingClientRect().x, b.getBoundingClientRect().y]))`), there = await where();
  await older();
  ok("TT-still", (await where()) === there, "…the slider and the buttons stay where they are from one to the other");
  ok("TT-mine-name", !/changed/.test(await info()), "…and the person's have none", await info());
  await leave();
  put("notes.md", "from nowhere\n");
  ok("TT-elsewhere", await keptIs("host:/proj/notes.md", 5), "a change by nobody known: a version too", await kept());
  await sleep(300); await travel();
  ok("TT-elsewhere-name", /· changed elsewhere$/.test(await info()), "…which says so, and guesses nothing", await info());
  await leave();

  // ---- typed here while another writes it: the other's text is a version too
  await openFile("both.py"); await edit(); await until(`!!${FIELD}`, 5000);
  await ev(`(() => { const t = ${FIELD}; t.focus(); t.setSelectionRange(5, 5); return true; })()`); await send("Input.insertText", { text: "0" });
  await sleep(50); put("both.py", "a = 1\nb = 2\nc = 3\nd = 4\ne = 55\n");
  const both = "a = 10\nb = 2\nc = 3\nd = 4\ne = 55\n";
  for (const t = Date.now(); Date.now() - t < 10000 && has("both.py") !== both; await sleep(100));
  await sleep(800); await travel(); await look("source");
  const texts = [];
  for (let i = +/of (\d+)/.exec(await info())[1]; i > 0; i--) { texts.unshift(await ev(`${P(0, ".tt-body pre")}.textContent`)); if (i > 1) await older(); }
  ok("TT-theirs", has("both.py") === both && texts[0] === "a = 1\nb = 2\nc = 3\nd = 4\ne = 5\n" && texts.includes("a = 1\nb = 2\nc = 3\nd = 4\ne = 55\n") && texts.at(-1) === both && new Set(texts).size === texts.length, "typed while another writes the file: what each had is a version, and both together", texts);
  await leave();
  await openFile("notes.md");

  // ---- renamed, and the page loaded again: all there
  await rename(row("notes.md"), "ideas.md");
  await until(`${q(".place-name")}?.textContent === "ideas.md"`, 10000);
  ok("TT-renamed", await keptIs("host:/proj/ideas.md", 5) && !(await kept())["host:/proj/notes.md"], "its file renamed: its versions go along", await kept());
  await go((await ev("location.href")));
  await openFile("ideas.md"); await travel();
  ok("TT-reload", /^Version 5 of 5/.test(await info()), "the page loaded again: all of them there", await info());
  await press(P(0, "button.primary")).catch(() => {});
  ok("TT-same", await ev(`!!${P(0)} && ${P(0, "button.primary")}.disabled`), "nothing to revert to at the text the file has");
  // (the browser stops the deletion after it has been requested)
  const forget = () => ev(`[...${P(0)}.querySelectorAll("button")].find((b) => /Clear/.test(b.textContent)).click()`);
  await ev(`(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (...args) {
      const r = remove.apply(this, args);
      if (this.name === "history") {
        IDBObjectStore.prototype.delete = remove;
        const tx = this.transaction;
        r.onsuccess = () => tx.abort();
      }
      return r;
    };
    return true;
  })()`);
  await forget();
  ok("TT-clear-stopped", await seen(`/Couldn't clear history/.test(document.body.innerText)`, 3000) && /^Version 5 of 5/.test(await info()) && await keptIs("host:/proj/ideas.md", 5), "a stopped deletion is explained and all versions stay available", [await info(), await kept()]);
  await forget();
  ok("TT-clear", await keptIs("host:/proj/ideas.md", 1) && has("ideas.md") === "from nowhere\n", "Clear history…: only the text as it is, the file untouched", await kept());
  await leave();

  // ---- code
  await openFile("prog.py"); await edit(); await typeAtEnd("# more\n");
  await travel(); await older();
  ok("TT-code", (await ev(`${P(0, ".tt-body pre")}.textContent`)) === PY && await ev(`!${P(0, '[data-view="looks"]')} && !!${P(0, ".tt-body pre span")}`), "code: its source in colour, and no view it hasn't", await body());
  ok("TT-code-colour", await ev(`(() => { const l = ${P(0, ".tt-body pre")}, k = [...l.querySelectorAll(".hk")][0]; return !!k && getComputedStyle(k).color !== getComputedStyle(l).color && getComputedStyle(l).whiteSpace === "pre-wrap"; })()`), "…its source in colour, long lines wrapped", await ev(`${P(0, ".tt-body")}.innerHTML.slice(0, 300)`));
  await shot("code"); await leave();
  // (the browser accepts the request but aborts its transaction, then takes writes again)
  await ev(`(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v, ...args) {
      const r = put.call(this, v, ...args);
      if (this.name === "history" && v.nb?.endsWith("/proj/prog.py")) {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return r;
    };
    return true;
  })()`);
  await typeAtEnd(" b"); await travel();
  ok("TT-write-stopped", /^Version 2 of 2/.test(await info()) && /couldn't keep/i.test(await info()) && await keptIs("host:/proj/prog.py", 2), "a stopped write is explained and the missing version isn't offered", [await info(), await kept()]);
  await leave(); await typeAtEnd(" c"); await travel();
  ok("TT-write-back", /^Version 3 of 3/.test(await info()) && (await body()).includes(" b c") && await keptIs("host:/proj/prog.py", 3), "the next version is based on a stored version and includes both edits", [await info(), await body(), await kept()]);
  await leave();
  // (typed, and closed at once)
  await ev(`(() => { const t = ${FIELD}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: "# last" });
  await press(`document.querySelector("#artifacts .tab-wrap.on [data-close], #artifacts .tab-wrap.on .tab-x, #artifacts .tab-wrap.on button:last-child")`);
  ok("TT-close", await keptIs("host:/proj/prog.py", 4) && await (async () => { for (const t = Date.now(); Date.now() - t < 5000; await sleep(100)) if (/# last$/.test(has("prog.py"))) return true; return false; })(), "typed, and closed at once: the last words are a version", [await kept(), has("prog.py")]);

  // Rename on the first edit, before TimeTravel's timer runs. Delay it even on a slow test machine.
  const quick = async (n, to, t) => {
    await openFile(n); await edit(); await until(`!!${FIELD}`, 5000);
    await ev(`(() => { const t = ${FIELD}, later = window.setTimeout; t.focus(); t.setSelectionRange(t.value.length, t.value.length);
      window.setTimeout = (f, ms, ...a) => later(f, ms === 500 ? 30000 : ms, ...a);
      window.restoreTimer = () => { window.setTimeout = later; delete window.restoreTimer; }; return true; })()`);
    try { await send("Input.insertText", { text: t }); } finally { await ev("window.restoreTimer()"); }
    await rename(row(n), to); await until(`${q(".place-name")}?.textContent === ${JSON.stringify(to)}`, 10000);
  };
  await quick("first.py", "fast.py", "# quick\n");
  ok("TT-fast", await keptIs("host:/proj/fast.py", 2) && !(await kept())["host:/proj/first.py"] && has("fast.py") === PY + "# quick\n", "the first edit flushed by a rename: both versions under the new name", await kept());
  // (…and where a file that is gone had that name, and versions)
  await openFile("gone.py"); await edit(); await typeAtEnd("# of the one before\n"); await keptIs("host:/proj/gone.py", 2);
  await press(`document.querySelector("#artifacts .tab-wrap.on [data-close], #artifacts .tab-wrap.on .tab-x, #artifacts .tab-wrap.on button:last-child")`);
  unlinkSync(join(proj, "gone.py")); await until(`!${row("gone.py")}`, 15000);
  await quick("second.py", "gone.py", "# quick\n");
  const its = await keptIs("host:/proj/gone.py", 2); await travel(); await look("source"); const named = await all(); await leave();
  ok("TT-fast-name", its && named.join("|") === `${PY}|${PY}# quick\n`, "…given the name of a file that is gone: none of that one's versions among its own", [named, await kept()]);
  await openFile("next.py"); await edit(); await typeAtEnd("# next\n");
  ok("TT-after-fast", await keptIs("host:/proj/next.py", 2), "a later file can still record its edits", await kept());

  // ---- LaTeX (its source beside it, as if chosen)
  await ev(`(localStorage.setItem("sagebrush-tex-view", '{"last":"both"}'), true)`);
  await openFile("paper.tex");
  const doc = D(true), src = `${doc}.querySelector(".tex-src")`;
  await until(`!!${src} && !!${doc}.querySelector(".tex-page[data-view]") && /Hello/.test(${src}.value) && !${src}.readOnly`, 30000); // (read only till it has looked for unsaved text)
  await ev(`(() => { const t = ${src}, k = t.value.indexOf("there."); t.focus(); t.setSelectionRange(k, k); ${doc}.execCommand("insertText", false, "again, "); return true; })()`);
  ok("TT-tex", await keptIs("host:/proj/paper.tex", 2), "a .tex in its editor: the same", await kept());
  await travel(true); await older(true);
  ok("TT-tex-old", /^Version 1 of 2/.test(await info(true)) && (await ev(`${P(true, ".tt-body pre")}.textContent`)) === TEX && await ev(`${doc}.querySelector(".tex-main").getBoundingClientRect().height === 0`), "its source as it was, in the editor's place", [await info(true), await body(true)]);
  await shot("tex"); await size(390, 760); await shot("tex-390"); await size(1600);
  await until(`!${P(true, "button.primary")}.disabled`, 3000).catch(() => {});
  await press(P(true, "button.primary"));
  ok("TT-tex-revert", await (async () => { for (const t = Date.now(); Date.now() - t < 8000; await sleep(100)) if (has("paper.tex") === TEX) return true; return false; })() && await keptIs("host:/proj/paper.tex", 3) && await ev(`${src}.value`) === TEX, "Revert: written, and one more version", [has("paper.tex"), await kept(), await ev(`[${src}.value, ${src}.readOnly, !!${P(true)}, ${doc}.querySelector(".tex-saved, .tex-save")?.textContent, ${doc}.body.innerText.slice(0, 300)]`)]);
  H.chats.send(A, { id: "m9", text: `tool ${join(proj, "paper.tex")}` });
  await until(`/written by the stub/.test(${src}.value)`, 15000);
  await travel(true);
  ok("TT-tex-agent", await seen(`/^Version 4 of 4 · .* · changed by Claude Code on lab box$/.test(${P(true, ".tt-info")}.textContent)`, 8000), "what an agent writes in it is a version, with its name", [await info(true), await kept()]);
  await leave(true);

  // ---- this browser's own files: kept by the file, not its name; gone with it for good
  const mine = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  await ev(`${mine}.create("/own.md", "# Own\\n\\nWords.\\n").then(() => true)`);
  const ownRow = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === "browser" && r.dataset.path === ${JSON.stringify("/" + n)})`;
  if (!(await seen(`!!${ownRow("own.md")}`, 2000))) await press(`[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")`);
  await until(`!!${ownRow("own.md")}`, 10000); await press(ownRow("own.md")); await until(`${q(".place-name")}?.textContent === "own.md" && !!${q(".doc h1")}`, 10000);
  await edit(); await typeAtEnd(" More.");
  const own = async () => Object.entries(await kept()).filter(([k]) => /^file:.*:text$/.test(k));
  ok("TT-own", await (async () => { for (const t = Date.now(); Date.now() - t < 5000; await sleep(100)) if ((await own())[0]?.[1] === 2) return true; return false; })(), "this browser's own file: the same", await kept());
  await travel(); await older(); await shot("own");
  ok("TT-own-old", /^Version 1 of 2/.test(await info()) && !/More/.test(await body()), "…its first version", [await info(), await body()]);
  await press(P(0, "button.primary"));
  ok("TT-own-revert", await seen(`${mine}.read("/own.md").then((r) => new TextDecoder().decode(r.bytes) === "# Own\\n\\nWords.\\n")`, 5000), "…and back to it", await ev(`${mine}.read("/own.md").then((r) => new TextDecoder().decode(r.bytes))`));
  await rename(ownRow("own.md"), "own2.md"); await until(`${q(".place-name")}?.textContent === "own2.md"`, 10000);
  await travel();
  ok("TT-own-renamed", /^Version 3 of 3/.test(await info()) && (await own()).length === 1, "…renamed: all there", [await info(), await kept()]);
  // Another tab moves the file while this one still shows it under the old name.
  await ev(`${mine}.rename("/own2.md", "/away.md").then(() => { [...${P(0)}.querySelectorAll("button")].find((b) => /Clear/.test(b.textContent)).click(); return true; })`);
  ok("TT-own-moved", await seen(`/This file has moved or changed/.test(document.body.innerText)`, 5000) && (await own())[0]?.[1] === 3, "under the old name, Clear leaves the file's three versions alone", await kept());
  // (its tab goes along, there and back)
  await until(`${q(".place-name")}?.textContent === "away.md"`, 10000);
  await ev(`${mine}.rename("/away.md", "/own2.md").then(() => true)`);
  await until(`${q(".place-name")}?.textContent === "own2.md"`, 10000);
  if (!(await ev(`!!${P(0)}`))) await travel();
  await forget();
  ok("TT-own-clear", await seen(`/^Version 1 of 1/.test(${P(0, ".tt-info")}.textContent)`, 5000), "back under that name, Clear works", await kept());
  await leave();
  const bin = await ev(`${mine}.trash("/own2.md").then((e) => e.path)`), kept1 = (await own()).length;
  await ev(`${mine}.unlink(${JSON.stringify(bin)}).then(() => true)`);
  ok("TT-own-gone", kept1 === 1 && await (async () => { for (const t = Date.now(); Date.now() - t < 5000; await sleep(100)) if (!(await own()).length) return true; return false; })(), "in the Trash its versions stay; deleted for good, they go too", await kept());
  // (another tab moves the file away and puts another in its place: the view goes along with the file, and so does its history)
  await ev(`${mine}.create("/replace.py", "first").then(() => true)`);
  await until(`!!${ownRow("replace.py")}`, 10000); await press(ownRow("replace.py"));
  await until(`${q(".place-name")}?.textContent === "replace.py"`, 10000);
  await travel(); await leave();
  await ev(`${mine}.rename("/replace.py", "/moved.py").then(() => ${mine}.create("/replace.py", "second")).then(() => true)`);
  await until(`${q(".place-name")}?.textContent === "moved.py"`, 10000);
  await travel();
  ok("TT-along", /^Version 1 of 1/.test(await info()) && (await body()).trim() === "first", "moved, and another file put in its place: the tab and the history are still the moved file's", [await info(), await body()]);
  await ev(`${mine}.rename("/moved.py", "/again.py").then(() => ${mine}.create("/moved.py", "third")).then(() => true)`);
  await until(`${q(".place-name")}?.textContent === "again.py"`, 10000);
  ok("TT-along-open", /^Version 1 of 1/.test(await info()) && (await body()).trim() === "first", "…also while its history is open: it stays open", [await info(), await body()]);
  await leave();
  await press(ownRow("replace.py")); await until(`${q(".place-name")}?.textContent === "replace.py" && ${q(".code-view")}?.textContent === "second"`, 10000);
  await travel();
  ok("TT-replaced", /^Version 1 of 1/.test(await info()) && (await body()).trim() === "second", "a different file at the same path has its own history", [await info(), await body()]);
  // (deleted for good by another tab, and another file with the same text put there)
  await ev(`${mine}.trash("/replace.py").then((e) => ${mine}.unlink(e.path)).then(() => ${mine}.create("/replace.py", "second")).then(() => true)`);
  ok("TT-replaced-same", await seen(`!${P(0)} && !${q(".file-body")}.hidden`, 5000), "even with identical text the previous file's history closes and the editor returns");
  if (await ev(`!!${P(0)}`)) await leave();

  // (another writes the third line twice as something is typed in the first, each time in the text it has just read, which may
  //  have what is typed here by then: each is a version, in order, and nothing twice. `held`: the editor's own write is on its
  //  way till both are there, and is refused)
  for (const [n, later, held] of [["two480.py", 480], ["two500.py", 500], ["held480.py", 480, true], ["held500.py", 500, true]]) {
    await ev(`${mine}.create("/${n}", "a\\nb\\nc\\n").then(() => true)`);
    await until(`!!${ownRow(n)}`, 10000); await press(ownRow(n)); await until(`${q(".place-name")}?.textContent === ${JSON.stringify(n)}`, 10000);
    await edit(); await until(`!!${FIELD}`, 5000); await sleep(300);
    const wrote = await ev(`(async () => {
      const L = ${mine}, write = L.writeIfUnchanged, f = ${FIELD}, wrote = [], wait = Promise.withResolvers();
      const put = async (z) => { for (;;) { const r = await L.read("/${n}"), l = new TextDecoder().decode(r.bytes).split("\\n"); l[2] = z; if (!(await write.call(L, "/${n}", new TextEncoder().encode(l.join("\\n")), r.sha256)).conflict) return wrote.push(l.join("")); } };
      if (${!!held}) L.writeIfUnchanged = async function (...a) { await wait.promise; return write.apply(this, a); };
      f.focus(); f.value = "X\\nb\\nc\\n"; f.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 90)); await put("Y");
      await new Promise((r) => setTimeout(r, ${later})); await put("Z");
      L.writeIfUnchanged = write; wait.resolve();
      return wrote; })()`);
    await until(`${FIELD}?.value === "X\\nb\\nZ\\n"`, 10000); await sleep(900); await saved(); await travel(); await look("source");
    const two = (await all()).map((t) => t.replace(/\n/g, "")), want = [...new Set(["abc", "Xbc", ...wrote, "XbZ"])]; await leave();
    // (…with what the editor had in between, if it was that)
    ok(`TT-${n.slice(0, -3)}`, wrote[0] === "abY" && (!held || wrote[1] === "abZ") && two.filter((t) => t !== "XbY" || want.includes(t)).join() === want.join() && new Set(two).size === two.length, `another's writes 90 and ${later} ms after what is typed here${held ? ", which waits to be written till then" : ""}: both are versions, and nothing twice`, [wrote, two]);
  }

  // (something typed and undone again, another writing twice meanwhile: that one's two, in order; what was typed is a version
  //  where the other's text was put together with it, and nothing twice)
  await ev(`${mine}.create("/undo.py", "a\\nb\\nc\\n").then(() => true)`);
  await until(`!!${ownRow("undo.py")}`, 10000); await press(ownRow("undo.py")); await until(`${q(".place-name")}?.textContent === "undo.py"`, 10000);
  await edit(); await until(`!!${FIELD}`, 5000); await sleep(300);
  await ev(`(async () => {
    const L = ${mine}, f = ${FIELD}, put = async (t) => { const r = await L.read("/undo.py"); await L.writeIfUnchanged("/undo.py", new TextEncoder().encode(t), r.sha256); };
    f.focus(); f.setSelectionRange(0, 1); document.execCommand("insertText", false, "X");
    await new Promise((r) => setTimeout(r, 90)); await put("a\\nb\\nY\\n");
    await new Promise((r) => setTimeout(r, 80)); await put("a\\nb\\nZ\\n");
    await new Promise((r) => setTimeout(r, 100)); document.execCommand("undo");
    return true; })()`);
  await until(`${FIELD}?.value === "a\\nb\\nZ\\n"`, 10000); await sleep(900); await saved(); await travel(); await look("source");
  const undone = (await all()).map((t) => t.replace(/\n/g, "")); await leave();
  const inIt = await ev(`${mine}.read("/undo.py").then((r) => new TextDecoder().decode(r.bytes))`);
  ok("TT-undo", inIt === "a\nb\nZ\n" && undone[0] === "abc" && undone.at(-1) === "abZ" && undone.filter((t) => t !== "Xbc" && t !== "XbY").join("|") === "abc|abY|abZ" && new Set(undone).size === undone.length, "typed and undone while another writes twice: the text as it was, both of the other's, and the file's text last", [undone, inIt]);

  await ev(`${mine}.create("/see.md", "[Read](near.py)").then(() => ${mine}.create("/near.py", "print(7)")).then(() => true)`);
  await until(`!!${ownRow("see.md")}`, 10000); await press(ownRow("see.md"));
  await until(`${q(".place-name")}?.textContent === "see.md"`, 10000);
  await travel();
  await press(P(0, ".tt-body a"));
  ok("TT-link", await seen(`${q(".place-name")}?.textContent === "near.py" && ${q(".file-body")}?.innerText.includes("print(7)")`, 5000), "a link in TimeTravel opens the file beside it in the same place");

  // ---- a .tex of this browser, moved by another tab meanwhile: its editor stays with it, by its id
  {
    await ev(`${mine}.create("/away.tex", ${JSON.stringify(TEX)}).then(() => true)`);
    const ownTex = await ev(`${mine}.read("/away.tex").then((r) => "file:" + r.version.split(":")[0] + ":text")`);
    await until(`!!${ownRow("away.tex")}`, 10000); await press(ownRow("away.tex"));
    await until(`!!${src} && /Hello/.test(${src}.value) && !${src}.readOnly`, 40000);
    await press(`${doc}.querySelector('.tex-view [data-view="source"]')`); await until(`${src}.offsetParent !== null`, 8000);
    const typeTex = (s) => ev(`(() => { const t = ${src}; t.focus(); t.setSelectionRange(0, 0); return ${doc}.execCommand("insertText", false, ${JSON.stringify(s)}); })()`);
    await typeTex("% my words\n");
    await until(`${mine}.read("/away.tex").then((r) => new TextDecoder().decode(r.bytes).includes("my words"))`,15000);
    await travel(true);
    const two = await keptIs(ownTex, 2);
    const clearTex = `[...${P(true)}.querySelectorAll("button")].find((b) => /Clear/.test(b.textContent))`;
    // Wait for the click to finish. The editor also uses its status line for file changes.
    const forgetTex = async () => { await press(clearTex); await until(`!${clearTex}.disabled`, 10000); };
    await ev(`${mine}.rename("/away.tex", "/away-moved.tex").then(() => true)`);
    await forgetTex();
    ok("TT-tex-away", two && await keptIs(ownTex, 1), "a document moved in another tab: its versions are still that file's, and Clear clears them there", [two, ownTex, await kept(), await info(true)]);
  }

  // (a picture beside it, as the file's own view shows it)
  await ev(`(async () => { const c = Object.assign(document.createElement("canvas"), { width: 4, height: 4 }); c.getContext("2d").fillRect(0, 0, 4, 4); const b = await new Promise((r) => c.toBlob(r, "image/png")); await ${mine}.create("/dot.png", new Uint8Array(await b.arrayBuffer())); await ${mine}.create("/pic.md", "# Pic\\n\\n![dot](dot.png)\\n"); return true; })()`);
  await until(`!!${ownRow("pic.md")}`, 10000); await press(ownRow("pic.md")); await until(`${q(".place-name")}?.textContent === "pic.md"`, 10000);
  await travel();
  ok("TT-picture", await seen(`(${P(0, ".tt-body img")}?.naturalWidth ?? 0) === 4`, 8000), "a picture beside this browser's own Markdown file is in its versions", await ev(`${P(0, ".tt-body")}?.innerHTML.slice(0, 300)`));
  await leave();

  // ---- a sign-out in another tab: nothing kept of any file is taken away, a host's too (it's nowhere else), and none of a
  //      host's is in sight or can be opened while nobody is signed in
  await ev(`${mine}.create("/stays.md", "# Stays\\n").then(() => true)`);
  await until(`!!${ownRow("stays.md")}`, 10000); await press(ownRow("stays.md")); await until(`${q(".place-name")}?.textContent === "stays.md" && !!${q(".doc h1")}`, 10000);
  await edit(); await typeAtEnd(" here");
  await ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => { const t = r.result.transaction("history", "readwrite"); t.objectStore("history").put({ nb: "place:machine:x:/a.ipynb", time: "1" }); t.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
  // (…with the versions of a host's file on the screen)
  await openFile("ideas.md"); await travel();
  ok("TT-in-sight", await ev(`/from nowhere/.test(document.body.innerText)`), "(a host's file's versions, shown)");
  const before = await kept();
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  await sleep(1500);
  const after = await kept();
  ok("TT-signed-out", before["host:/proj/ideas.md"] && before["host:/a.ipynb"] && Object.keys(before).every((k) => after[k] === before[k]), "a sign-out: every version stays", { before, after });
  ok("TT-out-of-sight", !(await ev(`!!${row("proj")} || !!${row("ideas.md")} || /ideas\\.md|from nowhere/.test(document.body.innerText)`)), "…and none of a host's file is in sight: not the file, not its versions", await ev("document.body.innerText.slice(0, 600)"));
  // A browser document moved before the first edit still has its opening identity.
  await ev(`${mine}.create("/own.tex", ${JSON.stringify(TEX)}).then(() => true)`);
  const ownTex = await ev(`${mine}.read("/own.tex").then((r) => "file:" + r.version.split(":")[0] + ":text")`);
  await until(`!!${ownRow("own.tex")}`, 10000); await press(ownRow("own.tex"));
  await until(`!!${src} && /Hello/.test(${src}.value) && !${src}.readOnly`, 40000);
  await press(`${doc}.querySelector('.tex-view [data-view="source"]')`); await until(`${src}.offsetParent !== null`, 8000);
  const typeTex = (s) => ev(`(() => { const t = ${src}; t.focus(); t.setSelectionRange(0, 0); return ${doc}.execCommand("insertText", false, ${JSON.stringify(s)}); })()`);
  await ev(`${mine}.rename("/own.tex", "/moved.tex").then(() => true)`);
  await typeTex("% mine\n");
  ok("TT-tex-moved", await keptIs(ownTex, 2), "a document moved before the first edit keeps both versions under its original identity", [ownTex, await kept()]);

  // A different account has been in here since the page opened.
  const keys = ["sagebrush-myfiles-bound", "sagebrush-signed-in-count"];
  const was = await ev(`${JSON.stringify(keys)}.map((k) => localStorage.getItem(k))`);
  try {
    await ev(`(localStorage.setItem("sagebrush-myfiles-bound", "a"), localStorage.setItem("sagebrush-signed-in-count", "999 b"), true)`);
    const n = await kept();
    const typed = await typeTex("% not mine\n"); await sleep(1600);
    ok("TT-tex-owner", typed && JSON.stringify(await kept()) === JSON.stringify(n), "typing after an account change adds no versions", [typed, n, await kept()]);
  } finally {
    await ev(`(${JSON.stringify(keys)}.forEach((k, i) => { const v = ${JSON.stringify(was)}[i]; if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }), true)`);
  }

  ok("TT-quiet", !exceptions.length, "nothing thrown in the page", exceptions);
  void existsSync; void chats; void newChat;
});
