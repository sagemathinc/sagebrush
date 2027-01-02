// ci: web-artifacts-files.1 order=29 runner=bun chrome
// A .tex of this browser's own in the Agents page's pane (the LaTeX editor's own page in a frame, page/place-views.ts
// mountPlaceTexFrame), in headless Chrome on the built page: the editor has the file by its id in the workspace
// (latex/place-ws.ts pageWorkspace), so what is typed follows it when it's renamed and is never written into another file put
// at its name; what was typed and not saved is found again in that file alone; a draft kept under the file's name, as
// they were before, is asked about, and again at each opening till that's answered; renamed in another tab, its own tab goes
// with it, and another file of that name is opened in one of its own; \input reads a folder above and follows a file below; Run is given a file in a folder.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-tex-own.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, c, msg, detail) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : ""}`); };
const tex = (body) => `\\documentclass{article}\n\\usepackage{sagetex}\n\\begin{document}\n${body}\n\\end{document}\n`;

let server, B;
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  B = await browser();
  const Q = await B.tab(), P = await B.tab(); // (Q: another tab of this browser, behind)
  const seen = (expr, ms = 20_000) => P.until(expr, ms).then(() => true, () => false);
  const go = async (T, path, ready) => { await T.ev("(window.__was = 1, true)"); await T.send("Page.navigate", { url: `http://127.0.0.1:${port}${path}` }); await T.until(`!window.__was && location.pathname === ${J(path.split("?")[0])} && document.readyState === "complete" && (${ready})`, 60_000); };
  const agents = (T = P) => go(T, "/agents/?home", "!!window.__pageFiles?.w");
  const W = "window.__pageFiles.w";
  const make = (files) => P.ev(`(async () => { for (const [p, t] of ${J(Object.entries(files))}) await ${W}.create(p, { content: new TextEncoder().encode(t) }); return true; })()`);
  const text = (p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), (e) => "(" + e.code + ")")`);
  const row = (p) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path === ${J(p)})`;
  const F = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.querySelector("iframe.tex-frame")`, D = `${F}?.contentDocument`, SRC = `${D}?.querySelector(".tex-src")`;
  const shows = (word) => `/${word}/.test(${D}?.querySelector(".tex-preview")?.textContent ?? "")`;
  const said = `${D}?.querySelector(".tex-page")?.innerText ?? ""`;
  // (every .tex's drafts; and the file shown saved, with nothing asked)
  const DRAFTS = `Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:"))`, SAVED = `/Saved ✓/.test(${said}) && ![...${D}.querySelectorAll("button")].some((b) => b.className === "tex-mine" && b.offsetParent) && ${DRAFTS}.length === 0`;
  /** `p` opened from Files, its editor ready to be typed in */
  const open = async (p) => {
    const parent = p.slice(0, p.lastIndexOf("/"));
    if (parent) { await P.until(`!!${row(parent)}`, 20_000); if (!(await P.ev(`!!${row(p)}`))) await P.ev(`(${row(parent)}.click(), true)`); }
    await P.until(`!!${row(p)}`, 20_000);
    await P.ev(`(${row(p)}.click(), true)`);
    await P.until(`${F}?.title === ${J(p.split("/").pop())} && !!${D}?.querySelector(".tex-page[data-view]") && !!${SRC} && !${SRC}.readOnly`, 60_000);
  };
  /** `add` typed at the start of the document's own text, and `then` done at once, before it's saved */
  const type = (add, then = "") => P.ev(`(async () => { const w = ${W}, t = ${SRC}, i = t.value.indexOf("{document}\\n") + 11; t.focus(); t.setSelectionRange(i, i); ${F}.contentDocument.execCommand("insertText", false, ${J(add)}); ${then} return true; })()`);
  const same = (p, t) => `await w.create(${J(p)}, { content: new TextEncoder().encode(${J(t)}) });`;

  // ---- renamed elsewhere with an edit not saved yet, another file of the same bytes at its name
  await agents();
  const ONE = tex("The first.");
  await make({ "/main.tex": ONE });
  await open("/main.tex");
  await type("Mine. ", `await w.rename("/main.tex", "/moved.tex"); ${same("/main.tex", ONE)}`);
  await sleep(3000);
  ok("TO-moved", (await text("/moved.tex")).includes("Mine. The first.") && (await text("/main.tex")) === ONE, "renamed before the edit was saved: saved in the file itself, and another now at its name is as it was", [await text("/moved.tex"), await text("/main.tex")]);
  ok("TO-moved-said", await P.ev(`${D}.querySelector(".tex-save, .tex-saved, [class*=save]")?.textContent.includes("Saved") || /Saved/.test(${said})`), "…and Saved is said of it", await P.ev(`(${said}).slice(0, 300)`));
  // (and with nothing at its old name)
  await make({ "/alone.tex": ONE });
  await open("/alone.tex");
  await type("Also mine. ", `await w.rename("/alone.tex", "/alone2.tex");`);
  await sleep(3000);
  ok("TO-renamed", (await text("/alone2.tex")).includes("Also mine. The first.") && (await text("/alone.tex")) === "(missing)" && !/deleted elsewhere/.test(await P.ev(said)), "renamed, and nothing at its old name: saved in it, and not said to be deleted", [await text("/alone2.tex"), await P.ev(`(${said}).slice(0, 300)`)]);

  // ---- typed and not saved as the page was closed; then renamed, and another at its name
  const TWO = tex("The second.");
  await make({ "/draft.tex": TWO });
  await open("/draft.tex");
  await P.ev(`(${W}.write = () => Promise.reject(new Error("not now")), true)`);
  await type("Unsaved. ");
  await sleep(1500);
  await agents(Q);
  await go(P, "/agents/connect/", "true"); // (a page of this site that opens no files)
  await Q.ev(`(async () => { const w = ${W}; window.__unsaved = new TextDecoder().decode((await w.read("/draft.tex")).content); await w.rename("/draft.tex", "/kept.tex"); ${same("/draft.tex", TWO)} return true; })()`);
  const unsaved = await Q.ev("window.__unsaved");
  await agents();
  await open("/draft.tex");
  await sleep(2500);
  ok("TO-draft", unsaved === TWO && (await P.ev(`${SRC}.value`)) === TWO && (await text("/draft.tex")) === TWO, "typed and not saved, its file renamed since: another at its name opens as it is", [unsaved, await P.ev(`${SRC}.value`), await text("/draft.tex")]);
  await open("/kept.tex");
  ok("TO-draft-found", (await seen(`/Unsaved\\. The second/.test(${SRC}?.value ?? "")`)) && (await sleep(2000), await text("/kept.tex")).includes("Unsaved. The second."), "…and its own file has it again, and it's saved there", [await P.ev(`${SRC}?.value`), await text("/kept.tex")]);
  // (the other tab has it open too, and found the same draft: whichever saves it first)
  ok("TO-draft-saved", await seen(SAVED), "…and it's said to be saved, with nothing asked and nothing of the draft left", [await P.ev(said), await P.ev(DRAFTS)]);

  // ---- a draft kept under the file's name (as this page kept them before): there, and asked about, not written over the file
  const OLD = tex("The third."), WAS = createHash("sha256").update("\0browser\0/older.tex").digest("hex").slice(0, 16), writer = "0123456789abcdef".repeat(2);
  await make({ "/older.tex": OLD });
  await P.ev(`(localStorage.setItem("sb-tex-draft:${WAS}:${writer}", ${J(J({ fid: WAS, writerId: writer, gen: 3, path: "/older.tex", baseRev: 123456789012, text: OLD.replace("The third.", "From before. The third."), t: 1 }))}), true)`);
  await open("/older.tex");
  const offered = await seen(`/From before/.test(${SRC}?.value ?? "") && [...${D}.querySelectorAll("button")].some((b) => b.className === "tex-mine" && b.offsetParent)`);
  await sleep(1500);
  ok("TO-older", offered && (await text("/older.tex")) === OLD, "a draft kept under the file's name: it's there, and asked about, the file as it is", [await P.ev(`${SRC}?.value`), await text("/older.tex")]);
  // (changed elsewhere meanwhile, and put back as it was: still asked about, and still not written)
  const asking = `/From before/.test(${SRC}?.value ?? "") && [...${D}.querySelectorAll("button")].some((b) => b.className === "tex-mine" && b.offsetParent)`;
  await Q.ev(`${W}.write("/older.tex", new TextEncoder().encode(${J(tex("Another."))})).then(() => true)`);
  await sleep(1000);
  const between = await P.ev(asking);
  await Q.ev(`${W}.write("/older.tex", new TextEncoder().encode(${J(OLD)})).then(() => true)`);
  await sleep(2000);
  ok("TO-older-back", between && (await P.ev(asking)) && (await text("/older.tex")) === OLD, "…the file changed elsewhere, and put back as it was: still asked about, nothing written", [between, await P.ev(said), await text("/older.tex")]);
  await P.ev(`([...${D}.querySelectorAll("button")].find((b) => b.className === "tex-mine")?.click(), true)`);
  await sleep(2000);
  ok("TO-older-kept", (await seen(`${DRAFTS}.length === 0`)) && (await text("/older.tex")).includes("From before. The third."), "…and with Keep mine it's saved, and nothing of a draft is left", [await text("/older.tex"), await P.ev(DRAFTS)]);
  // (the very same text written elsewhere before this page's own write of it, as by another tab that found the same draft)
  await type("Both. ", `await w.write("/older.tex", new TextEncoder().encode(t.value));`);
  ok("TO-same", (await seen(SAVED)) && (await text("/older.tex")).includes("Both. From before."), "typed here, and the same text saved elsewhere first: it's saved, and nothing is asked", [await text("/older.tex"), await P.ev(said), await P.ev(DRAFTS)]);

  // ---- renamed in another tab, and another file put at the name it had: chosen from Files, that one is opened, in a tab of
  // its own; the renamed one keeps its tab, its editor and its edits
  const tabs = () => P.ev(`[...document.querySelectorAll("#artifacts .pane-head [data-tab]")].map((t) => t.dataset.tab)`);
  await make({ "/aside.tex": tex("Aside.") });
  for (const [n, what] of [[1, "the same bytes"], [2, "another text"]]) {
    const was = `/first${n}.tex`, now = `/renamed${n}.tex`, FIRST = tex("The start."), NEXT = n === 1 ? FIRST : tex("The start of another.");
    await make({ [was]: FIRST });
    await open(was);
    await type("Typed. ");
    await P.until(`${W}.read(${J(was)}).then((r) => /Typed/.test(new TextDecoder().decode(r.content)))`, 10_000);
    await P.ev(`(window.__ed = ${SRC}, true)`);
    await Q.ev(`(async () => { const w = ${W}; await w.rename(${J(was)}, ${J(now)}); ${same(was, NEXT)} return true; })()`);
    await sleep(1000);
    const names = await tabs();
    ok(`TO-tab-follows-${n}`, names.includes(now) && !names.includes(was) && await P.ev(`${F}?.title === ${J(now.slice(1))} && ${SRC} === window.__ed && document.querySelector("#artifacts .pane-host:not([hidden]) .place-name")?.textContent === ${J(now.slice(1))}`), "renamed in another tab: its tab says so, the editor as it was", [names, await P.ev(`${F}?.title`)]);
    await open("/aside.tex");
    await open(was);
    await type("Edited. ");
    await sleep(2500);
    ok(`TO-tab-another-${n}`, (await text(was)) === NEXT.replace("The start", "Edited. The start") && (await text(now)) === FIRST.replace("The start", "Typed. The start"), `another file (${what}) at that name, chosen from Files: the edit goes into it, and the renamed one is as it was`, [await text(was), await text(now)]);
    await open(now);
    await type("More. ");
    await sleep(2500);
    ok(`TO-tab-own-${n}`, (await text(now)) === FIRST.replace("The start", "More. Typed. The start") && !(await text(was)).includes("More.") && (await tabs()).includes(was), "…and in its own tab the renamed one goes on", [await text(was), await text(now), await tabs()]);
  }
  // (put in the Trash instead)
  await make({ "/gone.tex": tex("The deleted.") });
  await open("/gone.tex");
  await type("Typed. ");
  await sleep(2000);
  await Q.ev(`(async () => { const w = ${W}; await w.remove("/gone.tex"); ${same("/gone.tex", tex("The new."))} return true; })()`);
  await open("/aside.tex");
  await open("/gone.tex");
  await P.until(`/The new/.test(${SRC}?.value ?? "") && !${SRC}.readOnly`, 10_000).catch(() => {});
  await type("Edited. ");
  await sleep(2500);
  ok("TO-tab-deleted", (await text("/gone.tex")) === tex("Edited. The new."), "deleted in another tab, and a new file at its name: that one is opened, and the edit goes into it", [await text("/gone.tex"), await P.ev(`${SRC}?.value`)]);

  // ---- typed and not saved, its file changed since: asked about at every opening, whatever is done meanwhile, and never
  // written nor dropped till it's answered
  const NEWER = tex("The newer."), MINE = `[...(${D}?.querySelectorAll("button") ?? [])].find((b) => b.className === "tex-mine" && b.offsetParent)`;
  const kept = () => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:")).map((k) => JSON.parse(localStorage.getItem(k)).text).filter((t) => t.includes("Draft. "))`);
  /** whether `p`, opened, asks about the draft; and a while later its text is still the newer one, the draft there */
  const asks = async (p) => {
    await open(p);
    const asked = await seen(`/Draft\\. /.test(${SRC}?.value ?? "") && !!${MINE}`);
    await P.ev(`(${SRC}.focus(), ${SRC}.blur(), true)`);
    await sleep(1500);
    const now = await text(p), drafts = await kept();
    return [asked && now === NEWER && drafts.length === 1, { asked, now, drafts }];
  };
  const away = async () => { await go(P, "/agents/connect/", "true"); await agents(); };
  /** `p` as it is after an edit was cut off: its draft here, and a newer text saved from the other tab */
  const cutOff = async (p) => {
    await make({ [p]: tex("Initial.") });
    await open(p);
    await P.ev(`(${W}.write = () => Promise.reject(new Error("not now")), true)`);
    await type("Draft. ");
    await sleep(300);
    await go(P, "/agents/connect/", "true");
    await Q.ev(`${W}.write(${J(p)}, new TextEncoder().encode(${J(NEWER)})).then(() => true)`);
    await agents();
  };
  await cutOff("/asked.tex");
  const first = await asks("/asked.tex");
  ok("TO-asked", first[0], "typed and cut off, its file changed since: asked about, nothing written", first[1]);
  await away();
  const again = await asks("/asked.tex");
  ok("TO-asked-again", again[0], "…left unanswered (the page gone), and opened again: asked again", again[1]);
  await P.ev(`(document.querySelector('#artifacts [data-close="/asked.tex"]').click(), true)`);
  await P.until(`!document.querySelector('#artifacts [data-close="/asked.tex"]')`, 20_000);
  const closed = await asks("/asked.tex");
  ok("TO-asked-closed", closed[0], "…its tab closed: asked again", closed[1]);
  // (in the other tab too, this one still open)
  await Q.send("Page.bringToFront");
  await agents(Q);
  await Q.until(`!!${row("/asked.tex")}`, 20_000);
  await Q.ev(`(${row("/asked.tex")}.click(), true)`);
  const there = await Q.until(`/Draft\\. /.test(${SRC}?.value ?? "") && !!${MINE}`, 30_000).then(() => true, () => false);
  await sleep(1500);
  await go(Q, "/agents/connect/", "true");
  await agents(Q);
  await P.send("Page.bringToFront");
  ok("TO-asked-two", there && (await text("/asked.tex")) === NEWER && (await kept()).length === 1, "…opened in another tab as well: asked there, nothing written as that tab goes", [there, await text("/asked.tex"), await kept()]);
  // (undone in the editor: the draft is still what's asked about)
  await P.ev(`(() => { const t = ${SRC}; t.focus(); t.select(); ${F}.contentDocument.execCommand("insertText", false, ${J(NEWER)}); return true; })()`);
  await sleep(1500);
  await away();
  const undone = await asks("/asked.tex");
  ok("TO-asked-undone", undone[0], "…its text undone there, unanswered: asked again", undone[1]);
  await go(P, "/agents/connect/", "true");
  await Q.ev(`${W}.rename("/asked.tex", "/final.tex").then(() => true)`);
  await agents();
  const final = await asks("/final.tex");
  ok("TO-asked-renamed", final[0], "…renamed in another tab: asked again, the newer text as it is", final[1]);
  await P.ev(`(${MINE}?.click(), true)`);
  await sleep(2000);
  ok("TO-asked-kept", (await text("/final.tex")) === tex("Draft. Initial.") && !(await kept()).length, "…and with Keep mine it's written, and the draft is over", [await text("/final.tex"), await kept()]);
  // (one kept under the file's name, as this page kept them before)
  await make({ "/early.tex": NEWER });
  await P.ev(`(async () => { const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("\\0browser\\0/early.tex")))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16); localStorage.setItem("sb-tex-draft:" + id + ":${writer}", JSON.stringify({ fid: id, writerId: "${writer}", gen: 3, path: "/early.tex", baseRev: 123456789012, text: ${J(tex("Draft. Initial."))}, t: 1 })); return true; })()`);
  const early = await asks("/early.tex");
  await go(P, "/agents/connect/", "true");
  await Q.ev(`${W}.rename("/early.tex", "/late.tex").then(() => true)`);
  await agents();
  const late = await asks("/late.tex");
  ok("TO-asked-older", early[0] && late[0], "one kept under the file's name before: the same, and after a rename", [early[1], late[1]]);
  await P.ev(`([...${D}.querySelectorAll("button")].find((b) => b.className === "tex-theirs")?.click(), true)`);
  await sleep(2000);
  await away();
  await open("/late.tex");
  await sleep(1500);
  ok("TO-asked-theirs", (await text("/late.tex")) === NEWER && (await P.ev(`${SRC}.value`)) === NEWER && /Draft\. /.test(await text("/late (mine).tex")), "…and with Use theirs the file's text stays, the draft beside it", [await text("/late.tex"), await P.ev(`${SRC}.value`), await text("/late (mine).tex"), await kept()]);

  // ---- TimeTravel (page/text-history.ts): what another wrote is a version, whoever's text is kept; and a file's byte-order
  //      mark and line ends are no change of its text, and stay the file's
  const TP = (s, doc = D) => `${doc}?.querySelector(".tt-panel:not([hidden])")?.querySelector(${J(s)})`;
  const info = (doc = D) => P.ev(`${TP(".tt-info", doc)}?.textContent ?? ""`);
  const travel = async (doc = D) => {
    await P.until(`!!${doc}?.querySelector(".tex-more")`, 20_000);
    await P.ev(`(${doc}.querySelector(".tex-more").click(), true)`);
    await P.until(`!!${doc}.querySelector('[data-f="timetravel"]')`, 10_000);
    await P.ev(`(${doc}.querySelector('[data-f="timetravel"]').click(), true)`);
    await P.until(`/^Version/.test(${TP(".tt-info", doc)}?.textContent ?? "") && !!${TP(".tt-body pre", doc)}`, 20_000);
  };
  /** The texts and attribution of its versions, newest first. The oldest is then shown. */
  const versions = async (doc = D) => {
    const out = [], older = TP('button[title="Older version"]', doc), label = TP(".tt-info", doc);
    for (;;) {
      const was = await info(doc);
      out.push([await P.ev(`${TP(".tt-body pre", doc)}.textContent`), was.match(/ · ((?:before a change by|changed ).*)$/)?.[1] ?? ""]);
      if (await P.ev(`${older}.disabled`)) return out;
      await P.ev(`(${older}.click(), true)`);
      await P.until(`${label}.textContent !== ${J(was)} && /^Version/.test(${label}.textContent)`, 10_000);
    }
  };

  // (closed at once after typing, while what keeps the versions is still on its way: it's let through a second and a half after
  //  it's asked for)
  await make({ "/quick.tex": ONE });
  let held = 0;
  const letLate = (m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") { held++; setTimeout(() => void P.send("Fetch.continueRequest", { requestId: m.params.requestId }).catch(() => {}), 1500); } };
  B.handlers.add(letLate);
  await P.send("Network.enable"); await P.send("Network.setCacheDisabled", { cacheDisabled: true });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-latex-timetravel.js*" }] });
  await open("/quick.tex");
  await type("Quick. ", `document.querySelector('#artifacts [data-close="/quick.tex"]').click();`);
  await P.until(`!document.querySelector('#artifacts [data-close="/quick.tex"]')`, 20_000);
  await P.send("Fetch.disable"); await P.send("Network.setCacheDisabled", { cacheDisabled: false }); B.handlers.delete(letLate);
  await open("/quick.tex"); await travel();
  const quick = await versions();
  ok("TO-quick", held > 0 && J(quick.map(([t]) => t)) === J([tex("Quick. The first."), ONE]), "typed and closed at once: both versions are there when it's opened again", [held, quick]);
  await away();

  const THEIRS = tex("Theirs. The first."), YOURS = tex("Mine. The first.");
  // The saved text after Keep mine is also a version of our own. Check every step, including
  // its attribution, both immediately and when the history is read anew.
  for (const pane of [true, false]) {
    const path = pane ? "/both.tex" : "/page.tex", doc = pane ? D : "document";
    await make({ [path]: ONE });
    const fid = await P.ev(`${W}.stat(${J(path)}).then((r) => r.fid)`);
    const reopen = () => pane ? open(path) : go(P, "/?tex=" + fid, '!!document.querySelector(".tex-src") && !document.querySelector(".tex-src").readOnly');
    await reopen();
    await P.ev(`(() => { const d = ${doc}, t = d.querySelector(".tex-src"), i = t.value.indexOf("The first."); t.focus(); t.setSelectionRange(i, i); return d.execCommand("insertText", false, "Mine. "); })()`);
    await Q.ev(`(async () => { const w = ${W}, r = await w.read(${J(path)}); await w.write(${J(path)}, new TextEncoder().encode(${J(THEIRS)}), { base: r.rev }); return true; })()`);
    await P.until(`!!${doc}.querySelector(".tex-mine")?.offsetParent`, 20_000);
    await P.ev(`(${doc}.querySelector(".tex-mine").click(), true)`);
    const keptSaid = await seen(`/yours kept, theirs is in TimeTravel/.test(${doc}.querySelector(".tex-page").innerText)`);
    const saved = await Q.ev(`${W}.read(${J(path)}).then((r) => new TextDecoder().decode(r.content))`);
    const history = async () => { await travel(doc); return versions(doc); };
    const id = pane ? "TO-keep-mine" : "TO-keep-mine-page";
    const expected = [[YOURS, ""], [THEIRS, "changed elsewhere"], [YOURS, ""], [ONE, ""]];
    const now = await history();
    ok(id, keptSaid && saved === YOURS && J(now) === J(expected), "Keep mine: base, mine, theirs, mine, with only theirs marked changed elsewhere", [keptSaid, saved, now]);
    await away();
    await reopen();
    const again = await history();
    ok(id + "-again", J(again) === J(expected), "the same four versions and labels on reopening", again);
    await away();
  }

  const bytes = (p) => P.ev(`${W}.read(${J(p)}).then((r) => [...r.content].join())`), of = (t) => [...new TextEncoder().encode(t)].join();
  for (const [name, was, now] of [["bom", "\ufeff" + ONE, "\ufeff" + THEIRS], ["crlf", ONE.replace(/\n/g, "\r\n"), THEIRS.replace(/\n/g, "\r\n")]]) {
    const p = `/${name}.tex`;
    await make({ [p]: was });
    await P.ev(`(async () => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), r = await l.read(${J(p)}); await l.writeIfUnchanged(${J(p)}, new TextEncoder().encode(${J(now)}), r.sha256, { author: { kind: "agent", actor: "agent:qwen-test", label: "Qwen Test", place: "this browser", person: null } }); return true; })()`);
    await open(p); await travel();
    const l = (await versions()).map(([text]) => text);
    ok(`TO-${name}`, l.length === 2 && l[0] === now.replace(/\r/g, "") && l[1] === was.replace(/\r/g, ""), "an agent's change before it was opened: two versions, the text before and after", l);
    await P.ev(`([...${D}.querySelectorAll(".tt-panel button")].find((b) => b.textContent === "Revert to this version").click(), true)`);
    for (const t = Date.now(); Date.now() - t < 8000 && (await bytes(p)) !== of(was); ) await sleep(200);
    const back = await bytes(p);
    await travel();
    ok(`TO-${name}-back`, back === of(was) && /^Version 3 of 3/.test(await info()) && await P.ev(`[...${D}.querySelectorAll(".tt-panel button")].find((b) => b.textContent === "Revert to this version").disabled`), "…reverted: the file has its very bytes again, as one more version, which there is nothing to revert to", [back === of(was), back.slice(0, 40), await info()]);
  }

  // ---- a document of several files, in a folder of its own
  await make({ "/shared.tex": "ParentContent\n", "/notes/parts/item.tex": "NestedStart\n", "/notes/parts/n.txt": "4711", "/notes/book.tex": tex("\\input{../shared} \\input{parts/item} It is \\sage{int(open('parts/n.txt').read()) + 1}.") });
  await open("/notes/book.tex");
  ok("TO-above", await seen(shows("ParentContent")), "\\input of a file in the folder above", await P.ev(`${D}.querySelector(".tex-preview")?.textContent.slice(0, 300)`));
  await P.until(shows("NestedStart"), 20_000).catch(() => {});
  await P.ev(`${W}.write("/notes/parts/item.tex", new TextEncoder().encode("NestedChanged\\n")).then(() => true)`);
  ok("TO-below", await seen(shows("NestedChanged")), "a file it reads in a folder below, changed elsewhere: followed", await P.ev(`${D}.querySelector(".tex-preview")?.textContent.slice(0, 300)`));
  await P.until(`${D}.querySelector(".tex-run")?.hidden === false`, 20_000);
  await P.ev(`(${D}.querySelector(".tex-run").click(), true)`);
  ok("TO-run", await seen(shows("It is\\s*4712"), 120_000), "Run is given a file its code names in a folder below", await P.ev(`[${D}.querySelector(".tex-status")?.textContent, ${D}.querySelector(".tex-preview")?.textContent.slice(0, 300)]`));
  ok("TO-errors", !P.errors.length, "no error in the page", P.errors);
} catch (e) {
  fails++;
  console.log("FAIL TO: " + String(e?.stack ?? e).slice(0, 1500));
} finally {
  await B?.close().catch(() => {});
  server?.kill();
}
console.log(fails ? `FAIL: ${fails} of ${checks} checks` : `ok: all ${checks} checks`);
process.exit(fails ? 1 : 0);
