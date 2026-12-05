// ci: web-browser/board-unit.1 order=51 runner=bun
// The CoCalc kernel bridge's page half (cocalc-bridge.js): its interpreter against a scripted bridge (the spec's §3
// messages), and the same interpreter as a remote kernel's, through the PreviewGateway, as the page runs it.
//   bun web/notebook/test-cocalc-bridge.mjs
import { bridgeInterpreter, preamble, bridgeNonce, BRIDGE } from "./cocalc-bridge.js";
import { PreviewGateway, cocalcStarter, COCALC } from "./remote-ui.js";
import { RemoteClient } from "./remote-client.js";
import { RemoteKernel } from "./remote-kernel.js";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };

// A scripted bridge: what the page sends is recorded; `answer(msg, reply)` says what the CoCalc side replies.
function fakeBridge(answer) {
  const link = {
    sent: [],
    onmessage: null,
    send(m) {
      link.sent.push(m);
      queueMicrotask(() => answer?.(m, (r) => link.onmessage?.(r)));
    },
  };
  return link;
}

function sink() {
  let end;
  const s = {
    outs: [], displays: [], clears: 0, terminal: null,
    ended: new Promise((r) => (end = r)),
    start() {}, interact() {},
    out(t, e) { s.outs.push([t, !!e]); },
    display(b) { s.displays.push(b); },
    clear() { s.clears++; },
    done(ms, x) { s.terminal ??= ["done", x ?? {}]; end(); },
    stopped(m) { s.terminal ??= ["stopped", m]; end(); },
    skipped(x) { s.terminal ??= ["skipped", x ?? {}]; end(); },
  };
  return s;
}
const within = (p, ms = 3000) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

// (a kernel that echoes: stream, a display, a clear, then done; `1/0` errors; `stop` waits for an interrupt)
let pendingStop = null;
const echo = (m, reply) => {
  if (m.type === "execute") {
    if (m.code.endsWith("1/0")) {
      reply({ type: "error", id: m.id, ename: "ZeroDivisionError", evalue: "division by zero", traceback: ["\x1b[31mZeroDivisionError\x1b[0m: division by zero"] });
      return reply({ type: "done", id: m.id, status: "error", ename: "ZeroDivisionError" });
    }
    if (m.code.endsWith("stop")) { pendingStop = m.id; return; }
    reply({ type: "stream", id: m.id, name: "stdout", text: `ran ${m.code.split("\n").pop()}\n` });
    reply({ type: "stream", id: m.id, name: "stderr", text: "warn\n" });
    reply({ type: "display_data", id: m.id, data: { "text/plain": "42", "text/html": "<b>42</b>" } });
    reply({ type: "clear_output", id: m.id, wait: false });
    reply({ type: "execute_result", id: m.id, data: { "text/plain": "x".repeat(BRIDGE.displayMax + 10) } });
    return reply({ type: "done", id: m.id, status: "ok", execution_count: 1 });
  }
  if (m.type === "interrupt" && pendingStop) {
    const id = pendingStop;
    pendingStop = null;
    reply({ type: "error", id, ename: "KeyboardInterrupt", evalue: "", traceback: ["KeyboardInterrupt"] });
    reply({ type: "done", id, status: "error", ename: "KeyboardInterrupt" });
  }
};

// ---- the interpreter, on a scripted bridge
{
  const link = fakeBridge(echo);
  const k = bridgeInterpreter(link);
  const s = sink();
  k.execute("print(1)", { mode: "python", cell: "c7" }, s);
  check(await within(s.ended), "a cell ends");
  check(link.sent[0].type === "execute" && link.sent[0].cell_id === "c7" && link.sent[0].code === "print(1)", "execute: the cell's code and id: " + JSON.stringify(link.sent[0]));
  check(JSON.stringify(s.outs) === JSON.stringify([["ran print(1)\n", false], ["warn\n", true]]), "stream -> out, stderr marked: " + JSON.stringify(s.outs));
  check(s.displays[0]["text/html"] === "<b>42</b>", "display_data -> display");
  check(s.clears === 1, "clear_output -> clear");
  check(/over this kernel's limit/.test(s.displays[1]["text/plain"]) && s.displays[1]["text/plain"].length < 5000, "a display over the cap: its text and a note");
  check(s.terminal[0] === "done" && s.terminal[1].error === false, "done ok: " + JSON.stringify(s.terminal));

  const e = sink();
  k.execute("1/0", { mode: "python" }, e);
  await within(e.ended);
  check(e.terminal[1].error === true && !e.terminal[1].interrupted, "an error: done with error");
  check(e.outs.length === 1 && e.outs[0][1] && /ZeroDivisionError/.test(e.outs[0][0]) && !e.outs[0][0].includes("\x1b"), "the traceback on stderr, its colours out: " + JSON.stringify(e.outs));

  const st = sink();
  k.execute("stop", { mode: "python" }, st);
  await new Promise((r) => setTimeout(r, 10));
  k.interrupt();
  await within(st.ended);
  check(st.terminal[1].error === true && st.terminal[1].interrupted === true, "interrupt: done, interrupted: " + JSON.stringify(st.terminal));
  check(link.sent.some((m) => m.type === "interrupt"), "interrupt sent");

  // (forget and seed go before a Python cell; a Sage cell goes as written)
  const f = sink();
  k.execute("y = 2", { mode: "python", forget: ["a", "b c", "_ok"], seed: "ab".repeat(32) }, f);
  await within(f.ended);
  const sent = link.sent.filter((m) => m.type === "execute").pop().code;
  check(sent.endsWith("\ny = 2") && sent.includes(`["a","_ok"]`) && !sent.includes("b c") && sent.includes("seed(int('" + "ab".repeat(32)), "forget (checked names) and seed before the cell: " + sent);
  check(!/^\s*[A-Za-z_]\w*\s*=/m.test(sent.replace(/\ny = 2$/, "")), "the preamble binds no name");
  const sg = sink();
  k.execute("2^10", { mode: "sage", forget: ["a"] }, sg);
  await within(sg.ended);
  check(link.sent.filter((m) => m.type === "execute").pop().code === "2^10", "a Sage cell as written");

  // (aborted: skipped; closed: every pending run stopped, later ones too)
  const a = sink();
  const quiet = fakeBridge((m, reply) => m.type === "execute" && reply({ type: "done", id: m.id, status: "aborted" }));
  const ka = bridgeInterpreter(quiet);
  ka.execute("x", {}, a);
  await within(a.ended);
  check(a.terminal[0] === "skipped", "aborted -> skipped");
  const hang = fakeBridge(null);
  const kc = bridgeInterpreter(hang);
  const p = sink();
  kc.execute("x", {}, p);
  hang.onmessage({ type: "closed", reason: "window_closed" });
  await within(p.ended);
  check(p.terminal[0] === "stopped" && p.terminal[1] === BRIDGE.closedNote, "closed: a pending run stopped, said");
  const later = sink();
  kc.execute("y", {}, later);
  check(later.terminal?.[0] === "stopped" && hang.sent.filter((m) => m.type === "execute").length === 1, "closed: a later run is stopped, nothing sent");
  check(kc.closed === "window_closed", "the reason kept");
  check(!!(k.onmessage === undefined) && typeof link.onmessage === "function", "the link's handler is the interpreter's");
  // (a protocol error isn't a cell's)
  const pe = sink();
  const pb = fakeBridge((m, reply) => { if (m.type === "execute") { reply({ type: "error", code: "unsupported", id: m.id }); reply({ type: "done", id: m.id, status: "ok" }); } });
  bridgeInterpreter(pb).execute("z", {}, pe);
  await within(pe.ended);
  check(pe.terminal[1].error === false && pe.outs.length === 0, "a protocol error isn't the cell's error");
}

// ---- nonce and preamble
{
  const n = bridgeNonce();
  check(/^[A-Za-z0-9_-]{22}$/.test(n) && n !== bridgeNonce(), "a nonce: 128 bits, base64url, fresh each time");
  check(preamble({}) === "" && preamble({ forget: ["1x"], seed: "zz" }) === "", "nothing to do: no preamble");
}

// ---- as a remote kernel: the PreviewGateway runs the bridge's interpreter
{
  const link = fakeBridge(echo);
  const local = bridgeInterpreter(link);
  const gw = new PreviewGateway(local);
  let token = null;
  const client = await RemoteClient.create({ base: gw.base, token: () => token, fetch: gw.fetch });
  token = gw.issueToken(client.jkt);
  const kernel = new RemoteKernel({ client, notebook: "nb-bridge", clientId: "b1", sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) });
  await kernel.start();
  check(kernel.ready, "the remote kernel binds");
  const s = sink();
  kernel.execute("print(1)", { mode: "python" }, s);
  check(await within(s.ended, 5000), "a run through the gateway ends");
  check(s.outs.some(([t]) => t === "ran print(1)\n") && s.terminal?.[0] === "done", "its output and terminal, through the gateway: " + JSON.stringify([s.outs, s.terminal]));
  kernel.close();
}

// ---- the starter: the relay opened before anything is awaited, the kernel on the bridge, a lost session said once
{
  let asked = null, closedConn = 0;
  const link = fakeBridge(echo);
  const open = (o) => { asked = o; return Promise.resolve({ link, kernel: { display_name: "Python 3" }, project: "Math 124", close() { closedConn++; } }); };
  const start = cocalcStarter({ openRelay: open });
  const statuses = [], lost = [];
  const p = start({ notebook: "nb-c", answer: { language: "python", title: "HW 1" }, onStatus: (t) => statuses.push(t), onLost: (w) => lost.push(w) });
  check(asked?.kernel === "python3" && asked.title === "HW 1", "the relay is opened at once, for the language's kernel: " + JSON.stringify(asked));
  const r = await p;
  check(r.kernel.ready && r.failed === null && r.retry === null, "bound; Retry is a fresh connection");
  check(statuses[0] === COCALC.waiting && statuses.some((t) => t === COCALC.ready("Math 124")), "its words: waiting, then the project: " + JSON.stringify(statuses));
  check(r.kernel.requireGate, "a run needs the page's gate, as every remote kernel's");
  r.kernel.requireGate = false; // (the gate is the page's, its own tests': this run goes as a gated one would)
  const s = sink();
  r.kernel.execute("print(2)", { mode: "python" }, s);
  check(await within(s.ended, 5000) && s.outs.some(([t]) => t === "ran print(2)\n"), "a cell runs in the CoCalc kernel: " + JSON.stringify(s.outs));
  link.onmessage({ type: "closed", reason: "window_closed" });
  link.onmessage({ type: "closed", reason: "window_closed" });
  check(lost.length === 1 && /window_closed/.test(lost[0]), "a closed session is told once: " + JSON.stringify(lost));
  r.close();
  check(closedConn === 1, "close ends the relay's connection");
  // (again, without an answer: the last notebook's; a language the bridge has no kernel for is said)
  asked = null;
  const again = await start({ notebook: "nb-c" });
  check(asked?.kernel === "python3", "Reconnect: the last choice again");
  again.close();
  let why = "";
  try { await start({ notebook: "nb-m", answer: { language: "matlab" } }); } catch (e) { why = e.message; }
  check(/matlab notebook can't run in CoCalc/.test(why), "MATLAB: said, nothing opened: " + why);
}

console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL " + f);
process.exit(fails.length ? 1 : 0);
