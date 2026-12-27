// ci: web-artifacts.1 order=60 runner=bun chrome
// More of a host's TimeTravel (test-agents-host-timetravel.mjs): a notebook's; a file put into the Trash and back, with another
// made under its name meanwhile; one renamed elsewhere while it is open, and another in its place; a browser whose storage was wiped; and a file moved to another host, whose versions go along,
// or are said not to.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-host-timetravel-more.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import "../workspace/tt-on-suites.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { file, H, hostAgain, hostOpts, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { HOST, home, on, put } from "./host-timetravel-rig.mjs";
import { startHost } from "../../host/src/main.ts";

put("gone.md", "# Gone\n"); put("goes.md", "# Goes\n"); put("stays.md", "# Stays\n");
const far = mkdtempSync(join(tmpdir(), "sb-agents-tt-far-")); mkdirSync(join(far, "there"));
const H2 = startHost({ ...hostOpts, dir: join(home, ".second-host"), name: "far box", home: far, work: join(far, "work"), port: 0 });

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));

  // ---- a notebook
  const tt = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, ttInfo = `(${tt}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`;
  const travel = async (P) => { await P.press(`document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="timetravel"]')`).catch(() => P.ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`)); await P.until(`/^Version/.test(${ttInfo})`, 10000); };
  await A.show();
  await A.ev(`(() => { const t = ${A.cell("after")}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
  await A.send("Input.insertText", { text: "# typed in A\n" });
  for (const t = Date.now(); Date.now() - t < 15000 && !/typed in A/.test(readFileSync(file, "utf8")); ) await sleep(100);
  const mine = await A.all("/proj/run.ipynb");
  ok("HT-notebook", mine >= 1, "a notebook's versions go to its host as well", [await A.kept(), await A.sent()]);
  await B.show(); await travel(B);
  const others = await B.seen(`/ · Chrome on Linux/.test(${ttInfo})`, 15000) || await (async () => { for (let i = 0; i < 9; i++) { await B.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); if (await B.ev(`/ · Chrome on Linux/.test(${ttInfo})`)) return true; } return false; })().catch(() => false);
  ok("HT-notebook-other", others && await B.seen(`[...${tt}.querySelectorAll("textarea")].some((t) => /typed in A/.test(t.value))`, 5000), "…and the other browser shows them", await B.ev(`[${ttInfo}, ${tt}?.innerText.slice(0, 300)]`));
  await B.shot("notebook"); await B.press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);

  // ---- into the Trash and back
  const LOC = `machine:${H.transport.keys.id}`;
  await A.openFile("gone.md"); await A.type("\nBefore the Trash.\n"); await A.all("/proj/gone.md");
  // (closed there: a browser that goes on with the new file under that name has one history of both, and sends all of it)
  await A.press(`document.querySelector("#artifacts .tab-wrap.on [data-close], #artifacts .tab-wrap.on .tab-x, #artifacts .tab-wrap.on button:last-child")`);
  await A.ev(`(${A.row("gone.md")}.focus(), true)`); await A.key("Delete", "Delete", 46);
  if (await A.seen(`!!document.querySelector("dialog[open] button.primary, dialog[open] .sb-yes")`, 800)) await A.press(`document.querySelector("dialog[open] button.primary, dialog[open] .sb-yes")`);
  await A.until(`!${A.row("gone.md")}`, 10000);
  put("gone.md", "# Another of that name\n"); await sleep(1500);
  await B.openFile("gone.md"); await B.type("\nThe new one.\n"); const own = await B.all("/proj/gone.md"); await B.travel(); await sleep(1500);
  ok("HT-trash-new", own >= 2 && await B.many() === own && !(await B.back(/Before the Trash/)), "a file made under the name of one in the Trash: it has only its own versions", [own, await B.info()]);
  await B.leave();
  await A.press(`[...document.querySelectorAll("#side-files-body .ft-trashrow")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})`);
  const back = `[...document.querySelectorAll(".ft-trash .ft-trash-item")].find((r) => r.querySelector(".ft-trash-name")?.textContent === "gone.md")?.querySelector("button.primary")`;
  await A.until(`!!${back}`, 10000); await A.press(back);
  await B.until(`!!${B.row("gone (restored).md")}`, 15000);
  await B.openFile("gone (restored).md"); await B.type("\nAfter it.\n"); await B.travel(); await B.manyAre(3);
  const was = await B.back(/Before the Trash/);
  ok("HT-restored", !!was, "put back from the Trash under another name: its versions are there", [await B.info(), was]);
  await B.leave();

  // ---- renamed elsewhere, and another file under its name, while it's open here and its last versions haven't gone
  put("two.md", "# The first of two\n"); await sleep(1500);
  await A.openFile("two.md"); await A.type("\nMade of the first.\n"); await A.all("/proj/two.md");
  HOST.silent = true;
  await A.type("\nNot sent yet.\n");
  await B.rename(B.row("two.md"), "one.md"); await B.until(`!!${B.row("one.md")}`, 10000);
  put("two.md", "# Quite another\n");
  ok("HT-other-shown", await A.seen(`/Quite another/.test(document.querySelector("#artifacts .pane-host:not([hidden])")?.innerText ?? "")`, 15000), "the other file is shown where the first one was", await A.ev(`document.querySelector("#artifacts .pane-host:not([hidden])")?.innerText.slice(0, 300)`));
  HOST.silent = false;
  await hostAgain(); await A.online(); await B.online();
  await A.type("\nMade of the other.\n"); const its = await A.all("/proj/two.md", 40000);
  await A.travel(); await sleep(1500);
  ok("HT-other-own", its === 2 && await A.many() === 2 && !(await A.back(/Made of the first/)), "…with its own versions alone, and what is written now is kept as its", [its, await A.info(), await A.kept()]);
  await A.leave();
  await B.openFile("one.md"); await B.travel(); await B.manyAre(3); await sleep(500);
  const newest = await B.info(); const top1 = await B.body(), other = await B.back(/Quite another|Made of the other/);
  ok("HT-first-whole", /Not sent yet/.test(top1) && !other, "…and the first one, under its new name, has what was still to go, and nothing of the other", [newest, top1, other]);
  await B.leave();

  // ---- moved to another host
  const LOC2 = `machine:${H2.transport.keys.id}`;
  const row2 = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC2)} && r.dataset.path.split("/").pop() === ${JSON.stringify(n)})`;
  const pair = async (P) => {
    await P.go(`${await P.ev("location.origin")}/agents/?editor=plain&speed=20#${H2.transport.pairing().query}`);
    await P.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await P.press(`document.querySelector('dialog[open] .sb-yes')`);
    await P.until(`document.querySelectorAll("#threads .thost .conn.on").length === 2 && !!${row2("there")}`, 40000);
  };
  await A.openFile("goes.md"); await A.type("\nWritten at home.\n"); await A.all("/proj/goes.md");
  await A.openFile("stays.md"); await A.type("\nAlso at home.\n"); await A.all("/proj/stays.md");
  await pair(A);
  const move = async (n) => {
    if (!(await A.seen(`!!${A.row(n)}`, 2500))) await A.press(A.row("proj")); await A.until(`!!${A.row(n)}`, 10000);
    await A.ev(`(${A.row(n)}.focus(), true)`); await A.key("x", "KeyX", 88, 2);
    await A.ev(`(${row2("there")}.focus(), true)`); await A.key("v", "KeyV", 86, 2);
    await A.until(`document.body.innerText.includes("Moved ${n}")`, 20000);
    return A.ev(`document.body.innerText.split("\\n").find((l) => /Moved ${n}/.test(l))`);
  };
  const said = await move("goes.md");
  ok("HT-moved-said", /^Moved goes\.md to there$/.test(said.replace("✕", "").trim()), "moved to another host, its versions with it: nothing more is said", said);
  await pair(B);
  if (!(await B.seen(`!!${row2("goes.md")}`, 1500))) await B.press(row2("there")); await B.until(`!!${row2("goes.md")}`, 10000);
  await B.press(row2("goes.md")); await B.until(`document.querySelector("#artifacts .pane-host:not([hidden]) .place-name")?.textContent === "goes.md"`, 10000);
  await B.type("\nAnd at the other.\n"); await B.travel(); await B.manyAre(4);
  const first1 = await B.back(/^(?!.*Written)[^]*Goes/s);
  ok("HT-moved", !!first1, "…and another browser has them there, back to the first", [await B.info(), first1]);
  await B.shot("moved"); await B.leave();
  HOST.old = true;
  const not = await move("stays.md");
  ok("HT-moved-not", /^Moved stays\.md to there; TimeTravel's versions of it are still in lab box, and follow as soon as they can$/.test(not.replace("✕", "").trim()), "a host that can't take them yet: said, with where they are", not);
  await A.shot("moved-not");
  HOST.old = false;

  // ---- its storage wiped
  await B.send("Storage.clearDataForOrigin", { origin: await B.ev("location.origin"), storageTypes: "all" });
  const none = Object.keys(await B.kept()).length;
  await B.go(`${await B.ev("location.origin")}/agents/?speed=20&setup=1`);
  await B.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await pair1(B);
  await B.openFile("gone (restored).md"); await B.type("\nOnce more.\n"); await B.travel(); await B.manyAre(4);
  ok("HT-wiped", none === 0 && !!(await B.back(/^(?!.*(After it|Once more))[^]*Before the Trash/s)), "a browser whose storage was wiped, paired again: all of them are there, its own from before too", [none, await B.info()]);
  ok("HT-more-quiet", ![A, B].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B].map((P) => P.exceptions));
  H2.stop(); rmSync(far, { recursive: true, force: true });
});
async function pair1(P) {
  await P.go(`${await P.ev("location.origin")}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await P.press(`document.querySelector('dialog[open] .sb-yes')`);
  await P.online();
}
