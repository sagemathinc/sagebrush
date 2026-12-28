// ci: web-sync.12 order=144 chrome
// A notebook, or a code file, open beside the chat, made before anybody signed in here, as the first account comes in and has files in Cloud
// (my-files-first.ts): it's moved into the folder "Files from before you signed in, …" while the person types in it. On the
// built Agents page, in headless Chromiums, against the real /api/cloud/v1 in Miniflare; the notebook with no delay of the
// network, and with 400 ms: its tab goes along, it's never closed nor locked, the keyboard's place stays in it, and every word typed is in the
// file, there on the account's other device too, and shown again after a reload.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-agents-first-files.mjs
import { checks, PASS, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", sleep = (ms) => new Promise((f) => setTimeout(f, ms));
const TEXTS = `(async () => { const out = {}; for (const e of await ${W}.list("/", { recursive: true })) if (/mine/.test(e.path)) { const c = (await ${W}.read(e.path)).content; out[e.path] = c instanceof Uint8Array ? new TextDecoder().decode(c) : JSON.stringify(c); } return out; })()`;

async function typing(latency, code = false) {
  const CELL = code ? `document.querySelector("#artifacts textarea.code-edit")` : `[...document.querySelectorAll("#artifacts .cell textarea")].find((t) => t.value.startsWith("two"))`, NAME = code ? "mine.py" : "mine.ipynb";
  const at = `${code ? "a code file, " : ""}${latency} ms`, account = `a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1${code ? "c" : "b"}${String(latency).padStart(3, "0")}`, r = await rig({ account, built: true });
  try {
    const b = await r.tab(1); // (the account's other device, with a file of its own)
    await b.ev(`${W}.putFile("/other.txt", new TextEncoder().encode("of the account")).then(() => true)`);
    await b.until(`(${PLACE}).line === "saved"`, 30000);
    const cookie = await r.h.signIn(account), a = await r.devices[0].tab();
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
    await a.send("Network.enable", {});
    await a.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });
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
await Promise.all([typing(0), typing(400), typing(20, true)]);
done();
