// ci: web-artifacts.1 order=63 runner=bun chrome
// A host refuses a save, then the browser's storage fills. The draft still offered after that
// must be identified as an earlier one.
//   CHROME=google-chrome bun web/agents/test-agents-file-quota.mjs
import "../own-home.mjs";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { file, ok, sleep, suite } from "./notebook-behind-rig.mjs";

const path = join(dirname(file), "quota.py");
writeFileSync(path, "original");
writeFileSync(join(dirname(file), "newer.py"), "original");
await suite(async ({ tab: another, ev, seen, until, press, rename, row, go, send }) => {
  const field = 'document.querySelector("#artifacts .pane-host:not([hidden]) textarea.lf-edit")';
  const open = async () => {
    if (!(await seen(`!!${row("quota.py")}`, 1000))) { await until(`!!${row("proj")}`); await press(row("proj")); }
    await until(`!!${row("quota.py")}`); await press(row("quota.py"));
  };
  await open();
  const edit = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .mode-toggle")].find(b => !b.hidden && /Edit/.test(b.textContent))`;
  await until(`!!${edit}`); await press(edit); await until(`!!${field}`);
  const replace = (s) => ev(`(() => { const t = ${field}; t.value = ${JSON.stringify(s)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const draft = (store, prefix) => `JSON.parse(${store}.getItem(Object.keys(${store}).find(k => k.includes("quota.py") && k.startsWith("${prefix}"))))`;
  const local = draft("localStorage", "sb-host-file-kept:");
  await ev(`(() => {
    const loc = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${row("quota.py")}.dataset.place);
    loc.writeIfUnchanged = async () => { throw new Error("disk full"); };
    return true;
  })()`);
  await replace("short");
  await until(`${local}?.text === "short" && /disk full/.test(document.body.innerText)`);
  await ev(`(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
      if (k.includes("quota.py") && /^sb-(host-file-kept|location-unsaved):/.test(k) && v.length > (this.getItem(k)?.length ?? 0))
        throw new DOMException("full", "QuotaExceededError");
      return put.call(this, k, v);
    };
    return true;
  })()`);
  await replace("longer".repeat(200));
  await until(`/no room to keep/.test(document.body.innerText)`);
  const previous = await ev(local);
  ok("FQ-local", previous?.text === "short" && previous.old, "the previous draft still fits with a warning when local storage is full", previous);
  const tab = await ev(draft("sessionStorage", "sb-location-unsaved:"));
  ok("FQ-tab", tab?.text === "short" && tab.old, "the tab also marks its previous draft as earlier", tab);
  // Only the tab's copy available at reload.
  await ev(`(Object.keys(localStorage).filter(k => k.startsWith("sb-host-file-kept:") && k.includes("quota.py")).forEach(k => localStorage.removeItem(k)), true)`);
  await go(await ev("location.href")); await open();
  const asked = await seen(`/earlier text of yours/.test(document.body.innerText) && ${field}?.value === "short"`, 8000);
  ok("FQ-ask", asked && readFileSync(path, "utf8") === "original", "on reload an earlier draft requires a choice before saving");

  // Only the tab's own storage is full: the browser has the last text, and that is the one that comes back, not the tab's
  // earlier one (which then took the last one's place).
  const field2 = field, name = "newer.py", key2 = `k.includes("${name}")`;
  await until(`!!${row(name)}`); await press(row(name)); await until(`!!${edit}`); await press(edit); await until(`${field2}?.value === "original"`);
  await ev(`(() => {
    const loc = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${row(name)}.dataset.place);
    loc.writeIfUnchanged = async () => { throw new Error("disk full"); };
    return true;
  })()`);
  await replace("early");
  await until(`Object.keys(localStorage).some((k) => ${key2} && /early/.test(localStorage.getItem(k)))`);
  // (as full after the reload as before it)
  const full = `(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
      if (this === sessionStorage && ${key2} && v.length > (this.getItem(k)?.length ?? 0)) throw new DOMException("full", "QuotaExceededError");
      return put.call(this, k, v);
    };
    return true;
  })()`;
  await ev(full); await send("Page.addScriptToEvaluateOnNewDocument", { source: full });
  const last = "the last of it".repeat(20);
  await replace(last);
  await until(`Object.keys(localStorage).some((k) => ${key2} && /the last of it/.test(localStorage.getItem(k)))`);
  await go(await ev("location.href"));
  if (!(await seen(`!!${field2}`, 3000))) { await until(`!!${row(name)}`); await press(row(name)); }
  const back = await seen(`${field2}?.value === ${JSON.stringify(last)}`, 8000);
  await seen(`!Object.keys(localStorage).some((k) => ${key2} && k.startsWith("sb-host-file-kept:"))`, 8000);
  ok("FQ-newer", back && readFileSync(join(dirname(file), name), "utf8") === last, "with only the tab's storage full, the last text typed comes back on reload, and is saved", { back, file: readFileSync(join(dirname(file), name), "utf8").slice(0, 60), shown: await ev(`${field2}?.value.slice(0, 60) ?? null`) });

  // ---- one file at a time: the host refusing it or not, either store full or not, also as the page is loaded again
  const dir = dirname(file);
  // (by its folder: the file itself, read only, isn't touched, so its version stays)
  const refuse = (on) => chmodSync(dir, on ? 0o555 : 0o755);
  let script = null;
  /** The stores with no more room for a file of `name` (`tab`: the tab's own, `all`: the browser's), from now on. */
  const fill = async (name, tab, all) => {
    const source = `(() => {
      const mine = (k) => k.includes(${JSON.stringify(name)}) && /^sb-(host-file-kept|location-unsaved):/.test(k), put = (window.__put ??= Storage.prototype.setItem);
      // (what its records take now is the room there is: one that goes leaves its room to the next)
      const size = (s, but) => Object.keys(s).reduce((n, k) => n + (mine(k) && k !== but ? k.length + s.getItem(k).length : 0), 0), room = [size(sessionStorage), size(localStorage)];
      Storage.prototype.setItem = function (k, v) {
        const tab = this === sessionStorage;
        if (mine(k) && (tab ? ${tab} : ${all}) && v.length > (this.getItem(k)?.length ?? 0) && size(this, k) + k.length + v.length > room[tab ? 0 : 1]) throw new DOMException("full", "QuotaExceededError");
        return put.call(this, k, v);
      };
    })()`;
    if (script) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
    script = (await send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
    await ev(`(${source}, true)`);
  };
  const shown = () => ev(`${field}?.value ?? null`), bar = () => ev(`document.querySelector(".pane-bar:not([hidden])")?.textContent ?? ""`);
  const show = async (name) => {
    if (!(await seen(`!!${row(name)}`, 3000))) await press(row("proj"));
    await until(`!!${row(name)}`); await press(row(name));
    await until(`document.querySelector("#artifacts .pane-host:not([hidden]) .place-name")?.textContent === ${JSON.stringify(name)} && (!!${field} || !!${edit})`);
    await sleep(400);
    if (!(await ev(`!!${field}`))) { await press(edit); await until(`!!${field}`); }
  };
  const again = async (name) => { await go(await ev("location.href")); await show(name); await sleep(1200); };
  /** The texts each store has of it. */
  const stored = (name) => ev(`[sessionStorage, localStorage].map((s) => Object.keys(s).filter((k) => k.includes(${JSON.stringify(name)}) && /^sb-(host-file-kept|location-unsaved):/.test(k)).map((k) => JSON.parse(s.getItem(k)).text))`);
  const origin = (u) => new URL(u).origin;
  const type = async (s) => { await replace(s); await sleep(900); };
  const make = async (name) => { refuse(false); writeFileSync(join(dir, name), "original"); chmodSync(join(dir, name), 0o444); await fill(name, false, false); await show(name); };
  const read = (name) => readFileSync(join(dir, name), "utf8"), long = "longer".repeat(200), final = "final".repeat(40);
  const press1 = (label) => press(`[...document.querySelectorAll(".pane-bar:not([hidden]) button")].find((b) => b.textContent.startsWith(${JSON.stringify(label)}))`);

  // (typed, more typed that only the browser's store has room for, and that undone)
  await make("undone.py"); refuse(true);
  await type("short"); await fill("undone.py", true, false); await type(long); await type("short");
  refuse(false); await again("undone.py"); await sleep(1500);
  ok("FQ-undone", read("undone.py") === "short" && !/earlier text/.test(await bar()), "what is typed after it is undone: the last text is no earlier one, and is saved after a reload", { file: read("undone.py").slice(0, 40), bar: await bar() });
  // (…with room in neither)
  await make("undone2.py"); refuse(true);
  await type("short"); await fill("undone2.py", true, true); await type(long); await type("short");
  refuse(false); await again("undone2.py"); await sleep(1500);
  ok("FQ-undone-full", read("undone2.py") === "short" && !/earlier text/.test(await bar()), "…with room in neither store: the same", { file: read("undone2.py").slice(0, 40), bar: await bar() });

  // (an earlier text put back and typed on, loaded again and again with the tab's store full all the while)
  await make("twice.py"); refuse(true);
  await type("short"); await fill("twice.py", true, true); await type(long);
  await again("twice.py");
  const offered = [await shown(), await bar()];
  await fill("twice.py", true, false); await type(final);
  const on = await bar();
  await again("twice.py"); const once = [await shown(), await bar()];
  await again("twice.py"); const twice = [await shown(), await bar()];
  refuse(false); await sleep(1500);
  ok("FQ-twice", offered[0] === "short" && /earlier text/.test(offered[1]) && once[0] === final && twice[0] === final && [on, once[1], twice[1]].every((x) => /You typed on from an earlier text/.test(x)) && read("twice.py") === "original", "an earlier text typed on: the last of it is what comes back at each reload, said to be typed on from an earlier one, and asked about before it's saved", { offered, on, once, twice, file: read("twice.py").slice(0, 40) });
  await press1("Keep mine"); await sleep(1500);
  const none = await stored("twice.py");
  ok("FQ-twice-keep", read("twice.py") === final && !none.flat().length, "…saved by the person's choice, and kept no more", { file: read("twice.py").slice(0, 40), none });

  // (room again by the time the page goes, nothing typed since)
  await make("room.py"); refuse(true);
  await type("short"); await fill("room.py", true, true); await type(long); await fill("room.py", false, true);
  await again("room.py");
  ok("FQ-room", (await shown()) === long && !/earlier text/.test(await bar()), "room again as the page goes: the last text typed is kept then", { shown: (await shown())?.slice(0, 40), bar: await bar() });
  refuse(false);

  // (the text typed in this tab, taken over and saved by another, and the file put back as it was since: this tab's copy is
  //  settled too. And one typed more than 30 days ago is put back from neither store)
  const mine = (name) => `Object.keys(sessionStorage).find((k) => k.includes(${JSON.stringify(name)}) && k.startsWith("sb-location-unsaved:"))`;
  await make("taken.py"); refuse(true); await type("typed here");
  const at = await ev("location.href"), copy = await ev(`sessionStorage.getItem(${mine("taken.py")})`), keyT = await ev(mine("taken.py"));
  await send("Page.navigate", { url: origin(at) + "/nothing-here" }); await sleep(1000);
  // (as another tab: with nothing of this one's own storage)
  await ev(`(sessionStorage.removeItem(${JSON.stringify(keyT)}), true)`); refuse(false);
  await go(at); await show("taken.py"); await sleep(2500);
  const took = read("taken.py");
  await type("original"); await sleep(1500);
  await ev(`(sessionStorage.setItem(${JSON.stringify(keyT)}, ${JSON.stringify(copy)}), true)`);
  await again("taken.py"); await sleep(1500);
  ok("FQ-taken", took === "typed here" && read("taken.py") === "original" && (await shown()) === "original" && !(await bar()), "typed here, saved by another tab, and undone there: this tab's copy of it is no more to put back", { took, file: read("taken.py"), shown: await shown(), bar: await bar() });
  // (…its last text not kept, for want of room: the one before it comes back as an earlier one, this tab's copy of it too)
  const away = async () => { await send("Page.navigate", { url: origin(at) + "/nothing-here" }); await sleep(1000); };
  const tabHas = (key, s) => ev(`((${s === null} ? sessionStorage.removeItem(${JSON.stringify(key)}) : (window.__put ?? Storage.prototype.setItem).call(sessionStorage, ${JSON.stringify(key)}, ${JSON.stringify(s)})), true)`);
  await make("taken2.py"); refuse(true); await type("typed here");
  const key2t = await ev(mine("taken2.py")), copy2 = await ev(`sessionStorage.getItem(${mine("taken2.py")})`);
  await away(); await tabHas(key2t, null);
  await go(at); await show("taken2.py"); await sleep(1200);
  const took2 = await shown();
  await fill("taken2.py", true, true); await type(long); await away(); await tabHas(key2t, copy2); refuse(false);
  await go(at); await show("taken2.py"); await sleep(1500);
  ok("FQ-taken-full", took2 === "typed here" && read("taken2.py") === "original" && (await shown()) === "typed here" && /This is an earlier text/.test(await bar()), "…typed on there with room for it nowhere: what this tab has a copy of is said to be an earlier text, and isn't saved by itself", { took2, file: read("taken2.py"), shown: (await shown())?.slice(0, 40), bar: await bar() });
  // (…typed on there and kept, with no room to note that the one before it is done with: this tab's copy of that one is no
  //  last text, and isn't saved over the later one's file)
  await make("taken3.py"); refuse(true); await type("typed here");
  const key3t = await ev(mine("taken3.py")), copy3t = await ev(`sessionStorage.getItem(${mine("taken3.py")})`);
  await away(); await tabHas(key3t, null); await go(at); await show("taken3.py"); await sleep(1200);
  const notes = `(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("sb-draft-settled:")) throw new DOMException("full", "QuotaExceededError"); return put.call(this, k, v); }; })()`;
  await ev(`(${notes}, true)`); await type(final); await away(); await tabHas(key3t, copy3t); refuse(false);
  await go(at); await show("taken3.py"); await sleep(1500);
  ok("FQ-taken-note", read("taken3.py") === final && (await shown()) === final && !(await stored("taken3.py")).flat().length, "…typed on there and kept, with no room to note that the first is done with: the later one is back, and saved, not this tab's", { file: read("taken3.py").slice(0, 30), shown: (await shown())?.slice(0, 30), bar: await bar(), stored: (await stored("taken3.py")).flat().map((x) => x.slice(0, 12)) });
  // (the tab's storage as it was before the text was saved: the browser ended before it had stored that)
  await make("ended.py"); refuse(true); await type("typed here");
  const key3 = await ev(mine("ended.py")), copy3 = await ev(`sessionStorage.getItem(${mine("ended.py")})`);
  refuse(false); await again("ended.py"); await type("original"); await sleep(1500);
  await away(); await tabHas(key3, copy3); await go(at); await show("ended.py"); await sleep(1500);
  ok("FQ-ended", read("ended.py") === "original" && (await shown()) === "original" && !(await bar()), "…and a copy from before it was saved and undone, in the same tab", { file: read("ended.py"), shown: await shown(), bar: await bar() });
  // (a tab the browser had put to sleep types on in a text that is open here by now: what is saved here settles no more than it had)
  await make("later.py"); refuse(true); await type("typed here"); await again("later.py"); await sleep(1500);
  const wrote = await ev(`(() => { for (const k of Object.keys(localStorage)) if (k.includes("later.py")) try { const v = JSON.parse(localStorage.getItem(k)); if (v?.text === "typed here") { localStorage.setItem(k, JSON.stringify({ ...v, text: "typed here, and later there", at: v.at + 1 })); return true; } } catch {} return false; })()`);
  refuse(false); for (let i = 0; i < 40 && read("later.py") !== "typed here"; i++) await sleep(250);
  await sleep(1000);
  const later = await ev(`Object.keys(localStorage).filter((k) => k.includes("later.py")).some((k) => localStorage.getItem(k).includes("and later there"))`);
  ok("FQ-later", wrote && read("later.py") === "typed here" && later, "what was typed after the text saved here, in another tab: it's still kept", { wrote, file: read("later.py"), later });
  await make("aged.py"); refuse(true); await type("typed long ago");
  await send("Page.navigate", { url: origin(at) + "/nothing-here" }); await sleep(1000);
  await ev(`(() => { for (const s of [sessionStorage, localStorage]) for (const k of Object.keys(s)) if (k.includes("aged.py")) try { const v = JSON.parse(s.getItem(k)); if (v?.at) { v.at -= 31 * 86400000; s.setItem(k, JSON.stringify(v)); } } catch {} return true; })()`);
  refuse(false); await go(at); await show("aged.py"); await sleep(1500);
  ok("FQ-aged", read("aged.py") === "original" && (await shown()) === "original" && !(await bar()), "typed more than 30 days ago: put back from neither store", { file: read("aged.py"), shown: await shown(), bar: await bar() });

  // (a notebook, whose text the tab's store has only where the browser's has no room)
  const cell = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell textarea")`, code = () => ev(`${cell}?.value ?? null`);
  let book = "book.ipynb";
  const openBook = async () => { if (!(await seen(`!!${row(book)}`, 3000))) await press(row("proj")); await until(`!!${row(book)}`); await press(row(book)); await until(`!!${cell}`, 20000); await sleep(1500); };
  const add = async (s) => { await ev(`(() => { const t = ${cell}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await send("Input.insertText", { text: s }); await sleep(1500); };
  refuse(false); await fill(book, false, true);
  const newBook = () => writeFileSync(join(dir, book), JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["x = 1"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
  newBook(); chmodSync(join(dir, book), 0o444);
  await openBook(); refuse(true); await add(" # early");
  await go(await ev("location.href")); await openBook();
  const early = await code(), bar1 = await bar();
  ok("FQ-notebook", early === "x = 1 # early" && !/earlier text/.test(bar1), "a notebook, with no room in the browser's store: what was typed is there after a reload", { early, bar: bar1 });
  await fill(book, true, true); await add(` # last ${"z".repeat(3000)}`);
  await go(await ev("location.href")); await openBook(); refuse(false); await sleep(1500);
  ok("FQ-notebook-earlier", (await code()) === "x = 1 # early" && /This is an earlier text/.test(await bar()) && !/early/.test(readFileSync(join(dir, book), "utf8")), "…more typed with room in neither: the one before it is offered as an earlier one, and not saved by itself", { code: (await code())?.slice(0, 60), bar: await bar() });

  // (its last text only in this tab, and the one before it only looked at in another)
  book = "book2.ipynb"; refuse(false); newBook(); chmodSync(join(dir, book), 0o444); await fill(book, false, false);
  await openBook(); refuse(true); await add(" # early"); await fill(book, false, true); await add(` # last ${"z".repeat(3000)}`);
  await away();
  const keyB = await ev(mine(book)), copyB = keyB && await ev(`sessionStorage.getItem(${JSON.stringify(keyB)})`);
  if (keyB) await tabHas(keyB, null);
  await go(at); await openBook(); await sleep(1500);
  const looked = await code(); await away(); if (keyB) await tabHas(keyB, copyB);
  await fill(book, false, false); refuse(false); await go(at); await openBook(); await sleep(1500);
  ok("FQ-notebook-behind", looked === "x = 1 # early" && /# last z/.test(await code()) && /# last z/.test(readFileSync(join(dir, book), "utf8")), "…its earlier text only looked at in another tab: this tab's later one is back, and saved", { looked, code: (await code())?.slice(0, 40), bar: await bar() });

  // (another tab opens the earlier text the browser's store has, and types nothing: the last one, which only this tab has, is
  //  still the last. The stores really full here)
  await fill("behind", false, false);
  const others = `document.querySelector("#artifacts .pane-host:not([hidden]) textarea.lf-edit")?.value ?? document.querySelector("#artifacts .pane-host:not([hidden]) .file-body")?.innerText ?? ""`;
  // (the browser's store full but for 2,048 characters; and those gone again)
  const brim = `(() => { let n = 0; for (let m = 2 ** 23; m >= 1; m = Math.floor(m / 2)) for (;;) try { localStorage.setItem("fill" + n, "a".repeat(m)); n++; } catch { break; } const big = localStorage.getItem("fill0"); localStorage.setItem("fill0", big.slice(2048)); return n; })()`;
  const freed = `(Object.keys(localStorage).filter((k) => k.startsWith("fill")).forEach((k) => localStorage.removeItem(k)), Object.keys(localStorage).filter((k) => k.startsWith("fill")).length)`;
  // (`typed`: something typed there, after that tab was loaded again)
  for (const [nth, open, typed] of [[1, false, false], [2, true, false], [3, false, true]]) {
    const name = `behind${nth}.py`, seven = "final content\n".repeat(500);
    await make(name); refuse(true); await type("short");
    const left = await ev(brim);
    await type(seven);
    await away();
    const Q = await another(at);
    const look = async () => { if (!(await Q.seen(`!!${row(name)}`, 3000))) await Q.press(row("proj")); await Q.press(row(name)); return Q.seen(`(${others}) === "short"`, 10000); };
    let saw = await look();
    await sleep(1500);
    if (typed) {
      await Q.again(); saw = saw && await look();
      if (!(await Q.ev(`!!${field}`))) await Q.press(edit);
      await Q.seen(`!!${field}`); await Q.ev(`(() => { const t = ${field}; t.value = "short plus edits"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); await sleep(1200);
    }
    if (!open) { await Q.close(); saw = saw && (await ev(freed)) === 0; }
    refuse(false); await send("Page.bringToFront");
    await go(at); await show(name).catch(() => {}); await sleep(2500);
    const other = (await stored(name)).flat();
    ok(["FQ-behind", "FQ-behind-open", "FQ-behind-typed"][nth - 1], left > 0 && saw && read(name) === seven && (await shown()) === seven && other.includes("short plus edits") === typed, ["an earlier text only opened in another tab, which is closed: this tab's later one is back, and saved", "…that tab still open, and no more room: the same", "…that tab loaded again, and more typed there: this tab's text is back and saved, and what was typed there is still kept"][nth - 1], { saw, file: read(name).slice(0, 20), shown: (await shown())?.slice(0, 20), bar: await bar(), kept: other.map((x) => x.slice(0, 20)) });
    if (open) { await Q.close(); await ev(freed); }
  }

  // (a tab's text of a file renamed since, while it has another under the new name: both are there after)
  await make("name1.py"); refuse(true); await type("one"); await fill("name1.py", false, true); await type("one, and the last of it");
  await away();
  const [k1, v1] = await ev(`((k) => [k, sessionStorage.getItem(k)])(${mine("name1.py")})`);
  // (as another page would, that renamed the file with the text a closed page had left of it)
  await ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith("sb-host-file-kept:") && k.includes("name1.py")); localStorage.setItem(k.replace("name1.py", "name2.py"), localStorage.getItem(k)); localStorage.removeItem(k); const v = JSON.parse(${JSON.stringify(v1)}); sessionStorage.setItem(${JSON.stringify(k1.replace("name1.py", "name2.py"))}, JSON.stringify({ ...v, text: "another", page: "d-anothertext" })); return true; })()`);
  refuse(false); await fill("name1.py", false, false); await go(at); await sleep(3000);
  const names = (await stored("name2.py")).flat().concat((await stored("name1.py")).flat());
  ok("FQ-renamed", names.includes("one, and the last of it") && names.includes("another"), "a file renamed, and two texts of it in a tab, one under each name: neither is gone", names);

  // ---- at random (SEEDS, ROUNDS), in three tabs, one after the other, each with a store of its own: typed, undone, saves
  //      refused or not, either store full or not, any tab loaded again at any moment. After each step:
  //      - the last text typed on a line of texts (typed one from the other, whatever was only opened) is shown, in the file,
  //        or still kept, where a store of this tab or the browser's had it; the one shown is one of those
  //      - "an earlier text" is said only of one that others were typed after, and nothing earlier is saved by itself
  const seeds = process.env.SEEDS ? process.env.SEEDS.split(",").map(Number) : [19];
  for (const seed of seeds) {
    let x = seed * 2654435761 >>> 0;
    const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const name = `random${seed}.py`, log = [], wrong = [], tabs = [null, null, null], short = (t) => (t === null ? null : t.slice(0, 5));
    // (every other one begins with the browser's store really full, of other things)
    await ev(freed); await make(name); if (seed % 2) await ev(brim); refuse(true);
    // (a text: `from`: those it was typed after, the nearest first; `ver`: the file's version it is of; `old`: put back as an
    //  earlier one, `on`: typed on from such a one)
    let no = 0, ver = 0, full = [false, false], refused = true, disk = "original", alive = new Set(), it = null, tabNo = 0;
    const check = (what, good, detail) => { if (!good) wrong.push({ step: log.length, what, detail, log: log.slice(-14) }); };
    const done = (y) => { for (const z of [...alive]) if (z === y || z === y.of || y.from.includes(z)) alive.delete(z); };
    const kept = () => ev(`[sessionStorage, localStorage].map((s) => Object.keys(s).filter((k) => k.includes(${JSON.stringify(name)}) && /^sb-(host-file-kept|location-unsaved):/.test(k)).map((k) => { const { text, at } = JSON.parse(s.getItem(k)); return { text, at }; }))`);
    // (which text a record is of: its words, and when they were typed. That is known once a store has it; one typed again is another)
    const made = new Set(), is = (y) => (x) => x.text === y.text && (y.at === undefined ? !made.has(x.at) : x.at === y.at);
    const known = (l) => { if (it && it.at === undefined) { const x = l.find(is(it)); if (x) { it.at = x.at; made.add(x.at); } } };
    // (the file as it is now: whether something was saved since the last look, which had to be the last text, unasked)
    const wrote = (now, chosen = false) => {
      if (now === disk) return false;
      check("nothing earlier is saved, or unasked", chosen || (it && now === it.text && !it.old && !it.on && it.ver === ver && !refused), [short(now), it && { text: short(it.text), old: it.old, on: it.on, ver: it.ver }, ver]);
      ver++; disk = now; return true;
    };
    const settle = async (chosen = false) => {
      const bars = await bar(), at = await shown(), now = read(name);
      check("the text is shown", at === (it ? it.text : now), [short(at), short(it?.text ?? now)]);
      check("earlier only if it is", /This is an earlier text/.test(bars) === (!!it?.old && !chosen), [bars, it?.old]);
      check("typed on only if it is", /You typed on/.test(bars) === (!!it?.on && !chosen), [bars, it?.on]);
      if (!wrote(now, chosen) && it && !it.old && !it.on && it.ver === ver && !refused && it.text !== now) check("saved", false, [short(now), short(it.text)]);
      if (it && (chosen || it.text === now)) { done(it); it = null; }
    };
    // (the page goes; this tab again, or another, each with its own copy)
    const page = async (next) => {
      await away();
      // (its last text saved in the moment the page went: done with, as is what it was typed after)
      const left = read(name);
      if (wrote(left) && it?.text === left) { done(it); it = null; }
      const mineNow = await ev(`((k) => (k ? [k, sessionStorage.getItem(k)] : null))(${mine(name)})`);
      tabs[tabNo] = mineNow;
      known((await kept()).flat());
      if (next !== tabNo) { if (mineNow) await tabHas(mineNow[0], null); if (tabs[next]) await tabHas(...tabs[next]); tabNo = next; }
      const [inTab, inAll] = await kept(), has = (y) => inTab.some(is(y)) || inAll.some(is(y));
      const saves = tabs.flatMap((t) => (t ? [JSON.parse(t[1])] : [])), anywhere = (y) => has(y) || saves.some(is(y));
      // (nowhere any more: the nearest before it that is somewhere is the last there is)
      for (const y of [...alive]) if (!anywhere(y)) { alive.delete(y); const z = y.from.find(anywhere); if (z && ![...alive].some((a) => a.from.includes(z))) { z.old = true; z.on = false; z.first = null; alive.add(z); } }
      // (what this tab may show: a last text it has, or, where it has none, what it has of an earlier one)
      const may = [...alive].filter(has), before = [...alive].filter((y) => !has(y)).flatMap((y) => y.from.filter(has).slice(0, 1));
      log.push(`tab ${tabNo}: ${inTab.map((x) => short(x.text))} | ${inAll.map((x) => short(x.text))}`);
      await go(at); await show(name); await sleep(1500);
      const s = await shown(), f = read(name), after = (await kept()).flat();
      if (may.length) {
        for (const y of may) check(`the last text ${short(y.text)} is shown, saved or kept`, s === y.text || f === y.text || after.some(is(y)), [short(s), short(f), after.map((x) => short(x.text))]);
        it = may.find((y) => y.text === s) ?? before.find((y) => y.text === s) ?? null;
      } else it = before.find((y) => y.text === s) ?? null;
      // (one others were typed after is only looked at: it isn't a last text for that)
      if (it && !may.includes(it)) it = { ...it, of: it.of ?? it, old: true, on: false };
      if (it) it.first = it.old ? it.text : null;
      // (none of them: the file as it is, with nothing asked)
      if (!it && may.length && !may.some((y) => y.text === f)) check("a last text is shown", false, [short(s), may.map((y) => short(y.text))]);
      await settle();
    };
    for (let i = 0; i < Number(process.env.ROUNDS ?? 22) && !wrong.length; i++) {
      const what = rnd(16);
      const typed = async (t) => {
        const was = it && (it.of ?? it), line = was ? [was, ...was.from] : [], seen = it;
        const back = seen && seen.first === t;
        if (was) alive.delete(was);
        it = { text: t, from: line, ver: seen?.ver ?? ver, first: seen?.first ?? null, old: !!back, on: !back && !!(seen?.old || seen?.on) };
        alive.add(it);
        await type(t); known((await kept()).flat()); await settle();
      };
      if (what < 5) { const t = `t${++no} ` + "y".repeat([4, 150, 1200][rnd(3)]); log.push(`type ${short(t)} ${t.length}`); await typed(t); }
      else if (what === 5 && it) { const t = it.from[0]?.text ?? "original"; if (t === it.text) continue; log.push(`undo to ${short(t)}`); await typed(t); }
      else if (what === 6) { refused = rnd(4) > 0; log.push(`refused ${refused}`); refuse(refused); }
      else if (what === 7) { full = [[false, true], [false, true], [false, true], [true, false], [true, true], [false, false]][rnd(6)]; log.push(`full ${full}`); await fill(name, ...full); }
      else if (what === 8 && it && (it.old || it.on || it.ver !== ver) && !refused) {
        const keep = rnd(2); log.push(keep ? "keep mine" : "reload theirs");
        await press1(keep ? "Keep mine" : "Reload theirs"); await sleep(1500);
        const its = it; if (keep) await settle(true); else { done(its); it = null; await settle(true); }
      } else if (what > 13) {
        // (another tab: opened, loaded again, more typed there, and back, with room everywhere)
        const back = tabNo, there = (tabNo + 1 + rnd(2)) % 3;
        await page(there); if (wrong.length) break;
        await page(there); if (wrong.length) break;
        const t = `t${++no} more`; log.push(`type ${short(t)} ${t.length}`); await typed(t); if (wrong.length) break;
        full = [false, false]; log.push(`full ${full}`); await fill(name, ...full); await ev(freed);
        await page(back);
      } else if (what > 8) await page(what > 12 ? tabNo : rnd(3));
    }
    refuse(false);
    ok(`FQ-random-${seed}`, !wrong.length, `${log.length} steps at random in three tabs (typed, undone, refused, either store full or not, any tab loaded again, asked): the last text is there`, wrong);
  }
  refuse(false); await ev(freed);

  // ---- signed out in another tab, with a text waiting that had room nowhere (its file renamed, its tab not shown): it isn't
  //      written down as this page goes, room by then or not
  await make("out.py"); await make("beside.py"); await show("out.py");
  await ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${row("out.py")}.dataset.place); l.writeIfUnchanged = async () => { throw new Error("disk full"); }; return true; })()`);
  await type("short"); await fill("out", true, true); await type(long); await show("beside.py");
  await rename(row("out.py"), "out2.py"); await until(`!!${row("out2.py")}`); await sleep(1500);
  const waits = await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget " + Date.now()), true)`);
  await sleep(1500); await fill("out", false, false); await away();
  const rest = await ev(`[localStorage, sessionStorage].flatMap((s) => Object.keys(s).filter((k) => /longer|short/.test(s.getItem(k))))`);
  ok("FQ-out", waits && !rest.length, "signed out while such a text waits: nothing of it is kept after", { waits, rest });
});
