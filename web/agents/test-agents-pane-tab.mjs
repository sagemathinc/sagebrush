// ci: web-hosts.1 order=71 runner=bun chrome
// The file in front beside each chat. SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-pane-tab.mjs
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { connectCDP } from "../board/find-test-cdp.mjs";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-pane-tab", { ms: 20 }, async (K) => {
  const { ev, ok, until, press, seen } = K;
  for (const name of ["one.py", "two.py", "three.py", "away.py", "trash.py", "last.py", "remove.py", "rename.py", "kshut.py", "kgone.py", "kaway.py"]) writeFileSync(join(K.home, name), "print(42)");
  const H = K.host("lab", { work: K.home }), b = H.chats.create("claude", "Other chat").id;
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

  // A cached chat's messages are there, but its host hasn't named its folder yet.
  const prior = VerbTable.prototype.call;
  let unblock, held = false;
  const blocked = new Promise(r => { unblock = r; });
  VerbTable.prototype.call = async function (name, ...args) {
    if (name === "chat.list") { held = true; await blocked; }
    return prior.call(this, name, ...args);
  };
  try {
    await load(a);
    await until('document.querySelector("#log").innerText.includes("stub reply")');
    await open("three.py");
    await K.send("Page.navigate", { url: "about:blank" });
    await until('location.href === "about:blank"');
  } finally {
    VerbTable.prototype.call = prior;
    unblock();
  }
  await load(a);
  ok("PT-early-message", held && await seen(`${tab}?.endsWith("/three.py")`, 4000), "a file opened before the list arrives stays with a chat that has messages");

  const files = await K.chat(H);
  await K.say("Files to rename");
  await until('document.querySelector("#log").innerText.includes("stub reply")');
  await open("away.py"); await open("two.py");
  const action = async (label, name) => {
    const row = `document.querySelector('#side-files-body .ft-row[data-path="/${name}"]')`;
    await until(`!!${row}`);
    await ev(`${row}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    await press(`[...document.querySelectorAll('.ft-menu button')].find(x => x.firstElementChild.textContent === "${label}")`);
  };
  const renameRow = async (name, next) => {
    await action("Rename", name);
    await until('!!document.querySelector(".ft-input")');
    await ev('document.querySelector(".ft-input").select()');
    await K.send("Input.insertText", { text: next });
    for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await until(`!!document.querySelector('#side-files-body .ft-row[data-path="/${next}"]')`);
  };
  const rename = async (name, next) => { await renameRow(name, next); await until(`!!document.querySelector('#artifacts .tab[data-tab$="/${next}"]')`); };
  // Each tab has a different file in front. The second tab learns the new path on reload.
  const url = `${K.origin}/agents/?chat=${files}&speed=22`;
  const target = await (await fetch(`http://127.0.0.1:${K.cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
  const other = await connectCDP(target.webSocketDebuggerUrl);
  const there = async (expression) => (await other.send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
  // (asked as the page reloads, the browser answers that it went: then it's asked again)
  const visible = async (expr) => {
    for (let i = 0; i < 100; i++) { if (await there(expr).catch((e) => { if (!/navigated or closed/.test(e.message)) throw e; })) return true; await K.sleep(100); }
    return false;
  };
  try {
    // (as wide as the first: in a narrow window the chat is in front of its files)
    await other.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await other.send("Page.navigate", { url });
    const file = `document.querySelector('#side-files-body .ft-row[data-path="/away.py"]')`;
    if (!await visible(`!!${file} && document.querySelector("#threads .thread.on")?.dataset.thread === "${files}"`)) throw Error("second chat");
    await there(`${file}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    if (!await visible(`${tab}?.endsWith("/away.py") && document.querySelectorAll("#artifacts .tab").length === 2`)) throw Error("choose one");
    await K.send("Page.bringToFront");
    await rename("away.py", "moved.py");
    const follows = await visible(`${tab}?.endsWith("/moved.py")`);
    await there("window.beforeReload = true");
    await other.send("Page.reload");
    if (!await visible("!window.beforeReload && document.readyState === 'complete'")) throw Error("second reload");
    const moved = await visible(`${tab}?.endsWith("/moved.py")`);
    ok("PT-renamed", follows && moved && await ev(`${tab}?.endsWith("/two.py")`), "the second browser tab follows the rename through reload, the first keeps its own selection");

    // The other tab has only two files. Hearing of a move must not write
    // that older list over the three files now open in the first tab.
    for (const remove of [false, true]) {
      const name = remove ? "remove.py" : "rename.py";
      await other.send("Page.navigate", { url: "about:blank" });
      if (!await visible('location.href === "about:blank"')) throw Error("leaving the previous chat");
      const id = await K.chat(H);
      await K.send("Page.bringToFront");
      await K.say("Compare " + name);
      await until('document.querySelector("#log").innerText.includes("stub reply")');
      await open(name); await open("two.py");

      await other.send("Page.navigate", { url: `${K.origin}/agents/?chat=${id}&speed=22` });
      const select = remove ? "two.py" : name;
      const row = `document.querySelector('#side-files-body .ft-row[data-path="/${select}"]')`;
      const choice = `document.querySelector('#artifacts .tab[data-tab$="/${select}"]')`;
      if (!await visible(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}" && !!(${choice} || ${row})`)) throw Error("other chat");
      await there(`${choice} ? ${choice}.click() : ${row}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
      if (!await visible(`${tab}?.endsWith("/${select}") && document.querySelectorAll("#artifacts .tab").length === 2`)) throw Error("other selection");
      // Let the ordinary save of the second chat settle first.
      await K.sleep(1600);
      await K.send("Page.bringToFront");
      await open("three.py");
      if (remove) await action("Delete", "remove.py");
      else await rename(name, "newone.py");
      await K.sleep(3000);
      const tabs = '[...document.querySelectorAll("#artifacts .tab")].map(b => b.dataset.tab.split("/").pop()).sort()';
      if (remove) ok("PT-heard-close", await visible(`JSON.stringify(${tabs}) === '["two.py"]'`), "the second tab closes the deleted file as soon as it hears", await there(tabs));
      await load(id);
      const want = remove ? ["three.py", "two.py"] : ["newone.py", "three.py", "two.py"];
      ok(remove ? "PT-heard-delete" : "PT-heard-rename", await seen(`JSON.stringify(${tabs}) === '${JSON.stringify(want)}'`, 4000),
        "the other tab hears of a " + (remove ? "deletion" : "rename") + " without forgetting the third file on reload", await ev(tabs));
    }
    // Moved, or deleted, from another chat, in a page that hasn't opened the first: only its kept copy follows.
    for (const [how, names, want] of [["closed", ["kshut.py", "two.py"], ["two.py"]], ["deleted", ["kgone.py", "two.py"], ["two.py"]], ["twice", ["kaway.py", "two.py"], ["kend.py", "two.py"]]]) {
      await other.send("Page.navigate", { url: "about:blank" });
      await K.send("Page.bringToFront");
      const id = await K.chat(H), next = H.chats.create("claude", "Beside " + how).id;
      await K.say("Moves " + how);
      await until('document.querySelector("#log").innerText.includes("stub reply")');
      for (const name of names) await open(name);
      if (how === "closed") await press(`document.querySelector('#artifacts .tab[data-tab$="/kshut.py"]').closest(".tab-wrap").querySelector(".tab-x")`);
      await K.sleep(1600);
      await load(next);
      if (how === "deleted") await action("Delete", "kgone.py");
      else for (const [a, b] of how === "closed" ? [["kshut.py", "kshut2.py"]] : [["kaway.py", "kmid.py"], ["kmid.py", "kend.py"]]) await renameRow(a, b);
      await K.sleep(1000);
      await load(id);
      const tabs = '[...document.querySelectorAll("#artifacts .tab")].map(b => b.dataset.tab.split("/").pop()).sort()';
      ok("PT-kept-" + how, await seen(`JSON.stringify(${tabs}) === '${JSON.stringify(want)}'`, 4000), "a file of a chat that isn't open, " + { closed: "closed there, renamed: stays closed", deleted: "deleted: its tab is closed", twice: "renamed twice: under its last name" }[how], await ev(tabs));
    }
    // Both tabs have the chat. Each saves its own copy whole: a file opened, and one closed, in the
    // first tab stay so when the other saves after it.
    {
      const id = await K.chat(H);
      await K.send("Page.bringToFront");
      await K.say("Two tabs");
      await until('document.querySelector("#log").innerText.includes("stub reply")');
      await open("one.py"); await open("two.py"); await K.sleep(1600);
      await other.send("Page.navigate", { url: `${K.origin}/agents/?chat=${id}&speed=23` });
      if (!await visible(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}" && document.querySelectorAll("#artifacts .tab").length === 2`)) throw Error("two tabs");
      await K.sleep(1600);
      await K.send("Page.bringToFront");
      await open("three.py");
      await press(`document.querySelector('#artifacts .tab[data-tab$="/one.py"]').closest(".tab-wrap").querySelector(".tab-x")`);
      await until(`document.querySelectorAll("#artifacts .tab").length === 2`);
      await K.sleep(1600);
      // (the other tab, which still has the first two alone, shows one and then the other: it saves the chat, last)
      await other.send("Page.bringToFront");
      for (const name of ["one.py", "two.py"]) { await there(`document.querySelector('#artifacts .tab[data-tab$="/${name}"]').click()`); if (!await visible(`${tab}?.endsWith("/${name}")`)) throw Error("shown there: " + name); }
      await K.sleep(2500);
      const tabs = '[...document.querySelectorAll("#artifacts .tab")].map(b => b.dataset.tab.split("/").pop()).sort().join()';
      await K.send("Page.bringToFront");
      await load(id);
      ok("PT-both-save", await seen(`${tabs} === "three.py,two.py"`, 4000), "what one tab opened and closed stays so when the other saves the chat after it", await ev(tabs));
      await there("window.beforeReload = true");
      await other.send("Page.bringToFront");
      await other.send("Page.reload");
      ok("PT-both-other", await visible(`!window.beforeReload && ${tabs} === "three.py,two.py"`), "and the other tab has it so on its own reload", await there(tabs));
      // (closed there, and that page left at once, before it was kept; then this one, which still shows it, saves)
      await K.sleep(1600);
      await there(`(document.querySelector('#artifacts .tab[data-tab$="/two.py"]').closest(".tab-wrap").querySelector(".tab-x").click(), location.href = "about:blank", true)`);
      await K.sleep(600);
      await K.send("Page.bringToFront");
      await open("one.py"); await K.sleep(1600);
      await load(id);
      ok("PT-both-left", await seen(`${tabs} === "one.py,three.py"`, 4000), "a file closed in a page that went at once stays closed when another saves, and one closed before is open again", await ev(tabs));
    }
  } finally {
    await other.send("Page.close").catch(() => {});
    other.close();
  }
  const written = await K.chat(H);
  await K.say("Start here");
  await until('document.querySelector("#log").innerText.includes("stub reply")');
  await open("one.py"); await open("two.py"); await pick(); await show(b);
  H.chats.send(written, { id: "write-one", text: "tool one.py" });
  await K.sleep(200);
  for (let i = 0; i < 100 && H.chats.isRunning(written); i++) await K.sleep(100);
  await show(written);
  const byAgent = 'document.querySelector("#artifacts .tab.on")?.innerText.includes("one.py")';
  await until('!!document.querySelector(\'#artifacts .tab[data-tab^="host:"]\')');
  const chosen = await ev(byAgent);
  await load(written);
  ok("PT-agent", await seen(byAgent, 4000) && chosen, "a file the agent wrote is still the selected file on return and reload");
  const deleted = await K.chat(H);
  await open("trash.py"); await open("two.py");
  await press('document.querySelector("#artifacts .tab")');
  await until(`${tab}?.endsWith("/trash.py")`);
  await show(b);
  await action("Delete", "trash.py");
  await until(`!document.querySelector('#side-files-body .ft-row[data-path="/trash.py"]')`);
  await show(deleted);
  const second = `${tab}?.endsWith("/two.py")`;
  const keptOther = await ev(second);
  await load(deleted);
  ok("PT-deleted", await seen(second, 4000) && keptOther, "the surviving file is in front after deleting the selected file from another chat");
  const last = await K.chat(H);
  await open("two.py"); await open("last.py");
  await show(b);
  // Files hides the row before the host answers. Return during that interval.
  let releaseTrash, back = false, removed = false;
  const trashReply = new Promise(resolve => { releaseTrash = resolve; });
  const beforeTrash = VerbTable.prototype.call;
  VerbTable.prototype.call = async function (name, ...args) {
    const reply = await beforeTrash.call(this, name, ...args);
    if (name === "fs.trash") { removed = true; await trashReply; }
    return reply;
  };
  try {
    await action("Delete", "last.py");
    await until(`!document.querySelector('#side-files-body .ft-row[data-path="/last.py"]')`);
    for (let i = 0; !removed && i < 100; i++) await K.sleep(50);
    await show(last);
    back = removed && await ev(second);
  } finally {
    releaseTrash();
    VerbTable.prototype.call = beforeTrash;
  }
  await load(last);
  ok("PT-deleted-last", await seen(second, 4000) && back, "deleting the last tab from another chat also brings the surviving file to the front");
});
