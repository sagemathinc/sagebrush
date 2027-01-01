// ci: web-sync.12 order=141 chrome
// My files on the Agents page's next UI, end to end: the built page (web/dist) on two devices (headless Chromiums, each
// its own profile and session) against the REAL /api/cloud/v1 and /api/share/me in Miniflare (test-harness.mjs
// startCloud), each device's origin serving the built site and forwarding the rest (cloud-devices.mjs deviceOrigin):
//   - signed in, the page makes My files (the account has none yet) and shows its recovery kit; the Files tree's
//     place for this browser's files is "☁ My files", its line "saved";
//   - files made in this browser before the first sign-in: they are in My files, and the notice says so; Undo: "2 files are
//     stored only in this browser." with Move them to Cloud; moved, they go up;
//   - offline (the browser's own, through CDP), a new file: the line says "offline · 1 change waiting to sync"; back
//     online it goes up by itself and the line says "saved";
//   - the other device, signed in to the same account: approved from the first (test-agents-keys.mjs has that in full), it has both
//     files; from then on each is told of the other's changes: a file made on one is in the other's Files tree seconds
//     later, long before the timed look, and a look that finds nothing changes nothing in the tree;
//   - a text and a notebook changed on both while offline, in different places: each has both changes, with no copy made;
//   - Sign out with a change not in Cloud yet: asked first; staying keeps the page and the change, which goes up later;
//   - an open file's edit of a line that was changed elsewhere meanwhile, then Sign out: the
//     text is kept as a copy beside the file, and goes up with the account's other changes;
//   - a .tex closed before what was typed in it was saved, then Sign out: that file stays, named, and opens with the text;
//   - the account's lookup failing (503) as the page loads, a file made offline: once back online the account is read
//     again, My files starts by itself and the file goes up;
//   - Not now on the notice, then another file held back: the notice is back;
//   - My files' own code not loaded (or not yet) in a browser that is its copy, then Sign out: asked, for what waits isn't
//     known; loaded a moment later, waited for, and what was made meanwhile goes up;
//   - a page left open across another account's time here: what is typed there isn't saved, it says so, and the text stays;
//   - the classic page open while the account signs out in another tab: it lets go of the files too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-agents-my-files.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
import { deadline } from "../../test-deadline.mjs";
import { device, deviceOrigin, offline } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, "../..", "dist");
const A = "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1a901", B = "a9f1a9f1-0002-4a9f-8a9f-a9f1a9f1a902";
let failures = 0, count = 0;
const J = JSON.stringify;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""));
  if (!c) failures++;
};
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

// (the tree's place row for this browser's files: its label and its line)
const PLACE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, line: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "", icon: !!row?.querySelector('[data-icon="mine"]') } : null; })()`;
const W = `window.__pageFiles.w`;

const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
// (`pages`: what the origins serve in place of the built site's file)
// (isolated, as the site is: a notebook runs in the sealed frame, and without it the page asks before it runs anything)
const devices = [], origins = [], pages = {};
try {
  for (const cookie of [await h.signIn(A), await h.signIn(A)]) origins.push(await deviceOrigin({ target: h.url, cookie, files: DIST, pages, isolated: true }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  // (each tab's JS dialogs (confirm): recorded, answered as `answer` says)
  const dialogs = [];
  let answer = false;
  const tab = async (i) => {
    const P = await devices[i].tab();
    devices[i].handlers.add((m) => {
      if (m.sessionId !== P.sessionId || m.method !== "Page.javascriptDialogOpening") return;
      dialogs.push(m.params.message);
      void P.send("Page.handleJavaScriptDialog", { accept: answer });
    });
    await P.send("Page.navigate", { url: origins[i].origin + "/agents/?ui=next&chat&speed=20" });
    await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    return P;
  };
  // (My files' own dialogs: waited for by their title, then a button pressed)
  const DLG = `document.querySelector("dialog.mfk[open]")`;
  const asks = (P, title, ms = 30000) => P.until(`${DLG}?.querySelector("h3")?.textContent === ${J(title)}`, ms);
  const press = async (P, label) => {
    await P.until(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((b) => b.textContent === ${J(label)})`, 30000);
    await P.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}).click(), true)`);
  };
  const line = (P) => P.ev(PLACE);
  const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);

  // ---- device a: signed in, My files made; a file from before held, then moved
  const session = await h.signIn(A);
  origins[0].session("");
  const a = await tab(0);
  await put(a, "/before.txt", "here before My files");
  ok((await line(a)).label === "This browser", "a: not signed in: this browser's files, as before");
  // (the head of `name`, open beside the chat. While the file shown before is still being closed that one's is there,
  //  whatever its name: it takes no key, and is opened anew if it's clicked again)
  const headOf = (name) => `(document.querySelector("#artifacts .closing") ? undefined : [...document.querySelectorAll("#artifacts .place-head")].find((h) => h.offsetParent !== null && h.querySelector(".place-name")?.textContent === ${J(name)}))`;
  // (where a file open beside the chat says it is)
  const where = async (P, name) => {
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${J(name)})`;
    await P.until(`!!${row}`, 20000);
    await P.ev(`(${row}.click(), true)`);
    await P.until(`!!${headOf(name)}`, 20000);
    return P.ev(`${headOf(name)}.querySelector(".place-where").textContent.trim()`);
  };
  const w0 = await where(a, "before.txt");
  await a.ev(`${W}.create("/early.ipynb", { content: { cells: [{ id: "c1", type: "code", code: "6 * 7", outputs: [] }] } }).then(() => true)`);
  // (a notebook opened, and an address shown, before My files is on: the account can't be read at first)
  let refused = 0;
  origins[0].session(session);
  origins[0].rewrite((url) => (url.startsWith("/api/share/me") ? (refused++, 503) : null));
  await a.send("Page.reload");
  for (let i = 0; i < 100 && refused === 0; i++) await new Promise((r) => setTimeout(r, 100));
  await a.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
  const early = await where(a, "early.ipynb");
  await a.ev(`(document.body.insertAdjacentHTML("beforeend", '<span class="sb-chip" id="chip80" data-addr="browser:/early.ipynb"><span class="chip-place">This browser</span></span>'), true)`);
  origins[0].rewrite(null);
  await offline(a, true);
  await a.until(`navigator.onLine === false`);
  await offline(a, false);
  await asks(a, "Your recovery kit", 40000);
  const end = await a.ev(`document.querySelector("dialog.mfk[open] pre").textContent.slice(-4)`);
  await press(a, "I saved it");
  await asks(a, "Is it there?");
  await a.ev(`(document.querySelector("dialog.mfk[open] input").value = ${J(end)}, true)`);
  await press(a, "Go on");
  ok(true, "a: signed in, no My files yet: made without a question, and its recovery kit shown");
  // (the first account ever in this browser: what was made before is its own, said, with the way back)
  const NOTICE = `document.querySelector("#side-files-body .ft-notice")?.textContent ?? ""`, notice = (label) => a.until(`(() => { const b = [...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === ${J(label)}); b?.click(); return !!b; })()`, 30000);
  await a.until(`(${PLACE})?.label === "My files" && (${PLACE}).line === "saved" && /before signing in/.test(${NOTICE})`, 30000);
  const p0 = await line(a), n0 = await a.ev(NOTICE);
  ok(p0.label === "My files" && p0.icon && p0.line === "saved" && /^2 files you made here before signing in are in .*My files now, so they go with your account\./.test(n0) && n0.endsWith("OKUndo"), "a: the Files tree's place is My files, with its cloud, its line \"saved\"; the files made before the first sign-in are in it, and it says so, with an Undo", { p0, n0 });
  await notice("Undo");
  await a.until(`(${PLACE})?.label === "My files" && /^saved .+ only in this browser/.test((${PLACE}).line)`, 30000);
  const p1 = await line(a);
  ok(p1.line === "saved · 2 files only in this browser" && (await get(a, "/before.txt")) !== null && (await a.ev(`document.querySelector("#toast")?.textContent ?? ""`)).startsWith("2 files are only in this browser again"), "a: undone: they are only in this browser again, where they were, and its line says how many", p1);
  // (Undo said it: asked again only once there are more; here as if a new tab looked)
  await a.ev(`(sessionStorage.clear(), dispatchEvent(new Event("focus")), true)`);
  await put(a, "/table0.txt", "drawn anew"); await a.until(`/stored only/.test(${NOTICE})`, 30000);
  const heldNote = await a.ev(NOTICE);
  ok(/^2 files are stored only in this browser\./.test(heldNote) && heldNote.includes("Move them to Cloud") && heldNote.includes("Not now"), "a: files only here: the notice, Move them to Cloud or Not now", heldNote);
  await a.ev(`[...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Move them to Cloud").click()`);
  await a.until(`!document.querySelector("#side-files-body .ft-notice") && (${PLACE}).line === "saved"`, 30000);
  ok((await a.ev(`document.querySelector("#toast")?.textContent ?? ""`)).startsWith("Moved 2 files into My files"), "a: moved: the notice gone, said, the line back to saved");

  // (the notebook opened before, still open: its own head says so too, not only that of a file opened since)
  const open0 = await a.ev(`${headOf("early.ipynb")}?.querySelector(".place-where").textContent.trim() ?? null`);
  ok(early === "· This browser · /" && open0 === "· My files · /", "a: a notebook that was open as My files came on says where it is now", { early, open0 });
  const w1 = await where(a, "before.txt");
  ok(w0 === "· This browser · /" && w1 === "· My files · /", "a: a file open beside the chat is where Files says it is: This browser, and My files once it's on", { w0, w1 });

  {
    const HEAD = `[...document.querySelectorAll("#artifacts .place-head")].find((h) => h.offsetParent !== null)`, NAME = (n) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${J(n)})`;
    const shown = async (n) => { await a.ev(`(${NAME(n)}.click(), true)`); await a.until(`!!${headOf(n)}`, 20000); return a.ev(`${HEAD}.querySelector(".place-where").textContent.trim()`); };
    const on = await shown("early.ipynb"), chip = await a.ev(`document.querySelector("#chip80 .chip-place").textContent`);
    // (run, so that it's the same one that goes on under its new name)
    // (clicked, as a person does: while the notebook still opens, only that keeps the focus there, page/pane-hosts.ts)
    const six = `[...document.querySelectorAll("#artifacts .cell textarea")].find((x) => x.value === "6 * 7" && x.offsetParent && x.checkVisibility({ visibilityProperty: true }))`; // (a notebook is shown once it's all there)
    await a.until(`(() => { const t = ${six}; if (!t) return false; t.scrollIntoView({ block: "nearest" }); const r = t.getBoundingClientRect(); window.__at = [r.x + Math.min(40, r.width / 2), r.y + r.height / 2]; return true; })()`, 20000);
    const at = await a.ev("window.__at");
    for (const type of ["mousePressed", "mouseReleased"]) await a.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
    await a.until(`(() => { const t = ${six}; if (!t || document.activeElement !== t) return false; window.__ranIn = t.closest(".cell"); return true; })()`, 20000);
    for (const type of ["keyDown", "keyUp"]) await a.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    await a.until(`[...document.querySelectorAll("#artifacts .cell")].some((c) => /\\b42\\b/.test(c.innerText))`, 60000).catch(async (e) => {
      // (whether it ran: its cells, queued or running and with what in them, and whether the one the key went to is still there)
      throw new Error(`${e.message}: ${J(await a.ev(`({ cells: [...document.querySelectorAll("#artifacts .cell")].map((c) => c.className + ": " + c.innerText.replace(/\\s+/g, " ").slice(0, 80)), same: window.__ranIn?.isConnected, closing: !!document.querySelector("#artifacts .closing"), focus: document.activeElement?.tagName + "." + document.activeElement?.className })`))}`);
    });
    await a.ev(`(() => { const r = ${NAME("early.ipynb")}; r.focus(); r.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true })); return true; })()`);
    await a.until(`!!document.querySelector("#side-files-body input")`, 10000);
    await a.ev(`(() => { const i = document.querySelector("#side-files-body input"); i.value = "late.ipynb"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`);
    await a.until(`${HEAD}?.querySelector(".place-name").textContent === "late.ipynb"`, 20000);
    const renamed = await a.ev(`({ where: ${HEAD}.querySelector(".place-where").textContent.trim(), ran: /\\b42\\b/.test([...document.querySelectorAll("#artifacts .cell")].map((c) => c.innerText).join()) })`);
    ok(early === "· This browser · /" && on === "· My files · /" && chip === "My files" && renamed.where === on && renamed.ran, "a: so is a notebook opened before it was on, also renamed as it runs, and an address in a message", { early, on, chip, renamed });
    await a.ev(`(document.querySelector("#chip80").remove(), true)`);
    // (a file that has no editor of its own here)
    await put(a, "/table.csv", "x,y\n1,2\n");
    await a.until(`!!${NAME("table.csv")}`, 10000);
    const csv = await shown("table.csv");
    ok(csv === on, "a: …and a CSV file", csv);
    await new Promise((r) => setTimeout(r, 2500)); // (the run's own save counted too)
    await a.until(`(${PLACE}).line === "saved"`, 30000);
  }

  // ---- offline, a new file; back online it goes up by itself
  await offline(a, true);
  await a.until(`navigator.onLine === false`);
  await put(a, "/offline.txt", "made offline on the Agents page");
  await a.until(`(${PLACE}).line === "offline · 1 change waiting to sync"`, 20000).catch(() => {});
  const waits = (await line(a)).line;
  ok(waits === "offline · 1 change waiting to sync", "a: offline, a new file: the line says \"offline · 1 change waiting to sync\"", waits);
  await offline(a, false);
  await a.until(`(${PLACE}).line === "saved"`, 30000);
  ok(true, "a: back online: it goes up by itself, the line \"saved\"");

  // ---- device b: the same My files, approved from a; both files there
  const b = await tab(1);
  await asks(b, "Approve this browser");
  await asks(a, "Is this you?", 40000);
  await press(a, "Show code");
  const digits = await b.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000).then(() => b.ev(`${DLG}.querySelector(".mfk-digits").textContent`));
  await a.until(`!!${DLG}?.querySelector("input")`, 30000);
  await a.ev(`(${DLG}.querySelector("input").value = ${J(digits)}, true)`);
  await press(a, "Go on");
  await a.until(`/click "They match"/.test(${DLG}?.innerText ?? "")`, 30000);
  await press(b, "They match");
  await press(a, "Done");
  ok(true, "b: signed in to the same account: approved from a, by the digits it shows");
  await b.until(`(${PLACE})?.line === "saved"`, 30000);
  const got = [await get(b, "/before.txt"), await get(b, "/offline.txt")];
  ok(J(got) === J(["here before My files", "made offline on the Agents page"]), "b: both files are there", got);

  // ---- told of the other's changes, and quiet otherwise (the timed look is 30 s without the feed, minutes with it)
  {
    const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-name")].some((x) => x.textContent === ${J(name)})`;
    // The proxy sees Cloud's first successful commit before forwarding the answer to a.
    // A refused attempt may be retried, and the feed can reach b before the proxy hears back.
    const committed = Promise.withResolvers();
    origins[0].rewrite((url, status) => {
      if (url.endsWith("/commit") && status === 200) committed.resolve(performance.now());
    });
    const t = performance.now();
    try {
      await put(a, "/told.txt", "made on a");
      const [sent, there] = await Promise.all([
        deadline("My files", "successful commit", () => committed.promise, 30000),
        b.until(row("told.txt"), 30000).then(() => performance.now()),
      ]);
      const took = Math.max(0, there - sent);
      ok(took < 5000, "b: a file made on a is in b's Files tree a moment later", { took, sent: sent - t });
      console.log(`     (${Math.round(took)} ms after it was in Cloud, ${Math.round(there - t)} ms after it was made)`);
    } finally {
      origins[0].rewrite(null);
    }
    await b.until(`(${PLACE}).line === "saved"`);
    await new Promise((r) => setTimeout(r, 2500));
    // (six minutes gone by, then the page shown: a look that finds nothing)
    const looks = `performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/head")).length`;
    const quiet = await b.ev(`(async () => {
      const n = ${looks}, seen = [];
      const o = new MutationObserver((l) => { for (const m of l) seen.push(m.type + " " + (m.target.className ?? m.target.parentElement?.className ?? "")); });
      o.observe(document.querySelector("#side-files-body"), { subtree: true, childList: true, characterData: true, attributes: true });
      const now = Date.now; Date.now = () => now() + 360000;
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 3000));
      o.disconnect(); Date.now = now;
      return { looks: ${looks} - n, seen };
    })()`);
    ok(quiet.looks >= 1 && quiet.seen.length === 0 && (await line(b)).line === "saved", "b: a look that finds nothing changes nothing in the tree", quiet);
  }

  // ---- a text and a notebook changed on both while both are offline, in different places: put together, and no copy
  {
    // (a notebook made, or written over as it is there; its cells read as "id:code")
    const nb = (P, cells) => P.ev(`(async () => { const p = "/both.ipynb", content = { mode: "python", cells: ${J(cells.map(([id, code]) => ({ id, code })))} };
      if (!(await ${W}.stat(p))) await ${W}.create(p, { content }); else { const r = await ${W}.read(p); await ${W}.write(p, { ...r.content, cells: content.cells }, { base: r.rev }); } return true; })()`);
    const cellsOf = (P) => P.ev(`${W}.read("/both.ipynb").then((r) => r.content.cells.map((c) => c.id + ":" + c.code).join(" "), (e) => String(e))`);
    const names = (P) => P.ev(`${W}.list("/").then((l) => l.map((e) => e.path ?? "/" + e.name).filter((p) => /both/.test(p)).sort())`);
    await put(a, "/both.txt", "one\ntwo\nthree\nfour\nfive\n");
    await nb(a, [["p", "x = 1"], ["q", "y = 2"]]);
    await b.until(`Promise.all(["/both.txt", "/both.ipynb"].map((p) => ${W}.stat(p))).then((l) => l.every(Boolean))`, 30000);
    await b.until(`(${PLACE}).line === "saved"`, 30000);
    for (const P of [a, b]) { await offline(P, true); await P.until(`navigator.onLine === false`); }
    await put(a, "/both.txt", "ONE\ntwo\nthree\nfour\nfive\n");
    await nb(a, [["p", "x = 10"], ["q", "y = 2"]]);
    await put(b, "/both.txt", "one\ntwo\nthree\nfour\nFIVE\nsix\n");
    await nb(b, [["p", "x = 1"], ["q", "y = 2"], ["r", "z = 3"]]);
    for (const P of [a, b]) { await offline(P, false); await P.until(`(${PLACE}).line === "saved"`, 30000); }
    const want = [["/both.ipynb", "/both.txt"], "ONE\ntwo\nthree\nfour\nFIVE\nsix\n", "p:x = 10 q:y = 2 r:z = 3"];
    // (a file comes at a time: the notebook may be there a moment after the text. What counts is one look at both devices)
    const look = async () => { const x = []; for (const P of [a, b]) x.push([await names(P), await get(P, "/both.txt"), await cellsOf(P)]); return x; };
    const t = Date.now();
    let now = await look();
    while (J(now) !== J([want, want]) && Date.now() - t < 30000) { await new Promise((r) => setTimeout(r, 100)); now = await look(); }
    ok(J(now) === J([want, want]), "a text and a notebook changed on both devices offline, in different places: both have both changes, and no conflict copy", now);
  }

  // ---- sign out with a change not in Cloud yet: asked; staying keeps the page and the change
  await offline(a, true);
  await a.until(`navigator.onLine === false`);
  await put(a, "/unsent.txt", "not in Cloud yet");
  await a.until(`(${PLACE}).line === "offline · 1 change waiting to sync"`, 20000);
  const loads = a.loads;
  answer = false;
  await a.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
  await a.until(`true`).then(() => new Promise((r) => setTimeout(r, 200)));
  await asks(a, "Sign out?");
  // (its title is there first, its text once it's known what waits)
  await a.until(`/hasn't reached Cloud yet/.test(${DLG}?.innerText ?? "")`, 20000).catch(() => {});
  const said = await a.ev(`${DLG}.innerText`);
  ok(/1 change in My files hasn't reached Cloud yet/.test(said) && dialogs.length === 0, "a: Sign out offline with a change not in Cloud: asked first", { said, dialogs });
  await press(a, "Stay");
  await new Promise((r) => setTimeout(r, 500));
  ok(a.loads === loads && (await get(a, "/unsent.txt")) === "not in Cloud yet", "a: …staying: the page stays signed in, the change kept");
  await offline(a, false);
  await a.until(`(${PLACE}).line === "saved"`, 30000);
  await b.until(`window.__pageFiles.w.stat("/unsent.txt").then((e) => !!e)`, 30000);
  ok((await get(b, "/unsent.txt")) === "not in Cloud yet", "a: …and it goes up once online; b has it");
  const quiet = (p) => p.catch((e) => { console.log("  (" + String(e?.message ?? e).slice(0, 200) + ")"); return null; });

  // ---- the account's lookup failing as the page loads; a file made offline goes up once it's read again
  {
    let hits = 0;
    origins[0].rewrite((url) => (url.startsWith("/api/share/me") && hits++ === 0 ? 503 : null));
    answer = true; // (leaving the page with the pane's unsaved text: the browser's own question, answered)
    const n = a.loads;
    await a.send("Page.navigate", { url: origins[0].origin + "/agents/?ui=next&chat&speed=20" });
    for (let i = 0; i < 150 && a.loads === n; i++) await new Promise((r) => setTimeout(r, 100));
    await a.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    for (let i = 0; i < 100 && hits === 0; i++) await new Promise((r) => setTimeout(r, 100));
    await offline(a, true);
    await a.until(`navigator.onLine === false`);
    await put(a, "/after-lookup-failed.txt", "made while the account couldn't be read");
    await offline(a, false);
    const up = (await quiet(a.until(`(${PLACE})?.label === "My files" && (${PLACE}).line === "saved"`, 40000))) !== null;
    await quiet(b.until(`${W}.stat("/after-lookup-failed.txt").then((e) => !!e)`, 30000));
    ok(hits >= 1 && up && (await get(b, "/after-lookup-failed.txt")) === "made while the account couldn't be read", "a: the account's lookup failed (503) as the page loaded, a file made offline: back online, My files starts by itself and the file goes up", { hits, place: await line(a) });
    origins[0].rewrite(null);
  }

  // ---- Not now hides the files held back then; one held back since is said
  {
    const NOTE = `document.querySelector("#side-files-body .ft-notice")?.textContent ?? ""`;
    const me = await a.ev(`localStorage.getItem("sagebrush-signed-in")`);
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
    await put(a, "/signed-out-1.txt", "one");
    await a.until(`/^1 file is stored only/.test(${NOTE})`, 10000);
    await a.ev(`[...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Not now").click()`);
    await a.until(`${NOTE} === ""`, 5000);
    await put(a, "/signed-out-2.txt", "two");
    await quiet(a.until(`/^2 files are stored only/.test(${NOTE})`, 10000));
    ok(/^2 files are stored only in this browser/.test(await a.ev(NOTE)), "a: Not now, then another file held back: said again", await a.ev(NOTE));
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ${J(me)}), true)`);
  }
  const errors = [...a.errors, ...b.errors].filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));

  // ---- My files' code not there, or only a moment later: a sign-out never takes that for "nothing waits"
  {
    const chunk = { type: "text/javascript", body: readFileSync(join(DIST, "sagebrush-cloud.js")) }, ready = `document.readyState === "complete" && !!window.__pageFiles?.w && !!document.querySelector("#acctslot .sbacct-btn")`;
    const again = async () => { const n = a.loads; await a.send("Page.navigate", { url: origins[0].origin + "/agents/?ui=next&chat&speed=20" }); for (let i = 0; i < 150 && a.loads === n; i++) await new Promise((r) => setTimeout(r, 100)); await a.until(ready, 30000); };
    pages["/sagebrush-cloud.js"] = { ...chunk, body: `throw new Error("not here (this test's)");` };
    await again();
    await put(a, "/no-cloud-code.txt", "made while My files couldn't load");
    const n = a.loads;
    dialogs.length = 0;
    answer = false;
    await a.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
    const ASKS = `document.querySelector("dialog.sbacct-dlg[open]")`;
    await a.until(`/couldn't be opened/.test(${ASKS}?.innerText ?? "")`, 10000);
    const asks = await a.ev(`${ASKS}.innerText`);
    await a.ev(`([...${ASKS}.querySelectorAll("button")].find((b) => b.textContent === "Stay").click(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    ok(/weren't deleted/.test(asks) && /haven't reached Cloud stay in this browser too/.test(asks) && dialogs.length === 0 && a.loads === n, "a: Sign out while My files isn't there to say what waits, nor to delete its copies: said, and staying keeps the page", { asks, dialogs });
    pages["/sagebrush-cloud.js"] = { ...chunk, body: Buffer.concat([Buffer.from("await new Promise((r) => setTimeout(r, 4000));\n"), Buffer.from(chunk.body)]) };
    await again();
    const slow = await a.ev(`(async () => { const h = window.__sbAccountHooks, at = (${PLACE}).label, t = Date.now(); await h.flush(); return { at, unsent: await h.unsent(), took: Date.now() - t }; })()`);
    ok(slow.at === "This browser" && slow.unsent === 0, "a: …loaded a moment later: what a sign-out does first waits for it, and nothing is left", slow);
    await quiet(b.until(`${W}.stat("/no-cloud-code.txt").then((e) => !!e)`, 30000));
    ok((await get(b, "/no-cloud-code.txt")) === "made while My files couldn't load", "a: …and what was made meanwhile is on the other device");
    delete pages["/sagebrush-cloud.js"];
  }

  // ---- the classic page open while the account signs out in another tab
  {
    const c = await devices[0].tab(), me = await a.ev(`localStorage.getItem("sagebrush-signed-in")`);
    await c.send("Page.navigate", { url: origins[0].origin + "/agents/?ui=classic&chat&speed=20" });
    await c.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    const was = { classic: await c.ev(`document.body.classList.contains("ui-classic")`), account: await c.ev(`!!document.querySelector("#acctslot .sbacct-btn")`), file: await get(c, "/before.txt") };
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
    const SAYS = `(() => { const e = document.querySelector("#ws-error"); return e && !e.hidden ? document.querySelector("#ws-error-text").textContent : ""; })()`;
    await quiet(c.until(`!window.__pageFiles?.w && ${SAYS} !== ""`, 20000));
    const now = await c.ev(`({ open: !!window.__pageFiles?.w && !window.__pageFiles.w.closed, says: ${SAYS} })`);
    ok(was.classic && !was.account && was.file === "here before My files" && !now.open && /sign in as that account/.test(now.says), "a: the classic page open while the account signs out in another tab: it lets go of the files, and says why", { was, now });
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ${J(me)}), true)`);
    await c.send("Page.close").catch(() => {});
  }

  // (✎ Edit or View, there once the file is read; the head's Copy address and Reload, there before, are drawn as it is)
  const MODE = `[...document.querySelectorAll('#artifacts .mode-toggle:not(.place-copy, .place-reload)')].find((x) => !x.hidden && x.offsetParent !== null)`;

  // ---- a page left open across another account's time here (it heard nothing of it): what is typed there isn't saved, and it says so
  {
    const c = await tab(0); // (a tab of its own)
    await c.send("Page.bringToFront");
    const ROW = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.querySelector('.ft-name')?.textContent === "left-open.txt")`, TA = `document.querySelector('#artifacts textarea.code-edit')`;
    await put(c, "/left-open.txt", "as it was");
    await c.until(`!!${ROW}`, 10000);
    await c.ev(`(${ROW}.click(), true)`);
    await c.until(`[...document.querySelectorAll('#artifacts .place-head')].some((h) => h.offsetParent !== null && h.textContent.startsWith("left-open.txt"))`, 20000);
    await c.until(`!!${MODE}`, 20000);
    await c.ev(`(() => { const t = ${MODE}; if (t.textContent !== "View") t.click(); return true; })()`);
    await c.until(`!!${TA}`);
    // (without the other tab of this browser: reading its account again, it writes the number of who is in over this one)
    await offline(a, true); await a.until(`navigator.onLine === false`);
    const COUNT = "sagebrush-signed-in-count", count = await c.ev(`localStorage.getItem(${J(COUNT)})`);
    await c.ev(`(localStorage.setItem(${J(COUNT)}, Date.now() + 1000 + " somebody-else 1"), ${TA}.value += ", and more", ${TA}.dispatchEvent(new Event("input")), true)`);
    await quiet(c.until(`/another account was signed in here/.test(document.querySelector("#artifacts").innerText + (document.querySelector("#toast")?.innerText ?? ""))`, 10000));
    const now = await c.ev(`({ typed: ${TA}?.value ?? null, says: [...document.querySelectorAll('#artifacts .saved, #artifacts .pane-bar, #toast')].filter((x) => !x.hidden).map((x) => x.textContent) })`);
    now.file = await get(a, "/left-open.txt"); // (the other tab's: this page may have let go of its files by now)
    ok(now.typed === "as it was, and more" && now.file === "as it was" && now.says.some((x) => /another account was signed in here/.test(x)), "a: a file typed in on a page left open across another account's time here: not saved, the page says so, and the text is still there to copy", now);
    await c.ev(`(localStorage.setItem(${J(COUNT)}, ${J(count)}), ${TA}.dispatchEvent(new Event("input")), true)`);
    await quiet(c.until(`[...document.querySelectorAll('#artifacts .saved')].some((x) => x.offsetParent !== null && x.textContent === "Saved")`, 15000));
    await c.send("Page.close").catch(() => {});
    await a.send("Page.bringToFront");
    await offline(a, false); await a.until(`navigator.onLine === true`);
  }

  // ---- an open file's edit that couldn't be saved: Sign out keeps it as a copy
  {
    const ROW = (name) => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${J(name)})`;
    await put(a, "/stale.txt", "first version");
    await a.until(`/^saved/.test((${PLACE}).line)`, 30000);
    await b.until(`${W}.stat("/stale.txt").then((e) => !!e)`, 30000);
    await a.until(`!!${ROW("stale.txt")}`, 10000);
    await a.ev(`(${ROW("stale.txt")}.click(), true)`);
    // (its own head: the file opened earlier has a button and a "Saved" too)
    await a.until(`[...document.querySelectorAll('#artifacts .place-head')].some((h) => h.offsetParent !== null && h.textContent.startsWith("stale.txt"))`, 20000);
    await a.until(`!!${MODE} && [...document.querySelectorAll('#artifacts .saved')].some((s) => s.textContent === "Saved")`, 20000);
    await a.ev(`(() => { const t = ${MODE}; if (t.textContent !== "View") t.click(); return true; })()`);
    await a.until(`!!document.querySelector('#artifacts textarea.code-edit')`);
    // (changed elsewhere as it's typed in, before that is saved: an edit made after such a change goes on top of it)
    await a.ev(`(() => { const ta = document.querySelector('#artifacts textarea.code-edit'); ta.value += " plus my edit"; ta.dispatchEvent(new Event("input")); return ${W}.putFile("/stale.txt", new TextEncoder().encode("changed elsewhere")).then(() => true); })()`);
    await a.until(`[...document.querySelectorAll('#artifacts .saved')].some((s) => /^Saved in stale \\(copy\\)\\.txt/.test(s.textContent)) || [...document.querySelectorAll('#artifacts .pane-bar')].some((x) => !x.hidden && /changed elsewhere/.test(x.textContent))`, 10000);
    // (and a notebook opened after it, the one shown at the sign-out)
    await a.ev(`${W}.create("/shut.ipynb", { content: { cells: [{ id: "c1", type: "code", code: "6 * 7", outputs: [] }] } }).then(() => true)`);
    await a.until(`!!${ROW("shut.ipynb")}`, 10000);
    await a.ev(`(${ROW("shut.ipynb")}.click(), true)`);
    await a.until(`[...document.querySelectorAll('#artifacts .pane-host')].some((x) => x.offsetParent !== null && /6 \\* 7/.test(x.textContent))`, 20000);
    await a.ev(`(${ROW("table.csv")}.click(), true)`);
    await a.until(`[...document.querySelectorAll('#artifacts .place-head')].some((h) => h.offsetParent !== null && h.textContent.startsWith("table.csv"))`, 20000);
    // (its tab a preview's, which the next file would take: kept)
    await a.ev(`([...document.querySelectorAll('#artifacts [data-tab]')].find((x) => /table\\.csv/.test(x.textContent)).dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
    await a.ev(`(${ROW("shut.ipynb")}.click(), true)`);
    await a.until(`[...document.querySelectorAll('#artifacts .place-head')].some((h) => h.offsetParent !== null && h.textContent.startsWith("shut.ipynb"))`, 20000);
    const loads0 = a.loads, linked = await a.ev(`${W}.stat("/table.csv").then((e) => e.fid)`);
    await a.ev(`(() => { history.replaceState(history.state, "", location.pathname + location.search + "#aside=NOT-FOR-THE-SITE"); document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
    await asks(a, "Sign out?");
    await press(a, "Sign out");
    for (let i = 0; i < 300 && a.loads === loads0; i++) await new Promise((r) => setTimeout(r, 100));
    // (the open files are closed first, and what couldn't be saved is kept beside its file, sent as the account's changes are)
    const KEPT = `${W}.list("/").then(async (l) => { for (const e of l) { const p = e.path ?? "/" + e.name; if (/stale/.test(p) && p !== "/stale.txt" && new TextDecoder().decode((await ${W}.read(p)).content) === "first version plus my edit") return p; } return null; })`;
    const copy = (await quiet(b.until(`${KEPT}.then((p) => !!p)`, 30000))) !== null ? await b.ev(KEPT) : null;
    ok(!!copy && (await get(b, "/stale.txt")) === "changed elsewhere", "a: Sign out with an open file's edit that couldn't be saved (changed elsewhere meanwhile): kept as a copy beside it, which the other device has, and nothing written over", { copy, stale: await get(b, "/stale.txt") });
    const FILES = `(() => { const l = document.querySelector("#side-files-body .files-locked"), bar = document.querySelector("#ws-error"); return { says: l?.textContent, to: l?.querySelector("a")?.getAttribute("href") ?? "", hash: location.hash, bar: !bar.hidden }; })()`;
    await quiet(a.until(`(${FILES}).says`, 20000));
    const out = await quiet(a.ev(FILES));
    ok(out?.says === "Sign in to see your files." && out.to.startsWith("/auth/login?return=") && !out.bar, "a: signed out: Files says to sign in, with its link; there's no bar as if something had failed", out);
    ok(out?.hash === "#aside=NOT-FOR-THE-SITE" && !out.to.includes("NOT-FOR"), "a: …and the link hasn't what's after the address's #", out);
    // (what the panes left open say then)
    const PANE = `[...document.querySelectorAll('#artifacts .pane-host')].find((x) => x.offsetParent !== null)?.innerText.replace(/\\s+/g, " ").trim() ?? null`;
    const says = async (name) => ((await quiet(a.until(`(${PANE} ?? "").includes(${J(`You're signed out. Sign in to open ${name} from your My files. Nothing of it is lost.`)})`, 20000))) !== null ? true : await a.ev(PANE));
    const nb = await says("shut.ipynb");
    await a.ev(`(() => { [...document.querySelectorAll('#artifacts [data-tab]')].find((x) => /stale\\.txt/.test(x.textContent))?.click(); return true; })()`);
    const file = await says("stale.txt");
    await a.ev(`(() => { [...document.querySelectorAll('#artifacts [data-tab]')].find((x) => /table\\.csv/.test(x.textContent))?.click(); return true; })()`);
    const csv = await says("table.csv");
    const places = await a.ev(`[...document.querySelectorAll('#artifacts .pane-host .place-where')].map((x) => x.textContent)`);
    ok(nb === true && file === true && csv === true && places.length === 3 && places.every((x) => /My files/.test(x)), "a: …and the notebook that was open, the file and the CSV say that they open again once signed in, and are in My files", { nb, file, csv, places });
    // (somebody else signed in)
    origins[0].session(await h.signIn(B));
    await a.send("Page.reload");
    await quiet(a.until(`/another account/.test((${FILES}).says ?? "") && !!document.querySelector("#acctslot .sbacct-btn")`, 20000));
    const theirs = await quiet(a.ev(FILES));
    ok(theirs?.says === "The files in this browser are another account's." && !theirs.to && !theirs.bar, "a: …somebody else signed in: Files says whose the files are", theirs);
    // (a link to one of them: said, nothing else shown, and it waits in the address)
    const LINK = `({ said: document.querySelector("#toast").textContent, code: new URLSearchParams(location.search).get("code"), none: document.body.classList.contains("home-empty") })`;
    const beside = await a.ev("location.href");
    await a.ev(`(location.assign(location.pathname + "?code=${linked}"), true)`);
    await quiet(a.until(`/files here are an account's/.test((${LINK}).said) && (${LINK}).none`, 20000));
    const link = await quiet(a.ev(LINK));
    ok(/files here are an account's/.test(link?.said) && link.none && link.code === linked, "a: …a link to one of those files: says that it can't be looked for, and shows no other", link);
    // (signed in again: this browser is one of the account's still, or is approved once more; the files come back by themselves)
    origins[0].session(await h.signIn(A));
    await a.send("Page.reload");
    // (the sign-out deleted this browser's copies: what comes back from Cloud has an id of its own here, which the link can't know)
    await quiet(a.until(`/signed out here since/.test((${LINK}).said)`, 60000));
    const old = await quiet(a.ev(LINK));
    ok(/signed out here since/.test(old?.said) && old.none && old.code === null, "a: …its account signed in again: says why it can't be found, and shows no other", old);
    await a.ev(`(location.assign(${J(beside)}), true)`);
    await quiet(a.until(`document.querySelectorAll('#artifacts [data-tab]').length >= 3`, 40000));
    const back = async (name, has) => { await a.ev(`(() => { [...document.querySelectorAll('#artifacts [data-tab]')].find((x) => x.textContent.includes(${J(name)}))?.click(); return true; })()`); return (await quiet(a.until(`(() => { const p = [...document.querySelectorAll('#artifacts .pane-host')].find((x) => x.offsetParent !== null); return !!p && (p.innerText + [...p.querySelectorAll("textarea")].map((t) => t.value).join()).includes(${J(has)}) && !/isn't in this browser/.test(document.querySelector("#artifacts").innerText); })()`, 40000))) !== null ? true : await a.ev(`document.querySelector("#artifacts").innerText.slice(0, 400)`); };
    await quiet(a.until(`(${PLACE})?.line === "saved"`, 40000));
    const again = [await back("shut.ipynb", "6 * 7"), await back("table.csv", "2"), await back("stale.txt", "changed elsewhere")];
    ok(J(again) === J([true, true, true]), "a: signed in again: each of them is shown again by itself", { again, line: await line(a) });
  }

  // ---- a .tex closed before what was typed in it was saved: Sign out keeps that file, says so, and it opens with the text
  {
    await put(a, "/draft.tex", "\\documentclass{article}\\begin{document}as saved\\end{document}");
    await a.until(`/^saved/.test((${PLACE}).line)`, 30000);
    const fid = await a.ev(`${W}.stat("/draft.tex").then((e) => e.fid)`), TA = `document.querySelector(".tex-page textarea")`;
    const tex = async () => {
      const P = await devices[0].tab();
      devices[0].handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {}); });
      await P.send("Page.enable");
      await P.send("Page.navigate", { url: origins[0].origin + "/?latex=1&tex=" + fid });
      await P.until(`document.readyState === "complete" && !!${TA} && /documentclass/.test(${TA}.value)`, 40000);
      return P;
    };
    const P = await tex();
    // (its save waits: the files' lock is held by the other page; the page goes before it)
    await a.ev(`(window.letGo = null, void ${W}.locked(() => new Promise((r) => (window.letGo = r))), true)`); await a.until(`!!window.letGo`);
    await P.ev(`(${TA}.focus(), ${TA}.value = ${TA}.value.replace("as saved", "typed since"), ${TA}.dispatchEvent(new InputEvent("input", { bubbles: true })), true)`);
    const DRAFT = `Object.keys(localStorage).some((k) => k.startsWith("sb-tex-draft:${fid}:") && localStorage.getItem(k).includes("typed since"))`;
    await a.until(DRAFT, 10000);
    await P.send("Page.close").catch(() => {});
    await a.ev(`(window.letGo(), true)`);
    const before = await get(a, "/draft.tex"), loads1 = a.loads;
    await a.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
    await asks(a, "Sign out?");
    await press(a, "Sign out");
    const said = (await quiet(a.until(`/what was last typed in it isn't saved in it yet/.test(${DLG}?.innerText ?? "")`, 30000))) !== null ? await a.ev(`${DLG}.innerText`) : "";
    ok(before.includes("as saved") && said.split("\n").some((l) => l.trim() === "draft.tex"), "a: Sign out with a closed .tex whose last words aren't in it: that file stays, and the question names it", { before, said });
    if (said) await press(a, "Sign out");
    for (let i = 0; i < 300 && a.loads === loads1; i++) await new Promise((r) => setTimeout(r, 100));
    origins[0].session(await h.signIn(A));
    await a.send("Page.reload");
    await quiet(a.until(`(${PLACE})?.line === "saved"`, 60000));
    const now = await a.ev(`${W}.stat("/draft.tex").then((e) => e?.fid ?? null, () => null)`), Q = now === fid ? await quiet(tex()) : null;
    const back = !!Q && (await quiet(Q.until(`${TA}.value.includes("typed since")`, 15000))) !== null;
    ok(now === fid && back, "a: …signed in again, it's the same file, and opens with those words", { fid, now, back });
    await Q?.send("Page.close").catch(() => {});
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
