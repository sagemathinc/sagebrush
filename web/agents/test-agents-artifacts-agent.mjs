// ci: web-browser/remote-preview order=41 runner=bun chrome
// ci: web-artifacts.2 order=11 runner=bun chrome env=AGENTS_LATEX=1
// ci: web-artifacts.3 order=11 runner=bun chrome env=AGENTS_LATEX=0
// What the agent does to a notebook in the artifacts' pane (web/agents): a new one runs once by itself, its run_notebook
// runs in the pane, its edit by cell changes what it names and nothing else, whoever types, closes, leaves the chat or
// ends the turn meanwhile; and all of that under sync's journal, with the notebook open in another tab too. The pane
// itself: test-agents-artifacts.mjs. Both on test-artifacts-kit.mjs: the built page in headless Chromium, paired with a
// stand-in for sagebrush-agent.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-artifacts-agent.mjs
import {
  allow, artifactTurn, barText, call, canonical, cdpPort, cellForm, cellHash, cellJs, converse, docFor, editHere, ev, event,
  FENCE, freshPage, holdStore, IDB, lockWorkspace, logs, notes, ok, openNotebook, outs, pair, PANE, plainCount, putRecord,
  record, refOf, refuse, runIn, S, send, shown, site, sleep, suite, tabJs, tagOf, typeInto, until, want, write,
} from "./test-artifacts-kit.mjs";

const AGENT = "Claude"; // (the stand-in's name, test-artifacts-kit.mjs)
/** The versions a notebook's TimeTravel has, as stored: each one's step, author, first cell and number of cells. */
const timeTravel = (ref) => ev(`(async () => {
  const [H, N] = await Promise.all([import("/sagebrush-history.js"), import("/sagebrush-notebook.js")]);
  const db = await N.openHistoryDb(), h = await new H.NotebookHistory(new N.IdbPatchStore(db, ${JSON.stringify(ref)})).init();
  const vs = h.versions().map((v) => { const m = h.metaOf(v.time), d = h.docAt(v.time); return { step: m?.step ?? null, author: m?.author ?? null, code: d.cells[0]?.code ?? null, cells: d.cells.length }; });
  h.close(); db.close(); return vs; })()`);

await suite(async () => {
  await pair();
  await call("workspace.mkdir", { path: "/notes" });
  await converse();

  // ======================================================================== an agent's new notebook runs once by itself
  // (the notebook page's rule, workspace/agent-made.ts: created by this pairing in the chat's running turn, the grant
  //  with May run code and Everything, as here; opened in the pane and run there, its outputs shown and saved)
  if (want("selfrun")) {
    const path = "/notes/selfrun.ipynb";
    const t = `t${++S.turnN}`;
    event(t, { type: "turn_started" });
    await sleep(300);
    await call("workspace.create", { path, content: docFor(path, [{ code: "print('SELF', 6 * 7)" }]), mode: "python" });
    const ran = await until(`/SELF 42/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 120000);
    ok(ran, "a notebook the agent creates in its turn opens in the pane and runs once by itself", await outs().catch(() => null));
    await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
    await sleep(1500);
    const r = await call("workspace.read", { path });
    ok(JSON.stringify(r.content.json.cells[0].outputs ?? []).includes("SELF 42"), "its output is saved, as after the person's Run all", r.content.json.cells[0]);
    event(t, { type: "turn_finished", outcome: "completed" });
    // (created as the turn's last step: the turn finished at once after the create, and it still runs once by itself)
    const pathE = "/notes/selfrun-end.ipynb";
    const tE = `t${++S.turnN}`;
    event(tE, { type: "turn_started" });
    await sleep(300);
    await call("workspace.create", { path: pathE, content: docFor(pathE, [{ code: "print('LAST', 6 * 8)" }]), mode: "python" });
    event(tE, { type: "turn_finished", outcome: "completed" });
    const ranE = await until(`/LAST 48/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 120000).catch(() => false);
    await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
    await sleep(1500);
    const rE = await call("workspace.read", { path: pathE });
    const runsE = (await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`)).match(/LAST 48/g)?.length ?? 0;
    ok(ranE && runsE === 1 && JSON.stringify(rE.content.json.cells[0].outputs ?? []).includes("LAST 48"), "a notebook created as the turn's last step (the turn finished at once): it still runs once by itself, and its output is saved", { runsE, cell: rE.content.json.cells[0] });
    // (created with no turn running: no pane opens it, so nothing runs it)
    const path2 = "/notes/selfrun2.ipynb";
    await call("workspace.create", { path: path2, content: docFor(path2, [{ code: "print('NOT', 1)" }]), mode: "python" });
    await sleep(3000);
    const r2 = await call("workspace.read", { path: path2 });
    ok(!JSON.stringify(r2.content.json.cells[0].outputs ?? []).includes("NOT 1"), "a notebook created with no turn running isn't run", r2.content.json.cells[0]);
    // (created while the person is in another artifact: the pane stays there (BA12-1), so it isn't shown, nor run)
    const t3 = `t${++S.turnN}`;
    event(t3, { type: "turn_started" });
    const draft = "/notes/selfrun-draft.txt";
    await call("workspace.create", { path: draft, content: { text: "mine" } });
    await artifactTurn(draft, { finish: false, turn: t3 });
    await editHere();
    // (the person in it: they type in its text; found and focused in one step, retried, as the pane may render it
    //  again between a look and a focus)
    await until(`(() => { const t = document.querySelector('${PANE} textarea'); t?.focus(); return !!t && document.activeElement === t; })()`);
    await send("Input.insertText", { text: " typed" });
    const path3 = "/notes/selfrun3.ipynb";
    await call("workspace.create", { path: path3, content: docFor(path3, [{ code: "print('AWAY', 3)" }]), mode: "python" });
    await sleep(3000);
    const r3 = await call("workspace.read", { path: path3 });
    const stays = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    ok(stays === draft && !JSON.stringify(r3.content.json.cells[0].outputs ?? []).includes("AWAY 3"), "a notebook created while the person is in another artifact (they typed in it): the pane stays there, and it isn't run", { stays, cell: r3.content.json.cells[0] });
    event(t3, { type: "turn_finished", outcome: "completed" });
  }

  // ======================================================================== an agent's run_notebook in the pane
  // (run-verbs.ts's inPage here, as on the notebook page: the notebook opened in its chat's pane (or behind the artifact
  //  the person is in), run there cell by cell, its outputs shown and saved with it. PR1 a notebook the agent only reads
  //  and runs: opened, run, saved; PR2 written then run in one turn: the run is of what it wrote; PR3 behind the artifact
  //  the person typed in: the pane stays there, the run is saved, its tab says it changed; PR4 no turn running: today's
  //  run (nothing opened, not saved); PR5 the pane closed while the run waits: the run ends, stopped; PR6-PR9 the call's
  //  chat and turn (run.context): none, an ended turn's, a background chat's, the chat left meanwhile; PR10 the turn ended
  //  meanwhile: never this pane; PR9 a switch while the pane mounts: today's run; PR9b one after it read the notebook,
  //  PR12 the turn ending and PR13 the pane closed while it mounts: stopped)
  if (want("panerun")) {
    await freshPage();
    const P1 = "/notes/pr-given.ipynb";
    await call("workspace.create", { path: P1, content: docFor(P1, [{ code: "print('PR', 6 * 7)" }]), mode: "python" });
    const t1 = `t${++S.turnN}`;
    event(t1, { type: "turn_started" });
    await sleep(300);
    const r1 = await runIn(P1, t1);
    await sleep(500);
    const shown1 = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    const pane1 = await until(`/PR 42/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 30000).catch(() => false);
    const f1 = await call("workspace.read", { path: P1 });
    ok(r1?.ended === "done" && r1.saved === "saved" && r1.cells?.[0]?.out === "PR 42\n" && shown1 === P1 && pane1 && JSON.stringify(f1.content.json.cells[0].outputs ?? []).includes("PR 42"),
      "PR1: run_notebook of a notebook the agent only reads: opened in the pane, run there, its output shown and saved with it", { r1, shown1, pane1 });
    // (PR2: a cell the agent writes, then its run in the same turn: the run is of what it wrote)
    await write(P1, [{ code: "print('PR', 6 * 7)" }, { code: "print('NEW', 2 + 3)" }]);
    const r2 = await runIn(P1, t1);
    const f2 = await call("workspace.read", { path: P1 });
    const pane2 = await until(`/NEW 5/.test(document.querySelector('${PANE} .nb-root')?.textContent ?? '')`, 30000).catch(() => false);
    ok(r2?.saved === "saved" && r2.cells?.[1]?.out === "NEW 5\n" && pane2 && JSON.stringify(f2.content.json.cells[1]?.outputs ?? []).includes("NEW 5"),
      "PR2: a cell the agent wrote, then its run in the same turn: the run is of what it wrote, shown and saved", { r2, pane2 });
    // (PR3: the person in another artifact, typing: the run goes on behind it)
    const draft = "/notes/pr-draft.txt";
    await call("workspace.create", { path: draft, content: { text: "mine" } });
    await artifactTurn(draft, { finish: false, turn: t1 });
    const drafted = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(draft)}`, 15000).then(editHere).then(() => true, () => false);
    ok(drafted, "(PR3: the agent's draft shown in the pane)", await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`));
    await ev(`(document.querySelector('${PANE} textarea')?.focus(), true)`);
    await send("Input.insertText", { text: " typed" });
    const P3 = "/notes/pr-behind.ipynb";
    await call("workspace.create", { path: P3, content: docFor(P3, [{ code: "print('BEHIND', 7)" }]), mode: "python" });
    await sleep(500);
    const r3 = await runIn(P3, t1);
    const f3 = await call("workspace.read", { path: P3 });
    const pr3 = { stays: await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`), mark: await ev(`!!document.querySelector('#artifacts .tab[data-tab="${P3}"] .tab-changed')`), typed: await ev(`document.querySelector('${PANE} textarea')?.value ?? null`) };
    ok(r3?.saved === "saved" && r3.cells?.[0]?.out === "BEHIND 7\n" && JSON.stringify(f3.content.json.cells[0].outputs ?? []).includes("BEHIND 7") && pr3.stays === draft && pr3.mark && /typed/.test(pr3.typed ?? ""),
      "PR3: with the person in another artifact, the run goes on behind it: saved, the pane stays where they are, its tab says it changed", { r3, pr3 });
    event(t1, { type: "turn_finished", outcome: "completed" });
    // (PR4: no turn running: today's run, in the sandbox, nothing opened, not saved)
    await freshPage();
    const P4 = "/notes/pr-noturn.ipynb";
    await call("workspace.create", { path: P4, content: docFor(P4, [{ code: "print('NT', 1)" }]), mode: "python" });
    const r4 = await runIn(P4, "t-none");
    const f4 = await call("workspace.read", { path: P4 });
    const tab4 = await ev(`!!document.querySelector('#artifacts .tab[data-tab="${P4}"]')`);
    ok(r4?.ended === "done" && r4.saved === "not saved: main" && r4.cells?.[0]?.out === "NT 1\n" && !tab4 && !JSON.stringify(f4.content.json.cells[0].outputs ?? []).includes("NT 1"),
      "PR4: with no turn running, run_notebook is today's run: its result, nothing opened, nothing saved", { r4, tab4 });
    // (PR5: the run held before its cells run; its tab closed meanwhile: the run ends, stopped, nothing saved)
    // (made before the turn: a notebook the agent creates in its turn runs once by itself, which would save it)
    const P5 = "/notes/pr-closed.ipynb";
    await call("workspace.create", { path: P5, content: docFor(P5, [{ code: "print('CLOSED', 5)" }]), mode: "python" });
    const t5 = `t${++S.turnN}`;
    event(t5, { type: "turn_started" });
    await sleep(300);
    await ev(`(window.__runHold = (st) => st === "page" ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const p5 = runIn(P5, t5);
    const held = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#close').click()`);
    const closed5 = await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const r5 = await p5;
    const f5 = await call("workspace.read", { path: P5 });
    ok(held && closed5 && r5?.ended === "stopped" && !JSON.stringify(f5.content.json.cells[0].outputs ?? []).includes("CLOSED 5"), "PR5: the pane closed while the run waits: the run ends, stopped, nothing saved", { held, closed5, r5 });
    event(t5, { type: "turn_finished", outcome: "completed" });
    // (PR-SELF: a notebook the agent creates in its turn runs once by itself in the pane; the agent's own run of it,
    //  asked at once while that run still holds the cell, runs it and answers with what it ran: done, its output,
    //  saved; never the cell "skipped" and the run "error", which the agent reads as its run not allowed)
    {
      const PS = "/notes/pr-self.ipynb";
      const tS = `t${++S.turnN}`;
      event(tS, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PS, content: docFor(PS, [{ code: "import time\ntime.sleep(1.5)\nprint('SELF', 7)" }]), mode: "python" });
      const rS = await runIn(PS, tS);
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const fS = await call("workspace.read", { path: PS });
      ok(rS?.ended === "done" && rS.cells?.[0]?.status === "ok" && rS.cells?.[0]?.out === "SELF 7\n" && JSON.stringify(fS.content.json.cells[0].outputs ?? []).includes("SELF 7"),
        "PR-SELF: the agent's run of a notebook it just created, while its run once by itself still holds the cell: done, its output, saved (not stopped)", { rS });
      event(tS, { type: "turn_finished", outcome: "completed" });
    }
    // (PR-SELF-STOP: the agent's run stopped (run_stop) while it still waits for the run once by itself: its cell never
    //  starts after the call ended, and the run it waited for isn't interrupted: the cell ran exactly once, to its end)
    {
      const PT = "/notes/pr-self-stop.ipynb";
      const tT = `t${++S.turnN}`;
      event(tT, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PT, content: docFor(PT, [{ code: "try:\n    n += 1\nexcept NameError:\n    n = 1\nimport time\ntime.sleep(3)\nprint('RUNS', n)" }]), mode: "python" });
      const pT = runIn(PT, tT);
      const waiting = await until(`/running|queued/.test(document.querySelector('${PANE} .nb-root .cell')?.className ?? '')`, 60000).catch(() => false);
      await sleep(500);
      const st = await call("workspace.run_stop", {});
      const rT = await pT;
      // (until the cell is idle and stays so: a late run would start only as the run it waited for ends)
      for (let quiet = 0, t0 = Date.now(); quiet < 4000 && Date.now() - t0 < 30000; ) { await sleep(250); quiet = /running|queued/.test(await ev(`document.querySelector('${PANE} .nb-root .cell')?.className ?? ''`)) ? 0 : quiet + 250; }
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const outT = await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`);
      const fileT = JSON.stringify((await call("workspace.read", { path: PT })).content.json.cells[0].outputs ?? []);
      ok(waiting && st?.stopped === true && rT?.ended === "stopped" && /RUNS 1/.test(outT) && !/RUNS 2|Interrupt/.test(outT) && /RUNS 1/.test(fileT) && !/RUNS 2/.test(fileT),
        "PR-SELF-STOP: the agent's run stopped while it waits for the run once by itself: it never starts the cell after, and doesn't interrupt that run (the cell ran once, to its end)", { waiting, st, rT, outT, fileT });
      event(tT, { type: "turn_finished", outcome: "completed" });
      // (the same with the call's own deadline (timeout_s 1) ending it while it waits)
      const PU = "/notes/pr-self-timeout.ipynb";
      const tU = `t${++S.turnN}`;
      event(tU, { type: "turn_started" });
      await sleep(300);
      await call("workspace.create", { path: PU, content: docFor(PU, [{ code: "try:\n    m += 1\nexcept NameError:\n    m = 1\nimport time\ntime.sleep(3)\nprint('TRIES', m)" }]), mode: "python" });
      await until(`/running|queued/.test(document.querySelector('${PANE} .nb-root .cell')?.className ?? '')`, 60000).catch(() => false);
      const rU = await call("workspace.run_notebook", { path: PU, timeout_s: 1, conversation: S.conv, turn_id: tU }).catch((e) => ({ error: e.message }));
      // (until the cell is idle and stays so: a late run would start only as the run it waited for ends)
      for (let quiet = 0, t0 = Date.now(); quiet < 4000 && Date.now() - t0 < 30000; ) { await sleep(250); quiet = /running|queued/.test(await ev(`document.querySelector('${PANE} .nb-root .cell')?.className ?? ''`)) ? 0 : quiet + 250; }
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const outU = await ev(`document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? ''`);
      const fileU = JSON.stringify((await call("workspace.read", { path: PU })).content.json.cells[0].outputs ?? []);
      ok(rU?.ended !== "done" && /TRIES 1/.test(outU) && !/TRIES 2|Interrupt/.test(outU) && /TRIES 1/.test(fileU) && !/TRIES 2/.test(fileU),
        "PR-SELF-STOP: the same when the call's deadline ends it while it waits: no late run of the cell, and the run it waited for not interrupted", { rU, outU, fileU });
      event(tU, { type: "turn_finished", outcome: "completed" });
    }
    // (PR-LATE: the cell busy with the person's own Run; the agent's call on it ends while it waits, by its deadline
    //  (timeout_s 1) or by run_stop: it answers at once, and never runs the cell afterwards. The cell counts its runs in
    //  the kernel, so the person's run says 1 and a late one would say 2, shown or saved. The ended call's last stage
    //  (deliver) held 2.5 s: the person's run ends inside it, the moment a wait that only the call's close ended would
    //  start the cell)
    for (const how of ["timeout", "run_stop"]) {
      const PX = `/notes/pr-late-${how}.ipynb`, word = `LATE-AFTER-${how.toUpperCase()}`;
      await call("workspace.create", { path: PX, content: docFor(PX, [{ code: `try:\n    k += 1\nexcept NameError:\n    k = 1\nimport time\ntime.sleep(2)\nprint('${word}', k)` }]), mode: "python" });
      const tx = `t${++S.turnN}`;
      event(tx, { type: "turn_started" });
      await sleep(200);
      await openNotebook(PX, { turn: tx, finish: false });
      await ev(`document.querySelector('${PANE} .cell .runb').click()`);
      const busy = await until(`!!document.querySelector('${PANE} .cell.running, ${PANE} .cell.queued')`).catch(() => false);
      await ev(`(window.__runHold = (st) => st === "deliver" ? new Promise((r) => setTimeout(r, 2500)) : undefined, true)`);
      const t0 = Date.now();
      const px = call("workspace.run_notebook", { path: PX, timeout_s: how === "timeout" ? 1 : 120, conversation: S.conv, turn_id: tx });
      if (how === "run_stop") { await sleep(500); await call("workspace.run_stop", {}); }
      const result = await px.catch((e) => ({ error: e.message }));
      const returned = Date.now() - t0;
      await ev(`(window.__runHold = () => undefined, true)`);
      await sleep(5500);
      await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
      const f = await call("workspace.read", { path: PX });
      const saved = JSON.stringify(f.content.json.cells[0].outputs ?? []), shown = await ev(`document.querySelector('${PANE} .cell .out')?.textContent ?? ''`);
      const late = saved.includes(`${word} 2`) || shown.includes(`${word} 2`);
      ok(busy && result?.ended === (how === "timeout" ? "timeout" : "stopped") && returned < 4500 && shown.includes(`${word} 1`) && !late,
        `PR-LATE: an agent's call waiting on the person's busy cell, ended by ${how === "timeout" ? "its deadline" : "run_stop"}: it answers (its last stage held 2.5 s) and never runs or saves the cell afterwards`, { how, busy, result, returned, late, shown, saved: saved.slice(0, 200) });
      event(tx, { type: "turn_finished", outcome: "completed" });
    }
    // (the call's chat and turn (run.context): the pane runs only for the shown chat's running turn that made the call;
    //  anything else is today's run, nothing opened, nothing saved)
    const today = (r, f, out) => r?.ended === "done" && r.saved === "not saved: main" && r.cells?.[0]?.out === out && !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes(out.trim());
    const tabOf = (p) => ev(`!!document.querySelector('#artifacts .tab[data-tab="${p}"]')`);
    // (PR6: a call that doesn't say its chat and turn (an agent without run.context), its chat's turn running)
    const P6 = "/notes/pr-nocontext.ipynb";
    await call("workspace.create", { path: P6, content: docFor(P6, [{ code: "print('NC', 6)" }]), mode: "python" });
    const t6 = `t${++S.turnN}`;
    event(t6, { type: "turn_started" });
    await sleep(300);
    const r6 = await call("workspace.run_notebook", { path: P6, timeout_s: 120 });
    const f6 = await call("workspace.read", { path: P6 }), tab6 = await tabOf(P6);
    ok(today(r6, f6, "NC 6\n") && !tab6, "PR6: a run that doesn't say its chat and turn is today's run: nothing opened, nothing saved", { r6, tab6 });
    // (PR7: same chat, a call from its turn that has ended, landing after the next turn started)
    event(t6, { type: "turn_finished", outcome: "completed" });
    const t7 = `t${++S.turnN}`;
    event(t7, { type: "turn_started" });
    await sleep(300);
    const r7 = await runIn(P6, t6);
    const f7 = await call("workspace.read", { path: P6 }), tab7 = await tabOf(P6);
    ok(today(r7, f7, "NC 6\n") && !tab7, "PR7: a call from the chat's earlier turn, after its next turn started: today's run, nothing opened, nothing saved", { r7, tab7 });
    // (PR8: two chats each with a turn running; a call from the one in the background, the other shown)
    const back = S.conv, tb = t7;
    await converse();
    const front = S.conv, P8 = "/notes/pr-background.ipynb";
    await call("workspace.create", { path: P8, content: docFor(P8, [{ code: "print('BG', 8)" }]), mode: "python" });
    // (made before the turn, as PR5's: a notebook the agent creates in its turn runs once by itself)
    const P9 = "/notes/pr-switched.ipynb";
    await call("workspace.create", { path: P9, content: docFor(P9, [{ code: "print('SW', 9)" }]), mode: "python" });
    const P9b = "/notes/pr-switched-late.ipynb", P12 = "/notes/pr-turnended-mount.ipynb";
    await call("workspace.create", { path: P9b, content: docFor(P9b, [{ code: "print('SB', 9)" }]), mode: "python" });
    await call("workspace.create", { path: P12, content: docFor(P12, [{ code: "print('TM', 12)" }]), mode: "python" });
    const P14 = "/notes/pr-held-close.ipynb", P15 = "/notes/pr-held-switch.ipynb";
    await call("workspace.create", { path: P14, content: docFor(P14, [{ code: "print('HS', 14)" }]), mode: "python" });
    await call("workspace.create", { path: P15, content: docFor(P15, [{ code: "print('HS', 15)" }]), mode: "python" });
    const P13 = "/notes/pr-closed-mount.ipynb";
    await call("workspace.create", { path: P13, content: docFor(P13, [{ code: "print('CM', 13)" }]), mode: "python" });
    const P10 = "/notes/pr-turnended.ipynb";
    await call("workspace.create", { path: P10, content: docFor(P10, [{ code: "print('TE', 10)" }]), mode: "python" });
    const t8 = `t${++S.turnN}`;
    event(t8, { type: "turn_started" });
    await sleep(300);
    const r8 = await runIn(P8, tb, back);
    const f8 = await call("workspace.read", { path: P8 }), tab8 = await tabOf(P8);
    const shown8 = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null`);
    ok(back !== front && today(r8, f8, "BG 8\n") && !tab8 && shown8 !== P8,
      "PR8: two chats with turns running, a call from the one in the background: nothing opened, run or saved in the shown chat's pane (today's run)", { r8, tab8, shown8 });
    // (and a call that pairs the background chat with the shown chat's turn: the pair, not either alone)
    const r8b = await runIn(P8, t8, back);
    const f8b = await call("workspace.read", { path: P8 }), tab8b = await tabOf(P8);
    ok(today(r8b, f8b, "BG 8\n") && !tab8b, "PR8: a call that names the background chat with the shown chat's turn: today's run, nothing opened or saved", { r8b, tab8b });
    // (PR10: the run held; its turn ends meanwhile, the chat still shown: the run ends, stopped, nothing saved)
    await ev(`(window.__held = false, window.__runHold = (st) => st === "page" ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const p10 = runIn(P10, t8);
    const held10 = await until(`window.__held === true`, 30000).catch(() => false);
    event(t8, { type: "turn_finished", outcome: "completed" });
    await sleep(300);
    await ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const r10 = await p10;
    const f10 = await call("workspace.read", { path: P10 });
    ok(held10 && r10?.ended === "stopped" && !JSON.stringify(f10.content.json.cells[0].outputs ?? []).includes("TE 10"), "PR10: the turn ends while its run waits, the chat still shown: the run ends, stopped, nothing saved", { held10, r10 });
    const t9 = `t${++S.turnN}`;
    event(t9, { type: "turn_started" });
    await sleep(300);
    // (a hold at `stage`: "mount", before the pane's notebook is read; "page", after it is read, before any cell)
    const holdAt = (stage) => ev(`(window.__held = false, window.__runHold = (st) => st === ${JSON.stringify(stage)} ? new Promise((r) => { window.__held = true; window.__rel = r; }) : undefined, true)`);
    const release = () => ev(`(window.__rel?.(), window.__runHold = () => undefined, true)`);
    const unsaved = (f, out) => !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes(out);
    // (PR12: held while the pane mounts; the turn ends meanwhile, the chat still shown: the run ends, stopped, nothing run)
    await holdAt("mount");
    const p12 = runIn(P12, t9);
    const held12 = await until(`window.__held === true`, 30000).catch(() => false);
    event(t9, { type: "turn_finished", outcome: "completed" });
    await sleep(300);
    await release();
    const r12 = await p12;
    const f12 = await call("workspace.read", { path: P12 });
    ok(held12 && r12?.ended === "stopped" && !r12.cells && unsaved(f12, "TM 12"), "PR12: the turn ends while the pane mounts the notebook: the run ends, stopped, nothing run or saved", { held12, r12 });
    // (PR9: held while the pane mounts; the person switches to another chat meanwhile, the turn still running: today's
    //  run, its result returned, nothing saved)
    const t9b = `t${++S.turnN}`;
    event(t9b, { type: "turn_started" });
    await sleep(300);
    // (PR13: held while the pane mounts; the person closes the pane, the chat still shown: the run ends, stopped)
    await holdAt("mount");
    const p13 = runIn(P13, t9b);
    const held13 = await until(`window.__held === true`, 30000).catch(() => false);
    await until(`document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await ev(`document.querySelector('#close').click()`);
    const closed13 = await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => false);
    await release();
    const r13 = await p13;
    const f13 = await call("workspace.read", { path: P13 });
    ok(held13 && closed13 && r13?.ended === "stopped" && unsaved(f13, "CM 13"), "PR13: the pane closed while it mounts the notebook, the chat still shown: the run ends, stopped, nothing run or saved", { held13, closed13, r13 });
    // (PR14, PR15: held while the pane mounts; the person types in it and another tab holds the workspace, so the pane's
    //  save waits; then they close the pane (PR14: stopped) or switch chats (PR15: today's run). Either answers at once,
    //  not when the other tab lets go (4 s after the click here))
    const heldSave = async (P, turn, act) => {
      await holdAt("mount");
      const pr = runIn(P, turn);
      const held = await until(`window.__held === true`, 30000).catch(() => false);
      const shown = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(P)} && !!document.querySelector('${PANE} .nb-root .cell textarea')`, 30000).catch(() => false);
      await until(`(() => { const t = document.querySelector('${PANE} .nb-root .cell textarea'); t?.focus(); return !!t && document.activeElement === t; })()`, 10000).catch(() => false);
      await send("Input.insertText", { text: "  # mine" });
      await lockWorkspace();
      await release();
      // (today's run's stages, timed: when it began (its snapshot), apart from how long it then waits on the hold)
      await ev(`(window.__stages = [], window.__runHold = (st) => void window.__stages.push([st, Date.now()]), 1)`);
      await sleep(800);
      const t0 = Date.now();
      await ev(`(window.__clickAt = Date.now(), 1)`);
      await ev(act);
      await ev(`(setTimeout(() => window.__release?.(), 4000), 1)`);
      const r = await pr;
      const ms = Date.now() - t0;
      const began = await ev(`(() => { const s = window.__stages.find(([st]) => st === "snapshot"); return s ? s[1] - window.__clickAt : null; })()`);
      await ev(`(window.__runHold = () => undefined, 1)`);
      await sleep(4500);
      return { held, shown, r, ms, began };
    };
    const r14 = await heldSave(P14, t9b, `document.querySelector('#close').click()`);
    await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => false);
    ok(r14.held && r14.shown && r14.r?.ended === "stopped" && r14.ms < 3500 && r14.began === null, "PR14: the pane closed while its save waits on another tab's hold, the run still mounting: stopped at once, not when the hold ends", r14);
    await holdAt("mount");
    const p9 = runIn(P9, t9b);
    const held9 = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#new').click()`);
    const left9 = await until(`!!document.querySelector('[data-try]')?.offsetParent`, 15000).catch(() => false);
    await release();
    const r9 = await p9;
    const f9 = await call("workspace.read", { path: P9 });
    ok(held9 && left9 && today(r9, f9, "SW 9\n"), "PR9: the person switches chats while the pane mounts the notebook: today's run, its result, nothing saved (not stopped)", { held9, left9, r9 });
    event(t9b, { type: "turn_finished", outcome: "completed" }, front);
    // (PR9b: held after the pane read the notebook, before any cell; the person switches chats meanwhile: stopped)
    await converse();
    const t9c = `t${++S.turnN}`;
    event(t9c, { type: "turn_started" });
    await sleep(300);
    await holdAt("page");
    const p9b = runIn(P9b, t9c);
    const held9b = await until(`window.__held === true`, 30000).catch(() => false);
    await ev(`document.querySelector('#new').click()`);
    const left9b = await until(`!!document.querySelector('[data-try]')?.offsetParent`, 15000).catch(() => false);
    await release();
    const r9b = await p9b;
    const f9b = await call("workspace.read", { path: P9b });
    ok(held9b && left9b && r9b?.ended === "stopped" && unsaved(f9b, "SB 9"), "PR9b: the person switches chats after the pane read the notebook, before any cell: the run ends, stopped, nothing saved", { held9b, left9b, r9b });
    const c9 = S.conv;
    // (PR15: in a chat of its own, with its own turn)
    await converse();
    const t15 = `t${++S.turnN}`;
    event(t15, { type: "turn_started" });
    await sleep(300);
    const r15 = await heldSave(P15, t15, `document.querySelector('#new').click()`);
    const f15 = await call("workspace.read", { path: P15 });
    ok(r15.held && r15.shown && r15.r?.ended === "done" && r15.r.saved === "not saved: main" && r15.r.cells?.[0]?.out === "HS 15\n" && r15.began !== null && r15.began < 3500 && unsaved(f15, "HS 15"), "PR15: the person switches chats while the pane's save waits on another tab's hold, the run still mounting: today's run begins at once, not when the hold ends", { ...r15, f15: f15.content.json.cells[0] });
    event(t15, { type: "turn_finished", outcome: "completed" }, S.conv);
    // (PR11: a notebook that asks to autorun (a reactive notebook's setting): the pane's isn't reactive, so the run is
    //  plain, each code cell once, in order, its own result; an error ends it, the cells after it not run, nothing rerun)
    await converse();
    const P11 = "/notes/pr-reactive.ipynb";
    await call("workspace.create", { path: P11, content: docFor(P11, [{ code: "x = 1\nprint('X', x)" }, { code: "raise ValueError('R11')" }, { code: "print('AFTER', x)" }], { autorun: "always" }), mode: "python" });
    const t11 = `t${++S.turnN}`;
    event(t11, { type: "turn_started" });
    await sleep(300);
    const r11 = await runIn(P11, t11);
    const f11 = await call("workspace.read", { path: P11 });
    const st11 = (r11?.cells ?? []).map((c) => c.status), n11 = f11.content.json.cells.map((c) => c.n ?? null);
    ok(r11?.ended === "error" && st11.join() === "ok,error,skipped" && r11.cells[0].out === "X 1\n" && /R11/.test(r11.cells[1].out ?? "") && !JSON.stringify(f11.content.json.cells[2].outputs ?? []).includes("AFTER") && String(n11[0]) === "1",
      "PR11: a notebook that asks to autorun runs plain in the pane: each cell once, in order, the error ends it, nothing after it run or rerun", { r11, n11 });
    event(t11, { type: "turn_finished", outcome: "completed" });
    event(t9c, { type: "turn_finished", outcome: "completed" }, c9);
    event(tb, { type: "turn_finished", outcome: "completed" }, back);
  }

  // ======================================================================== …and in the next UI, its chat left meanwhile
  // (a notebook whose interpreter runs goes on behind another chat (page/pane.ts goesOn), so an agent's run in it does too)
  if (want("runbehind")) {
    const ask = async (text) => {
      notes.length = 0;
      await ev(`(() => { const e = document.querySelector("#editor textarea"); e.focus(); e.value = ${JSON.stringify(text)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await sleep(100);
      await ev(`document.querySelector("#send").click()`);
      await untilNote("chat.message");
      S.conv = notes.find((m) => m.method === "chat.message").params.conversation;
    };
    const untilNote = async (m) => { for (const t = Date.now(); !notes.some((x) => x.method === m) && Date.now() - t < 10000; ) await sleep(50); };
    await ev(`(document.querySelector("#new")?.click(), true)`);
    await sleep(700);
    await pair({ ui: "next" });
    await ask("run it");
    const t = `t${++S.turnN}`, path = "/notes/run-behind.ipynb";
    await call("workspace.create", { path, content: docFor(path, [{ code: "import time\nprint('on')\ntime.sleep(4)\nprint('BEHIND', 6 * 7)" }]), mode: "python" });
    event(t, { type: "turn_started" });
    await sleep(300);
    const p = runIn(path, t);
    const began = await until(`/^on/.test(document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? '')`, 60000).then(() => true, () => false);
    await ev(`document.querySelector("#new").click()`);
    const left = await until(`!document.body.classList.contains("has-artifact")`, 3000).then(() => true, () => false);
    const r = await p, f = await call("workspace.read", { path });
    ok(began && left && r?.ended === "done" && r.saved === "saved" && /BEHIND 42/.test(r.cells?.[0]?.out ?? "") && JSON.stringify(f.content.json.cells[0].outputs ?? []).includes("BEHIND 42"),
      "the next UI: the person goes to another chat while the agent's run is at a cell: it runs on to its end, its output saved", { began, left, r });
    event(t, { type: "turn_finished", outcome: "completed" });
    await ev(`(localStorage.setItem("sb-ui", "classic"), true)`);
    await freshPage();
  }

  // ======================================================================== …and an agent's edit of a new notebook there
  // (its cells are counted by their place, whether they ran or not (reactive); in the file one that never ran has no count.
  //  That isn't something the person did, nor a save the store refused)
  if (want("neverrun")) {
    await ev(`(document.querySelector("#new")?.click(), true)`);
    await sleep(700);
    S.FEATURES = true;
    await pair({ ui: "next", run: false });
    await until(`!!document.querySelector("#editor :is(textarea, [role=textbox])")`, 15000);
    notes.length = 0;
    await ev(`(document.querySelector("#editor :is(textarea, [role=textbox])").focus(), true)`);
    await send("Input.insertText", { text: "edit it" });
    await sleep(200);
    await ev(`(document.querySelector("#send").click(), true)`);
    for (const t = Date.now(); !notes.some((m) => m.method === "chat.message") && Date.now() - t < 10000; ) await sleep(50);
    S.conv = notes.find((m) => m.method === "chat.message").params.conversation;
    const t = `t${++S.turnN}`, path = "/never-run.ipynb", row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === "browser" && r.dataset.path === ${JSON.stringify(path)})`;
    event(t, { type: "turn_started" });
    await call("workspace.create", { path, content: docFor(path, [{ code: "x = 1" }, { code: "x + 1" }]), mode: "python" });
    if (!(await until(`!!${row}`, 3000).catch(() => false))) await ev(`([...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")?.click(), true)`);
    await until(`!!${row}`, 10000);
    await ev(`(${row}.click(), true)`);
    await until(`document.querySelectorAll('${PANE} .nb-root .cell').length === 2`, 20000);
    await sleep(1000);
    const edit = async (e, target = path) => {
      const r = await call("workspace.read", { path: target }), cells = r.content.json.cells;
      return call("notebook.edit", { conversation: S.conv, path: target, ref: r.ref, base: r.rev, was: Object.fromEntries(cells.map((c) => [c.id, cellHash(c)])), turn_id: t, ...e(cells) }).then(() => "ok", (err) => err.message);
    };
    const one = await edit((c) => ({ set: [{ id: c[0].id, source: "x = 2" }] })), two = await edit((c) => ({ insert: [{ source: "x + 2", after: c[0].id }] }));
    const codes = (await call("workspace.read", { path })).content.json.cells.map((c) => c.code ?? c.source), shows = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell')].map((c) => c.cell.ta.value)`);
    const want3 = JSON.stringify(["x = 2", "x + 2", "x + 1"]);
    ok(one === "ok" && two === "ok" && JSON.stringify(codes) === want3 && JSON.stringify(shows) === want3, "the new page: an agent's edits of a notebook whose cells never ran are made, shown and saved", { one, two, codes, shows });
    // A notebook run elsewhere may have a different execution count in both the cell and its result.
    const other = "/other-counts.ipynb", doc = docFor(other, [{ code: "6 * 7" }, { code: "print(2)" }]);
    Object.assign(doc.json.cells[0], { n: 7, outputs: [{ output_type: "execute_result", execution_count: 7, data: { "text/plain": "42" }, metadata: {} }] });
    await call("workspace.create", { path: other, content: doc, mode: "python" });
    const otherRow = row.replace(path, other);
    await until(`!!${otherRow}`, 10000);
    await ev(`(${otherRow}.click(), true)`);
    await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.value === "6 * 7"`, 20000);
    const result = await edit((c) => ({ set: [{ id: c[1].id, source: "print(3)" }] }), other);
    const kept = (await call("workspace.read", { path: other })).content.json.cells;
    ok(result === "ok" && kept[1].code === "print(3)" && kept[0].code === "6 * 7" && kept[0].outputs[0]?.data["text/plain"] === "42",
      "an agent can edit a notebook run elsewhere without losing another cell's result", { result, kept });
    event(t, { type: "turn_finished", outcome: "completed" });
    await ev(`(localStorage.setItem("sb-ui", "classic"), true)`);
    S.FEATURES = false;
    await freshPage();
  }

  // ======================================================================== A12 step 1: an agent's edit by cell
  // (cases E1-E20 of a review evidence folder + r2.2; whole JSON read from the store)
  if (want("edit")) {
    // E17 (page, an old helper): no notebook.edit in its hello, so notebooks are written whole as before, and the page
    // takes no notebook.edit from it
    {
      const P0 = "/notes/e17.ipynb";
      await call("workspace.create", { path: P0, content: docFor(P0, [{ code: "1" }]), mode: "python" });
      const w = await write(P0, [{ code: "2" }]).then(() => "written", (e) => e.code ?? e.message);
      const r0 = await call("workspace.read", { path: P0 });
      const ed = await call("notebook.edit", { conversation: S.conv, path: P0, ref: "x", base: r0.rev, set: [{ id: r0.content.json.cells[0].id, source: "3" }], was: {} }).then(() => "answered", (e) => e.message);
      ok(w === "written" && /not a verb/.test(ed) && r0.ref === undefined, "E17: with an old helper (no notebook.edit) a notebook is written whole as today, no ref is read, and no edit is taken", { w, ed });
    }
    // (another tab's long readwrite on a store, holding the page's reads and writes of it for ms: "notebooks" in
    // "sagebrush", or "entries" in "sagebrush-workspace", the index a stat reads)
    const holdDb = (db, store, ms) => ev(`(() => { const r = indexedDB.open(${JSON.stringify(db)}); r.onsuccess = () => { const d = r.result, t = d.transaction(${JSON.stringify(store)}, "readwrite"), st = t.objectStore(${JSON.stringify(store)}), end = Date.now() + ${ms}; const spin = () => { if (Date.now() < end) st.get("__hold__").onsuccess = spin; }; spin(); t.oncomplete = () => d.close(); }; return true; })()`);
    // (such a helper's whole write of a notebook keeps its versions by the agent's name too)
    let turn0 = `t${++S.turnN}`;
    const whole = async (path, code) => {
      await call("workspace.create", { path, content: docFor(path, [{ code: "x = 1" }]), mode: "python" });
      const r = await call("workspace.read", { path }), id = r.content.json.cells[0].id;
      return { path, ref: await refOf(path), id, write: () => call("workspace.write", { path, base: r.rev, content: docFor(path, [{ code }]) }).then(() => ({ ok: true }), (e) => ({ ok: false, msg: e.message })) };
    };
    // (made before the turn begins: one made in it would run by itself, and be saved with its run)
    const whole1 = await whole("/notes/whole-1.ipynb", "x = 31"), whole2 = await whole("/notes/whole-2.ipynb", "x = 41");
    event(turn0, { type: "turn_started" });
    // (E-kept: a whole write whose result's version isn't kept, its turn finished and the next begun meanwhile: said on
    //  the turn it came from)
    {
      const n = whole1, next = "NEXT-TURN";
      await ev(`(() => { const put = window.__put = { add: IDBObjectStore.prototype.add, put: IDBObjectStore.prototype.put }; for (const k of ["add", "put"]) IDBObjectStore.prototype[k] = function (v, ...x) { if (this.name === "history" && v?.env?.meta?.step === "after") throw new DOMException("refused for the test", "QuotaExceededError"); return put[k].call(this, v, ...x); }; return true; })()`);
      await holdDb("sagebrush", "notebooks", 2500);
      const pending = n.write();
      await sleep(500);
      event(turn0, { type: "turn_finished", outcome: "completed" });
      turn0 = `t${++S.turnN}`;
      event(turn0, { type: "turn_started" });
      event(turn0, { type: "message_revised", message: "m-next", revision: 1 });
      event(turn0, { type: "text_delta", message: "m-next", revision: 1, text: next });
      const w = await pending;
      const said = await until(`document.querySelector("#log").textContent.includes(${JSON.stringify(n.path)}) && document.querySelector("#log").textContent.includes(${JSON.stringify(next)})`, 8000).catch(() => false);
      await ev(`(Object.assign(IDBObjectStore.prototype, window.__put), true)`);
      const at = await ev(`(() => { const t = document.querySelector("#log").textContent, m = t.lastIndexOf("didn't keep a version of its result"); return { path: t.lastIndexOf(${JSON.stringify(n.path)}), missed: m, next: t.indexOf(${JSON.stringify(next)}) }; })()`);
      ok(w.ok && said && at.path >= 0 && at.missed > at.path && at.next > at.missed, "E-kept: a missed result is said on the turn its write came from, not the one that began meanwhile", { w, said, at });
    }
    // (E-kept: the grant revoked while a whole write waits: nothing written, nothing kept)
    {
      const n = whole2, before = await record(n.ref);
      await holdDb("sagebrush", "notebooks", 2500);
      const pending = Promise.race([n.write(), sleep(4500).then(() => ({ ok: false, msg: "no answer" }))]);
      await sleep(500);
      await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke')?.click()`);
      const w = await pending;
      await sleep(500);
      const after = await record(n.ref), vs = await timeTravel(n.ref);
      ok(!w.ok && JSON.stringify(after) === JSON.stringify(before) && !vs.length, "E-kept: the connection ended by the person while a whole write waits: nothing written, nothing kept", { w, code: after.cells[0], vs });
    }
    S.FEATURES = true;
    await ev(`document.querySelector('#new')?.click()`);
    await sleep(700);
    // (May run code off: these notebooks are made for their edits, never run by themselves)
    await pair({ run: false });
    ok(notes.some((m) => m.method === "page.features" && m.params?.features?.includes("notebook.edit")), "with a helper that says notebook.edit, the page offers it once granted (page.features)");
    await converse();
    let turn = `t${++S.turnN}`;
    event(turn, { type: "turn_started" });
    // (a new running turn, after one finished: what the following cases' edits come from)
    const newTurn = () => { turn = `t${++S.turnN}`; event(turn, { type: "turn_started" }); };
    // a notebook with outputs: c0 and c1 code (each its output), c2 markdown; ids tagged so its record is found
    let made = 0;
    const refs = new Map();
    // (form: the notebook's own form, cellForm, as a document it saved: so a save keeps it byte for byte)
    const mk = async (cells0, { form = false } = {}) => {
      const path = `/notes/edit-${++made}.ipynb`, tag = tagOf(path);
      const cells0f = (cells0 ?? [
        { code: "x = 1", outputs: [{ output_type: "stream", name: "stdout", text: "A\n" }], n: 1 },
        { code: "print(2)", outputs: [{ output_type: "stream", name: "stdout", text: "B\n" }], n: 2 },
        { type: "markdown", code: "# heading" },
      ]).map((c, i) => ({ id: `${tag}${i}`, type: c.type ?? "code", ...c }));
      const cells = form ? cells0f.map(cellForm) : cells0f;
      await call("workspace.create", { path, content: { json: { mode: "python", cells } }, mode: "python" });
      refs.set(path, await refOf(path)); // (found by its first cell now: an insert first changes that)
      return { path, ids: cells.map((c) => c.id) };
    };
    const open = (path) => openNotebook(path, { finish: false, turn });
    const readOf = async (path) => {
      const r = await call("workspace.read", { path });
      return { ref: r.ref, base: r.rev, cells: r.content.json.cells, was: Object.fromEntries(r.content.json.cells.map((c) => [c.id, cellHash(c)])) };
    };
    // (each answered within 15 s: a control that leaves an edit waiting doesn't hold the run)
    const edit = (path, r, e) => Promise.race([
      // (as the agent's server sends it on a page with edit.turn: the turn it came from, the running one unless a case says)
      call("notebook.edit", { conversation: S.conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: turn, ...e }).then((x) => ({ ok: true, x }), (err) => ({ ok: false, code: err.code, msg: err.message })),
      sleep(15000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 15 s" })),
    ]);
    // (E-kept: an edit is kept in the notebook's TimeTravel, by the agent's name, with the state before it; a second one
    //  alone adds its result only; one that changes nothing, or is refused, keeps nothing)
    {
      const n = await mk(), step = async (code, stop) => { const r = await readOf(n.path); return edit(n.path, r, { set: [{ id: n.ids[0], source: code }], ...stop }); };
      await open(n.path);
      const a = await step("x = 7"), v1 = await timeTravel(refs.get(n.path)), b = await step("x = 8"), v2 = await timeTravel(refs.get(n.path));
      ok(a.ok && JSON.stringify(v1.map((v) => [v.step, v.code])) === '[["before","x = 1"],["after","x = 7"]]' && v1.every((v) => v.author?.place === "paired" && v.author.label === AGENT) && v1[1].cells === 3,
        "E-kept: an edit is kept in TimeTravel by the agent's name, with the state before it", { a, v1 });
      ok(b.ok && JSON.stringify(v2.slice(2).map((v) => [v.step, v.code])) === '[["after","x = 8"]]', "E-kept: the next edit, nobody else's between: its result alone", { b, v2 });
      const same = await step("x = 8");
      ok(same.ok && (await timeTravel(refs.get(n.path))).length === v2.length, "E-kept: an edit that changes nothing keeps nothing", same);
      const c = await edit(n.path, { ...(await readOf(n.path)), was: { [n.ids[0]]: "0".repeat(64) } }, { set: [{ id: n.ids[0], source: "x = 9" }] });
      ok(!c.ok && (await timeTravel(refs.get(n.path))).length === v2.length, "E-kept: a refused edit keeps nothing", c);
      // (the history's store refuses the result, once: the edit is made and saved, the person told on the turn; the next
      //  edit's own keeping takes that version in first, still the agent's)
      await ev(`(() => { const put = window.__put = { add: IDBObjectStore.prototype.add, put: IDBObjectStore.prototype.put }; for (const k of ["add", "put"]) IDBObjectStore.prototype[k] = function (v, ...x) { if (this.name === "history" && v?.env?.meta?.step === "after") throw new DOMException("refused for the test", "QuotaExceededError"); return put[k].call(this, v, ...x); }; return true; })()`);
      const d = await step("x = 10");
      const said = await until(`/The change to .{0,3}${n.path.replaceAll("/", "\\/")}.{0,3} was made, but TimeTravel didn't keep a version of its result/.test(document.querySelector("#log").textContent)`, 5000);
      await ev(`(Object.assign(IDBObjectStore.prototype, window.__put), true)`);
      const missing = (await timeTravel(refs.get(n.path))).length, g = await step("x = 11"), v3 = (await timeTravel(refs.get(n.path))).slice(v2.length);
      ok(d.ok && said && missing === v2.length, "E-kept: its result not taken into TimeTravel: the edit stands, and the person is told on the turn", { d, said, missing, n: v2.length, log: await ev(`document.querySelector("#log").textContent.slice(-400)`) });
      ok(g.ok && JSON.stringify(v3.map((v) => [v.step, v.author?.label, v.code])) === JSON.stringify([["after", AGENT, "x = 10"], ["after", AGENT, "x = 11"]]), "E-kept: ...and it's taken in later, still the agent's", { g, v3 });
    }
    // (E-kept: the edit's first save aborted by the store, then made again: its version is still the agent's)
    {
      const n = await mk();
      await open(n.path);
      await ev(`(() => { const put = window.__put1 = IDBObjectStore.prototype.put; window.__aborted = 0; IDBObjectStore.prototype.put = function (v, ...x) { const r = put.call(this, v, ...x); if (this.name === "notebooks" && !window.__aborted && JSON.stringify(v?.cells ?? "").includes("x = 21")) { window.__aborted++; r.onsuccess = () => this.transaction.abort(); } return r; }; return true; })()`);
      const a = await edit(n.path, await readOf(n.path), { set: [{ id: n.ids[0], source: "x = 21" }] });
      const aborted = await ev(`(IDBObjectStore.prototype.put = window.__put1, window.__aborted)`);
      for (let i = 0; i < 100 && (await record(refs.get(n.path)))?.cells[0].code !== "x = 21"; i++) await sleep(100);
      const b = await edit(n.path, await readOf(n.path), { set: [{ id: n.ids[0], source: "x = 22" }] });
      const vs = await timeTravel(refs.get(n.path));
      ok(aborted === 1 && b.ok && vs.length > 1 && vs.every((v) => v.author?.label === AGENT) && vs.at(-1).step === "after" && vs.at(-1).code === "x = 22", "E-kept: an edit's first save aborted, then made again: no version of it without the agent's name", { a, b, aborted, vs });
    }
    // (E-kept: nothing changed but a line's end, which the notebook has as \n; the turn finished right before the state
    //  before would be kept: neither keeps a version)
    {
      const n = await mk([{ code: "x = 1\ny = 2" }], { form: true });
      await open(n.path);
      const a = await edit(n.path, await readOf(n.path), { set: [{ id: n.ids[0], source: "x = 1\r\ny = 2" }] });
      const v1 = await timeTravel(refs.get(n.path));
      ok(a.ok && !v1.length, "E-kept: an edit that changes only a line's end keeps nothing", { a, v1 });
      await ev(`(window.__sbTestEditPause = (s) => s === "keep" ? new Promise((r) => { window.__paused = s; window.__resume = r; }) : null, true)`);
      const pending = edit(n.path, await readOf(n.path), { set: [{ id: n.ids[0], source: "x = 5" }] });
      const paused = await until(`window.__paused === "keep"`, 10000).catch(() => false);
      event(turn, { type: "turn_finished", outcome: "completed" });
      await sleep(300);
      await ev(`(window.__resume?.(), window.__sbTestEditPause = null, window.__paused = null, true)`);
      const b = await pending, v2 = await timeTravel(refs.get(n.path));
      ok(paused && !b.ok && !v2.length && (await readOf(n.path)).cells[0].code !== "x = 5", "E-kept: the turn finished while the edit waits to keep the state before: refused, nothing kept", { paused, b, v2 });
      newTurn();
    }
    // (E-turn, edit.turn: an edit says the turn it came from; a late edit of a turn that has ended, landing after the
    //  chat's next turn began, changes nothing, and the one of the running turn is applied)
    {
      const n = await mk();
      await open(n.path);
      const code0 = (c) => c.code ?? (Array.isArray(c.source) ? c.source.join("") : c.source);
      const a = await edit(n.path, await readOf(n.path), { turn_id: turn, set: [{ id: n.ids[0], source: "x = 7" }] });
      const old = turn;
      event(old, { type: "turn_finished", outcome: "completed" });
      newTurn();
      await sleep(300);
      const b = await edit(n.path, await readOf(n.path), { turn_id: old, set: [{ id: n.ids[0], source: "x = 8" }] });
      const after = code0((await readOf(n.path)).cells[0]);
      ok(a.ok && !b.ok && b.code === "busy" && after === "x = 7", "E-turn: an edit with its running turn is applied; a late edit of the turn that ended, after the next began, changes nothing (busy)", { a, b, after });
    }
    const rec = (path) => record(refs.get(path));
    const same = (a, b) => canonical(a) === canonical(b);
    const byId = (cs) => Object.fromEntries(cs.map((c) => [c.id, c]));
    const untilSaved = () => until(`/^Saved/.test(document.querySelector('${PANE} .saved')?.textContent ?? '')`, 10000);

    // E1, E2, E3, E15: one set: every unnamed cell byte-identical, in order; the set cell's text changed, its output kept
    // and marked as from before; exactly one new version (a document in the notebook's own form: a save keeps it byte
    // for byte; one in another form is re-formed by any save, the person's too: E5)
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(22)" }] });
      const after = await rec(path);
      const b = byId(before.cells), a = byId(after.cells);
      ok(res.ok && same(a[ids[0]], b[ids[0]]) && same(a[ids[2]], b[ids[2]]) && after.cells.map((c) => c.id).join() === before.cells.map((c) => c.id).join() && same(a[ids[1]].outputs, b[ids[1]].outputs), "E1: an edit of one cell keeps every other cell byte-identical (whole JSON), in order, and that cell's outputs", { res, a, b });
      ok(a[ids[1]].code === "print(22)", "E2: the set cell's stored source is the new text (source -> code)", a[ids[1]]);
      ok(await ev(`/Changed by Claude/.test(${cellJs(1)}.querySelector('.nb-edit-mark')?.textContent ?? '')`), "E3: the changed cell is marked: its output is from before the change");
    }
    // E15: one new version for a whole edit, of two cells (so a save per change would make two)
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 3" }, { id: ids[1], source: "print(3)" }] });
      await sleep(800); // (past the component's save debounce: no late second save)
      const after = await rec(path);
      ok(res.ok && after.rev === before.rev + 1 && after.cells[0].code === "x = 3" && after.cells[1].code === "print(3)", "E15: exactly one new version for an edit of two cells", { res, before: before.rev, after: after.rev });
    }
    // E4: insert after an id, insert first, remove by id
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const res = await edit(path, r, { insert: [{ source: "y = 2", after: ids[0] }, { source: "top", type: "markdown", after: null }], remove: [ids[2]] });
      const cs = (await rec(path)).cells;
      ok(res.ok && cs.length === 4 && cs[0].code === "top" && cs[0].type === "markdown" && cs[1].id === ids[0] && cs[2].code === "y = 2" && cs[3].id === ids[1] && !cs.some((c) => c.id === ids[2]), "E4: an insert after an id, an insert first and a remove by id, each as asked", { res, cs: cs.map((c) => [c.id, c.type, c.code]) });
    }
    // E5, E6: three-way: the person changed another cell (applied, the person's change kept), or a named one (refused)
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      await typeInto(0, " # mine");
      await untilSaved();
      const mid = await rec(path);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(5)" }] });
      const a = byId((await rec(path)).cells), m = byId(mid.cells);
      ok(res.ok && a[ids[1]].code === "print(5)" && same(a[ids[0]], m[ids[0]]) && /# mine/.test(a[ids[0]].code), "E5: the person changed another cell since the read: the edit applies, and the person's change is kept byte-identical", { res, c0: a[ids[0]]?.code });
      const r2 = await readOf(path);
      await typeInto(1, " # theirs");
      await untilSaved();
      const mid2 = await rec(path);
      const res2 = await edit(path, r2, { set: [{ id: ids[1], source: "print(6)" }] });
      ok(!res2.ok && res2.code === "conflict" && /changed since/.test(res2.msg) && same(await rec(path), mid2), "E6: the person changed a named cell since the read: the whole edit is refused, the file byte-identical", res2);
    }
    // E7b, E8, E9, E10, E11, E19, E20: refused whole, the file byte-identical (each its own notebook, so one case's
    // outcome never reaches another's)
    const fresh = async () => {
      const n = await mk();
      await open(n.path);
      const r = await readOf(n.path), before = await rec(n.path);
      return { ...n, r, before, unchanged: async () => same(await rec(n.path), before) };
    };
    {
      const f = await fresh();
      const res = await edit(f.path, { ...f.r, ref: "another" }, { set: [{ id: f.ids[1], source: "z" }] });
      ok(!res.ok && (await f.unchanged()), "E7b: an edit naming another document (ref) is refused, the file byte-identical", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "z" }, { id: "nosuch", source: "w" }] });
      await sleep(800); // (past the component's save debounce)
      ok(!res.ok && (await f.unchanged()) && (await shown())[1] === "print(2)", "E8: a valid change then an unknown id: refused whole, the file byte-identical, nothing changed here", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { remove: ["nosuch"] });
      ok(!res.ok && (await f.unchanged()), "E9: a remove of an unknown id is refused, not ignored", res);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], type: "markdown" }] });
      await sleep(800);
      const ok1 = !res.ok && (await f.unchanged());
      const g = await fresh();
      const res2 = await edit(g.path, g.r, { set: [{ id: g.ids[2], type: "code" }] });
      ok(ok1 && res2.ok && ((await rec(g.path)).cells[2].type ?? "code") === "code", "E10: code -> markdown on a cell with outputs is refused (it would drop them); markdown -> code is applied", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "z", outputs: [] }] });
      const res2 = await edit(f.path, f.r, { set: [{ id: f.ids[1], type: "raw" }] });
      await sleep(800);
      ok(!res.ok && !res2.ok && res.code === "invalid" && (await f.unchanged()), "E11: an extra field, or a type outside the grammar, is refused whole by the page", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "a" }, { id: f.ids[1], source: "b" }] });
      const res2 = await edit(f.path, f.r, { set: [{ id: f.ids[1], source: "a" }], remove: [f.ids[1]] });
      await sleep(800);
      ok(!res.ok && !res2.ok && (await f.unchanged()), "E19: an id named twice (set twice, or set and removed) is refused", [res, res2]);
    }
    {
      const f = await fresh();
      const res = await edit(f.path, f.r, { insert: Array.from({ length: 201 }, (_, i) => ({ source: `${i}`, after: null })) });
      await sleep(800);
      const ok1 = !res.ok && (await f.unchanged());
      const g = await fresh();
      const res2 = await edit(g.path, g.r, { insert: Array.from({ length: 200 }, (_, i) => ({ source: `${i}`, after: null })) });
      ok(ok1 && res2.ok && (await rec(g.path)).cells.length === 203, "E20: 201 changes are refused; 200 in one edit are applied", [res, res2.ok || res2]);
    }
    // E12, E13: no notebook is rewritten whole: create on a taken path, a raw write from this helper
    {
      const { path } = await mk();
      const before = await rec(path);
      const c = await call("workspace.create", { path, content: docFor(path, [{ code: "over" }]), mode: "python" }).then(() => "made", (e) => e.code);
      ok(c === "exists" && same(await rec(path), before), "E12: create on a taken notebook path is refused, the file byte-identical", c);
    }
    {
      // (its own notebook: what E12 does to its one never reaches this case)
      const { path } = await mk();
      const before = await rec(path);
      const r = await call("workspace.read", { path });
      const w = await call("workspace.write", { path, content: docFor(path, [{ code: "over" }]), base: r.rev }).then(() => "written", (e) => e.message);
      ok(/workspace_edit_notebook/.test(w) && same(await rec(path), before), "E13: a whole write of a notebook from a notebook.edit helper is refused", w);
    }
    // E14: a notebook not open, the pane closed: the page opens it, then applies
    {
      const { path, ids } = await mk();
      if (await ev(`!!document.querySelector('#close')`)) { await ev(`document.querySelector('#close').click()`); await until(`!document.body.classList.contains('has-artifact')`, 10000); }
      const r = await readOf(path);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 7" }] });
      ok(res.ok && (await ev(`!!${tabJs(path)}`)) && (await rec(path)).cells[0].code === "x = 7", "E14: a notebook that isn't open is opened (its tab), then edited", res);
    }
    // E18: applyEdits throwing after its first change (a test hook): put back, nothing saved, during or after
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await ev(`(window.__sbTestApplyEdits = (comp, e) => { comp.applyEdits({ set: e.set.slice(0, 1), insert: [], remove: [] }, { run: false }); throw new Error("injected"); }, true)`);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 8" }, { id: ids[1], source: "print(8)" }] });
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      const now = await rec(path);
      await sleep(1500); // (past the component's save debounce: no late save)
      const later = await rec(path);
      ok(!res.ok && /nothing changed/.test(res.msg) && same(now, before) && same(later, before) && (await shown())[0] === "x = 1", "E18: an apply that throws midway is put back: nothing saved, no version, during or after", { res, rev: [before.rev, now.rev, later.rev] });
    }
    // E16b (closing): refused, nothing changed (under sync's journal an edit is applied: the "journal-live" section).
    // (the person's own change, not yet saved (the workspace held), so the close has something to keep and waits for
    //  the workspace: an edit then comes while the pane closes. A close with nothing unsaved goes at once: E16c)
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await lockWorkspace();
      await typeInto(1, "  # mine");
      await ev(`document.querySelector('#close').click()`);
      await sleep(300);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 9" }] });
      await ev(`window.__release()`);
      await sleep(500);
      // (the edit refused and nothing of it saved; the person's own change, saved by the close once the workspace is
      //  free, is theirs)
      const after16 = await rec(path);
      ok(!res.ok && /closing|isn't saved here/.test(res.msg) && after16.cells[0].code === before.cells[0].code && after16.cells[0].code !== "x = 9", "E16b: an edit of a notebook while its pane closes is refused, nothing of it saved", { res, cell0: after16.cells[0].code });
      await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => {});
    }
    // E16c (#1611): a notebook the agent wrote (in its own form: each cell's type, its count as a number), shown and
    // closed with nothing changed: it closes at once, and nothing is kept as a copy beside it
    {
      const { path } = await mk();
      await open(path);
      await sleep(1000);
      const t0 = Date.now();
      await ev(`document.querySelector('#close').click()`);
      const gone = await until(`!document.body.classList.contains('has-artifact')`, 15000).then(() => true, () => false);
      const ms = Date.now() - t0;
      const names = await call("workspace.list", { folder: "/notes" }).then((x) => (x.entries ?? x).map((e) => e.path), (e) => ["list: " + e.message]);
      ok(gone && ms < 3000 && !names.some((p) => p.startsWith(path.replace(/\.ipynb$/, " (copy")) ), "E16c: a notebook the agent wrote, closed with nothing changed: it closes at once, no copy kept beside it", { gone, ms, copies: names.filter((p) => p.includes("(copy")) });
    }
    // E30, E31 (#957 r2, E2 / P3-SEC-3): a notebook in the agent's own branch. The branches' check is taken after the
    // pane's waits and its lock held through the apply (seen held there), then let go for the save; outside /Branches no
    // lock is taken. E31: the branch's owner changed while the pane waits (another tab's write to its record): refused,
    // nothing changed.
    {
      const { path } = await mk(null, { form: true });
      const made = await call("workspace.git_branch", { name: "e22" });
      const bp = "/Branches/e22" + path;
      const probe = `(window.__sbTestApplyEdits = (comp, e) => { const out = comp.applyEdits(e, { run: false }); return navigator.locks.query().then((q) => { window.__heldAtApply = q.held.some((l) => l.name === "sagebrush-workspace"); return out; }); }, true)`;
      await ev(probe);
      await open(bp);
      const r = await readOf(bp);
      const res = await edit(bp, r, { set: [{ id: r.cells[0].id, source: "x = 22" }] });
      const held = await ev(`window.__heldAtApply`);
      const after = await readOf(bp), orig = await readOf(path);
      ok(made?.branch === "agent/e22" && res.ok && held === true && JSON.stringify(after.cells[0]).includes("x = 22") && !JSON.stringify(orig.cells[0]).includes("x = 22"), "E30: an edit in its own branch: applied holding the workspace's lock, saved; main's notebook unchanged", { res, held });
      await open(path);
      const r0 = await readOf(path);
      await ev(`(window.__heldAtApply = null, true)`);
      const res0 = await edit(path, r0, { set: [{ id: r0.cells[0].id, source: "x = 23" }] });
      ok(res0.ok && (await ev(`window.__heldAtApply`)) === false, "E30: an edit outside /Branches takes no lock", { res0 });
      // (E31: the record's owner changed while the pane waits on the notebooks' store)
      const setOwner = (expr) => ev(`new Promise((ok) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => { const t = q.result.transaction("meta", "readwrite"), st = t.objectStore("meta"), range = IDBKeyRange.bound("agent-branch:", "agent-branch:\\uffff"); const k = st.getAllKeys(range); k.onsuccess = () => { const v = st.getAll(range); v.onsuccess = () => { v.result.forEach((x, i) => { if (x.name === "e22") { window.__owner0 ??= x.owner; st.put({ ...x, owner: ${expr} }, k.result[i]); } }); }; }; t.oncomplete = () => { q.result.close(); ok(true); }; }; })`);
      await open(bp);
      const r2 = await readOf(bp);
      await holdStore(1500);
      const pending = edit(bp, r2, { set: [{ id: r2.cells[0].id, source: "x = 99" }] });
      await sleep(300);
      await setOwner(`"another-grant"`);
      const res2 = await pending;
      const after2 = await readOf(bp);
      await setOwner(`window.__owner0`);
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      ok(!res2.ok && /another connection/.test(res2.msg) && !JSON.stringify(after2.cells[0]).includes("x = 99"), "E31: the branch's owner changed while the edit waited: refused, nothing changed", res2);
    }
    // E21 (the correctness review's C1): the authority lost while the edit waits, at each of its waits W1-W4 (r2.6), by the turn
    // finishing (a) or the person revoking the grant (b); E21c: another turn started meanwhile. Refused, nothing changed.
    const lose = async (how) => {
      if (how === "a") event(turn, { type: "turn_finished", outcome: "completed" });
      else if (how === "c") { event(turn, { type: "turn_finished", outcome: "completed" }); newTurn(); }
      else await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Revoke')?.click()`);
    };
    // (after a revoke: paired again, a new chat and turn, as before this section's first case)
    const regain = async (how) => {
      if (how === "b") { await ev(`document.querySelector('#new')?.click()`); await sleep(700); await pair({ run: false }); await converse(); turn = `t${++S.turnN}`; event(turn, { type: "turn_started" }); }
      else if (how === "a") newTurn();
    };
    for (const w of ["W1", "W2", "W3", "W4"]) for (const how of w === "W3" ? ["a", "b", "c"] : ["a", "b"]) {
      const { path, ids } = await mk();
      if (w !== "W1") await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      if (w === "W1") await holdDb("sagebrush-workspace", "entries", 3000); // (its mount's stat waits)
      if (w === "W2") { await lockWorkspace(); await typeInto(0, " # mine"); } // (its preliminary save waits for the lock)
      if (w === "W3") await holdDb("sagebrush", "notebooks", 3000); // (the record read waits)
      if (w === "W4") await holdDb("sagebrush-workspace", "entries", 3000); // (the document's stat waits; the record read doesn't)
      const pending = edit(path, r, { set: [{ id: ids[1], source: "print('AGENT')" }] });
      await sleep(700);
      await lose(how);
      if (w === "W2") await ev(`window.__release()`);
      const res = await pending;
      if (w === "W2") ok(await untilSaved(), `E21-W2${how}: the person's text saved after the workspace lock was released`);
      const after = await rec(path);
      const agentNone = !after.cells.some((c) => /AGENT/.test(c.code ?? ""));
      const name = how === "c" ? "E21c" : `E21-${w}${how}`;
      const what = how === "a" ? "the turn finished" : how === "b" ? "the grant was revoked" : "another turn started";
      ok(!res.ok && agentNone && (w === "W2" ? /# mine/.test(after.cells[0].code) : same(after, before)), `${name}: ${what} while the edit waited at ${w}: refused, nothing of it written${w === "W2" ? " (the person's own text saved, as theirs)" : ", the file byte-identical"}`, { res, rev: [before.rev, after.rev] });
      await regain(how === "c" ? "none" : how);
    }
    // E22 (C2, final) and E22b (C2, preliminary): a save the store refuses ("not saved: ..."): never answered ok,
    // nothing applied or written; E22c: refused once, then taken: the notebook sends what it has again (a refused save
    // is a failed one, sent again with the next), so the edit is answered ok only once the record has it
    // (refusals counted, so a row that expects one can't pass with none: window.__refused)
    const refuseNext = () => ev(`(() => { let n = 0; window.__refused = 0; window.__sbTestStoreSave = () => (n++ === 0 ? (window.__refused++, "not saved: (test)") : null); return true; })()`);
    const refuseAll = () => ev(`(window.__sbTestStoreSave = () => "not saved: (test)", true)`);
    const refuseNone = () => ev(`(delete window.__sbTestStoreSave, true)`);
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await refuseAll();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(22)" }] });
      const after = await rec(path);
      await refuseNone();
      ok(!res.ok && /not saved/.test(res.msg) && same(after, before), "E22: the edit's final save refused by the store: answered not ok, the record unchanged", res);
    }
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      await refuseNext();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(220)" }] });
      const refused = await ev(`window.__refused`);
      await refuseNone();
      const after = await rec(path);
      ok(refused === 1 && res.ok && after.cells.some((c) => c.code === "print(220)"), "E22c: the edit's final save refused once, then taken: sent again, answered ok, and the record has it", { refused, res, cells: after.cells.map((c) => c.code) });
    }
    {
      const { path, ids } = await mk();
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await typeInto(0, " # p");
      await refuseAll();
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(23)" }] });
      const after = await rec(path), seen = await shown();
      await refuseNone();
      ok(!res.ok && /couldn't be saved first/.test(res.msg) && same(after, before) && /# p/.test(seen[0]) && seen[1] === "print(2)", "E22b: the person's pending change refused by the store: refused before anything is applied, the record unchanged, their text shown", res);
    }
    // E23, E23b (C3): the rollback keeps the revision it was saved at, so the person's next save conflicts with another
    // tab's change and merges it: E23 with that change made after the rollback, E23b with it made during the apply
    const otherTab = (ref, i, text) => ev(`(async () => { const r = await ${IDB}.get(${JSON.stringify(ref)}); r.cells[${i}].code = ${JSON.stringify(text)}; r.rev = (r.rev ?? 0) + 1; await ${IDB}.put(r); return r.rev; })()`);
    for (const during of [false, true]) {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const ref = refs.get(path);
      // (during: the hook writes the other tab's change, as that tab would, before it throws)
      const inPage = `const x = await ${IDB}.get(${JSON.stringify(ref)}); x.cells[2].code = "# other tab"; x.rev = (x.rev ?? 0) + 1; await ${IDB}.put(x);`;
      await ev(`(window.__sbTestApplyEdits = (comp, e) => { comp.applyEdits({ set: e.set.slice(0, 1), insert: [], remove: [] }, { run: false }); ${during ? `return (async () => { ${inPage} throw new Error("injected"); })();` : `throw new Error("injected");`} }, true)`);
      const res = await edit(path, r, { set: [{ id: ids[0], source: "x = 8" }, { id: ids[1], source: "print(8)" }] });
      await ev(`(delete window.__sbTestApplyEdits, true)`);
      if (!during) await otherTab(ref, 2, "# other tab");
      await typeInto(1, " # mine");
      await sleep(2500); // (its save, its conflict with the other tab's write, the merge and its save)
      const cs = (await rec(path)).cells;
      ok(!res.ok && cs[2].code === "# other tab" && /# mine/.test(cs[1].code) && cs[0].code === "x = 1", `${during ? "E23b" : "E23"}: after a rollback, another tab's change (made ${during ? "during the apply" : "after it"}) and the person's next edit both survive`, { res, cs: cs.map((c) => c.code) });
    }
    // E25 (the test review's D-1): an edit that changes nothing (each cell set to what it is) is answered ok, the record and its
    // revision unchanged, and nothing saved
    {
      const { path, ids } = await mk(null, { form: true });
      await open(path);
      const r = await readOf(path);
      const before = await rec(path);
      await ev(`(() => { window.__sbSaves = 0; window.__sbTestStoreSave = () => { window.__sbSaves++; return null; }; return true; })()`);
      const res = await edit(path, r, { set: [{ id: ids[1], source: "print(2)" }] });
      await sleep(900);
      const saves = await ev(`window.__sbSaves`);
      await refuseNone();
      const after = await rec(path);
      ok(res.ok && same(after, before) && after.rev === before.rev && saves === 0, "E25: an edit that changes nothing is answered ok; the record and its revision unchanged, nothing saved", { res, saves, rev: [before.rev, after.rev] });
    }
    // E24 (board's BA12-1): the person types in another artifact while the agent edits a notebook, first one not open,
    // then one open in a hidden tab: the pane stays, the focus and the caret too, and the notebook's tab says it changed
    {
      // (in a chat of its own, so what an earlier case left open doesn't reach this one)
      await converse();
      newTurn();
      const draft = "/notes/draft.txt";
      await call("workspace.create", { path: draft, content: { text: "abcdef" } }).catch(() => null);
      await artifactTurn(draft, { finish: false, turn });
      await editHere();
      // (A, the draft's textarea, tagged when focused: E28's person moves A's caret in A itself, wherever the pane is)
      const focusDraft = () => ev(`(() => { const t = document.querySelector('${PANE} textarea'); t.dataset.sbA = "1"; t.focus(); t.setSelectionRange(3, 3); return true; })()`);
      const state = () => ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, tag: t?.tagName, inDraft: !!t?.closest('${PANE}') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
      const results = [];
      for (const hidden of [false, true]) {
        const { path, ids } = await mk();
        if (hidden) { await open(path); await ev(`${tabJs(draft)}.click()`); await sleep(300); }
        await focusDraft();
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: ids[1], source: "print(24)" }] });
        await sleep(300);
        const st = await state();
        const changedTab = await ev(`/changed/.test(${tabJs(path)}?.textContent ?? '')`);
        const stored = (await rec(path)).cells[1].code === "print(24)";
        results.push({ hidden, res: res.ok, st, changedTab, stored });
      }
      ok(results.every((x) => x.res && x.st.tab === draft && x.st.inDraft && x.st.caret === 3 && x.changedTab && x.stored), "E24: the agent's edit of a notebook (not open, then in a hidden tab) leaves the shown tab, the focus and the caret as they were; its tab says it changed; the edit is stored", results);
      // E26-E28 (the correctness review's A12-R2-F1, board's ruling): the person's own choice while the edit waits (W1: a notebook not
      // open, its mount; W4: one in a hidden tab, the document's stat) is kept: E26 they move to input B and put its
      // caret at 2, the edit ok; E27 the same, the edit refused (the turn finished); E28 they move A's caret 3 -> 5, ok
      await ev(`(() => { const b = document.createElement('input'); b.id = 'sbtest-b'; b.value = 'bbbbbb'; document.body.append(b); return true; })()`);
      const stateB = () => ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, id: t?.id, inDraft: !!t?.closest('${PANE}') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
      for (const [name, refuse] of [["E26", false], ["E27", true], ["E28", false]]) {
        const got = [];
        for (const w of ["W1", "W4"]) {
          const { path, ids } = await mk();
          // (the draft shown first, at W1 too: what an earlier case left in the pane doesn't decide this one)
          if (w === "W4") await open(path);
          await ev(`${tabJs(draft)}.click()`);
          await sleep(300);
          await focusDraft();
          const r = await readOf(path);
          await holdDb("sagebrush-workspace", "entries", 3000);
          const pending = edit(path, r, { set: [{ id: ids[1], source: `print(${name})` }] });
          await sleep(700);
          if (name === "E28") await ev(`(() => { const t = document.querySelector('textarea[data-sb-a]'); t.focus(); t.setSelectionRange(5, 5); return true; })()`);
          else await ev(`(() => { const b = document.getElementById('sbtest-b'); b.focus(); b.setSelectionRange(2, 2); return true; })()`);
          if (refuse) await lose("a");
          const res = await pending;
          await sleep(300);
          got.push({ w, res: res.ok, st: await stateB() });
          if (refuse) newTurn();
        }
        const want = (x) => x.res === !refuse && x.st.tab === draft && (name === "E28" ? x.st.inDraft && x.st.caret === 5 : x.st.id === "sbtest-b" && x.st.caret === 2);
        ok(got.every(want), `${name}: the person ${name === "E28" ? "moves the caret in the draft (3 to 5)" : "moves to another input"} while the edit waits (at W1, at W4), the edit ${refuse ? "refused" : "ok"}: the focus and caret stay where they put them`, got);
      }
      // E29: the person, in input B (visible, outside the pane: what a wrong restore could put the focus back on),
      // shows the notebook while the edit waits (W4) and clicks into its first cell (caret 1): the focus stays there
      {
        const { path, ids } = await mk();
        await open(path);
        await ev(`${tabJs(draft)}.click()`);
        await sleep(300);
        await ev(`(() => { const b = document.getElementById('sbtest-b'); b.focus(); b.setSelectionRange(2, 2); return true; })()`);
        const r = await readOf(path);
        await holdDb("sagebrush-workspace", "entries", 3000);
        const pending = edit(path, r, { set: [{ id: ids[1], source: "print(29)" }] });
        await sleep(700);
        await ev(`${tabJs(path)}.click()`);
        await sleep(300);
        await ev(`(() => { const t = ${cellJs(0)}.querySelector('textarea'); t.focus(); t.setSelectionRange(1, 1); return true; })()`);
        const res = await pending;
        await sleep(300);
        const st = await ev(`(() => { const t = document.activeElement; return { tab: document.querySelector('#artifacts .tab.on')?.dataset.tab, inCell: !!t?.closest('#artifacts .cell') && t?.tagName === 'TEXTAREA', caret: t?.selectionStart }; })()`);
        ok(res.ok && st.tab === path && st.inCell && st.caret === 1, "E29: the person, in another input, shows the notebook while the edit waits and clicks into a cell: the focus and caret stay there", { res, st });
      }
      await ev(`(document.getElementById('sbtest-b')?.remove(), true)`);
    }
    event(turn, { type: "turn_finished", outcome: "completed" });
  }

  // ======================================================================== the pane under sync's journal, live
  // (notebook sync on in this browser: the workspace's fence in the journal phase. The pane's notebook is the notebook's
  // editor through the journal's store, as the notebook page's is: editable and runnable; an agent's edit is applied,
  // lands in the journal, and a notebook tab of this browser shows it, the person's typing there kept)
  if (want("journal-live")) {
    // (paired as the edit cases pair, May run code off, when run on its own: with it on, a notebook the agent makes
    // runs by itself in the pane at once, which then writes it, and J1-J5's notebooks would start in a pane already;
    // J10 and J11 pair again with it on)
    if (!S.FEATURES) {
      S.FEATURES = true;
      await ev(`document.querySelector('#new')?.click()`);
      await sleep(700);
      await pair({ run: false });
    }
    await converse();
    const turn = `t${++S.turnN}`;
    event(turn, { type: "turn_started" });
    const fence0 = await record(FENCE);
    // (sync's journal switched on as Workspace.activateJournal leaves it: the same fence, in phase "journal", in the
    // notebooks' store and in both histories' (their [FENCE, ""] rows); and back as they were)
    const HIST = ["sagebrush-history", "sagebrush-board-history"];
    const histFence = (name, v) => ev(`indexedDB.databases().then((dbs) => dbs.some((x) => x.name === ${JSON.stringify(name)}) && new Promise((ok, no) => { const r = indexedDB.open(${JSON.stringify(name)}); r.onerror = () => no(String(r.error)); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains("history")) { d.close(); return ok(null); } const t = d.transaction("history", "readwrite"), st = t.objectStore("history"), k = [${JSON.stringify(FENCE)}, ""]; let was; const g = st.get(k); g.onsuccess = () => { was = g.result; const v = ${v === undefined ? "undefined" : "JSON.parse(" + JSON.stringify(JSON.stringify(v ?? null)) + ")"}; if (v === undefined) return; if (v === null) st.delete(k); else st.put({ ...(was ?? {}), nb: ${JSON.stringify(FENCE)}, time: "", fence: v.fence }); }; t.oncomplete = () => { d.close(); ok(was ?? null); }; t.onerror = () => no(String(t.error)); }; })).then((x) => x || null)`);
    const hist0 = [];
    for (const name of HIST) hist0.push(await histFence(name, undefined));
    const journalOn = async () => {
      const f = { ...(fence0 ?? { id: FENCE, workspace: "test", generation: 1, step: 1 }), phase: "journal", journal: 1 };
      await putRecord(f);
      const { id: _id, ...fence } = f;
      for (const name of HIST) await histFence(name, { fence });
    };
    // (another tab of this browser, with its own DevTools socket: the notebook page)
    const tabs = [];
    const tab = async (url) => {
      const t = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
      const s = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r) => (s.onopen = r));
      let k = 0;
      const w = new Map();
      s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m.result ?? m.error); w.delete(m.id); } };
      const tsend = (method, params = {}) => new Promise((r) => { const id = ++k; w.set(id, r); s.send(JSON.stringify({ id, method, params })); });
      const tev = async (expression) => (await tsend("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
      const tuntil = async (expr, ms = 20000) => { const t1 = Date.now(); while (Date.now() - t1 < ms) { if (await tev(expr).catch(() => false)) return true; await sleep(100); } return false; };
      await tsend("Page.enable");
      await tsend("Runtime.enable");
      await tsend("Page.navigate", { url });
      const x = { ev: tev, until: tuntil, send: tsend, close: async () => { try { s.close(); } catch {} await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`).catch(() => {}); } };
      tabs.push(x);
      return x;
    };
    const NB = "window.sagebrush?.notebook";
    const tabCode = (x) => x.ev(`${NB}?.snapshot?.().cells.map((c) => c.code) ?? null`);
    // (the notebook shown through the journal's store: as its writer, loaded, or following the tab that writes it)
    const tabReady = (x) => x.until(`!!(${NB}?.store?.journaled && (${NB}.store.ready || ${NB}.store.readOnly === "other") && document.querySelector("#cells .cell textarea"))`, 30000);
    const codeOf = (c) => c.code ?? (Array.isArray(c.source) ? c.source.join("") : c.source);
    const readOf = async (path) => {
      const r = await call("workspace.read", { path });
      return { ref: r.ref, base: r.rev, cells: r.content.json.cells, was: Object.fromEntries(r.content.json.cells.map((c) => [c.id, cellHash(c)])) };
    };
    const edit = (path, r, e) => Promise.race([
      // (as the agent's server sends it on a page with edit.turn: the turn it came from, the running one unless a case says)
      call("notebook.edit", { conversation: S.conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: turn, ...e }).then((x) => ({ ok: true, x }), (err) => ({ ok: false, code: err.code, msg: err.message })),
      sleep(15000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 15 s" })),
    ]);
    try {
      // J1-J3: the pane, with no notebook tab open
      {
        const path = "/notes/live-1.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "a = 1" }, { code: "print('J-RAN')" }]), mode: "python" });
        const ref = await refOf(path);
        await journalOn();
        await openNotebook(path, { finish: false, turn });
        await sleep(1000);
        const bar = await barText();
        const ro = await ev(`!!document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly`);
        const runOff = await ev(`[...document.querySelectorAll('${PANE} .runb')].every((b) => b.disabled)`);
        ok(!/readonly|read only/i.test(bar) && !ro && !runOff, "J1: under sync's journal the pane's notebook is editable and runnable (not read only, Run on)", { bar, ro, runOff });
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: r.cells[0].id, source: "a = 2  # agent" }] });
        const rec = await record(ref);
        const vs = await timeTravel(ref);
        ok(vs.at(-1)?.step === "after" && vs.at(-1).author?.label === AGENT && vs.at(-1).code === "a = 2  # agent" && vs.at(-2)?.code === "a = 1" && !vs.at(-2).author, "J2-kept: ...and its version is the agent's, by name, the state before it there", vs);
        ok(res.ok, "J2: under sync's journal an agent's edit of the pane's notebook is applied", { res, saved: await ev(`document.querySelector('${PANE} .saved')?.textContent`), rec: rec && { rev: rec.rev, j: rec.j, hash: !!rec.hash, unjournaled: rec.unjournaled, cells: rec.cells?.map((c) => c.code) }, logs: logs.slice(-5) });
        // (the notebook page in another tab, through the journal's store: what the journal has)
        const B = await tab(`${site}/?nb=${ref}`);
        const ready = await tabReady(B);
        const seen = ready && (await B.until(`(${NB}.snapshot().cells[0]?.code ?? "") === "a = 2  # agent"`, 10000));
        ok(ready && seen, "J3: the agent's edit is in the journal: the notebook page, opened in another tab, shows it", { ready, code: await tabCode(B) });
        await B.close();
        await send("Page.bringToFront");
        // J6: the person's Run, in the pane: it runs here (no longer refused under the journal), its output shown
        await ev(`${cellJs(1)}.querySelector('.runb').click()`);
        const ran = await until(`/J-RAN/.test([...document.querySelectorAll('${PANE} .cell .out')].map((o) => o.textContent).join())`, 120000).catch(() => false);
        ok(ran, "J6: under sync's journal the pane's Run runs the cell and shows its output", await outs());
      }
      // J2-missed: the history's store refuses the edit's version: the edit is saved all the same, and the person told
      {
        const path = "/notes/live-missed.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "b = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await openNotebook(path, { finish: false, turn });
        await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => {});
        const r = await readOf(path);
        await ev(`(() => { const put = window.__put = { add: IDBObjectStore.prototype.add, put: IDBObjectStore.prototype.put }; for (const k of ["add", "put"]) IDBObjectStore.prototype[k] = function (v, ...x) { if (this.name === "history" && v?.env?.meta?.step === "after") throw new DOMException("refused for the test", "QuotaExceededError"); return put[k].call(this, v, ...x); }; return true; })()`);
        const res = await edit(path, r, { set: [{ id: r.cells[0].id, source: "b = 2  # agent" }] });
        const said = await until(`/The change to .{0,3}\\/notes\\/live-missed\\.ipynb.{0,3} was made, but TimeTravel didn't keep a version of its result/.test(document.querySelector("#log").textContent)`, 5000).catch(() => false);
        await ev(`(Object.assign(IDBObjectStore.prototype, window.__put), true)`);
        const rec = await record(ref);
        ok(res.ok && said && codeOf(rec.cells[0]) === "b = 2  # agent", "J2-missed: under sync's journal an edit whose version TimeTravel's store refuses is saved all the same, the person told on the turn", { res, said, code: rec?.cells?.[0], log: await ev(`document.querySelector("#log").textContent.slice(-300)`) });
      }
      // J4-J5: the person has the notebook open in a notebook tab and types there; the agent edits it in the pane meanwhile
      {
        const path = "/notes/live-2.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "b = 1" }, { code: "c = 1" }]), mode: "python" });
        const ref = await refOf(path);
        const P = await tab(`${site}/?nb=${ref}`);
        const ready = await tabReady(P);
        // (the person's typing in the tab's second cell, as an input event sets it)
        await P.ev(`(() => { const t = document.querySelectorAll("#cells .cell textarea")[1]; t.focus(); t.value = "c = 1  # person"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await sleep(1500);
        // (the chat's tab in front again, as the person switching back to it: a new tab took the front)
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const r = await readOf(path);
        const res = await edit(path, r, { set: [{ id: r.cells[0].id, source: "b = 2  # agent" }] });
        const both = await P.until(`(() => { const c = ${NB}.snapshot().cells.map((x) => x.code); return c[0] === "b = 2  # agent" && c[1] === "c = 1  # person"; })()`, 10000);
        ok(ready && res.ok && both, "J4: with the notebook open in a notebook tab, an agent's edit in the pane is applied and the tab shows it within 10 s, the person's typing kept", { ready, res, tab: await tabCode(P) });
        const r2 = await readOf(path);
        const codes = r2.cells.map(codeOf);
        ok(codes[0] === "b = 2  # agent" && codes[1] === "c = 1  # person", "J5: the workspace's copy has both, the agent's edit and the person's", codes);
        await P.close();
      }
      // J7, J8: the pane the writer when the edit is admitted, then held at one of the edit's waits while the person
      // takes the notebook over in a notebook tab (a real click and key there): the edit, resumed, is refused, nothing
      // changed: applyEdits never ran, and the pane, the tab and the journal keep the person's value. J7: resumed once
      // the tab writes; J8: resumed as soon as the hand-over has begun (the pane read only, its yield under way)
      const typeIn = async (x, text) => {
        await x.send("Emulation.setFocusEmulationEnabled", { enabled: true });
        await x.send("Page.bringToFront");
        const at = await x.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width - 6, y: b.top + b.height / 2 }; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await x.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
        for (const c of text) {
          await x.send("Input.dispatchKeyEvent", { type: "keyDown", key: c, code: /\d/.test(c) ? "Digit" + c : "", text: c });
          await x.send("Input.dispatchKeyEvent", { type: "keyUp", key: c, code: /\d/.test(c) ? "Digit" + c : "" });
        }
      };
      for (const [name, stage, early] of [["J7", "saved", false], ["J7", "stored", false], ["J7", "read", false], ["J8", "read", true]]) {
        const path = `/notes/race-${stage}${early ? "-early" : ""}.ipynb`;
        await call("workspace.create", { path, content: docFor(path, [{ code: "r = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const P = await tab(`${site}/?nb=${ref}`);
        const follows = await P.until(`!!(${NB}?.store?.journaled && ${NB}.store.readOnly === "other")`, 20000);
        await send("Page.bringToFront");
        await ev(`(() => { window.__applied = 0; window.__paused = null; window.__sbTestApplyEdits = (c, e) => { window.__applied++; return c.applyEdits(e, { run: false }); }; window.__sbTestEditPause = (s) => s === ${JSON.stringify(stage)} ? new Promise((r) => { window.__paused = s; window.__resume = r; }) : null; })()`);
        const r = await readOf(path);
        const pending = edit(path, r, { set: [{ id: r.cells[0].id, source: "r = 2  # agent" }] });
        const paused = await until(`window.__paused === ${JSON.stringify(stage)}`, 10000).catch(() => false);
        const key = early ? "8" : "9";
        await typeIn(P, key);
        const took = early
          ? await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`, 10000).catch(() => false)
          : await P.until(`!!(${NB}.store.writer && ${NB}.store.ready && ${NB}.snapshot().cells[0]?.code.includes(${JSON.stringify(key)}))`, 15000);
        await ev(`window.__resume?.()`);
        const res = await pending;
        // (the person's key, through the tab, in the journal's record and in the pane, which follows that tab now)
        const pcodeOk = await P.until(`${NB}.snapshot().cells[0]?.code.includes(${JSON.stringify(key)})`, 15000);
        const pcode = (await tabCode(P))?.[0];
        const paneOk = await until(`(document.querySelector('${PANE} .nb-root .cell textarea')?.value ?? "") === ${JSON.stringify(pcode ?? "")}`, 10000).catch(() => false);
        let recd = null;
        for (let i = 0; i < 50 && recd !== pcode; i++) { recd = (await record(ref))?.cells?.[0]?.code ?? null; if (recd !== pcode) await sleep(200); }
        const applied = await ev(`window.__applied`);
        await ev(`window.__sbTestEditPause = null; window.__sbTestApplyEdits = null; window.__resume = null;`);
        ok(writes && follows && paused && took && !res.ok && /took this notebook over/.test(res.msg ?? "") && applied === 0 && pcodeOk && paneOk && recd === pcode && !/agent/.test(`${pcode} ${recd}`),
          `${name}: the edit held at its "${stage}" wait while the person takes the notebook over in a tab${early ? " (resumed once the hand-over began)" : ""}: refused, nothing changed: applyEdits never ran, and the pane, the tab and the journal keep the person's value`,
          { writes, follows, paused, took, res, applied, pcode, recd, paneOk });
        await P.close();
        await send("Page.bringToFront");
      }
      // J10: a notebook the agent creates runs by itself only while this pane still writes it (runCreated's ownership,
      // the edit's): under the journal it runs; held at its admission while a hand-over has begun (yieldLock's
      // `yielding`, the lock and the load still this pane's), it is refused, nothing run and nothing in the record
      {
        await pair();
        await converse();
        const selfRun = async (path, code, yielding, ms = 3000) => {
          const t10 = `t${++S.turnN}`;
          event(t10, { type: "turn_started" });
          await ev(`(() => { window.__runHeld = null; window.__agentRunHold = (p) => new Promise((r) => { window.__runHeld = p; window.__runGo = r; }); return true; })()`);
          await call("workspace.create", { path, content: docFor(path, [{ code }]), mode: "python" });
          const held = await until(`window.__runHeld === ${JSON.stringify(path)}`, 20000).catch(() => false);
          const owner = await ev(`(() => { const j = window.__sbTestPaneJournal?.(); return !!j && !!j.writer && !!j.ready && !j.yielding && !j.released; })()`);
          if (yielding) await ev(`(window.__sbTestPaneJournal().yielding = true, true)`);
          await ev(`window.__runGo?.()`);
          await sleep(ms);
          const out = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell .out')].map((o) => o.textContent).join('|')`);
          if (yielding) await ev(`(window.__sbTestPaneJournal().yielding = false, true)`);
          await ev(`(delete window.__agentRunHold, true)`);
          event(t10, { type: "turn_finished", outcome: "completed" });
          await until(`/^Saved/.test(document.querySelector('${PANE} .saved')?.textContent ?? '')`, 10000).catch(() => {});
          const rec = await record(await refOf(path));
          return { held, owner, out, recOut: JSON.stringify(rec?.cells?.[0]?.outputs ?? []) };
        };
        const yes = await selfRun("/notes/self-journal.ipynb", "print('JRUN', 7)", false);
        ok(yes.held && yes.owner && /JRUN 7/.test(yes.out) && yes.recOut.includes("JRUN"), "J10a: under sync's journal a notebook the agent creates runs once by itself in the pane, its output in the journal's record", yes);
        const no = await selfRun("/notes/self-yield.ipynb", "print('YIELD', 7)", true);
        ok(no.held && no.owner && !/YIELD 7/.test(no.out) && !no.recOut.includes("YIELD"), "J10b: held at its run's admission while a hand-over has begun (the lock and the load still the pane's): not run, nothing in the record", no);
        // (Python's frame can't be had: nothing of it runs in the page's own interpreter, and nobody is asked whether it may)
        await refuse("runner/");
        const plains = plainCount(), away = "/notes/self-away.ipynb", asked = () => ev(`!!document.querySelector("dialog.nb-ask[open]")`);
        const none = await selfRun(away, "print('AWAY', 7)", false, 9000);
        ok(none.held && none.owner && /not run|wasn't run/.test(none.out) && !/AWAY 7/.test(none.out) && !(await asked()) && plainCount() === plains, "J10c: where Python's frame can't be had, a notebook the agent creates isn't run by itself, nor asked about, and its cell says so", { none, asked: await asked(), plains: plainCount() - plains });
        const t10d = `t${++S.turnN}`;
        event(t10d, { type: "turn_started" });
        const r10 = await call("workspace.run_notebook", { path: away, timeout_s: 60, conversation: S.conv, turn_id: t10d }).catch((e) => ({ error: e.message }));
        ok(!/AWAY 7/.test(JSON.stringify(r10)) && !(await asked()) && plainCount() === plains, "J10d: …nor by the agent's run_notebook of it", { r10, asked: await asked(), plains: plainCount() - plains });
        await allow();
        const r10e = await call("workspace.run_notebook", { path: away, timeout_s: 120, conversation: S.conv, turn_id: t10d }).catch((e) => ({ error: e.message }));
        ok(/AWAY 7/.test(JSON.stringify(r10e)) && plainCount() === plains, "J10e: …and once the frame can be had, its run_notebook runs it, in the frame", r10e);
        event(t10d, { type: "turn_finished", outcome: "completed" });
      }
      // J9: a notebook pane under the journal opened and closed again and again leaves no listener behind on the
      // document or the window (its focus takeover let go for good with it)
      {
        const listeners = async () => {
          const out = {};
          for (const k of ["document", "window"]) {
            const o = await send("Runtime.evaluate", { expression: k });
            const r = await send("DOMDebugger.getEventListeners", { objectId: o.result.objectId });
            out[k] = r.listeners?.length ?? -1;
            await send("Runtime.releaseObject", { objectId: o.result.objectId });
          }
          return out;
        };
        const path = "/notes/live-again.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "q = 1" }]), mode: "python" });
        const cycle = async () => {
          await openNotebook(path, { finish: false, turn });
          await ev(`document.querySelector('#close').click()`);
          await until(`!document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
          await sleep(300);
        };
        await cycle();
        const n0 = await listeners();
        for (let i = 0; i < 5; i++) await cycle();
        const n1 = await listeners();
        ok(n0.document >= 0 && n1.document === n0.document && n1.window === n0.window, "J9: a notebook pane under the journal opened and closed 5 more times leaves no listener behind (document, window)", { n0, n1 });
      }
      // J11: the notebook open in a notebook tab, the journal's writer; the agent's run_notebook from the chat: the pane
      // follows the tab, so it can't run it there: today's run, its result returned, not "stopped". (Paired again first,
      // with May run code, the journal already on: an earlier section may have left a grant without it)
      {
        await pair();
        await converse();
        // (made before the turn: a notebook the agent creates in its turn runs once by itself)
        const path = "/notes/live-run.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "print('J11', 11)" }]), mode: "python" });
        const ref = await refOf(path);
        const tj = `t${++S.turnN}`;
        event(tj, { type: "turn_started" });
        const P = await tab(`${site}/?nb=${ref}`);
        // (the person takes it over in the tab, a real click and a key there: the tab the journal's writer)
        const ready = await tabReady(P);
        await typeIn(P, " ");
        const writer0 = await P.until(`!!(${NB}.store.ready && !${NB}.store.readOnly)`, 20000);
        await send("Page.bringToFront");
        const r = await call("workspace.run_notebook", { path, timeout_s: 120, conversation: S.conv, turn_id: tj });
        const follows = await until(`document.querySelector('#artifacts .tab.on')?.dataset.tab === ${JSON.stringify(path)} && document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`, 10000).catch(() => false);
        const bar = await barText();
        const f = await call("workspace.read", { path });
        ok(ready && writer0 && follows && !/gone/.test(bar) && r?.ended === "done" && r.saved === "not saved: main" && r.cells?.[0]?.out === "J11 11\n" && !JSON.stringify(f.content.json.cells[0].outputs ?? []).includes("J11 11"),
          "J11: with a notebook tab the journal's writer, the pane follows it, and the agent's run from the chat is today's run: its result, not stopped", { ready, follows, bar, r, writer0, pane: await ev(`[document.querySelector('#artifacts .tab.on')?.dataset.tab ?? null, document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly ?? null, document.querySelector('${PANE} .nb-root .cell .out')?.textContent ?? null]`), tab: await P.ev(`[${NB}.store.readOnly ?? null, !!${NB}.store.ready, document.querySelector("#cells .cell .out")?.textContent ?? null]`) });
        event(tj, { type: "turn_finished", outcome: "completed" });
        await P.close();
      }
      // J12: a notebook the agent made in its turn (run once by itself, a plot in it), a cell added and run in its next
      // turn, then its chat left: the pane closes with nothing unsaved, so nothing is kept as a copy beside it, though
      // the journal's record carries what the pane's content hasn't (the versions it is: at, from, proof)
      {
        await converse();
        const path = "/notes/live-plots.ipynb";
        const plot = (ys) => `import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], ${ys})\nplt.show()`;
        const t1 = `t${++S.turnN}`;
        event(t1, { type: "turn_started" });
        await sleep(300);
        await call("workspace.create", { path, content: docFor(path, [{ code: "print('J12', 12)" }, { code: plot("[1, 4, 9]") }]), mode: "python" });
        const ran = await until(`!!document.querySelector('${PANE} .nb-root .cell .out img, ${PANE} .nb-root .cell .out svg')`, 180000).catch(() => false);
        await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
        await sleep(1500);
        event(t1, { type: "turn_finished", outcome: "completed" });
        const t2 = `t${++S.turnN}`;
        event(t2, { type: "turn_started" });
        const r = await readOf(path);
        const added = await call("notebook.edit", { conversation: S.conv, path, ref: r.ref, base: r.base, was: r.was, turn_id: t2, insert: [{ source: plot("[9, 4, 1]"), after: r.cells.at(-1).id }] }).then(() => true, (e) => e.code ?? e.message);
        const run2 = await runIn(path, t2).then((x) => x?.ended, (e) => "refused: " + (e.code ?? e.message));
        await until(`document.querySelector('${PANE} .saved')?.textContent === 'Saved'`, 10000).catch(() => {});
        await sleep(1500);
        event(t2, { type: "turn_finished", outcome: "completed" });
        const rec = await record(await refOf(path));
        const versions = !!(rec?.at || rec?.from);
        await converse();
        await sleep(2500);
        const names = await call("workspace.list", { folder: "/notes" }).then((x) => (x.entries ?? x).map((e) => e.path), (e) => ["list: " + e.message]);
        ok(ran && added === true && run2 === "done" && versions && names.includes(path) && !names.some((p) => p.startsWith("/notes/live-plots (copy")), "J12: under sync's journal, a notebook the agent made and ran (a plot, then a next turn's cell and run), its chat left: no copy kept beside it", { ran, added, run2, versions, cells: rec?.cells?.length, names: names.filter((p) => p.includes("live-plots")) });
      }
      // J13, J14: a whole write of the notebook the pane writes (Workspace.write: an agent's workspace_write through
      // another page of this browser, here the notebook page's workspace in a tab open on no notebook): the pane is the
      // writer the write asks. J13: saved, the pane shows it and the journal has it. J14: the person typed in the pane
      // after the agent read it: a conflict, the person's text kept in the pane and the journal
      {
        const path = "/notes/whole.ipynb";
        await call("workspace.create", { path, content: docFor(path, [{ code: "w = 1" }, { code: "v = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const rev0 = (await record(ref))?.rev;
        const A = await tab(`${site}/`);
        const aReady = await A.until(`!!window.__sbTestWs`, 30000);
        await send("Page.bringToFront");
        const nbCells = (cells) => cells.map((c) => ({ cell_type: "code", source: c.code, metadata: {}, outputs: [] }));
        const whole = (cells, base) => Promise.race([
          A.ev(`window.__sbTestWs.write(${JSON.stringify(path)}, { cells: ${JSON.stringify(nbCells(cells))} }, { base: ${base} }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e?.code ?? null, msg: String(e?.message ?? e) }))`),
          sleep(30000).then(() => ({ ok: false, code: "timeout", msg: "no answer in 30 s" })),
        ]);
        const r1 = await call("workspace.read", { path });
        const res = await whole([{ code: "w = 2  # whole" }, { code: "v = 1" }], r1.rev);
        const shown = await until(`(document.querySelector('${PANE} .nb-root .cell textarea')?.value ?? "") === "w = 2  # whole"`, 10000).catch(() => false);
        const rec1 = await record(ref);
        const stillWrites = await ev(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`);
        ok(aReady && writes && res.ok && shown && rec1?.cells?.[0]?.code === "w = 2  # whole" && rec1.rev > rev0 && stillWrites,
          "J13: an agent's whole write of the notebook the pane writes: saved, the pane shows it (still the writer) and the journal has it",
          { aReady, writes, res, shown, rev0, rec1: rec1 && { rev: rec1.rev, cells: rec1.cells?.map((c) => c.code) }, stillWrites });
        // J14: read, then the person types in the pane's second cell, then the agent writes from what it read
        const r2 = await call("workspace.read", { path });
        await ev(`(() => { const t = ${cellJs(1)}.querySelector("textarea"); t.focus(); t.value = "v = 1  # person"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        const res2 = await whole([{ code: "w = 3  # whole" }, { code: "v = 1" }], r2.rev);
        const pane2 = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
        let rec2 = null;
        for (let i = 0; i < 50 && rec2?.cells?.[1]?.code !== "v = 1  # person"; i++) { rec2 = await record(ref); if (rec2?.cells?.[1]?.code !== "v = 1  # person") await sleep(200); }
        ok(!res2.ok && res2.code === "conflict" && pane2?.[0] === "w = 2  # whole" && pane2?.[1] === "v = 1  # person" && rec2?.cells?.[0]?.code === "w = 2  # whole" && rec2?.cells?.[1]?.code === "v = 1  # person",
          "J14: the person typed in the pane after the agent read the notebook: the agent's whole write is a conflict, the person's text kept in the pane and the journal",
          { res2, pane2, rec2: rec2 && { rev: rec2.rev, cells: rec2.cells?.map((c) => c.code) } });
        await A.close();
        await send("Page.bringToFront");
      }
      // J15, J16: the pane still holds the notebook's writer lock but can't save it (a close's first step, freeze, alone:
      // __sbTestPaneFreeze), frozen while a whole write is held at the pane's prepare (J15) or after its ready, at the
      // commit (J16). The pane answers "lost" each time: nothing replaced, shown or saved by it, and the write ends not
      // confirmed (no ok). Once the pane is closed and its lock let go, the same write is saved directly.
      for (const [name, stage] of [["J15", "prepare"], ["J16", "commit"]]) {
        const path = `/notes/whole-frozen-${stage}.ipynb`;
        await call("workspace.create", { path, content: docFor(path, [{ code: "f = 1" }]), mode: "python" });
        const ref = await refOf(path);
        await send("Page.bringToFront");
        await openNotebook(path, { finish: false, turn });
        const writes = await until(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === false`, 10000).catch(() => false);
        const A = await tab(`${site}/`);
        const aReady = await A.until(`!!window.__sbTestWs`, 30000);
        await send("Page.bringToFront");
        // (the revision the write is made from, read as the agent reads it, once the pane's own first save under the
        // journal is made: the record unchanged for 2 s)
        let last = -1, since = Date.now();
        for (const t0 = Date.now(); Date.now() - t0 < 15000 && Date.now() - since < 2000; await sleep(200)) {
          const r = (await record(ref))?.rev ?? -1;
          if (r !== last) { last = r; since = Date.now(); }
        }
        const rec0 = await record(ref), base = (await call("workspace.read", { path })).rev;
        const doc = JSON.stringify({ cells: [{ cell_type: "code", source: "f = 2  # whole", metadata: {}, outputs: [] }] });
        const start = (base) => A.ev(`(window.__wres = null, window.__sbTestWs.write(${JSON.stringify(path)}, ${doc}, { base: ${base} }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e?.code ?? null, msg: String(e?.message ?? e) })).then((r) => (window.__wres = r)), 1)`);
        const result = async () => (await A.until(`window.__wres !== null`, 60000)) ? await A.ev(`window.__wres`) : { ok: false, code: "timeout" };
        // (the pane's side held once, at `stage`; every stage it reaches recorded)
        await ev(`(() => { window.__wstages = []; window.__wheld = null; window.__sbTestWritePause = (s) => { window.__wstages.push(s); if (s === ${JSON.stringify(stage)} && !window.__wheld) return new Promise((r) => { window.__wheld = s; window.__wresume = r; }); return null; }; return 1; })()`);
        await start(base);
        const held = await until(`window.__wheld === ${JSON.stringify(stage)}`, 15000).catch(() => false);
        await ev(`(window.__sbTestPaneFreeze(), 1)`);
        const frozen = await ev(`document.querySelector('${PANE} .nb-root .cell textarea')?.readOnly === true`);
        await ev(`(window.__wresume?.(), 1)`);
        const res = await result();
        const stages = await ev(`window.__wstages`);
        const pane = await ev(`[...document.querySelectorAll('${PANE} .nb-root .cell textarea')].map((t) => t.value)`);
        const rec1 = await record(ref);
        await ev(`(window.__sbTestWritePause = null, window.__wresume = null, 1)`);
        ok(writes && aReady && held && frozen && !res.ok && res.code === "busy" && /couldn't confirm/.test(res.msg ?? "") && !stages.includes("wrote") && JSON.stringify(pane) === JSON.stringify(["f = 1"]) && rec1?.rev === base && rec1?.cells?.[0]?.code === "f = 1",
          `${name}: the pane frozen (still holding the writer lock) while a whole write was held at its ${stage}: answered lost, nothing replaced, shown or saved by the pane, and the write not confirmed`,
          { writes, aReady, held, frozen, res, stages, pane, base, rec0rev: rec0?.rev, rec: rec1 && { rev: rec1.rev, cells: rec1.cells?.map((c) => c.code) } });
        // (the pane closed: its writer lock let go, so the write goes straight to the record)
        await ev(`document.querySelector('#close')?.click()`);
        const closed = await until(`!document.body.classList.contains('has-artifact')`, 15000).catch(() => false);
        const free = await until(`navigator.locks.query().then((q) => !q.held.some((l) => l.name.endsWith(${JSON.stringify(ref)})))`, 15000).catch(() => false);
        await start(base);
        const res2 = await result();
        const rec2 = await record(ref);
        ok(closed && free && res2.ok && rec2?.cells?.[0]?.code === "f = 2  # whole" && rec2.rev > base,
          `${name}: …once the pane is closed and its lock let go, the same write is saved`,
          { closed, free, res2, rec: rec2 && { rev: rec2.rev, cells: rec2.cells?.map((c) => c.code) } });
        await A.close();
        await send("Page.bringToFront");
      }
    } finally {
      for (const x of tabs) await x.close().catch(() => {});
      if (fence0) await putRecord(fence0);
      for (const [i, name] of HIST.entries()) await histFence(name, hist0[i]).catch(() => {});
      event(turn, { type: "turn_finished", outcome: "completed" });
    }
  }

  // ======================================================================== a file change the person doesn't allow
  // (in a run of the agent's, as in the person's own: nothing after the cell that asked is run, its saved output stays,
  //  though the program catches the error; and the agent is told which cells weren't run, and why. NO1 its new notebook's
  //  own first run, NO2 and NO3 its run_notebook, closed unanswered and not allowed)
  if (want("refused")) {
    await freshPage();
    const P = "/notes/refused.ipynb", dlg = `document.querySelector("dialog[open]")`, t = `t${++S.turnN}`;
    const content = docFor(P, ["print('FIRST')", "print('TRIED')\ntry: open('prompt.csv', 'w').close()\nexcept PermissionError: print('DENIED')", "", "print('LAST')"].map((code) => ({ code })));
    for (const [i, c] of content.json.cells.entries()) c.outputs = [{ output_type: "stream", name: "stdout", text: "PREV-" + i }];
    const kept = async () => (await call("workspace.read", { path: P })).content.json.cells.map((c) => (c.outputs ?? []).map((o) => [o.text].flat().join("")).join(""));
    const press = async (label) => {
      await sleep(700);
      const r = await ev(`(() => { const r = [...${dlg}.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(label)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
    };
    const answer = async (how) => {
      await until(`${dlg}?.textContent.includes("prompt.csv")`, 30000);
      if (how === "Escape") { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); } else await press(how);
      await until(`!${dlg}`);
    };
    const want4 = JSON.stringify(["FIRST\n", "TRIED\nDENIED\n", "PREV-2", "PREV-3"]);
    event(t, { type: "turn_started" });
    await sleep(300);
    await call("workspace.create", { path: P, content, mode: "python" });
    await answer("Escape");
    await until(`!document.querySelector('${PANE} .nb-root :is(.running, .queued)')`, 20000);
    let no1;
    for (const end = Date.now() + 10000; JSON.stringify((no1 = await kept())) !== want4 && Date.now() < end; ) await sleep(200);
    await sleep(1000);
    ok(JSON.stringify((no1 = await kept())) === want4, "NO1: an agent's new notebook, its file change not allowed: the cells after it aren't run and keep their output, in the file too", no1);
    for (const [name, how] of [["NO2", "Escape"], ["NO3", "Don't allow"]]) {
      const run = runIn(P, t);
      await answer(how);
      const r = await run, now = await kept();
      ok(r?.ok === false && r.saved === "saved" && JSON.stringify(r.cells?.map((c) => [c.n, c.status])) === JSON.stringify([[1, "ok"], [2, "ok"], [3, "skipped"], [4, "skipped"]]) && /DENIED/.test(r.cells[1].out) && r.reason === "code cells 3, 4 not run: the change to prompt.csv wasn't allowed" && JSON.stringify(r.refused) === '{"paths":["/notes/prompt.csv"]}' && JSON.stringify(now) === want4,
        `${name}: run_notebook, ${how}: the same, and its result says which cells weren't run, and why`, { r, now });
    }
    // (not allowed: not asked again till the page is closed. The program's error is its own then; the result names the file)
    const r4 = await runIn(P, t), now4 = await kept();
    ok(r4?.ok === true && !r4.reason && r4.cells.every((c) => c.status === "ok") && JSON.stringify(r4.refused) === '{"paths":["/notes/prompt.csv"]}' && now4[3] === "LAST\n", "NO4: run once more: every cell runs, and its result names the file that wasn't changed", { r4, now4 });
    event(t, { type: "turn_finished", outcome: "completed" });
  }
});
