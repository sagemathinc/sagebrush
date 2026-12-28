// ci: web-hosts.1 order=71 runner=bun chrome
// The file in front beside each chat. SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-pane-tab.mjs
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-pane-tab", { ms: 20 }, async (K) => {
  const { ev, ok, until, press, seen } = K;
  for (const name of ["one.py", "two.py"]) writeFileSync(join(K.home, name), "print(42)");
  const H = K.host("lab"), b = H.chats.create("claude", "Other chat").id;
  const c = H.chats.create("claude", "Before the list").id;
  await K.pair(H);
  const a = await K.chat(H);
  await K.say("Compare the two files.");
  await until('document.querySelector("#log").innerText.includes("stub reply")');
  const show = async (id) => {
    const row = `document.querySelector('#threads .thread[data-thread="${id}"]')`;
    await until(`!!${row}`); await press(row);
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}"`);
  };
  const tab = 'document.querySelector("#artifacts .tab.on")?.dataset.tab';
  const first = `${tab}?.endsWith("/one.py")`;
  const open = async (name) => {
    const row = `document.querySelector('#side-files-body .ft-row[data-path="/${name}"]')`;
    await until(`!!${row}`);
    await ev(`${row}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await until(`${tab}?.endsWith("/${name}")`);
  };
  const load = (id) => K.go(`${K.origin}/agents/?chat=${id}&speed=25`);
  await open("one.py"); await open("two.py");
  const pick = async () => { await press('document.querySelector("#artifacts .tab")'); await until(first); };
  await pick(); await show(b); await show(a);
  ok("PT-return", await ev(first), "the file chosen is in front when the chat is shown again");
  await pick(); await load(a);
  await until('document.querySelectorAll("#artifacts .tab").length === 2');
  ok("PT-reload", await ev(first), "after a reload its first tab is still in front");
  await show(b); await open("one.py"); await load(b);
  ok("PT-empty", await seen(first), "a file opened before the first message is there on reload");
  // A returning page has the cached list and can open a file before the
  // host has named its working folder.
  const call = VerbTable.prototype.call;
  let release, asked = false;
  const wait = new Promise(r => { release = r; });
  VerbTable.prototype.call = async function (name, ...args) {
    if (name === "chat.list") { asked = true; await wait; }
    return call.call(this, name, ...args);
  };
  try {
    await load(a);
    await show(c);
    await open("two.py");
    await K.send("Page.navigate", { url: "about:blank" });
    await until('location.href === "about:blank"');
  } finally {
    VerbTable.prototype.call = call;
    release();
  }
  await load(c);
  ok("PT-early", asked && await seen(`${tab}?.endsWith("/two.py")`), "a file opened before the host lists the empty chat is there on reload");

  // Let the host answer, then release the cached files after the one-second wait.
  const { identifier } = await K.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const q = get.call(this, key), tx = this.transaction;
      if (this.name === "chats" && tx.db.name === "sagebrush-host-chats-v1" && tx.mode === "readonly") {
        const setter = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete").set;
        Object.defineProperty(tx, "oncomplete", { set(f) {
          setter.call(tx, () => {
            window.kept = JSON.parse(q.result?.json ?? "null")?.artifacts.length;
            window.releaseRead = () => f.call(tx);
          });
        } });
      }
      return q;
    };` });
  try {
    for (const [id, count] of [[a, 2], [b, 1]]) {
      await load(id);
      await until(`window.kept === ${count}`);
      await K.sleep(1200);
      const replied = id === b || await seen('document.querySelector("#log").innerText.includes("stub reply")');
      await ev("window.releaseRead()");
      ok(id === a ? "PT-late" : "PT-late-empty", replied && await seen(first, 5000), "the file comes back when the delayed copy arrives");
    }
    await load(b);
    await until("window.kept === 1");
    await K.sleep(1200);
    await open("two.py");
    await ev("window.releaseRead()");
    const both = await seen('document.querySelectorAll("#artifacts .tab").length === 2', 5000);
    ok("PT-late-choice", both && await ev(`${tab}?.endsWith("/two.py")`), "the late copy leaves a newer choice in front");
  } finally { await K.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); }

  // The page may go before the delayed save. Check what actually committed
  // in this page, independently of whether pagehide gets to finish a write.
  const fresh = H.chats.create("claude", "New chat").id;
  await load(a);
  await ev(`(() => {
    const later = window.setTimeout, put = IDBObjectStore.prototype.put;
    window.setTimeout = (f, ms, ...args) => later(f, ms === 1000 ? 30000 : ms, ...args);
    IDBObjectStore.prototype.put = function (row, ...args) {
      if (this.name === "chats" && row?.chat === "${fresh}") {
        const t = JSON.parse(row.json);
        if (t.artifacts.some(a => !t.closed?.includes(a.id)))
          this.transaction.addEventListener("complete", () => { window.fileKept = true; });
      }
      return put.call(this, row, ...args);
    };
  })()`);
  await show(fresh); await open("one.py");
  const kept = await seen("window.fileKept === true", 2500);
  await ev(`(document.querySelector('#artifacts [data-close]').click(), true)`);
  await until(`!document.body.classList.contains('has-artifact')`);
  await ev(`(window.fileKept = false, document.querySelector('#arts-top').click(), true)`);
  await press('document.querySelector("dialog.arts-dlg[open] .arts-item")');
  ok("PT-reopen", await seen(first) && await seen("window.fileKept === true", 2500), "All artifacts keeps the reopened tab before the delayed save");
  await load(fresh);
  ok("PT-leave", kept && await seen(first), "a new tab is kept before the delayed save and is there after reload");
});
