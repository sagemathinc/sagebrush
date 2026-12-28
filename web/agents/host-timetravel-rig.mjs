// What the suites of a host's TimeTravel share (test-agents-host-timetravel.mjs, -more.mjs): a host that can be one from
// before it kept versions, and what a person does with a file and its versions in a browser.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { file, sleep } from "./notebook-behind-rig.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

export const proj = dirname(file), home = dirname(proj), put = (n, t) => writeFileSync(join(proj, n), t), store = join(home, ".sagebrush-host", "history");
/** `old`: it doesn't know these calls. `silent`: it never answers when versions are sent. */
export const HOST = { old: false, silent: false };
const call = VerbTable.prototype.call;
VerbTable.prototype.call = function (name, ...a) { return HOST.silent && name === "history.add" ? new Promise(() => {}) : call.call(this, HOST.old && /^history\./.test(name) ? "history.none" : name, ...a); };
/** In the page: what a history's name is without the account that is in ("" where it is another's: notebook/stores.js). */
export const NAMES = `(async () => { const who = localStorage.getItem("sb-hosts-owner"), h = who ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\\n" + who)))].map((x) => x.toString(16).padStart(2, "0")).join("") : "", of = "of:" + h + ":"; return (name) => (name.startsWith(of) ? name.slice(of.length) : ""); })()`;
export const on = (P) => {
  const { ev, seen, until, press, row, send } = P;
  const pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`, q = (s) => `${pane}?.querySelector(${JSON.stringify(s)})`, T = (s) => `${pane}?.querySelector(".tt-panel:not([hidden])")?.querySelector(${JSON.stringify(s)})`;
  const turn = `[...(${pane}?.querySelectorAll(".mode-toggle") ?? [])].find((b) => !b.hidden && /Edit$|^View$/.test(b.textContent))`;
  const FIELD = `[...document.querySelectorAll('#artifacts textarea.lf-edit, #artifacts textarea.code-edit, #artifacts .mb-edit textarea')].find((x) => x.offsetParent !== null)`;
  const O = {
    ...P,
    shot: async (name) => { if (!process.env.SHOTS) return; await sleep(400); writeFileSync(join(process.env.SHOTS, `tt-host-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); },
    dark: (d) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: d ? "dark" : "light" }] }),
    openFile: async (n) => { if (!(await seen(`!!${row(n)}`, 2500))) { await until(`!!${row("proj")}`, 15000); await press(row("proj")); } await until(`!!${row(n)}`, 10000); await press(row(n)); await until(`${q(".place-name")}?.textContent === ${JSON.stringify(n)}`, 10000); },
    type: async (t) => {
      await until(`!!${turn}`, 10000); if (await ev(`/Edit/.test(${turn}.textContent)`)) await press(turn);
      if (!(await seen(`!!${FIELD}`, 1500))) { const [x, y] = await ev(`(() => { const r = [...${pane}.querySelectorAll(".mb-block")].at(-1).getBoundingClientRect(); return [r.x + 40, r.y + r.height - 6]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await until(`!!${FIELD}`, 5000); }
      await ev(`(() => { const t = ${FIELD}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
      await send("Input.insertText", { text: t }); await sleep(800); await until(`${q(".saved")}?.textContent === "Saved"`, 10000);
    },
    travel: async () => { await until(`!!${q(".place-more")} && !${q(".place-more")}.hidden`, 15000); await press(q(".place-more")); await until(`!!document.querySelector('[data-f="timetravel"]')`, 3000); await press(`document.querySelector('[data-f="timetravel"]')`); await until(`!!${pane}?.querySelector(".tt-panel:not([hidden]) .tt-info")?.textContent`, 10000); },
    /** connected to the host (again) */
    online: () => until(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 40000),
    /** a file's versions here, and all of them read back from the host */
    //  (where versions stay in their browser, tt-on.ts: once no more come)
    all: async (p, ms = 20000) => { let was = 0, since = Date.now(); for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const k = (await O.kept())[p] ?? 0; if (k !== was) { was = k; since = Date.now(); } if (k && (globalThis.sbHistories ? (await O.sent())[p] === k : Date.now() - since > 1500)) return k; } return 0; },
    leave: () => press(T('button[aria-label="Close TimeTravel"]')),
    older: () => press(T('button[title="Older version"]')),
    info: () => ev(`${T(".tt-info")}?.textContent`), body: () => ev(`${T(".tt-body")}?.innerText`), note: () => ev(`${T(".tt-note")}?.textContent`),
    /** how many versions are shown */
    many: async () => +(/ of (\d+) · /.exec(await O.info() ?? "")?.[1] ?? 0),
    /** …once there are `n` or more (as others' come) */
    manyAre: async (n, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if ((await O.many()) >= n) return true; return false; },
    /** back through the versions to one whose text is so: its line, or null */
    back: async (re) => {
      for (let i = await O.many(); i > 0; i--) {
        await until(`!/^\\s*$/.test(${T(".tt-body")}?.innerText ?? "")`, 5000).catch(() => {}); await sleep(80);
        if (re.test(await O.body())) return O.info();
        if (i > 1) await O.older();
      }
      return null;
    },
    infoIs: (re, ms = 15000) => seen(`${re}.test(${T(".tt-info")}?.textContent ?? "")`, ms),
    /** how many versions are kept in this browser of a host's files, for the account that is in, by path */
    kept: (dbs = ["sagebrush-history", "sagebrush-board-history"]) => ev(`${NAMES}.then((mine) => Promise.all(${JSON.stringify(dbs)}.map((name) => new Promise((ok) => { const r = indexedDB.open(name); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => ok([]); r.onsuccess = () => { const a = r.result.transaction("history").objectStore("history").getAllKeys(); a.onsuccess = () => { r.result.close(); ok(a.result); }; }; }))).then((l) => { const o = {}; for (const [nb] of l.flat()) { const m = /^place:machine:[^:]+:(.*)$/.exec(mine(nb)); if (m) o[m[1]] = (o[m[1]] ?? 0) + 1; } return o; }))`),
    /** what this browser noted the host to have, by path */
    sent: () => ev(`${NAMES}.then((mine) => new Promise((ok) => { const r = indexedDB.open("sagebrush-timetravel"); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => ok({}); r.onsuccess = () => { const o = {}, c = r.result.transaction("notes").objectStore("notes").openCursor(); c.onsuccess = () => { const x = c.result; if (!x) { r.result.close(); return ok(o); } const m = x.key[0] === "sent" && /^place:machine:[^:]+:(.*)$/.exec(mine(x.key[2])); if (m) o[m[1]] = x.value.n; x.continue(); }; }; }))`),
  };
  return O;
};
