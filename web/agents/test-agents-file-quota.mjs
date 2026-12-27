// ci: web-artifacts.1 order=63 runner=bun chrome
// A host refuses a save, then the browser's storage fills. The draft still offered after that
// must be identified as an earlier one.
//   CHROME=google-chrome bun web/agents/test-agents-file-quota.mjs
import "../own-home.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { file, ok, suite } from "./notebook-behind-rig.mjs";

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
  ok("FQ-local", previous?.text === "short" && previous.old && !previous.base && !previous.sent, "the previous draft still fits with a warning when local storage is full", previous);
  const tab = await ev(draft("sessionStorage", "sb-location-unsaved:"));
  ok("FQ-tab", tab?.text === "short" && tab.old && !tab.base && !tab.sent, "the tab also marks its previous draft as earlier", tab);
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
});
