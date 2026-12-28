// ci: web-artifacts.1 order=26 runner=bun chrome
// Nothing on the Agents page (the next UI) moves by itself: in one person's session with a host, every part that's shown
// has its box compared frame by frame (still-kit.mjs), and only what a row names may move, such as what's below an
// output that grows. The page loading, a chat answering, a notebook running, files arriving, a host going away and
// coming back, dictation, a window opening.
//   node scripts/build-cli.mjs && SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-still.mjs
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostPage, sleep } from "./host-page-kit.mjs";
import { RECORDER } from "./still-kit.mjs";

process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build", "cli", "pyjs.cjs")]);
// (a microphone's service, as the browser would have one: `__hear(words)` is what it heard so far)
const EARS = `window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.__hear = (t) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: false })] }); } stop() { this.onend?.(); } abort() { this.stop(); } };`;
const nb = (cells) => JSON.stringify({ cells: cells.map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });

await hostPage("still", { ms: 5 }, async (K) => {
  const { ok, ev, until, send, go, home, origin } = K, W = join(home, "work");
  writeFileSync(join(W, "notes.txt"), "hello\n");
  writeFileSync(join(home, "stub.log"), ""); // (the stand-in agent's, there from the start)
  writeFileSync(join(W, "run.ipynb"), nb([["a", "x = 1\nprint(x)"], ["b", "import time\nfor i in range(30):\n    print(x, i)\n    time.sleep(0.03)"], ["c", "x + 1"], ["d", "x + 2"]]));
  for (const source of [RECORDER, EARS]) await send("Page.addScriptToEvaluateOnNewDocument", { source });

  /** What moved while `f` ran and 400 ms after, but what `may` names: a part by its name, or [name, "xw"]: only its
   *  place across and its width count; or by a function of the move. */
  const moved = async (f, may = []) => {
    await ev("window.__still?.take(), true").catch(() => {});
    await f(); await sleep(400);
    const { moves } = await ev("window.__still.take()");
    return moves.filter((m) => !may.some((x) => (typeof x === "function" ? x(m) : Array.isArray(x) ? x[0].test(m.what) && m.steps.every(([a, b]) => Math.abs(a[0] - b[0]) < 0.7 && Math.abs(a[2] - b[2]) < 0.7) : x.test(m.what)))).map((m) => `${m.what} [${m.from}] -> [${m.to}]`);
  };
  const still = async (id, msg, f, may) => { const m = await moved(f, may); ok(id, !m.length, msg, m.slice(0, 8)); };
  const click = (sel) => ev(`(${sel.startsWith("[") || sel.startsWith("document") ? sel : `document.querySelector(${JSON.stringify(sel)})`}.click(), true)`);
  const say = async (t) => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) await click("#editor .mb-block");
    await ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await send("Input.insertText", { text: t }); await sleep(150);
  };
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const quiet = async () => { await sleep(200); await until(`document.querySelector("#stop").hidden`, 20000); };
  const reload = async () => { await ev("location.reload()").catch(() => {}); await sleep(300); await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && ${ON}`, 20000); await sleep(500); };
  const ON = `!!document.querySelector("#threads .thost .conn.on")`;
  // (the chat's own content, and the section headings' empty ends as their buttons come)
  const LOG = /^(div\.(user|turn|msg|board-text)|p |button\.copy-msg|summary|details|div#log-tools|button#copychat)/, HEADS = /^button\.sec-h/;

  // ---- the recorder itself: a part a frame's callback puts in, whose ResizeObserver changes it before it's drawn, hasn't
  //      moved; one changed in the frame after has
  await go(`${origin}/agents/?speed=20&home`); await sleep(500);
  const put = (later) => moved(() => ev(`new Promise((r) => requestAnimationFrame(() => {
    const e = Object.assign(document.body.appendChild(document.createElement("div")), { textContent: "a part" });
    e.dataset.still = ""; e.style.cssText = "position:fixed;top:0;left:0;width:80px;height:20px";
    new ResizeObserver((_, o) => { o.disconnect(); const f = () => { e.style.height = "50px"; }; ${later ? "requestAnimationFrame(f)" : "f()"}; }).observe(e);
    setTimeout(() => { e.remove(); r(true); }, 300);
  }))`), [/^(?!div "a part")/]);
  const drawn = await put(false), seen = await put(true);
  ok("ST-kit", !drawn.length && seen.length === 1, "what is changed before it's drawn hasn't moved, what is changed after has", { drawn, seen });

  // ---- the page loading, before there is a host
  await still("ST-home", "Home: its buttons and words are in their place from the first frame", async () => { await go(`${origin}/agents/?speed=20&home`); }, [HEADS, /^div#threads|^(div|button)\.t/, /^button#who/]);

  let H = K.host("lab box");
  await go(`${origin}/agents/?speed=20&chat`);
  await still("ST-side", "a host comes: the search over the chats stays where it was", async () => { await K.pair(H); await until(ON); }, [HEADS, /^(?!button\.sb-cs-btn)/]);
  await until(`/Opus/.test(document.querySelector("#who").innerText)`);
  // (the files' places in one order, before a reload as after it)
  const places = () => ev(`[...document.querySelectorAll("#side-files-body .ft-place")].map((r) => r.dataset.place.split(":")[0]).join()`);
  await until(`document.querySelectorAll("#side-files-body .ft-place").length === 2`);
  ok("ST-places", (await places()) === "machine,browser", "its files come above this browser's, where they are after a reload", await places());

  // ---- a chat
  await say("slow hello");
  // (its host's folder gets its first file as the agent writes one: the Files rows under it are the content's own)
  await still("ST-send", "a chat's first message sent and answered: the box and its buttons, and the chat's place in the list, stay", async () => { await enter(); await sleep(500); await quiet(); }, [LOG, /^button#send-mode/, /^(div\.composer|div#editor|div#log) /, /^div#empty|^button "|^h1/, /^div\.ft-row/]);
  await still("ST-turn", "a turn begins and ends: nothing but its own words", async () => { await say("slow again"); await enter(); await sleep(500); await quiet(); }, [LOG, /^button#send-mode/]);
  await still("ST-box", "words typed, then a press elsewhere: the box is as high as while it was typed in", async () => { await say("left here"); await ev(`(document.activeElement.blur(), document.querySelector("#log").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })), true)`); }, [LOG]);
  await still("ST-log-bar", "a chat grows past the window: its scrollbar moves no message sideways", async () => { await say("\n" + "line\n\n".repeat(30)); await enter(); await quiet(); }, [[LOG], /^div\.(composer|composer-wrap)|^div#editor|^button#(send|attach-add|mic|md-format)|^div#log /]);
  await still("ST-reload", "reloaded in a host's chat: its header is as it will be, the terminal's button too", reload, [HEADS, LOG, /^button#who|^small/, /^div#log |^div\.composer|^div#editor|^(div|button)\.t|^div#(threads|empty)|^h1|^button "/, /^div\.ft-/]);

  // ---- dictation
  await click("#mic"); await click(`[...document.querySelectorAll("#mic-ask button")][0]`); await sleep(200);
  await still("ST-mic", "listening: neither the composer nor what's under the words heard moves as they grow", async () => { for (const t of ["hello there", "hello there friend how are you " + "and more ".repeat(12), "hello there friend how are you " + "and more ".repeat(40)]) { await ev(`(window.__hear(${JSON.stringify(t)}), true)`); await sleep(120); } }, [/^span#mic-status/]);
  ok("ST-mic-red", await ev(`getComputedStyle(document.querySelector("#mic")).backgroundColor === "rgb(179, 38, 30)"`), "…its microphone red");
  await still("ST-mic-off", "…and off again: only the words go", () => click(`[...document.querySelectorAll("#mic-status button")].find((b) => b.textContent === "Discard")`), [/mic-status/]);

  // ---- a window
  await still("ST-window", "Memory opens: its window stays where it opened as its notes come", async () => { await click("#threads .thost .thost-name"); await until(`!!document.querySelector("dialog.host-page-dlg[open]")`); await click(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent === "Memory…")`); await until(`!!document.querySelector("dialog.win[open]")`); await sleep(600); }, [/^(?!dialog)/]);
  await ev(`(document.querySelectorAll("dialog[open]").forEach((d) => d.close()), true)`);

  // ---- the files' tree, and a host going away and coming back
  const LOC = `machine:${H.transport.keys.id}`, row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  await until(`!!${row("work")}`); await click(row("work")); await until(`!!${row("notes.txt")}`); await sleep(400);
  await still("ST-files", "files arrive and the tree gets its scrollbar: no row gets narrower", async () => { for (let i = 0; i < 9; i++) writeFileSync(join(W, `new${i}.txt`), "x"); await until(`!!${row("new8.txt")}`, 15000); }, [[/^div\.ft-row|^button\.ft-act/]]);

  // ---- a notebook
  const cell = (i) => `document.querySelectorAll("#artifacts .nb-root .cell")[${i}]`, idle = `!document.querySelector("#artifacts .cell.running, #artifacts .cell.queued")`;
  // (recorded from the press on. The chat makes room for the pane, and what's in the pane may move in the frame in
  //  which the chat's own width changes; in every other frame nothing of the notebook does)
  await ev("window.__still?.take(), true");
  await click(row("run.ipynb"));
  await until(`!!${cell(3)}?.querySelector(".runb")`); await sleep(1600);
  // (a frame in which the chat only goes down or gets lower, as when a line comes over the page, isn't one)
  const alone = async () => {
    const all = (await ev("window.__still.take()")).moves, wide = new Set(all.filter((m) => /^main/.test(m.what)).flatMap((m) => m.at.filter((_, i) => m.steps[i][0][2] !== m.steps[i][1][2])));
    return all.filter((m) => ![LOG, /^span\.hnb-saved/, /^(main|div\.composer|div#editor|div#log|div\.top)/].some((x) => x.test(m.what)) && m.at.some((t) => !wide.has(t))).map((m) => `${m.what} ${JSON.stringify(m.steps)}`);
  };
  const opened = await alone();
  ok("ST-nb-open", !opened.length, "a notebook opens: its cells are as high, and its bar as it is, from the first", opened.slice(0, 8));
  // (the row above sees it: a line over the page, coming late, pushes the notebook down and leaves the chat as wide)
  await ev(`(() => { const l = document.createElement("div"); l.id = "test-line"; l.textContent = "Connecting…"; l.style.cssText = "flex:none;height:37px"; document.querySelector("#ws-error").before(l); return true; })()`); await sleep(400);
  const pushed = await alone(); await ev(`(document.querySelector("#test-line").remove(), true)`); await sleep(300); await ev("window.__still.take(), true");
  ok("ST-nb-push", pushed.length > 0, "…and what a line that comes over it later pushes down is seen", pushed.slice(0, 4));
  await click(`${cell(0)}.querySelector(".runb")`); await until(`/^1/.test(${cell(0)}.querySelector(".out").innerText) && ${idle}`, 60000); await sleep(500);
  const run = async (id, msg, f) => { const m = await moved(f, [[/^(?!input|.*(hnb-|"Run all|"Stop|stale"$|"Auto))/], /^span\.hnb-(saved|link)/]); ok(id, !m.length, msg, m.slice(0, 8)); };
  await run("ST-nb-run", "a cell runs, says more and more, and ends: the bar and the kernel's state stay, and what's below only goes down", async () => { await click(`${cell(1)}.querySelector(".runb")`); await sleep(400); await until(idle, 30000); });
  await run("ST-nb-stale", "an edit, and Run all: the same", async () => { await ev(`(() => { const t = ${cell(0)}.querySelector("textarea"); t.focus(); t.setSelectionRange(5, 5); return true; })()`); await send("Input.insertText", { text: "2" }); await sleep(700); await click(`#artifacts [data-nb="runall"]`); await sleep(500); await until(idle, 30000); });

  const port = H.transport.loopbackPort;
  await still("ST-away", "the host goes away: every row and every cell stays where it is", async () => { H.stop(); await until(`!(${ON})`, 20000); await sleep(1500); }, [LOG, /^button#who|^small|^button\.ghost\.ht-open|^span\.hnb-(saved|link)|^div\.pane-body/]);
  // (a host away is said in the bar under the notebook, in one line or two)
  { const r = await ev(`(() => { const bar = [...document.querySelectorAll("#artifacts .pane-bar")].find((b) => b.getClientRects().length && b.querySelector("button")), b = bar?.querySelector("button"), t = bar?.querySelector("span"); if (!t) return null; const was = [...t.childNodes], at = () => b.getBoundingClientRect().top, h = () => bar.getBoundingClientRect().height, out = []; for (const w of ["One line.", "Words that take more than one line of this bar, however wide it is here. ".repeat(4)]) { t.textContent = w; out.push([at(), h()]); } t.replaceChildren(...was); return out; })()`);
    ok("ST-bar", !!r && r[1][1] > r[0][1] + 8 && Math.abs(r[1][0] - r[0][0]) < 0.1, "the bar's button stays where it is as its words take a second line", r); }
  await still("ST-back", "…and comes back: the same", async () => { H = K.host("lab box", { port }); await until(ON, 40000); await sleep(1500); }, [LOG, /^button#who|^small|^button\.ghost\.ht-open|^span\.hnb-(saved|link)|^div\.pane-body/]);
  // (three files in this browser too, under the host's)
  const BROWSER = `[...document.querySelectorAll("#side-files-body .ft-place")].find((r) => r.dataset.place === "browser")`, HERS = `[...document.querySelectorAll("#side-files-body .ft-row")].some((r) => r.dataset.place === "browser" && r.dataset.path === "/a3.txt")`;
  await ev(`(() => { const dt = new DataTransfer(); for (const n of ["a1.txt", "a2.txt", "a3.txt"]) dt.items.add(new File([n], n, { type: "text/plain" })); ${BROWSER}.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);
  await until(HERS); await sleep(500);
  const browserAt = await ev(`(() => { let y = ${BROWSER}.getBoundingClientRect().top; for (let p = ${BROWSER}.parentElement; p; p = p.parentElement) y += p.scrollTop; return y; })()`);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { let t0; const f = () => { t0 ??= document.querySelector("#side-files-body .ft-place") ? performance.now() : undefined; if (${HERS}) window.__listed = performance.now() - t0; else requestAnimationFrame(f); }; f(); })();` });
  // (the header's own button for the chat's files, in every frame)
  const arts = `(() => { const b = document.querySelector("#arts-top"); return b.getClientRects().length ? b.textContent : ""; })()`, had = await ev(arts);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const l = window.__arts = [], f = () => { if (document.querySelector("#first-note")) { const t = ${arts}; if (l.at(-1) !== t) l.push(t); } requestAnimationFrame(f); }; f(); })();` });
  await still("ST-reload-pane", "reloaded with the notebook beside the chat: the chat is as wide in every frame, the notebook's under its tab, and the files' rows stay as they're listed again", async () => { await reload(); await sleep(2000); },
    [/^(?!main|div\.composer |div#log |div\.pane-body|div\.ft-row)/, (m) => /ft-trashrow/.test(m.what) && m.from[1] > browserAt]);
  { const was = await ev("window.__arts"); ok("ST-reload-arts", /Artifacts \(\d+\)/.test(had) && was.length === 1 && was[0] === had, "…and the header's Artifacts button is there in every frame, with its count", { had, was }); }
  ok("ST-places-same", (await places()) === "machine,browser", "…as they are now", await places());
  const listed = await ev("window.__listed");
  ok("ST-listed", listed < 1200, "this browser's files listed as soon as the tree is there", listed);
  ok("ST-errors", !K.exceptions.length, "no error in the page", K.exceptions.slice(0, 2));
});
