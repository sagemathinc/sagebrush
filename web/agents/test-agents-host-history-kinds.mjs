// ci: web-artifacts.1 order=59 runner=bun chrome
// What is kept here of a host's files is kept for the account it was made by (test-agents-host-history-whose.mjs, for a
// notebook), whatever the file is: a text, a LaTeX document, a whiteboard, each in the editor it has beside a chat.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-host-history-kinds.mjs
import "../own-home.mjs";
import { H, ok, sleep, suite } from "./notebook-behind-rig.mjs";
import { NAMES, on, put } from "./host-timetravel-rig.mjs";

const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };
const FILES = {
  "notes.md": (t) => `# Notes\n\n${t}\n`,
  "paper.tex": (t) => `\\documentclass{article}\n\\begin{document}\n${t}\n\\end{document}\n`,
  "plan.board.json": (t) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", kind: "note", text: t, x: 0, y: 0 }], edges: [] }, null, 1) + "\n",
};
const names = Object.keys(FILES), START = "As it was.";
for (const n of names) put(n, FILES[n](START));

await suite(async (first) => {
  const A = on(first), paths = names.map((n) => `/proj/${n}`);
  /** How many versions are kept here of each, under its own name. */
  const kept = async () => { const k = await A.kept(); return paths.map((p) => k[p] ?? 0); };
  /** How many versions have `words`: of the account's that is in, or (`any`) whoever's. */
  const have = (words, any = false) => A.ev(`${NAMES}.then((mine) => Promise.all(["sagebrush-history", "sagebrush-board-history"].map((name) => new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => { const q = r.result.transaction("history").objectStore("history").getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.filter((x) => (${any} || mine(x.nb)) && JSON.stringify(x.env ?? "").includes(${JSON.stringify(words)})).length); }; }; }))).then((l) => l[0] + l[1]))`);
  const as = async (who) => {
    await A.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`); await sleep(1500);
    await A.ev(`(localStorage.setItem("sb-hosts-owner", ${JSON.stringify(who)}), sessionStorage.clear(), true)`);
    await A.go(`${await A.ev("location.origin")}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
    await A.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await A.press(`document.querySelector('dialog[open] .sb-yes')`); await A.online();
  };
  /** Each file opened, and changed where it is: a version of how it was, and one of this. */
  const change = async (words) => {
    for (const [i, n] of names.entries()) {
      const was = (await kept())[i];
      await A.openFile(n); await sleep(2500); put(n, FILES[n](words)); await wait(async () => (await kept())[i] > was); await sleep(600);
      put(n, FILES[n](START)); await wait(async () => (await kept())[i] > was + 1); await sleep(600);
    }
  };
  await as("acct-1"); await change("Words of the first.");
  const k1 = await kept();
  ok("HK-kept", k1.every((n) => n === 3), "each kind of file has its versions", k1);
  await as("acct-2"); await change("Words of the second.");
  const k2 = await kept();
  ok("HK-own", k2.every((n) => n === 3) && !(await have("of the first")), "each account has its own, for each kind of file", [k2, await have("of the first")]);
  await A.openFile("notes.md"); await A.travel();
  ok("HK-shown", (await A.many()) === 3 && !!(await A.back(/of the second/)), "…and TimeTravel shows those", await A.info()); await A.leave();

  // (a page left open as the account changes, which hasn't heard it)
  await A.ev(`(localStorage.setItem("sb-hosts-owner", "acct-3"), true)`);
  await A.type("\nWritten late.\n"); await A.openFile("plan.board.json"); await sleep(2500); put("plan.board.json", FILES["plan.board.json"]("Changed late.")); await sleep(2500);
  ok("HK-late", !(await have("late.", true)), "a page still open from before the account changed adds nothing, to nobody's", await have("late.", true));
  put("notes.md", FILES["notes.md"](START)); put("plan.board.json", FILES["plan.board.json"](START)); await sleep(1500);

  await as("acct-1"); await A.openFile("notes.md"); await A.travel();
  ok("HK-back", (await A.many()) === 3 && !!(await A.back(/of the first/)) && !(await have("of the second")), "the first one, back, has its own again, and only those", [await A.info(), await kept(), await have("of the second")]);
  ok("HK-quiet", !A.exceptions.length, "nothing thrown in the page", A.exceptions);
});
