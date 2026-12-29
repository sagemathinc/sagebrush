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
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage, sleep } from "./host-page-kit.mjs";
import { RECORDER } from "./still-kit.mjs";

process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build", "cli", "pyjs.cjs")]);
// (a microphone's service, as the browser would have one: `__hear(words)` is what it heard so far)
const EARS = `window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.__hear = (t) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: false })] }); } stop() { this.onend?.(); } abort() { this.stop(); } };`;
const nb = (cells) => JSON.stringify({ cells: cells.map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });

// (what the hosts answer, held back or changed: `at[verb]` is given the way to the host's own answer)
const at = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const go = () => call0.call(this, name, raw, ctx); return (await at[name]?.(go)) ?? go(); };
// (the header's words in a host's chat, and where the last of them are, in every frame)
const WHO = `(() => { const l = window.__who = [], f = () => { const w = document.querySelector("#who"), s = w?.querySelector("small"); if (/^on /.test(s?.textContent ?? "") && s.getClientRects().length) { const now = [w.innerText.replace(/\\s+/g, " "), Math.round(s.getBoundingClientRect().left), Math.round(w.getBoundingClientRect().width)]; if (String(l.at(-1)) !== String(now)) l.push(now); } requestAnimationFrame(f); }; f(); })();`;

await hostPage("still", { ms: 5 }, async (K) => {
  const { ok, ev, until, send, go, home, origin } = K, W = join(home, "work");
  writeFileSync(join(W, "notes.txt"), "hello\n");
  writeFileSync(join(home, "stub.log"), ""); // (the stand-in agent's, there from the start)
  writeFileSync(join(W, "run.ipynb"), nb([["a", "x = 1\nprint(x)"], ["b", "import time\nfor i in range(30):\n    print(x, i)\n    time.sleep(0.03)"], ["c", "x + 1"], ["d", "x + 2"]]));
  for (const source of [RECORDER, EARS, WHO]) await send("Page.addScriptToEvaluateOnNewDocument", { source });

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

  // (what a host says by itself of its models, or its programs, is held back too, till `tells`)
  let tells = false, said;
  const host = (name, o) => { const h = K.host(name, o), say = h.transport.notify; h.transport.notify = (m, ...a) => { if (m === "chat.models") said = a[0]; if (tells || !/^(chat\.models|accounts\.changed)$/.test(m)) return say(m, ...a); }; return h; };
  const whole = (r) => !!r.result?.claude.models[0].defaultEffort, FULL = /^Claude Code · Opus 5\.6 · medium on lab box$/;
  let H = host("lab box"), level;
  const bare = (r) => { const x = structuredClone(r); for (const m of x.result.claude.models) delete m.defaultEffort; return x; };
  // (asked first over the relay, it answers once the page has moved to the host's own port, and doesn't know the level yet)
  let ways = 0, asks = 0;
  { const held = new Promise((f) => (level = f)); at["chat.list"] = () => sleep(300); at.hello = () => void ways++;
    at["chat.models"] = async (go) => { if (!asks++) { for (let i = 0; i < 60 && ways < 2; i++) await sleep(50); await sleep(200); return bare(await go()); } await held; for (;;) { const r = await go(); if (whole(r)) return r; await sleep(50); } }; }
  await go(`${origin}/agents/?speed=20&chat`);
  await still("ST-side", "a host comes: the search over the chats stays where it was", async () => { await K.pair(H); await until(ON); }, [HEADS, /^(?!button\.sb-cs-btn)/]);
  await until(`/Opus/.test(document.querySelector("#who").innerText)`);
  await sleep(700); level(); tells = true;
  await until(`/Opus.*medium/.test(document.querySelector("#who").innerText)`, 5000).catch(() => {});
  await sleep(100); delete at.hello;
  { const l = await ev("window.__who"); ok("ST-who", ways > 1 && asks > 1 && l.length >= 2 && !/medium/.test(l.at(-2)[0]) && FULL.test(l.at(-1)[0]) && l.every((x) => x[1] === l[0][1] && x[2] === l[0][2]), "a host for the first time in this browser, its chats known before its model's thinking level: the level comes into its room, and nothing of the header moves", { l, ways, asks }); }
  // (what it says by itself, and right behind that an answer put together before it)
  delete at["chat.list"];
  { let was = 0;
    at["chat.models"] = async (go) => { delete at["chat.models"]; const r = await go(); H.transport.notify("chat.models", r.result); was++; return bare(r); };
    await ev("(window.__who.length = 0, true)"); H.transport.notify("accounts.changed", {});
    for (let i = 0; i < 60 && !was; i++) await sleep(50);
    await sleep(300);
    const l = await ev("window.__who"); ok("ST-who-late", was > 0 && l.length === 1 && FULL.test(l[0][0]), "an answer older than what the host has said since: the level stays", { was, l }); }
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
  { let go1; const held = new Promise((f) => (go1 = f)); at["chat.models"] = () => held; tells = false;
    await still("ST-reload", "reloaded in a host's chat: its header is as it will be, the terminal's button too", reload, [HEADS, LOG, /^button#who|^small/, /^div#log |^div\.composer|^div#editor|^(div|button)\.t|^div#(threads|empty)|^h1|^button "/, /^div\.ft-/]);
    const l = await ev("window.__who"); go1(); delete at["chat.models"]; tells = true;
    ok("ST-who-again", l.length >= 1 && l.every((x) => FULL.test(x[0]) && x[1] === l[0][1]), "…with its model and level from the first, before the host says them again", l); }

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
  // (the host's name in the list begins where it did; "offline" stands after it for the count, as wide as it is)
  const NAME = (m) => /^button\.thost-name/.test(m.what) && m.steps.every(([a, b]) => a[0] === b[0] && a[1] === b[1] && a[3] === b[3]);
  await still("ST-away", "the host goes away: every row and every cell stays where it is", async () => { H.stop(); await until(`!(${ON})`, 20000); await sleep(1500); }, [LOG, NAME, /^button#who|^small|^button\.ghost\.ht-open|^span\.hnb-(saved|link)|^div\.pane-body/]);
  // (why is said over the chat's end: the end can be read clear of it, in one line or, in a narrow chat, more)
  { const at = `(() => { const l = document.querySelector("#log"), p = document.querySelector("#host-off").getBoundingClientRect(), t = [...l.querySelectorAll(".turn")].at(-1).getBoundingClientRect(), c = document.querySelector(".composer-wrap").getBoundingClientRect(); return { high: p.height, under: t.bottom - p.top, box: c.top - p.bottom, end: l.scrollHeight - l.scrollTop - l.clientHeight }; })()`;
    const good = (r) => r.high > 16 && r.under <= 0.5 && Math.abs(r.box) < 1 && r.end < 1.1, wide = await ev(at);
    await ev(`(document.querySelector("main").style.maxWidth = "200px", true)`); await sleep(500); const slim = await ev(at);
    await ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(300);
    const b = await ev(`(() => { const b = document.querySelector("#to-end"), r = b.getBoundingClientRect(); return b.hidden ? null : r.bottom - document.querySelector("#host-off").getBoundingClientRect().top; })()`);
    await ev(`(document.querySelector("#log").scrollTop = 1e6, document.querySelector("main").style.maxWidth = "", true)`); await sleep(500); const back = await ev(at);
    ok("ST-away-end", good(wide) && good(slim) && slim.high > wide.high + 8 && b !== null && b <= 0 && good(back), "…and why it's away covers no word at the chat's end, nor the button back to it", { wide, slim, b, back }); }
  // (a host away is said in the bar under the notebook, in one line or two)
  // (drawn once the page knows it: a moment later on a busy computer)
  await until(`[...document.querySelectorAll("#artifacts .pane-bar")].some((b) => b.getClientRects().length && b.querySelector("button") && b.querySelector("span"))`, 20000).catch(() => {});
  { const r = await ev(`(() => { const bar = [...document.querySelectorAll("#artifacts .pane-bar")].find((b) => b.getClientRects().length && b.querySelector("button")), b = bar?.querySelector("button"), t = bar?.querySelector("span"); if (!t) return null; const was = [...t.childNodes], at = () => b.getBoundingClientRect().top, h = () => bar.getBoundingClientRect().height, out = []; for (const w of ["One line.", "Words that take more than one line of this bar, however wide it is here. ".repeat(4)]) { t.textContent = w; out.push([at(), h()]); } t.replaceChildren(...was); return out; })()`);
    ok("ST-bar", !!r && r[1][1] > r[0][1] + 8 && Math.abs(r[1][0] - r[0][0]) < 0.1, "the bar's button stays where it is as its words take a second line", r); }
  await still("ST-back", "…and comes back: the same", async () => { H = host("lab box", { port }); await until(ON, 40000); await sleep(1500); }, [LOG, NAME, /^button#who|^small|^button\.ghost\.ht-open|^span\.hnb-(saved|link)|^div\.pane-body/]);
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

  // ---- a host that never says the level
  tells = false; said = undefined; at["chat.models"] = (go) => { void go(); return new Promise(() => {}); };
  const old = host("old box"), WHO_OLD = `/on old box$/.test(document.querySelector("#who").innerText)`;
  await K.pair(old); await until(`/Opus/.test(document.querySelector("#who").innerText) && ${WHO_OLD}`, 15000);
  // (its files come into the tree by themselves, above this browser's, which go down as they do)
  await until(`!!document.querySelector('#side-files-body .ft-row:not(.ft-place, .ft-note, .ft-status)[data-place="machine:${old.transport.keys.id}"]')`, 15000); await sleep(300);
  await still("ST-who-none", "a host that doesn't say the level: its model is there alone after a moment, and nothing else moves", async () => { await sleep(4500); }, [/^small/]);
  { const l = (await ev("window.__who")).filter((x) => /old box/.test(x[0])), xs = [...new Set(l.map((x) => x[1]))]; ok("ST-who-alone", /^Claude Code · Opus 5\.6 on old box$/.test(l.at(-1)[0]) && xs.length === 1 && l.every((x) => x[2] === l[0][2]), "…the header names the chat, so even the position of its hidden status stays the same", l); }
  // (and its chat's settings, open before it says anything of Codex: each row is there, and only what's in it comes)
  const DLG = `document.querySelector("dialog.host-chat-dlg[open]")`, rows = () => ev(`[...${DLG}.querySelectorAll("label.hcs-row, .row button")].map((x) => { const r = x.getBoundingClientRect(), s = x.querySelector("select"); return [s ? x.firstChild.textContent + ": " + s.selectedOptions[0].textContent : x.textContent, Math.round(r.top), Math.round(r.height)]; })`);
  await click("#who"); await until(`!!${DLG}`);
  const claude = await rows();
  await ev(`(() => { const s = ${DLG}.querySelector("select"); s.value = "codex"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  const unsaid = await rows(), wide = await ev("window.__who.at(-1)[2]");
  for (let i = 0; i < 400 && !(said?.codex.models.length && whole({ result: said })); i++) await sleep(50);
  tells = true; old.transport.notify("chat.models", said);
  await until(`[...${DLG}.querySelectorAll("option")].some((o) => /Stub Mini/.test(o.textContent))`, 5000).catch(() => {});
  const now = await rows(), words = (l) => l.map((x) => x[0]).slice(0, 3).join(), at3 = (l) => String(l.map((x) => x.slice(1)));
  ok("ST-settings", words(claude) === "Agent: Claude Code,Model: Opus 5.6,Thinking: …" && words(unsaid) === "Agent: Codex,Model: …,Thinking: …" && words(now) === "Agent: Codex,Model: Stub (default),Thinking: medium (default)" && at3(claude) === at3(unsaid) && at3(unsaid) === at3(now), "the settings opened before the host has said its models: each row is in its place from the start, and what it says by itself comes into them", { claude, unsaid, now });
  await sleep(100);
  { const l = await ev("window.__who.at(-1)"); ok("ST-who-later", /^Claude Code · Opus 5\.6 · medium on old box$/.test(l[0]) && l[2] === wide, "…and the level, said after all, into the header, which is as wide", { l, wide }); }
  await ev(`(${DLG}.close(), true)`);

  // ---- a level that isn't the one its room was kept for, and one that comes after a reload which knew only the model
  // (the terminal's button, in every frame its host's name is shown in)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const l = window.__term = [], f = () => { const b = document.querySelector(".ht-open"); if (/on third box$/.test(document.querySelector("#who")?.innerText ?? "") && b?.getClientRects().length) { const now = Math.round(b.getBoundingClientRect().left); if (l.at(-1) !== now) l.push(now); } requestAnimationFrame(f); }; f(); })();` });
  const third = host("third box"), words3 = `document.querySelector("#who").innerText.replace(/\\s+/g, " ")`;
  let full, tell, n3 = 0; tells = false;
  const levels = (r, level, codex) => { const x = structuredClone(r); for (const m of x.claude.models) if (level) m.defaultEffort = level; else delete m.defaultEffort; x.codex = { models: codex ?? [] }; return x; };
  // (all it says of its models is said by hand here; asked, it knows neither the level nor Codex's models)
  const asked3 = async (go) => { full = (await go()).result; if (n3++) await new Promise((f) => (tell = f)); return { result: levels(full) }; };
  const says = (level, codex) => { tells = true; third.transport.notify("chat.models", levels(full, level, codex)); tells = false; };
  // (said as the connection moves to a better way, a word may be lost: the page asks again then, which is held back here, so
  //  it's said once more)
  const heard = async (level, seen) => { for (let i = 0; i < 5; i++) { says(level); if (await until(seen, 4000).then(() => true, () => false)) return; } throw new Error(`never heard: ${level}`); };
  at["chat.models"] = asked3;
  await K.pair(third); await until(`/^Claude Code · Opus 5\\.6 on third box$/.test(${words3})`, 15000); await sleep(300);
  await heard("low", `/ · low on third box$/.test(${words3})`); await sleep(300);
  { const l = await ev("window.__term"); ok("ST-term-low", l.length === 1, "a level shorter than the room kept for it: the terminal's button stays", l); }
  const C3 = third.chats.create("claude", "Third").id;
  // (…known here: its models, not their level)
  await ev(`(() => { const k = Object.keys(localStorage).find((k) => { try { return !!JSON.parse(localStorage[k])[${JSON.stringify(third.transport.keys.id)}]?.claude?.models; } catch { return false; } }), all = JSON.parse(localStorage[k]); for (const m of all[${JSON.stringify(third.transport.keys.id)}].claude.models) delete m.defaultEffort; localStorage[k] = JSON.stringify(all); return true; })()`);
  await go(`${origin}/agents/?speed=20&again&chat=${C3}`); await until(`/^Claude Code · Opus 5\\.6 on third box$/.test(${words3}) && ${ON} && window.__term.length`); await sleep(600);
  await heard("medium", `/ · medium on third box$/.test(${words3})`); await sleep(300);
  { const l = await ev("window.__term"); ok("ST-term-again", l.length === 1, "reloaded with the model known and not its level: the button stays as that comes", l); }

  // ---- the settings, open as the host says more: the keyboard stays where it is, and so do the rows
  says(""); await until(`/^Claude Code · Opus 5\\.6 on third box$/.test(${words3})`);
  await click("#who"); await until(`!!${DLG}`);
  const FIELD = (k) => `[...${DLG}.querySelectorAll("label.hcs-row")].find((x) => x.firstChild.textContent === ${JSON.stringify(k)})?.querySelector("select")`, focused = `document.activeElement?.closest("label.hcs-row")?.firstChild.textContent ?? document.activeElement?.tagName`;
  await ev(`(window.__model = ${FIELD("Model")}, window.__model.focus(), true)`);
  says("high"); await until(`/^high/.test(${FIELD("Thinking")}.selectedOptions[0].textContent)`);
  ok("ST-focus", (await ev(focused)) === "Model" && await ev(`${FIELD("Model")} === window.__model`), "the thinking level comes with the keyboard in Model: it stays there, the menu the same one", await ev(focused));
  await ev(`(${FIELD("Thinking")}.focus(), true)`); says("low"); await until(`/^low/.test(${FIELD("Thinking")}.selectedOptions[0].textContent)`);
  ok("ST-focus-own", (await ev(focused)) === "Thinking", "…and in Thinking itself, whose rows are new", await ev(focused));
  await ev(`(() => { const s = ${FIELD("Agent")}; s.value = "codex"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  const before3 = await rows();
  says("low", [{ slug: "plain", name: "Plain", isDefault: true, efforts: [] }]); await until(`/^Plain/.test(${FIELD("Model")}.selectedOptions[0].textContent)`);
  { const after3 = await rows(); ok("ST-no-levels", words(before3) === "Agent: Codex,Model: …,Thinking: …" && words(after3) === "Agent: Codex,Model: Plain (default),Thinking: None to choose" && at3(before3) === at3(after3), "a model without thinking levels: its row says so, and nothing moves", { before3, after3 }); }
  await ev(`(${DLG}.close(), true)`); delete at["chat.models"]; tell?.(); tells = true;
  ok("ST-errors", !K.exceptions.length, "no error in the page", K.exceptions.slice(0, 2));
});
