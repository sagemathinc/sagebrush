// ci: web-artifacts.1 order=58 runner=bun chrome
// What is kept here of a host's files (a notebook's TimeTravel) is kept for the account it was made by: with the same host
// here, each account has its own, and has it again each time it is back.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-host-history-whose.mjs
import "../own-home.mjs";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { file, H, ok, sleep, suite } from "./notebook-behind-rig.mjs";

const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };
const cell = `[...document.querySelectorAll("#artifacts .nb-root .cell")].find((c) => c.offsetParent && /print\\("x is", x\\)/.test(c.querySelector("textarea")?.value))`;
const tt = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, info = `(${tt}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`;

await suite(async (A) => {
  const typed = async (words) => {
    await A.until(`!!${cell}`, 20000);
    await A.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
    await A.send("Input.insertText", { text: `# ${words}\n` }); await wait(() => readFileSync(file, "utf8").includes(words)); await sleep(800);
  };
  /** The host's list goes, another account is in, and has the same host. */
  const as = async (who) => {
    await A.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`); await sleep(1500);
    await A.ev(`(${who ? `localStorage.setItem("sb-hosts-owner", ${JSON.stringify(who)})` : `localStorage.removeItem("sb-hosts-owner")`}, sessionStorage.clear(), true)`);
    await A.go(`${await A.ev("location.origin")}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
    await A.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await A.press(`document.querySelector('dialog[open] .sb-yes')`);
    await A.until(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 40000);
    await A.show(); await A.until(`!!${cell}`, 20000); await sleep(1000);
  };
  const versions = async () => {
    await A.ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`); await A.until(`/^Version/.test(${info})`, 10000); await sleep(800);
    const l = [];
    for (let i = await A.ev(`+(/ of (\\d+)/.exec(${info})?.[1] ?? 0)`); i > 0; i--) {
      l.push(await A.ev(`[...${tt}.querySelectorAll("textarea")].map((t) => t.value).join("\\n")`));
      if (i > 1) { await A.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); }
    }
    await A.press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);
    return l;
  };
  const start = readFileSync(file, "utf8");
  // (what a browser has from before it was kept whose it is: whoever has the host now)
  await A.show(); await typed("before anyone signed in");
  await as("acct-1"); const l0 = await versions();
  ok("HW-adopted", l0.length >= 2 && l0.some((x) => /before anyone/.test(x)), "what was kept with nobody signed in goes on with the account that signs in", l0.length);
  await typed("the first account's"); writeFileSync(file, start); await wait(() => A.ev(`!/first account/.test(${cell}.querySelector("textarea").value)`)); await sleep(800);
  await as("acct-2"); const l2 = await versions();
  ok("HW-other", l2.length === 1 && !l2.some((x) => /first account|before anyone/.test(x)), "each account has its own: a second one, with the same host here, begins with the notebook as it is", l2);
  await typed("the second's"); writeFileSync(file, start); await wait(() => A.ev(`!/the second's/.test(${cell}.querySelector("textarea").value)`)); await sleep(800);
  // (a page left open as the account changes, which hasn't heard it)
  const rows = () => A.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => { const q = r.result.transaction("history").objectStore("history").getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.filter((x) => x.env).length); }; }; })`);
  const n = await rows();
  await A.ev(`(localStorage.setItem("sb-hosts-owner", "acct-3"), true)`); await typed("late"); await sleep(1000);
  ok("HW-late", (await rows()) === n, "a page still open from before the account changed adds nothing to the new one's", [n, await rows()]);
  await A.ev(`(localStorage.setItem("sb-hosts-owner", "acct-2"), true)`); writeFileSync(file, start); await wait(() => A.ev(`!/late/.test(${cell}.querySelector("textarea").value)`)); await sleep(800);
  await as(null); const l3 = await versions();
  ok("HW-nobody", l3.length === 1, "…and so does whoever has it with no account", l3);
  await as("acct-1"); const l1 = await versions();
  ok("HW-back", l1.some((x) => /the first account's/.test(x)) && l1.some((x) => /before anyone/.test(x)) && !l1.some((x) => /the second's/.test(x)), "the first one, back, has its own again, and only those", l1);

  // ---- kept before each account had its own (under the notebook's name alone): by who was signed in as each version was made
  const hash = (id) => createHash("sha256").update(`sagebrush-account\n${id}`).digest("hex");
  /** All of it as it was kept then, and these were in here: [account, the part of the versions made in its time]. */
  const before = (turns) => A.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => {
    const tx = r.result.transaction("history", "readwrite"), st = tx.objectStore("history"), q = st.getAll();
    q.onsuccess = () => { const l = q.result.filter((x) => /^(of:[^:]*:)?place:/.test(x.nb)).map((x) => x.env.wall).sort((a, b) => a - b), at = (f) => l[Math.round(f * (l.length - 1))];
      localStorage.setItem("sagebrush-signed-in-turns", JSON.stringify(${JSON.stringify(turns)}.map(([who, from, to]) => ({ who, from: at(from) + (from ? 1 : 0), read: at(from) + (from ? 1 : 0), to: at(to) }))));
      for (const x of q.result) if (x.nb.startsWith("of:")) { st.delete([x.nb, x.time]); st.put({ ...x, nb: x.nb.replace(/^of:[^:]*:/, "") }); } };
    tx.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
  await before([[hash("acct-5"), 0, 1]]);
  await as("acct-4"); const l4 = await versions();
  ok("HW-before", l4.length === 1, "what is from before that was noted is kept for the account that was in as it was made", l4);
  await as("acct-5"); const l5 = await versions();
  ok("HW-before-its", l5.some((x) => /the first account's/.test(x)), "…which has it, once it has the host here", l5);
  await before([[hash("acct-6"), 0, 0.5], [hash("acct-5"), 0.5, 1]]);
  await as("acct-5"); const l6 = await versions();
  await as("acct-6"); const l7 = await versions();
  ok("HW-several", l5.some((x) => /before anyone/.test(x)) && !l6.some((x) => /before anyone/.test(x)) && l7.some((x) => /before anyone/.test(x)) && l6.length > 1 && l7.length > 1 && l6.length + l7.length >= l5.length, "versions of two accounts' time in one history: each has those of its own", [l5.length, l6, l7]);
  // (from before it was noted who was in: its own line, below the version shown, so that nothing moves as it comes)
  await A.ev(`(localStorage.removeItem("sagebrush-signed-in-turns"), true)`); await before([[hash("acct-6"), 1, 1]]);
  await as("acct-6"); await A.ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`); await A.until(`/^Version/.test(${info})`, 10000); await sleep(800);
  const line = await A.ev(`(() => { const p = [...${tt}.querySelectorAll(".hnb-ttnote")].at(-1), v = ${tt}.querySelector(".nb-artifact"); return { text: p.checkVisibility() && p.textContent, below: p.getBoundingClientRect().top >= v.getBoundingClientRect().bottom, one: p.getClientRects().length === 1 && p.offsetHeight < 40 }; })()`);
  ok("HW-set-aside", /^Versions from before this update are kept, but not shown/.test(line.text) && line.below && line.one, "versions from before that was noted: one line below the version shown says that they are kept", line);
  await A.shot("set-aside");
  ok("HW-quiet", !A.exceptions.length, "nothing thrown in the page", A.exceptions);
});
