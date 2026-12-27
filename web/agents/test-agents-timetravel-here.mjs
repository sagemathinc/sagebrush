// ci: web-artifacts.1 order=62 runner=bun chrome
// TimeTravel of a host's files where each browser keeps its own versions (web/workspace/tt-on.ts off, as this version is),
// in two browsers paired with a real host: a Markdown file and a whiteboard beside a chat have their versions, to look at and
// to go back to, and say that they are in this browser; nothing of them is in the host's folder, the host isn't called for
// them, nothing is said of other browsers', and a sign-out leaves them all here.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-timetravel-here.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { home, on, proj, put, store } from "./host-timetravel-rig.mjs";

const calls = new Set(), call = VerbTable.prototype.call;
VerbTable.prototype.call = function (name, ...a) { calls.add(name); return call.call(this, name, ...a); };
const OTHERS = /other browser|every browser|haven't reached|Chrome on/i;
put("notes.md", "# Notes\n\nThe first line.\n");
put("plan.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", kind: "note", text: "At first.", x: 0, y: 0 }], edges: [] }, null, 1) + "\n");

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));
  await A.openFile("notes.md"); await A.type("\nTyped in A.\n");
  await B.openFile("notes.md"); await B.type("\nTyped in B.\n"); await A.seen(`document.querySelector("#artifacts").textContent.includes("Typed in B")`);
  await A.travel();
  const all = [await A.info(), await A.note()];
  ok("TH-mine", (await A.many()) >= 2 && /Typed in A/.test(await A.body()), "a Markdown file's versions made in this browser", all);
  ok("TH-words", /kept in this browser/.test(all[1]) && !OTHERS.test(all.join(" ")), "…said to be in this browser, and nothing of others'", all);
  await A.shot("here");
  const older = await A.back(/^(?!.*Typed in)[^]*The first line/s);
  ok("TH-older", !!older && !OTHERS.test(older), "…each as it was, back to the first", older);
  await A.leave();
  await A.openFile("plan.board.json"); await sleep(800);
  put("plan.board.json", readFileSync(join(proj, "plan.board.json"), "utf8").replace("At first.", "And then.")); await sleep(4000);
  await A.travel(); await A.manyAre(2);
  const board = [await A.info(), await A.note()];
  ok("TH-board", (await A.many()) >= 2 && /kept in this browser/.test(board[1]) && !OTHERS.test(board.join(" ")), "a whiteboard beside a chat has its own too", board);
  await A.shot("here-board"); await A.leave();
  // ---- nothing of it at the host
  await sleep(4000);
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
  ok("TH-host", !existsSync(store) && !files(home).some((f) => /jsonl\.gz|timetravel/i.test(f)), "the host has no folder for versions, nor a file of them", files(home).filter((f) => /history/.test(f)));
  ok("TH-calls", ![...calls].some((c) => c.startsWith("history.")) && calls.has("fs.home"), "…and is never called for them", [...calls]);
  ok("TH-noted", !(await A.ev(`indexedDB.databases().then((l) => l.some((d) => d.name === "sagebrush-timetravel"))`)), "nothing is noted as sent");
  // ---- a sign-out: as before there was any of it
  const words = await A.ev(`Promise.resolve(__sbAccountHooks.versions?.() ?? "")`), had = await A.kept();
  ok("TH-said", words === "", "before a sign-out nothing is said of versions", words);
  await A.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`); await sleep(2500);
  const left = await A.kept();
  ok("TH-signed-out", had["/proj/notes.md"] >= 2 && Object.keys(had).every((p) => left[p] === had[p]), "a sign-out: every version stays in this browser", [had, left]);
  ok("TH-quiet", ![A, B].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B].map((P) => P.exceptions));
});
