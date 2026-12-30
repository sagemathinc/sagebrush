// ci: web-hosts.1 order=76 runner=bun chrome
// "Artifacts in this chat": the newest first, by the last change or the last opening beside the chat (page/art-times.ts), the
// list at its top, each row with its time; the tabs keep their own order. So too after a reload.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-artifacts-newest.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-artifacts-newest", { ms: 20 }, async (K) => {
  const { ev, ok, until, press, seen } = K, D = "dialog.arts-dlg[open]";
  const twelve = [...Array.from({ length: 11 }, (_, i) => `f${String(i + 1).padStart(2, "0")}.py`), "plot.py"];
  for (const name of [...twelve, "more.py"]) writeFileSync(join(K.home, name), "print(42)");
  const H = K.host("lab", { work: K.home });
  await K.pair(H);
  const chat = await K.chat(H);
  await K.say("Compare the files.");
  await until('document.querySelector("#log").innerText.includes("stub reply")');
  await K.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 560, deviceScaleFactor: 1, mobile: false });
  const tabs = () => ev(`[...document.querySelectorAll("#artifacts .tab")].map((t) => t.dataset.tab.split("/").at(-1)).join()`);
  const open = async (name) => {
    const row = `document.querySelector('#side-files-body .ft-row[data-path="/${name}"]')`;
    await until(`!!${row}`);
    await ev(`${row}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await until(`document.querySelector("#artifacts .tab.on")?.dataset.tab?.endsWith("/${name}")`);
  };
  const list = async (shot) => {
    await press('document.querySelector("#arts-top")'); await until(`!!document.querySelector(${JSON.stringify(D)})`);
    const r = await ev(`(() => { const l = document.querySelector(${JSON.stringify(`${D} .arts-list`)}), box = l.getBoundingClientRect(), b = [...l.querySelectorAll(".arts-item")], at = b[0].getBoundingClientRect();
      return { names: b.map((x) => x.querySelector(".t").textContent), top: l.scrollTop, scrolls: l.scrollHeight > l.clientHeight, sight: at.top >= box.top - 1 && at.bottom <= box.bottom + 1, focus: document.activeElement === b[0], says: b.map((x) => x.querySelector("small").textContent) }; })()`);
    if (shot && process.env.SHOTS) { const { data } = await K.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, `artifacts-newest-${shot}.png`), Buffer.from(data, "base64")); }
    return r;
  };
  const shut = () => ev(`(document.querySelector(${JSON.stringify(D)}).close(), true)`);
  const atTop = (r, names) => r.names.join() === names.join() && r.top === 0 && r.scrolls && r.sight && r.focus;

  for (const name of twelve) await open(name);
  const newest = [...twelve].reverse(), a = await list();
  ok("AN-twelve", atTop(a, newest), "twelve files: the one opened last comes first, the list at its top", a);
  ok("AN-when", a.says.every((x) => /\d:\d\d/.test(x)), "each row says when", a.says);
  await shut(); await open("more.py");
  const b = await list("one-more");
  ok("AN-more", atTop(b, ["more.py", ...newest]), "one more opened: the first row, in sight", b);
  await shut();
  const order = await tabs();
  await K.go(`${K.origin}/agents/?chat=${chat}&speed=25`); await until('document.querySelectorAll("#artifacts .tab").length === 13');
  const c = await list();
  ok("AN-reload", atTop(c, ["more.py", ...newest]) && (await tabs()) === order, "after a reload: the same order, and the tabs in theirs", { c, order, tabs: await tabs() });

  await press(`[...document.querySelectorAll(${JSON.stringify(`${D} .arts-item`)})].at(-1)`); await until(`document.querySelector("#artifacts .tab.on")?.dataset.tab?.endsWith("/f01.py")`);
  const d = await list();
  ok("AN-again", atTop(d, ["f01.py", "more.py", ...newest.slice(0, -1)]) && (await tabs()) === order, "an old one opened again comes first; the tabs stay as they were", { d, order, tabs: await tabs() });
  await shut();

  await K.say("tool made.md"); await until(`document.querySelector("#arts-top").textContent.includes("14")`);
  const e = await list();
  ok("AN-agent", e.names[0] === "made.md" && e.names[1] === "f01.py" && e.top === 0, "one the agent writes comes first", e);
  await shut();

  // (entries from before times were kept: no opening known, and the files the person opened have no turn)
  await ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("sb-art-opened-v1:")) localStorage.removeItem(k); return true; })()`);
  await open("f05.py");
  const f = await list(), kept = await tabs(), rest = kept.split(",").filter((x) => x !== "f05.py" && x !== "made.md").reverse();
  ok("AN-old", f.names.join() === ["f05.py", "made.md", ...rest].join() && f.says.slice(2).every((x) => !/\d:\d\d/.test(x)), "those without a time are below those with one, the one added last first", { f, kept });
  await shut();
  ok("AN-kept", await ev(`(() => { const v = Object.entries(localStorage).filter(([k]) => k.startsWith("sb-art-opened-v1:")); return v.length === 1 && !/\\.py|\\.md|\\//.test(v[0][1]); })()`), "what's kept has no file's name in it");
});
