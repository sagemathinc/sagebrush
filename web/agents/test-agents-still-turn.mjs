// ci: web-artifacts.2 order=36 runner=bun chrome
// While a turn runs, what the person reads stays where it is: in the next UI, each frame of turns of 30 quick commands (of
// Claude Code, Codex and an open model; in the Chat and the Turns view, in a wide window and on a phone) is recorded. The
// words above may go up only in a frame that new words came in, never down; nothing is shown for less than a second; and
// scrolled up by a little, nothing moves at all. Also with the steps opened, a question, an answer to one, a message given
// into the turn, files changed, and the turn's end. (The rest of the page's stillness: test-agents-still.mjs.)
//   node scripts/build-cli.mjs && SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-still-turn.mjs
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage, sleep } from "./host-term-kit.mjs";

/** Each frame: where the person's last message is on the screen, how much is said under it, the running turn's last line,
 *  and the rows that are shown. */
const RECORDER = `(() => {
  const S = window.__turns = { on: false, frames: [] }, log = () => document.querySelector("#log");
  const shown = (e) => e.checkVisibility({ contentVisibilityAuto: true }) && e.getClientRects().length > 0;
  const frame = () => {
    requestAnimationFrame(frame);
    if (!S.on) return;
    const turn = [...document.querySelectorAll("#log > .turn")].at(-1), users = [...document.querySelectorAll("#log > .user")], at = S.at?.isConnected ? S.at : (S.at = users.at(-1) ?? turn);
    if (!at || !turn || !turn.getClientRects().length) return;
    // (what may push it up: words, the person's or the agent's, a question)
    const said = [...document.querySelectorAll("#log > .user, #host-approvals .apq"), ...turn.querySelectorAll(":scope > :is(.msg, .user, .attention, .marker)")].filter(shown).map((e) => e.className.includes("attention") ? e.dataset.attention + e.className : e.textContent).join("|");
    const line = turn.querySelector(":scope > .status.working"), now = line ? (line.querySelector(".now")?.textContent ?? "Working") : "";
    const rows = [...turn.querySelectorAll(":scope > details, :scope > .artifact-card")].filter(shown).map((d) => d.dataset.k ?? d.dataset.artifact ?? d.className);
    const l = log(), box = document.querySelector(".composer").getBoundingClientRect();
    S.frames.push({ t: performance.now(), y: Math.round(at.getBoundingClientRect().top * 10) / 10, said, now, rows, steps: turn.querySelector(":scope > details.steps > summary")?.textContent ?? "", line: line ? Math.round(line.getBoundingClientRect().top * 10) / 10 : null, lineH: line ? line.getBoundingClientRect().height : null, box: Math.round(box.top * 10) / 10 + "+" + Math.round(box.height * 10) / 10, gap: Math.round(l.scrollHeight - l.scrollTop - l.clientHeight) });
  };
  requestAnimationFrame(frame);
  S.begin = () => { S.frames = []; S.at = null; S.on = true; };
  S.end = () => {
    S.on = false;
    const F = S.frames, moves = [];
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1], b = F[i], d = Math.round((b.y - a.y) * 10) / 10;
      if (Math.abs(d) > 0.6 && (d > 0 || a.said === b.said)) moves.push({ by: d, at: Math.round(b.t - F[0].t), now: a.now.slice(0, 30) + " > " + b.now.slice(0, 30), rows: a.rows.join() + " > " + b.rows.join() });
    }
    return { n: F.length, moves, said: new Set(F.map((f) => f.said)).size, steps: [...new Set(F.map((f) => f.steps))], nows: [...new Set(F.map((f) => f.now))], lineH: [...new Set(F.map((f) => f.lineH).filter((x) => x !== null))], box: [...new Set(F.map((f) => f.box))], // (what was shown for how long: not what was there at first, nor what the turn's end cut short)
      brief: (() => {
      const runs = (of) => { const out = [], open = new Map(); F.forEach((f, i) => { const now = new Set(of(f)); for (const k of now) if (!open.has(k)) open.set(k, [f.t, i]); for (const [k, [t, j]] of open) if (!now.has(k)) { if (j > 0) out.push({ k, ms: Math.round(f.t - t), end: !f.now }); open.delete(k); } }); return out; };
      return [...runs((f) => f.rows), ...runs((f) => (f.now ? [f.now] : []))].filter((x) => x.ms < 900 && !x.end);
    })(), y: [F[0]?.y, F.at(-1)?.y], ends: F.at(-1)?.gap };
  };
})();`;
// (30 quick commands with words, thinking, files changed and two longer commands between them, for the two stand-ins)
const QUICK = "say-60,12xrun-90,think-1300,8xrun-90,run-1700,edit-90,run-90,edit-90,run-1200,5xrun-90,say-60,3xrun-90";

await hostPage("still-turn", { ms: 5 }, async (K) => {
  const { ok, ev, until, seen, send, go, home, origin } = K, W = join(home, "work");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
  // (the open model: a server that says what the stand-ins do)
  let calls = 0;
  const chunk = (delta, finish = null, more = {}) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...more })}\n\n`;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    if (req.method === "GET") return Response.json({ data: [] });
    const body = await req.json(), last = [...body.messages].reverse().find((m) => m.role === "user"), text = typeof last?.content === "string" ? last.content : (last?.content ?? []).map((x) => x.text ?? "").join("");
    const words = (t) => chunk({ role: "assistant", content: t }) + chunk({}, "stop");
    const cmd = (c, say = "") => (say ? chunk({ role: "assistant", content: say }) : "") + chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: "run", arguments: JSON.stringify({ command: c }) } }] }) + chunk({}, "tool_calls");
    const step = /quick/.test(text) ? body.messages.slice(body.messages.lastIndexOf(last)).filter((m) => m.role === "tool").length + 1 : 0;
    const out = !step ? words("Hello! " + "A line of what was said before.\n\n".repeat(30)) : step > 30 ? words("All of it is done.") : cmd(`sleep ${step === 20 ? 1.6 : 0.08}; echo part ${step} of what there is to look at in this folder, one after the other`, step === 1 || step === 25 ? `Words ${step}: what comes next.` : "");
    await sleep(40);
    return new Response(out + `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.004 } })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  } });
  try {
    const H = K.host("lab box", { openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` } });
    const om = H.models.add({ provider: "openrouter", model: "prime-intellect/intellect-4", name: "INTELLECT-4", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
    H.models.set(om.id, { run: true });
    await go(`${origin}/agents/?speed=20&chat`); await K.pair(H);
    let n = 0;
    const tell = (id, text) => H.chats.send(id, { id: `m${++n}-still`, text });
    const over = async (id, ms = 40000) => { const t = Date.now(), turns = () => H.chats.get(id).after(0, 1e9).map((e) => e.params.event ?? e.params).filter((e) => e?.type === "turn_finished").length; while (turns() < (did[id] ?? 1)) { if (Date.now() - t > ms) throw new Error("a turn didn't end"); await sleep(40); } did[id] = (did[id] ?? 1) + 1; await sleep(500); };
    const did = {}, chat = {};
    for (const [agent, set] of [["claude", {}], ["codex", {}], ["open", { model: om.id }]]) {
      const c = H.chats.create(agent, `${agent} chat`); if (Object.keys(set).length) H.chats.set(c.id, set);
      chat[agent] = c.id;
      tell(c.id, "hello\n\n" + "A line that was written before.\n\n".repeat(30));
    }
    for (const id of Object.values(chat)) await over(id);
    const show = async (agent, view, phone) => {
      await send("Emulation.setDeviceMetricsOverride", phone ? { width: 390, height: 780, deviceScaleFactor: 1, mobile: true } : { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
      await go(`${origin}/agents/?speed=20&chat=${chat[agent]}`);
      await until(`!document.querySelector(".rd-toggle").hidden`, 20000);
      await ev(`(document.querySelector('.rd-toggle [data-view=${view === "turns" ? "turns" : "log"}]').click(), true)`);
      await until(`document.querySelectorAll("#log > .turn, #reader-list .rl-row").length > 0 && [...document.querySelectorAll("#log > *, #reader-list")].some((e) => e.getClientRects().length)`, 20000);
      await sleep(700);
    };
    /** a turn of `text`, recorded, while `f` is done in it */
    const turn = async (agent, view, text, f) => {
      const id = chat[agent], rows = await ev(`document.querySelectorAll("#reader-list .rl-row").length`);
      tell(id, text);
      if (view === "turns") {
        // (the Turns view shows one turn at a time: this one)
        await until(`document.querySelectorAll("#reader-list .rl-row").length > ${rows}`, 5000);
        await ev(`([...document.querySelectorAll("#reader-list .rl-row")].sort((a, b) => a.dataset.k - b.dataset.k).at(-1).click(), true)`);
      }
      await until(`!!document.querySelector("#log > .turn .status.working")`, 10000);
      await sleep(250);
      await ev(`(window.__turns.begin(), true)`);
      await f?.();
      await over(id);
      return ev(`window.__turns.end()`);
    };
    const still = (id, what, r, { said = true, line = /Running/ } = {}) => {
      ok(id, r.n > 100 && !r.moves.length, `${what}: the words stay where they are at every step, and go up only for new words`, { n: r.n, moves: r.moves.length, first: r.moves.slice(0, 4) });
      ok(`${id}-brief`, !r.brief.length, "…nothing is shown for less than a second", r.brief.slice(0, 6));
      ok(`${id}-line`, r.lineH.length === 1 && (!line || r.nows.some((x) => line.test(x))) && r.box.length === 1, "…its last line says what runs once that takes a while, and is as high all the time; the message box stays", [r.lineH, r.nows, r.box]);
      ok(`${id}-count`, r.steps.filter((s) => /^\d+ steps?\b/.test(s)).length > 5, "…and the steps are counted as they come", r.steps.slice(-3));
      if (said) ok(`${id}-end`, r.ends <= 1, "…at the end all along", r.ends);
    };
    const msg = (s) => `do:${s} and the rest`;

    for (const [id, agent, view, phone] of [["SW-claude", "claude", "chat"], ["SW-codex", "codex", "chat"], ["SW-open", "open", "chat"], ["SW-turns", "claude", "turns"], ["SW-phone", "open", "chat", true], ["SW-phone-turns", "codex", "turns", true]]) {
      await show(agent, view, phone);
      still(id, `${agent === "open" ? "an open model" : agent === "codex" ? "Codex" : "Claude Code"}${phone ? ", on a phone" : ""}${view === "turns" ? ", in the Turns view" : ""}`, await turn(agent, view, agent === "open" ? `quick ${n}` : msg(QUICK)));
    }

    // ---- scrolled up by a little, with the wheel: nothing moves at all
    await show("claude", "chat");
    const wheel = async (dy) => { await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 700, y: 400, deltaX: 0, deltaY: dy }); await sleep(300); };
    { let y;
      const r = await turn("claude", "chat", msg(QUICK), async () => { await sleep(300); await wheel(-40); await ev(`(window.__turns.begin(), true)`); });
      ok("SW-up", r.n > 100 && r.y[0] === r.y[1] && !r.moves.length && r.said > 1, "scrolled up by 40 pixels: nothing moves, not for new words either", { y: r.y, said: r.said, moves: r.moves.slice(0, 4) }); }

    // ---- the steps opened by the person: rows come at the end; read from further up, nothing moves
    await show("claude", "chat");
    { const r = await turn("claude", "chat", msg("2xrun-90,run-1500,10xrun-150,run-1500,10xrun-90"), async () => {
        const got = await seen(`!!document.querySelector("#log .status.working button.now")`, 4000);
        await ev(`(document.querySelector("#log .status.working button.now")?.click(), true)`); await sleep(200);
        ok("SW-press", got && (await ev(`!!document.querySelector("#log > .turn:last-of-type > details.steps[open] > details.tool.running[open] > summary")`)), "a press on what runs opens the steps, with that one open", await ev(`document.querySelector("#log > .turn:last-of-type").innerHTML.slice(0, 900)`));
        await wheel(-30); await ev(`(window.__turns.begin(), true)`);
      });
      ok("SW-open-steps", r.y[0] === r.y[1] && !r.moves.length, "…and scrolled up a little, the steps that come under them move nothing", { y: r.y, moves: r.moves.slice(0, 4) }); }

    // ---- a question, its answer, a message given into the turn
    H.chats.set(chat.claude, { mode: "default" }); await show("claude", "chat"); await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(400); // (at its end again)
    { let card = 0;
      const r = await turn("claude", "chat", "ask touch made.txt", async () => {
        await until(`!!document.querySelector("#host-approvals .apq")`, 10000); await sleep(600);
        card = await ev(`document.querySelector("#host-approvals").getBoundingClientRect().height`) + 1;
        // (a real press: a script's click answers nothing)
        const at = await ev(`(() => { const r = [...document.querySelectorAll("#host-approvals .apq button")].find((b) => b.textContent === "Allow once").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }) });
      });
      ok("SW-ask", r.n > 30 && r.ends <= 1 && r.moves.length <= 1 && r.moves.every((m) => m.by > 0 && m.by <= card) && r.said > 1, "it asks for a command and is answered: the words above go up for the question, and down only by its card, as that goes with the answer", { moves: r.moves, said: r.said, ends: r.ends, card }); }
    { const r = await turn("claude", "chat", msg("6xrun-90,run-1500,10xrun-90"), async () => { await sleep(500); tell(chat.claude, "and look at the other one too"); });
      ok("SW-steer", r.ends <= 1 && !r.moves.length && r.said > 1, "a message given into the turn: only its own words push", { moves: r.moves.slice(0, 4), said: r.said, ends: r.ends }); }
    // The log can deliver a step and its result between two frames. Keep them apart here,
    // so we can see the last line both before and after each change.
    await show("claude", "chat");
    const log = H.chats.get(chat.claude), last = "#log > .turn:last-of-type";
    let turn_id;
    const emit = (event) => log.append("turn.event", { turn_id, agent: "claude", event });
    const begin = async (id) => {
      turn_id = id;
      log.append("chat.message", { id: "ask-" + id, author: "person", text: id, turn_id });
      emit({ type: "turn_started" });
      await until(`!!document.querySelector('${last} .status.working')`, 8000);
      await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`);
      await sleep(200);
    };
    const run = (call, tool = "Ran command") => emit({ type: "tool_call_started", call, tool, name: tool, summary: call });
    const done = (call, body) => emit({ type: "tool_call_finished", call, status: "ok", body });
    const finish = async (outcome = "completed") => {
      emit({ type: "turn_usage", usage: { input_tokens: 50, output_tokens: 10 } });
      emit({ type: "turn_finished", outcome });
      await until(`!document.querySelector('${last} .status.working')`, 8000);
      await sleep(200);
    };
    const reply = () => {
      emit({ type: "message_revised", message: "reply", revision: 1 });
      emit({ type: "text_delta", message: "reply", revision: 1, text: "Here is the answer.\n\nWith more words.\n\nAnd another line." });
      return until(`!!document.querySelector('${last} .msg')`, 8000);
    };
    const record = () => ev("(__turns.begin(), true)"), read = () => ev("__turns.end()");
    // Reopening this chat also exercises the resize observer that holds a chat at its last place.
    await show("claude", "chat");
    await begin("expanded");
    run("list"); done("list", "output\n".repeat(9));
    await until(`!!document.querySelector('${last} details.steps')`, 8000);
    const y = () => ev(`document.querySelector('${last} pre.out')?.getBoundingClientRect().top`);
    await ev(`(() => { const t = document.querySelector('${last}'); t.querySelector("details.steps > summary").click(); t.querySelector("details.tool > summary").click(); const l = document.querySelector("#log"); l.scrollTop = l.scrollHeight - l.clientHeight - 100; })()`);
    await sleep(200);
    const before = await y();
    await reply(); await sleep(200);
    const after = await y();
    ok("SW-output", before > 0 && Math.abs(after - before) < 0.6, "the expanded output stays where it was as an answer arrives", { before, after });
    await finish();

    await show("claude", "chat");
    for (const what of ["edits", "thought"]) {
      await begin(what);
      if (what === "edits") for (const k of ["one", "two", "three"]) { run(k, "Edit"); done(k, "saved"); }
      else emit({ type: "thinking_delta", text: "A thought" });
      await sleep(300);
      await record(); await sleep(200); await finish();
      const r = await read();
      ok("SW-finish-" + what, r.n > 1 && !r.moves.length && r.y[0] === r.y[1], "finishing after " + what + " moves nothing", r);
    }

    // (a turn that fails or is stopped: what says so, and Retry, are in view)
    for (const outcome of ["error", "interrupted"]) {
      await begin("six edits, " + outcome);
      for (const k of ["one", "two", "three", "four", "five", "six"]) { run(k, "Edit"); done(k, "saved"); }
      await sleep(300);
      if (outcome === "error") emit({ type: "turn_error", code: "claude", message: "The connection was lost." });
      await finish(outcome);
      const r = await ev(`(() => { const end = document.querySelector("#log").getBoundingClientRect().bottom; return [${outcome === "error" ? '".turn-error", ' : ""}"[data-retry]"].map((q) => { const e = [...document.querySelectorAll("#log " + q)].at(-1)?.getBoundingClientRect(); return e?.height ? Math.round(e.bottom - end) : null; }); })()`);
      ok("SW-end-" + outcome, r.every((x) => x !== null && x <= 0), "a turn that ends so after six edits: what says it, and Retry, are in view at the chat's end", r);
    }

    await show("claude", "chat");
    await begin("up two");
    run("first"); await sleep(900); done("first", "ok");
    await sleep(200);
    await ev(`(document.querySelector("#log").scrollTop -= 2, true)`);
    await record(); await sleep(200);
    await reply(); run("next"); await sleep(1500); done("next", "ok"); await finish();
    const up = await read();
    ok("SW-two", up.said > 1 && up.y[0] === up.y[1] && !up.moves.length && up.ends > 1, "two pixels up stops following the reply", up);

    await begin("in sequence");
    await record();
    for (const [k, ms] of [["first", 1200], ["second", 1300], ["third", 1350]]) { run(k); await sleep(ms); done(k, "ok"); await sleep(30); }
    await finish();
    const serial = await read();
    ok("SW-serial", !serial.brief.length && serial.nows.some((s) => s.includes("second")) && serial.lineH.length === 1, "no flash of Working between long steps", serial);

    await begin("parallel");
    run("alpha"); run("beta");
    await record(); await sleep(2100); done("alpha", "ok"); await sleep(300); done("beta", "ok"); await finish();
    const parallel = await read();
    ok("SW-parallel", parallel.nows.some((s) => s.includes("alpha")) && parallel.nows.some((s) => s.includes("beta")), "the second command has already been running for two seconds", parallel);

    await begin("live output");
    run("pytest"); emit({ type: "tool_output", call: "pytest", text: "collected 7 items\n" });
    await sleep(300);
    await ev(`(document.querySelector(".sb-find-btn").click(), true)`);
    await send("Input.insertText", { text: "collected 7 items" });
    const found = await seen(`(() => {
      const r = [...(CSS.highlights.get("sb-find-cur") ?? [])][0], b = document.querySelector("#log").getBoundingClientRect(), a = r?.getBoundingClientRect();
      return r?.toString() === "collected 7 items" && a.height > 0 && a.top >= b.top && a.bottom <= b.bottom;
    })()`, 4000);
    ok("SW-find", found, "Find reveals and highlights live output", await ev(`document.querySelector(".sb-find")?.textContent`));
    done("pytest", "ok"); await finish();
    ok("SW-errors", !K.exceptions.length, "no error in the page", K.exceptions.slice(0, 2));
  } finally { server.stop(true); }
});
