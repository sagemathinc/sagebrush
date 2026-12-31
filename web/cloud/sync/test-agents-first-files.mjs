// ci: web-sync.12 order=144 chrome
// A notebook, or a code file, open beside the chat, made before anybody signed in here, as the first account comes in and has files in Cloud
// (my-files-first.ts): it's moved into the folder "Files from before you signed in, …" while the person types in it. On the
// built Agents page, in headless Chromiums, against the real /api/cloud/v1 in Miniflare; the notebook with no delay of the
// network, and with 400 ms: its tab goes along, it's never closed nor locked, the keyboard's place stays in it, and every word typed is in the
// file, there on the account's other device too, and shown again after a reload. And the account having another file of that very
// name: what is typed after a pause, or in a file that was only open to read, goes on in the one that was open, in a second
// tab too, and the account's own stays as it was.
// The account's own opened from Files in a tab that typed all through the move, and a link to a file beside a moved Markdown
// file: each opens the file it names.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-agents-first-files.mjs
import { checks, PASS, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", sleep = (ms) => new Promise((f) => setTimeout(f, ms));
// (one moved between the list and its read: listed again)
const textsOf = (names, body) => `(async () => { for (let i = 0; ; i++) try { const out = {}; for (const e of await ${W}.list("/", { recursive: true })) if (/${names}/.test(e.path)) { const c = (await ${W}.read(e.path)).content; out[e.path] = ${body}; } return out; } catch (e) { if (i > 20) throw e; } })()`;
const TEXTS = textsOf("mine", "c instanceof Uint8Array ? new TextDecoder().decode(c) : JSON.stringify(c)");

/** `second`: typed in another tab than the one that makes the move. `held`: that tab hears of the move so much later (ms), once
 *  the file's own view has found it. */
async function typing(latency, code = false, second = false, held = 0) {
  const CELL = code ? `document.querySelector("#artifacts textarea.code-edit")` : `[...document.querySelectorAll("#artifacts .cell textarea")].find((t) => t.value.startsWith("two"))`, NAME = code ? "mine.py" : "mine.ipynb";
  const at = `${code ? "a code file, " : ""}${second ? "in a second tab, " : ""}${held ? "told of the move late, " : ""}${latency} ms`, account = `a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1${held ? (code ? "4" : "5") : second ? (code ? "7" : "6") : code ? "c" : "b"}${String(latency).padStart(3, "0")}`, r = await rig({ account, built: true });
  try {
    const b = await r.tab(1); // (the account's other device, with a file of its own)
    await b.ev(`${W}.putFile("/other.txt", new TextEncoder().encode("of the account")).then(() => true)`);
    await b.until(`(${PLACE}).line === "saved"`, 30000);
    const cookie = await r.h.signIn(account), one = await r.devices[0].tab();
    let a = one;
    r.origins[0].session("");
    const go = async () => { await a.send("Page.navigate", { url: r.origins[0].origin + "/agents/?ui=next&chat&speed=20" }); await a.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000); };
    await a.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await go();
    await a.ev(code ? `${W}.putFile("/mine.py", new TextEncoder().encode("one = 1\\ntwo = 2")).then(() => true)` : `${W}.create("/mine.ipynb", { content: { mode: "python", cells: [{ id: "c1", type: "code", code: "one = 1" }, { id: "c2", type: "code", code: "two = 2" }] } }).then(() => true)`);
    // (others beside it, so the move takes its time)
    for (let i = 0; i < 12; i++) await a.ev(`${W}.putFile("/f${i}.txt", new TextEncoder().encode("f${i}")).then(() => true)`);
    await a.ev(`(localStorage.setItem("test-my-files-key", ${J(PASS)}), true)`);
    // the account comes in
    r.origins[0].session(cookie);
    if (second) { await go(); a = await r.devices[0].tab(); await a.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); }
    if (held) { await a.send("Page.enable", {}); await a.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const B = BroadcastChannel; window.BroadcastChannel = class extends B { constructor(n) { super(n); if (n === "sb-pane-files") Object.defineProperty(this, "onmessage", { set(f) { this.addEventListener("message", (e) => setTimeout(() => f.call(this, e), ${held})); } }); } }; }` }); }
    for (const t of new Set([one, a])) { await t.send("Network.enable", {}); await t.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 }); }
    if (second) await one.send("Page.reload");
    await go();
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "${NAME}")`;
    await a.until(`!!${row}`, 20000);
    await a.ev(`(${row}.click(), true)`);
    if (code) {
      const edit = `[...document.querySelectorAll("#artifacts .mode-toggle")].find((x) => x.checkVisibility() && x.textContent.endsWith("Edit"))`;
      await a.until(`!!${edit}`, 20000); await a.ev(`(${edit}.click(), true)`);
    }
    await a.until(`!!${CELL}?.checkVisibility({ visibilityProperty: true })`, 40000);
    await a.ev(`(() => { window.cell = ${CELL}; cell.focus(); cell.setSelectionRange(cell.value.length, cell.value.length); return true; })()`);
    const early = await a.ev(`${W}.stat("/${NAME}").then((e) => !!e)`);
    const moved = `${W}.list("/", { recursive: true }).then((l) => l.find((e) => /^\\/Files from before you signed in, [^/]*\\/mine\\.(ipynb|py)$/.test(e.path))?.path ?? "")`;
    let words = 0, to = "", since = 0, kept = true;
    for (const t0 = Date.now(); since < 25 && Date.now() - t0 < 40000; words++) {
      for (const k of ` w${words}`) { await a.send("Input.dispatchKeyEvent", { type: "keyDown", text: k, key: k, unmodifiedText: k }); await a.send("Input.dispatchKeyEvent", { type: "keyUp", key: k }); }
      kept &&= await a.ev(`document.activeElement === window.cell && window.cell.isConnected && !window.cell.readOnly`);
      if (to) since++; else to = await a.ev(moved);
      await sleep(40);
    }
    const all = (s) => Array.from({ length: words }, (_, i) => i).filter((i) => !new RegExp(` w${i}(?!\\d)`).test(s ?? ""));
    ok(early && !!to && words > 25, `${at}: typed in from before it was moved till after`, { early, to, words });
    ok(kept, `${at}: the keyboard's place stays in the cell, which goes on being the one that is typed in`);
    const missing = async (P) => all((await P.ev(TEXTS))[to]);
    let left = null;
    for (const t0 = Date.now(); Date.now() - t0 < 15000 && (left = await missing(a)).length; ) await sleep(200);
    ok(!left.length, `${at}: every word is in the file where it is now`, left);
    const pane = `document.querySelector("#artifacts").innerText`, says = await a.ev(pane);
    ok(says.includes(to.slice(1, to.lastIndexOf("/"))) && !/isn.t saved|Open it|Save as a copy|Not saved/.test(says), `${at}: its tab says where it is, and nothing asks for anything`, says.slice(0, 400));
    for (const t0 = Date.now(); Date.now() - t0 < 20000 && (left = await missing(b)).length; ) await sleep(300);
    ok(!left.length, `${at}: …and on the account's other device`, left);
    await go();
    const shown = `(${CELL}?.value ?? "") + ${pane}`;
    await a.until(`(${shown}).includes(" w${words - 1}")`, 20000).catch(() => {});
    const again = await a.ev(shown);
    ok(!all(again).length, `${at}: …and it is open again after a reload, with all of them`, again);
  } catch (e) { ok(false, `${at}: the run threw: ${String(e?.stack ?? e).slice(0, 500)}`); } finally { await r.close(); }
}

// (what a page asks of the account's Cloud waits till a page here says so: its files can't be moved before)
const HOLD = `{ const F = window.fetch; window.fetch = async (...a) => { if (String(a[0]?.url ?? a[0]).includes("/api/cloud/")) while (!localStorage.getItem("test-cloud-answers")) await new Promise((f) => setTimeout(f, 20)); return F(...a); }; }`;
const holds = async (t) => { await t.send("Page.enable", {}); await t.send("Page.addScriptToEvaluateOnNewDocument", { source: HOLD }); return t; };
/** The account has a /mine.py of its own. `read`: open only to read as it's moved, in two tabs; else typed in, then a pause. */
async function sameName(latency, read) {
  const at = `the account has one of that name, ${read ? "open to read" : "a pause"}, ${latency} ms`, account = `a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1${read ? "d" : "e"}${String(latency).padStart(3, "0")}`, r = await rig({ account, built: true });
  const CELL = `document.querySelector("#artifacts textarea.code-edit")`, THEIRS = "one = 1\ntwo = 2 # plan A\nthree = 3\n", MINE = "one = 1\ntwo = 2";
  const EDIT = `[...document.querySelectorAll("#artifacts .mode-toggle")].find((x) => x.checkVisibility() && x.textContent.endsWith("Edit"))`, pane = `document.querySelector("#artifacts").innerText`;
  try {
    const b = await r.tab(1);
    await b.ev(`${W}.putFile("/mine.py", new TextEncoder().encode(${J(THEIRS)})).then(() => true)`);
    await b.until(`(${PLACE}).line === "saved"`, 30000);
    const cookie = await r.h.signIn(account), a = await r.devices[0].tab();
    r.origins[0].session("");
    const go = async (t) => { await t.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); await t.send("Page.navigate", { url: r.origins[0].origin + "/agents/?ui=next&chat&speed=20" }); await t.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000); };
    const show = async (t) => { const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "mine.py")`; await t.until(`!!${row}`, 20000); await t.ev(`(${row}.click(), true)`); await t.until(`!!${EDIT}`, 20000); };
    // (a tab whose file was still being read as it was moved has it open anew, by then as the other tab left it: edited)
    const edit = async (t) => { await t.until(`!!(${EDIT} || ${CELL})`, 20000); await t.ev(`(${CELL} || ${EDIT}.click(), true)`); await t.until(`!!${CELL}?.checkVisibility({ visibilityProperty: true })`, 20000); await t.ev(`(() => { window.cell = ${CELL}; cell.focus(); cell.setSelectionRange(cell.value.length, cell.value.length); return true; })()`); };
    const type = async (t, words) => { for (const k of words) { await t.send("Input.dispatchKeyEvent", { type: "keyDown", text: k, key: k, unmodifiedText: k }); await t.send("Input.dispatchKeyEvent", { type: "keyUp", key: k }); } };
    const texts = async (t) => t.ev(TEXTS);
    await go(a);
    await a.ev(`${W}.putFile("/mine.py", new TextEncoder().encode(${J(MINE)})).then(() => true)`);
    for (let i = 0; i < 12; i++) await a.ev(`${W}.putFile("/f${i}.txt", new TextEncoder().encode("f${i}")).then(() => true)`);
    await a.ev(`(localStorage.setItem("test-my-files-key", ${J(PASS)}), true)`);
    r.origins[0].session(cookie);
    const tabs = [await holds(a)];
    if (read) { await go(a); tabs.push(await holds(await r.devices[0].tab())); }
    for (const t of tabs) { await t.send("Network.enable", {}); await t.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 }); }
    // (both tabs have it open while it is where it was made)
    await Promise.all(tabs.map((t) => go(t)));
    await Promise.all(tabs.map((t) => show(t)));
    const early = await a.ev(`${W}.read("/mine.py").then((x) => new TextDecoder().decode(x.content) === ${J(MINE)}, () => false)`);
    if (!read) { await edit(a); await type(a, " BEFORE"); }
    await a.ev(`(localStorage.setItem("test-cloud-answers", "1"), true)`);
    let to = "", all = {};
    for (const t0 = Date.now(); Date.now() - t0 < 40000; await sleep(100)) { all = await texts(a); to = Object.keys(all).find((p) => /^\/Files from before you signed in, [^/]*\/mine\.py$/.test(p)) ?? ""; if (to && all["/mine.py"] === THEIRS) break; }
    ok(early && !!to && all["/mine.py"] === THEIRS, `${at}: open from before it was moved till the account's own is there too`, { early, all });
    await sleep(1500);
    if (!read) ok(await a.ev(`document.activeElement === window.cell && window.cell.isConnected && window.cell.value === ${J(MINE + " BEFORE")} && window.cell.selectionStart === window.cell.value.length`), `${at}: the text stays the one that was open, the keyboard's place in it`, await a.ev(`window.cell.value`));
    let want = MINE + (read ? "" : " BEFORE");
    for (const [i, t] of tabs.entries()) {
      if (read) { await t.until(`${pane}.includes(${J(want.split("\n")[1])})`, 10000).catch(() => {}); await edit(t); }
      await type(t, ` AFTER${i}`);
      want += ` AFTER${i}`;
      for (const t0 = Date.now(); Date.now() - t0 < 15000 && (all = await texts(a))[to] !== want; ) await sleep(200);
      ok(all[to] === want && all["/mine.py"] === THEIRS && Object.keys(all).length === 2, `${at}: what is typed ${i ? "in a second tab " : ""}after it goes into the file that was open, and into no other`, all);
      const says = await t.ev(`({ pane: ${pane}, address: document.querySelector("#artifacts .place-copy")?.title })`), dir = to.slice(1, to.lastIndexOf("/"));
      ok(says.pane.includes(dir) && !!says.address?.includes("before") && !/Not saved/.test(says.pane), `${at}: …${i ? "that tab" : "its tab"} says where it is, and so does its address`, says);
    }
    for (const t0 = Date.now(); Date.now() - t0 < 20000 && (all = await texts(b))[to] !== want; ) await sleep(300);
    ok(all[to] === want && all["/mine.py"] === THEIRS, `${at}: …and so they are on the account's other device`, all);
    await go(a);
    const now = `(${CELL}?.value ?? "") + ${pane}`;
    await a.until(`(${now}).includes(${J(want.split("\n")[1])})`, 20000).catch(() => {});
    ok((await a.ev(now)).includes(want.split("\n")[1]), `${at}: …and it is what's open after a reload`, await a.ev(now));
  } catch (e) { ok(false, `${at}: the run threw: ${String(e?.stack ?? e).slice(0, 500)}`); } finally { await r.close(); }
}
/** The account has a file of its own of the same name. A second tab types while its file is moved, and then the account's is opened
 *  from Files there; and a link in a moved Markdown file, whose `notes.txt` the account has one of as well (`home`: in the second of
 *  two tabs, both on Home). */
async function sameNameOpened(name, latency, home = false, tries = 0) {
  const md = name.endsWith(".md"), at = `the account has one of that name, ${md ? `a link in a Markdown file${home ? " in a second tab's Home" : ""}` : `${name} in a second tab`}, ${latency} ms`, account = `a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1${home ? "c" : md ? "8" : "9"}${String(latency).padStart(3, "0")}`, r = await rig({ account, built: true });
  const CELL = `[...document.querySelectorAll("#artifacts textarea.code-edit")].find((x) => x.checkVisibility())`, EDIT = `[...document.querySelectorAll("#artifacts .mode-toggle")].find((x) => x.checkVisibility() && x.textContent.endsWith("Edit"))`, pane = `document.querySelector("#artifacts").innerText`;
  const texts = (t) => t.ev(textsOf("mine|notes", "new TextDecoder().decode(c)"));
  const put = (t, path, text) => t.ev(`${W}.putFile(${J(path)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const mine = md ? { "/mine.md": "Look at [Notes](notes.txt)", "/notes.txt": "Local notes" } : { ["/" + name]: "a draft" }, theirs = md ? { "/notes.txt": "Account notes" } : { ["/" + name]: "Account original" };
  try {
    const b = await r.tab(1);
    for (const p in theirs) await put(b, p, theirs[p]);
    await b.until(`(${PLACE}).line === "saved"`, 30000);
    const cookie = await r.h.signIn(account), a = await r.devices[0].tab();
    r.origins[0].session("");
    const go = async (t) => { await t.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); await t.send("Page.navigate", { url: r.origins[0].origin + `/agents/?ui=next${home ? "" : "&chat"}&speed=20` }); await t.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000); };
    const open = async (t, path) => { const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.dataset.path === ${J(path)})`; await t.until(`!!${row}`, 20000); await t.ev(`(${row}.click(), true)`); };
    const edit = async (t, text) => { const it = `(${CELL}?.value ?? "").includes(${J(text)})`; await t.until(`${it} || !!${EDIT} && ${pane}.includes(${J(text)})`, 20000); await t.ev(`(${it} || ${EDIT}.click(), true)`); await t.until(it, 20000); await t.ev(`(() => { const c = ${CELL}; c.focus(); c.setSelectionRange(c.value.length, c.value.length); return true; })()`); };
    const type = async (t, words) => { for (const k of words) { await t.send("Input.dispatchKeyEvent", { type: "keyDown", text: k, key: k, unmodifiedText: k }); await t.send("Input.dispatchKeyEvent", { type: "keyUp", key: k }); } };
    await go(a);
    for (const p in mine) await put(a, p, mine[p]);
    for (let i = 0; i < 12; i++) await put(a, `/f${i}.txt`, `f${i}`);
    await a.ev(`(localStorage.setItem("test-my-files-key", ${J(PASS)}), true)`);
    r.origins[0].session(cookie);
    const t = md && !home ? a : (await go(a), await r.devices[0].tab()), first = Object.keys(mine)[0];
    for (const x of new Set([a, t])) { await x.send("Network.enable", {}); await x.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 }); }
    await Promise.all([...new Set([a, t])].map(async (x) => { await go(x); await open(x, first); }));
    // (moved before both had it open: not what this is about. With a slower network, then)
    if (!md) await edit(t, "a draft").catch(() => {});
    // (one look for both: what is asked here is what the row says of it below)
    const saw = await texts(a), early = saw[first] === mine[first];
    if (tries < 3 && (!early || (!md && !(await t.ev(`(${CELL}?.value ?? "").includes("a draft")`))))) { console.log(`     (${at}: moved too soon, again)  ${J(saw)}`); return await sameNameOpened(name, latency + 130, home, tries + 1); }
    let all = saw, words = "", dir = "", kept = true;
    const here = (l) => Object.keys(l).find((p) => /^\/Files from before you signed in, [^/]*\/mine\./.test(p)) ?? "", there = Object.keys(theirs)[0];
    for (let t0 = Date.now(), n = 0, after = 0; Date.now() - t0 < 40000 && after < 10; n++) {
      if (!md) { await type(t, ` w${n}`); words += ` w${n}`; } else await sleep(60);
      all = await texts(a);
      if (here(all) && all[there] === theirs[there]) after++;
      if (!md) kept &&= await t.ev(`!!document.activeElement?.matches("#artifacts textarea.code-edit")`);
    }
    const to = here(all);
    dir = to.slice(0, to.lastIndexOf("/"));
    ok(early && !!to && all[there] === theirs[there], `${at}: open from before it was moved till the account's own is there too`, { early, saw, all });
    if (!md) ok(kept, `${at}: it stays open, and the keyboard's place in it`);
    await sleep(2500);
    if (md) { await t.until(`!!document.querySelector("#artifacts a[href='notes.txt']")`, 10000); await t.ev(`(document.querySelector("#artifacts a[href='notes.txt']").click(), true)`); }
    else await open(t, there);
    const was = md ? "Local notes" : "Account original";
    await edit(t, was).catch(() => {});
    await type(t, " NEXT");
    const want = md ? { [to]: mine[first], [dir + "/notes.txt"]: "Local notes NEXT", [there]: theirs[there] } : { [to]: mine[first] + words, [there]: "Account original NEXT" };
    const same = () => Object.keys(all).length === Object.keys(want).length && Object.keys(want).every((p) => all[p] === want[p]);
    for (const t0 = Date.now(); Date.now() - t0 < 10000 && (all = await texts(a), !same()); ) await sleep(200);
    ok(same(), md ? `${at}: opens the file beside it, not the account's, and what is typed goes there` : `${at}: the account's own opened from Files is the one shown, and what is typed goes there; the draft has its own words`, Object.fromEntries([...new Set([...Object.keys(want), ...Object.keys(all)])].map((p) => [p, [want[p]?.slice(-24), all[p]?.slice(-24)]])));
  } catch (e) { ok(false, `${at}: the run threw: ${String(e?.stack ?? e).slice(0, 500)}`); } finally { await r.close(); }
}
/** A notebook with words not saved yet, let go of by its tab: however that comes, they are in its file, in a copy, or offered. (A
 *  message of a move that it can't go along with: to another kind of file.) */
async function letGoOf(how) { for (let i = 0; (await letGoOnce(how, i < 5)) === "again"; i++); }
async function letGoOnce(how, mayAgain) {
  const at = `let go of while typed in, ${how}`, r = await rig({ account: `a9f1a9f1-0001-4a9f-8a9f-a9f1a9f13${how.length.toString().padStart(3, "0")}`, built: true });
  const CELL = `[...document.querySelectorAll("#artifacts .cell textarea")].find((t) => t.value.startsWith("two"))`;
  try {
    r.origins[0].session("");
    const a = await r.devices[0].tab();
    await a.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await a.send("Page.navigate", { url: r.origins[0].origin + "/agents/?ui=next&chat&speed=20" }); await a.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    await a.ev(`${W}.create("/mine.ipynb", { content: { mode: "python", cells: [{ id: "c1", type: "code", code: "one = 1" }, { id: "c2", type: "code", code: "two = 2" }] } }).then(() => true)`);
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "mine.ipynb")`;
    await a.until(`!!${row}`, 20000); await a.ev(`(${row}.click(), true)`);
    await a.until(`!!${CELL}?.checkVisibility({ visibilityProperty: true })`, 40000);
    await sleep(1500);
    // (typed and the file removed at once: a save that came between the two would have the words, and they'd go with the file)
    const gone = how !== "saved here";
    await a.ev(`(async () => { const c = ${CELL}; c.focus(); c.setRangeText(" KEEP THESE", c.value.length, c.value.length, "end"); c.dispatchEvent(new InputEvent("input", { bubbles: true, data: "E", inputType: "insertText" }));
      ${gone ? `await ${W}.remove("/mine.ipynb");` : ""} return true; })()`);
    if (gone) {
      await a.until(`document.querySelector("#artifacts").innerText.includes("isn't saved anymore")`, 10000);
      // (on a slow machine the save comes before the page sees the file gone, and the words are in the file in Trash: again, then)
      if (mayAgain && (await a.ev(`(async () => { for (const e of await ${W}.list("/Trash", { recursive: true })) if (JSON.stringify(await ${W}.contents(e)).includes("KEEP THESE")) return true; return false; })()`))) { console.log(`     (${at}: saved before it was gone, again)`); return "again"; }
      if (how === "nowhere to keep it" || how === "a close that couldn't keep it before") await a.ev(`(window.make = [${W}.create, ${W}.createCopyOf], ${W}.create = ${W}.createCopyOf = () => Promise.reject(new Error("no room")), true)`);
    }
    // (closed, and it couldn't be kept: it stays, its bar says so; then there is room again)
    if (how === "a close that couldn't keep it before") {
      await a.ev(`(document.querySelector("#artifacts .tab-x").click(), true)`);
      await a.until(`document.querySelector("#artifacts").innerText.includes("Close without keeping")`, 15000);
      await a.ev(`([${W}.create, ${W}.createCopyOf] = window.make, true)`);
    }
    const before = await a.ev(TEXTS);
    ok(!JSON.stringify(before).includes("KEEP THESE"), `${at}: not in any file before`, before);
    await a.ev(`(() => { const c = new BroadcastChannel("sb-pane-files"); for (const owner of [null, "", undefined]) c.postMessage({ from: { place: "browser", path: "/mine.ipynb" }, to: { place: "browser", path: "/mine.py" }, owner }); return true; })()`);
    const said = `document.querySelector("#kept-said")?.innerText ?? ""`;
    let all = {};
    if (how === "nowhere to keep it") {
      ok(await a.until(`(${said}).includes("Download a copy")`, 10000).then(() => true, () => false), `${at}: it says so, and offers them as a file`, await a.ev(said));
      // (the file itself, as the button gives it)
      const file = await a.ev(`(async () => { let b = null; const make = URL.createObjectURL; URL.createObjectURL = (x) => { b = x; return make.call(URL, x); };
        [...document.querySelectorAll("#kept-said button")].find((x) => x.textContent === "Download a copy")?.click(); for (let i = 0; i < 100 && !b; i++) await new Promise((r) => setTimeout(r, 50)); URL.createObjectURL = make; return b ? await b.text() : ""; })()`);
      let cells = []; try { cells = JSON.parse(file).cells.map((c) => [c.source].flat().join("")); } catch {}
      ok(cells.join("|") === "one = 1|two = 2 KEEP THESE", `${at}: and that file has the words`, cells.length ? cells : String(file).slice(0, 200));
    } else {
      const to = how === "saved here" ? "/mine.ipynb" : "/mine (copy).ipynb";
      for (const t0 = Date.now(); Date.now() - t0 < 10000 && !(all = await a.ev(TEXTS))[to]?.includes("KEEP THESE"); ) await sleep(100);
      ok(all[to]?.includes("KEEP THESE") && Object.values(all).filter((x) => x.includes("KEEP THESE")).length === 1, `${at}: the words are in ${to}, and only there`, all);
      if (how !== "saved here") ok((await a.ev(said)).includes("(copy).ipynb"), `${at}: and it says where`, await a.ev(said));
    }
  } catch (e) { ok(false, `${at}: the run threw: ${String(e?.stack ?? e).slice(0, 500)}`); } finally { await r.close(); }
}
/** A .tex typed in, and another tab says it has another kind of name now: its editor isn't let go of before it has written. */
async function texLetGo() {
  const at = "a LaTeX file typed in, let go of by another tab's word", r = await rig({ account: "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f14001", built: true });
  try {
    r.origins[0].session("");
    const a = await r.devices[0].tab();
    await a.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await a.send("Page.navigate", { url: r.origins[0].origin + "/agents/?ui=next&chat&speed=20" }); await a.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    await a.ev(`${W}.putFile("/mine.tex", new TextEncoder().encode("\\\\documentclass{article}\\n\\\\begin{document}\\nx\\n\\\\end{document}\\n")).then(() => true)`);
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "mine.tex")`, SRC = `document.querySelector("#artifacts iframe")?.contentDocument?.querySelector(".tex-src")`;
    await a.until(`!!${row}`, 20000); await a.ev(`(${row}.click(), true)`);
    await a.until(`${SRC}?.value.includes("documentclass")`, 60000);
    await sleep(1500);
    await a.ev(`(() => { const c = ${SRC}; c.focus(); c.setRangeText("KEEP THESE ", 0, 0, "end"); c.dispatchEvent(new InputEvent("input", { bubbles: true, data: "x", inputType: "insertText" }));
      const m = new BroadcastChannel("sb-pane-files"); window.told = m; for (const owner of [null, "", undefined]) m.postMessage({ from: { place: "browser", path: "/mine.tex" }, to: { place: "browser", path: "/mine.txt" }, owner }); return true; })()`);
    let all = {};
    for (const t0 = Date.now(); Date.now() - t0 < 15000 && !(all = await a.ev(TEXTS))["/mine.tex"]?.includes("KEEP THESE"); ) await sleep(100);
    ok(all["/mine.tex"]?.includes("KEEP THESE"), `${at}: the words are in its file`, all);
  } catch (e) { ok(false, `${at}: the run threw: ${String(e?.stack ?? e).slice(0, 500)}`); } finally { await r.close(); }
}
// (by hand, some of them alone: ROWS=1,2)
const groups = [
  () => [typing(0), typing(400), typing(20, true)],
  () => [typing(100, false, true, 700), typing(100, true, true, 700), letGoOf("saved here")],
  () => [letGoOf("its file gone"), letGoOf("nowhere to keep it"), letGoOf("a close that couldn't keep it before"), texLetGo()],
  () => [typing(400, false, true), typing(400, true, true)],
  () => [sameName(20, false), sameName(400, false), sameName(20, true), sameName(400, true)],
  () => [sameNameOpened("mine.py", 20), sameNameOpened("mine.txt", 400), sameNameOpened("mine.md", 20), sameNameOpened("mine.md", 400), sameNameOpened("mine.md", 20, true), sameNameOpened("mine.md", 400, true)],
];
const only = process.env.ROWS?.split(",").map(Number);
for (const [i, g] of groups.entries()) if (!only || only.includes(i)) await Promise.all(g());
done();
