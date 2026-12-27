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
await suite(async ({ ev, seen, until, press, row, go, send }) => {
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
      Storage.prototype.setItem = function (k, v) {
        if (mine(k) && (this === sessionStorage ? ${tab} : ${all}) && v.length > (this.getItem(k)?.length ?? 0)) throw new DOMException("full", "QuotaExceededError");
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
  // (the tab's storage as it was before the text was saved: the browser ended before it had stored that)
  await make("ended.py"); refuse(true); await type("typed here");
  const key3 = await ev(mine("ended.py")), copy3 = await ev(`sessionStorage.getItem(${mine("ended.py")})`);
  refuse(false); await again("ended.py"); await type("original"); await sleep(1500);
  await away(); await tabHas(key3, copy3); await go(at); await show("ended.py"); await sleep(1500);
  ok("FQ-ended", read("ended.py") === "original" && (await shown()) === "original" && !(await bar()), "…and a copy from before it was saved and undone, in the same tab", { file: read("ended.py"), shown: await shown(), bar: await bar() });
  await make("aged.py"); refuse(true); await type("typed long ago");
  await send("Page.navigate", { url: origin(at) + "/nothing-here" }); await sleep(1000);
  await ev(`(() => { for (const s of [sessionStorage, localStorage]) for (const k of Object.keys(s)) if (k.includes("aged.py")) try { const v = JSON.parse(s.getItem(k)); if (v?.at) { v.at -= 31 * 86400000; s.setItem(k, JSON.stringify(v)); } } catch {} return true; })()`);
  refuse(false); await go(at); await show("aged.py"); await sleep(1500);
  ok("FQ-aged", read("aged.py") === "original" && (await shown()) === "original" && !(await bar()), "typed more than 30 days ago: put back from neither store", { file: read("aged.py"), shown: await shown(), bar: await bar() });

  // (a notebook, whose text the tab's store has only where the browser's has no room)
  const cell = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell textarea")`, book = "book.ipynb", code = () => ev(`${cell}?.value ?? null`);
  const openBook = async () => { if (!(await seen(`!!${row(book)}`, 3000))) await press(row("proj")); await until(`!!${row(book)}`); await press(row(book)); await until(`!!${cell}`, 20000); await sleep(1500); };
  const add = async (s) => { await ev(`(() => { const t = ${cell}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await send("Input.insertText", { text: s }); await sleep(1500); };
  refuse(false); await fill(book, false, true);
  writeFileSync(join(dir, book), JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["x = 1"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
  chmodSync(join(dir, book), 0o444);
  await openBook(); refuse(true); await add(" # early");
  await go(await ev("location.href")); await openBook();
  const early = await code(), bar1 = await bar();
  ok("FQ-notebook", early === "x = 1 # early" && !/earlier text/.test(bar1), "a notebook, with no room in the browser's store: what was typed is there after a reload", { early, bar: bar1 });
  await fill(book, true, true); await add(` # last ${"z".repeat(3000)}`);
  await go(await ev("location.href")); await openBook(); refuse(false); await sleep(1500);
  ok("FQ-notebook-earlier", (await code()) === "x = 1 # early" && /This is an earlier text/.test(await bar()) && !/early/.test(readFileSync(join(dir, book), "utf8")), "…more typed with room in neither: the one before it is offered as an earlier one, and not saved by itself", { code: (await code())?.slice(0, 60), bar: await bar() });

  // ---- at random (SEED, ROUNDS): the last text typed is in the file or shown, if either store had room for it; else the
  //      latest that one had, and only then it's said to be an earlier one; and nothing earlier is saved by itself
  //      (and another tab takes over, this one's copy from before coming back later)
  let lostAt = null; // (the earlier text that was put back)
  const seeds = process.env.SEEDS ? process.env.SEEDS.split(",").map(Number) : [6];
  for (const seed of seeds) {
    let x = seed * 2654435761 >>> 0;
    const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const name = `random${seed}.py`, log = [], wrong = [];
    await make(name);
    let no = 0, texts = ["original"], order = ["original"], full = [false, false], refused = false, last = "original", lost = false, disk = "original";
    let copy = null; // (the copy a tab that isn't there now has: its key, the record, and whether that is settled since)
    const check = (what, good, detail) => { if (!good) wrong.push({ step: log.length, what, detail, log: log.slice(-12) }); };
    const settle = async () => {
      const bars = await bar(), at = await shown();
      check("the last text is shown", at === last, [at?.slice(0, 12), last.slice(0, 12)]);
      check("earlier only if it is", /This is an earlier text/.test(bars) === (lost === "earlier" && !!last), [bars, lost]);
      check("typed on only if it is", /You typed on/.test(bars) === (lost === "on"), [bars, lost]);
      if (!refused && !lost) check("saved", read(name) === last, [read(name).slice(0, 12), last.slice(0, 12)]);
      // (asked, or refused: the file as it was)
      const now = read(name);
      if (refused || lost) check("nothing saved unasked", now === disk, [now.slice(0, 12), disk.slice(0, 12)]);
      disk = now;
      if (copy && !lost && now === last) copy.settled = true;
    };
    for (let i = 0; i < Number(process.env.ROUNDS ?? 22) && !wrong.length; i++) {
      const what = rnd(12);
      if (what < 4) {
        const t = `t${++no} ` + "y".repeat([4, 150, 1200][rnd(3)]);
        log.push(`type ${t.slice(0, 5)} ${t.length}`); texts.push(t); order.push(t); last = t; if (lost) lost = "on";
        await type(t);
      } else if (what === 4 && texts.length > 1) {
        const t = texts.at(-2); log.push(`undo to ${t.slice(0, 5)} ${t.length}`); texts.pop(); order.push(t); last = t;
        if (lost) lost = t === lostAt ? "earlier" : "on";
        await type(t);
      } else if (what === 5) { refused = !refused; log.push(`refused ${refused}`); refuse(refused); continue; }
      else if (what === 6) { full = [rnd(3) > 0, rnd(3) > 0]; log.push(`full ${full}`); await fill(name, ...full); continue; }
      else if (what === 7 && lost) {
        const keep = rnd(2); if (refused) continue;
        log.push(keep ? "keep mine" : "reload theirs"); await press1(keep ? "Keep mine" : "Reload theirs"); await sleep(1500);
        if (!keep) last = disk; else disk = last;
        texts = [last]; order = [last]; lost = false; lostAt = null;
      } else if (what >= 10) {
        // (the page goes; the tab's own storage is another's then, or the first one's again)
        await away();
        const has = await stored(name);
        if (copy) { log.push(`the first tab again, ${copy.text.slice(0, 5)}${copy.settled ? " settled" : ""}`); await tabHas(copy.key, copy.s); has[0] = copy.settled ? [] : [copy.text]; copy = null; }
        else if (has[0].length && has[1].length && !lost) {
          const key = await ev(mine(name)), s = await ev(`sessionStorage.getItem(${JSON.stringify(key)})`);
          copy = { key, s, text: has[0][0], settled: false }; log.push(`another tab, ${copy.text.slice(0, 5)}`); await tabHas(key, null); has[0] = [];
        } else log.push("away");
        if (read(name) !== last || lost) {
          const had = has.flat();
          if (!had.includes(last)) {
            const was = order.filter((t) => had.includes(t)).at(-1) ?? null;
            log.push(was ? was.slice(0, 5) : "nothing");
            if (was) { last = was; lost = "earlier"; lostAt = was; texts = [was]; } else { last = disk = read(name); lost = false; lostAt = null; texts = [last]; }
            order = [last];
          } else if (lost === "on") lostAt = null;
        }
        await go(at); await show(name); await sleep(1200);
      } else {
        const had = (await stored(name)).flat();
        // (in the file already: that is what's shown)
        if (read(name) !== last || lost) {
          if (full[0] && full[1] && !had.includes(last)) {
            const was = order.filter((t) => had.includes(t)).at(-1) ?? null;
            log.push(`reload, ${was ? was.slice(0, 5) : "nothing"} kept`);
            if (was) { last = was; lost = "earlier"; lostAt = was; texts = [was]; } else { last = disk = read(name); lost = false; lostAt = null; texts = [last]; }
            order = [last];
          } else { log.push("reload, kept"); if (lost === "on") lostAt = null; }
        } else log.push("reload, saved");
        await again(name);
      }
      await settle();
    }
    refuse(false);
    ok(`FQ-random-${seed}`, !wrong.length, `${log.length} steps at random (typed, undone, refused, either store full or not, loaded again, asked): the last text is there`, wrong);
  }
  refuse(false);
});
