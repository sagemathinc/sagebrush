// Conversations made on disk, as a host's log has them (host/src/chats/log.ts), for the suites that need long ones: in
// closed chunks of 500 events, with a meta.json, before the host that opens them starts.
//   synthChat(chatsDir, {id, title, turns, at, say, events}) -> {id, events}
//     say(i): turn i's words: {person?, agent?, tool?, output?, calls?, steer?: [the person's, sent while the agent
//     writes, and what the agent's message goes on with]}; what it leaves out is filler
//     events(i): turn i's events as they are, instead: [[method, params], …]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const WORDS = "matrix kernel lattice window branch review vector notebook python cell server socket index query layout deploy cache merge worker thread signal buffer cursor column figure render parser token method module".split(" ");
/** `n` words, the same for the same seed. */
export const filler = (seed, n) => Array.from({ length: n }, (_, k) => WORDS[(seed * 31 + k * 17 + ((seed * k) % 7)) % WORDS.length]).join(" ");
/** A conversation's id from a number: 16 letters, as the host's are. */
export const chatId = (n) => n.toString(25).padStart(16, "0").replace(/./g, (c) => "abcdefghijklmnopqrstuvwxy"[parseInt(c, 25)]);

export function turnEvents(i, say = {}) {
  const turn_id = `t${i}`, ev = (event) => ["turn.event", { turn_id, agent: "claude", event }];
  const out = [["chat.message", { id: `p${i}`, author: "person", text: say.person ?? `Question ${i}: ${filler(i, 12)}`, turn_id }], ev({ type: "turn_started" })];
  const message = (id, text) => { out.push(ev({ type: "message_revised", message: id, revision: 1 })); for (let k = 0; k < text.length; k += 400) out.push(ev({ type: "text_delta", message: id, revision: 1, text: text.slice(k, k + 400) })); };
  for (let c = 0; c < (say.calls ?? 2); c++) {
    out.push(ev({ type: "tool_call_started", call: `c${i}_${c}`, tool: "terminal", name: "Bash", summary: say.tool ?? `grep -rn ${filler(i + c, 2)} src/part${i}.ts` }));
    out.push(ev({ type: "tool_call_finished", call: `c${i}_${c}`, status: "ok", duration_ms: 12, body: say.output ?? filler(i * 7 + c, 120) }));
  }
  message(`m${i}`, say.agent ?? `Answer ${i}: ${filler(i + 3, 60)}`);
  if (say.steer) out.push(["chat.message", { id: `s${i}`, author: "person", text: say.steer[0], steer: true }], ["chat.receipt", { id: `s${i}`, state: "delivered" }], ev({ type: "text_delta", message: `m${i}`, revision: 1, text: say.steer[1] }));
  out.push(ev({ type: "turn_finished", outcome: "completed" }));
  return out;
}

/** A turn as an agent at work makes it: `calls` tool calls, their output about `body` characters, a few words between them
 *  now and then, a file it wrote (`file`) and an answer. (About as big, and as hard to compress, as a real one's.) */
export function workTurn(i, { calls = 20, body = 4000, file } = {}) {
  const turn_id = `t${i}`, ev = (event) => ["turn.event", { turn_id, agent: "claude", event }], out = [["chat.message", { id: `p${i}`, author: "person", text: `Question ${i}: ${filler(i, 12)}`, turn_id }], ev({ type: "turn_started" })];
  let x = i * 7919 + 1;
  const rand = () => (x = (x * 48271) % 2147483647), odd = () => (rand() % 2147483647).toString(36), lines = (n) => { let s = ""; while (s.length < n) s += `src/${WORDS[rand() % WORDS.length]}/${WORDS[rand() % WORDS.length]}.ts:${rand() % 900}: const ${odd()} = ${WORDS[rand() % WORDS.length]}(${WORDS[rand() % WORDS.length]}, ${WORDS[rand() % WORDS.length]});\n`; return s; };
  const message = (id, text) => out.push(ev({ type: "message_revised", message: id, revision: 1 }), ev({ type: "text_delta", message: id, revision: 1, text }));
  for (let c = 0; c < calls; c++) {
    if (c && c % 7 === 0) message(`m${i}_${c}`, `Note ${i}.${c}: ${filler(i + c, 40)}`);
    out.push(ev({ type: "tool_call_started", call: `c${i}_${c}`, tool: "terminal", name: "Bash", summary: `grep -rn ${filler(i + c, 2)} src/part${i}.ts` }));
    out.push(ev({ type: "tool_call_finished", call: `c${i}_${c}`, status: "ok", duration_ms: 12, body: lines(body / 2 + (rand() % body)) }));
  }
  if (file) out.push(ev({ type: "artifact", id: `host:${file}`, kind: "markdown", title: file, path: file, body: "" }));
  message(`m${i}`, `Answer ${i}: ${filler(i + 3, 60)}`);
  out.push(ev({ type: "turn_finished", outcome: "completed" }));
  return out;
}

/** `started`: its program has the session (the caller writes that record); without, it begins one as the chat goes on. */
export function synthChat(chatsDir, { id, title, turns, at = Date.now() - 86_400_000, step = 1000, say = () => ({}), started = false, events = (i) => turnEvents(i, say(i)) }) {
  const dir = join(chatsDir, id);
  mkdirSync(join(dir, "chunks"), { recursive: true });
  let seq = 0, t = at, lines = [], first = 1;
  const pad = (n) => String(n).padStart(12, "0");
  const close = () => { if (lines.length) writeFileSync(join(dir, "chunks", `${pad(first)}-${pad(seq)}.jsonl`), lines.join("\n") + "\n"); lines = []; first = seq + 1; };
  for (let i = 1; i <= turns; i++) {
    for (const [method, params] of events(i)) { lines.push(JSON.stringify({ seq: ++seq, t, method, params: { ...params, conversation: id } })); if (lines.length >= 500) close(); }
    t += step;
  }
  close();
  writeFileSync(join(dir, "live.jsonl"), "");
  const session = randomUUID();
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ v: 1, data: { id, title, agent: "claude", created: at, updated: t, log: 1, session, started } }));
  return { id, events: seq, session };
}
