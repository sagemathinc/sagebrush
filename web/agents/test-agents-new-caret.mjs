// ci: web-runner order=621 runner=bun chrome
// A file just made is ready to type in, in the real page in headless Chrome: Home's New and the Files tree's menu, in this
// browser and on a host, a Markdown, a LaTeX, a text file and a notebook. The caret stays where it is for a file that is
// only opened, for a whiteboard, and once the person is typing elsewhere.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-new-caret.mjs
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage, sleep } from "./host-term-kit.mjs";

const J = JSON.stringify;
await hostPage("new-caret", { ms: 5 }, async (K) => {
  const { ok, ev, until, seen, send, go, home, origin } = K, W = join(home, "work"), H = K.host("lab box");
  await K.pair(H);
  await go(`${origin}/agents/?speed=20&home`);
  await until(`!!window.__pageFiles?.w`);
  const PANE = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`;
  // (the text that has the caret, in the page or in the frame shown; and, a LaTeX document's, before what)
  const CARET = `(() => { let d = document, a = d.activeElement; while (a?.contentDocument) { d = a.contentDocument; a = d.activeElement; } if (!a || !(${PANE})?.contains(d === document ? a : document.activeElement)) return null; return a.matches("textarea") ? a.value : a.isContentEditable ? a.innerText : null; })()`;
  const mouse = async (sel, button = "left") => { const at = await ev(`(() => { const e = ${sel}; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x + Math.min(60, r.width / 2), y: r.y + r.height / 2 }; })()`); for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, ...(type === "mouseMoved" ? {} : { button, clickCount: 1 }) }); };
  const place = `machine:${H.transport.keys.id}`;
  const row = (p, path) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-trashrow)")].find((r) => r.dataset.place === ${J(p)} && r.dataset.path === ${J(path)} && !r.classList.contains("ft-place"))`;
  const top = (p) => `[...document.querySelectorAll("#side-files-body .ft-place")].find((r) => r.dataset.place === ${J(p)})`;
  const item = (label) => `[...document.querySelectorAll(".ft-menu button")].find((x) => x.firstElementChild.textContent === ${J(label)})`;
  const INPUT = `document.querySelector("#side-files-body input.ft-input:not(.done)")`;
  /** made by the menu of `p`'s own row, named by the keyboard */
  const make = async (p, label, name) => {
    await until(`!!${top(p)}`, 20000);
    // (a host's row, and its menu, are drawn again once the host has answered)
    for (let i = 0; i < 10 && !(await seen(`!!${item(label)}?.getClientRects().length`, 2000)); i++) if (await ev(`!!${top(p)}`)) await mouse(top(p), "right");
    await mouse(item(label));
    await until(`!!${INPUT}`, 5000); await sleep(100);
    await ev(`(${INPUT}.select(), 1)`); await send("Input.insertText", { text: name }); await K.enter();
  };
  const soon = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await f().catch(() => false)) return true; return false; };
  const root = await ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${J(place)}); return l ? 1 : 0; })()`);
  ok("NC-host", root === 1, "the host's files are there");
  const mine = (path) => ev(`window.__pageFiles.w.read(${J(path)}).then((r) => (r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : JSON.stringify(r.content)))`);
  const theirs = async (path) => [join(home, path), join(W, path), path].filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8"))[0] ?? "";

  const KINDS = [["New Markdown file", "a.md", "Markdown"], ["New LaTeX document", "a.tex", "LaTeX"], ["New file…", "a.txt", "text"], ["New notebook", "a.ipynb", "a notebook"]];
  for (const [p, where, read] of [["browser", "in this browser", mine], [place, "on a host", theirs]]) for (const [label, name, what] of KINDS) {
    await make(p, label, name);
    const got = await seen(`${CARET} !== null && ${INPUT} === null`, 20000);
    if (got) await send("Input.insertText", { text: "zqzq" });
    const path = await ev(`(${PANE} ? new URLSearchParams(location.search).get("file") : "")`);
    const text = await ev(CARET), kept = await soon(async () => /zqzq/.test(await read("/" + name)));
    ok(`NC-${p === "browser" ? "mine" : "host"}-${name}`, got && kept && (name !== "a.tex" || /\\begin\{document\}\nzqzq\n\\end/.test(text)), `${what}, just made ${where} and named: what's typed next is in it${name === "a.tex" ? ", between its \\begin and \\end" : ""}`, { got, kept, text, path, on: await ev(`document.activeElement.className`) });
  }

  // (the plain Markdown editor, a touch screen's: a page that never had the other)
  await go(`${origin}/agents/?speed=20&home&editor=plain`); await until(`!!window.__pageFiles?.w`);
  await make("browser", "New Markdown file", "p.md");
  const plain = await seen(`${CARET} !== null && ${INPUT} === null`, 10000);
  if (plain) await send("Input.insertText", { text: "zqzq" });
  ok("NC-plain-md", plain && await soon(async () => /zqzq/.test(await mine("/p.md"))), "a new Markdown file in the plain editor: what's typed next is in it", await ev(`document.activeElement.className`));
  await go(`${origin}/agents/?speed=20&home&editor=new`); await until(`!!window.__pageFiles?.w`);

  // ---- Home's New LaTeX document
  const view = `(${PANE})?.querySelector("iframe.tex-frame")?.contentDocument?.querySelector(".tex-page")?.dataset.view`;
  await ev(`(document.querySelector("#brand").click(), 1)`); await until(`!!document.querySelector("#home [data-home=latex]")?.getClientRects().length`, 5000);
  await mouse(`document.querySelector("#home [data-home=latex]")`);
  const got = await seen(`${CARET} !== null`, 20000);
  await send("Input.insertText", { text: "zqzq" });
  ok("NC-home-tex", got && /\\begin\{document\}\nzqzq\n\\end/.test(await ev(CARET)), "Home's New LaTeX document: what's typed next is in it", await ev(CARET));

  // ---- where the caret stays
  await ev(`window.__pageFiles.w.putFile("/blank.txt", new Uint8Array()).then(() => 1)`);
  await until(`!!${row("browser", "/blank.txt")}`, 15000); await mouse(row("browser", "/blank.txt"));
  await until(`/blank/.test(location.search)`, 10000); await sleep(1500);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
  ok("NC-only-opened", await soon(async () => !(await ev(`window.__pageFiles.w.stat("/blank.txt").then((e) => !!e && !e.trashed)`))), "an old blank file pressed in Files: the list keeps the keys, Delete deletes the file");
  await make("browser", "New whiteboard", "b.board.json"); await until(`/b\\.board/.test(location.search)`, 10000); await sleep(2500);
  ok("NC-board", (await ev(CARET)) === null, "a new whiteboard: nothing takes the caret", await ev(CARET));
  // (beside a chat, the person back in the message box while the file opens)
  await go(`${origin}/agents/?speed=20&chat`); await until(`!!window.__pageFiles?.w && !!document.querySelector("#editor .mb").getClientRects().length`);
  await make("browser", "New LaTeX document", "c.tex"); await ev(`(document.querySelector("#editor .mb").focus(), 1)`); await send("Input.insertText", { text: "hello" });
  await until(`!!(${view})`, 20000); await sleep(1200);
  await send("Input.insertText", { text: " there" });
  ok("NC-elsewhere", /hello there/.test(await ev(`document.querySelector("#editor").innerText`)) && !/there/.test(await mine("/c.tex")), "the person back in the message box as it opens: the caret stays there", await ev(`document.querySelector("#editor").innerText`));
  // (the Markdown editor still on its way, and the person writes elsewhere by then; asked for anew each time)
  await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
  for (const [p, name, read] of [["browser", "late.md", mine], [place, "late.md", theirs]]) {
    await go(`${origin}/agents/?speed=20&chat`); await until(`!!window.__pageFiles?.w && !!document.querySelector("#editor .mb").getClientRects().length`);
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/md-editor.js*" }] });
    await make(p, "New Markdown file", name);
    const waits = await seen(`(${PANE})?.querySelector(".mode-toggle")?.textContent === "View" && !(${PANE}).querySelector('[contenteditable="true"], textarea')`, 10000);
    await mouse(`document.querySelector("#editor .mb")`); await send("Input.insertText", { text: "hello" });
    await send("Fetch.disable"); // (what was held goes on)
    const came = await seen(`!!(${PANE})?.querySelector('[contenteditable="true"]')`, 10000); await sleep(300);
    await send("Input.insertText", { text: " there" });
    const box = await ev(`document.querySelector("#editor").innerText`); await sleep(1500);
    ok(`NC-late-${p === "browser" ? "mine" : "host"}`, waits && came && /hello there/.test(box) && !/there/.test(await read("/" + name)), "its editor comes late, and the person writes in the message box by then: the caret stays there", { waits, came, box, file: await read("/" + name) });
    // (its tab closed, or the next page opens it, and gets its editor, at once)
    const tabs = `document.querySelectorAll("#artifacts [data-close]")`;
    for (let i = 0; i < 20 && (await ev(`${tabs}.length`)); i++) { await ev(`(${tabs}[0].click(), 1)`); await sleep(200); }
    // (the message box emptied, for the next page)
    await ev(`(document.querySelector("#editor .mb, #editor [contenteditable=true]")?.focus(), 1)`);
    await ev(`(document.execCommand("selectAll"), document.execCommand("delete"), 1)`); await seen(`!!document.querySelector("#editor .mb")?.getClientRects().length`, 5000);
  }
});
