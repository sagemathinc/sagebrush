// ci: web-sync.10 order=57 chrome
// What a person types into a file of My files is never lost, nor its place taken, whatever another of their browsers does
// to that file meanwhile: the built Agents page (web/dist, next UI) in two Chromes of one account, real keys, against the
// real /api/cloud/v1 (my-files-rig.mjs):
//   1. Markdown open in both: a person typing without a pause while the other browser changes other lines, twice: every
//      word is in the file, on both, the other's lines too, with no copy made; the caret stayed where they typed;
//   2. not typing, the caret in the text: the other browser's change is shown and the caret stays: the next word goes there;
//   3. code open: the same, and the selection stays on its words;
//   4. the same line changed on both: it asks, what was typed (and typed on) stays in the box, the file as it is there; also
//      after a reload before an answer; and Keep mine writes all of it;
//   5. the file deleted on the other browser while it's typed in: the same, and Save as new writes every word;
//   6. a reload the moment after a word was typed: the word is there, and saved, with no question;
//      typed on while the sync keeps both versions of a file: it asks, and every word is in the box;
//      an open notebook says its new name, and opens there with one press;
//   7. changed on both while one was offline: in other lines, one file has both changes, on both; in the same line, both
//      are kept, the copy named in a message; the tree's line says how many files are in this browser only, after Not now too.
//   8. a browser that lost its files (its storage cleared) says so, and has them back from Cloud once the person has chosen.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-typing.mjs
import { offline } from "../../workspace/cloud-devices.mjs";
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r = await rig({ account: "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1a957", built: true });
const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);
const names = (P) => P.ev(`${W}.list("/").then((l) => l.map((e) => (e.path ?? e.name).replace(/^\\//, "")))`);
const keys = async (P, text) => { for (const c of text) { await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, key: c, unmodifiedText: c }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: c }); } };
const end = async (P) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35 }); };
const has = (P, p, text, ms = 20000) => P.until(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content) === ${J(text)}, () => false)`, ms).then(() => true, () => false);
const synced = (P) => P.until(`/^saved/.test((${PLACE}).line)`, 30000);
const VIS = `(e) => e.checkVisibility()`;
const said = (P) => P.ev(`[...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).map((x) => x.textContent).join(" | ")`);
const toast = (P) => P.ev(`(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? t.textContent : ""; })()`);
const FOCUS = `(() => { const e = document.activeElement; return !!e && !!e.closest("#artifacts") && (e.tagName === "TEXTAREA" || e.isContentEditable); })()`;
const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.dataset.place === "browser" && x.querySelector(".ft-name")?.textContent === ${J(name)})`;
const openFile = async (P, name) => {
  await P.until(`!!${row(name)}`, 20000);
  await P.ev(`(${row(name)}.click(), true)`);
  await P.until(`[...document.querySelectorAll("#artifacts .file-path")].filter(${VIS}).some((x) => x.textContent.startsWith(${J(name)})) && [...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).some((x) => x.textContent === "Saved")`, 20000);
  // (a Markdown file is shown first, and written in once Edit is pressed)
  await P.ev(`([...document.querySelectorAll("#artifacts .file-path .mode-toggle")].filter(${VIS}).find((x) => /Edit$/.test(x.textContent))?.click(), true)`);
};
const clickAt = async (P, find) => {
  await P.until(`!!(${find})`, 10000).catch(() => {});
  const at = await P.ev(`(() => { const e = ${find}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; })()`);
  if (!at) throw new Error("nothing to click: " + find);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
};
const BAR = `[...document.querySelectorAll("#artifacts .pane-bar")].find((x) => !x.hidden && x.checkVisibility())`;
const bar = (P) => P.ev(`${BAR}?.textContent ?? ""`);
// (a question that has just come up isn't answered by a click meant for something else: a moment first)
const answer = async (P, label) => { await sleep(800); await P.ev(`([...(${BAR})?.querySelectorAll("button") ?? []].find((x) => x.textContent.startsWith(${J(label)}))?.click(), true)`); await P.until(`!${BAR} && [...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).some((x) => x.textContent === "Saved")`, 10000).catch(() => {}); };
const reload = async (P, go) => { const n = P.loads; await go(); for (let i = 0; i < 200 && P.loads === n; i++) await sleep(100); await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000); };
const SHOWN = `[...document.querySelectorAll("#artifacts .file-body")].filter(${VIS}).map((x) => x.textContent).join(" ")`;
const block = (text) => `[...document.querySelectorAll("#artifacts .me *, #artifacts .mb-block")].filter(${VIS}).find((x) => x.textContent.trim() === ${J(text)})`;
try {
  const a = await r.tab(0), b = await r.tab(1);
  await synced(a);
  // (the browser's own question before a page goes: answered with staying)
  const asked = [];
  r.devices[0].handlers.add((m) => {
    if (m.sessionId !== a.sessionId || m.method !== "Page.javascriptDialogOpening") return;
    asked.push(m.params.type);
    void a.send("Page.handleJavaScriptDialog", { accept: false });
  });

  // ---- 1. typing without a pause while the other browser changes other lines
  await put(a, "/draft.md", "# Draft\n\nfirst\n\nsecond\n");
  await synced(a);
  await has(b, "/draft.md", "# Draft\n\nfirst\n\nsecond\n");
  await openFile(a, "draft.md");
  await clickAt(a, block("second"));
  await a.until(FOCUS, 5000);
  await end(a);
  let words = "", away = 0;
  for (let i = 0; i < 60; i++) {
    const w = ` w${i}`;
    words += w;
    await keys(a, w);
    await sleep(90);
    if (i === 12) await put(b, "/draft.md", "# Draft\n\nfirst, from b\n\nsecond\n");
    if (i === 36) await b.ev(`${W}.read("/draft.md").then((r) => ${W}.putFile("/draft.md", new TextEncoder().encode(new TextDecoder().decode(r.content).replace("# Draft", "# Draft of b")))).then(() => true)`);
    if (!(await a.ev(FOCUS))) away++;
  }
  const whole = `# Draft of b\n\nfirst, from b\n\nsecond${words}\n`;
  const both = [await has(a, "/draft.md", whole), await has(b, "/draft.md", whole)];
  await a.until(`[...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).some((x) => x.textContent === "Saved")`, 5000).catch(() => {});
  ok(both[0] && both[1] && away === 0 && (await said(a)) === "Saved" && !(await names(a)).some((n) => /draft.+\.md/.test(n)), "typing without a pause while the other browser changes other lines: every word in the file on both, the other's lines too, no copy, the caret never gone", { both, away, said: await said(a), names: await names(a), a: await get(a, "/draft.md"), b: await get(b, "/draft.md") });

  // ---- 2. the caret in the text, nothing typed: the other's change is shown, the caret stays
  await put(b, "/draft.md", whole.replace("# Draft of b", "# Draft of b\n\nA new paragraph above."));
  await a.until(`[...document.querySelectorAll("#artifacts .file-body")].some((x) => x.textContent.includes("A new paragraph above."))`, 20000);
  await sleep(300);
  const stayed = await a.ev(FOCUS);
  await keys(a, " next");
  const next = whole.replace("# Draft of b", "# Draft of b\n\nA new paragraph above.").replace(words, words + " next");
  ok(stayed && (await has(a, "/draft.md", next)), "the caret in the text, the other browser's change shown: it stays, the next word goes there", { stayed, text: await get(a, "/draft.md") });

  // ---- 3. code
  await put(a, "/run.py", "x = 1\ny = 2\nz = 3\n");
  await synced(a);
  await has(b, "/run.py", "x = 1\ny = 2\nz = 3\n");
  await openFile(a, "run.py");
  await a.ev(`(() => { const t = [...document.querySelectorAll("#artifacts .mode-toggle:not(.place-more)")].find((x) => !x.hidden && x.checkVisibility()); if (t && t.textContent !== "View") t.click(); return true; })()`);
  const TA = `[...document.querySelectorAll("#artifacts textarea.code-edit")].find(${VIS})`;
  await a.until(`!!${TA}`, 5000);
  await a.ev(`(() => { const t = ${TA}; t.focus(); t.setSelectionRange(12, 17); return true; })()`);
  await put(b, "/run.py", "# from b\nx = 1\ny = 2\nz = 3\n");
  await a.until(`${TA}.value.startsWith("# from b")`, 20000);
  const sel = await a.ev(`(() => { const t = ${TA}; return [document.activeElement === t, t.value.slice(t.selectionStart, t.selectionEnd)]; })()`);
  await keys(a, "w = 4");
  ok(J(sel) === J([true, "z = 3"]) && (await has(b, "/run.py", "# from b\nx = 1\ny = 2\nw = 4\n")), "code: the other browser's change is shown, the selection stays on its words, and what is typed goes there", { sel, text: await get(a, "/run.py") });

  // ---- 4. the same line changed on both
  await sleep(500);
  await a.ev(`(() => { const t = ${TA}; t.focus(); t.setSelectionRange(14, 14); return true; })()`); // (after "x = 1")
  await keys(a, "0");
  await a.ev(`${W}.putFile("/run.py", new TextEncoder().encode("# from b\\nx = 99\\ny = 2\\nw = 4\\n")).then(() => true)`);
  await a.until(`!!${BAR}`, 8000).catch(() => {});
  const told = [await said(a), await bar(a)], theirRun = "# from b\nx = 99\ny = 2\nw = 4\n", myRun = "# from b\nx = 105\ny = 2\nw = 4\n";
  await keys(a, "5");
  await sleep(1500);
  const box4 = await a.ev(`${TA}.value`);
  ok(told[0] === "Not saved" && /^run\.py changed elsewhere since you opened it; your text here isn't saved there/.test(told[1]) && box4 === myRun && (await has(b, "/run.py", theirRun)) && (await get(a, "/run.py")) === theirRun && !(await names(a)).some((n) => /copy/.test(n)),
    "the same line changed elsewhere: it asks, what was typed and typed on is in the box, the file as it is there, on both", { told, box4, names: await names(b), run: await get(b, "/run.py") });
  await reload(a, () => a.send("Page.reload"));
  await a.until(`${TA}?.value === ${J(myRun)}`, 20000).catch(() => {});
  if (!(await a.ev(`!!${TA}`))) { await openFile(a, "run.py").catch(() => {}); await a.until(`${TA}?.value === ${J(myRun)}`, 10000).catch(() => {}); }
  await a.until(`!!${BAR}`, 10000).catch(() => {});
  const again = { box: await a.ev(`${TA}?.value ?? null`), bar: await bar(a), file: await get(a, "/run.py"), asked: [...asked] };
  ok(again.box === myRun && /changed elsewhere/.test(again.bar) && again.file === theirRun, "…the page loaded again before an answer: every word is there, and it asks again", again);
  await answer(a, "Keep mine");
  ok((await has(b, "/run.py", myRun)) && (await get(a, "/run.py")) === myRun && !(await names(a)).some((n) => /copy/.test(n)), "…Keep mine: the file has all that was typed, on both", { run: await get(b, "/run.py"), said: await said(a), bar: await bar(a) });

  // ---- 5. deleted on the other browser while it's typed in
  await openFile(a, "draft.md");
  await clickAt(a, block("first, from b"));
  await a.until(FOCUS, 5000);
  await end(a);
  await b.ev(`${W}.remove("/draft.md").then(() => true)`);
  let more = "";
  for (let i = 0; i < 40; i++) { more += ` v${i}`; await keys(a, ` v${i}`); await sleep(80); }
  const kept = next.replace("first, from b", "first, from b" + more);
  await a.until(`!!${BAR}`, 10000).catch(() => {});
  const gone5 = { bar: await bar(a), said: await said(a), file: await get(a, "/draft.md"), last: (await a.ev(SHOWN)).includes("first, from b" + more) };
  ok(/^draft\.md was deleted or moved; your text here isn't saved/.test(gone5.bar) && gone5.file === null && gone5.last, "deleted on the other browser while it's typed in: it says so, and every word is in the box", gone5);
  await answer(a, "Save as new");
  ok((await has(a, "/draft.md", kept)) && (await has(b, "/draft.md", kept)), "…Save as new: every word is in the file again, on both", { said: await said(a), names: await names(a), text: await get(a, "/draft.md") });

  // ---- 5b. its folder given another name on the other browser, the file open here and saved: it says so, and is read only from
  //          then on (no key is taken and then lost); no other file with its text is written to
  await put(a, "/old/list.md", "same\n\nlast\n");
  await put(a, "/lab/list.md", "same\n\nlast\n");
  await a.until(`/^saved/.test((${PLACE})?.line ?? "")`, 40000);
  await has(b, "/lab/list.md", "same\n\nlast\n");
  await a.until(`!!${row("lab")}`, 20000);
  await a.ev(`(${row("lab")}.click(), true)`);
  await openFile(a, "list.md");
  await clickAt(a, block("last"));
  await a.until(FOCUS, 5000);
  await end(a);
  await b.ev(`${W}.rename("/lab", "/lab 2026").then(() => true)`);
  await a.until(`${W}.stat("/lab/list.md").then((e) => !e, () => true)`, 30000);
  await a.until(`[...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).some((x) => x.textContent === "(deleted or moved)")`, 10000).catch(() => {});
  const canType = await a.ev(FOCUS), seen5 = await a.ev(SHOWN);
  await keys(a, " and more");
  await sleep(1500);
  ok(!canType && /same\s*last\s*$/.test(seen5) && (await a.ev(SHOWN)) === seen5 && (await said(a)) === "(deleted or moved)" && (await get(a, "/old/list.md")) === "same\n\nlast\n" && (await get(a, "/lab 2026/list.md")) === "same\n\nlast\n" && (await get(a, "/lab/list.md")) === null && !(await names(a)).some((n) => /copy/.test(n)), "its folder renamed on the other browser: it says so and takes no typing, its text still to be read, and no other file with its text is written to", { canType, seen5, said: await said(a), all: await a.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path))`) });

  // (the folder it was in: nothing is in it any more. What went to Trash there comes back where it was)
  const folders = (P) => P.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind === "folder").map((e) => e.path).sort())`);
  await a.ev(`${W}.mkdir("/empty").then(() => true)`);
  await put(b, "/deep/er/one.txt", "1\n");
  await a.until(`${W}.stat("/deep/er/one.txt").then((e) => !!e, () => false)`, 30000);
  await b.ev(`${W}.remove("/deep").then(() => true)`);
  await a.until(`${W}.stat("/deep").then((e) => !e, () => true)`, 30000).catch(() => {});
  const left = await folders(a);
  const back = await a.ev(`${W}.list("/Trash").then((l) => ${W}.restore(l.find((e) => e.trashed?.from === "/deep/er/one.txt").path)).then((e) => e.path, (e) => String(e))`);
  ok(J(left) === J(["/empty", "/lab 2026", "/old"]) && back === "/deep/er/one.txt", "a folder renamed or deleted on the other browser isn't left here with nothing in it (an empty one made here stays), and a file of it comes back from Trash", { left, back });
  await a.ev(`${W}.remove("/deep").then(() => ${W}.remove("/empty")).then(() => true)`);
  await b.until(`${W}.stat("/deep").then((e) => !e, () => true)`, 30000).catch(() => {});

  // ---- 6. a reload the moment after a word was typed
  await put(a, "/quick.md", "quick\n");
  await synced(a);
  await openFile(a, "quick.md");
  await clickAt(a, block("quick"));
  await a.until(FOCUS, 5000);
  await end(a);
  await keys(a, " and gone");
  await sleep(50);
  const before = asked.length;
  await reload(a, () => a.send("Page.reload"));
  ok(asked.length === before && (await has(a, "/quick.md", "quick and gone\n")) && (await has(b, "/quick.md", "quick and gone\n")), "a reload the moment after a word was typed: the word is in the file, on both, and nothing was asked", { asked, text: await get(a, "/quick.md") });

  // ---- 6b. the same line changed on both, faster than either is synced: the sync keeps both; what is open here goes on
  //           under its new name
  await put(a, "/twice.md", "one\n\ntwo\n");
  await a.ev(`${W}.create("/calc.ipynb", { content: { mode: "python", cells: [{ code: "a = 1" }, { code: "b = 2" }] } }).then(() => true)`);
  await a.until(`/^saved/.test((${PLACE})?.line ?? "")`, 40000);
  await has(b, "/twice.md", "one\n\ntwo\n");
  await b.until(`${W}.stat("/calc.ipynb").then((e) => !!e)`, 20000);
  await openFile(a, "twice.md");
  await clickAt(a, block("two"));
  await a.until(FOCUS, 5000);
  await end(a);
  await offline(a, true);
  await keys(a, " of a");
  await has(a, "/twice.md", "one\n\ntwo of a\n");
  await put(b, "/twice.md", "one\n\ntwo of b\n");
  await sleep(1500); // (counted, so its line is of this change)
  await synced(b);
  await offline(a, false);
  let on = " of a";
  for (let i = 0; i < 60; i++) { on += ` ${i}`; await keys(a, ` ${i}`); await sleep(100); }
  await sleep(1500);
  const twice = (await names(a)).filter((n) => /^twice/.test(n)).sort(), other = twice.find((n) => /conflict/.test(n));
  await a.until(`!!${BAR}`, 10000).catch(() => {});
  const box6 = await a.ev(SHOWN), bar6 = await bar(a);
  ok(twice.length === 2 && !!other && box6.includes("two" + on) && /^twice\.md (changed elsewhere|was deleted or moved)/.test(bar6) && (await get(a, "/" + other)).startsWith("one\n\ntwo of a") && (await get(a, "/twice.md")) === "one\n\ntwo of b\n", "typed on while the sync keeps both versions: both are there, every word typed since is in the box, and it asks", { twice, bar: bar6, box: box6, copy: other && (await get(a, "/" + other)), now: await get(a, "/twice.md") });
  // (seen as the sync had just given it its new name, nothing was at the old one yet: Save as new finds the other's there, and asks)
  if (/deleted or moved/.test(bar6)) {
    await a.ev(`([...(${BAR})?.querySelectorAll("button") ?? []].find((x) => x.textContent === "Save as new")?.click(), true)`);
    await a.until(`/changed elsewhere/.test(${BAR}?.textContent ?? "")`, 10000).catch(() => {});
  }
  await answer(a, "Keep mine");
  ok((await has(b, "/twice.md", `one\n\ntwo${on}\n`)) && (await get(b, "/" + other)).startsWith("one\n\ntwo of a"), "…Keep mine: the file has every word, on both", { now: await get(b, "/twice.md"), names: await names(b) });

  await a.ev(`(${row("calc.ipynb")}.click(), true)`);
  const CELLS = `[...document.querySelectorAll("#artifacts .nb-root textarea, #artifacts textarea")].filter(${VIS})`;
  await a.until(`${CELLS}.map((t) => t.value).join() === "a = 1,b = 2"`, 20000);
  // (open a while, its bar at rest: what opening it says of itself isn't a change)
  await sleep(1500);
  // (the notebook put under another name, as the sync does with both of two versions of one)
  await a.ev(`${W}.rename("/calc.ipynb", "/calc (conflict, elsewhere).ipynb").then(() => true)`);
  await a.until(`/is now calc \\(conflict, elsewhere\\)\\.ipynb\\. Open it to go on\\./.test(${BAR}?.textContent ?? "")`, 10000).catch(() => {});
  const nbBar = await bar(a);
  await a.ev(`([...(${BAR})?.querySelectorAll("button") ?? []].find((x) => x.textContent === "Open it")?.click(), true)`);
  await a.until(`[...document.querySelectorAll("#artifacts .place-head")].filter(${VIS}).some((x) => x.textContent.startsWith("calc (conflict, elsewhere).ipynb")) && ${CELLS}.length === 2 && !document.querySelector("#artifacts .nb-opening")`, 20000).catch(() => {});
  await clickAt(a, `${CELLS}[0]`);
  await end(a);
  await keys(a, "0");
  const went = await a.until(`${W}.read("/calc (conflict, elsewhere).ipynb").then((r) => r.content.cells[0].code === "a = 10")`, 10000).then(() => true, () => false);
  ok(/is now calc/.test(nbBar) && went, "an open notebook the sync put under another name says so, and is opened there with one press", { bar: nbBar, went });

  // ---- 6c. a LaTeX file: typed in while the other browser changes it, it asks; the page reloaded before an answer: the
  //          text is there again, and it asks again. The other's isn't written over
  const TEXDOC = "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n", theirs = TEXDOC.replace("Hello.", "Hello.\nFrom b.");
  await put(a, "/paper.tex", TEXDOC);
  await a.until(`/^saved/.test((${PLACE})?.line ?? "")`, 40000);
  ok(await has(b, "/paper.tex", TEXDOC), "a LaTeX file made here is on the other browser");
  const FRAME = `[...document.querySelectorAll("#artifacts iframe")].filter(${VIS}).pop()?.contentDocument`, SRC = `${FRAME}?.querySelector(".tex-src")`, ASKS = `(() => { const x = ${FRAME}?.querySelector(".tex-conflict"); return !!x && !x.hidden; })()`;
  // (it opens as the document alone: its source shown beside it)
  const shownTex = async () => { await a.until(`/documentclass/.test(${SRC}?.value ?? "") && !!${FRAME}.querySelector(".tex-page[data-view]")`, 40000); await a.until(`(() => { if (${SRC}.getClientRects().length) return true; ${FRAME}.querySelector('.tex-view [data-view="both"]').click(); return false; })()`, 10000); };
  const openTex = async () => { await a.until(`!!${row("paper.tex")}`, 20000); await a.ev(`(${row("paper.tex")}.click(), true)`); await shownTex(); };
  await openTex();
  await put(b, "/paper.tex", theirs);
  await a.ev(`(() => { const t = ${SRC}; t.focus(); const k = t.value.indexOf("Hello.") + 6; t.setSelectionRange(k, k); return true; })()`);
  for (let i = 0; i < 200 && !(await a.ev(ASKS)); i++) { await a.ev(`${FRAME}.execCommand("insertText", false, " x")`); await sleep(60); }
  const mine = await a.ev(`${SRC}.value`), asks1 = await a.ev(ASKS);
  await reload(a, () => a.send("Page.reload"));
  await a.until(`!!${SRC}`, 15000).catch(() => {});
  if (!(await a.ev(`!!${SRC}`))) await openTex();
  await a.until(`${SRC}?.value === ${J(mine)}`, 20000).catch(() => {});
  ok(asks1 && / x x/.test(mine) && (await a.ev(`${SRC}.value`)) === mine && (await a.ev(ASKS)) && (await get(a, "/paper.tex")) === theirs, "a LaTeX file typed in while it changed on the other browser, and the page reloaded before the person chose: the text is there, it asks again, and the other's isn't written over", { asks1, mine, now: await a.ev(`${SRC}?.value ?? null`), file: await get(a, "/paper.tex") });
  await a.ev(`(${FRAME}.querySelector(".tex-conflict button").click(), true)`);
  await a.until(`!${ASKS}`, 15000).catch(() => {});
  ok((await a.ev(`${SRC}.value`)) === theirs && (await has(b, "/paper (mine).tex", mine)), "…Use theirs: the person's text is a copy beside it, on both browsers", { now: await a.ev(`${SRC}.value`), names: await names(a) });

  // ---- 7. changed on both while one was offline; the files in this browser only
  await a.until(`/^saved/.test((${PLACE})?.line ?? "")`, 40000);
  await put(a, "/list.txt", "one\n");
  await put(a, "/apart.txt", "one\ntwo\nthree\n");
  await synced(a);
  await has(b, "/list.txt", "one\n");
  await has(b, "/apart.txt", "one\ntwo\nthree\n");
  await offline(a, true);
  await put(a, "/list.txt", "one, a\n");
  await put(b, "/list.txt", "one, b\n");
  await put(a, "/apart.txt", "one, a\ntwo\nthree\n");
  await put(b, "/apart.txt", "one\ntwo\nthree, b\n");
  await sleep(1500);
  await synced(b);
  await offline(a, false);
  await a.until(`/Both versions are kept: the one from here is now list \\(conflict/.test(document.querySelector("#toast")?.textContent ?? "")`, 30000).catch(() => {});
  ok(/^A file was changed here and on another device\. Both versions are kept: the one from here is now list \(conflict, .+\)\.txt\.$/.test(await toast(a)), "changed on both while one was offline: the copy is named in a message", { toast: await toast(a), names: await names(a) });
  const one = "one, a\ntwo\nthree, b\n";
  ok((await has(b, "/apart.txt", one)) && (await has(a, "/apart.txt", one)) && !(await names(b)).some((n) => /^apart .+/.test(n)), "…in other lines: one file has both changes, on both browsers, with no copy", { a: await get(a, "/apart.txt"), b: await get(b, "/apart.txt"), names: await names(b) });
  await a.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
  await put(a, "/before.txt", "not in Cloud");
  await a.until(`!!document.querySelector("#side-files-body .ft-notice") && / only in this browser/.test((${PLACE}).line)`, 10000).catch(() => {});
  const l1 = (await a.ev(PLACE)).line;
  await a.ev(`([...document.querySelectorAll("#side-files-body .ft-notice button")].find((x) => x.textContent === "Not now").click(), true)`);
  await sleep(300);
  const l2 = (await a.ev(PLACE)).line;
  ok(/ · 1 file only in this browser/.test(l1) && / · 1 file only in this browser/.test(l2), "a file in this browser only: the line says so, after Not now too", [l1, l2]);

  // ---- 8. the second browser's files lost: said, and back from Cloud once the person has chosen
  const had = (await names(a)).filter((n) => n !== "before.txt").sort();
  r.devices[1].handlers.add((m) => { if (m.sessionId === b.sessionId && m.method === "Page.javascriptDialogOpening") void b.send("Page.handleJavaScriptDialog", { accept: true }); });
  await b.send("Page.navigate", { url: "about:blank" });
  await b.send("Storage.clearDataForOrigin", { origin: r.origins[1].origin, storageTypes: "indexeddb" });
  await reload(b, () => b.send("Page.navigate", { url: r.origins[1].origin + "/agents/?ui=next&chat&speed=20" }));
  const LOSS = `document.querySelector("#sagebrush-loss-notice")`;
  await b.until(`!!${LOSS}`, 10000).catch(() => {});
  const loss = await b.ev(`${LOSS}?.textContent ?? ""`);
  await reload(b, () => b.ev(`(${LOSS}.querySelector('[data-sbb="loss-new"]').click(), true)`));
  for (let i = 0; i < 200 && J((await names(b)).sort()) !== J(had); i++) await sleep(100);
  await sleep(1500);
  ok(/What was in Cloud is safe there/.test(loss) && J((await names(b)).sort()) === J(had) && J((await names(a)).filter((n) => n !== "before.txt").sort()) === J(had) && !(await b.ev(`!!${LOSS}`)), "a browser whose files were lost says so; once the person has chosen, they are back from Cloud, and none is gone on the other", { loss, had, b: await names(b), a: await names(a), line: (await b.ev(PLACE))?.line });
  const errors = [...a.errors, ...b.errors].filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally { await r.close(); }
done();
