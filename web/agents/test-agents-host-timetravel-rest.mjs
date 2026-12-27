// ci: web-artifacts.1 order=61 runner=bun chrome
// The rest of a host's TimeTravel (test-agents-host-timetravel.mjs, -more.mjs): a notebook open in two browsers, each of
// whose versions is shown once; a LaTeX document; versions that couldn't go along to another host, and do once it can take
// them; and another account in the same browser, with the same host.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-host-timetravel-rest.mjs        (SHOTS=folder: pictures)
import "../workspace/tt-on-suites.mjs";
import "../own-home.mjs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { file, H, hostAgain, hostOpts, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { HOST, home, on, put } from "./host-timetravel-rig.mjs";
import { startHost } from "../../host/src/main.ts";

const TEX = "\\documentclass{article}\n\\begin{document}\nHello there.\n\\end{document}\n";
put("paper.tex", TEX); put("later.md", "# Later\n"); put("dropped.md", "# Dropped\n"); put("theirs.md", "# Theirs\n");
const far = mkdtempSync(join(tmpdir(), "sb-agents-tt-rest-")); mkdirSync(join(far, "there"));
const farOpts = { ...hostOpts, dir: join(home, ".second-host"), name: "far box", home: far, work: join(far, "work") };
let H2 = startHost({ ...farOpts, port: 0 });
const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));

  // ---- a notebook open in both
  const nb = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, info = `(${nb}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`, count = (P) => P.ev(`+(/ of (\\d+)/.exec(${info})?.[1] ?? 0)`);
  const cell = `[...document.querySelectorAll("#artifacts .nb-root .cell")].find((c) => c.offsetParent && /print\\("x is", x\\)/.test(c.querySelector("textarea")?.value))`;
  const typed = async (P, words) => {
    await P.until(`!!${cell}?.querySelector("textarea")`, 20000);
    await P.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
    await P.send("Input.insertText", { text: `# ${words}\n` }); await wait(() => readFileSync(file, "utf8").includes(words));
  };
  await A.show(); await B.show();
  await typed(A, "typed in A"); await wait(() => B.ev(`/typed in A/.test(${cell}.querySelector("textarea").value)`));
  await typed(B, "typed in B"); await wait(() => A.ev(`/typed in B/.test(${cell}.querySelector("textarea").value)`));
  await A.all("/proj/run.ipynb"); await B.all("/proj/run.ipynb");
  const seenIn = async (P) => {
    await P.ev(`(document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="timetravel"], [data-nb="timetravel"]').click(), true)`); await P.until(`/^Version/.test(${info})`, 10000);
    const l = [];
    let n = 0; for (let still = 0; still < 8; await sleep(250)) { const now = await count(P); still = now === n ? still + 1 : 0; n = now; }
    for (let i = n; i > 0; i--) {
      l.push(await P.ev(`[${info}, [...${nb}.querySelectorAll("textarea")].map((t) => t.value).join("|")]`));
      if (i > 1) { await P.press(`${nb}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); }
    }
    await P.press(`${nb}.querySelector('[aria-label="Close TimeTravel"]')`);
    return l.map(([i, text]) => ({ whose: / · Chrome on Linux/.test(i) ? "other" : / · this browser/.test(i) ? "own" : i, text }));
  };
  const inA = await seenIn(A), inB = await seenIn(B), of = (l, a, b) => l.filter((x) => /typed in A/.test(x.text) === a && /typed in B/.test(x.text) === b).map((x) => x.whose).join();
  ok("HT-notebook-once", inA.length === inB.length && new Set(inA.map((x) => x.text)).size === inA.length && inA.every((x, i) => x.text === inB[i].text), "a notebook open in two browsers: each of its texts is one version, in both alike", [inA, inB]);
  ok("HT-notebook-whose", of(inA, true, false) === "own" && of(inA, true, true) === "other" && inA.length === 3 && of(inB, true, false) === "other" && of(inB, true, true) === "own", "…with the browser that made it", [inA, inB].map((l) => l.map((x) => [x.whose, x.text.match(/# typed in ./g)])));

  const last = /# typed in B\n# typed in A\n/;
  ok("HT-notebook-text", last.test(inA[0].text) && last.test(inB[0].text), "…and each is the notebook as it was, with what the other one had written", [inA[0].text.slice(0, 80), inB[0].text.slice(0, 80)]);

  // ---- a LaTeX document, in its own editor
  const doc = `document.querySelector("#artifacts .pane-host:not([hidden]) iframe").contentDocument`, src = `${doc}.querySelector(".tex-src")`, T = `${doc}.querySelector(".tt-panel:not([hidden])")`;
  const texOpen = async (P) => { await P.openFile("paper.tex"); await P.until(`!!${src} && /Hello/.test(${src}.value) && !${src}.readOnly`, 40000); };
  // (its source beside the page: it opens on the page alone otherwise)
  for (const P of [A, B]) await P.ev(`(localStorage.setItem("sagebrush-tex-view", '{"last":"both"}'), true)`);
  await texOpen(A);
  // (a document opens as its PDF alone: to type in it, its source is shown first)
  await A.press(`${doc}.querySelector('.tex-view [data-view="source"]')`); await A.until(`${src}.offsetParent !== null`, 5000);
  await A.ev(`(() => { const t = ${src}, k = t.value.indexOf("there."); t.focus(); t.setSelectionRange(k, k); ${doc}.execCommand("insertText", false, "again, "); return true; })()`);
  ok("HT-tex-typed", !!(await wait(async () => (await A.all("/proj/paper.tex")) >= 2)), "(typed in one browser, and sent to the host)", await A.ev(`${src}.value`));
  await texOpen(B);
  await B.press(`${doc}.querySelector(".tex-more")`); await B.until(`!!${doc}.querySelector('[data-f="timetravel"]')`, 5000); await B.press(`${doc}.querySelector('[data-f="timetravel"]')`);
  ok("HT-tex", await B.seen(`/^Version 2 of 2 · .* · Chrome on Linux/.test(${T}?.querySelector(".tt-info")?.textContent ?? "")`, 15000), "a LaTeX document: another browser's versions are in its editor", await B.ev(`${T}?.querySelector(".tt-info")?.textContent`));
  await B.press(`${T}.querySelector('button[title="Older version"]')`);
  ok("HT-tex-old", await B.seen(`${T}?.querySelector(".tt-body pre")?.textContent === ${JSON.stringify(TEX)}`, 5000), "…back to how it was", await B.ev(`${T}?.querySelector(".tt-body")?.innerText`));
  await B.shot("tex");

  // ---- moved to a host that can't take the versions yet
  const LOC2 = `machine:${H2.transport.keys.id}`, row2 = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC2)} && r.dataset.path.split("/").pop() === ${JSON.stringify(n)})`;
  for (const n of ["later.md", "dropped.md"]) { await A.openFile(n); await A.type(`\nWritten at home.\n`); await A.all(`/proj/${n}`); }
  await A.go(`${await A.ev("location.origin")}/agents/?editor=plain&speed=20#${H2.transport.pairing().query}`);
  await A.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await A.press(`document.querySelector('dialog[open] .sb-yes')`);
  const both = `document.querySelectorAll("#threads .thost .conn.on").length === 2`;
  await A.until(`${both} && !!${row2("there")}`, 40000);
  /** the files noted as still to go along */
  const waits = () => A.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-timetravel"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result.filter((k) => k[0] === "again").map((k) => k[2].split("/").pop())); }; }; })`);
  HOST.old = true;
  for (const n of ["later.md", "dropped.md"]) {
    if (!(await A.seen(`!!${A.row(n)}`, 2500))) await A.press(A.row("proj")); await A.until(`!!${A.row(n)}`, 10000);
    await A.ev(`(${A.row(n)}.focus(), true)`); await A.key("x", "KeyX", 88, 2); await A.ev(`(${row2("there")}.focus(), true)`); await A.key("v", "KeyV", 86, 2);
    await A.until(`document.body.innerText.includes("Moved ${n}")`, 20000);
  }
  const noted = await waits();
  rmSync(join(far, "there", "dropped.md"));
  HOST.old = false;
  const port2 = H2.transport.loopbackPort; H2.stop(); await hostAgain(); H2 = startHost({ ...farOpts, port: port2 });
  await A.until(both, 40000);
  const gone = await wait(async () => !(await waits()).length, 40000);
  ok("HT-moved-later", noted.sort().join() === "dropped.md,later.md" && !!gone, "the hosts updated: what was still to go along goes, and a file deleted in its new place is waited for no more", [noted, await waits()]);
  if (!(await A.seen(`!!${row2("later.md")}`, 1500))) await A.press(row2("there")); await A.until(`!!${row2("later.md")}`, 10000);
  await A.press(row2("later.md")); await A.until(`document.querySelector("#artifacts .pane-host:not([hidden]) .place-name")?.textContent === "later.md"`, 10000);
  await A.travel(); await A.manyAre(2);
  ok("HT-moved-came", !!(await A.back(/^(?!.*Written)[^]*Later/s)) && !existsSync(join(far, "there", "dropped.md")), "…its versions are there, back to the first", await A.info());
  await A.leave();

  // ---- another account in this browser, with the same host
  const as = async (who) => {
    await A.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`); await sleep(1500);
    await A.ev(`(${who ? `localStorage.setItem("sb-hosts-owner", ${JSON.stringify(who)})` : `localStorage.removeItem("sb-hosts-owner")`}, sessionStorage.clear(), true)`);
    await A.go(`${await A.ev("location.origin")}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
    await A.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await A.press(`document.querySelector('dialog[open] .sb-yes')`); await A.online();
  };
  await as("acct-1");
  HOST.silent = true;
  await A.openFile("theirs.md"); await A.type("\nOnly the first account's.\n"); put("theirs.md", "# Theirs, clean\n"); await A.until(`/clean/.test(document.querySelector("#artifacts .pane-host:not([hidden])").innerText)`, 15000); await sleep(800);
  const had = (await A.kept())["/proj/theirs.md"];
  await as("acct-2"); HOST.silent = false; await hostAgain(); await A.online(); await B.online();
  await A.openFile("theirs.md"); await A.type("\nThe second's.\n"); await A.all("/proj/theirs.md"); await A.travel(); await sleep(1500);
  const secret = /Only the first/;
  ok("HT-account", had >= 3 && !(await A.back(secret)), "another account with the same host here: each has its own versions, also those no host has yet", [had, await A.info()]);
  await A.leave();
  await B.openFile("theirs.md"); await B.travel(); await B.manyAre(2); await sleep(1000);
  ok("HT-account-host", await B.many() >= 2 && !(await B.back(secret)), "…and only its own go to the host", await B.info());
  await B.leave();
  await as("acct-1");

  const back = await wait(async () => { await B.openFile("theirs.md"); await B.travel(); await sleep(1000); const r = await B.back(secret); await B.leave(); return r; }, 30000);
  ok("HT-account-back", !!back, "the first one back: its own are here again, and go to the host", [back, await A.kept(), await A.sent()]);
  ok("HT-rest-quiet", ![A, B].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B].map((P) => P.exceptions));
  H2.stop(); rmSync(far, { recursive: true, force: true });
});
